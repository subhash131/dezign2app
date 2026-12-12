import {
  parseEmailTemplateOutHandle,
  parseEmailWebhookOutHandle,
} from "@workspace/canvas";
import { BackendEdge, PipelineStep } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";
import {
  extractInvokerTarget,
  extractWebSocketListenerTarget,
  pruneInvokerPipelineSteps,
  pruneWebSocketListenerPipelineSteps,
} from "./invokerStepCleanup";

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
    invokerNode.type === "worker" ||
    invokerNode.type === "websocket";
  if (!isServiceInvoker) return;

  const emailHandle = isSourceEmail ? edge.sourceHandle : edge.targetHandle;
  const invokerHandle = isSourceEmail ? edge.targetHandle : edge.sourceHandle;

  if (parseEmailWebhookOutHandle(emailHandle)) return;

  const templateId =
    parseEmailTemplateOutHandle(emailHandle) ||
    (typeof edge.data?.emailTemplateId === "string"
      ? edge.data.emailTemplateId
      : null);

  const wsTarget =
    invokerNode.type === "websocket"
      ? extractWebSocketListenerTarget(invokerHandle)
      : { listenerId: null, isClient: false };
  const { epId, evId } =
    invokerNode.type === "websocket"
      ? { epId: null, evId: null }
      : extractInvokerTarget(invokerNode.id, invokerHandle, ctx);
  if (!epId && !evId && !wsTarget.listenerId) return;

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
    if (wsTarget.listenerId) {
      return otherInvokerHandle === invokerHandle;
    }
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

  if (wsTarget.listenerId) {
    pruneWebSocketListenerPipelineSteps(
      invokerNode.id,
      wsTarget.listenerId,
      wsTarget.isClient,
      ctx,
      shouldRemoveStep,
    );
    return;
  }

  pruneInvokerPipelineSteps(epId, evId, ctx, shouldRemoveStep);
}
