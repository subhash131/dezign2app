import type {
  BackendEdge,
  BackendNode,
  ServiceWebSocketListener,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import type {
  EndpointWithNode,
  EventWithNode,
} from "@/lib/stores/backendCanvasStore";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  deleteRealtimeConnection,
  derivePageRealtimeConnections,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-realtime-config";

export interface MergedServerWsListener extends ServiceWebSocketListener {
  isDerived?: boolean;
  derivedSource?: "push_to_client" | "websocket_node";
}

function mergeWithWsNodeListener(
  wsNode: BackendNode,
  wsListener: WebSocketListenerItem,
  stored?: ServiceWebSocketListener,
  derivedSource?: MergedServerWsListener["derivedSource"],
): MergedServerWsListener {
  const id = stored?.id || `wsl-${wsNode.id}-${wsListener.id}`;
  const engine: "ws" | "socket.io" =
    wsNode.data?.engine === "ws" ? "ws" : "socket.io";
  const resolvedName =
    wsListener.eventName?.trim() ||
    wsListener.name?.trim() ||
    stored?.name ||
    "message";
  const resolvedRooms = wsListener.rooms?.length
    ? wsListener.rooms
    : stored?.rooms;
  const resolvedSteps =
    stored?.pipelineSteps && stored.pipelineSteps.length > 0
      ? stored.pipelineSteps
      : wsListener.pipelineSteps || stored?.pipelineSteps;

  return {
    ...stored,
    id,
    name: resolvedName,
    description: wsListener.description ?? stored?.description,
    engine,
    listenerMode:
      (wsListener.listenerMode as ServiceWebSocketListener["listenerMode"]) ||
      stored?.listenerMode ||
      "on",
    namespace: wsListener.namespace ?? stored?.namespace,
    rooms: resolvedRooms,
    ackEnabled: wsListener.ackEnabled ?? stored?.ackEnabled,
    payloadSchema: wsListener.payloadSchema ?? stored?.payloadSchema,
    ackSchema: wsListener.ackSchema ?? stored?.ackSchema,
    sourceServiceNodeId:
      wsNode.data?.hostServiceNodeId ?? stored?.sourceServiceNodeId,
    sourceServiceLabel:
      wsNode.data?.label || stored?.sourceServiceLabel || "WebSocket",
    websocketNodeId: wsNode.id,
    websocketListenerId: wsListener.id,
    pipelineSteps: resolvedSteps,
    isDerived: Boolean(derivedSource),
    derivedSource,
  };
}

/**
 * Resolves all WebSocket listeners for a ServiceNode by merging:
 * 1. Upstream `push_to_client` / `langgraph_invoke` WebSocket streams targeting this service.
 * 2. Server listeners (`data.listeners`) from attached WebSocketNodes (`hostServiceNodeId === nodeId`).
 * 3. Manually stored `serviceNode.data.webSocketListeners` (enriching any linked to a WebSocketNode).
 */
export function resolveServiceWebSocketListeners({
  nodeId,
  storedListeners = [],
  nodes,
  edges,
  events,
  endpoints,
}: {
  nodeId: string;
  storedListeners?: ServiceWebSocketListener[];
  nodes: BackendNode[];
  edges: BackendEdge[];
  events: EventWithNode[];
  endpoints: EndpointWithNode[];
}): MergedServerWsListener[] {
  const derivedIncoming = derivePageRealtimeConnections({
    nodeId,
    nodes,
    edges,
    events,
    endpoints,
    dedupeEmbeddedServiceItems: true,
  }).filter((c) => {
    const proto = String(c.protocol || "").toUpperCase();
    return (
      c.sourceServiceNodeId !== nodeId &&
      (proto === "WEBSOCKET" || proto === "WS" || proto === "WEBRTC")
    );
  });

  const storedById = new Map((storedListeners || []).map((l) => [l.id, l]));
  const storedByWsKey = new Map<string, ServiceWebSocketListener>();
  for (const l of storedListeners || []) {
    if (l.websocketNodeId && l.websocketListenerId) {
      storedByWsKey.set(`${l.websocketNodeId}::${l.websocketListenerId}`, l);
    }
  }

  const consumedStoredIds = new Set<string>();

  const fromPushDerived: MergedServerWsListener[] = derivedIncoming.map((d) => {
    const stored = storedById.get(d.id);
    if (stored) consumedStoredIds.add(stored.id);
    return {
      ...stored,
      id: d.id,
      name: stored?.name || d.eventName || d.sourceItemName || "message",
      engine: stored?.engine || "socket.io",
      listenerMode: stored?.listenerMode || "on",
      sourceServiceNodeId: d.sourceServiceNodeId,
      sourceServiceLabel: d.sourceServiceLabel,
      sourceItemId: d.sourceEventId,
      sourceItemName: d.sourceItemName,
      sourceItemType: d.sourceItemType,
      rooms: stored?.rooms?.length ? stored.rooms : d.room ? [d.room] : undefined,
      description: stored?.description || d.description,
      isDerived: true,
      derivedSource: "push_to_client",
    };
  });

  // Map WebSocketNodeConfig server listeners (`data.listeners`) for attached WebSocketNodes
  const fromWsNodes: MergedServerWsListener[] = [];
  for (const wsNode of nodes) {
    if (
      wsNode.type !== "websocket" ||
      wsNode.data?.attachMode === "standalone" ||
      wsNode.data?.hostServiceNodeId !== nodeId
    ) {
      continue;
    }
    const wsListeners: WebSocketListenerItem[] = wsNode.data?.listeners || [];
    for (const wsListener of wsListeners) {
      const deterministicId = `wsl-${wsNode.id}-${wsListener.id}`;
      const stored =
        storedById.get(deterministicId) ||
        storedByWsKey.get(`${wsNode.id}::${wsListener.id}`);
      if (stored) consumedStoredIds.add(stored.id);
      fromWsNodes.push(
        mergeWithWsNodeListener(wsNode, wsListener, stored, "websocket_node"),
      );
    }
  }

  const wsNodeById = new Map(
    nodes.filter((n) => n.type === "websocket").map((n) => [n.id, n]),
  );

  const manualOrEdgeLinked: MergedServerWsListener[] = (storedListeners || [])
    .filter((l) => !consumedStoredIds.has(l.id))
    .map((l) => {
      if (l.websocketNodeId && l.websocketListenerId) {
        const wsNode = wsNodeById.get(l.websocketNodeId);
        const wsListener =
          wsNode?.data?.listeners?.find(
            (item) => item.id === l.websocketListenerId,
          ) ||
          wsNode?.data?.clientListeners?.find(
            (item) => item.id === l.websocketListenerId,
          );
        if (wsNode && wsListener) {
          return mergeWithWsNodeListener(wsNode, wsListener, l, undefined);
        }
      }
      const srcNode = l.sourceServiceNodeId
        ? nodes.find((n) => n.id === l.sourceServiceNodeId)
        : undefined;
      return {
        ...l,
        sourceServiceLabel: srcNode?.data?.label || l.sourceServiceLabel,
        isDerived: false,
      };
    });

  return [...fromPushDerived, ...fromWsNodes, ...manualOrEdgeLinked];
}

/**
 * Deletes a ServiceWebSocketListener from a ServiceNode, cleaning up any derived
 * upstream push connection, attached WebSocketNode server listener, or canvas edges.
 */
export function deleteServiceWebSocketListener({
  nodeId,
  listener,
  fallbackListeners = [],
}: {
  nodeId: string;
  listener: Pick<
    MergedServerWsListener,
    "id" | "isDerived" | "derivedSource" | "websocketNodeId" | "websocketListenerId"
  >;
  fallbackListeners?: ServiceWebSocketListener[];
}): void {
  const store = useBackendCanvasStore.getState();

  if (listener.isDerived && listener.derivedSource !== "websocket_node") {
    deleteRealtimeConnection({
      connId: listener.id,
      nodeId,
      store,
    });
  }

  if (
    listener.derivedSource === "websocket_node" &&
    listener.websocketNodeId &&
    listener.websocketListenerId
  ) {
    const wsNode = store.nodes.find(
      (n) => n.id === listener.websocketNodeId && n.type === "websocket",
    );
    if (
      wsNode?.data &&
      wsNode.data.attachMode !== "standalone" &&
      wsNode.data.hostServiceNodeId === nodeId
    ) {
      const currentWsListeners = wsNode.data.listeners || [];
      store.updateNode(wsNode.id, {
        data: {
          ...wsNode.data,
          listeners: currentWsListeners.filter(
            (item) => item.id !== listener.websocketListenerId,
          ),
        },
      });
    }
  }

  const latestNode = store.nodes.find((n) => n.id === nodeId);
  const latestListeners: ServiceWebSocketListener[] =
    latestNode?.data?.webSocketListeners || fallbackListeners;
  if (latestNode?.data && latestListeners.some((l) => l.id === listener.id)) {
    store.updateNode(nodeId, {
      data: {
        ...latestNode.data,
        webSocketListeners: latestListeners.filter((l) => l.id !== listener.id),
      },
    });
  }

  store.edges
    .filter(
      (e) =>
        e.target === nodeId &&
        (e.targetHandle === `ws-listen-in-${listener.id}` ||
          (listener.websocketNodeId &&
            listener.websocketListenerId &&
            e.source === listener.websocketNodeId &&
            (e.sourceHandle === `ws-listen-out-${listener.websocketListenerId}` ||
              e.sourceHandle === `ws-client-listen-out-${listener.websocketListenerId}`))),
    )
    .forEach((e) => store.deleteEdge(e.id));

  if (
    store.activeConfigItem?.type === "serviceWebSocket" &&
    store.activeConfigItem.id === listener.id
  ) {
    store.setActiveConfigItem(null);
  }
}

/**
 * Ensures a canvas edge connects a WebSocketNode listener handle (`ws-listen-out-*` or
 * `ws-client-listen-out-*`) to a ServiceNode WebSocket listener handle (`ws-listen-in-*`),
 * removing any stale WebSocket->Service edge for that service listener handle.
 */
export function syncServiceWsListenerEdge({
  serviceNodeId,
  serviceListenerId,
  websocketNodeId,
  websocketListenerId,
  isClientListener,
}: {
  serviceNodeId: string;
  serviceListenerId: string;
  websocketNodeId?: string;
  websocketListenerId?: string;
  isClientListener?: boolean;
}): void {
  const store = useBackendCanvasStore.getState();
  const targetHandle = `ws-listen-in-${serviceListenerId}`;
  const legacyTargetHandle = `rtc-in-${serviceListenerId}`;
  const wsNodeIds = new Set(
    store.nodes.filter((n) => n.type === "websocket").map((n) => n.id),
  );

  const wsNode = websocketNodeId
    ? store.nodes.find((n) => n.id === websocketNodeId && n.type === "websocket")
    : undefined;
  const serviceNode = store.nodes.find((n) => n.id === serviceNodeId);

  const resolvedIsClient =
    isClientListener !== undefined
      ? isClientListener
      : Boolean(
          wsNode &&
            websocketListenerId &&
            !wsNode.data?.listeners?.some((l) => l.id === websocketListenerId) &&
            wsNode.data?.clientListeners?.some((l) => l.id === websocketListenerId),
        );

  const expectedSourceHandle =
    websocketNodeId && websocketListenerId
      ? `${resolvedIsClient ? "ws-client-listen-out-" : "ws-listen-out-"}${websocketListenerId}`
      : undefined;

  for (const edge of store.edges) {
    if (
      edge.target === serviceNodeId &&
      (edge.targetHandle === targetHandle || edge.targetHandle === legacyTargetHandle) &&
      wsNodeIds.has(edge.source)
    ) {
      const matchesTarget =
        Boolean(expectedSourceHandle) &&
        edge.targetHandle === targetHandle &&
        edge.source === websocketNodeId &&
        edge.sourceHandle === expectedSourceHandle;
      if (!matchesTarget) {
        store.deleteEdge(edge.id);
      }
    }
  }

  if (!wsNode || !serviceNode || !expectedSourceHandle) {
    return;
  }

  const alreadyExists = useBackendCanvasStore.getState().edges.some(
    (e) =>
      e.source === wsNode.id &&
      e.target === serviceNode.id &&
      e.sourceHandle === expectedSourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (alreadyExists) return;

  store.addEdge({
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: wsNode.id,
    target: serviceNode.id,
    sourceHandle: expectedSourceHandle,
    targetHandle,
    type: "connection",
  });
}

/**
 * Syncs edges for all server listeners of a WebSocketNode when its host service or attach mode changes.
 */
export function syncHostServiceWsEdges({
  websocketNodeId,
  previousHostServiceNodeId,
  nextHostServiceNodeId,
  attachMode,
  listeners = [],
}: {
  websocketNodeId: string;
  previousHostServiceNodeId?: string;
  nextHostServiceNodeId?: string;
  attachMode?: string;
  listeners?: WebSocketListenerItem[];
}): void {
  const store = useBackendCanvasStore.getState();

  if (
    previousHostServiceNodeId &&
    (attachMode === "standalone" || previousHostServiceNodeId !== nextHostServiceNodeId)
  ) {
    const oldService = store.nodes.find((n) => n.id === previousHostServiceNodeId);
    const oldStoredIds = new Set(
      (oldService?.data?.webSocketListeners || []).map((l) => l.id),
    );
    for (const edge of store.edges) {
      if (
        edge.source === websocketNodeId &&
        edge.target === previousHostServiceNodeId &&
        edge.sourceHandle?.startsWith("ws-listen-out-") &&
        (edge.targetHandle?.startsWith(`ws-listen-in-wsl-${websocketNodeId}-`) ||
          edge.targetHandle?.startsWith(`rtc-in-wsl-${websocketNodeId}-`))
      ) {
        const listenerId = edge.targetHandle.replace(/^(?:ws-listen-in-|rtc-in-)/, "");
        if (!oldStoredIds.has(listenerId)) {
          store.deleteEdge(edge.id);
        }
      }
    }
  }

  if (attachMode === "standalone" || !nextHostServiceNodeId) {
    return;
  }

  for (const l of listeners) {
    syncServiceWsListenerEdge({
      serviceNodeId: nextHostServiceNodeId,
      serviceListenerId: `wsl-${websocketNodeId}-${l.id}`,
      websocketNodeId,
      websocketListenerId: l.id,
      isClientListener: false,
    });
  }
}
