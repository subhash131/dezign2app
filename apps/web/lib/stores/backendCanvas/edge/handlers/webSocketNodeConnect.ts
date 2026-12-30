import {
  PipelineStep,
  RealtimeConnection,
  ServiceWebSocketListener,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { buildStepFromWebSocketEmitter } from "@/lib/utils/pipeline-validation/webSocketEmitStepBuilder";
import { toast } from "sonner";
import { ConnectionContext } from "../types";
import { ensureWsPackageInService } from "../../packageTypesSync";
import {
  insertStepBeforeReturnResponse,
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

function parseClientEmitterHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^ws-client-emit-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function parseClientListenerHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^ws-client-listen-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function resolveOrCreateWebSocketEmitStep({
  existingSteps,
  wsNode,
  matchedEmitter,
  insertBeforeReturn,
}: {
  existingSteps: PipelineStep[];
  wsNode: ConnectionContext["sourceNode"];
  matchedEmitter?: WebSocketEmitterItem;
  insertBeforeReturn: boolean;
}): { step: PipelineStep; nextSteps: PipelineStep[] | null } {
  const existingStep = existingSteps.find(
    (s) =>
      s.type === "websocket_emit" &&
      s.websocketNodeId === wsNode.id &&
      (!matchedEmitter || s.websocketResourceId === matchedEmitter.id),
  );
  if (existingStep) {
    return { step: existingStep, nextSteps: null };
  }

  const newStep = buildStepFromWebSocketEmitter({
    wsNodeId: wsNode.id,
    wsNodeLabel: wsNode.data?.label || "WebSocket",
    emitter: matchedEmitter,
    existingSteps,
  });

  const nextSteps = insertBeforeReturn
    ? insertStepBeforeReturnResponse(existingSteps, newStep)
    : [...existingSteps, newStep];

  return { step: newStep, nextSteps };
}

function rewireEdgeToWsOutHandle({
  set,
  get,
  newEdge,
  invokerNodeId,
  wsNodeId,
  wsHandle,
  stepId,
}: {
  set: ConnectionContext["set"];
  get: ConnectionContext["get"];
  newEdge: ConnectionContext["newEdge"];
  invokerNodeId: string;
  wsNodeId: string;
  wsHandle?: string | null;
  stepId: string;
}): void {
  const currentEdges = get().edges;
  if (!currentEdges.some((e) => e.id === newEdge.id)) return;

  const targetHandle = wsHandle ?? newEdge.targetHandle ?? null;
  const sourceHandle = `ws-out-${stepId}`;
  const hasDuplicate = currentEdges.some(
    (e) =>
      e.id !== newEdge.id &&
      e.source === invokerNodeId &&
      e.target === wsNodeId &&
      (e.sourceHandle ?? null) === sourceHandle &&
      (e.targetHandle ?? null) === targetHandle,
  );

  if (hasDuplicate) {
    set({
      edges: currentEdges.filter((e) => e.id !== newEdge.id),
      pendingEdgeUpserts: get().pendingEdgeUpserts.filter(
        (e) => e.id !== newEdge.id,
      ),
    });
    return;
  }

  const normalizedEdge = {
    ...newEdge,
    source: invokerNodeId,
    target: wsNodeId,
    sourceHandle,
    targetHandle,
  };

  set({
    edges: currentEdges.map((e) => (e.id === newEdge.id ? normalizedEdge : e)),
    pendingEdgeUpserts: get().pendingEdgeUpserts.map((e) =>
      e.id === newEdge.id ? normalizedEdge : e,
    ),
  });
}

/**
 * Handles connections involving a dedicated `WebSocketNode` (`type: "websocket"`):
 * 0. WebSocketNode <-> WebSocketNode emitter-to-consumer mapping (`ws-emit-out-*` -> `ws-client-listen-in-*`, `ws-client-emit-out-*` -> `ws-listen-in-*`).
 * 1. WebSocketNode (`ws-emit-out-*` / `ws-client-listen-out-*`) -> WebPage / PageRef: derives shared RealtimeConnection.
 * 1b. WebPage (`ws-client-listen-out-*`) -> WebSocketNode (`ws-client-listen-in-*`): maps WebPageWebSocketListener & enables websocketEnabled.
 * 2. WebSocketNode (`ws-client-listen-out-*` / `ws-listen-out-*`) -> ServiceNode (node/ws-listen-in handle): adds/syncs ServiceWebSocketListener.
 * 3. Service endpoint / event -> WebSocketNode (`ws-node-in` / `ws-emit-in-*` / `ws-client-emit-in-*`): auto-adds a `"websocket"` step.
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

  // Case 0: WebSocketNode -> WebSocketNode mapping (e.g. server emitter -> client consumer, or client emitter -> server consumer)
  if (isSourceWs && isTargetWs) {
    const srcHandle = connection.sourceHandle;
    const tgtHandle = connection.targetHandle;
    const srcEmitterId = parseEmitterHandle(srcHandle);
    const srcClientEmitterId = parseClientEmitterHandle(srcHandle);
    const srcListenerId = parseListenerHandle(srcHandle);
    const srcClientListenerId = parseClientListenerHandle(srcHandle);
    const tgtClientListenerId = parseClientListenerHandle(tgtHandle);
    const tgtListenerId = parseListenerHandle(tgtHandle);
    const tgtEmitterId = parseEmitterHandle(tgtHandle);
    const tgtClientEmitterId = parseClientEmitterHandle(tgtHandle);
    const isTargetEmitNode =
      Boolean(tgtEmitterId || tgtClientEmitterId) ||
      tgtHandle === "ws-node-in";

    if (srcEmitterId && tgtClientListenerId) {
      const srcEmitter = (sourceNode.data?.emitters || []).find(
        (e) => e.id === srcEmitterId,
      );
      const tgtClientListeners: WebSocketListenerItem[] =
        targetNode.data?.clientListeners || [];
      const tgtListener = tgtClientListeners.find(
        (l) => l.id === tgtClientListenerId,
      );
      if (srcEmitter && tgtListener) {
        const syncedEventName =
          srcEmitter.eventNames?.[0]?.trim() || srcEmitter.name?.trim();
        const shouldSyncName =
          !tgtListener.name || tgtListener.name === "message";
        const shouldSyncEventName = !tgtListener.eventName?.trim();
        if ((shouldSyncName || shouldSyncEventName) && syncedEventName) {
          get().updateNode(targetNode.id, {
            data: {
              ...targetNode.data,
              clientListeners: tgtClientListeners.map((l) =>
                l.id === tgtListener.id
                  ? {
                      ...l,
                      ...(shouldSyncName ? { name: syncedEventName } : {}),
                      ...(shouldSyncEventName
                        ? { eventName: syncedEventName }
                        : {}),
                      ...(srcEmitter.namespace && !l.namespace
                        ? { namespace: srcEmitter.namespace }
                        : {}),
                      ...(srcEmitter.rooms?.length && !l.rooms?.length
                        ? { rooms: srcEmitter.rooms }
                        : {}),
                      ...(srcEmitter.payloadSchema && !l.payloadSchema
                        ? { payloadSchema: srcEmitter.payloadSchema }
                        : {}),
                    }
                  : l,
              ),
            },
          });
        }
        toast.success(
          `Mapped server emitter "${srcEmitter.name || "event"}" to client consumer`,
        );
      }
    } else if (srcClientEmitterId && tgtListenerId) {
      const srcClientEmitter = (sourceNode.data?.clientEmitters || []).find(
        (e) => e.id === srcClientEmitterId,
      );
      const tgtListeners: WebSocketListenerItem[] =
        targetNode.data?.listeners || [];
      const tgtListener = tgtListeners.find((l) => l.id === tgtListenerId);
      if (srcClientEmitter && tgtListener) {
        const shouldSyncName =
          !tgtListener.name || tgtListener.name === "message";
        if (shouldSyncName && srcClientEmitter.name) {
          get().updateNode(targetNode.id, {
            data: {
              ...targetNode.data,
              listeners: tgtListeners.map((l) =>
                l.id === tgtListener.id
                  ? {
                      ...l,
                      name: srcClientEmitter.name,
                      ...(srcClientEmitter.namespace && !l.namespace
                        ? { namespace: srcClientEmitter.namespace }
                        : {}),
                      ...(srcClientEmitter.rooms?.length && !l.rooms?.length
                        ? { rooms: srcClientEmitter.rooms }
                        : {}),
                      ...(srcClientEmitter.payloadSchema && !l.payloadSchema
                        ? { payloadSchema: srcClientEmitter.payloadSchema }
                        : {}),
                    }
                  : l,
              ),
            },
          });
        }
        toast.success(
          `Mapped client emitter "${srcClientEmitter.name || "event"}" to server consumer`,
        );
      }
    } else if ((srcListenerId || srcClientListenerId) && isTargetEmitNode) {
      const isClientConsumer = Boolean(srcClientListenerId);
      const consumerId = srcClientListenerId || srcListenerId!;
      const listKey = isClientConsumer ? "clientListeners" : "listeners";
      const consumerList: WebSocketListenerItem[] = Array.isArray(
        sourceNode.data?.[listKey],
      )
        ? sourceNode.data[listKey]
        : [];
      const consumerItem = consumerList.find((l) => l.id === consumerId);
      if (consumerItem) {
        const matchedTargetEmitter = tgtEmitterId
          ? (targetNode.data?.emitters || []).find((e) => e.id === tgtEmitterId)
          : tgtClientEmitterId
            ? (targetNode.data?.clientEmitters || []).find(
                (e) => e.id === tgtClientEmitterId,
              )
            : undefined;
        const { step, nextSteps } = resolveOrCreateWebSocketEmitStep({
          existingSteps: consumerItem.pipelineSteps ?? [],
          wsNode: targetNode,
          matchedEmitter: matchedTargetEmitter,
          insertBeforeReturn: false,
        });
        if (nextSteps) {
          get().updateNode(sourceNode.id, {
            data: {
              ...sourceNode.data,
              [listKey]: consumerList.map((l) =>
                l.id === consumerId ? { ...l, pipelineSteps: nextSteps } : l,
              ),
            },
          });
          toast.success(
            `Added WebSocket step${matchedTargetEmitter?.name ? ` (${matchedTargetEmitter.name})` : ""} to listener "${consumerItem.name || consumerId}"`,
          );
        }
        rewireEdgeToWsOutHandle({
          set,
          get,
          newEdge,
          invokerNodeId: sourceNode.id,
          wsNodeId: targetNode.id,
          wsHandle: tgtHandle,
          stepId: step.id,
        });
      }
    }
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
  const clientEmitters: WebSocketEmitterItem[] =
    wsNode.data?.clientEmitters || [];
  const listeners: WebSocketListenerItem[] = wsNode.data?.listeners || [];
  const clientListeners: WebSocketListenerItem[] =
    wsNode.data?.clientListeners || [];

  const emitterId = parseEmitterHandle(wsHandle);
  const clientEmitterId = parseClientEmitterHandle(wsHandle);
  const listenerId = parseListenerHandle(wsHandle);
  const clientListenerId = parseClientListenerHandle(wsHandle);

  const matchedEmitter = emitterId
    ? emitters.find((e) => e.id === emitterId)
    : clientEmitterId
      ? clientEmitters.find((e) => e.id === clientEmitterId)
      : undefined;
  const matchedListener = listenerId
    ? listeners.find((l) => l.id === listenerId)
    : undefined;
  const matchedClientListener = clientListenerId
    ? clientListeners.find((l) => l.id === clientListenerId)
    : undefined;

  // Case 1a: WebSocketNode client listener (`ws-client-listen-out-*`) -> WebPage subscription (`ws-client-listen-in-*`)
  if (
    isSourceWs &&
    otherNode.type === "webPage" &&
    wsHandle?.startsWith("ws-client-listen-out-") &&
    otherHandle?.startsWith("ws-client-listen-in-") &&
    matchedClientListener
  ) {
    const wlMappingId = otherHandle.slice("ws-client-listen-in-".length);
    const existingListeners = otherNode.data?.websocketListeners || [];
    const hasExisting = existingListeners.some((l) => l.id === wlMappingId);
    const nextListeners = hasExisting
      ? existingListeners.map((l) =>
          l.id === wlMappingId
            ? {
                ...l,
                websocketNodeId: wsNode.id,
                websocketListenerId: matchedClientListener.id,
                eventName: matchedClientListener.name || l.eventName,
              }
            : l,
        )
      : [
          ...existingListeners,
          {
            id: wlMappingId,
            websocketNodeId: wsNode.id,
            websocketListenerId: matchedClientListener.id,
            eventName: matchedClientListener.name,
          },
        ];

    get().updateNode(otherNode.id, {
      data: {
        ...otherNode.data,
        websocketEnabled: true,
        websocketListeners: nextListeners,
      },
    });
    toast.success(
      `Subscribed ${otherNode.data?.label || "page"} to "${matchedClientListener.name || "WebSocket"}"`,
    );
    return false;
  }

  // Case 1: WebSocketNode Server Emitter or Client Consumer -> WebPage or PageRef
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
      const activeContract = matchedClientListener || matchedEmitter;
      const connId = activeContract
        ? `wsconn-${wsNode.id}-${activeContract.id}`
        : `wsconn-${wsNode.id}`;

      const hostService = wsNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === wsNode.data?.hostServiceNodeId)
        : undefined;

      const clientListenerEventName =
        matchedClientListener?.eventName?.trim() ||
        matchedClientListener?.name ||
        "message";
      const derivedConn: RealtimeConnection = matchedClientListener
        ? {
            id: connId,
            protocol: "WEBSOCKET",
            eventName: clientListenerEventName,
            room: matchedClientListener.rooms?.[0],
            description:
              matchedClientListener.description ||
              `${wsNode.data?.label || "WebSocket"} client listener`,
            sourceServiceNodeId: hostService?.id,
            sourceServiceLabel:
              hostService?.data?.label || wsNode.data?.label || "WebSocket",
            websocketNodeId: wsNode.id,
            websocketEmitterId: matchedClientListener.id,
            socketIo: {
              scope: "client",
              action: "emit",
              eventName: clientListenerEventName,
              ...(clientListenerEventName
                ? { eventNames: [clientListenerEventName] }
                : {}),
              namespace: matchedClientListener.namespace,
              rooms: matchedClientListener.rooms,
            },
          }
        : {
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
                  action:
                    matchedEmitter.action ||
                    matchedEmitter.socketIo?.action ||
                    "emit",
                  eventName: matchedEmitter.name,
                  eventNames:
                    matchedEmitter.eventNames &&
                    matchedEmitter.eventNames.length > 0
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

  // Case 2: WebSocketNode Client Consumer (or legacy Listener) -> ServiceNode (ServiceWebSocketList)
  const isTargetingSpecificServiceItem = Boolean(
    otherHandle?.startsWith("endpoint-in-") ||
      otherHandle?.startsWith("consumedEvents-in-"),
  );
  if (
    isSourceWs &&
    otherNode.type === "service" &&
    !isTargetingSpecificServiceItem &&
    (matchedClientListener ||
      matchedListener ||
      wsHandle?.startsWith("ws-client-listen-out-") ||
      wsHandle?.startsWith("ws-listen-out-"))
  ) {
    const existingListeners: ServiceWebSocketListener[] =
      otherNode.data?.webSocketListeners || [];
    const listenerItem =
      matchedClientListener ||
      matchedListener ||
      (wsHandle?.startsWith("ws-client-listen-out-")
        ? clientListeners[0]
        : listeners[0]);
    if (listenerItem) {
      const explicitTargetId = otherHandle?.startsWith("ws-listen-in-")
        ? otherHandle.slice("ws-listen-in-".length)
        : undefined;
      const explicitTargetEntry = explicitTargetId
        ? existingListeners.find((l) => l.id === explicitTargetId)
        : undefined;
      const entryId = explicitTargetEntry
        ? explicitTargetEntry.id
        : `wsl-${wsNode.id}-${listenerItem.id}`;
      const existingEntry =
        explicitTargetEntry || existingListeners.find((l) => l.id === entryId);
      const hostService = wsNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === wsNode.data?.hostServiceNodeId)
        : undefined;

      const nextEntry: ServiceWebSocketListener = {
        ...existingEntry,
        id: entryId,
        name: listenerItem.eventName?.trim() || listenerItem.name || "message",
        description: listenerItem.description,
        engine: wsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
        listenerMode: listenerItem.listenerMode || "on",
        namespace: listenerItem.namespace,
        rooms: listenerItem.rooms,
        ackEnabled: listenerItem.ackEnabled,
        payloadSchema: listenerItem.payloadSchema,
        ackSchema: listenerItem.ackSchema,
        sourceServiceNodeId: hostService?.id,
        sourceServiceLabel:
          wsNode.data?.label || hostService?.data?.label || "WebSocket",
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

  // Case 2b: Outbound listener/emitter handles from WebSocketNode into a service endpoint/event should not add an emit step
  if (
    isSourceWs &&
    (wsHandle?.startsWith("ws-listen-out-") ||
      wsHandle?.startsWith("ws-client-emit-out-") ||
      wsHandle?.startsWith("ws-client-listen-out-") ||
      wsHandle?.startsWith("ws-emit-out-"))
  ) {
    return false;
  }

  // Case 2c: WebPage subscription (`ws-client-listen-out-*`) -> WebSocketNode client listener (`ws-client-listen-in-*`)
  if (
    !isSourceWs &&
    otherNode.type === "webPage" &&
    otherHandle?.startsWith("ws-client-listen-out-") &&
    wsHandle?.startsWith("ws-client-listen-in-") &&
    matchedClientListener
  ) {
    const wlMappingId = otherHandle.slice("ws-client-listen-out-".length);
    const existingListeners = otherNode.data?.websocketListeners || [];
    const hasExisting = existingListeners.some((l) => l.id === wlMappingId);
    const nextListeners = hasExisting
      ? existingListeners.map((l) =>
          l.id === wlMappingId
            ? {
                ...l,
                websocketNodeId: wsNode.id,
                websocketListenerId: matchedClientListener.id,
                eventName: matchedClientListener.name || l.eventName,
              }
            : l,
        )
      : [
          ...existingListeners,
          {
            id: wlMappingId,
            websocketNodeId: wsNode.id,
            websocketListenerId: matchedClientListener.id,
            eventName: matchedClientListener.name,
          },
        ];

    get().updateNode(otherNode.id, {
      data: {
        ...otherNode.data,
        websocketEnabled: true,
        websocketListeners: nextListeners,
      },
    });
    toast.success(
      `Subscribed ${otherNode.data?.label || "page"} to "${matchedClientListener.name || "WebSocket"}"`,
    );
    return false;
  }

  // Case 3: Service / Serverless / Worker / API Gateway endpoint or event -> WebSocketNode (emitter or node handle)
  const isServiceInvoker =
    otherNode.type === "service" ||
    otherNode.type === "serverless" ||
    otherNode.type === "worker" ||
    otherNode.type === "api_gateway";

  if (!isServiceInvoker) {
    return false;
  }

  if (
    wsHandle?.startsWith("ws-listen-in-") ||
    wsHandle?.startsWith("ws-client-listen-in-")
  ) {
    return false;
  }

  const isClientEmitTarget = Boolean(
    wsHandle?.startsWith("ws-client-emit-in-"),
  );

  // Auto-attach hostServiceNodeId if WebSocketNode is in attach mode and has no host yet (for server emitters)
  if (
    !isClientEmitTarget &&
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

  if (endpointId) {
    const endpoint = get().endpoints.find((e) => e.id === endpointId);
    if (!endpoint) return false;
    const { step, nextSteps } = resolveOrCreateWebSocketEmitStep({
      existingSteps: endpoint.pipelineSteps ?? [],
      wsNode,
      matchedEmitter,
      insertBeforeReturn: true,
    });
    if (nextSteps) {
      get().updateEndpoint(endpointId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebSocket step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to ${endpoint.name || endpoint.type || "endpoint"}`,
      );
    }
    rewireEdgeToWsOutHandle({
      set,
      get,
      newEdge,
      invokerNodeId: otherNode.id,
      wsNodeId: wsNode.id,
      wsHandle,
      stepId: step.id,
    });
  } else if (consumedEventId) {
    const event = (get().events || []).find((e) => e.id === consumedEventId);
    if (!event) return false;
    const { step, nextSteps } = resolveOrCreateWebSocketEmitStep({
      existingSteps: event.pipelineSteps ?? [],
      wsNode,
      matchedEmitter,
      insertBeforeReturn: true,
    });
    if (nextSteps) {
      get().updateEvent(consumedEventId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebSocket step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to event "${event.name || consumedEventId}"`,
      );
    }
    rewireEdgeToWsOutHandle({
      set,
      get,
      newEdge,
      invokerNodeId: otherNode.id,
      wsNodeId: wsNode.id,
      wsHandle,
      stepId: step.id,
    });
  }

  return false;
}
