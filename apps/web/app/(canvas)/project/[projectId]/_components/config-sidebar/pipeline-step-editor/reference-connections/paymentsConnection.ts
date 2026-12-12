import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  PAYMENTS_OUT_HANDLE,
  getPaymentsDiscountOutHandle,
  getPaymentsProductOutHandle,
} from "@workspace/canvas";
import type { BackendNode } from "@workspace/canvas/types";
import { PipelineStepDraft } from "../types";
import { flattenAllPipelineSteps } from "../stepConstants";

export interface EnsurePaymentsConnectionParams {
  paymentsNodeId?: string;
  paymentsProductId?: string;
  paymentsDiscountId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  targetHandle?: string;
}

export interface CleanupPaymentsConnectionParams {
  paymentsNodeId?: string;
  paymentsProductId?: string;
  paymentsDiscountId?: string;
  serviceNodeId?: string;
  endpointId?: string;
  consumedEventId?: string;
  targetHandle?: string;
  remainingSteps: PipelineStepDraft[];
}

function getServiceTargetHandle(
  endpointId?: string,
  consumedEventId?: string,
): string | null {
  if (endpointId) return `endpoint-in-${endpointId}`;
  if (consumedEventId) return `consumedEvents-in-${consumedEventId}`;
  return null;
}

export function resolvePaymentsStepSourceHandle(
  paymentsNode: BackendNode | undefined,
  paymentsProductId?: string,
  paymentsDiscountId?: string,
): string {
  if (paymentsProductId) {
    const hasPlan = paymentsNode?.data?.plans?.some((p) => p.id === paymentsProductId);
    if (!paymentsNode || hasPlan) {
      return getPaymentsProductOutHandle(paymentsProductId);
    }
  }
  if (paymentsDiscountId) {
    const hasDiscount = paymentsNode?.data?.discounts?.some(
      (d) => d.id === paymentsDiscountId,
    );
    if (!paymentsNode || hasDiscount) {
      return getPaymentsDiscountOutHandle(paymentsDiscountId);
    }
  }
  return PAYMENTS_OUT_HANDLE;
}

/**
 * Ensures a canvas edge connects the Payments node (product handle, discount handle,
 * or general `payments-out` handle) to the invoking Service endpoint or consumed event.
 */
export function ensurePaymentsConnection({
  paymentsNodeId,
  paymentsProductId,
  paymentsDiscountId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  targetHandle: explicitTargetHandle,
}: EnsurePaymentsConnectionParams): void {
  if (!paymentsNodeId || !serviceNodeId) return;
  const targetHandle = explicitTargetHandle || getServiceTargetHandle(endpointId, consumedEventId);
  if (!targetHandle) return;

  const store = useBackendCanvasStore.getState();
  const paymentsNode = store.nodes.find(
    (n) => n.id === paymentsNodeId && n.type === "payments",
  );
  const serviceNode = store.nodes.find((n) => n.id === serviceNodeId);
  if (!paymentsNode || !serviceNode) return;

  const sourceHandle = resolvePaymentsStepSourceHandle(
    paymentsNode,
    paymentsProductId,
    paymentsDiscountId,
  );

  const alreadyExists = store.edges.some(
    (e) =>
      e.source === paymentsNode.id &&
      e.target === serviceNode.id &&
      e.sourceHandle === sourceHandle &&
      e.targetHandle === targetHandle,
  );
  if (alreadyExists) return;

  const matchedPlan = paymentsProductId
    ? paymentsNode.data?.plans?.find((p) => p.id === paymentsProductId)
    : undefined;
  const matchedDiscount =
    !matchedPlan && paymentsDiscountId
      ? paymentsNode.data?.discounts?.find((d) => d.id === paymentsDiscountId)
      : undefined;

  store.addEdge({
    id: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: paymentsNode.id,
    target: serviceNode.id,
    sourceHandle,
    targetHandle,
    type: "connection",
    data: matchedPlan
      ? {
          paymentsProductId: matchedPlan.id,
          paymentsProductName: matchedPlan.name,
        }
      : matchedDiscount
        ? {
            paymentsDiscountId: matchedDiscount.id,
            paymentsDiscountCode: matchedDiscount.code,
          }
        : undefined,
  });
}

/**
 * Removes the canvas edge between a Payments node handle and the Service
 * endpoint/event if no remaining pipeline step still references that handle.
 */
export function cleanupPaymentsConnection({
  paymentsNodeId,
  paymentsProductId,
  paymentsDiscountId,
  serviceNodeId,
  endpointId,
  consumedEventId,
  targetHandle: explicitTargetHandle,
  remainingSteps,
}: CleanupPaymentsConnectionParams): void {
  if (!paymentsNodeId || !serviceNodeId) return;
  const targetHandle = explicitTargetHandle || getServiceTargetHandle(endpointId, consumedEventId);
  if (!targetHandle) return;

  const store = useBackendCanvasStore.getState();
  const paymentsNode = store.nodes.find(
    (n) => n.id === paymentsNodeId && n.type === "payments",
  );
  const targetSourceHandle = resolvePaymentsStepSourceHandle(
    paymentsNode,
    paymentsProductId,
    paymentsDiscountId,
  );

  const flatRemaining = flattenAllPipelineSteps(remainingSteps);
  const stillReferenced = flatRemaining.some((s) => {
    if (s.type !== "payments_operation") return false;
    const stepPaymentsId = s.paymentsNodeId || s.databaseId;
    if (stepPaymentsId !== paymentsNodeId) return false;
    return (
      resolvePaymentsStepSourceHandle(
        paymentsNode,
        s.paymentsProductId,
        s.paymentsDiscountId,
      ) === targetSourceHandle
    );
  });
  if (stillReferenced) return;

  const edgesToDelete = store.edges.filter(
    (e) =>
      e.source === paymentsNodeId &&
      e.target === serviceNodeId &&
      e.sourceHandle === targetSourceHandle &&
      e.targetHandle === targetHandle,
  );
  edgesToDelete.forEach((e) => store.deleteEdge(e.id));
}
