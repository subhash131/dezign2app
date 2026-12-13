import {
  PAYMENTS_PLUGIN_OUT_HANDLE,
  parsePaymentsDiscountOutHandle,
  parsePaymentsProductOutHandle,
  parsePaymentsWebhookOutHandle,
} from "@workspace/canvas";
import { BackendEdge, PipelineStep } from "@workspace/canvas/types";
import { EdgeCleanupContext } from "../types";
import {
  extractInvokerTarget,
  extractWebSocketListenerTarget,
  pruneInvokerPipelineSteps,
  pruneWebSocketListenerPipelineSteps,
} from "./invokerStepCleanup";

function extractPaymentsHandleScope(
  paymentsHandle: string | null | undefined,
  edgeData: BackendEdge["data"],
): { productId: string | null; discountId: string | null } {
  const productId =
    parsePaymentsProductOutHandle(paymentsHandle) ||
    (typeof edgeData?.paymentsProductId === "string"
      ? edgeData.paymentsProductId
      : null);
  const discountId = productId
    ? null
    : parsePaymentsDiscountOutHandle(paymentsHandle) ||
      (typeof edgeData?.paymentsDiscountId === "string"
        ? edgeData.paymentsDiscountId
        : null);
  return { productId, discountId };
}

/**
 * Handles edge cleanup between Payments nodes (`payments-out-product-<id>`,
 * `payments-out-discount-<id>`, or `payments-out`) and invoking Service /
 * Serverless / Worker endpoints or consumed events, removing matching
 * `payments_operation` pipeline steps when no remaining edge wires them.
 */
export function cleanPaymentsEdge(
  edge: BackendEdge,
  ctx: EdgeCleanupContext,
): void {
  const srcNode = ctx.currentState.nodes.find((n) => n.id === edge.source);
  const tgtNode = ctx.currentState.nodes.find((n) => n.id === edge.target);

  const isSourcePayments = srcNode?.type === "payments";
  const isTargetPayments = tgtNode?.type === "payments";
  if (!isSourcePayments && !isTargetPayments) return;

  const paymentsNode = isSourcePayments ? srcNode! : tgtNode!;
  const invokerNode = isSourcePayments ? tgtNode : srcNode;
  if (!invokerNode) return;

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker" ||
    invokerNode.type === "websocket";
  if (!isServiceInvoker) return;

  const paymentsHandle = isSourcePayments ? edge.sourceHandle : edge.targetHandle;
  const invokerHandle = isSourcePayments ? edge.targetHandle : edge.sourceHandle;

  if (
    parsePaymentsWebhookOutHandle(paymentsHandle) ||
    paymentsHandle === PAYMENTS_PLUGIN_OUT_HANDLE
  ) {
    return;
  }

  const { productId, discountId } = extractPaymentsHandleScope(
    paymentsHandle,
    edge.data,
  );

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
    const otherIsSrcPayments =
      e.source === paymentsNode.id && e.target === invokerNode.id;
    const otherIsTgtPayments =
      e.target === paymentsNode.id && e.source === invokerNode.id;
    if (!otherIsSrcPayments && !otherIsTgtPayments) return false;

    const otherPaymentsHandle = otherIsSrcPayments
      ? e.sourceHandle
      : e.targetHandle;
    if (
      parsePaymentsWebhookOutHandle(otherPaymentsHandle) ||
      otherPaymentsHandle === PAYMENTS_PLUGIN_OUT_HANDLE
    ) {
      return false;
    }

    const otherScope = extractPaymentsHandleScope(otherPaymentsHandle, e.data);
    if (productId) {
      if (otherScope.productId !== productId) return false;
    } else if (discountId) {
      if (otherScope.discountId !== discountId) return false;
    } else if (otherScope.productId || otherScope.discountId) {
      return false;
    }

    const otherInvokerHandle = otherIsSrcPayments
      ? e.targetHandle
      : e.sourceHandle;
    if (wsTarget.listenerId) {
      return otherInvokerHandle === invokerHandle;
    }
    const target = extractInvokerTarget(invokerNode.id, otherInvokerHandle, ctx);
    if (epId) return target.epId === epId;
    if (evId) return target.evId === evId;
    return false;
  });

  if (hasOtherEdge) return;

  const shouldRemoveStep = (step: PipelineStep) => {
    if (step.type !== "payments_operation") return false;
    if (
      step.paymentsNodeId !== paymentsNode.id &&
      step.databaseId !== paymentsNode.id
    ) {
      return false;
    }
    if (productId) return step.paymentsProductId === productId;
    if (discountId) {
      return !step.paymentsProductId && step.paymentsDiscountId === discountId;
    }
    return !step.paymentsProductId && !step.paymentsDiscountId;
  };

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
