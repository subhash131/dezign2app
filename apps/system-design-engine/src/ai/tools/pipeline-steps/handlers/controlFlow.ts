import type {
  NodeLike,
  PipelineStepLike,
  SourceRefLike,
} from "@workspace/types";
import { resolveSourceRefStepId } from "../bindings";

/**
 * Recursively resolves `step_output` references inside a `ConditionExpr`
 * tree (`{ left, operator, right }`, `{ and }`, `{ or }`, `{ not }`, or legacy `{ clauses }`).
 */
export function normalizeConditionExpr(
  expr: unknown,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[] = [],
): unknown {
  if (!expr || typeof expr !== "object") return expr;
  const obj = expr as Record<string, unknown>;

  if (Array.isArray(obj.and)) {
    return {
      and: obj.and.map((c) => normalizeConditionExpr(c, priorSteps, legacyIdMap, nodes)),
    };
  }
  if (Array.isArray(obj.or)) {
    return {
      or: obj.or.map((c) => normalizeConditionExpr(c, priorSteps, legacyIdMap, nodes)),
    };
  }
  if (obj.not !== undefined) {
    return {
      not: normalizeConditionExpr(obj.not, priorSteps, legacyIdMap, nodes),
    };
  }
  if (Array.isArray(obj.clauses)) {
    const resolved = obj.clauses.map((c) =>
      normalizeConditionExpr(c, priorSteps, legacyIdMap, nodes),
    );
    if (resolved.length === 1) return resolved[0];
    const logic = String(obj.logic || obj.combinator || "and").toLowerCase();
    return logic === "or" ? { or: resolved } : { and: resolved };
  }

  if (obj.left !== undefined || obj.operator !== undefined) {
    return {
      ...obj,
      ...(obj.left
        ? {
            left: resolveSourceRefStepId(
              obj.left as SourceRefLike,
              priorSteps,
              legacyIdMap,
              nodes,
            ),
          }
        : {}),
      ...(obj.right
        ? {
            right: resolveSourceRefStepId(
              obj.right as SourceRefLike,
              priorSteps,
              legacyIdMap,
              nodes,
            ),
          }
        : {}),
    };
  }

  return expr;
}

export function configureConditionStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[] = [],
): PipelineStepLike {
  return {
    ...step,
    ...(step.conditionExpr
      ? {
          conditionExpr: normalizeConditionExpr(
            step.conditionExpr,
            priorSteps,
            legacyIdMap,
            nodes,
          ),
        }
      : {}),
  };
}

export function configureSwitchStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[] = [],
): PipelineStepLike {
  const switchSource = step.switchSource as SourceRefLike | undefined;
  return {
    ...step,
    ...(switchSource
      ? {
          switchSource: resolveSourceRefStepId(
            switchSource,
            priorSteps,
            legacyIdMap,
            nodes,
          ),
        }
      : {}),
  };
}

export function configureLoopStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[] = [],
): PipelineStepLike {
  const loopSource = (step.loopSource ?? step.loopCollectionSource) as SourceRefLike | undefined;
  const iteratorVariable =
    (step.iteratorVariable as string | undefined)?.trim() ||
    (step.loopItemVar as string | undefined)?.trim() ||
    "item";
  return {
    ...step,
    ...(loopSource
      ? {
          loopSource: resolveSourceRefStepId(
            loopSource,
            priorSteps,
            legacyIdMap,
            nodes,
          ),
        }
      : {}),
    ...(step.loopConditionExpr
      ? {
          loopConditionExpr: normalizeConditionExpr(
            step.loopConditionExpr,
            priorSteps,
            legacyIdMap,
            nodes,
          ),
        }
      : {}),
    iteratorVariable,
  };
}

export function configureTryCatchStep(step: PipelineStepLike): PipelineStepLike {
  return {
    ...step,
    trySteps: Array.isArray(step.trySteps) ? step.trySteps : [],
    catchSteps: Array.isArray(step.catchSteps) ? step.catchSteps : [],
  };
}

export function configureParallelStep(step: PipelineStepLike): PipelineStepLike {
  return {
    ...step,
    parallelBranches: Array.isArray(step.parallelBranches) ? step.parallelBranches : [],
    failureMode: step.failureMode === "any" ? "any" : "all",
  };
}
