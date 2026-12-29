import type {
  BindingCheckItem,
  BindingCheckSource,
  ConditionExpr,
  PipelineStepDraft,
  StepBinding,
} from "../types";
import type { ValidationStepLike } from "./types";

const WHOLE_OBJECT_ARG_NAMES = new Set([
  "payload",
  "data",
  "body",
  "_spread",
]);

/**
 * Checks whether a binding argName represents the whole request/event object
 * (rather than a single scalar property).
 */
export function isWholeObjectBindingArg(argName?: string): boolean {
  const norm = (argName || "").trim().toLowerCase();
  return !norm || WHOLE_OBJECT_ARG_NAMES.has(norm);
}

/**
 * Validates if an argument binding has a properly configured, non-empty source.
 */
export function isBindingSourceConfigured(
  binding: BindingCheckItem | StepBinding | undefined,
): boolean {
  if (!binding || !binding.source || !binding.source.kind) return false;
  const source = binding.source;
  const isWholeObjectArg = isWholeObjectBindingArg(binding.argName);

  if (source.kind === "inline") {
    if ("value" in source) {
      if (source.value === undefined || source.value === null) return false;
      if (typeof source.value === "string" && source.value.trim().length === 0) {
        return false;
      }
      return true;
    }
    return false;
  }

  if (source.kind === "step_output") {
    if ("stepId" in source) {
      if (!source.stepId?.trim()) return false;
      if (isWholeObjectArg) return true;
      return Boolean(
        source.field !== undefined && String(source.field).trim().length > 0,
      );
    }
    return false;
  }

  if (source.kind === "req_body" || source.kind === "auth") {
    // If binding whole object arg (e.g. payload, body, data, auth, user), field can be empty. Otherwise field must be specified.
    if (isWholeObjectArg) return true;
    return Boolean(
      source.field !== undefined && String(source.field).trim().length > 0,
    );
  }

  if ("field" in source) {
    return Boolean(
      source.field !== undefined && String(source.field).trim().length > 0,
    );
  }

  return false;
}

/**
 * Collects duplicate argument binding issues (case-insensitive) for a step.
 */
export function collectDuplicateArgBindingIssues(
  bindings: ReadonlyArray<BindingCheckItem | StepBinding>,
  argNoun = "argument",
): string[] {
  const issues: string[] = [];
  const argCounts = new Map<string, number>();
  for (const b of bindings) {
    const norm = (b.argName || "").trim().toLowerCase();
    if (!norm) continue;
    argCounts.set(norm, (argCounts.get(norm) || 0) + 1);
  }
  for (const [normArg, count] of argCounts.entries()) {
    if (count > 1) {
      issues.push(`Duplicate ${argNoun} binding for "${normArg}".`);
    }
  }
  return issues;
}

/**
 * Checks whether `bindings` contains a configured binding for `fieldName` (case-insensitive).
 */
export function hasConfiguredBinding(
  bindings: ReadonlyArray<BindingCheckItem | StepBinding>,
  fieldName: string,
): boolean {
  const target = fieldName.trim().toLowerCase();
  const binding = bindings.find(
    (b) => (b.argName || "").trim().toLowerCase() === target,
  );
  return Boolean(binding && isBindingSourceConfigured(binding));
}

/**
 * Parses loose JSON (tolerating comments, single-quoted/backtick strings,
 * trailing commas, and unquoted keys) into a plain object when valid.
 */
export function parseSchemaJsonObject(rawJson?: string): object | null {
  if (!rawJson || !rawJson.trim()) return null;
  const parseIfObject = (text: string): object | null => {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  };
  try {
    return parseIfObject(rawJson);
  } catch {
    try {
      const normalized = rawJson
        .replace(/\/\*[\s\S]*?\*\/|([^:]|^)\/\/.*$/gm, "$1")
        .replace(/`([\s\S]*?)`/g, (_, content: string) => {
          const escaped = content
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r?\n/g, "\\n");
          return `"${escaped}"`;
        })
        .replace(/'((?:\\.|[^'])*)'/g, (_, content: string) => {
          const escaped = content.replace(/"/g, '\\"');
          return `"${escaped}"`;
        })
        .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$-]*)\s*:/g, '$1"$2":')
        .replace(/,\s*([}\]])/g, "$1");
      return parseIfObject(normalized);
    } catch {
      return null;
    }
  }
}

