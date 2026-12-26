import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  generateCanvasId,
  getWsClientEmitOutHandle,
  getWsClientListenInHandle,
  getWsClientListenOutHandle,
  getWsEmitInHandle,
  getWsEmitOutHandle,
  getWsListenInHandle,
  getWsListenOutHandle,
  SOCKET_IO_ACTIONS,
  SOCKET_IO_SCOPES,
  WEBSOCKET_ATTACH_MODES,
  WEBSOCKET_DEFAULT_PATHS,
  WEBSOCKET_ENGINES,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_LISTENER_MODES,
  WEBSOCKET_SECTION_METADATA,
  webSocketClientConfigSchema,
  webSocketNodeDataSchema,
  webSocketServerConfigSchema,
  type NodeLike,
} from "@workspace/canvas";
import type {
  ParamFieldLike,
  PipelineStepLike,
  WebSocketSectionItemLike,
} from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexPatchNodeData, convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  resolveDbOperationForEntity,
  resolveDbOperationTargetEntity,
} from "./dbOperationBindings";
import { syncDbRefConnectionsForPipelineSteps } from "./dbRefSync";
import { enrichWebSocketListenerPipelineSteps } from "./pipelineStepConfig";
import {
  normalizePipelineStepItem,
  pipelineStepToolSchema,
} from "./pipeline-steps/inputNormalization";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  mergeNamedItemsByIdOrName,
  resolveToolContext,
  snapshotToCanvasRecords,
  type CanvasEdgeRecord,
} from "./shared";
import { stripAndParseAuthoritativeNodeData } from "./convexSchemaAdapter";

const payloadFieldSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string().optional(),
  required: z.boolean().optional(),
  description: z.string().optional(),
});

const schemaModelInput = z.object({
  id: z.string().optional(),
  fields: z.array(payloadFieldSchema).optional(),
  rawJson: z.string().optional(),
  mode: z.enum(["field_builder", "raw_json"]).optional(),
});

const socketIoActionEnum = z.enum(SOCKET_IO_ACTIONS);

const listenerModeEnum = z.enum(WEBSOCKET_LISTENER_MODES);

const socketIoInputSchema = z
  .object({
    scope: z
      .enum(SOCKET_IO_SCOPES)
      .optional()
      .describe(
        "Execution target: 'io' (server/namespace: io.emit, io.to(room).emit, socketsJoin/socketsLeave, fetchSockets, disconnectSockets, serverSideEmit), 'socket' (current server socket: join, leave, broadcast excluding sender, disconnect), or 'client' (clientEmitters only: emit, emitWithAck, send, connect, disconnect, close).",
      ),
    action: socketIoActionEnum
      .optional()
      .describe(
        "Socket.IO operation. Server supports emit, emitWithAck, send, join, leave, socketsJoin, socketsLeave, broadcast, disconnect, disconnectSockets, fetchSockets, serverSideEmit. Client supports only io, connect, disconnect, close, emit, emitWithAck, send.",
      ),
    namespace: z
      .string()
      .optional()
      .describe("Socket.IO namespace path (default '/'). Use namespaces to partition connection/auth boundaries."),
    rooms: z
      .array(z.string())
      .optional()
      .describe(
        "Target room IDs/bindings (e.g. ['room:${roomId}', 'user:${userId}']). Use rooms to scope WHO receives an event or which rooms a socket joins/leaves. Server-only (not supported on clientEmitters).",
      ),
    roomsSource: z
      .string()
      .optional()
      .describe("Dynamic binding expression/field for room IDs (e.g. 'input.roomId' or 'payload.channelId')."),
    exceptRooms: z
      .array(z.string())
      .optional()
      .describe("Room IDs to exclude from server emit/broadcast (io.to(a).except(b).emit). Server-only."),
    localOnly: z.boolean().optional(),
    volatile: z.boolean().optional(),
    compress: z.boolean().optional(),
    timeoutMs: z.union([z.number(), z.string()]).optional(),
  })
  .passthrough();

const deliveryOptionsInputSchema = z
  .object({
    broadcast: z
      .boolean()
      .optional()
      .describe("True for socket.broadcast.emit (send to all/room except the sender socket). Server-only."),
    volatile: z.boolean().optional(),
    compress: z.boolean().optional(),
    timeoutMs: z.union([z.number(), z.string()]).optional(),
    local: z.boolean().optional(),
  })
  .passthrough();

const emitterInputSchema = z.object({
  id: z.string().optional(),
  previousName: z.string().optional(),
  name: z
    .string({ required_error: "Emitter requires name or eventName" })
    .min(1, "Emitter requires name or eventName")
    .describe("REQUIRED event name representing WHAT happened (e.g. 'message.new', 'room.joined')."),
  eventName: z.string().optional(),
  eventNames: z.array(z.string()).optional(),
  action: socketIoActionEnum
    .optional()
    .describe("Socket.IO action (e.g. 'emit', 'broadcast', 'join', 'leave')."),
  scope: z
    .enum(SOCKET_IO_SCOPES)
    .optional()
    .describe("Scope: 'io' (server/room-wide), 'socket' (current socket), or 'client' (clientEmitters only)."),
  namespace: z.string().optional(),
  rooms: z
    .array(z.string())
    .optional()
    .describe("Target rooms for server emitters (who receives it or which room to join/leave). Omit on clientEmitters."),
  defaultRooms: z.array(z.string()).optional(),
  exceptRooms: z.array(z.string()).optional(),
  description: z.string().optional(),
  deliveryOptions: deliveryOptionsInputSchema.optional(),
  socketIo: socketIoInputSchema.optional(),
  targetMappings: z.array(z.record(z.unknown())).optional(),
  payloadFields: z.array(payloadFieldSchema).optional(),
  payloadSchema: schemaModelInput.optional(),
  ackFields: z.array(payloadFieldSchema).optional(),
  ackSchema: schemaModelInput.optional(),
});

