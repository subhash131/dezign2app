import { generateCanvasId } from "@workspace/canvas";
import {
  configureApiCallStep,
  configureAuthActionStep,
  configureBrowserStorageStep,
  configureDefineHookStep,
  configureEarlyReturnActionStep,
  configureFrontendTransformStep,
  configureHookCallStep,
  configureLoopActionStep,
  configureNavigationStep,
  configureNotificationStep,
  configureStateMutationStep,
  configureStoragePutStep,
  configureUpdateQueryParamsStep,
  configureVariableActionStep,
  configureWebRtcEmitActionStep,
  configureWebSocketEmitActionStep,
  type EnrichFrontendStepContext,
} from "./handlers";
import type { FrontendActionStepLike } from "@workspace/types";

export type { EnrichFrontendStepContext };

type FrontendStepConfigurator = (
  step: FrontendActionStepLike,
  ctx: EnrichFrontendStepContext,
) => FrontendActionStepLike;

const FRONTEND_STEP_CONFIGURATORS: Record<string, FrontendStepConfigurator> = {
  api_call: configureApiCallStep,
  auth: configureAuthActionStep,
  storage_put: configureStoragePutStep,
  state_mutation: configureStateMutationStep,
  hook_call: configureHookCallStep,
  define_hook: (step) => configureDefineHookStep(step),
  browser_storage: (step, ctx) => configureBrowserStorageStep(step, ctx),
  navigation: configureNavigationStep,
  transform: configureFrontendTransformStep,
  notification: (step) => configureNotificationStep(step),
  websocket_emit: configureWebSocketEmitActionStep,
  webrtc_emit: configureWebRtcEmitActionStep,
  update_query_params: configureUpdateQueryParamsStep,
  variable: configureVariableActionStep,
  loop: configureLoopActionStep,
  early_return: configureEarlyReturnActionStep,
};

function collectStepIdsInto(
  steps: readonly FrontendActionStepLike[] | undefined,
  usedIds: Set<string>,
): void {
  if (!Array.isArray(steps)) return;
  for (const s of steps) {
    if (typeof s.id === "string" && s.id.trim()) {
      usedIds.add(s.id.trim());
    }
    collectStepIdsInto(s.thenSteps, usedIds);
    collectStepIdsInto(s.elseSteps, usedIds);
    collectStepIdsInto(s.onExecutingSteps, usedIds);
    collectStepIdsInto(s.onSuccessSteps, usedIds);
    collectStepIdsInto(s.onErrorSteps, usedIds);
    collectStepIdsInto(s.loopSteps, usedIds);
    collectStepIdsInto(s.trySteps, usedIds);
    collectStepIdsInto(s.catchSteps, usedIds);
    if (Array.isArray(s.parallelBranches)) {
      for (const branch of s.parallelBranches) {
        if (branch && Array.isArray(branch.steps)) {
          collectStepIdsInto(
            branch.steps as unknown as FrontendActionStepLike[],
            usedIds,
          );
        }
      }
    }
  }
}

function enrichActionStepsWithScope(
  steps: readonly FrontendActionStepLike[],
  outerPriorSteps: readonly FrontendActionStepLike[],
  ctx: EnrichFrontendStepContext,
  usedIds: Set<string>,
): FrontendActionStepLike[] {
  const result: FrontendActionStepLike[] = [];

  for (let idx = 0; idx < steps.length; idx++) {
    const raw = steps[idx]!;
    const priorSteps = [...outerPriorSteps, ...result];
    const stepCtx: EnrichFrontendStepContext = { ...ctx, priorSteps };

    const rawId = typeof raw.id === "string" ? raw.id.trim() : "";
    const uniqueId = rawId && !usedIds.has(rawId) ? rawId : generateCanvasId("astep");
    usedIds.add(uniqueId);
    let step: FrontendActionStepLike = {
      ...raw,
      id: uniqueId,
      order: typeof raw.order === "number" ? raw.order : idx + 1,
    };

    const configurator = FRONTEND_STEP_CONFIGURATORS[step.type];
    if (configurator) {
      step = configurator(step, stepCtx);
    }

    const childPrior = [...priorSteps, step];
    const recurse = (children: readonly FrontendActionStepLike[]) =>
      enrichActionStepsWithScope(children, childPrior, ctx, usedIds);

    if (Array.isArray(step.thenSteps)) {
      step.thenSteps = recurse(step.thenSteps);
    }
    if (Array.isArray(step.elseSteps)) {
      step.elseSteps = recurse(step.elseSteps);
    }
    if (Array.isArray(step.onExecutingSteps)) {
      step.onExecutingSteps = recurse(step.onExecutingSteps);
    }
    if (Array.isArray(step.onSuccessSteps)) {
      step.onSuccessSteps = recurse(step.onSuccessSteps);
    }
    if (Array.isArray(step.onErrorSteps)) {
      step.onErrorSteps = recurse(step.onErrorSteps);
    }
    if (Array.isArray(step.loopSteps)) {
      step.loopSteps = recurse(step.loopSteps);
    }
    if (Array.isArray(step.trySteps)) {
      step.trySteps = recurse(step.trySteps);
    }
    if (Array.isArray(step.catchSteps)) {
      step.catchSteps = recurse(step.catchSteps);
    }
    if (Array.isArray(step.parallelBranches)) {
      step.parallelBranches = step.parallelBranches.map((branch) =>
        branch && Array.isArray(branch.steps)
          ? {
              ...branch,
              steps: recurse(
                branch.steps as unknown as FrontendActionStepLike[],
              ) as typeof branch.steps,
            }
          : branch,
      );
    }

    result.push(step);
  }

  return result;
}

/**
 * Normalizes and enriches frontend `WebPageNode` `actionSteps[]`
 * (kept separate from backend `ServiceNode` `pipelineSteps[]`).
 */
export function enrichActionSteps(
  steps: readonly FrontendActionStepLike[],
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike[] {
  const usedIds = new Set<string>();
  collectStepIdsInto(ctx.priorSteps, usedIds);
  return enrichActionStepsWithScope(steps, ctx.priorSteps ?? [], ctx, usedIds);
}
