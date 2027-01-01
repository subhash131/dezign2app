import type { FrontendActionStepDraft } from "@workspace/canvas";
import { toVarName } from "../../../../utils";
import {
  resolveFieldSourceExpression,
  type SourceResolutionContext,
} from "./transformerStepResolver";

export type HookSetterValueTypeMap = ReadonlyMap<string, string>;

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

function inferHookSetterValueType(
  step: FrontendActionStepDraft,
  setterValueTypes?: HookSetterValueTypeMap,
): string {
  const { key } = resolveHookCallCallbackKey(step);
  const declaredType = setterValueTypes?.get(key);
  if (declaredType) return declaredType;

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
    if (prop === "checked") return "boolean";
    return "string";
  }
  if (
    src.kind === "query_param" ||
    src.kind === "route_param" ||
    src.kind === "cookie" ||
    src.kind === "auth_token" ||
    src.kind === "local_storage" ||
    src.kind === "session_storage"
  ) {
    return "string";
  }
  return "string | number | boolean | null | undefined";
}

function collectAllHookCallStepsRecursive(
  actionSteps?: FrontendActionStepDraft[],
): FrontendActionStepDraft[] {
  if (!Array.isArray(actionSteps)) return [];
  const collected: FrontendActionStepDraft[] = [];
  const visit = (steps?: FrontendActionStepDraft[]) => {
    if (!Array.isArray(steps)) return;
    for (const step of steps) {
      if (step.type === "hook_call") {
        collected.push(step);
      }
      if (step.enableOnExecuting) visit(step.onExecutingSteps);
      if (step.enableOnSuccess) visit(step.onSuccessSteps);
      if (step.enableOnError) visit(step.onErrorSteps);
      visit(step.thenSteps);
      visit(step.elseSteps);
      visit(step.trySteps);
      visit(step.catchSteps);
      visit(step.loopSteps);
      for (const branch of step.parallelBranches || []) {
        visit(branch.steps);
      }
    }
  };
  visit(actionSteps);
  return collected;
}

export function collectHookCallCallbacks(
  actionSteps?: FrontendActionStepDraft[],
  setterValueTypes?: HookSetterValueTypeMap,
): HookCallCallbackDescriptor[] {
  const seen = new Set<string>();
  const result: HookCallCallbackDescriptor[] = [];

  for (const step of collectAllHookCallStepsRecursive(actionSteps)) {
    const { key, mode } = resolveHookCallCallbackKey(step);
    if (seen.has(key)) continue;
    seen.add(key);

    const tsType =
      mode === "setter"
        ? `(value: ${inferHookSetterValueType(step, setterValueTypes)}) => void`
        : mode === "dispatch"
          ? "(action: { type: string; payload?: string | number | boolean | null | object }) => void"
          : "(...args: (string | number | boolean | null | undefined | object)[]) => string | number | boolean | null | undefined | object | void";

    result.push({ key, mode, tsType });
  }

  return result;
}

const BUILTIN_TS_TYPE_NAMES = new Set([
  "string",
  "number",
  "boolean",
  "null",
  "undefined",
  "void",
  "never",
  "object",
  "symbol",
  "bigint",
  "Record",
  "Array",
  "Promise",
  "Set",
  "Map",
  "Date",
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Omit",
]);

export function collectHookCallbackTypeImports(
  callbacks: HookCallCallbackDescriptor[],
  existingSource: string = "",
): string {
  const names = new Set<string>();
  for (const cb of callbacks) {
    const matches = cb.tsType.match(/\b[A-Z][A-Za-z0-9_$]*\b/g) || [];
    for (const ident of matches) {
      if (BUILTIN_TS_TYPE_NAMES.has(ident)) continue;
      if (new RegExp(`\\b${ident}\\b`).test(existingSource)) continue;
      names.add(ident);
    }
  }
  if (names.size === 0) return "";
  return `import type { ${Array.from(names).sort().join(", ")} } from "@workspace/types";\n`;
}

/**
 * Collects custom PascalCase type names referenced by `variable` steps in `actionSteps`
 * (including nested `condition`, `try_catch`, and `loop` branches) and emits a
 * `import type { ... } from "@workspace/types";` statement for any not already in `existingSource`.
 */
