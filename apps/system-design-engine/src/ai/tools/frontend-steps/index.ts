import { generateCanvasId } from "@workspace/canvas";
import {
  configureApiCallStep,
  configureAuthActionStep,
  configureBrowserStorageStep,
  configureFrontendTransformStep,
  configureNavigationStep,
  configureNotificationStep,
  configureStateMutationStep,
  configureStoragePutStep,
  configureWebRtcEmitActionStep,
  configureWebSocketEmitActionStep,
} from "./handlers";
import type {
  FrontendActionStepLike,
  FrontendStepContext,
} from "@workspace/types";

type FrontendStepConfigurator = (
  step: FrontendActionStepLike,
  ctx: FrontendStepContext,
) => FrontendActionStepLike;

const FRONTEND_STEP_CONFIGURATORS: Record<string, FrontendStepConfigurator> = {
  api_call: configureApiCallStep,
  auth: configureAuthActionStep,
  storage_put: configureStoragePutStep,
  state_mutation: configureStateMutationStep,
  browser_storage: (step) => configureBrowserStorageStep(step),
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
  ctx: FrontendStepContext,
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

    const configurator = FRONTEND_STEP_CONFIGURATORS[step.type];
    if (configurator) {
      step = configurator(step, ctx);
    }

    return step;
  });
}