const listenerInputSchema = z.object({
  id: z.string().optional(),
  previousName: z.string().optional(),
  name: z
    .string({ required_error: "Listener requires name or eventName" })
    .min(1, "Listener requires name or eventName")
    .describe("REQUIRED event name to listen for (e.g. 'chat.send', 'typing.start', 'connection')."),
  eventName: z.string().optional(),
  description: z.string().optional(),
  sourceEmitterId: z.string().optional(),
  listenerMode: listenerModeEnum
    .optional()
    .describe("Listener registration mode: 'on' (persistent), 'once', 'off', 'onAny', 'prependAny', or lifecycle modes."),
  namespace: z.string().optional(),
  rooms: z.array(z.string()).optional().describe("Rooms associated with this listener's scope."),
  defaultRoomsEnabled: z.boolean().optional(),
  ackEnabled: z.boolean().optional(),
  payloadFields: z.array(payloadFieldSchema).optional(),
  payloadSchema: schemaModelInput.optional(),
  ackFields: z.array(payloadFieldSchema).optional(),
  ackSchema: schemaModelInput.optional(),
  pipelineSteps: z.array(pipelineStepToolSchema).optional(),
});

const serverConfigInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    adapter: z.enum(["memory", "redis", "custom"]).optional(),
    adapterConfig: z.string().optional(),
    attachMode: z.enum(["attach", "standalone", "closeOnShutdown"]).optional(),
    corsOrigin: z.string().optional(),
    path: z.string().optional(),
    pingIntervalMs: z.number().optional(),
    pingTimeoutMs: z.number().optional(),
    connectionStateRecovery: z.boolean().optional(),
    middlewares: z.array(z.record(z.unknown())).optional(),
    listeners: z.array(z.record(z.unknown())).optional(),
    builtInEvents: z
      .array(z.enum(["connection", "disconnect", "disconnecting", "error"]))
      .optional(),
    exposedProps: z
      .array(z.enum(["id", "rooms", "handshake", "data", "connected", "recovered"]))
      .optional(),
    namespaces: z.array(z.string()).optional(),
  })
  .passthrough();

const clientConfigInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    urlOverride: z.string().optional(),
    autoConnect: z.boolean().optional(),
    lifecycleAction: z
      .enum(["auto", "connect", "open", "disconnect", "close"])
      .optional(),
    authBindings: z.record(z.string()).optional(),
    queryBindings: z.record(z.string()).optional(),
    listeners: z.array(z.record(z.unknown())).optional(),
    events: z.array(z.enum(["connect", "disconnect", "connect_error"])).optional(),
    managerEvents: z
      .array(
        z.enum([
          "reconnect",
          "reconnect_attempt",
          "reconnect_error",
          "reconnect_failed",
          "ping",
          "error",
          "open",
          "close",
          "packet",
        ]),
      )
      .optional(),
    exposedProps: z.array(z.enum(["id", "connected", "active", "io"])).optional(),
    flags: z
      .object({
        volatile: z.boolean().optional(),
        compress: z.boolean().optional(),
        timeoutMs: z.union([z.number(), z.string()]).optional(),
      })
      .optional(),
  })
  .passthrough();

export function buildPayloadModel(
  fieldsInput?: Array<z.infer<typeof payloadFieldSchema>>,
  schemaInput?: z.infer<typeof schemaModelInput>,
  existing?: Record<string, unknown>,
) {
  const fields = fieldsInput ?? schemaInput?.fields;
  if (fields && fields.length > 0) {
    return {
      id: schemaInput?.id || (existing?.id as string | undefined) || generateCanvasId("ps"),
      ...(schemaInput?.mode ? { mode: schemaInput.mode } : {}),
      fields: fields.map((f) => ({
        id: f.id || generateCanvasId("fld"),
        name: f.name,
        type: f.type || "string",
        required: f.required ?? true,
        ...(f.description ? { description: f.description } : {}),
      })),
    };
  }
  if (schemaInput?.rawJson) {
    return {
      id: schemaInput.id || (existing?.id as string | undefined) || generateCanvasId("ps"),
      mode: schemaInput.mode || "raw_json",
      rawJson: schemaInput.rawJson,
      fields: [],
    };
  }
  return existing;
}

export function normalizeAndEnrichListenerSteps(
  rawSteps: unknown[] | undefined,
  nodes: readonly NodeLike[],
  payloadFields: readonly ParamFieldLike[] | undefined,
  existingSteps: readonly PipelineStepLike[] | undefined,
  hostService?: NodeLike,
): PipelineStepLike[] | undefined {
  if (!rawSteps || rawSteps.length === 0) {
    return existingSteps ? [...existingSteps] : undefined;
  }
  const normalized: PipelineStepLike[] = [];
  for (const s of rawSteps) {
    const norm = normalizePipelineStepItem(s);
    if (norm && typeof norm === "object" && typeof (norm as { type?: unknown }).type === "string") {
      normalized.push(norm as PipelineStepLike);
    }
  }
  if (normalized.length === 0) return existingSteps ? [...existingSteps] : undefined;
  return enrichWebSocketListenerPipelineSteps(normalized, nodes, {
    payloadFields,
    existingSteps,
    serviceNode: hostService,
  });
}

