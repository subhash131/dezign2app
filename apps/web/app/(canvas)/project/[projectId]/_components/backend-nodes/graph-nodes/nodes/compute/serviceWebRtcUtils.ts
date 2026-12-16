import type {
  BackendEdge,
  BackendNode,
  ServiceWebRtcListener,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export interface MergedServerWebRtcListener extends ServiceWebRtcListener {
  isDerived?: boolean;
  derivedSource?: "webrtc_node";
}

function mergeWithWebRtcNodeListener(
  rtcNode: BackendNode,
  rtcListener: WebRtcListenerItem,
  stored?: ServiceWebRtcListener,
): MergedServerWebRtcListener {
  const id = stored?.id || `rtcl-${rtcNode.id}-${rtcListener.id}`;
  const signalingTransport: "websocket" | "http-sse" =
    rtcNode.data?.signalingTransport === "http-sse" ? "http-sse" : "websocket";
  const resolvedName =
    rtcListener.eventName?.trim() ||
    rtcListener.name?.trim() ||
    stored?.name ||
    "message";
  const resolvedRooms = rtcListener.rooms?.length
    ? rtcListener.rooms
    : stored?.rooms;
  const resolvedSteps =
    stored?.pipelineSteps && stored.pipelineSteps.length > 0
      ? stored.pipelineSteps
      : rtcListener.pipelineSteps || stored?.pipelineSteps;

  return {
    ...stored,
    id,
    name: resolvedName,
    description: rtcListener.description ?? stored?.description,
    signalingTransport,
    listenerMode:
      (rtcListener.listenerMode as ServiceWebRtcListener["listenerMode"]) ||
      stored?.listenerMode ||
      "message",
    dataChannelLabel: rtcListener.dataChannelLabel ?? stored?.dataChannelLabel,
    rooms: resolvedRooms,
    payloadSchema: rtcListener.payloadSchema ?? stored?.payloadSchema,
    ackSchema: rtcListener.ackSchema ?? stored?.ackSchema,
    sourceServiceNodeId:
      rtcNode.data?.hostServiceNodeId ?? stored?.sourceServiceNodeId,
    sourceServiceLabel:
      rtcNode.data?.label || stored?.sourceServiceLabel || "WebRTC",
    webrtcNodeId: rtcNode.id,
    webrtcListenerId: rtcListener.id,
    pipelineSteps: resolvedSteps,
    isDerived: true,
    derivedSource: "webrtc_node",
  };
}

/**
 * Resolves all WebRTC listeners for a ServiceNode by merging attached WebRtcNode
 * server listeners (`hostServiceNodeId === nodeId`) and stored `serviceNode.data.webRtcListeners`.
 */
export function resolveServiceWebRtcListeners({
  nodeId,
  storedListeners = [],
  nodes,
  edges,
}: {
  nodeId: string;
  storedListeners?: ServiceWebRtcListener[];
  nodes: BackendNode[];
  edges: BackendEdge[];
}): MergedServerWebRtcListener[] {
  const result: MergedServerWebRtcListener[] = [];
  const consumedStoredIds = new Set<string>();
  const storedByRtcKey = new Map<string, ServiceWebRtcListener>();

  for (const l of storedListeners) {
    if (l.webrtcNodeId && l.webrtcListenerId) {
      storedByRtcKey.set(`${l.webrtcNodeId}::${l.webrtcListenerId}`, l);
    }
  }

  const rtcNodesById = new Map(
    nodes.filter((n) => n.type === "webrtc").map((n) => [n.id, n]),
  );

  for (const rtcNode of rtcNodesById.values()) {
    const isAttachedToService =
      rtcNode.data?.attachMode !== "standalone" &&
      rtcNode.data?.hostServiceNodeId === nodeId;
    if (!isAttachedToService) continue;

    for (const rtcListener of rtcNode.data?.rtcListeners || []) {
      const stored = storedByRtcKey.get(`${rtcNode.id}::${rtcListener.id}`);
      if (stored) consumedStoredIds.add(stored.id);
      result.push(mergeWithWebRtcNodeListener(rtcNode, rtcListener, stored));
    }
  }

  // Also include listeners wired explicitly via edges from a WebRtcNode to this ServiceNode
  for (const edge of edges) {
    if (edge.target !== nodeId) continue;
    const rtcNode = rtcNodesById.get(edge.source);
    if (!rtcNode) continue;
    const m = edge.sourceHandle?.match(/^webrtc-(?:client-)?listen-out-(.+)$/);
    if (!m?.[1]) continue;
    const rtcListener =
      (rtcNode.data?.rtcListeners || []).find((l) => l.id === m[1]) ||
      (rtcNode.data?.rtcClientListeners || []).find((l) => l.id === m[1]);
    if (!rtcListener) continue;
    const alreadyAdded = result.some(
      (r) =>
        r.webrtcNodeId === rtcNode.id &&
        r.webrtcListenerId === rtcListener.id,
    );
    if (alreadyAdded) continue;
    const stored = storedByRtcKey.get(`${rtcNode.id}::${rtcListener.id}`);
    if (stored) consumedStoredIds.add(stored.id);
    result.push(mergeWithWebRtcNodeListener(rtcNode, rtcListener, stored));
  }

  for (const l of storedListeners) {
    if (consumedStoredIds.has(l.id)) continue;
    result.push(l);
  }

  return result;
}

/**
 * Ensures a visual edge links a WebRtcNode listener output (`webrtc-listen-out-*`)
 * to the host ServiceNode's WebRTC listener input (`webrtc-listen-in-*`).
 */
export function syncServiceWebRtcListenerEdge({
  serviceNodeId,
  serviceListenerId,
  webrtcNodeId,
  webrtcListenerId,
  isClientListener = false,
}: {
  serviceNodeId: string;
  serviceListenerId: string;
  webrtcNodeId: string;
  webrtcListenerId: string;
  isClientListener?: boolean;
}): void {
  if (!serviceNodeId || !webrtcNodeId || !webrtcListenerId) return;
  const store = useBackendCanvasStore.getState();
  const sourceHandle = isClientListener
    ? `webrtc-client-listen-out-${webrtcListenerId}`
    : `webrtc-listen-out-${webrtcListenerId}`;
  const targetHandle = `webrtc-listen-in-${serviceListenerId}`;

  const already = store.edges.some(
    (e) =>
      e.source === webrtcNodeId &&
      e.target === serviceNodeId &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (already) return;

  store.addEdge({
    id: `edge-rtcl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source: webrtcNodeId,
    target: serviceNodeId,
    sourceHandle,
    targetHandle,
    type: "connection",
  });
}

/**
 * Syncs edges between a WebRtcNode and its host ServiceNode when attachMode or hostServiceNodeId changes.
 */
export function syncHostServiceWebRtcEdges({
  webrtcNodeId,
  previousHostServiceNodeId,
  nextHostServiceNodeId,
  attachMode,
  listeners = [],
}: {
  webrtcNodeId: string;
  previousHostServiceNodeId?: string;
  nextHostServiceNodeId?: string;
  attachMode: "attach" | "standalone";
  listeners?: WebRtcListenerItem[];
}): void {
  const store = useBackendCanvasStore.getState();

  if (previousHostServiceNodeId) {
    const staleEdges = store.edges.filter(
      (e) =>
        e.source === webrtcNodeId &&
        e.target === previousHostServiceNodeId &&
        e.sourceHandle?.startsWith("webrtc-listen-out-") &&
        e.targetHandle?.startsWith("webrtc-listen-in-"),
    );
    staleEdges.forEach((e) => store.deleteEdge(e.id));
  }

  if (attachMode !== "standalone" && nextHostServiceNodeId) {
    listeners.forEach((l) => {
      syncServiceWebRtcListenerEdge({
        serviceNodeId: nextHostServiceNodeId,
        serviceListenerId: `rtcl-${webrtcNodeId}-${l.id}`,
        webrtcNodeId,
        webrtcListenerId: l.id,
      });
    });
  }
}

/**
 * Deletes a ServiceWebRtcListener from a ServiceNode and cleans up linked edges.
 */
export function deleteServiceWebRtcListener({
  nodeId,
  listener,
  fallbackListeners = [],
}: {
  nodeId: string;
  listener: Pick<
    MergedServerWebRtcListener,
    "id" | "webrtcNodeId" | "webrtcListenerId"
  >;
  fallbackListeners?: ServiceWebRtcListener[];
}): void {
  const store = useBackendCanvasStore.getState();
  const serviceNode = store.nodes.find((n) => n.id === nodeId);
  if (serviceNode) {
    const current = serviceNode.data?.webRtcListeners ?? fallbackListeners;
    store.updateNode(nodeId, {
      data: {
        ...serviceNode.data,
        webRtcListeners: current.filter((l) => l.id !== listener.id),
      },
    });
  }

  if (listener.webrtcNodeId && listener.webrtcListenerId) {
    const rtcNode = store.nodes.find(
      (n) => n.id === listener.webrtcNodeId && n.type === "webrtc",
    );
    if (rtcNode) {
      store.updateNode(rtcNode.id, {
        data: {
          ...rtcNode.data,
          rtcListeners: (rtcNode.data?.rtcListeners || []).filter(
            (l) => l.id !== listener.webrtcListenerId,
          ),
        },
      });
    }
  }

  store.edges
    .filter(
      (e) =>
        (e.target === nodeId && e.targetHandle === `webrtc-listen-in-${listener.id}`) ||
        (e.source === nodeId && e.sourceHandle === `webrtc-listen-out-${listener.id}`),
    )
    .forEach((e) => store.deleteEdge(e.id));
}
