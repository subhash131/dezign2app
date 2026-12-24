import { RunnableConfig } from "@langchain/core/runnables";
import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
} from "../../state";
import {
  snapshotToCanvasRecords,
} from "../../tools";
import {
  buildReflectionClosingPrompt,
  buildReflectionPrompt,
} from "../../prompts";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import {
  convexRemoveEdge,
  formatSnapshotCanvasState,
  formatSnapshotTopologyState,
  getConvexClient,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  sanitizeMessages,
} from "../utils";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
import { analyzeWebPageAdditionConversation } from "../webpageClarification";
import {
  formatDirectEditPlanDirective,
  reconcileDirectEditStepsWithToolOutcomes,
} from "../directEditPlanner";
import { fetchStudioSummaryBlock } from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";

/**
 * Summarizes the AI agent's tool calls and outcomes in the current human turn
 * so both the review node and the verification node see exactly what changed.
 */
export function summarizeAgentEditsInTurn(messages: readonly BaseMessage[]): string {
  const turnMessages: BaseMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.type === "human") break;
    turnMessages.unshift(msg);
  }

  const toolResultById = new Map<string, { status: string; preview: string }>();
  for (const msg of turnMessages) {
    if (msg.type !== "tool") continue;
    const callId = (msg as { tool_call_id?: string }).tool_call_id;
    const raw =
      typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content ?? "");
    const isErr =
      (msg as { status?: string }).status === "error" ||
      raw.startsWith("Failed") ||
      raw.startsWith("Error:") ||
      /"ok"\s*:\s*false/.test(raw);
    const preview = raw.length > 220 ? `${raw.slice(0, 220)}... [truncated]` : raw;
    if (callId) {
      toolResultById.set(callId, {
        status: isErr ? "failed" : "ok",
        preview,
      });
    }
  }

  const lines: string[] = [];
  for (const msg of turnMessages) {
    const calls = getMessageToolCalls(msg);
    for (const call of calls) {
      let argsPreview = "";
      try {
        const serialized = JSON.stringify(call.args ?? {});
        argsPreview =
          serialized.length > 180
            ? `${serialized.slice(0, 180)}...`
            : serialized;
      } catch {
        argsPreview = "{}";
      }
      const outcome = call.id ? toolResultById.get(call.id) : undefined;
      const statusLabel = outcome ? outcome.status : "executed";
      const detail = outcome?.preview ? ` -> ${outcome.preview}` : "";
      lines.push(`- ${call.name}(${argsPreview}) [${statusLabel}]${detail}`);
    }
  }

  if (lines.length === 0) {
    return "";
  }
  const joined = lines.join("\n");
  return joined.length > 2400 ? `${joined.slice(0, 2400)}... [truncated]` : joined;
}

