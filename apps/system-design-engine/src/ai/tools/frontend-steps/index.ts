import { generateCanvasId } from "@workspace/canvas";
import {
  configureApiCallStep,
  configureAuthActionStep,
  configureBrowserStorageStep,
  configureDefineHookStep,
  configureFrontendTransformStep,
  configureHookCallStep,
  configureNavigationStep,
  configureNotificationStep,
  configureStateMutationStep,
  configureStoragePutStep,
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
};

/**
 * Normalizes and enriches frontend `WebPageNode` `actionSteps[]`
 * (kept separate from backend `ServiceNode` `pipelineSteps[]`).
 */
export function enrichActionSteps(
  steps: readonly FrontendActionStepLike[],
  ctx: EnrichFrontendStepContext,
): FrontendActionStepLike[] {
  return steps.map((raw, idx) => {
    let step: FrontendActionStepLike = {
      ...raw,
      id: typeof raw.id === "string" && raw.id ? raw.id : generateCanvasId("astep"),
      order: typeof raw.order === "number" ? raw.order : idx + 1,
    };

    if (Array.isArray(step.thenSteps)) {
      step.thenSteps = enrichActionSteps(step.thenSteps, ctx);
    }
    if (Array.isArray(step.elseSteps)) {
      step.elseSteps = enrichActionSteps(step.elseSteps, ctx);
    }
    if (Array.isArray(step.onExecutingSteps)) {
      step.onExecutingSteps = enrichActionSteps(step.onExecutingSteps, ctx);
    }
    if (Array.isArray(step.onSuccessSteps)) {
      step.onSuccessSteps = enrichActionSteps(step.onSuccessSteps, ctx);
    }
    if (Array.isArray(step.onErrorSteps)) {
      step.onErrorSteps = enrichActionSteps(step.onErrorSteps, ctx);
    }
    if (Array.isArray(step.loopSteps)) {
      step.loopSteps = enrichActionSteps(step.loopSteps, ctx);
    }
    if (Array.isArray(step.trySteps)) {
      step.trySteps = enrichActionSteps(step.trySteps, ctx);
    }
    if (Array.isArray(step.catchSteps)) {
      step.catchSteps = enrichActionSteps(step.catchSteps, ctx);
    }
    if (Array.isArray(step.parallelBranches)) {
      step.parallelBranches = step.parallelBranches.map((branch) =>
        branch && Array.isArray(branch.steps)
          ? {
              ...branch,
              steps: enrichActionSteps(
                branch.steps as unknown as FrontendActionStepLike[],
                ctx,
              ) as typeof branch.steps,
            }
          : branch,
      );
    }

    const configurator = FRONTEND_STEP_CONFIGURATORS[step.type];
    if (configurator) {
      step = configurator(step, ctx);
    }

    return step;
  });
}
