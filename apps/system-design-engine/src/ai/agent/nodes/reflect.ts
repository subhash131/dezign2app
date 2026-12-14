import { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import { groupContextReferencesToQueryInput } from "@workspace/types";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
} from "../../state";
import {
  allTools,
  selectToolsForPlanStatus,
  snapshotToCanvasRecords,
  toActionIntentTools,
} from "../../tools";
import {
  buildReflectionClosingPrompt,
  buildReflectionPrompt,
  getStageClosingInstruction,
  systemPromptTemplate,
} from "../../prompts";
import {
  convexRemoveEdge,
  fetchCanvasElements,
  fetchTargetedCanvasElements,
  formatSnapshotCanvasState,
  getConvexClient,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentTurnMessages,
} from "../utils";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
import { analyzeWebPageAdditionConversation } from "../webpageClarification";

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
        (m as { status?: string }).status === "error" ||
        (typeof m.content === "string" &&
          (m.content.startsWith("Failed") ||
            m.content.startsWith("Error:") ||
            /"ok"\s*:\s*false/.test(m.content))),
    );

    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const convex = getConvexClient(state);
    const hasTargetedRefs =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0 &&
      (state.directCanvasEdit || !state.planMode);
    let snapshot = hasTargetedRefs
      ? await fetchTargetedCanvasElements(
          convex,
          state.projectId,
          groupContextReferencesToQueryInput(state.referencedEntities),
        )
      : await fetchCanvasElements(convex, state.projectId);

    // Deterministic pre-LLM orphan pruning so stale handles never linger
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const healed = findAndRemoveOrphanedGraphEdges({ nodes, edges });
    if (healed.changed && healed.orphanedEdgeIds.length > 0) {
      for (const orphanId of healed.orphanedEdgeIds) {
        await convexRemoveEdge(convex, state.projectId, orphanId);
      }
      snapshot = hasTargetedRefs
        ? await fetchTargetedCanvasElements(
            convex,
            state.projectId,
            groupContextReferencesToQueryInput(state.referencedEntities),
          )
        : await fetchCanvasElements(convex, state.projectId);
    }

    const recentToolNames = recentToolMsgs
      .map((m) => (typeof m.name === "string" ? m.name : ""))
      .filter(Boolean);
    const isWebPageOrAuthEdit =
      isWebPageOrAuthToolBatch(recentToolNames) ||
      analyzeWebPageAdditionConversation(state.messages).status !== "not_applicable";

    const auditWarnings =
      plan.status === "approved"
        ? []
        : state.directCanvasEdit
          ? filterAuditWarningsForDirectEdit(auditCanvasInvariants(snapshot), {
              isWebPageOrAuthEdit,
            })
          : plan.status === "schema_approved"
            ? auditCanvasInvariants(snapshot).filter(
                (w) => !w.includes("is missing an edge from"),
              )
            : auditCanvasInvariants(snapshot);
    const currentCanvasState = formatSnapshotCanvasState(snapshot);

    const stageClosingInstruction = state.directCanvasEdit
      ? ""
      : getStageClosingInstruction(plan.status);

    const verificationFeedbackItems =
      (state.verifyRetries ?? 0) > 0 &&
      state.verificationResult &&
      !state.verificationResult.passed
        ? state.verificationResult.missingItems.length > 0
          ? state.verificationResult.missingItems
          : state.verificationResult.summary
            ? [state.verificationResult.summary]
            : []
        : [];
    const verificationBlock =
      verificationFeedbackItems.length > 0
        ? `\n\nPRIOR VERIFICATION FEEDBACK (ensure all of these are resolved before closing):\n- ${verificationFeedbackItems.join("\n- ")}`
        : "";
    const auditBlock =
      (auditWarnings.length > 0
        ? `\n\nDETECTED STRUCTURAL WARNINGS (fix using modern tools if applicable to current stage):\n- ${auditWarnings.join("\n- ")}`
        : "\n\nStructural Audit: 0 invariant violations.") + verificationBlock;

    let toolCallsSinceLastHuman = 0;
    let alreadyInspectedThisTurn = false;
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const msg = state.messages[i];
      if (!msg) continue;
      if (msg.type === "human") break;
      const calls = getMessageToolCalls(msg);
      if (calls.length > 0) {
        toolCallsSinceLastHuman += 1;
        if (calls.some((c) => c.name === "inspect_canvas_graph")) {
          alreadyInspectedThisTurn = true;
        }
      }
    }
    const priorStage2BuilderTurns =
      (state.frontendToolTurns ?? 0) +
      (state.backendToolTurns ?? 0) +
      (state.clientStateToolTurns ?? 0);
    const effectiveReflectTurns = Math.max(
      0,
      toolCallsSinceLastHuman - priorStage2BuilderTurns,
    );
    const maxAllowedToolTurns = 3 + (state.verifyRetries ?? 0) * 2;
    const allowMoreToolCalls = effectiveReflectTurns < maxAllowedToolTurns;

    const compactToolOutput = recentToolMsgs
      .slice(-6)
      .map((m) => {
        const text =
          typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
        return text.length > 600 ? `${text.slice(0, 600)}... [truncated]` : text;
      })
      .join("\n")
      .slice(0, 2400);

    const reflectionPrompt = new HumanMessage(
      buildReflectionPrompt({
        hasFailure,
        recentToolOutput: compactToolOutput,
        currentCanvasState,
        approvedPlanContent: plan.content,
        auditBlock,
        stageClosingInstruction,
        isDirectCanvasEdit: state.directCanvasEdit,
        omitCanvasState: allowMoreToolCalls,
      }),
    );

    let response: BaseMessage;
    if (allowMoreToolCalls) {
      const systemMsg = new SystemMessage(
        systemPromptTemplate(
          currentCanvasState,
          state.requirements,
          plan,
          state.phase,
          state.priorPhasesContext,
          undefined,
          state.directCanvasEdit,
          state.referencedEntities,
        ),
      );
      const baseReflectTools = state.directCanvasEdit
        ? allTools
        : selectToolsForPlanStatus(plan.status);
      // Fresh canvas state is already in SystemMessage (unless targeted refs narrowed it);
      // disallow repeated inspect_canvas_graph loops once full canvas is present,
      // already inspected, or a mutation already succeeded with 0 audit warnings.
      const hasAnySuccessTool = recentToolMsgs.some(
        (m) =>
          (m as { status?: string }).status !== "error" &&
          typeof m.name === "string" &&
          m.name !== "inspect_canvas_graph",
      );
      const effectiveReflectTools =
        !hasTargetedRefs ||
        alreadyInspectedThisTurn ||
        (hasAnySuccessTool && !hasFailure && auditWarnings.length === 0)
          ? baseReflectTools.filter((t) => t.name !== "inspect_canvas_graph")
          : baseReflectTools;
      response = await invokeWithToolsRecovery(
        llm,
        toActionIntentTools(effectiveReflectTools),
        [systemMsg, ...sliceCurrentTurnMessages(state.messages), reflectionPrompt],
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
        state.directCanvasEdit
          ? "Summarize the canvas updates just made."
          : "Summarize what was just built or updated for the current stage and ask the user how they would like to proceed.",
      );
      response = await invokeTextOnlyLLM(
        llm,
        [closingSystemMsg, ...sanitizeMessages(state.messages).slice(-6), closingHumanMsg],
        config,
      );
    }

    return { messages: [response], activeBuilder: "reflectAgent" };
  };

  return { reflectAgent };
}
