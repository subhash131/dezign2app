import { PipelineStep } from "@workspace/canvas/types";
import type { BackendCanvasState } from "../../types";

export function resolveServiceInvokerTarget(
  invokerNodeId: string,
  invokerHandle: string | null | undefined,
  state: Pick<BackendCanvasState, "endpoints" | "events">,
): { endpointId: string | null; consumedEventId: string | null } {
  let endpointId: string | null = null;
  let consumedEventId: string | null = null;

  if (invokerHandle) {
    const epMatch = invokerHandle.match(
      /^(?:routeEndpoints|endpoints|endpoint)-(?:in|out)-(.+)$/,
    );
    const evMatch = invokerHandle.match(/^consumedEvents-(?:in|out)-(.+)$/);
    if (epMatch?.[1]) {
      endpointId = epMatch[1];
    } else if (evMatch?.[1]) {
      consumedEventId = evMatch[1];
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
