import { WebSocketListenerItem } from "@workspace/canvas/types";
import { ConnectionContext } from "../types";
import { upsertDerivedConnection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/pushToClientUtils";

/**
 * Handles connections from a WebSocket sub-handle (`ws-out-<stepId>`) on a ServiceNode
 * endpoint or consumed event to a WebPageNode or PageRefNode.
 */
export function handleWsSubHandleConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  const srcHandle = connection.sourceHandle ?? "";
  const tgtHandle = connection.targetHandle ?? "";

  const isForward = srcHandle.startsWith("ws-out-");
  const isReverse = tgtHandle.startsWith("ws-out-");
  if (!isForward && !isReverse) return false;

  const serviceNode = isForward ? sourceNode : targetNode;
  const clientNode = isForward ? targetNode : sourceNode;
  const wsHandle = isForward ? srcHandle : tgtHandle;
  const stepId = wsHandle.replace(/^ws-out-/, "");
  if (!stepId) return false;

  if (clientNode.type !== "webPage" && clientNode.type !== "page_ref") {
    return false;
  }

  const state = get();
  const matchedEndpoint = state.endpoints.find(
    (ep) =>
      ep.nodeId === serviceNode.id &&
      ep.pipelineSteps?.some((s) => s.id === stepId),
  );
  const matchedEvent = !matchedEndpoint
    ? state.events.find(
        (ev) =>
          ev.nodeId === serviceNode.id &&
          ev.pipelineSteps?.some((s) => s.id === stepId),
      )
    : undefined;

  const wsListeners: WebSocketListenerItem[] =
    serviceNode.type === "websocket"
      ? [
          ...(serviceNode.data?.listeners || []),
          ...(serviceNode.data?.clientListeners || []),
        ]
      : [];
  const matchedWsListener =
    !matchedEndpoint && !matchedEvent
      ? wsListeners.find((l) => l.pipelineSteps?.some((s) => s.id === stepId))
      : undefined;
  const isMatchedClientWsListener = Boolean(
    matchedWsListener &&
      (serviceNode.data?.clientListeners || []).some(
        (l) => l.id === matchedWsListener.id,
      ),
  );

  const matchedStep =
    matchedEndpoint?.pipelineSteps?.find((s) => s.id === stepId) ||
    matchedEvent?.pipelineSteps?.find((s) => s.id === stepId) ||
    matchedWsListener?.pipelineSteps?.find((s) => s.id === stepId);

  if (!matchedStep) return false;

  const resolvedTargetPageId =
    clientNode.type === "webPage"
      ? clientNode.id
      : clientNode.data?.targetPageId ||
        clientNode.data?.pageRefId ||
        matchedStep.clientDeliveryTargetPageId;

  const resolvedPageRefNodeId =
    clientNode.type === "page_ref"
      ? clientNode.id
      : matchedStep.clientDeliveryPageRefNodeId;

  const updatedStep = {
    ...matchedStep,
    ...(resolvedTargetPageId
      ? { clientDeliveryTargetPageId: resolvedTargetPageId }
      : {}),
    ...(resolvedPageRefNodeId
      ? { clientDeliveryPageRefNodeId: resolvedPageRefNodeId }
      : {}),
  };

  if (matchedEndpoint) {
    const nextSteps = (matchedEndpoint.pipelineSteps || []).map((s) =>
      s.id === stepId ? updatedStep : s,
    );
    state.updateEndpoint(matchedEndpoint.id, { pipelineSteps: nextSteps });
  } else if (matchedEvent) {
    const nextSteps = (matchedEvent.pipelineSteps || []).map((s) =>
      s.id === stepId ? updatedStep : s,
    );
    state.updateEvent(matchedEvent.id, { pipelineSteps: nextSteps });
  } else if (matchedWsListener) {
    const listKey = isMatchedClientWsListener ? "clientListeners" : "listeners";
    const currentList: WebSocketListenerItem[] = Array.isArray(
      serviceNode.data?.[listKey],
    )
      ? serviceNode.data[listKey]
      : [];
    const nextList = currentList.map((l) =>
      l.id === matchedWsListener.id
        ? {
            ...l,
            pipelineSteps: (l.pipelineSteps || []).map((s) =>
              s.id === stepId ? updatedStep : s,
            ),
          }
        : l,
    );
    state.updateNode(serviceNode.id, {
      data: {
        ...serviceNode.data,
        [listKey]: nextList,
      },
    });
  }

  if (resolvedTargetPageId) {
    upsertDerivedConnection(
      get(),
      resolvedTargetPageId,
      updatedStep,
      serviceNode.id,
      matchedEndpoint
        ? matchedEndpoint.name || "Endpoint"
        : matchedEvent?.name || matchedWsListener?.name,
      matchedEndpoint
        ? matchedEndpoint.id
        : matchedEvent?.id || matchedWsListener?.id,
      matchedEndpoint ? "endpoint" : "event",
    );
  }

  // Normalize edge direction and target handle so it snaps to the WebSocket row / PageRef input
  const normalizedTargetHandle =
    clientNode.type === "webPage" ? `rtc-in-${stepId}` : "page-ref-in";

  const normalizedEdge = {
    ...newEdge,
    source: serviceNode.id,
    target: clientNode.id,
    sourceHandle: `ws-out-${stepId}`,
    targetHandle: normalizedTargetHandle,
  };

  set({
    edges: get().edges.map((e) => (e.id === newEdge.id ? normalizedEdge : e)),
    pendingEdgeUpserts: get().pendingEdgeUpserts.map((e) =>
      e.id === newEdge.id ? normalizedEdge : e,
    ),
  });

  return true;
}
