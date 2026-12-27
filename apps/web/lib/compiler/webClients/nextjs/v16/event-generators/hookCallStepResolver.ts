import type { FrontendActionStepDraft } from "@workspace/canvas";
import { toVarName } from "../../../../utils";
import {
  resolveFieldSourceExpression,
  type SourceResolutionContext,
} from "./transformerStepResolver";

export interface HookCallCallbackDescriptor {
  key: string;
  mode: "setter" | "dispatch" | "call";
  tsType: string;
}

export interface PartitionedHookCallSteps {
  preHookSteps: FrontendActionStepDraft[];
  postHookSteps: FrontendActionStepDraft[];
}

export function filterHookCallSteps(
  actionSteps?: FrontendActionStepDraft[],
): FrontendActionStepDraft[] {
  if (!Array.isArray(actionSteps)) return [];
  return actionSteps.filter((s) => s.type === "hook_call");
}

export function partitionHookCallSteps(
  actionSteps?: FrontendActionStepDraft[],
  hasApiUrl?: boolean,
): PartitionedHookCallSteps {
  if (!Array.isArray(actionSteps)) {
    return { preHookSteps: [], postHookSteps: [] };
  }

  const hookSteps = filterHookCallSteps(actionSteps);
  if (hookSteps.length === 0) {
    return { preHookSteps: [], postHookSteps: [] };
  }

  const apiStep = actionSteps.find((s) => s.type === "api_call");
  if (apiStep) {
    return {
      preHookSteps: hookSteps.filter((s) => s.order < apiStep.order),
      postHookSteps: hookSteps.filter((s) => s.order >= apiStep.order),
    };
  }

  if (hasApiUrl) {
    return { preHookSteps: [], postHookSteps: hookSteps };
  }

  return { preHookSteps: hookSteps, postHookSteps: [] };
}

export function resolveHookCallCallbackKey(step: FrontendActionStepDraft): {
  key: string;
  mode: "setter" | "dispatch" | "call";
} {
  const hookName = toVarName(step.hookName?.trim() || "hook");
  const mode = step.hookCallMode || "call";

  if (mode === "setter") {
    const setter = toVarName(
      step.hookSetterName?.trim() ||
        `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`,
    );
    return { key: setter, mode: "setter" };
  }

  if (mode === "dispatch") {
    return { key: "dispatch", mode: "dispatch" };
  }

  return { key: hookName, mode: "call" };
}

function inferHookSetterValueType(step: FrontendActionStepDraft): string {
  const src = step.hookValueSource;
  if (!src) return "string | number | boolean | null | undefined";
  if (src.kind === "literal") {
    const raw = String(src.value ?? "").trim();
    if (raw === "true" || raw === "false") return "boolean";
    if (/^-?\d+(\.\d+)?$/.test(raw)) return "number";
    return "string";
  }
  if (src.kind === "event_target") {
    const prop = (src.propPath || "").trim();
    if (prop === "checked") return "boolean | undefined";
    if (
      prop === "value" ||
      prop === "id" ||
      prop === "textContent" ||
      prop === "key" ||
      prop === "code" ||
      prop.startsWith("dataset.") ||
      prop.startsWith("aria-") ||
      prop.startsWith("formData.") ||
      /files\[\d+\]\.name/.test(prop)
    ) {
      return "string | undefined";
    }
  }
  return "string | number | boolean | null | undefined";
}

export function collectHookCallCallbacks(
  actionSteps?: FrontendActionStepDraft[],
): HookCallCallbackDescriptor[] {
  const seen = new Set<string>();
  const result: HookCallCallbackDescriptor[] = [];

  for (const step of filterHookCallSteps(actionSteps)) {
    const { key, mode } = resolveHookCallCallbackKey(step);
    if (seen.has(key)) continue;
    seen.add(key);

    const tsType =
      mode === "setter"
        ? `(value: ${inferHookSetterValueType(step)}) => void`
        : mode === "dispatch"
          ? "(action: { type: string; payload?: string | number | boolean | null | object }) => void"
          : "(...args: (string | number | boolean | null | undefined | object)[]) => string | number | boolean | null | undefined | object | void";

    result.push({ key, mode, tsType });
  }

  return result;
}

export function buildHooksContextType(
  callbacks: HookCallCallbackDescriptor[],
): string {
  if (callbacks.length === 0) return "";
  const props = callbacks.map((c) => `${c.key}?: ${c.tsType}`).join("; ");
  return `{ ${props} }`;
}

export function buildHooksContextInterfaceField(
  callbacks: HookCallCallbackDescriptor[],
): string {
  if (callbacks.length === 0) return "";
  const props = callbacks.map((c) => `    ${c.key}?: ${c.tsType};`).join("\n");
  return `  hooks?: {\n${props}\n  };\n`;
}

export function renderHookCallInvocation(
  step: FrontendActionStepDraft,
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent: string = "  ",
): string {
  const { key, mode } = resolveHookCallCallbackKey(step);

  if (mode === "setter") {
    const valExpr = step.hookValueSource
      ? resolveFieldSourceExpression(step.hookValueSource, ctx)
      : "undefined";
    return `${indent}ctx.hooks?.${key}?.(${valExpr});\n`;
  }

  if (mode === "dispatch") {
    const actionType = JSON.stringify(step.hookActionName?.trim() || "ACTION");
    const payloadExpr = step.hookValueSource
      ? resolveFieldSourceExpression(step.hookValueSource, ctx)
      : "";
    return payloadExpr && payloadExpr !== '""'
      ? `${indent}ctx.hooks?.${key}?.({ type: ${actionType}, payload: ${payloadExpr} });\n`
      : `${indent}ctx.hooks?.${key}?.({ type: ${actionType} });\n`;
  }

  const args = (step.hookBindings || [])
    .map((b) =>
      b.source ? resolveFieldSourceExpression(b.source, ctx) : "undefined",
    )
    .join(", ");
  const outVar = step.outputVariable?.trim()
    ? toVarName(step.outputVariable.trim())
    : "";

  if (outVar) {
    stepOutputMap.set(step.id, outVar);
    return `${indent}const ${outVar} = ctx.hooks?.${key}?.(${args});\n`;
  }
  return `${indent}ctx.hooks?.${key}?.(${args});\n`;
}

export function renderHookCallInvocationList(
  steps: FrontendActionStepDraft[],
  stepOutputMap: Map<string, string>,
  ctx: SourceResolutionContext,
  indent: string = "  ",
): string {
  return steps
    .map((s) => renderHookCallInvocation(s, stepOutputMap, ctx, indent))
    .join("");
}

export function resolveHookCallRequirements(
  actionSteps?: FrontendActionStepDraft[],
): {
  storeNames: string[];
  needsUseParams: boolean;
  needsUseSearchParams: boolean;
} {
  const storeNames = new Set<string>();
  let needsUseParams = false;
  let needsUseSearchParams = false;

  const inspect = (src?: FrontendActionStepDraft["hookValueSource"]) => {
    if (!src) return;
    if (src.kind === "state_var" && src.storeName) {
      storeNames.add(src.storeName.replace(/Store$/i, ""));
    } else if (src.kind === "route_param") {
      needsUseParams = true;
    } else if (src.kind === "query_param") {
      needsUseSearchParams = true;
    }
  };

  for (const step of filterHookCallSteps(actionSteps)) {
    inspect(step.hookValueSource);
    for (const b of step.hookBindings || []) {
      inspect(b.source);
    }
  }

  return {
    storeNames: Array.from(storeNames).filter(Boolean),
    needsUseParams,
    needsUseSearchParams,
  };
}
