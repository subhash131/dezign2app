import {
  parseEmailTemplateOutHandle,
  parseEmailWebhookOutHandle,
} from "@workspace/canvas";
import { BackendEdge, PipelineStep } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";

function extractInvokerTarget(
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

function filterEmailStepsRecursive(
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
      const res = filterEmailStepsRecursive(val, shouldRemove);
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
        const res = filterEmailStepsRecursive(sc.steps, shouldRemove);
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
        const res = filterEmailStepsRecursive(br.steps, shouldRemove);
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
 * Handles edge cleanup between Email nodes (`email-out-template-<id>`) and
 * invoking Service / Serverless / Worker endpoints or consumed events,
 * removing matching `email_send` pipeline steps when no remaining edge wires them.
 */
export function cleanEmailEdge(
  edge: BackendEdge,
  ctx: EdgeCleanupContext,
): void {
  const srcNode = ctx.currentState.nodes.find((n) => n.id === edge.source);
  const tgtNode = ctx.currentState.nodes.find((n) => n.id === edge.target);

  const isSourceEmail = srcNode?.type === "email";
  const isTargetEmail = tgtNode?.type === "email";
  if (!isSourceEmail && !isTargetEmail) return;

  const emailNode = isSourceEmail ? srcNode! : tgtNode!;
  const invokerNode = isSourceEmail ? tgtNode : srcNode;
  if (!invokerNode) return;

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker";
  if (!isServiceInvoker) return;

  const emailHandle = isSourceEmail ? edge.sourceHandle : edge.targetHandle;
  const invokerHandle = isSourceEmail ? edge.targetHandle : edge.sourceHandle;

  if (parseEmailWebhookOutHandle(emailHandle)) return;

  const templateId =
    parseEmailTemplateOutHandle(emailHandle) ||
    (typeof edge.data?.emailTemplateId === "string"
      ? edge.data.emailTemplateId
      : null);

  const { epId, evId } = extractInvokerTarget(
    invokerNode.id,
    invokerHandle,
    ctx,
  );
  if (!epId && !evId) return;

  const hasOtherEdge = ctx.nextEdges.some((e) => {
    if (!e) return false;
    const otherIsSrcEmail = e.source === emailNode.id && e.target === invokerNode.id;
    const otherIsTgtEmail = e.target === emailNode.id && e.source === invokerNode.id;
    if (!otherIsSrcEmail && !otherIsTgtEmail) return false;

    const otherEmailHandle = otherIsSrcEmail ? e.sourceHandle : e.targetHandle;
    if (parseEmailWebhookOutHandle(otherEmailHandle)) return false;

    const otherTemplateId =
      parseEmailTemplateOutHandle(otherEmailHandle) ||
      (typeof e.data?.emailTemplateId === "string"
        ? e.data.emailTemplateId
        : null);

    if (templateId && otherTemplateId !== templateId) {
      return false;
    }

    const otherInvokerHandle = otherIsSrcEmail ? e.targetHandle : e.sourceHandle;
    const target = extractInvokerTarget(invokerNode.id, otherInvokerHandle, ctx);
    if (epId) return target.epId === epId;
    if (evId) return target.evId === evId;
    return false;
  });

  if (hasOtherEdge) return;

  const shouldRemoveStep = (step: PipelineStep) =>
    step.type === "email_send" &&
    (step.emailNodeId === emailNode.id || step.databaseId === emailNode.id) &&
    (!templateId || step.emailTemplateId === templateId);

  if (epId) {
    ctx.nextEndpoints = ctx.nextEndpoints.map((ep) => {
      if (ep.id !== epId || !ep.pipelineSteps || ep.pipelineSteps.length === 0) {
        return ep;
      }
      const { steps: updatedSteps, changed } = filterEmailStepsRecursive(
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
      const { steps: updatedSteps, changed } = filterEmailStepsRecursive(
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
