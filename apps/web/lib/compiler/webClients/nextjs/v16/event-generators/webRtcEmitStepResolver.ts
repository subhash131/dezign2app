import { getWebRtcEmitterFunctionName } from "@workspace/canvas";
import { FrontendActionStepDraft } from "@workspace/canvas/types";
import {
  resolveFieldSourceExpression,
  SourceResolutionContext,
} from "./transformerStepResolver";

/**
 * Partitions `webrtc_emit` steps into pre-API-call and post-API-call groups
 * preserving visual step sequence.
 */
export function partitionWebRtcEmitSteps(
  actionSteps: FrontendActionStepDraft[] | undefined,
  hasApiUrl: boolean,
): { preRtcSteps: FrontendActionStepDraft[]; postRtcSteps: FrontendActionStepDraft[] } {
  if (!actionSteps || actionSteps.length === 0) {
    return { preRtcSteps: [], postRtcSteps: [] };
  }

  const ordered = [...actionSteps].sort((a, b) => a.order - b.order);
  const apiIndex = hasApiUrl
    ? ordered.findIndex(
        (s) => s.type === "api_call" || s.type === "storage_put",
      )
    : -1;

  const isRtcEmitStep = (s: FrontendActionStepDraft) =>
    s.type === "webrtc_emit";

  if (apiIndex === -1) {
    return {
      preRtcSteps: ordered.filter(isRtcEmitStep),
      postRtcSteps: [],
    };
  }

  return {
    preRtcSteps: ordered.slice(0, apiIndex).filter(isRtcEmitStep),
    postRtcSteps: ordered.slice(apiIndex + 1).filter(isRtcEmitStep),
  };
}

export interface ResolvedWebRtcEmitImports {
  importStatements: string[];
  uniqueStoreNames: string[];
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
}

/**
 * Collects `@/lib/rtc-emitters` named imports and any store/router dependencies
 * referenced by `webrtc_emit` step bindings.
 */
export function resolveWebRtcEmitImports(
  rtcSteps: FrontendActionStepDraft[],
): ResolvedWebRtcEmitImports {
  const fnNames = new Set<string>();
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  const collectFromSteps = (steps: FrontendActionStepDraft[]) => {
    for (const s of steps) {
      if (s.type === "webrtc_emit") {
        const fnName =
          s.functionRef?.name ||
          getWebRtcEmitterFunctionName(
            s.webrtcEmitterName || s.name || "signal",
            "client",
          );
        if (fnName) fnNames.add(fnName);

        for (const b of s.webrtcBindings || []) {
          const src = b.source;
          if (!src) continue;
          if (src.kind === "state_var" && src.sourceType === "store" && src.storeName) {
            storeNames.add(src.storeName.replace(/Store$/i, ""));
          } else if (src.kind === "route_param") {
            needsUseParams = true;
          } else if (src.kind === "query_param") {
            needsUseSearchParams = true;
          }
        }
      }
      if (s.thenSteps) collectFromSteps(s.thenSteps);
      if (s.elseSteps) collectFromSteps(s.elseSteps);
      if (s.onExecutingSteps) collectFromSteps(s.onExecutingSteps);
      if (s.onSuccessSteps) collectFromSteps(s.onSuccessSteps);
      if (s.onErrorSteps) collectFromSteps(s.onErrorSteps);
    }
  };

  collectFromSteps(rtcSteps);

  const importStatements: string[] = [];
  if (fnNames.size > 0) {
    importStatements.push(
      `import { ${Array.from(fnNames).sort().join(", ")} } from "@/lib/rtc-emitters";`,
    );
  }

  return {
    importStatements,
    uniqueStoreNames: Array.from(storeNames),
    needsUseParams,
    needsUseSearchParams,
  };
}

/**
 * Renders a single `webrtc_emit` step invocation and registers its output
 * variable in `stepOutputMap` so downstream steps can reference it.
 */
export function renderWebRtcEmitInvocation(
  step: FrontendActionStepDraft,
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent = "  ",
): string {
  const fnName =
    step.functionRef?.name ||
    getWebRtcEmitterFunctionName(
      step.webrtcEmitterName || step.name || "signal",
      "client",
    );
  const rawOutVar = step.outputVariable || `${fnName}Result`;
  const usedOutVars = new Set(stepOutputMap.values());
  let outVar = rawOutVar;
  let suffix = 2;
  while (usedOutVars.has(outVar)) {
    outVar = `${rawOutVar}${suffix++}`;
  }

  if (step.id) stepOutputMap.set(step.id, outVar);
  if (step.name) stepOutputMap.set(step.name, outVar);
  stepOutputMap.set(outVar, outVar);

  const bindings = step.webrtcBindings || [];
  if (bindings.length === 0) {
    return `${indent}const ${outVar} = await ${fnName}({});\n`;
  }

  const argLines = bindings.map((b) => {
    const valExpr = resolveFieldSourceExpression(b.source, ctx);
    return `${indent}  ${b.argName}: ${valExpr},`;
  });

  return `${indent}const ${outVar} = await ${fnName}({\n${argLines.join("\n")}\n${indent}});\n`;
}

/**
 * Renders an ordered list of `webrtc_emit` steps into async invocations.
 */
export function renderWebRtcEmitInvocationList(
  rtcSteps: FrontendActionStepDraft[],
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent = "  ",
): string {
  if (!rtcSteps || rtcSteps.length === 0) return "";
  return rtcSteps
    .map((step) => renderWebRtcEmitInvocation(step, stepOutputMap, ctx, indent))
    .join("");
}
