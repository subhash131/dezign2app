import { getWebRtcEmitInHandle, WEBRTC_NODE_IN_HANDLE } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { PipelineStepDraft } from "../types";
import { flattenAllPipelineSteps } from "../stepConstants";

export interface EnsureWebRtcEmitConnectionParams {
  webrtcNodeId?: string;
  emitterId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  sourceHandle?: string;
}

export interface CleanupWebRtcEmitConnectionParams {
  webrtcNodeId?: string;
  emitterId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  sourceHandle?: string;
  remainingSteps: PipelineStepDraft[];
}

function getServiceSourceHandle(
  endpointId?: string,
  consumedEventId?: string,
): string | null {
  if (endpointId) return `endpoint-out-${endpointId}`;
  if (consumedEventId) return `consumedEvents-out-${consumedEventId}`;
  return null;
}

/**
 * Ensures a canvas edge connects the invoking Service endpoint or consumed event
 * to the target WebRtcNode's channel/emitter handle (`webrtc-emit-in-<emitterId>` or `webrtc-node-in`).
 */
export function ensureWebRtcEmitConnection({
  webrtcNodeId,
  emitterId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  sourceHandle: explicitSourceHandle,
}: EnsureWebRtcEmitConnectionParams): void {
  if (!webrtcNodeId || !serviceNodeId || webrtcNodeId === serviceNodeId) return;
  const sourceHandle = explicitSourceHandle || getServiceSourceHandle(endpointId, consumedEventId);
  if (!sourceHandle) return;

  const store = useBackendCanvasStore.getState();
  const rtcNode = store.nodes.find(
    (n) => n.id === webrtcNodeId && n.type === "webrtc",
  );
  const serviceNode = store.nodes.find((n) => n.id === serviceNodeId);
  if (!rtcNode || !serviceNode) return;

  if (
    serviceNode.type === "service" &&
    rtcNode.data?.signalingTransport !== "http-sse"
  ) {
    ensureWsPackageInService({
      serviceNodeId: serviceNode.id,
      engine: "ws",
    });
  }

  if (
    rtcNode.data?.attachMode !== "standalone" &&
    !rtcNode.data?.hostServiceNodeId &&
    serviceNode.type === "service"
  ) {
    store.updateNode(rtcNode.id, {
      data: {
        ...rtcNode.data,
        hostServiceNodeId: serviceNode.id,
      },
    });
  }

  const targetHandle = emitterId ? getWebRtcEmitInHandle(emitterId) : WEBRTC_NODE_IN_HANDLE;

  const alreadyExists = store.edges.some(
    (e) =>
      e.source === serviceNode.id &&
      e.target === rtcNode.id &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (alreadyExists) return;

  store.addEdge({
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: serviceNode.id,
    target: rtcNode.id,
    sourceHandle,
    targetHandle,
    type: "connection",
  });
}

/**
 * Removes the canvas edge between a Service endpoint/event and a WebRtcNode
 * channel/emitter handle when no remaining step in the pipeline still targets it.
 */
export function cleanupWebRtcEmitConnection({
  webrtcNodeId,
  emitterId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  sourceHandle: explicitSourceHandle,
  remainingSteps,
}: CleanupWebRtcEmitConnectionParams): void {
  if (!webrtcNodeId || !serviceNodeId || webrtcNodeId === serviceNodeId) return;
  const sourceHandle = explicitSourceHandle || getServiceSourceHandle(endpointId, consumedEventId);
  if (!sourceHandle) return;

  const flatRemaining = flattenAllPipelineSteps(remainingSteps);
  const stillReferenced = flatRemaining.some(
    (s) =>
      s.type === "webrtc_emit" &&
      s.webrtcNodeId === webrtcNodeId &&
      (emitterId ? s.webrtcResourceId === emitterId : !s.webrtcResourceId),
  );
  if (stillReferenced) return;

  const targetHandle = emitterId ? getWebRtcEmitInHandle(emitterId) : WEBRTC_NODE_IN_HANDLE;

  const store = useBackendCanvasStore.getState();
  const edgesToDelete = store.edges.filter(
    (e) =>
      e.source === serviceNodeId &&
      e.target === webrtcNodeId &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  edgesToDelete.forEach((e) => store.deleteEdge(e.id));
}
