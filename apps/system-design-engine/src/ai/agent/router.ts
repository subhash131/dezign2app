import { GraphAnnotation, DEFAULT_REQUIREMENTS, DEFAULT_PLAN } from "../state";
import { SPECIALIST_CONFIGS, SPECIALIST_NODE_NAMES } from "./nodes/specialists";
import { getMessageToolCalls } from "./utils";

function selectBuilderForPlanStatus(status: string): string {
  switch (status) {
    case "approved":
    case "schema_built":
      return "schemaBuilder";
    case "schema_approved":
      return "frontendAuthBuilder";
    case "nodes_approved":
    case "edges_built":
      return "wiringBuilder";
    default:
      return "canvasAgent";
  }
}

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
  return "architectOrchestrator";
};

export const routeAfterIntent = (state: typeof GraphAnnotation.State) => {
  if (state.planMode === false) {
    if (state.directCanvasEdit) {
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
  }

  if (state.askBeforeSpecOrPlanEdit) {
    return "chatAgent";
  }

  if (state.directCanvasEdit) {
    return "canvasAgent";
  }

  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  if (req.status !== "confirmed") {
    return state.readyForRequirementsSync
      ? "syncRequirements"
      : "requirementsAgent";
  }

  const plan = state.implementationPlan ?? DEFAULT_PLAN;
  const isBuildingPhase =
    plan.status === "approved" ||
    plan.status === "schema_built" ||
    plan.status === "schema_approved" ||
    plan.status === "nodes_built" ||
    plan.status === "nodes_approved" ||
    plan.status === "edges_built";

  if (!isBuildingPhase) {
    if (plan.status === "proposed" && state.planDecision === "approve") {
      return "approvePlan";
    }
    if (state.intent === "CHAT" && state.planDecision === "not_applicable") {
      return "chatAgent";
    }
    if (state.intent === "EDIT_SYSTEM" && state.planDecision === "not_applicable") {
      return "canvasAgent";
    }
    return "planAgent";
  }

  if (plan.status === "schema_built") {
    if (state.planDecision === "approve") {
      return "approveSchema";
    }
    if (state.intent === "CHAT" && state.planDecision === "not_applicable") {
      return "chatAgent";
    }
    return "schemaBuilder";
  }

  if (plan.status === "nodes_built") {
    if (state.planDecision === "approve") {
      return "approveNodes";
    }
    if (state.intent === "CHAT" && state.planDecision === "not_applicable") {
      return "chatAgent";
    }
    return "canvasAgent";
  }

  if (plan.status === "edges_built") {
    if (state.intent !== "CREATE_SYSTEM" && state.intent !== "EDIT_SYSTEM") {
      return "chatAgent";
    }
    return "canvasAgent";
  }

  if (state.intent !== "CREATE_SYSTEM" && state.intent !== "EDIT_SYSTEM") {
    return "chatAgent";
  }

  return selectBuilderForPlanStatus(plan.status);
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
    return "verifyAgent";
  }
  if (state.planMode === false && state.implementationPlan?.status === "approved") {
    return "verifyAgent";
  }
  if (state.directCanvasEdit || state.planMode === false) {
    if ((state.verifyRetries ?? 0) === 0 && didTurnTouchTransformerTools(state.messages)) {
      return "verifyAgent";
    }
    return "__end__";
  }

  const status = state.implementationPlan?.status;
  if (status === "schema_approved" && state.activeBuilder === "backendBuilder") {
    return "clientStateBuilder";
  }
  if (
    status === "approved" ||
    status === "schema_approved" ||
    status === "nodes_approved"
  ) {
    return "reflectAgent";
  }
  return "__end__";
};

export const shouldContinueFrontend = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";
  return "backendBuilder";
};

export const shouldContinueClientState = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";
  return "reflectAgent";
};

function getLatestToolBatchCallNames(
  messages: typeof GraphAnnotation.State["messages"],
): string[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "tool") continue;
    if (msg.type === "ai") {
      return getMessageToolCalls(msg)
        .map((c) => c.name)
        .filter((n): n is string => Boolean(n));
    }
    break;
  }
  return [];
}

export const afterTools = (state: typeof GraphAnnotation.State) => {
  if (state.activeBuilder && SPECIALIST_NODE_NAMES.has(state.activeBuilder)) {
    return state.activeBuilder;
  }

  const latestTools = getLatestToolBatchCallNames(state.messages);

  if (state.activeBuilder === "frontendAuthBuilder") {
    const createdPages =
      latestTools.includes("design_web_app_and_pages") ||
      latestTools.includes("upsert_web_page");
    if (
      (state.frontendToolTurns ?? 0) < 2 &&
      latestTools.length > 0 &&
      !createdPages
    ) {
      return "frontendAuthBuilder";
    }
    return "backendBuilder";
  }

  if (state.activeBuilder === "backendBuilder") {
    const createdServices = latestTools.includes("upsert_service");
    const createdEndpoints =
      latestTools.includes("upsert_service_endpoint") ||
      latestTools.includes("upsert_endpoint_pipeline_steps") ||
      latestTools.includes("upsert_langgraph_invoke_step");
    const createdRefs =
      latestTools.includes("upsert_db_ref") ||
      latestTools.includes("upsert_redis_cache_ref");
    if (
      (state.backendToolTurns ?? 0) < 3 &&
      ((createdServices && !createdEndpoints) ||
        (createdEndpoints && !createdRefs))
    ) {
      return "backendBuilder";
    }
    return "clientStateBuilder";
  }

  if (state.activeBuilder === "clientStateBuilder") {
    const populatedSections =
      latestTools.includes("upsert_web_page_section") ||
      latestTools.includes("add_web_page_action");
    if ((state.clientStateToolTurns ?? 0) < 2 && !populatedSections) {
      return "clientStateBuilder";
    }
    return "reflectAgent";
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
    return "canvasAgent";
  }
  if (state.planMode === false) {
    return "architectOrchestrator";
  }
  const status = state.implementationPlan?.status;
  if (status === "approved") {
    return "schemaBuilder";
  }
  if (status === "nodes_approved") {
    return "wiringBuilder";
  }
  return "canvasAgent";
}

export const routeAfterVerify = (
  state: typeof GraphAnnotation.State,
) => {
  const verification = state.verificationResult;
  if (verification && !verification.passed && verification.canRetry) {
    return selectRepairBuilderForState(state);
  }
  if (verification?.passed && state.planMode === false && !state.directCanvasEdit) {
    return "summarizeAgent";
  }
  return "__end__";
};