export function createReflectNode(llm: SupportedChatModel) {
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
    const initialFresh = await ensureFreshCanvasSnapshot(state, {
      ignoreTargetedRefs: true,
    });
    let snapshot = initialFresh.snapshot!;
    let resolvedRevision = initialFresh.revision;

    // Deterministic pre-LLM orphan pruning so stale handles never linger
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const healed = findAndRemoveOrphanedGraphEdges({ nodes, edges });
    if (healed.changed && healed.orphanedEdgeIds.length > 0) {
      const convex = getConvexClient(state);
      for (const orphanId of healed.orphanedEdgeIds) {
        await convexRemoveEdge(convex, state.projectId, orphanId);
      }
      const postHealFresh = await ensureFreshCanvasSnapshot(state, {
        force: true,
        ignoreTargetedRefs: true,
      });
      snapshot = postHealFresh.snapshot!;
      resolvedRevision = postHealFresh.revision;
    }

    const recentToolNames = recentToolMsgs
      .map((m) => (typeof m.name === "string" ? m.name : ""))
      .filter(Boolean);
    const isWebPageOrAuthEdit =
      isWebPageOrAuthToolBatch(recentToolNames) ||
      analyzeWebPageAdditionConversation(state.messages).status !== "not_applicable";

    const auditWarnings = state.directCanvasEdit
      ? filterAuditWarningsForDirectEdit(auditCanvasInvariants(snapshot), {
          isWebPageOrAuthEdit,
        })
      : auditCanvasInvariants(snapshot);
    const studioSummary = await fetchStudioSummaryBlock({
      convex: state.convexUrl ? getConvexClient(state) : null,
      projectId: state.projectId,
      nodes,
    });
    const sectionTraversal = formatWebPageSectionTraversal(nodes, edges);
    const baseCanvasState = formatSnapshotCanvasState(snapshot, {
      includeToon: false,
    });
    const currentCanvasState = [baseCanvasState, sectionTraversal, studioSummary]
      .filter(Boolean)
      .join("\n\n");
    const baseTopologyState = formatSnapshotTopologyState(snapshot);
    const topologyCanvasState = [baseTopologyState, sectionTraversal, studioSummary]
      .filter(Boolean)
      .join("\n\n");

    const stageClosingInstruction = "";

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
    const updatedDirectEditPlan =
      state.directEditPlan && state.directEditPlan.length > 0
        ? reconcileDirectEditStepsWithToolOutcomes(state.directEditPlan, recentToolMsgs)
        : undefined;
    const directEditPlanDirective = updatedDirectEditPlan
      ? formatDirectEditPlanDirective(updatedDirectEditPlan)
      : "";

    const auditBlock =
      (auditWarnings.length > 0
        ? `\n\nDETECTED STRUCTURAL WARNINGS (fix using modern tools if applicable to current stage):\n- ${auditWarnings.join("\n- ")}`
        : "\n\nStructural Audit: 0 invariant violations.") +
      verificationBlock +
      directEditPlanDirective;

    const compactToolOutput = recentToolMsgs
      .slice(-6)
      .map((m) => {
        const text =
          typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
        return text.length > 600 ? `${text.slice(0, 600)}... [truncated]` : text;
      })
      .join("\n")
      .slice(0, 2400);

    const latestHumanMsg = [...state.messages]
      .reverse()
      .find((m) => m.type === "human");
    const latestUserText =
      typeof latestHumanMsg?.content === "string"
        ? latestHumanMsg.content
        : undefined;
    const agentEditsSummary = summarizeAgentEditsInTurn(state.messages);

    const reviewSystemMsg = new SystemMessage(
      buildReflectionClosingPrompt({
        currentCanvasState: topologyCanvasState,
        auditBlock,
        stageClosingInstruction,
      }),
    );

    const reviewPrompt = new HumanMessage(
      buildReflectionPrompt({
        hasFailure,
        recentToolOutput: compactToolOutput,
        currentCanvasState,
        approvedPlanContent: plan.content,
        auditBlock,
        stageClosingInstruction,
        isDirectCanvasEdit: state.directCanvasEdit,
        omitCanvasState: true,
        agentEditsSummary,
        userRequestText: latestUserText,
      }),
    );

    // Review node is strictly text-only: it checks the AI agent's edits against
    // the user request and forwards the changes + chat history to verifyAgent.
    const response = await invokeTextOnlyLLM(
      llm,
      [reviewSystemMsg, ...sanitizeMessages(state.messages).slice(-8), reviewPrompt],
      config,
    );

    const reviewText =
      typeof response.content === "string"
        ? response.content.trim()
        : JSON.stringify(response.content ?? "");
    const reviewMessage = new AIMessage({
      content: reviewText || "Reviewed AI agent edits against the user request.",
      name: "reflectAgent",
    });

    return {
      messages: [reviewMessage],
      canvasSnapshot: snapshot,
      ...(resolvedRevision !== undefined ? { canvasRevision: resolvedRevision } : {}),
      canvasStateContext: currentCanvasState,
      activeBuilder: "reflectAgent",
      ...(updatedDirectEditPlan ? { directEditPlan: updatedDirectEditPlan } : {}),
    };
  };

  return { reflectAgent };
}
