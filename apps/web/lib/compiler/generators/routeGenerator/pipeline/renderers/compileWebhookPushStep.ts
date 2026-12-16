// ═══════════════════════════════════════════════════════════════
// MODULE: WebhookPushStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Outbound HTTP webhook push via fetch
// ═══════════════════════════════════════════════════════════════

import { resolveServerWebhookUrl } from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import {
  compilePayloadBindingsExpr,
  resolveDeliveryStringExpr,
} from "./realtimeStepHelpers";

/**
 * Renders a `webhook_push` pipeline step for outbound HTTP webhook delivery.
 */
export function renderWebhookPushStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const {
    inputBindings = [],
    clientDeliveryEventName,
    outputVariable = "deliveryResult",
  } = step;
  const effectiveEventName = clientDeliveryEventName || step.name || "message";
  const eventNameExpr = resolveDeliveryStringExpr(
    effectiveEventName,
    ctx,
    inputBindings,
  );
  const payloadExpr = compilePayloadBindingsExpr(
    inputBindings,
    ctx,
    ctx.bodyVar || "{}",
  );

  const targetServerNode = step.clientDeliveryTargetServerId
    ? ctx.allNodes?.find((n) => n.id === step.clientDeliveryTargetServerId)
    : undefined;
  const targetServerComment = targetServerNode
    ? ` (Target Server: ${targetServerNode.data?.label || targetServerNode.type})`
    : "";
  const resolvedServerUrl = targetServerNode
    ? resolveServerWebhookUrl(targetServerNode, step.clientDeliveryTargetEndpointId)
    : undefined;
  const url = JSON.stringify(
    step.clientDeliveryWebhookUrl?.trim() ||
      resolvedServerUrl ||
      "https://example.com/webhook",
  );
  const method = JSON.stringify(step.clientDeliveryWebhookMethod || "POST");

  const rawLines: string[] = [
    `// --- Push to Client via Outbound Webhook${targetServerComment} ---`,
    `await fetch(${url}, {`,
    `  method: ${method},`,
    `  headers: { "Content-Type": "application/json" },`,
    `  body: JSON.stringify(${payloadExpr}),`,
    `});`,
  ];

  if (outputVariable) {
    rawLines.push(
      `const ${outputVariable} = { delivered: true, event: ${eventNameExpr} };`,
    );
  }

  return rawLines;
}