export async function wireListenerPipelineStepEdges(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  sourceNodeId: string;
  listenerInHandle: string;
  listenerOutHandle: string;
  steps: readonly PipelineStepLike[];
  nodes: readonly NodeLike[];
  edges?: readonly CanvasEdgeRecord[];
}) {
  const { convex, projectId, sourceNodeId, listenerInHandle, listenerOutHandle, steps, nodes } = params;
  const hostNode = nodes.find((n) => n.id === sourceNodeId);
  const hasDbSteps = steps.some((s) => s.type === "db_operation");
  if (hasDbSteps && hostNode && (hostNode.type === "service" || hostNode.type === "websocket" || hostNode.type === "webrtc")) {
    const mutableNodes: NodeLike[] = nodes.map((n) => ({ ...n }));
    const mutableEdges: CanvasEdgeRecord[] = params.edges
      ? params.edges.map((e) => ({ ...e }))
      : snapshotToCanvasRecords(await fetchCanvasElements(convex, projectId)).edges;
    await syncDbRefConnectionsForPipelineSteps({
      convex,
      projectId,
      serviceNode: hostNode,
      targetHandle: listenerInHandle,
      steps,
      nodes: mutableNodes,
      edges: mutableEdges,
    });
  }
  for (const step of steps) {
    if (step.type === "db_operation") {
      if (!hostNode) {
        const { entity } = resolveDbOperationTargetEntity(step, nodes);
        const resolvedOp = entity ? resolveDbOperationForEntity(step, entity) : undefined;
        const dbRefId =
          (step.dbRefNodeId as string | undefined) ||
          nodes.find(
            (n) =>
              n.type === "db_ref" &&
              (n.data?.tableRef === (entity?.id ?? step.tableNodeId) ||
                n.data?.entityId === step.tableNodeId),
          )?.id;
        const opName =
          resolvedOp?.name ||
          step.functionRef?.name ||
          (step.operationId as string | undefined);
        if (dbRefId && opName) {
          await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: dbRefId,
            targetNodeId: sourceNodeId,
            sourceHandle: `func-out-${opName}`,
            targetHandle: listenerInHandle,
          });
        }
      }
    } else if (step.type === "redis_operation") {
      const dbRefId =
        (step.dbRefNodeId as string | undefined) ||
        nodes.find(
          (n) =>
            n.type === "redis-cache" &&
            (n.data?.tableRef === step.tableNodeId ||
              n.data?.schemaRef === step.tableNodeId ||
              n.data?.entityId === step.tableNodeId),
        )?.id;
      if (dbRefId) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: dbRefId,
          targetNodeId: sourceNodeId,
          sourceHandle: "database-source",
          targetHandle: listenerInHandle,
        });
      }
    } else if (step.type === "transform" && step.transformerNodeId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: String(step.transformerNodeId),
        targetNodeId: sourceNodeId,
        sourceHandle: "transformer-out",
        targetHandle: listenerInHandle,
      });
    } else if (step.type === "langgraph_invoke" && step.langGraphTargetNodeId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: String(step.langGraphTargetNodeId),
        targetNodeId: sourceNodeId,
        sourceHandle: "langgraph-out",
        targetHandle: listenerInHandle,
      });
    } else if (
      (step.type === "websocket" || step.type === "websocket_emit") &&
      step.websocketNodeId &&
      step.websocketResourceId
    ) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId,
        targetNodeId: String(step.websocketNodeId),
        sourceHandle: listenerOutHandle,
        targetHandle: getWsEmitInHandle(String(step.websocketResourceId)),
      });
    } else if (step.type === "service_call" && step.databaseId && step.tableNodeId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId,
        targetNodeId: String(step.databaseId),
        sourceHandle: listenerOutHandle,
        targetHandle: `endpoint-in-${String(step.tableNodeId)}`,
      });
    }
  }
}

const VALID_SOCKET_IO_ACTIONS = new Set<string>(SOCKET_IO_ACTIONS);
const SCOPE_AS_ACTION_ALIASES = new Set<string>(SOCKET_IO_SCOPES);
const VALID_LISTENER_MODES = new Set<string>(WEBSOCKET_LISTENER_MODES);

