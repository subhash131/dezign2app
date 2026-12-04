import { GraphAnnotation, DEFAULT_REQUIREMENTS, DEFAULT_PLAN } from "../state";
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

export const routeAfterIntent = (state: typeof GraphAnnotation.State) => {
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
    return "wiringBuilder";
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

export const shouldContinue = (state: typeof GraphAnnotation.State) => {
  if (hasMessageToolCalls(state)) return "tools";

  const status = state.implementationPlan?.status;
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

export const afterTools = (state: typeof GraphAnnotation.State) => {
  if (state.activeBuilder === "frontendAuthBuilder") {
    return "backendBuilder";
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
  const status = state.implementationPlan?.status;
  if (status === "approved") {
    return "schemaBuilder";
  }
  if (status === "nodes_approved" || status === "edges_built") {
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
  return "__end__";
};
