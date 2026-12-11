import {
  PipelineStep,
  PipelineStepInputSource,
  ConditionExpr,
} from "@workspace/canvas/types";

/**
 * Recursively traverses HTTP endpoint pipeline steps to collect all unique
 * lowercase header names referenced via `req_headers` bindings (or implicit
 * `auth_verify` fallback).
 */
export function collectReferencedRequestHeaders(steps: PipelineStep[]): string[] {
  const headers = new Set<string>();

  function checkSource(source?: PipelineStepInputSource) {
    if (source && source.kind === "req_headers" && source.field) {
      const cleaned = source.field.trim().toLowerCase();
      if (cleaned) {
        headers.add(cleaned);
      }
    }
  }

  function checkConditionExpr(expr?: ConditionExpr) {
    if (!expr) return;
    if ("left" in expr) {
      checkSource(expr.left);
      checkSource(expr.right);
    } else if ("and" in expr && Array.isArray(expr.and)) {
      expr.and.forEach(checkConditionExpr);
    } else if ("or" in expr && Array.isArray(expr.or)) {
      expr.or.forEach(checkConditionExpr);
    } else if ("not" in expr && expr.not) {
      checkConditionExpr(expr.not);
    }
  }

  function traverseStep(step: PipelineStep) {
    if (step.enabled === false) return;

    if (step.type === "auth_verify" && (!step.inputBindings || step.inputBindings.length === 0)) {
      headers.add("authorization");
    }

    if (Array.isArray(step.inputBindings)) {
      for (const b of step.inputBindings) {
        checkSource(b.source);
      }
    }

    for (const payloadMap of [
      step.clientDeliverySocketIo?.eventPayloads,
      step.clientDeliverySocketIo?.roomPayloads,
    ]) {
      if (payloadMap) {
        for (const bindings of Object.values(payloadMap)) {
          for (const b of bindings) {
            checkSource(b.source);
          }
        }
      }
    }

    if (step.variableSource) {
      checkSource(step.variableSource);
    }

    if (step.switchSource) {
      checkSource(step.switchSource);
    }

    if (step.loopSource) {
      checkSource(step.loopSource);
    }

    if (step.runIf) {
      checkConditionExpr(step.runIf);
    }

    if (step.conditionExpr) {
      checkConditionExpr(step.conditionExpr);
    }

    if (step.loopConditionExpr) {
      checkConditionExpr(step.loopConditionExpr);
    }

    if (Array.isArray(step.cacheMiss?.inputBindings)) {
      for (const b of step.cacheMiss.inputBindings) {
        checkSource(b.source);
      }
    }

    if (Array.isArray(step.thenSteps)) step.thenSteps.forEach(traverseStep);
    if (Array.isArray(step.elseSteps)) step.elseSteps.forEach(traverseStep);
    if (Array.isArray(step.trySteps)) step.trySteps.forEach(traverseStep);
    if (Array.isArray(step.catchSteps)) step.catchSteps.forEach(traverseStep);
    if (Array.isArray(step.cacheMissSteps)) step.cacheMissSteps.forEach(traverseStep);
    if (Array.isArray(step.switchCases)) {
      for (const sc of step.switchCases) {
        if (Array.isArray(sc.steps)) sc.steps.forEach(traverseStep);
      }
    }
    if (Array.isArray(step.switchDefault)) step.switchDefault.forEach(traverseStep);
    if (Array.isArray(step.parallelBranches)) {
      for (const branch of step.parallelBranches) {
        if (Array.isArray(branch.steps)) branch.steps.forEach(traverseStep);
      }
    }
    if (Array.isArray(step.loopBody)) step.loopBody.forEach(traverseStep);
  }

  steps.forEach(traverseStep);
  return Array.from(headers);
}
