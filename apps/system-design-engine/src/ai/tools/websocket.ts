import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { generateCanvasId } from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

const emitterInputSchema = z.object({
  id: z.string().optional(),
  eventName: z.string(),
  action: z
    .enum([
      "emit",
      "send",
      "emitWithAck",
      "join",
      "leave",
      "socketsJoin",
      "socketsLeave",
      "fetchSockets",
      "disconnect",
      "disconnectSockets",
      "serverSideEmit",
    ])
    .optional(),
  scope: z.enum(["io", "socket", "client"]).optional(),
  namespace: z.string().optional(),
  defaultRooms: z.array(z.string()).optional(),
  description: z.string().optional(),
  payloadFields: z
    .array(
      z.object({
        name: z.string(),
        type: z.string().optional(),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const listenerInputSchema = z.object({
  id: z.string().optional(),
  eventName: z.string(),
  namespace: z.string().optional(),
  description: z.string().optional(),
  payloadFields: z
    .array(
      z.object({
        name: z.string(),
        type: z.string().optional(),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

/**
 * Create or update a dedicated reusable WebSocketNode (`websocket`) with a single
 * shared server initialization config, reusable `emitters[]`, and `listeners[]`.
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

    const engine = input.engine || "socket.io";
    const attachMode = input.attachMode || "attach";

    const emitters = (input.emitters || []).map((em) => ({
      id: em.id || generateCanvasId("wsem"),
      name: em.eventName,
      action: em.action || "emit",
      namespace: em.namespace || input.namespace || "/",
      rooms: em.defaultRooms,
      description: em.description,
      payloadSchema: {
        id: generateCanvasId("ps"),
        fields: (em.payloadFields || []).map((f) => ({
          id: generateCanvasId("fld"),
          name: f.name,
          type: f.type || "string",
          required: f.required ?? true,
          description: f.description,
        })),
      },
    }));

    const listeners = (input.listeners || []).map((ls) => ({
      id: ls.id || generateCanvasId("wsls"),
      name: ls.eventName,
      namespace: ls.namespace || input.namespace || "/",
      description: ls.description,
      payloadSchema: {
        id: generateCanvasId("ps"),
        fields: (ls.payloadFields || []).map((f) => ({
          id: generateCanvasId("fld"),
          name: f.name,
          type: f.type || "string",
          required: f.required ?? true,
          description: f.description,
        })),
      },
    }));

    const existingServerCfg = (existing?.data?.serverConfig || {}) as Record<string, unknown>;
    const wsData = {
      ...(existing?.data || {}),
      label: input.label,
      description: input.description ?? existing?.data?.description,
      engine,
      attachMode,
      hostServiceNodeId:
        attachMode === "attach"
          ? input.hostServiceNodeId ?? existing?.data?.hostServiceNodeId
          : undefined,
      port:
        attachMode === "standalone"
          ? String(input.standalonePort ?? existing?.data?.port ?? "3050")
          : existing?.data?.port,
      serverConfig: {
        ...existingServerCfg,
        enabled: true,
        path: input.path || (engine === "socket.io" ? "/socket.io" : "/ws"),
        adapter: input.adapter || "memory",
        corsOrigin: input.corsOrigin || "*",
        namespaces: input.namespace ? [input.namespace] : existingServerCfg.namespaces,
      },
      clientConfig: {
        ...((existing?.data?.clientConfig as Record<string, unknown>) || {}),
        enabled: true,
        autoConnect: true,
      },
      emitters: emitters.length > 0 ? emitters : existing?.data?.emitters || [],
      listeners: listeners.length > 0 ? listeners : existing?.data?.listeners || [],
    };

    const position = existing?.position || computeNextTierPosition(nodes, "websocket");
    await convexUpsertNode(convex, projectId, wsNodeId, "websocket", position, wsData);

    if (attachMode === "attach" && input.hostServiceNodeId) {
      await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: input.hostServiceNodeId,
        targetNodeId: wsNodeId,
        sourceHandle: "service-out",
        targetHandle: "ws-node-in",
      });
    }

    return JSON.stringify({
      ok: true,
      websocketNodeId: wsNodeId,
      label: input.label,
      engine,
      attachMode,
      hostServiceNodeId: wsData.hostServiceNodeId,
      emitters: (wsData.emitters as Array<{ id: string; name: string }>).map((e) => ({
        id: e.id,
        eventName: e.name,
      })),
      listeners: (wsData.listeners as Array<{ id: string; name: string }>).map((l) => ({
        id: l.id,
        eventName: l.name,
      })),
    });
  },
  {
    name: "upsert_websocket",
    description:
      "Create or update a dedicated reusable WebSocketNode (`type: \"websocket\"`) owning a single Socket.IO / WS server initialization config plus reusable `emitters[]` and `listeners[]`. Wire endpoints to emitters via `websocket` pipeline steps (or `connect_graph_nodes`) without duplicating server initialization per endpoint.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string(),
      description: z.string().optional(),
      attachMode: z.enum(["attach", "standalone"]).optional(),
      hostServiceNodeId: z.string().optional(),
      standalonePort: z.union([z.number(), z.string()]).optional(),
      engine: z.enum(["socket.io", "ws"]).optional(),
      path: z.string().optional(),
      namespace: z.string().optional(),
      adapter: z.enum(["memory", "redis"]).optional(),
      corsOrigin: z.string().optional(),
      emitters: z.array(emitterInputSchema).optional(),
      listeners: z.array(listenerInputSchema).optional(),
    }),
  },
);