function normalizeListenerModeValue(rawMode: unknown): string | undefined {
  if (typeof rawMode !== "string") return undefined;
  const trimmed = rawMode.trim();
  if (!trimmed) return undefined;
  if (VALID_LISTENER_MODES.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  const matched = listenerModeEnum.options.find((m) => m.toLowerCase() === lower);
  if (matched) return matched;
  // Common LLM hallucinations for Socket.IO connection / lifecycle events belong in `name`, with `listenerMode: "on"`.
  return "on";
}

function normalizeSocketIoScopeValue(
  rawScope: unknown,
  isClient: boolean,
): {
  scope?: "io" | "socket" | "client";
  impliedBroadcast?: boolean;
} {
  if (typeof rawScope !== "string") return {};
  const trimmed = rawScope.trim().toLowerCase();
  if (!trimmed) return {};
  if (trimmed === "io" || trimmed === "socket" || trimmed === "client") {
    return { scope: trimmed };
  }
  if (trimmed === "broadcast") {
    return {
      scope: isClient ? "client" : "io",
      impliedBroadcast: true,
    };
  }
  return { scope: isClient ? "client" : "io" };
}

function normalizeSocketIoAction(rawAction: unknown): {
  action?: string;
  inferredScope?: "io" | "socket" | "client";
  impliedBroadcast?: boolean;
} {
  if (typeof rawAction !== "string") return {};
  const trimmed = rawAction.trim();
  if (!trimmed) return {};
  if (VALID_SOCKET_IO_ACTIONS.has(trimmed)) return { action: trimmed };
  const lower = trimmed.toLowerCase();
  if (lower === "broadcast") {
    return { action: "emit", impliedBroadcast: true };
  }
  if (SCOPE_AS_ACTION_ALIASES.has(lower)) {
    return {
      action: "emit",
      inferredScope: lower as "io" | "socket" | "client",
    };
  }
  const matched = socketIoActionEnum.options.find((a) => a.toLowerCase() === lower);
  return { action: matched || "emit" };
}

function resolveWsItemEventName(item: Record<string, unknown>): string | undefined {
  const candidates: unknown[] = [
    item.name,
    item.eventName,
    item.event,
    Array.isArray(item.eventNames) ? item.eventNames[0] : undefined,
    item.label,
    item.title,
    item.channel,
    item.topic,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return undefined;
}

function normalizeEmitterListInput(rawList: unknown, isClient: boolean): unknown {
  if (!Array.isArray(rawList)) return rawList;
  return rawList.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const next: Record<string, unknown> = { ...(item as Record<string, unknown>) };
    const resolvedName = resolveWsItemEventName(next);
    if (resolvedName) {
      next.name = resolvedName;
    }
    const { action, inferredScope, impliedBroadcast: actionBroadcast } = normalizeSocketIoAction(next.action);
    if (action) next.action = action;
    const topScope = normalizeSocketIoScopeValue(next.scope, isClient);
    if (topScope.scope) next.scope = topScope.scope;
    const effectiveScope = topScope.scope || inferredScope;
    if (effectiveScope) {
      const existingSio =
        next.socketIo && typeof next.socketIo === "object" && !Array.isArray(next.socketIo)
          ? (next.socketIo as Record<string, unknown>)
          : {};
      next.socketIo = { scope: effectiveScope, ...existingSio };
    }
    let setBroadcast = Boolean(actionBroadcast || topScope.impliedBroadcast);
    if (next.socketIo && typeof next.socketIo === "object" && !Array.isArray(next.socketIo)) {
      const sio = { ...(next.socketIo as Record<string, unknown>) };
      if (sio.action !== undefined) {
        const sioAction = normalizeSocketIoAction(sio.action);
        if (sioAction.action) sio.action = sioAction.action;
        if (sioAction.impliedBroadcast) setBroadcast = true;
      }
      const sioScope = normalizeSocketIoScopeValue(sio.scope, isClient);
      if (sioScope.scope) {
        sio.scope = sioScope.scope;
      }
      if (sioScope.impliedBroadcast) {
        setBroadcast = true;
      }
      next.socketIo = sio;
    }
    if (setBroadcast) {
      if (!next.action) next.action = "emit";
      const prevDelivery =
        next.deliveryOptions && typeof next.deliveryOptions === "object" && !Array.isArray(next.deliveryOptions)
          ? (next.deliveryOptions as Record<string, unknown>)
          : {};
      next.deliveryOptions = { broadcast: true, ...prevDelivery };
    }
    return next;
  });
}

function normalizeListenerListInput(rawList: unknown): unknown {
  if (!Array.isArray(rawList)) return rawList;
  return rawList.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const next: Record<string, unknown> = { ...(item as Record<string, unknown>) };
    const resolvedName = resolveWsItemEventName(next);
    if (resolvedName) {
      next.name = resolvedName;
    }
    if (next.listenerMode !== undefined) {
      next.listenerMode = normalizeListenerModeValue(next.listenerMode);
    }
    if (Array.isArray(next.pipelineSteps)) {
      next.pipelineSteps = next.pipelineSteps.map(normalizePipelineStepItem);
    }
    return next;
  });
}

function normalizeUpsertWebSocketInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const next: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  if (next.clientConfig && typeof next.clientConfig === "object" && !Array.isArray(next.clientConfig)) {
    const cli = { ...(next.clientConfig as Record<string, unknown>) };
    if (typeof cli.path === "string" && cli.path.trim() && !next.path) {
      next.path = cli.path.trim();
    }
    delete cli.path;
    next.clientConfig = cli;
  }
  if (Array.isArray(next.emitters)) {
    next.emitters = normalizeEmitterListInput(next.emitters, false);
  }
  if (Array.isArray(next.clientEmitters)) {
    next.clientEmitters = normalizeEmitterListInput(next.clientEmitters, true);
  }
  if (Array.isArray(next.listeners)) {
    next.listeners = normalizeListenerListInput(next.listeners);
  }
  if (Array.isArray(next.clientListeners)) {
    next.clientListeners = normalizeListenerListInput(next.clientListeners);
  }
  return next;
}

function normalizeUpsertServiceWebSocketListenerInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const next: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  if (next.listenerMode !== undefined) {
    next.listenerMode = normalizeListenerModeValue(next.listenerMode);
  }
  if (Array.isArray(next.pipelineSteps)) {
    next.pipelineSteps = next.pipelineSteps.map(normalizePipelineStepItem);
  }
  return next;
}

