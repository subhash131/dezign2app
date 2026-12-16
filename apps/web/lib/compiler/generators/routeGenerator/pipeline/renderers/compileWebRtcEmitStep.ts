// ═══════════════════════════════════════════════════════════════
// MODULE: WebRtcEmitStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Typed WebRTC emitter helper calls from ../lib or webrtcBroadcast fallback
// ═══════════════════════════════════════════════════════════════

import { getWebRtcEmitterFunctionName } from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";
import {
  compilePayloadBindingsExpr,
  resolveDeliveryStringExpr,
} from "./realtimeStepHelpers";

/**
 * Renders a `webrtc_emit` pipeline step.
 * Uses the typed emitter function generated in `src/lib/rtcEmitters.ts` when linked
 * to a `WebRtcNode` emitter or explicit `functionRef`, falling back to `webrtcBroadcast`.
 */
export function renderWebRtcEmitStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const { inputBindings = [], outputVariable } = step;

  const rtcNode =
    step.webrtcNodeId && ctx.allNodes
      ? ctx.allNodes.find(
          (n) => n.id === step.webrtcNodeId && n.type === "webrtc",
        )
      : undefined;
  const matchedEmitter = rtcNode
    ? (rtcNode.data?.rtcEmitters || []).find(
        (em) => em.id === step.webrtcResourceId,
      ) ||
      (rtcNode.data?.rtcClientEmitters || []).find(
        (em) => em.id === step.webrtcResourceId,
      )
    : undefined;

  if (step.webrtcNodeId || matchedEmitter || step.functionRef?.name) {
    const rawName = matchedEmitter?.name || step.name || "signal";
    const fnName =
      step.functionRef?.name ||
      getWebRtcEmitterFunctionName(rawName, "server");

    const fieldTypeMap = new Map<string, string>(
      (
        matchedEmitter?.payloadSchema?.fields ||
        step.functionRef?.inputSchema ||
        []
      ).map((f) => [f.name.trim(), f.type || "string"]),
    );

    const declPrefix = !outputVariable
      ? ""
      : step.declarationKind === "reassign"
        ? `${outputVariable} = `
        : `${step.declarationKind || "const"} ${outputVariable} = `;

    const fields: string[] = [];
    const seenArgs = new Set<string>();
    for (const b of inputBindings) {
      const argName = b.argName?.trim();
      if (!argName || seenArgs.has(argName)) continue;
      seenArgs.add(argName);

      const fieldType = fieldTypeMap.get(argName);
      let expr = resolveBinding(b, ctx);
      if (
        fieldType === "number" &&
        b.source?.kind === "inline" &&
        typeof b.source.value === "string"
      ) {
        const trimmed = b.source.value.trim();
        if (trimmed !== "" && Number.isFinite(Number(trimmed))) {
          expr = String(Number(trimmed));
        }
      }
      fields.push(`${argName}: ${expr}`);
    }

    if (fields.length === 0) {
      return [`${declPrefix}await ${fnName}({});`];
    }

    return [
      `${declPrefix}await ${fnName}({`,
      ...fields.map((f) => `  ${f},`),
      `});`,
    ];
  }

  const effectiveEventName = step.clientDeliveryEventName || step.name || "message";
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
  const roomParam = step.clientDeliveryRoom
    ? `, ${resolveDeliveryStringExpr(step.clientDeliveryRoom, ctx, inputBindings)}`
    : "";

  const rawLines: string[] = [
    `// --- Push to Client via WebRTC Data Channel${targetServerComment} ---`,
    `webrtcBroadcast(${eventNameExpr}, ${payloadExpr}${roomParam});`,
  ];

  const fallbackOut = outputVariable ?? "deliveryResult";
  if (fallbackOut) {
    rawLines.push(
      `const ${fallbackOut} = { delivered: true, event: ${eventNameExpr} };`,
    );
  }

  return rawLines;
}
