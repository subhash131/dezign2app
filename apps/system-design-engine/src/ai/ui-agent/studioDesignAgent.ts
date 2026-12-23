import { StateGraph } from "@langchain/langgraph";
import {
  createApprovePlanAgentNode,
  createChatAgentNode,
  createClarifyAgentNode,
  createDesignPlannerAgentNode,
  createEditPlannerAgentNode,
  createIntentIdentifierNode,
  createStudioBuilderAgentNode,
  createSummarizeAgentNode,
  createVerifyAgentNode,
} from "./studioDesign/nodes";
import { createStudioPipelineRuntime } from "./studioDesign/runtime";
import {
  StudioAgentAnnotation,
  type StudioDesignPipelineInput,
  type StudioDesignPipelineResult,
} from "./studioDesign/types";

export {
  MAX_STUDIO_VERIFY_RETRIES,
  type InferredStudioPlan,
  type StudioAgentEventPayload,
  type StudioDesignPipelineInput,
  type StudioDesignPipelineResult,
  type StudioIntentRoute,
  type StudioPlaceholderFinding,
  type StudioPlanStatus,
  type StudioRequirementsState,
  type StudioToolCallEventPayload,
  type StudioToolResultEventPayload,
} from "./studioDesign/types";
export {
  auditStudioTreeInvariants,
  findDefaultPlaceholderNodes,
} from "./studioDesign/audits";
export { inferStudioPlanFromHistory } from "./studioDesign/history";
export { formatStudioToolSummary } from "./studioDesign/helpers";

export async function runStudioDesignPipeline(
  input: StudioDesignPipelineInput,
): Promise<StudioDesignPipelineResult> {
  const rt = await createStudioPipelineRuntime(input);

  const workflow = new StateGraph(StudioAgentAnnotation)
    .addNode("intentIdentifier", createIntentIdentifierNode(rt))
    .addNode("chatAgent", createChatAgentNode(rt))
    .addNode("clarifyAgent", createClarifyAgentNode(rt))
    .addNode("designPlannerAgent", createDesignPlannerAgentNode(rt))
    .addNode("editPlannerAgent", createEditPlannerAgentNode(rt))
    .addNode("approvePlanAgent", createApprovePlanAgentNode(rt))
    .addNode("studioBuilderAgent", createStudioBuilderAgentNode(rt))
    .addNode("verifyAgent", createVerifyAgentNode(rt))
    .addNode("summarizeAgent", createSummarizeAgentNode(rt))
    .addEdge("__start__", "intentIdentifier")
    .addConditionalEdges("intentIdentifier", (state) => {
      switch (state.intent) {
        case "CHAT":
          return "chatAgent";
        case "APPROVE_PLAN":
          return "approvePlanAgent";
        case "REVISE_PLAN":
          return "designPlannerAgent";
        case "CONTINUE_ROADMAP":
          return "studioBuilderAgent";
        case "DESIGN_ROADMAP":
          return "clarifyAgent";
        case "DIRECT_EDIT":
        default:
          return "editPlannerAgent";
      }
    })
    .addEdge("chatAgent", "__end__")
    .addConditionalEdges("clarifyAgent", (state) =>
      state.requirements.status === "confirmed"
        ? "designPlannerAgent"
        : "__end__",
    )
    .addEdge("designPlannerAgent", "__end__")
    .addConditionalEdges("editPlannerAgent", (state) =>
      state.editPlanValid ? "studioBuilderAgent" : "__end__",
    )
    .addEdge("approvePlanAgent", "studioBuilderAgent")
    .addEdge("studioBuilderAgent", "verifyAgent")
    .addConditionalEdges("verifyAgent", (state) =>
      !state.verificationResult.passed && state.verificationResult.canRetry
        ? "studioBuilderAgent"
        : "summarizeAgent",
    )
    .addEdge("summarizeAgent", "__end__")
    .compile();

  const finalState = await workflow.invoke(
    {
      planStatus: rt.inferred.planStatus,
      planContent: rt.inferred.planContent,
      requirements: {
        status: rt.inferred.prevAiWasClarification ? "confirmed" : "pending",
        functional: [],
        nonFunctional: [],
        assumptions: [],
      },
    },
    { signal: input.signal, recursionLimit: 30 },
  );

  const summary =
    finalState.finalSummary?.trim() ||
    rt.getStreamedText().trim() ||
    (finalState.studioUpdated
      ? `Updated Webpage Studio for **${input.pageName || rt.targetPageId}**.`
      : "No Studio layout or theme mutation was applied.");

  const planOut =
    finalState.planContent ||
    (finalState.directEditPlan.length > 0
      ? finalState.directEditPlan.map((s) => `- ${s.title}`).join("\n")
      : "");

  return {
    plan: planOut,
    summary,
    reasoning: rt.getReasoning(),
    studioUpdated: Boolean(finalState.studioUpdated),
    targetNodeId: rt.targetPageId,
    intent: finalState.intent,
    planStatus: finalState.planStatus,
  };
}
