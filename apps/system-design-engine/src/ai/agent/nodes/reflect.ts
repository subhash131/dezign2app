import { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
} from "../../state";
import { selectToolsForPlanStatus, snapshotToCanvasRecords } from "../../tools";
import {
  buildReflectionClosingPrompt,
  buildReflectionPrompt,
  getStageClosingInstruction,
  systemPromptTemplate,
} from "../../prompts";
import {
  convexRemoveEdge,
  fetchCanvasElements,
  formatSnapshotCanvasState,
  getConvexClient,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
} from "../utils";
import { auditCanvasInvariants } from "./audit";

export function createReflectNode(llm: SupportedChatModel) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  const reflectAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const recentToolMsgs = state.messages.slice(-12).filter((m) => m.type === "tool");
    const hasFailure = recentToolMsgs.some(
      (m) =>
        typeof m.content === "string" &&
        (m.content.startsWith("Failed") ||
          m.content.startsWith("Error:") ||
          m.content.includes('"ok":false')),
    );

    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const convex = getConvexClient(state);
    let snapshot = await fetchCanvasElements(convex, state.projectId);

    // Deterministic pre-LLM orphan pruning so stale handles never linger
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const healed = findAndRemoveOrphanedGraphEdges({ nodes, edges });
    if (healed.changed && healed.orphanedEdgeIds.length > 0) {
      for (const orphanId of healed.orphanedEdgeIds) {
        await convexRemoveEdge(convex, state.projectId, orphanId);
      }
      snapshot = await fetchCanvasElements(convex, state.projectId);
    }

    const auditWarnings =
      plan.status === "approved" ? [] : auditCanvasInvariants(snapshot);
    const currentCanvasState = formatSnapshotCanvasState(snapshot);

    const stageClosingInstruction = getStageClosingInstruction(plan.status);

    const auditBlock =
      auditWarnings.length > 0
        ? `\n\nDETECTED STRUCTURAL WARNINGS (fix using modern tools if applicable to current stage):\n- ${auditWarnings.join("\n- ")}`
        : "\n\nStructural Audit: 0 invariant violations.";

    const reflectionPrompt = new HumanMessage(
      buildReflectionPrompt({
        hasFailure,
        recentToolOutput: recentToolMsgs.map((m) => m.content).join("\n"),
        currentCanvasState,
        approvedPlanContent: plan.content,
        auditBlock,
        stageClosingInstruction,
      }),
    );

    const aiMessagesWithToolsCount = state.messages.filter(
      (m) => getMessageToolCalls(m).length > 0,
    ).length;
    const allowMoreToolCalls = aiMessagesWithToolsCount < 3;

    let response: BaseMessage;
    if (allowMoreToolCalls) {
      const systemMsg = new SystemMessage(
        systemPromptTemplate(
          currentCanvasState,
          state.requirements,
          plan,
          state.phase,
          state.priorPhasesContext,
        ),
      );
      response = await invokeWithToolsRecovery(
        llm,
        selectToolsForPlanStatus(plan.status),
        [systemMsg, ...state.messages, reflectionPrompt],
        config,
      );
    } else {
      // Never pass tool-calling directives or raw tool_calls history when tools are unbound;
      // doing so triggers `400 Tool choice is none, but model called a tool`.
      const closingSystemMsg = new SystemMessage(
        buildReflectionClosingPrompt({
          currentCanvasState,
          auditBlock,
          stageClosingInstruction,
        }),
      );
      const closingHumanMsg = new HumanMessage(
        `Summarize what was just built or updated for the current stage and ask the user how they would like to proceed.`,
      );
      response = await invokeTextOnlyLLM(
        llm,
        [closingSystemMsg, ...sanitizeMessages(state.messages), closingHumanMsg],
        config,
      );
    }

    return { messages: [response], activeBuilder: "reflectAgent" };
  };

  return { reflectAgent };
}
