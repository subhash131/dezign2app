// ═══════════════════════════════════════════════════════════════
// MODULE: WebSocketEmitStepRenderer
// LAYER:  generators / routeGenerator / pipeline / renderers
// EMITS:  Typed WebSocket emitter helper calls from ../lib
// ═══════════════════════════════════════════════════════════════

import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import { PipelineStep } from "@workspace/canvas/types";
import { PipelineRenderContext } from "../types";
import { resolveBinding } from "../sourceResolver";
import { renderInlineWebSocketStep } from "./realtimeStepHelpers";

/**
 * Renders a `websocket_emit` pipeline step using the typed emitter function
 * generated in `src/lib/wsEmitters.ts` (re-exported from `../lib`).
 */
export function renderWebSocketEmitStep(
  step: PipelineStep,
  ctx: PipelineRenderContext,
): string[] {
  const { outputVariable, inputBindings = [] } = step;
  const wsNode =
    step.websocketNodeId && ctx.allNodes
      ? ctx.allNodes.find(
          (n) => n.id === step.websocketNodeId && n.type === "websocket",
        )
      : undefined;
  const matchedEmitter = wsNode
    ? (wsNode.data?.emitters || []).find(
        (em) => em.id === step.websocketResourceId,
      ) ||
      (wsNode.data?.clientEmitters || []).find(
        (em) => em.id === step.websocketResourceId,
      )
    : undefined;

  if (!step.websocketNodeId && !matchedEmitter && !step.functionRef?.name) {
    return renderInlineWebSocketStep(step, ctx);
  }

  const rawName =
    matchedEmitter?.name ||
    step.name ||
    "message";
  const fnName =
    step.functionRef?.name ||
    getWebSocketEmitterFunctionName(rawName, "server");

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
