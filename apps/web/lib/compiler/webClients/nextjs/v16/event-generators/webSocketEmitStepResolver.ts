import { getWebSocketEmitterFunctionName } from "@workspace/canvas";
import { FrontendActionStepDraft } from "@workspace/canvas/types";
import {
  resolveFieldSourceExpression,
  SourceResolutionContext,
} from "./transformerStepResolver";

/**
 * Partitions `websocket_emit` steps into pre-API-call and post-API-call groups
 * preserving visual step sequence.
 */
export function partitionWebSocketEmitSteps(
  actionSteps: FrontendActionStepDraft[] | undefined,
  hasApiUrl: boolean,
): { preWsSteps: FrontendActionStepDraft[]; postWsSteps: FrontendActionStepDraft[] } {
  if (!actionSteps || actionSteps.length === 0) {
    return { preWsSteps: [], postWsSteps: [] };
  }

  const ordered = [...actionSteps].sort((a, b) => a.order - b.order);
  const apiIndex = hasApiUrl
    ? ordered.findIndex(
        (s) => s.type === "api_call" || s.type === "storage_put",
      )
    : -1;

  const isWsEmitStep = (s: FrontendActionStepDraft) =>
    s.type === "websocket_emit";

  if (apiIndex === -1) {
    return {
      preWsSteps: ordered.filter(isWsEmitStep),
      postWsSteps: [],
    };
  }

  return {
    preWsSteps: ordered.slice(0, apiIndex).filter(isWsEmitStep),
    postWsSteps: ordered.slice(apiIndex + 1).filter(isWsEmitStep),
  };
}

export interface ResolvedWebSocketEmitImports {
  importStatements: string[];
  uniqueStoreNames: string[];
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
}

/**
 * Collects `@/lib/ws-emitters` named imports and any store/router dependencies
 * referenced by `websocket_emit` step bindings.
 */
export function resolveWebSocketEmitImports(
  wsSteps: FrontendActionStepDraft[],
): ResolvedWebSocketEmitImports {
  const fnNames = new Set<string>();
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  const collectFromSteps = (steps: FrontendActionStepDraft[]) => {
    for (const s of steps) {
      if (s.type === "websocket_emit") {
        const fnName =
          s.functionRef?.name ||
          getWebSocketEmitterFunctionName(
            s.websocketEmitterName || s.name || "message",
            "client",
          );
        if (fnName) fnNames.add(fnName);

        for (const b of s.websocketBindings || []) {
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

  collectFromSteps(wsSteps);

  const importStatements: string[] = [];
  if (fnNames.size > 0) {
    importStatements.push(
      `import { ${Array.from(fnNames).sort().join(", ")} } from "@/lib/ws-emitters";`,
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
 * Renders a single `websocket_emit` step invocation and registers its output
 * variable in `stepOutputMap` so downstream steps can reference it.
 */
export function renderWebSocketEmitInvocation(
  step: FrontendActionStepDraft,
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent = "  ",
): string {
  const fnName =
    step.functionRef?.name ||
    getWebSocketEmitterFunctionName(
      step.websocketEmitterName || step.name || "message",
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

  const bindings = step.websocketBindings || [];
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
 * Renders an ordered list of `websocket_emit` steps into async invocations.
 */
export function renderWebSocketEmitInvocationList(
  wsSteps: FrontendActionStepDraft[],
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent = "  ",
): string {
  if (!wsSteps || wsSteps.length === 0) return "";
  return wsSteps
    .map((step) => renderWebSocketEmitInvocation(step, stepOutputMap, ctx, indent))
    .join("");
}