const upsertWebSocketSchema = z.preprocess(
  normalizeUpsertWebSocketInput,
  z.object({
    nodeId: z.string().optional(),
    label: z.string(),
    description: z.string().optional(),
    attachMode: z
      .enum(WEBSOCKET_ATTACH_MODES)
      .optional()
      .describe("'attach' mounts on a ServiceNode (hostServiceNodeId); 'standalone' runs its own server on standalonePort (default 8085)."),
    hostServiceNodeId: z.string().optional().describe("Host ServiceNode ID when attachMode is 'attach'."),
    standalonePort: z.union([z.number(), z.string()]).optional(),
    port: z.union([z.number(), z.string()]).optional(),
    engine: z
      .enum(WEBSOCKET_ENGINES)
      .optional()
      .describe("'socket.io' (default; supports rooms, namespaces, acks, adapters) or 'ws' (raw WebSocket frames, no rooms/namespaces, default path '/ws')."),
    path: z.string().optional().describe("Server mount path (defaults to '/socket.io' or '/ws')."),
    namespace: z.string().optional(),
    adapter: z
      .enum(["memory", "redis", "custom"])
      .optional()
      .describe("Socket.IO adapter: 'memory' (single instance) or 'redis' (multi-instance horizontal scaling / cross-node rooms)."),
    corsOrigin: z.string().optional(),
    serverConfig: serverConfigInputSchema.optional(),
    clientConfig: clientConfigInputSchema.optional(),
    emitters: z
      .array(emitterInputSchema)
      .optional()
      .describe("Server outbound emitters (server -> client). Use `scope: 'io'` for global/room-targeted pushes (`io.to(room).emit`, `socketsJoin`), or `scope: 'socket'` for current-socket actions (`join`, `leave`, `broadcast` excluding sender)."),
    listeners: z
      .array(listenerInputSchema)
      .optional()
      .describe("Server inbound listeners (client -> server) with optional `pipelineSteps[]`."),
    clientEmitters: z
      .array(emitterInputSchema)
      .optional()
      .describe("Client outbound emitters (client -> server). Always `scope: 'client'`; clients cannot target rooms directly (emit an event to server, then server joins/broadcasts to rooms)."),
    clientListeners: z
      .array(listenerInputSchema)
      .optional()
      .describe("Client inbound listeners (server -> client) with optional `pipelineSteps[]`."),
  }),
);

/**
 * Create or update a dedicated reusable WebSocketNode (`websocket`) with full
 * `serverConfig`, `clientConfig`, and all 4 event sections (`emitters`, `listeners`,
 * `clientEmitters`, `clientListeners` including `PipelineStepEditor` handlers).
 */
