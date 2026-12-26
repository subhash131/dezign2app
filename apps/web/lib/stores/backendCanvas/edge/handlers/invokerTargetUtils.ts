import {
  BackendNode,
  PipelineStep,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import type { BackendCanvasState } from "../../types";

export interface ResolvedWebSocketListenerTarget {
  listenerId: string;
  isClient: boolean;
  listener: WebSocketListenerItem;
}

export function resolveWebSocketListenerTarget(
  wsNode: BackendNode | undefined,
  wsHandle: string | null | undefined,
): ResolvedWebSocketListenerTarget | null {
  if (!wsNode || wsNode.type !== "websocket" || !wsHandle) return null;
  const serverMatch = wsHandle.match(/^ws-listen-(?:in|out)-(.+)$/);
  if (serverMatch?.[1]) {
    const listener = (wsNode.data?.listeners || []).find(
      (l) => l.id === serverMatch[1],
    );
    if (listener) {
      return { listenerId: listener.id, isClient: false, listener };
    }
  }
  const clientMatch = wsHandle.match(/^ws-client-listen-(?:in|out)-(.+)$/);
  if (clientMatch?.[1]) {
    const listener = (wsNode.data?.clientListeners || []).find(
      (l) => l.id === clientMatch[1],
    );
    if (listener) {
      return { listenerId: listener.id, isClient: true, listener };
    }
  }
  return null;
}

export function appendStepToWebSocketListener(
  wsNode: BackendNode,
  listenerId: string,
  isClient: boolean,
  newStep: PipelineStep,
  updateNode: BackendCanvasState["updateNode"],
): void {
  const listKey = isClient ? "clientListeners" : "listeners";
  const currentList: WebSocketListenerItem[] = Array.isArray(wsNode.data?.[listKey])
    ? wsNode.data[listKey]
    : [];
  const nextList = currentList.map((l) =>
    l.id === listenerId
      ? { ...l, pipelineSteps: [...(l.pipelineSteps || []), newStep] }
      : l,
  );
  updateNode(wsNode.id, {
    data: {
      ...wsNode.data,
      [listKey]: nextList,
    },
  });
}

function pipelineHasStepId(
  steps: PipelineStep[] | undefined,
  stepId: string,
): boolean {
  if (!steps || steps.length === 0) return false;
  return steps.some((step) => {
    if (step.id === stepId) return true;
    return (
      pipelineHasStepId(step.thenSteps, stepId) ||
      pipelineHasStepId(step.elseSteps, stepId) ||
      pipelineHasStepId(step.trySteps, stepId) ||
      pipelineHasStepId(step.catchSteps, stepId) ||
      pipelineHasStepId(step.cacheMissSteps, stepId) ||
      pipelineHasStepId(step.loopBody, stepId) ||
      pipelineHasStepId(step.switchDefault, stepId) ||
      Boolean(step.switchCases?.some((sc) => pipelineHasStepId(sc.steps, stepId))) ||
      Boolean(step.parallelBranches?.some((br) => pipelineHasStepId(br.steps, stepId)))
    );
  });
}

export function resolveServiceInvokerTarget(
  invokerNodeId: string,
  invokerHandle: string | null | undefined,
  state: Pick<BackendCanvasState, "endpoints" | "events">,
): { endpointId: string | null; consumedEventId: string | null } {
  let endpointId: string | null = null;
  let consumedEventId: string | null = null;

  if (invokerHandle) {
    const epMatch = invokerHandle.match(
      /^(?:routeEndpoints|endpoints|endpoint)(?:-left)?-(?:in|out)-(.+)$/,
    );
    const evMatch = invokerHandle.match(/^consumedEvents-(?:in|out)-(.+)$/);
    const wsOutMatch = invokerHandle.match(/^ws-out-(.+)$/);
    if (epMatch?.[1]) {
      endpointId = epMatch[1];
    } else if (evMatch?.[1]) {
      consumedEventId = evMatch[1];
    } else if (wsOutMatch?.[1]) {
      const stepId = wsOutMatch[1];
      const matchedEp = state.endpoints.find(
        (e) =>
          e.nodeId === invokerNodeId &&
          pipelineHasStepId(e.pipelineSteps, stepId),
      );
      if (matchedEp) {
        endpointId = matchedEp.id;
      } else {
        const matchedEv = (state.events || []).find(
          (e) =>
            e.nodeId === invokerNodeId &&
            pipelineHasStepId(e.pipelineSteps, stepId),
        );
        if (matchedEv) {
          consumedEventId = matchedEv.id;
        }
      }
    } else {
      const matchedEp = state.endpoints.find(
        (e) => e.nodeId === invokerNodeId && e.id === invokerHandle,
      );
      if (matchedEp) {
        endpointId = matchedEp.id;
      } else {
        const matchedEv = (state.events || []).find(
          (e) => e.nodeId === invokerNodeId && e.id === invokerHandle,
        );
        if (matchedEv) {
          consumedEventId = matchedEv.id;
        }
      }
    }
  }

  if (!endpointId && !consumedEventId) {
    const firstEp = state.endpoints.find((e) => e.nodeId === invokerNodeId);
    if (firstEp) {
      endpointId = firstEp.id;
    }
  }

  return { endpointId, consumedEventId };
}

export function insertStepBeforeReturnResponse(
  existingSteps: PipelineStep[],
  newStep: PipelineStep,
): PipelineStep[] {
  const returnIdx = existingSteps.findIndex((s) => s.type === "return_response");
  return returnIdx !== -1
    ? [
        ...existingSteps.slice(0, returnIdx),
        newStep,
        ...existingSteps.slice(returnIdx),
      ]
    : [...existingSteps, newStep];
}

export function nextUniqueOutputVariable(
  baseName: string,
  existingSteps: PipelineStep[],
): string {
  const used = new Set(
    existingSteps
      .map((s) => s.outputVariable)
      .filter((v): v is string => Boolean(v)),
  );
  let idx = 1;
  while (used.has(`${baseName}${idx}`)) {
    idx += 1;
  }
  return `${baseName}${idx}`;
}