export function collectSourcesFromConditionExpr(
  expr: ConditionExpr | undefined,
  out: BindingCheckSource[],
): void {
  if (!expr) return;
  if ("left" in expr) {
    if (expr.left) out.push(expr.left);
    if (expr.right) out.push(expr.right);
  } else if ("and" in expr && Array.isArray(expr.and)) {
    expr.and.forEach((child) => collectSourcesFromConditionExpr(child, out));
  } else if ("or" in expr && Array.isArray(expr.or)) {
    expr.or.forEach((child) => collectSourcesFromConditionExpr(child, out));
  } else if ("not" in expr && expr.not) {
    collectSourcesFromConditionExpr(expr.not, out);
  }
}

export function collectStepBindingSources(
  step: PipelineStepDraft,
): BindingCheckSource[] {
  const sources: BindingCheckSource[] = [];
  if (Array.isArray(step.inputBindings)) {
    for (const b of step.inputBindings) {
      if (b?.source) sources.push(b.source);
    }
  }
  if (step.variableSource) sources.push(step.variableSource);
  if (step.switchSource) sources.push(step.switchSource);
  if (step.loopSource) sources.push(step.loopSource);
  if (step.conditionExpr) collectSourcesFromConditionExpr(step.conditionExpr, sources);
  if (step.runIf) collectSourcesFromConditionExpr(step.runIf, sources);
  if (step.loopConditionExpr) {
    collectSourcesFromConditionExpr(step.loopConditionExpr, sources);
  }
  if (Array.isArray(step.cacheMiss?.inputBindings)) {
    for (const b of step.cacheMiss.inputBindings) {
      if (b?.source) sources.push(b.source);
    }
  }
  if (Array.isArray(step.cacheMiss?.writeBackInputBindings)) {
    for (const b of step.cacheMiss.writeBackInputBindings) {
      if (b?.source) sources.push(b.source);
    }
  }
  return sources;
}

/**
 * Recursively collects all nested steps within control flow blocks.
 */
export function collectNestedSteps(step: PipelineStepDraft): PipelineStepDraft[];
export function collectNestedSteps(step: ValidationStepLike): ValidationStepLike[];
export function collectNestedSteps(step: ValidationStepLike): ValidationStepLike[] {
  const nested: ValidationStepLike[] = [];
  const sAny = step as PipelineStepDraft;

  const pushBranch = (children?: PipelineStepDraft[]) => {
    if (!children) return;
    for (const s of children) {
      nested.push(s, ...collectNestedSteps(s));
    }
  };

  pushBranch(sAny.thenSteps);
  pushBranch(sAny.elseSteps);
  pushBranch(sAny.trySteps);
  pushBranch(sAny.catchSteps);
  if (sAny.switchCases) {
    for (const c of sAny.switchCases) {
      pushBranch(c.steps);
    }
  }
  pushBranch(sAny.switchDefault);
  if (sAny.parallelBranches) {
    for (const b of sAny.parallelBranches) {
      pushBranch(b.steps);
    }
  }
  pushBranch(sAny.loopBody);
  pushBranch(sAny.cacheMissSteps);

  return nested;
}

/**
 * Flattens all pipeline steps recursively including control flow branches.
 */
export function flattenAllPipelineSteps(steps: PipelineStepDraft[]): PipelineStepDraft[];
export function flattenAllPipelineSteps(steps: ValidationStepLike[]): ValidationStepLike[];
export function flattenAllPipelineSteps(
  steps: ValidationStepLike[],
): ValidationStepLike[] {
  const result: ValidationStepLike[] = [];
  for (const step of steps) {
    result.push(step, ...collectNestedSteps(step));
  }
  return result;
}
