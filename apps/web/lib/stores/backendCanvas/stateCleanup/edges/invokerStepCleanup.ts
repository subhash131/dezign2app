import { PipelineStep, WebSocketListenerItem } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";

export function extractInvokerTarget(
  invokerNodeId: string,
  invokerHandle: string | null | undefined,
  ctx: EdgeCleanupContext,
): { epId: string | null; evId: string | null } {
  let epId: string | null = null;
  let evId: string | null = null;

  if (invokerHandle) {
    const epMatch = invokerHandle.match(
      /^(?:routeEndpoints|endpoints|endpoint)-(?:in|out)-(.+)$/,
    );
    const evMatch = invokerHandle.match(/^consumedEvents-(?:in|out)-(.+)$/);
    if (epMatch?.[1]) {
      epId = epMatch[1];
    } else if (evMatch?.[1]) {
      evId = evMatch[1];
    } else {
      const matchedEp = ctx.currentState.endpoints.find(
        (e) => e.nodeId === invokerNodeId && e.id === invokerHandle,
      );
      if (matchedEp) {
        epId = matchedEp.id;
      } else {
        const matchedEv = (ctx.currentState.events || []).find(
          (e) => e.nodeId === invokerNodeId && e.id === invokerHandle,
        );
        if (matchedEv) {
          evId = matchedEv.id;
        }
      }
    }
  }

  if (!epId && !evId) {
    const firstEp = ctx.currentState.endpoints.find(
      (e) => e.nodeId === invokerNodeId,
    );
    if (firstEp) {
      epId = firstEp.id;
    }
  }

  return { epId, evId };
}

export function filterStepsRecursive(
  steps: PipelineStep[],
  shouldRemove: (step: PipelineStep) => boolean,
): { steps: PipelineStep[]; changed: boolean } {
  let changed = false;
  const filtered: PipelineStep[] = [];

  for (const step of steps) {
    if (shouldRemove(step)) {
      changed = true;
      continue;
    }

    let updated = step;
    const recurseField = <K extends keyof PipelineStep>(
      key: K,
      val: PipelineStep[] | undefined,
    ) => {
      if (!Array.isArray(val) || val.length === 0) return;
      const res = filterStepsRecursive(val, shouldRemove);
      if (res.changed) {
        changed = true;
        updated = { ...updated, [key]: res.steps };
      }
    };

    recurseField("thenSteps", step.thenSteps);
    recurseField("elseSteps", step.elseSteps);
    recurseField("trySteps", step.trySteps);
    recurseField("catchSteps", step.catchSteps);
    recurseField("cacheMissSteps", step.cacheMissSteps);
    recurseField("loopBody", step.loopBody);
    recurseField("switchDefault", step.switchDefault);

    if (Array.isArray(step.switchCases) && step.switchCases.length > 0) {
      let casesChanged = false;
      const nextCases = step.switchCases.map((sc) => {
        if (!Array.isArray(sc.steps) || sc.steps.length === 0) return sc;
        const res = filterStepsRecursive(sc.steps, shouldRemove);
        if (res.changed) {
          casesChanged = true;
          return { ...sc, steps: res.steps };
        }
        return sc;
      });
      if (casesChanged) {
        changed = true;
        updated = { ...updated, switchCases: nextCases };
      }
    }

    if (Array.isArray(step.parallelBranches) && step.parallelBranches.length > 0) {
      let branchesChanged = false;
      const nextBranches = step.parallelBranches.map((br) => {
        if (!Array.isArray(br.steps) || br.steps.length === 0) return br;
        const res = filterStepsRecursive(br.steps, shouldRemove);
        if (res.changed) {
          branchesChanged = true;
          return { ...br, steps: res.steps };
        }
        return br;
      });
      if (branchesChanged) {
        changed = true;
        updated = { ...updated, parallelBranches: nextBranches };
      }
    }

    filtered.push(updated);
  }

  return { steps: filtered, changed };
}

/**
 * Recursively removes matching pipeline steps from a Service endpoint or consumed event
 * and queues the corresponding upsert in `ctx`.
 */