export function collectActionStepTypeImports(
  steps: FrontendActionStepDraft[] | undefined,
  existingSource: string = "",
): string {
  const names = new Set<string>();
  const visit = (list: FrontendActionStepDraft[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const s of list) {
      if (!s) continue;
      if (s.type === "variable" && typeof s.variableDataType === "string" && s.variableDataType.trim()) {
        const matches = s.variableDataType.match(/\b[A-Z][A-Za-z0-9_$]*\b/g) || [];
        for (const ident of matches) {
          if (BUILTIN_TS_TYPE_NAMES.has(ident)) continue;
          if (new RegExp(`\\b${ident}\\b`).test(existingSource)) continue;
          names.add(ident);
        }
      }
      if (s.thenSteps) visit(s.thenSteps);
      if (s.elseSteps) visit(s.elseSteps);
      if (s.trySteps) visit(s.trySteps);
      if (s.catchSteps) visit(s.catchSteps);
      if (s.loopSteps) visit(s.loopSteps);
    }
  };
  visit(steps);
  if (names.size === 0) return "";
  return `import type { ${Array.from(names).sort().join(", ")} } from "@workspace/types";\n`;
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
  setterValueTypes?: HookSetterValueTypeMap,
): string {
  const { key, mode } = resolveHookCallCallbackKey(step);

  if (mode === "setter") {
    const targetType = inferHookSetterValueType(step, setterValueTypes);
    const src = step.hookValueSource;

    if (!src) {
      if (targetType === "boolean") return `${indent}ctx.hooks?.${key}?.(false);\n`;
      if (targetType === "number") return `${indent}ctx.hooks?.${key}?.(0);\n`;
      if (targetType === "string") return `${indent}ctx.hooks?.${key}?.("");\n`;
      return `${indent}ctx.hooks?.${key}?.(undefined);\n`;
    }

    if (src.kind === "literal") {
      const raw = String(src.value ?? "").trim();
      if (targetType === "boolean") {
        return `${indent}ctx.hooks?.${key}?.(${raw.toLowerCase() === "true"});\n`;
      }
      if (targetType === "number") {
        const num = Number(raw);
        return `${indent}ctx.hooks?.${key}?.(${raw !== "" && Number.isFinite(num) ? num : 0});\n`;
      }
      if (targetType.endsWith("[]") && raw === "[]") {
        return `${indent}ctx.hooks?.${key}?.([]);\n`;
      }
      if (targetType.startsWith("Record<") && raw === "{}") {
        return `${indent}ctx.hooks?.${key}?.({});\n`;
      }
      if (raw === "null" && targetType.includes("null")) {
        return `${indent}ctx.hooks?.${key}?.(null);\n`;
      }
      return `${indent}ctx.hooks?.${key}?.(${JSON.stringify(src.value ?? "")});\n`;
    }

    const valExpr = resolveFieldSourceExpression(src, ctx);

    if (targetType === "string") {
      if (
        src.kind === "query_param" ||
        src.kind === "cookie" ||
        src.kind === "auth_token"
      ) {
        return `${indent}ctx.hooks?.${key}?.(${valExpr});\n`;
      }
      if (
        src.kind === "state_var" ||
        src.kind === "prev_response" ||
        src.kind === "realtime_payload"
      ) {
        return (
          `${indent}{\n` +
          `${indent}  const _hookVal = ${valExpr};\n` +
          `${indent}  if (typeof _hookVal === "string") {\n` +
          `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
          `${indent}  } else if (typeof _hookVal === "number" || typeof _hookVal === "boolean") {\n` +
          `${indent}    ctx.hooks?.${key}?.(String(_hookVal));\n` +
          `${indent}  }\n` +
          `${indent}}\n`
        );
      }
      return (
        `${indent}{\n` +
        `${indent}  const _hookVal = ${valExpr};\n` +
        `${indent}  if (typeof _hookVal === "string") {\n` +
        `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
        `${indent}  }\n` +
        `${indent}}\n`
      );
    }

    if (targetType === "boolean") {
      return (
        `${indent}{\n` +
        `${indent}  const _hookVal = ${valExpr};\n` +
        `${indent}  if (typeof _hookVal === "boolean") {\n` +
        `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
        `${indent}  } else if (typeof _hookVal === "string") {\n` +
        `${indent}    ctx.hooks?.${key}?.(_hookVal === "true");\n` +
        `${indent}  }\n` +
        `${indent}}\n`
      );
    }

    if (targetType === "number") {
      return (
        `${indent}{\n` +
        `${indent}  const _hookVal = ${valExpr};\n` +
        `${indent}  if (typeof _hookVal === "number") {\n` +
        `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
        `${indent}  } else if (typeof _hookVal === "string" && _hookVal.trim() !== "" && !Number.isNaN(Number(_hookVal))) {\n` +
        `${indent}    ctx.hooks?.${key}?.(Number(_hookVal));\n` +
        `${indent}  }\n` +
        `${indent}}\n`
      );
    }

    if (targetType === "string[]") {
      return (
        `${indent}{\n` +
        `${indent}  const _hookVal = ${valExpr};\n` +
        `${indent}  if (Array.isArray(_hookVal) && _hookVal.every((_item): _item is string => typeof _item === "string")) {\n` +
        `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
        `${indent}  }\n` +
        `${indent}}\n`
      );
    }

    if (targetType === "string | number | boolean | null | undefined") {
      if (src.kind === "route_param") {
        return (
          `${indent}{\n` +
          `${indent}  const _hookVal = ${valExpr};\n` +
          `${indent}  ctx.hooks?.${key}?.(Array.isArray(_hookVal) ? _hookVal.join("/") : _hookVal);\n` +
          `${indent}}\n`
        );
      }
      return `${indent}ctx.hooks?.${key}?.(${valExpr});\n`;
    }

    const allowsNull = targetType.includes("null");
    return (
      `${indent}{\n` +
      `${indent}  const _hookVal = ${valExpr};\n` +
      `${indent}  if (_hookVal !== undefined${allowsNull ? "" : " && _hookVal !== null"}) {\n` +
      `${indent}    ctx.hooks?.${key}?.(_hookVal);\n` +
      `${indent}  }\n` +
      `${indent}}\n`
    );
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
  setterValueTypes?: HookSetterValueTypeMap,
): string {
  return steps
    .map((s) => renderHookCallInvocation(s, stepOutputMap, ctx, indent, setterValueTypes))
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

  for (const step of collectAllHookCallStepsRecursive(actionSteps)) {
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
