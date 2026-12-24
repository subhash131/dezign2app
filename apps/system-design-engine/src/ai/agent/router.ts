import { GraphAnnotation, DEFAULT_REQUIREMENTS, DEFAULT_PLAN } from "../state";
import { SPECIALIST_CONFIGS, SPECIALIST_NODE_NAMES } from "./nodes/specialists";
import { getMessageToolCalls } from "./utils";

export const routeAfterMiniClarify = (state: typeof GraphAnnotation.State) => {
  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  return req.status === "confirmed" ? "miniDesignAgent" : "__end__";
};

export const routeAfterArchitect = (state: typeof GraphAnnotation.State) => {
  if (state.architectAction === "verify" || !state.activeSpecialistTask) {
    return "verifyAgent";
  }
  const specialistCfg = SPECIALIST_CONFIGS[state.activeSpecialistTask.specialist];
  return specialistCfg ? specialistCfg.nodeName : "verifyAgent";
};

export const shouldContinueSpecialist = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";
  if (state.directCanvasEdit) return "verifyAgent";
  return "architectOrchestrator";
};

export const routeAfterIntent = (state: typeof GraphAnnotation.State) => {
  if (state.directCanvasEdit) {
    const domainCount = state.directEditDomains?.length ?? 0;
    if (domainCount >= 4) {
      return "architectOrchestrator";
    }
    return "canvasAgent";
  }
  if (state.intent === "CHAT" && state.planDecision === "not_applicable") {
    return "chatAgent";
  }
  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  const plan = state.implementationPlan ?? DEFAULT_PLAN;
  if (plan.status === "proposed") {
    return state.planDecision === "approve"
      ? "approveMiniDesign"
      : "miniDesignAgent";
  }
  if (plan.status === "approved") {
    return "architectOrchestrator";
  }
  if (req.status !== "confirmed") {
    return "miniClarifyAgent";
  }
  return "miniDesignAgent";
};

function hasMessageToolCalls(state: typeof GraphAnnotation.State): boolean {
  const lastMessage = state.messages[state.messages.length - 1];
  return getMessageToolCalls(lastMessage).length > 0;
}

function didTurnTouchTransformerTools(
  messages: typeof GraphAnnotation.State["messages"],
): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    if (msg.type === "tool") {
      const name = typeof (msg as { name?: string }).name === "string"
        ? (msg as { name?: string }).name
        : "";
      if (
        name === "upsert_transformer" ||
        name === "update_transformer_function" ||
        name === "configure_transformer_packages" ||
        name === "run_transformer_tests"
      ) {
        return true;
      }
    }
  }
  return false;
}

export const shouldContinue = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";
  if (
    (state.verifyRetries ?? 0) > 0 &&
    state.verificationResult &&
    !state.verificationResult.passed &&
    state.verificationResult.canRetry
  ) {
    return "reflectAgent";
  }
  if (
    state.directCanvasEdit &&
    (state.directEditPlan?.length ?? 0) > 0 &&
    (state.verifyRetries ?? 0) === 0
  ) {
    return "reflectAgent";
  }
  if (!state.directCanvasEdit && state.implementationPlan?.status === "approved") {
    return "reflectAgent";
  }
  if ((state.verifyRetries ?? 0) === 0 && didTurnTouchTransformerTools(state.messages)) {
    return "reflectAgent";
  }
  return "__end__";
};

export const routeAfterChat = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";
  if (state.activeBuilder === "architectOrchestrator") {
    return "architectOrchestrator";
  }
  if (state.directCanvasEdit || state.activeBuilder === "canvasAgent") {
    return "canvasAgent";
  }
  return "__end__";
};

export const afterTools = (state: typeof GraphAnnotation.State) => {
  if (state.activeBuilder === "chatAgent") {
    return "chatAgent";
  }
  if (state.activeBuilder === "canvasAgent") {
    return "canvasAgent";
  }
  if (state.activeBuilder && SPECIALIST_NODE_NAMES.has(state.activeBuilder)) {
    return state.activeBuilder;
  }

  return "reflectAgent";
};

export const shouldContinueReflect = (
  state: typeof GraphAnnotation.State,
) => {
  if (hasMessageToolCalls(state)) {
    return "tools";
  }
  return "verifyAgent";
};

function selectRepairBuilderForState(state: typeof GraphAnnotation.State): string {
  if (state.directCanvasEdit) {
    const domainCount = state.directEditDomains?.length ?? 0;
    if (domainCount >= 4) {
      return "architectOrchestrator";
    }
    return "canvasAgent";
  }
  return "architectOrchestrator";
}

export const routeAfterVerify = (
  state: typeof GraphAnnotation.State,
) => {
  const verification = state.verificationResult;
  if (verification && !verification.passed && verification.canRetry) {
    return selectRepairBuilderForState(state);
  }
  if (verification?.passed && !state.directCanvasEdit) {
    return "summarizeAgent";
  }
  return "__end__";
};
