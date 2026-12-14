import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_IDENTITY_CONNECTION,
  BACKEND_EDGE_MESSAGE,
  getPaymentsDiscountOutHandle,
  getPaymentsProductOutHandle,
  getPaymentsWebhookOutHandle,
  PAYMENTS_PLUGIN_IN_HANDLE,
  PAYMENTS_PLUGIN_OUT_HANDLE,
} from "@workspace/canvas";
import { paymentsEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

export const paymentsEdgeEntry = defineEdgeTool({
  kind: "payments",
  name: "connect_payments_edge",
  description:
    "Create or update a Payments (Creem) integration edge: product checkout (`payments-out-product-<planId>`), discount (`payments-out-discount-<discountId>`), webhook (`payments-out-webhook-<handlerIdOrEvent>` -> `endpoint-in-<epId>` / `topics:in:<tId>` / `langgraph-in`), or Auth plugin (`injects-plugin-out` -> `payments-plugin-in`).",
  edgeTypes: [
    BACKEND_EDGE_CONNECTION,
    BACKEND_EDGE_MESSAGE,
    BACKEND_EDGE_IDENTITY_CONNECTION,
  ],
  requireAnyNodeTypes: ["payments"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...paymentsEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "payments" && !effSourceHandle) {
      if (tType === "auth") {
        effSourceHandle = PAYMENTS_PLUGIN_OUT_HANDLE;
        if (!effTargetHandle) effTargetHandle = PAYMENTS_PLUGIN_IN_HANDLE;
      } else if (input.paymentsWebhookHandlerId || input.paymentsWebhookEvent) {
        effSourceHandle = getPaymentsWebhookOutHandle(
          input.paymentsWebhookHandlerId || input.paymentsWebhookEvent!,
        );
      } else if (input.paymentsDiscountId) {
        effSourceHandle = getPaymentsDiscountOutHandle(input.paymentsDiscountId);
      } else if (input.paymentsProductId) {
        effSourceHandle = getPaymentsProductOutHandle(input.paymentsProductId);
      }
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      paymentsProductId: input.paymentsProductId,
      paymentsProductName: input.paymentsProductName,
      paymentsDiscountId: input.paymentsDiscountId,
      paymentsDiscountCode: input.paymentsDiscountCode,
      paymentsWebhookHandlerId: input.paymentsWebhookHandlerId,
      paymentsWebhookEvent: input.paymentsWebhookEvent,
      paymentsWebhookEvents: input.paymentsWebhookEvents,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "payments";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Payments Wire: ${src} -> ${tgt}`;
  },
});

export const connectPaymentsEdgeTool = paymentsEdgeEntry.tool;