export const upsertWebSocketTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "websocket")
      : nodes.find(
          (n) =>
            n.type === "websocket" &&
            String(n.data?.label || "").toLowerCase() === input.label.toLowerCase(),
        );
    const wsNodeId = existing?.id || generateCanvasId("ws");

    const engine = input.engine || (existing?.data?.engine as "socket.io" | "ws" | undefined) || "socket.io";
    const attachMode =
      input.attachMode ||
      (existing?.data?.attachMode as "attach" | "standalone" | undefined) ||
      "attach";

    const hostServiceNodeId =
      attachMode === "attach"
        ? input.hostServiceNodeId ??
          (existing?.data?.hostServiceNodeId as string | undefined) ??
          nodes.find((n) => n.type === "service")?.id
        : undefined;
    const hostService = hostServiceNodeId
      ? nodes.find((n) => n.id === hostServiceNodeId && n.type === "service")
      : undefined;

    type WsNamedItem = Omit<WebSocketSectionItemLike, "id" | "name"> &
      Record<string, unknown> & {
        id?: string;
        name: string;
        sourceEmitterId?: string;
      };

    const toWsNamedItems = (raw: unknown): WsNamedItem[] =>
      Array.isArray(raw)
        ? raw
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
            .map((item) => ({
              ...item,
              name: String(item.name || item.eventName || "message"),
            }))
        : [];

    const existingEmitters = toWsNamedItems(existing?.data?.[WEBSOCKET_SECTION_METADATA.emitter.dataKey]);
    const existingClientEmitters = toWsNamedItems(existing?.data?.[WEBSOCKET_SECTION_METADATA.clientEmitter.dataKey]);
    const existingListeners = toWsNamedItems(existing?.data?.[WEBSOCKET_SECTION_METADATA.listener.dataKey]);
    const existingClientListeners = toWsNamedItems(existing?.data?.[WEBSOCKET_SECTION_METADATA.clientListener.dataKey]);

    const mapEmitter = (
      em: z.infer<typeof emitterInputSchema>,
      isClient: boolean,
      prevList: WsNamedItem[],
    ): WsNamedItem => {
      const eventName = (em.name || em.eventName || "message").trim();
      const prevNameLower = em.previousName?.trim().toLowerCase();
      const prev = prevList.find(
        (p) =>
          (em.id && p.id === em.id) ||
          (prevNameLower && String(p.name || "").toLowerCase() === prevNameLower) ||
          String(p.name || "").toLowerCase() === eventName.toLowerCase(),
      );
      const id = em.id || (prev?.id as string | undefined) || generateCanvasId(isClient ? "wsce" : "wse");
      const rooms = em.rooms ?? em.defaultRooms ?? (prev?.rooms as string[] | undefined);
      const payloadSchema = buildPayloadModel(
        em.payloadFields,
        em.payloadSchema,
        prev?.payloadSchema as Record<string, unknown> | undefined,
      );
      const ackSchema = buildPayloadModel(
        em.ackFields,
        em.ackSchema,
        prev?.ackSchema as Record<string, unknown> | undefined,
      );
      return {
        ...(prev || {}),
        id,
        name: eventName,
        ...(em.eventNames ? { eventNames: em.eventNames } : {}),
        action: em.action || (prev?.action as string | undefined) || "emit",
        namespace: em.namespace || input.namespace || (prev?.namespace as string | undefined) || "/",
        ...(rooms ? { rooms } : {}),
        ...(em.exceptRooms ? { exceptRooms: em.exceptRooms } : {}),
        ...(em.description !== undefined ? { description: em.description } : {}),
        ...(em.deliveryOptions ? { deliveryOptions: em.deliveryOptions } : {}),
        ...(em.targetMappings ? { targetMappings: em.targetMappings } : {}),
        socketIo: em.socketIo || (prev?.socketIo as Record<string, unknown> | undefined) || (isClient ? { scope: "client", action: em.action || "emit" } : undefined),
        ...(payloadSchema ? { payloadSchema } : {}),
        ...(ackSchema ? { ackSchema } : {}),
      };
    };

    const mapListener = (
      ls: z.infer<typeof listenerInputSchema>,
      isClient: boolean,
      prevList: WsNamedItem[],
    ): WsNamedItem => {
      const eventName = (ls.name || ls.eventName || "message").trim();
      const prevNameLower = ls.previousName?.trim().toLowerCase();
      const prev = prevList.find(
        (p) =>
          (ls.id && p.id === ls.id) ||
          (prevNameLower && String(p.name || "").toLowerCase() === prevNameLower) ||
          String(p.name || "").toLowerCase() === eventName.toLowerCase(),
      );
      const id = ls.id || (prev?.id as string | undefined) || generateCanvasId(isClient ? "wscl" : "wsl");
      const payloadSchema = buildPayloadModel(
        ls.payloadFields,
        ls.payloadSchema,
        prev?.payloadSchema as Record<string, unknown> | undefined,
      );
      const ackSchema = buildPayloadModel(
        ls.ackFields,
        ls.ackSchema,
        prev?.ackSchema as Record<string, unknown> | undefined,
      );
      const payloadFields = ((payloadSchema as { fields?: ParamFieldLike[] } | undefined)?.fields) || [];
      const enrichedSteps = normalizeAndEnrichListenerSteps(
        ls.pipelineSteps,
        nodes,
        payloadFields,
        prev?.pipelineSteps as PipelineStepLike[] | undefined,
        isClient ? undefined : hostService,
      );
      return {
        ...(prev || {}),
        id,
        name: eventName,
        ...(ls.description !== undefined ? { description: ls.description } : {}),
        ...(ls.sourceEmitterId ? { sourceEmitterId: ls.sourceEmitterId } : {}),
        listenerMode: ls.listenerMode || (prev?.listenerMode as string | undefined) || "on",
        namespace: ls.namespace || input.namespace || (prev?.namespace as string | undefined) || "/",
        ...(ls.rooms ? { rooms: ls.rooms } : {}),
        ...(ls.defaultRoomsEnabled !== undefined ? { defaultRoomsEnabled: ls.defaultRoomsEnabled } : {}),
        ...(ls.ackEnabled !== undefined ? { ackEnabled: ls.ackEnabled } : {}),
        ...(payloadSchema ? { payloadSchema } : {}),
        ...(ackSchema ? { ackSchema } : {}),
        ...(enrichedSteps ? { pipelineSteps: enrichedSteps } : {}),
      };
    };

    const incomingEmitters = (input.emitters || []).map((em) => mapEmitter(em, false, existingEmitters));
    const incomingClientEmitters = (input.clientEmitters || []).map((em) =>
      mapEmitter(em, true, existingClientEmitters),
    );
    const incomingListeners = (input.listeners || []).map((ls) =>
      mapListener(ls, false, existingListeners),
    );
    const incomingClientListeners = (input.clientListeners || []).map((ls) =>
      mapListener(ls, true, existingClientListeners),
    );

    const emitters =
      incomingEmitters.length > 0
        ? mergeNamedItemsByIdOrName(existingEmitters, incomingEmitters)
        : existingEmitters;
    const clientEmitters =
      incomingClientEmitters.length > 0
        ? mergeNamedItemsByIdOrName(existingClientEmitters, incomingClientEmitters)
        : existingClientEmitters;
    const listeners =
      incomingListeners.length > 0
        ? mergeNamedItemsByIdOrName(existingListeners, incomingListeners)
        : existingListeners;
    const clientListeners =
      incomingClientListeners.length > 0
        ? mergeNamedItemsByIdOrName(existingClientListeners, incomingClientListeners)
        : existingClientListeners;

    const existingServerCfg = (existing?.data?.serverConfig || {}) as Record<string, unknown>;
    const existingClientCfg = (existing?.data?.clientConfig || {}) as Record<string, unknown>;

    const rawServerCfg = {
      ...deepMergePlainObjects(
        existingServerCfg,
        input.serverConfig as Record<string, unknown> | undefined,
      ),
      enabled: input.serverConfig?.enabled ?? existingServerCfg.enabled ?? true,
      path:
        input.serverConfig?.path ||
        input.path ||
        (existingServerCfg.path as string | undefined) ||
        WEBSOCKET_DEFAULT_PATHS[engine],
      adapter:
        input.serverConfig?.adapter ||
        input.adapter ||
        (existingServerCfg.adapter as string | undefined) ||
        "memory",
      corsOrigin:
        input.serverConfig?.corsOrigin ||
        input.corsOrigin ||
        (existingServerCfg.corsOrigin as string | undefined) ||
        "*",
      namespaces:
        input.serverConfig?.namespaces ||
        (input.namespace ? [input.namespace] : (existingServerCfg.namespaces as string[] | undefined)),
    };
    const parsedServerCfg = webSocketServerConfigSchema.strip().safeParse(rawServerCfg);
    const serverConfig = parsedServerCfg.success ? parsedServerCfg.data : { enabled: true };

    const rawClientCfg = {
      ...deepMergePlainObjects(
        existingClientCfg,
        input.clientConfig as Record<string, unknown> | undefined,
      ),
      enabled: input.clientConfig?.enabled ?? existingClientCfg.enabled ?? true,
      autoConnect: input.clientConfig?.autoConnect ?? existingClientCfg.autoConnect ?? true,
    };
    const parsedClientCfg = webSocketClientConfigSchema.strip().safeParse(rawClientCfg);
    const clientConfig = parsedClientCfg.success ? parsedClientCfg.data : { enabled: true, autoConnect: true };

    const rawWsData = {
      ...(existing?.data || {}),
      label: input.label,
      ...(input.description ?? existing?.data?.description
        ? { description: input.description ?? existing?.data?.description }
        : {}),
      engine,
      attachMode,
      ...(hostServiceNodeId ? { hostServiceNodeId } : {}),
      ...(attachMode === "standalone"
        ? { port: String(input.standalonePort ?? input.port ?? existing?.data?.port ?? "8085") }
        : existing?.data?.port
          ? { port: existing.data.port }
          : {}),
      serverConfig,
      clientConfig,
      emitters,
      listeners,
      clientEmitters,
      clientListeners,
    };

    const validatedWsData = stripAndParseAuthoritativeNodeData(
      "websocket",
      rawWsData,
      webSocketNodeDataSchema,
    );
    if (!validatedWsData.success) {
      const issueMsg = validatedWsData.error.issues
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      return JSON.stringify({
        ok: false,
        error: `Invalid WebSocketNode data: ${issueMsg}`,
      });
    }
    const wsData = validatedWsData.data;

    const position = existing?.position || computeNextTierPosition(nodes, "websocket");
    await convexUpsertNode(convex, projectId, wsNodeId, "websocket", position, wsData);

    // 1. Wire WebSocketNode server listeners -> host ServiceNode (matching syncServiceWsListenerEdge)
    if (attachMode === "attach" && hostServiceNodeId) {
      for (const ls of listeners) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: wsNodeId,
          targetNodeId: hostServiceNodeId,
          sourceHandle: getWsListenOutHandle(String(ls.id)),
          targetHandle: `${WEBSOCKET_HANDLE_PREFIXES.SERVICE_WS_LISTENER_IN}${wsNodeId}-${String(ls.id)}`,
        });
      }
    }

    // 2. Wire server emitter -> client consumer and client emitter -> server consumer mappings
    for (const cl of clientListeners) {
      const matchedEmitter =
        (cl.sourceEmitterId
          ? emitters.find((e) => e.id === cl.sourceEmitterId)
          : undefined) ||
        emitters.find((e) => String(e.name || "").toLowerCase() === String(cl.name || "").toLowerCase());
      if (matchedEmitter) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: wsNodeId,
          targetNodeId: wsNodeId,
          sourceHandle: getWsEmitOutHandle(String(matchedEmitter.id)),
          targetHandle: getWsClientListenInHandle(String(cl.id)),
        });
      }
      if (Array.isArray(cl.pipelineSteps) && cl.pipelineSteps.length > 0) {
        await wireListenerPipelineStepEdges({
          convex,
          projectId,
          sourceNodeId: wsNodeId,
          listenerInHandle: getWsClientListenInHandle(String(cl.id)),
          listenerOutHandle: getWsClientListenOutHandle(String(cl.id)),
          steps: cl.pipelineSteps as PipelineStepLike[],
          nodes,
        });
      }
    }

    for (const ls of listeners) {
      const matchedClientEmitter =
        (ls.sourceEmitterId
          ? clientEmitters.find((e) => e.id === ls.sourceEmitterId)
          : undefined) ||
        clientEmitters.find(
          (e) => String(e.name || "").toLowerCase() === String(ls.name || "").toLowerCase(),
        );
      if (matchedClientEmitter) {
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: wsNodeId,
          targetNodeId: wsNodeId,
          sourceHandle: getWsClientEmitOutHandle(String(matchedClientEmitter.id)),
          targetHandle: getWsListenInHandle(String(ls.id)),
        });
      }
      if (Array.isArray(ls.pipelineSteps) && ls.pipelineSteps.length > 0) {
        await wireListenerPipelineStepEdges({
          convex,
          projectId,
          sourceNodeId: wsNodeId,
          listenerInHandle: getWsListenInHandle(String(ls.id)),
          listenerOutHandle: getWsListenOutHandle(String(ls.id)),
          steps: ls.pipelineSteps as PipelineStepLike[],
          nodes,
        });
      }
    }

    return JSON.stringify({
      ok: true,
      websocketNodeId: wsNodeId,
      label: input.label,
      engine,
      attachMode,
      hostServiceNodeId: wsData.hostServiceNodeId,
      emitters: emitters.map((e) => ({ id: e.id, name: e.name })),
      listeners: listeners.map((l) => ({
        id: l.id,
        name: l.name,
        stepCount: Array.isArray(l.pipelineSteps) ? l.pipelineSteps.length : 0,
      })),
      clientEmitters: clientEmitters.map((e) => ({ id: e.id, name: e.name })),
      clientListeners: clientListeners.map((l) => ({
        id: l.id,
        name: l.name,
        stepCount: Array.isArray(l.pipelineSteps) ? l.pipelineSteps.length : 0,
      })),
    });
  },
  {
    name: "upsert_websocket",
    description:
      "Create, update, or rename items on a dedicated reusable WebSocketNode (`type: \"websocket\"`) owning Socket.IO / WS `serverConfig` (attach to ServiceNode or standalone port, `redis`/`memory` adapter, namespaces, built-in events), `clientConfig` (autoConnect, auth/query bindings, lifecycle events), and all 4 event sections: server `emitters[]`, server `listeners[]` (with `pipelineSteps[]`), `clientEmitters[]`, and `clientListeners[]` (with `pipelineSteps[]`). Use **events** (`name`) for WHAT happened and **rooms** (`rooms[]`/`exceptRooms[]`/`roomsSource`) for WHO receives it. On server `emitters[]`, use `scope: 'io'` for server/room-targeted pushes (`io.to(room).emit`, `socketsJoin`, `socketsLeave`, `fetchSockets`, `disconnectSockets`) and `scope: 'socket'` for current-connection actions (`join`, `leave`, `broadcast` excluding sender, `disconnect`). On `clientEmitters[]`, use `scope: 'client'` only (no rooms). Pass existing item `id` (or `previousName`) + new `name` to rename in place while preserving handles, `pipelineSteps[]`, and graph edges.",
    schema: upsertWebSocketSchema,
  },
);

