import { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas";
import {
  groupContextReferencesToQueryInput,
  type SpecialistAgentKind,
} from "@workspace/types";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
} from "../../state";
import {
  allTools,
  CANVAS_QUERY_TOOLS,
  connectGraphNodesTool,
  deleteEdgeTool,
  patchNodeDataTool,
  removeGraphElementTool,
  snapshotToCanvasRecords,
  toActionIntentTools,
} from "../../tools";
import {
  buildReflectionClosingPrompt,
  buildReflectionPrompt,
  systemPromptTemplate,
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
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentSpecialistMessages,
} from "../utils";
import { resolveDirectEditDomainScope } from "./canvasBuilders";
import {
  auditCanvasInvariants,
  filterAuditWarningsForDirectEdit,
  isWebPageOrAuthToolBatch,
} from "./audit";
import { analyzeWebPageAdditionConversation } from "../webpageClarification";
import {
  DIRECT_EDIT_BATCH_SIZE,
  formatDirectEditPlanDirective,
  reconcileDirectEditStepsWithToolOutcomes,
} from "../directEditPlanner";
import { fetchStudioSummaryBlock } from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";

function resolveReflectTools(params: {
  directEditDomains?: readonly SpecialistAgentKind[];
  recentToolNames: readonly string[];
  hasFailure: boolean;
  hasAuditWarnings: boolean;
  hasVerificationFeedback: boolean;
  hasAnySuccessTool: boolean;
  latestUserText?: string;
  includeAuth?: boolean;
  topologyCanvasState: string;
}): StructuredToolInterface[] {
  const recentToolSet = new Set(params.recentToolNames);
  const recentMatchedTools = allTools.filter((t) => recentToolSet.has(t.name));
  const repairAndQueryTools: StructuredToolInterface[] = [
    connectGraphNodesTool,
    deleteEdgeTool,
    patchNodeDataTool,
    removeGraphElementTool,
    ...CANVAS_QUERY_TOOLS,
  ];

  const dedupeTools = (list: StructuredToolInterface[]): StructuredToolInterface[] => {
    const seen = new Set<string>();
    const out: StructuredToolInterface[] = [];
    for (const tool of list) {
      if (!seen.has(tool.name)) {
        seen.add(tool.name);
        out.push(tool);
      }
    }
    return out;
  };

  if (params.directEditDomains && params.directEditDomains.length > 0) {
    const scoped = resolveDirectEditDomainScope(params.directEditDomains, {
      includeAuth: params.includeAuth,
      userText: params.latestUserText,
      liveCanvas: params.topologyCanvasState,
    });
    if (scoped) {
      return dedupeTools([
        ...scoped.tools,
        ...recentMatchedTools,
        ...repairAndQueryTools,
      ]);
    }
  }

  if (
    !params.hasFailure &&
    !params.hasAuditWarnings &&
    !params.hasVerificationFeedback &&
    params.hasAnySuccessTool &&
    recentMatchedTools.length > 0
  ) {
    return dedupeTools([...recentMatchedTools, ...repairAndQueryTools]);
  }

  return dedupeTools([...allTools, ...CANVAS_QUERY_TOOLS]);
}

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
    const hasTargetedRefs =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0;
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
    const effectiveReflectTurns = toolCallsSinceLastHuman;
    const batchTurnBudget =
      state.directCanvasEdit && (state.directEditPlan?.length ?? 0) > 2
        ? DIRECT_EDIT_BATCH_SIZE + 2
        : 4;
    // Grant a fresh batchTurnBudget for every verify/batch round so later batches
    // never get starved after Batch 1 consumes tool turns.
    const maxAllowedToolTurns = (1 + (state.verifyRetries ?? 0)) * batchTurnBudget;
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
      const latestHumanMsg = [...state.messages]
        .reverse()
        .find((m) => m.type === "human");
      const latestUserText =
        typeof latestHumanMsg?.content === "string"
          ? latestHumanMsg.content
          : undefined;
      const effectiveTaskText =
        state.activeSpecialistTask?.instruction?.trim() || latestUserText;
      const hasExistingWiredAuth = (() => {
        const rawNodes = snapshot?.rawNodes ?? [];
        const authNodes = rawNodes.filter((n) => n.type === "auth");
        if (authNodes.length === 0) return false;
        const authIds = new Set(authNodes.map((n) => n.nodeId));
        const webApps = rawNodes.filter((n) => n.type === "webApp");
        if (webApps.length === 0) return true;
        const rawEdges = snapshot?.rawEdges ?? [];
        return webApps.some(
          (app) =>
            (typeof app.data?.authNodeId === "string" && authIds.has(app.data.authNodeId)) ||
            rawEdges.some(
              (e) =>
                (e.target === app.nodeId && authIds.has(e.source)) ||
                (e.source === app.nodeId && authIds.has(e.target)),
            ),
        );
      })();
      const authNodeExplicitlyRequested = Boolean(
        effectiveTaskText &&
          /\b(?:oauth|google|github|facebook|discord|apple|rbac|roles?|org(?:anization)?|multi[\s-]?tenant|passkey|two[\s-]?factor|2fa|magic[\s-]?link|session|jwt|jwks|trusted[\s-]?origins?|secondary[\s-]?storage|revocation|configure_auth|upsert_auth_node|auth\s+node|better\s*auth\s+config|rename\s+(?:the\s+)?auth)\b/i.test(
            effectiveTaskText,
          ),
      );
      const includeAuthInReflect =
        (!hasExistingWiredAuth || authNodeExplicitlyRequested) &&
        Boolean(
          state.directEditDomains?.some(
            (d) => d === "webApp" || d === "webPage" || d === "service",
          ),
        ) &&
        Boolean(
          effectiveTaskText &&
            /\b(?:auth|betterauth|better-auth|oauth|rbac|login|signin|sign-in|signup|sign-up|register|session|private|protected|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|requireauth|auth_verify)\b/i.test(
              effectiveTaskText,
            ),
        );
      const effectiveReflectDomains =
        hasExistingWiredAuth &&
        !authNodeExplicitlyRequested &&
        state.directEditDomains?.includes("webPage") &&
        state.directEditDomains?.includes("auth")
          ? state.directEditDomains.filter((d) => d !== "auth")
          : state.directEditDomains;
      const reflectFocusDirective = state.activeSpecialistTask?.instruction?.trim()
        ? `ACTIVE TASK TO FINISH COMPLETELY:\n${state.activeSpecialistTask.instruction.trim()}`
        : undefined;
      const systemMsg = new SystemMessage(
        systemPromptTemplate(
          topologyCanvasState,
          state.requirements,
          plan,
          state.phase,
          state.priorPhasesContext,
          reflectFocusDirective,
          state.directCanvasEdit,
          state.referencedEntities,
          state.directEditDomains,
        ),
      );
      // Fresh canvas state is already in SystemMessage (unless targeted refs narrowed it);
      // disallow repeated inspect_canvas_graph loops once full canvas is present,
      // already inspected, or a mutation already succeeded with 0 audit warnings.
      const hasAnySuccessTool = recentToolMsgs.some(
        (m) =>
          (m as { status?: string }).status !== "error" &&
          typeof m.name === "string" &&
          m.name !== "inspect_canvas_graph",
      );
      const baseReflectTools = resolveReflectTools({
        directEditDomains: effectiveReflectDomains,
        recentToolNames,
        hasFailure,
        hasAuditWarnings: auditWarnings.length > 0,
        hasVerificationFeedback: verificationFeedbackItems.length > 0,
        hasAnySuccessTool,
        latestUserText: effectiveTaskText,
        includeAuth: includeAuthInReflect,
        topologyCanvasState,
      });
      const effectiveReflectTools =
        !hasTargetedRefs ||
        alreadyInspectedThisTurn ||
        (hasAnySuccessTool && !hasFailure && auditWarnings.length === 0)
          ? baseReflectTools.filter((t) => t.name !== "inspect_canvas_graph")
          : baseReflectTools;
      response = await invokeWithToolsRecovery(
        llm,
        toActionIntentTools(effectiveReflectTools),
        [systemMsg, ...sliceCurrentSpecialistMessages(state.messages, 4), reflectionPrompt],
        config,
      );
    } else {
      // Never pass tool-calling directives or raw tool_calls history when tools are unbound;
      // doing so triggers `400 Tool choice is none, but model called a tool`.
      const closingSystemMsg = new SystemMessage(
        buildReflectionClosingPrompt({
          currentCanvasState: topologyCanvasState,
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

    return {
      messages: [response],
      canvasSnapshot: snapshot,
      ...(resolvedRevision !== undefined ? { canvasRevision: resolvedRevision } : {}),
      canvasStateContext: currentCanvasState,
      activeBuilder: "reflectAgent",
      ...(updatedDirectEditPlan ? { directEditPlan: updatedDirectEditPlan } : {}),
    };
  };

  return { reflectAgent };
}
