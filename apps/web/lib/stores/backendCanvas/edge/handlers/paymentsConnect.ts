import {
  PAYMENTS_OUT_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
  getPaymentsActionDefinition,
  parsePaymentsDiscountOutHandle,
  parsePaymentsProductOutHandle,
  parsePaymentsWebhookOutHandle,
  type PaymentsDiscountConfig,
  type PaymentsPlanConfig,
} from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { toast } from "sonner";
import { ConnectionContext } from "../types";
import {
  appendStepToWebSocketListener,
  insertStepBeforeReturnResponse,
  nextUniqueOutputVariable,
  resolveServiceInvokerTarget,
  resolveWebSocketListenerTarget,
} from "./invokerTargetUtils";

/**
 * Handles connections originating from a Payments node (`payments-out-product-<id>`,
 * `payments-out-discount-<id>`, or `payments-out`) to an invoking Service /
 * Serverless / Worker endpoint or consumed event, auto-adding a matching
 * `payments_operation` PipelineStep.
 */
export function handlePaymentsConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  const isSourcePayments = sourceNode.type === "payments";
  const isTargetPayments = targetNode.type === "payments";
  if (!isSourcePayments && !isTargetPayments) {
    return false;
  }

  const paymentsNode = isSourcePayments ? sourceNode : targetNode;
  const invokerNode = isSourcePayments ? targetNode : sourceNode;
  const paymentsHandle = isSourcePayments
    ? connection.sourceHandle
    : connection.targetHandle;
  const invokerHandle = isSourcePayments
    ? connection.targetHandle
    : connection.sourceHandle;

  if (
    parsePaymentsWebhookOutHandle(paymentsHandle) ||
    paymentsHandle === PAYMENTS_PLUGIN_OUT_HANDLE
  ) {
    return false;
  }

  const productId = parsePaymentsProductOutHandle(paymentsHandle);
  const discountId = productId
    ? null
    : parsePaymentsDiscountOutHandle(paymentsHandle);

  if (
    paymentsHandle &&
    !productId &&
    !discountId &&
    paymentsHandle !== PAYMENTS_OUT_HANDLE
  ) {
    return false;
  }

  const plans: PaymentsPlanConfig[] = paymentsNode.data?.plans || [];
  const discounts: PaymentsDiscountConfig[] = paymentsNode.data?.discounts || [];
  const matchedPlan = productId
    ? plans.find((p) => p.id === productId) || plans[0]
    : undefined;
  const matchedDiscount =
    !matchedPlan && discountId
      ? discounts.find((d) => d.id === discountId) || discounts[0]
      : undefined;

  if (matchedPlan || matchedDiscount) {
    set((state) => ({
      edges: state.edges.map((e) =>
        e.id === newEdge.id
          ? {
              ...e,
              data: {
                ...e.data,
                ...(matchedPlan
                  ? {
                      paymentsProductId: matchedPlan.id,
                      paymentsProductName: matchedPlan.name,
                    }
                  : {}),
                ...(matchedDiscount
                  ? {
                      paymentsDiscountId: matchedDiscount.id,
                      paymentsDiscountCode: matchedDiscount.code,
                    }
                  : {}),
              },
            }
          : e,
      ),
    }));
  }

  const isServiceInvoker =
    invokerNode.type === "service" ||
    invokerNode.type === "serverless" ||
    invokerNode.type === "worker" ||
    invokerNode.type === "websocket";

  if (!isServiceInvoker) {
    return false;
  }

  const wsTarget =
    invokerNode.type === "websocket"
      ? resolveWebSocketListenerTarget(invokerNode, invokerHandle)
      : null;

  if (invokerNode.type === "websocket" && !wsTarget) {
    return false;
  }

  const { endpointId, consumedEventId } =
    invokerNode.type === "websocket"
      ? { endpointId: null, consumedEventId: null }
      : resolveServiceInvokerTarget(invokerNode.id, invokerHandle, get());
  if (!endpointId && !consumedEventId && !wsTarget) {
    return false;
  }

  const buildNextPipelineSteps = (
    existingSteps: PipelineStep[],
  ): PipelineStep[] | null => {
    const alreadyExists = existingSteps.some((s) => {
      if (s.type !== "payments_operation") return false;
      if (
        s.paymentsNodeId !== paymentsNode.id &&
        s.databaseId !== paymentsNode.id
      ) {
        return false;
      }
      if (matchedPlan) return s.paymentsProductId === matchedPlan.id;
      if (matchedDiscount) {
        return !s.paymentsProductId && s.paymentsDiscountId === matchedDiscount.id;
      }
      return !s.paymentsProductId && !s.paymentsDiscountId;
    });
    if (alreadyExists) return null;

    const action = matchedDiscount ? "get_discount" : "create_checkout";
    const actionDef = getPaymentsActionDefinition(action);
    const inputBindings: NonNullable<PipelineStep["inputBindings"]> = matchedDiscount
      ? [
          {
            argName: "discountCode",
            source: { kind: "inline", value: matchedDiscount.code },
          },
        ]
      : [
          matchedPlan
            ? {
                argName: "productId",
                source: matchedPlan.creemProductIdEnv
                  ? { kind: "env", field: matchedPlan.creemProductIdEnv }
                  : {
                      kind: "inline",
                      value: matchedPlan.creemProductId || matchedPlan.id,
                    },
              }
            : {
                argName: "productId",
                source: { kind: "req_body", field: "productId" },
              },
          {
            argName: "units",
            source: { kind: "inline", value: "1" },
          },
        ];

    const newStep: PipelineStep = {
      id: `step-payments-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: actionDef?.label || (matchedDiscount ? "Get / Validate Discount" : "Create Checkout"),
      type: "payments_operation",
      enabled: true,
      outputVariable: nextUniqueOutputVariable("paymentResult", existingSteps),
      declarationKind: "const",
      paymentsNodeId: paymentsNode.id,
      databaseId: paymentsNode.id,
      paymentsAction: action,
      ...(matchedPlan ? { paymentsProductId: matchedPlan.id } : {}),
      ...(matchedDiscount ? { paymentsDiscountId: matchedDiscount.id } : {}),
      functionRef: {
        name: actionDef?.helperName || (matchedDiscount ? "getDiscount" : "createCheckout"),
        importPath: "../lib/creem",
      },
      inputBindings,
    };

    return insertStepBeforeReturnResponse(existingSteps, newStep);
  };

  if (wsTarget) {
    const existingSteps = wsTarget.listener.pipelineSteps ?? [];
    const nextSteps = buildNextPipelineSteps(existingSteps);
    if (nextSteps) {
      const addedStep = nextSteps[nextSteps.length - 1];
      if (addedStep) {
        appendStepToWebSocketListener(
          invokerNode,
          wsTarget.listenerId,
          wsTarget.isClient,
          addedStep,
          get().updateNode,
        );
        toast.success(
          `Added "${matchedDiscount ? `Get Discount (${matchedDiscount.code})` : matchedPlan ? `Create Checkout (${matchedPlan.name})` : "Create Checkout"}" step to WebSocket listener "${wsTarget.listener.name || "listener"}"`,
        );
      }
    }
  } else if (endpointId) {
    const endpoint = get().endpoints.find((e) => e.id === endpointId);
    if (!endpoint) return false;
    const nextSteps = buildNextPipelineSteps(endpoint.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEndpoint(endpointId, { pipelineSteps: nextSteps });
      toast.success(
        `Added "${matchedDiscount ? `Get Discount (${matchedDiscount.code})` : matchedPlan ? `Create Checkout (${matchedPlan.name})` : "Create Checkout"}" step to ${endpoint.name || endpoint.type || "endpoint"}`,
      );
    }
  } else if (consumedEventId) {
    const event = (get().events || []).find((e) => e.id === consumedEventId);
    if (!event) return false;
    const nextSteps = buildNextPipelineSteps(event.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEvent(consumedEventId, { pipelineSteps: nextSteps });
      toast.success(
        `Added "${matchedDiscount ? `Get Discount (${matchedDiscount.code})` : matchedPlan ? `Create Checkout (${matchedPlan.name})` : "Create Checkout"}" step to event "${event.name || consumedEventId}"`,
      );
    }
  }

  return true;
}