export const upsertServiceWebSocketListenerBaseSchema = z.object({
  serviceNodeId: z.string().describe("Target ServiceNode ID"),
  listenerId: z.string().optional().describe("Existing ServiceWebSocketListener ID to update"),
  name: z.string().describe("WebSocket event name (e.g. 'chat.send', 'typing.start')"),
  description: z.string().optional(),
  engine: z.enum(["socket.io", "ws"]).optional(),
  listenerMode: listenerModeEnum.optional(),
  namespace: z.string().optional(),
  rooms: z.array(z.string()).optional(),
  ackEnabled: z.boolean().optional(),
  websocketNodeId: z.string().optional().describe("Linked WebSocketNode ID"),
  websocketListenerId: z
    .string()
    .optional()
    .describe("Linked listener ID on WebSocketNode (data.listeners[] or data.clientListeners[])"),
  payloadFields: z.array(payloadFieldSchema).optional(),
  pipelineSteps: z.array(pipelineStepToolSchema).optional(),
});

export const upsertServiceWebSocketListenerSchema = z.preprocess(
  normalizeUpsertServiceWebSocketListenerInput,
  upsertServiceWebSocketListenerBaseSchema,
);

/**
 * Create or update a `ServiceWebSocketListener` on `ServiceNode.data.webSocketListeners[]`
 * with full `PipelineStepEditor` `pipelineSteps[]` enrichment and canvas edge wiring.
 */
export const upsertServiceWebSocketListenerTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const serviceNode = nodes.find((n) => n.id === input.serviceNodeId && n.type === "service");
    if (!serviceNode) {
      return JSON.stringify({
        ok: false,
        error: `ServiceNode "${input.serviceNodeId}" not found.`,
      });
    }

    const existingList =
      (serviceNode.data?.webSocketListeners as Array<Record<string, unknown>> | undefined) || [];
    const existing = existingList.find(
      (l) =>
        (input.listenerId && l.id === input.listenerId) ||
        String(l.name || "").toLowerCase() === input.name.trim().toLowerCase(),
    );

    const listenerId =
      input.listenerId ||
      (existing?.id as string | undefined) ||
      (input.websocketNodeId && input.websocketListenerId
        ? `wsl-${input.websocketNodeId}-${input.websocketListenerId}`
        : generateCanvasId("wsl"));

    const payloadSchema = buildPayloadModel(
      input.payloadFields,
      undefined,
      existing?.payloadSchema as Record<string, unknown> | undefined,
    );
    const payloadFields = ((payloadSchema as { fields?: ParamFieldLike[] } | undefined)?.fields) || [];
    const enrichedSteps = normalizeAndEnrichListenerSteps(
      input.pipelineSteps,
      nodes,
      payloadFields,
      existing?.pipelineSteps as PipelineStepLike[] | undefined,
      serviceNode,
    );

    const updatedListener = {
      ...(existing || {}),
      id: listenerId,
      name: input.name.trim(),
      ...(input.description !== undefined ? { description: input.description } : {}),
      engine: input.engine || (existing?.engine as string | undefined) || "socket.io",
      listenerMode: input.listenerMode || (existing?.listenerMode as string | undefined) || "on",
      ...(input.namespace ? { namespace: input.namespace } : {}),
      ...(input.rooms ? { rooms: input.rooms } : {}),
      ...(input.ackEnabled !== undefined ? { ackEnabled: input.ackEnabled } : {}),
      ...(input.websocketNodeId ? { websocketNodeId: input.websocketNodeId } : {}),
      ...(input.websocketListenerId ? { websocketListenerId: input.websocketListenerId } : {}),
      ...(payloadSchema ? { payloadSchema } : {}),
      ...(enrichedSteps ? { pipelineSteps: enrichedSteps } : {}),
    };

    const nextListeners = existing
      ? existingList.map((l) => (l.id === existing.id ? updatedListener : l))
      : [...existingList, updatedListener];

    await convexPatchNodeData(convex, projectId, serviceNode.id, {
      webSocketListeners: nextListeners,
    });

    if (input.websocketNodeId && input.websocketListenerId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: input.websocketNodeId,
        targetNodeId: serviceNode.id,
        sourceHandle: getWsListenOutHandle(input.websocketListenerId),
        targetHandle: `${WEBSOCKET_HANDLE_PREFIXES.SERVICE_LISTENER_IN}${listenerId}`,
      });
    }

    if (enrichedSteps && enrichedSteps.length > 0) {
      await wireListenerPipelineStepEdges({
        convex,
        projectId,
        sourceNodeId: serviceNode.id,
        listenerInHandle: `${WEBSOCKET_HANDLE_PREFIXES.SERVICE_LISTENER_IN}${listenerId}`,
        listenerOutHandle: getWsListenOutHandle(listenerId),
        steps: enrichedSteps,
        nodes,
      });
    }

    return JSON.stringify({
      ok: true,
      serviceNodeId: serviceNode.id,
      listenerId,
      name: updatedListener.name,
      stepCount: enrichedSteps?.length || 0,
    });
  },
  {
    name: "upsert_service_websocket_listener",
    description:
      "Create or update a server-side WebSocket listener on a ServiceNode (`data.webSocketListeners[]`) with `PipelineStepEditor` `pipelineSteps[]` and optional linkage to a `WebSocketNode` listener.",
    schema: upsertServiceWebSocketListenerSchema,
  },
);
