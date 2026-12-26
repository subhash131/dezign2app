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
  stepId?: string;
  sourceHandle?: string;
}

export interface CleanupWebSocketEmitConnectionParams {
  websocketNodeId?: string;
  emitterId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  stepId?: string;
  sourceHandle?: string;
  remainingSteps: PipelineStepDraft[];
}

function getServiceSourceHandle(
  endpointId?: string,
  consumedEventId?: string,
  stepId?: string,
): string | null {
  if (stepId && (endpointId || consumedEventId)) {
    return `ws-out-${stepId}`;
  }
  if (endpointId) return `endpoint-left-out-${endpointId}`;
  if (consumedEventId) return `consumedEvents-out-${consumedEventId}`;
  return null;
}

function getCandidateServiceSourceHandles({
  explicitSourceHandle,
  endpointId,
  consumedEventId,
  stepId,
}: {
  explicitSourceHandle?: string;
  endpointId?: string;
  consumedEventId?: string;
  stepId?: string;
}): string[] {
  const handles = new Set<string>();
  if (explicitSourceHandle) handles.add(explicitSourceHandle);
  if (stepId) handles.add(`ws-out-${stepId}`);
  if (endpointId) {
    handles.add(`endpoint-left-out-${endpointId}`);
    handles.add(`endpoint-out-${endpointId}`);
  }
  if (consumedEventId) handles.add(`consumedEvents-out-${consumedEventId}`);
  return Array.from(handles);
}

/**
 * Ensures a canvas edge connects the invoking Service endpoint or consumed event
 * (from its left-side `ws-out-<stepId>` or `endpoint-left-out-<endpointId>` handle)
 * to the target WebSocketNode's emitter handle (`ws-emit-in-<emitterId>` or `ws-node-in`).
 */
export function ensureWebSocketEmitConnection({
  websocketNodeId,
  emitterId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  stepId,
  sourceHandle: explicitSourceHandle,
}: EnsureWebSocketEmitConnectionParams): void {
  if (!websocketNodeId || !serviceNodeId || websocketNodeId === serviceNodeId) return;
  const sourceHandle =
    explicitSourceHandle ||
    getServiceSourceHandle(endpointId, consumedEventId, stepId);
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

  // Replace any legacy right-side endpoint-out-* / consumedEvents-out-* edge for the same emitter.
  const legacyHandles = new Set<string>();
  if (endpointId && sourceHandle !== `endpoint-out-${endpointId}`) {
    legacyHandles.add(`endpoint-out-${endpointId}`);
  }
  if (endpointId && stepId && sourceHandle === `ws-out-${stepId}`) {
    legacyHandles.add(`endpoint-left-out-${endpointId}`);
  }
  if (consumedEventId && sourceHandle !== `consumedEvents-out-${consumedEventId}`) {
    legacyHandles.add(`consumedEvents-out-${consumedEventId}`);
  }

  if (legacyHandles.size > 0) {
    store.edges
      .filter(
        (e) =>
          e.source === serviceNode.id &&
          e.target === wsNode.id &&
          e.targetHandle === targetHandle &&
          Boolean(e.sourceHandle && legacyHandles.has(e.sourceHandle)),
      )
      .forEach((e) => store.deleteEdge(e.id));
  }

  const latestEdges = useBackendCanvasStore.getState().edges;
  const alreadyExists = latestEdges.some(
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
  stepId,
  sourceHandle: explicitSourceHandle,
  remainingSteps,
}: CleanupWebSocketEmitConnectionParams): void {
  if (!websocketNodeId || !serviceNodeId || websocketNodeId === serviceNodeId) return;
  const candidateSourceHandles = getCandidateServiceSourceHandles({
    explicitSourceHandle,
    endpointId,
    consumedEventId,
    stepId,
  });
  if (candidateSourceHandles.length === 0) return;

  const flatRemaining = flattenAllPipelineSteps(remainingSteps);
  const stillReferenced = flatRemaining.some(
    (s) =>
      s.type === "websocket_emit" &&
      s.websocketNodeId === websocketNodeId &&
      (emitterId ? s.websocketResourceId === emitterId : !s.websocketResourceId),
  );
  if (stillReferenced) return;

  const targetHandle = emitterId ? getWsEmitInHandle(emitterId) : WS_NODE_IN_HANDLE;
  const handleSet = new Set(candidateSourceHandles);

  const store = useBackendCanvasStore.getState();
  const edgesToDelete = store.edges.filter(
    (e) =>
      e.source === serviceNodeId &&
      e.target === websocketNodeId &&
      Boolean(e.sourceHandle && handleSet.has(e.sourceHandle)) &&
      e.targetHandle === targetHandle,
  );
  edgesToDelete.forEach((e) => store.deleteEdge(e.id));
}
