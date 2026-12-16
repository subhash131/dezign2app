// ═══════════════════════════════════════════════════════════════
// MODULE: SseStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Server-Sent Events (SSE) delivery via sseBroadcast
// ═══════════════════════════════════════════════════════════════

import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import {
  compilePayloadBindingsExpr,
  resolveDeliveryStringExpr,
} from "./realtimeStepHelpers";

/**
 * Renders an `sse` pipeline step that pushes an event to connected SSE clients.
 */
export function renderSseStep(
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

  const rawLines: string[] = [
    `// --- Push to Client via Server-Sent Events (SSE)${targetServerComment} ---`,
    `sseBroadcast(${eventNameExpr}, ${payloadExpr});`,
  ];

  if (outputVariable) {
    rawLines.push(
      `const ${outputVariable} = { delivered: true, event: ${eventNameExpr} };`,
    );
  }

  return rawLines;
}
