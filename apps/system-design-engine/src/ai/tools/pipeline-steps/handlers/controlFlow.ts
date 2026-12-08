import type {
  ConditionExprLike,
  PipelineStepLike,
  SourceRefLike,
} from "@workspace/types";
import { resolvePriorStepId } from "../bindings";

function resolveSourceRefStepId(
  src: SourceRefLike | undefined,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
): SourceRefLike | undefined {
  if (!src || src.kind !== "step_output") return src;
  const resolved = resolvePriorStepId(src.stepId, priorSteps, legacyIdMap);
  return {
    ...src,
    stepId: resolved || "",
  };
}

function normalizeConditionExpr(
  expr: unknown,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
): unknown {
  if (!expr || typeof expr !== "object") return expr;
  const typed = expr as ConditionExprLike;
  if (!Array.isArray(typed.clauses)) return expr;
  return {
    ...typed,
    clauses: typed.clauses.map((c) => ({
      ...c,
      ...(c.left ? { left: resolveSourceRefStepId(c.left, priorSteps, legacyIdMap) } : {}),
      ...(c.right ? { right: resolveSourceRefStepId(c.right, priorSteps, legacyIdMap) } : {}),
    })),
  };
}

export function configureConditionStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
): PipelineStepLike {
  return {
    ...step,
    ...(step.conditionExpr
      ? {
          conditionExpr: normalizeConditionExpr(
            step.conditionExpr,
            priorSteps,
            legacyIdMap,
          ),
        }
      : {}),
  };
}

export function configureSwitchStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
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
          ),
        }
      : {}),
  };
}

export function configureLoopStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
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
          ),
        }
      : {}),
    iteratorVariable,
  };
}

export function configureTryCatchStep(step: PipelineStepLike): PipelineStepLike {
  return {
    ...step,
    catchErrorVar: (step.catchErrorVar as string | undefined)?.trim() || "error",
  };
}
