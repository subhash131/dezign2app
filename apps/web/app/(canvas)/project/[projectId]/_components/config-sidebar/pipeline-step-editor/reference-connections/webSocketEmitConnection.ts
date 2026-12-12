import { getWsEmitInHandle, WS_NODE_IN_HANDLE } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { PipelineStepDraft } from "../types";
import { flattenAllPipelineSteps } from "../stepConstants";

export interface EnsureWebSocketEmitConnectionParams {
  websocketNodeId?: string;
  emitterId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  sourceHandle?: string;
}

export interface CleanupWebSocketEmitConnectionParams {
  websocketNodeId?: string;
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
 * to the target WebSocketNode's emitter handle (`ws-emit-in-<emitterId>` or `ws-node-in`).
 */
export function ensureWebSocketEmitConnection({
  websocketNodeId,
  emitterId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  sourceHandle: explicitSourceHandle,
}: EnsureWebSocketEmitConnectionParams): void {
  if (!websocketNodeId || !serviceNodeId || websocketNodeId === serviceNodeId) return;
  const sourceHandle = explicitSourceHandle || getServiceSourceHandle(endpointId, consumedEventId);
  if (!sourceHandle) return;

  const store = useBackendCanvasStore.getState();
  const wsNode = store.nodes.find(
    (n) => n.id === websocketNodeId && n.type === "websocket",
  );
  const serviceNode = store.nodes.find((n) => n.id === serviceNodeId);
  if (!wsNode || !serviceNode) return;

  if (serviceNode.type === "service") {
    ensureWsPackageInService({
      serviceNodeId: serviceNode.id,
      engine: wsNode.data?.engine === "socket.io" ? "socket.io" : "ws",
    });
  }

  if (
    wsNode.data?.attachMode !== "standalone" &&
    !wsNode.data?.hostServiceNodeId &&
    serviceNode.type === "service"
  ) {
    store.updateNode(wsNode.id, {
      data: {
        ...wsNode.data,
        hostServiceNodeId: serviceNode.id,
      },
    });
  }

  const targetHandle = emitterId ? getWsEmitInHandle(emitterId) : WS_NODE_IN_HANDLE;

  const alreadyExists = store.edges.some(
    (e) =>
      e.source === serviceNode.id &&
      e.target === wsNode.id &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (alreadyExists) return;

  store.addEdge({
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: serviceNode.id,
    target: wsNode.id,
    sourceHandle,
    targetHandle,
    type: "connection",
  });
}

/**
 * Removes the canvas edge between a Service endpoint/event and a WebSocketNode
 * emitter handle when no remaining step in the pipeline still targets it.
 */
export function cleanupWebSocketEmitConnection({
  websocketNodeId,
  emitterId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  sourceHandle: explicitSourceHandle,
  remainingSteps,
}: CleanupWebSocketEmitConnectionParams): void {
  if (!websocketNodeId || !serviceNodeId || websocketNodeId === serviceNodeId) return;
  const sourceHandle = explicitSourceHandle || getServiceSourceHandle(endpointId, consumedEventId);
  if (!sourceHandle) return;

  const flatRemaining = flattenAllPipelineSteps(remainingSteps);
  const stillReferenced = flatRemaining.some(
    (s) =>
      (s.type === "websocket_emit" || s.type === "websocket") &&
      s.websocketNodeId === websocketNodeId &&
      (emitterId ? s.websocketResourceId === emitterId : !s.websocketResourceId),
  );
  if (stillReferenced) return;

  const targetHandle = emitterId ? getWsEmitInHandle(emitterId) : WS_NODE_IN_HANDLE;

  const store = useBackendCanvasStore.getState();
  const edgesToDelete = store.edges.filter(
    (e) =>
      e.source === serviceNodeId &&
      e.target === websocketNodeId &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  edgesToDelete.forEach((e) => store.deleteEdge(e.id));
}
