import {
  PipelineStep,
  RealtimeConnection,
  ServiceWebSocketListener,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { toast } from "sonner";
import { ConnectionContext } from "../types";
import { ensureWsPackageInService } from "../../packageTypesSync";
import {
  insertStepBeforeReturnResponse,
  nextUniqueOutputVariable,
  resolveServiceInvokerTarget,
} from "./invokerTargetUtils";

function parseEmitterHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^ws-emit-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function parseListenerHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^ws-listen-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function buildStepFromWebSocketEmitter(params: {
  wsNodeId: string;
  wsNodeLabel: string;
  emitter?: WebSocketEmitterItem;
  existingSteps: PipelineStep[];
}): PipelineStep {
  const { wsNodeId, wsNodeLabel, emitter, existingSteps } = params;
  const stepId = `step-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const outputVariable = nextUniqueOutputVariable("wsResult", existingSteps);
  const emitterEvents =
    emitter?.eventNames && emitter.eventNames.length > 0
      ? emitter.eventNames
      : emitter?.name?.trim()
        ? [emitter.name.trim()]
        : [];
  const eventName =
    emitterEvents.find((e) => e.trim().length > 0)?.trim() || undefined;
  const rooms = emitter?.rooms?.filter((r) => r.trim().length > 0);
  const exceptRooms = emitter?.exceptRooms?.filter((r) => r.trim().length > 0);
  const fields = emitter?.payloadSchema?.fields || [];

  return {
    id: stepId,
    name: eventName ? `Emit ${eventName}` : `WebSocket (${wsNodeLabel})`,
    type: "websocket",
    enabled: true,
    outputVariable,
    websocketNodeId: wsNodeId,
    websocketResourceId: emitter?.id,
    clientDeliveryProtocol: "WEBSOCKET",
    clientDeliveryEventName: eventName,
    clientDeliveryRoom: rooms?.[0],
    ...(emitter?.targetMappings && emitter.targetMappings.length > 0
      ? { clientDeliveryTargetMappings: emitter.targetMappings }
      : {}),
    clientDeliverySocketIo: {
      ...(emitter?.socketIo || {}),
      scope: emitter?.socketIo?.scope || "io",
      action: emitter?.action || emitter?.socketIo?.action || "emit",
      ...(emitterEvents.length > 0
        ? { eventName, eventNames: emitterEvents }
        : {}),
      ...(emitter?.namespace ? { namespace: emitter.namespace } : {}),
      ...(rooms && rooms.length > 0 ? { rooms } : {}),
      ...(exceptRooms && exceptRooms.length > 0 ? { exceptRooms } : {}),
      ...(emitter?.deliveryOptions?.volatile ? { volatile: true } : {}),
      ...(emitter?.deliveryOptions?.compress === false ? { compress: false } : {}),
      ...(emitter?.deliveryOptions?.localOnly ? { localOnly: true } : {}),
      ...(emitter?.deliveryOptions?.timeoutMs !== undefined
        ? { timeoutMs: emitter.deliveryOptions.timeoutMs }
        : {}),
      ...(emitter?.deliveryOptions?.ack
        ? { ack: emitter.deliveryOptions.ack }
        : {}),
    },
    inputBindings: fields
      .filter((f) => Boolean(f.name?.trim()))
      .map((f) => ({
        argName: f.name.trim(),
        source: { kind: "req_body" as const, field: f.name.trim() },
      })),
  };
}

/**
 * Handles connections involving a dedicated `WebSocketNode` (`type: "websocket"`):
 * 1. Service endpoint / event -> WebSocketNode (node or emitter handle): auto-adds a `"websocket"` step.
 * 2. WebSocketNode emitter (`ws-emit-out-*`) -> WebPage / PageRef: derives shared RealtimeConnection.
 * 3. WebSocketNode listener (`ws-listen-out-*`) -> ServiceNode: adds/syncs ServiceWebSocketListener.
 */
export function handleWebSocketNodeConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  const isSourceWs = sourceNode.type === "websocket";
  const isTargetWs = targetNode.type === "websocket";
  if (!isSourceWs && !isTargetWs) {
    return false;
  }

  const wsNode = isSourceWs ? sourceNode : targetNode;
  const otherNode = isSourceWs ? targetNode : sourceNode;
  const wsHandle = isSourceWs
    ? connection.sourceHandle
    : connection.targetHandle;
  const otherHandle = isSourceWs
    ? connection.targetHandle
    : connection.sourceHandle;

  const emitters: WebSocketEmitterItem[] = wsNode.data?.emitters || [];
  const listeners: WebSocketListenerItem[] = wsNode.data?.listeners || [];
  const emitterId = parseEmitterHandle(wsHandle);
  const listenerId = parseListenerHandle(wsHandle);
  const matchedEmitter = emitterId
    ? emitters.find((e) => e.id === emitterId)
    : undefined;
  const matchedListener = listenerId
    ? listeners.find((l) => l.id === listenerId)
    : undefined;

  // Case 1: WebSocketNode Emitter -> WebPage or PageRef
  if (
    isSourceWs &&
    (otherNode.type === "webPage" || otherNode.type === "page_ref")
  ) {
    const targetPageId =
      otherNode.type === "webPage"
        ? otherNode.id
        : otherNode.data?.targetPageId || otherNode.data?.pageRefId;

    const targetPage = targetPageId
      ? get().nodes.find((n) => n.id === targetPageId && n.type === "webPage")
      : undefined;

    if (targetPage) {
      const existingConns: RealtimeConnection[] =
        targetPage.data?.realtimeConnections || [];
      const connId = matchedEmitter
        ? `wsconn-${wsNode.id}-${matchedEmitter.id}`
        : `wsconn-${wsNode.id}`;

      const hostService = wsNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === wsNode.data?.hostServiceNodeId)
        : undefined;

      const derivedConn: RealtimeConnection = {
        id: connId,
        protocol: "WEBSOCKET",
        eventName: matchedEmitter?.name || "message",
        room: matchedEmitter?.rooms?.[0],
        description:
          matchedEmitter?.description ||
          `${wsNode.data?.label || "WebSocket"} stream`,
        sourceServiceNodeId: hostService?.id,
        sourceServiceLabel:
          hostService?.data?.label || wsNode.data?.label || "WebSocket",
        websocketNodeId: wsNode.id,
        websocketEmitterId: matchedEmitter?.id,
        socketIo: matchedEmitter
          ? {
              ...(matchedEmitter.socketIo || {}),
              scope: matchedEmitter.socketIo?.scope || "io",
              action: matchedEmitter.action || matchedEmitter.socketIo?.action || "emit",
              eventName: matchedEmitter.name,
              eventNames:
                matchedEmitter.eventNames && matchedEmitter.eventNames.length > 0
                  ? matchedEmitter.eventNames
                  : matchedEmitter.name
                    ? [matchedEmitter.name]
                    : undefined,
              namespace: matchedEmitter.namespace,
              rooms: matchedEmitter.rooms,
              exceptRooms: matchedEmitter.exceptRooms,
              ...matchedEmitter.deliveryOptions,
            }
          : undefined,
      };

      const filtered = existingConns.filter((c) => c.id !== connId);
      get().updateNode(targetPage.id, {
        data: {
          ...targetPage.data,
          realtimeConnections: [...filtered, derivedConn],
        },
      });
      toast.success(
        `Subscribed ${targetPage.data?.label || "page"} to WebSocket event "${derivedConn.eventName}"`,
      );
    }

    set((state) => ({
      edges: state.edges.map((e) =>
        e.id === newEdge.id
          ? {
              ...e,
              data: {
                ...e.data,
                isPushToClient: true,
              },
            }
          : e,
      ),
    }));
    return false;
  }

  // Case 2: WebSocketNode Listener -> ServiceNode (ServiceWebSocketList)
  if (
    isSourceWs &&
    otherNode.type === "service" &&
    (matchedListener || wsHandle?.startsWith("ws-listen-out-"))
  ) {
    const existingListeners: ServiceWebSocketListener[] =
      otherNode.data?.webSocketListeners || [];
    const listenerItem = matchedListener || listeners[0];
    if (listenerItem) {
      const entryId = `wsl-${wsNode.id}-${listenerItem.id}`;
      const existingEntry = existingListeners.find((l) => l.id === entryId);
      const hostService = wsNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === wsNode.data?.hostServiceNodeId)
        : undefined;

      const nextEntry: ServiceWebSocketListener = {
        ...existingEntry,
        id: entryId,
        name: listenerItem.name || "message",
        description: listenerItem.description,
        engine: wsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
        listenerMode: listenerItem.listenerMode || "on",
        namespace: listenerItem.namespace,
        rooms: listenerItem.rooms,
        ackEnabled: listenerItem.ackEnabled,
        payloadSchema: listenerItem.payloadSchema,
        ackSchema: listenerItem.ackSchema,
        sourceServiceNodeId: hostService?.id,
        sourceServiceLabel: wsNode.data?.label || hostService?.data?.label || "WebSocket",
        websocketNodeId: wsNode.id,
        websocketListenerId: listenerItem.id,
        pipelineSteps: existingEntry?.pipelineSteps || [],
      };

      const nextList = existingEntry
        ? existingListeners.map((l) => (l.id === entryId ? nextEntry : l))
        : [...existingListeners, nextEntry];

      get().updateNode(otherNode.id, {
        data: {
          ...otherNode.data,
          webSocketListeners: nextList,
        },
      });
      toast.success(
        `Added WebSocket listener "${nextEntry.name}" to ${otherNode.data?.label || "Service"}`,
      );
    }
    return false;
  }

  // Case 3: Service / Serverless / Worker endpoint or event -> WebSocketNode (emitter or node handle)
  const isServiceInvoker =
    otherNode.type === "service" ||
    otherNode.type === "serverless" ||
    otherNode.type === "worker";

  if (!isServiceInvoker) {
    return false;
  }

  // Auto-attach hostServiceNodeId if WebSocketNode is in attach mode and has no host yet
  if (
    wsNode.data?.attachMode !== "standalone" &&
    !wsNode.data?.hostServiceNodeId &&
    otherNode.type === "service"
  ) {
    get().updateNode(wsNode.id, {
      data: {
        ...wsNode.data,
        hostServiceNodeId: otherNode.id,
      },
    });
  }

  if (otherNode.type === "service") {
    ensureWsPackageInService({
      serviceNodeId: otherNode.id,
      engine: wsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
    });
  }

  const { endpointId, consumedEventId } = resolveServiceInvokerTarget(
    otherNode.id,
    otherHandle,
    get(),
  );

  const buildNextSteps = (existingSteps: PipelineStep[]): PipelineStep[] | null => {
    const alreadyExists = existingSteps.some(
      (s) =>
        s.type === "websocket" &&
        s.websocketNodeId === wsNode.id &&
        (!matchedEmitter || s.websocketResourceId === matchedEmitter.id),
    );
    if (alreadyExists) return null;

    const newStep = buildStepFromWebSocketEmitter({
      wsNodeId: wsNode.id,
      wsNodeLabel: wsNode.data?.label || "WebSocket",
      emitter: matchedEmitter,
      existingSteps,
    });

    return insertStepBeforeReturnResponse(existingSteps, newStep);
  };

  if (endpointId) {
    const endpoint = get().endpoints.find((e) => e.id === endpointId);
    if (!endpoint) return false;
    const nextSteps = buildNextSteps(endpoint.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEndpoint(endpointId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebSocket step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to ${endpoint.name || endpoint.type || "endpoint"}`,
      );
    }
  } else if (consumedEventId) {
    const event = (get().events || []).find((e) => e.id === consumedEventId);
    if (!event) return false;
    const nextSteps = buildNextSteps(event.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEvent(consumedEventId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebSocket step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to event "${event.name || consumedEventId}"`,
      );
    }
  }

  return false;
}