export function pruneInvokerPipelineSteps(
  epId: string | null,
  evId: string | null,
  ctx: EdgeCleanupContext,
  shouldRemoveStep: (step: PipelineStep) => boolean,
): void {
  if (epId) {
    ctx.nextEndpoints = ctx.nextEndpoints.map((ep) => {
      if (ep.id !== epId || !ep.pipelineSteps || ep.pipelineSteps.length === 0) {
        return ep;
      }
      const { steps: updatedSteps, changed } = filterStepsRecursive(
        ep.pipelineSteps,
        shouldRemoveStep,
      );
      if (!changed) return ep;

      ctx.endpointsChanged = true;
      const updatedEp = { ...ep, pipelineSteps: updatedSteps };
      const existingIdx = ctx.pendingEndpointUpserts.findIndex(
        (p) => p.id === updatedEp.id,
      );
      if (existingIdx !== -1) {
        ctx.pendingEndpointUpserts[existingIdx] = updatedEp;
      } else {
        ctx.pendingEndpointUpserts.push(updatedEp);
      }
      return updatedEp;
    });
  } else if (evId) {
    ctx.nextEvents = ctx.nextEvents.map((ev) => {
      if (ev.id !== evId || !ev.pipelineSteps || ev.pipelineSteps.length === 0) {
        return ev;
      }
      const { steps: updatedSteps, changed } = filterStepsRecursive(
        ev.pipelineSteps,
        shouldRemoveStep,
      );
      if (!changed) return ev;

      ctx.eventsChanged = true;
      const updatedEv = { ...ev, pipelineSteps: updatedSteps };
      const existingIdx = ctx.pendingEventUpserts.findIndex(
        (p) => p.id === updatedEv.id,
      );
      if (existingIdx !== -1) {
        ctx.pendingEventUpserts[existingIdx] = updatedEv;
      } else {
        ctx.pendingEventUpserts.push(updatedEv);
      }
      return updatedEv;
    });
  }
}

export function extractWebSocketListenerTarget(
  wsHandle: string | null | undefined,
): { listenerId: string | null; isClient: boolean } {
  if (!wsHandle) return { listenerId: null, isClient: false };
  const serverMatch = wsHandle.match(/^ws-listen-(?:in|out)-(.+)$/);
  if (serverMatch?.[1]) {
    return { listenerId: serverMatch[1], isClient: false };
  }
  const clientMatch = wsHandle.match(/^ws-client-listen-(?:in|out)-(.+)$/);
  if (clientMatch?.[1]) {
    return { listenerId: clientMatch[1], isClient: true };
  }
  return { listenerId: null, isClient: false };
}

/**
 * Recursively removes matching pipeline steps from a WebSocketNode server or client
 * listener and queues the corresponding node upsert in `ctx`.
 */
export function pruneWebSocketListenerPipelineSteps(
  wsNodeId: string,
  listenerId: string,
  isClient: boolean,
  ctx: EdgeCleanupContext,
  shouldRemoveStep: (step: PipelineStep) => boolean,
): void {
  const listKey = isClient ? "clientListeners" : "listeners";
  ctx.nextNodes = ctx.nextNodes.map((n) => {
    if (n.id !== wsNodeId || n.type !== "websocket") return n;
    const list: WebSocketListenerItem[] = Array.isArray(n.data?.[listKey])
      ? n.data[listKey]
      : [];
    let listChanged = false;
    const nextList = list.map((listener) => {
      if (
        listener.id !== listenerId ||
        !listener.pipelineSteps ||
        listener.pipelineSteps.length === 0
      ) {
        return listener;
      }
      const { steps: updatedSteps, changed } = filterStepsRecursive(
        listener.pipelineSteps,
        shouldRemoveStep,
      );
      if (!changed) return listener;
      listChanged = true;
      return { ...listener, pipelineSteps: updatedSteps };
    });
    if (!listChanged) return n;
    ctx.nodesChanged = true;
    const updatedNode = {
      ...n,
      data: {
        ...n.data,
        [listKey]: nextList,
      },
    };
    const existingIdx = ctx.pendingNodeUpserts.findIndex(
      (p) => p.id === updatedNode.id,
    );
    if (existingIdx !== -1) {
      ctx.pendingNodeUpserts[existingIdx] = updatedNode;
    } else {
      ctx.pendingNodeUpserts.push(updatedNode);
    }
    return updatedNode;
  });
}
