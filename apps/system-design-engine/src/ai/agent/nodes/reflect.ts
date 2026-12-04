import { RunnableConfig } from "@langchain/core/runnables";
import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import { api } from "@workspace/backend/_generated/api";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
  ImplementationPlanState,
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
import { getMessageToolCalls, invokeTextOnlyLLM, sanitizeMessages } from "../utils";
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
      const model = llm.bindTools!(selectToolsForPlanStatus(plan.status));
      const systemMsg = new SystemMessage(
        systemPromptTemplate(
          currentCanvasState,
          state.requirements,
          plan,
          state.phase,
          state.priorPhasesContext,
        ),
      );
      response = await model.invoke(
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

    const update: {
      messages: BaseMessage[];
      implementationPlan?: ImplementationPlanState;
      activeBuilder: string;
    } = { messages: [response], activeBuilder: "reflectAgent" };

    const hasNewToolCalls =
      allowMoreToolCalls && getMessageToolCalls(response).length > 0;
    if (!hasNewToolCalls) {
      type ValidStatus =
        | "proposed"
        | "approved"
        | "schema_built"
        | "schema_approved"
        | "nodes_built"
        | "nodes_approved"
        | "edges_built";
      let nextStatus: ValidStatus | "none" = plan.status;

      if (plan.status === "approved") nextStatus = "schema_built";
      else if (plan.status === "schema_approved") nextStatus = "nodes_built";
      else if (plan.status === "nodes_approved") nextStatus = "edges_built";

      if (nextStatus === "schema_built" || nextStatus === "nodes_built") {
        const rawText =
          typeof response.content === "string"
            ? response.content
            : JSON.stringify(response.content ?? "");
        const cleanText = rawText
          .replace(/<!--\s*(STAGE_APPROVAL_CARD|CONFIRMED_STAGE_APPROVAL)\s*-->/g, "")
          .trim();
        update.messages = [
          new AIMessage(`<!-- STAGE_APPROVAL_CARD -->\n${cleanText}`),
        ];
      }

      if (nextStatus !== plan.status && nextStatus !== "none") {
        const nextPlan: ImplementationPlanState = { ...plan, status: nextStatus };
        update.implementationPlan = nextPlan;
        if (state.projectId && state.convexUrl) {
          try {
            await convex.mutation(api.requirements.upsertPlan, {
              projectId: state.projectId,
              phase: state.phase ?? 1,
              content: nextPlan.content,
              status: nextStatus,
            });
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            console.error(`[DEBUG] Error upserting plan (${nextStatus}):`, reason);
            throw new Error(`Failed to advance design stage (${nextStatus}): ${reason}`);
          }
        }
      }
    }

    return update;
  };

  return { reflectAgent };
}
