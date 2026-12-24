import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, type BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { SPECIALIST_AGENT_KINDS, type SpecialistAgentKind } from "@workspace/types";
import { z } from "zod";
import { GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { buildChatAssistantPrompt, buildChatClosingPrompt } from "../../prompts";
import { ensureFreshCanvasSnapshot } from "../../canvasFreshness";
import {
  CANVAS_QUERY_TOOLS,
  inspectCanvasGraphTool,
  inspectStudioTreeTool,
  snapshotToCanvasRecords,
  toActionIntentTools,
  WEBPAGE_SLICE_QUERY_TOOLS,
} from "../../tools";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";
import { fetchStudioSummaryBlock } from "../../tools/gateway-and-auth/web-page/studioHelpers";
import {
  formatSnapshotCanvasState,
  formatSnapshotTopologyState,
  getConvexClient,
} from "../../utils";
import { auditCanvasInvariants } from "./audit";
import {
  extractAuthAndPlatformVerificationData,
  extractBackendServiceVerificationData,
  extractDataAndRealtimeVerificationData,
  extractWebPageVerificationData,
  VERIFY_SUBAGENT_KINDS,
} from "./verifySubagents";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentSpecialistMessages,
} from "../utils";
import {
  extractInterruptedEditContext,
  isGenericContinuationText,
  isProposalConfirmationReply,
} from "../proposalConfirmation";

const MAX_CHAT_TOOL_TURNS = 3;

const delegateToCanvasSubagentsTool = tool(
  async () => "Delegated to canvas subagents.",
  {
    name: "delegate_to_canvas_subagents",
    description:
      "Hand off canvas implementation, editing, wiring, UI component updates, or error fixing to the Canvas Architect and specialist subagents (webPage, auth, service, database, etc.) whenever the user asks to create, update, fix, wire, or implement something on the canvas.",
    schema: z.object({
      instruction: z
        .string()
        .describe("Clear instruction describing what the specialist subagents should inspect, create, update, or fix on the canvas."),
      domains: z
        .array(z.enum(SPECIALIST_AGENT_KINDS))
        .optional()
        .describe("Relevant specialist domains (e.g. ['webPage', 'auth'] or ['service', 'database'])."),
      mode: z
        .enum(["direct_edit", "full_architect"])
        .optional()
        .describe("Use 'direct_edit' (default) for targeted page/node/UI/error edits, or 'full_architect' for multi-specialist end-to-end builds."),
    }),
  },
);

export const auditCanvasDomainTool = tool(
  async (
    args: { domain?: (typeof VERIFY_SUBAGENT_KINDS)[number] | "all" },
    config?: RunnableConfig,
  ) => {
    const state = (config?.configurable as { state?: typeof GraphAnnotation.State } | undefined)?.state;
    if (!state?.projectId || !state?.convexUrl) {
      return "Canvas state unavailable (missing projectId or convexUrl).";
    }
    const fresh = await ensureFreshCanvasSnapshot(state, {
      ignoreTargetedRefs: true,
    });
    const snapshot = fresh.snapshot;
    if (!snapshot) return "Canvas snapshot is empty.";

    const domain = args.domain ?? "all";
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);
    const auditWarnings = auditCanvasInvariants(snapshot);
    const sections: string[] = [];

    if (auditWarnings.length > 0) {
      sections.push(
        `### STRUCTURAL & COMPLETENESS AUDIT (${auditWarnings.length})\n${auditWarnings.map((w) => `- ${w}`).join("\n")}`,
      );
    }

    if (domain === "all" || domain === "webPageTraversal") {
      const studioSummary = await fetchStudioSummaryBlock({
        convex: getConvexClient(state),
        projectId: state.projectId,
        nodes,
      });
      const sectionTraversal = formatWebPageSectionTraversal(nodes, edges);
      const wpData = extractWebPageVerificationData(snapshot, studioSummary);
      if (sectionTraversal) sections.push(sectionTraversal);
      if (wpData) sections.push(wpData);
    }
    if (domain === "all" || domain === "backendServiceTraversal") {
      const svcData = extractBackendServiceVerificationData(snapshot);
      if (svcData) sections.push(svcData);
    }
    if (domain === "all" || domain === "authAndPlatformTraversal") {
      const authData = extractAuthAndPlatformVerificationData(snapshot);
      if (authData) sections.push(authData);
    }
    if (domain === "all" || domain === "dataAndRealtimeTraversal") {
      const dataRealtime = extractDataAndRealtimeVerificationData(snapshot);
      if (dataRealtime) sections.push(dataRealtime);
    }

    return sections.filter(Boolean).join("\n\n") || "No issues or nodes found in this domain.";
  },
  {
    name: "audit_canvas_domain",
    description:
      "Run a deep read-only domain audit & traversal (WebPage sections/actions/Studio trees, Backend Services/pipelines, Auth/WebApp zones, or Data/Realtime) when reviewing completeness, checking if a feature is ready, or diagnosing bugs.",
    schema: z.object({
      domain: z
        .enum(["all", ...VERIFY_SUBAGENT_KINDS])
        .optional()
        .describe("Specific domain to audit, or 'all' for a full-system audit."),
    }),
  },
);

const CHAT_TOOLS = [
  ...CANVAS_QUERY_TOOLS,
  ...WEBPAGE_SLICE_QUERY_TOOLS,
  inspectStudioTreeTool,
  inspectCanvasGraphTool,
  auditCanvasDomainTool,
  delegateToCanvasSubagentsTool,
];

export function createChatNode(llm: SupportedChatModel) {
  const chatAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ): Promise<Partial<typeof GraphAnnotation.State> & { messages: BaseMessage[] }> => {
    let canvasText = state.canvasStateContext;
    if (state.projectId && state.convexUrl) {
      try {
        const fresh = await ensureFreshCanvasSnapshot(state, {
          ignoreTargetedRefs: true,
        });
        if (fresh.snapshot) {
          const topologyCanvas = formatSnapshotTopologyState(fresh.snapshot);
          const auditWarnings = auditCanvasInvariants(fresh.snapshot);
          const auditHint =
            auditWarnings.length > 0
              ? `### STRUCTURAL AUDIT HINT\n${auditWarnings.length} potential structural warning(s) detected. Call \`audit_canvas_domain\` if the user is asking for a review, audit, or readiness check.`
              : "";
          canvasText = [auditHint, topologyCanvas]
            .filter(Boolean)
            .join("\n\n");
        }
      } catch {
        // Fallback to existing state context
      }
    }
    let chatMessages = state.messages;
    let continuationDirective = "";
    let suppressCanvasDelegation = false;

    let latestHumanIdx = -1;
    for (let i = state.messages.length - 1; i >= 0; i--) {
      if (state.messages[i]?.type === "human") {
        latestHumanIdx = i;
        break;
      }
    }
    const latestHumanMsg = latestHumanIdx >= 0 ? state.messages[latestHumanIdx] : undefined;
    const latestHumanText =
      latestHumanMsg && typeof latestHumanMsg.content === "string"
        ? latestHumanMsg.content
        : "";
    if (latestHumanIdx >= 0 && isGenericContinuationText(latestHumanText)) {
      const interruptedCtx = extractInterruptedEditContext(state.messages);
      if (
        interruptedCtx &&
        interruptedCtx.kind !== "direct_edit_failure" &&
        interruptedCtx.unresolvedUserText &&
        interruptedCtx.unresolvedHumanIndex !== undefined &&
        interruptedCtx.unresolvedHumanIndex >= 0
      ) {
        chatMessages = [
          ...state.messages.slice(0, interruptedCtx.unresolvedHumanIndex + 1),
          ...state.messages.slice(latestHumanIdx + 1),
        ];
        continuationDirective = `\n\nRESUMED QUESTION SCOPE: The user's previous request ("${interruptedCtx.unresolvedUserText}") was interrupted by a transient error before completing, and the user clicked "Continue" ONLY to finish receiving the response to that exact request. Answer ONLY "${interruptedCtx.unresolvedUserText}" concisely and STOP — do NOT implement, delegate, or revisit earlier unconfirmed proposals unless "${interruptedCtx.unresolvedUserText}" itself explicitly asks to edit the canvas.`;
        if (
          !isProposalConfirmationReply(interruptedCtx.unresolvedUserText) &&
          !/\b(?:add|create|update|edit|implement|fix|wire|connect|remove|delete|build)\b/i.test(
            interruptedCtx.unresolvedUserText,
          )
        ) {
          suppressCanvasDelegation = true;
        }
      }
    }

    const systemMsg = new SystemMessage(
      `${buildChatAssistantPrompt(canvasText, state.requirements, {
        referencedEntities: state.referencedEntities,
      })}${continuationDirective}`,
    );

    let toolTurnsSinceLastHuman = 0;
    for (let i = chatMessages.length - 1; i >= 0; i--) {
      const msg = chatMessages[i];
      if (!msg) continue;
      if (msg.type === "human") break;
      if (getMessageToolCalls(msg).length > 0) {
        toolTurnsSinceLastHuman += 1;
      }
    }

    if (!llm.bindTools || toolTurnsSinceLastHuman >= MAX_CHAT_TOOL_TURNS) {
      const recentHistory = sanitizeMessages(chatMessages).slice(-8);
      const currentTurnTools: string[] = [];
      for (let i = chatMessages.length - 1; i >= 0; i--) {
        const msg = chatMessages[i];
        if (!msg) continue;
        if (msg.type === "human") break;
        if (msg.type === "tool") {
          const tName =
            typeof (msg as { name?: string }).name === "string"
              ? (msg as { name?: string }).name
              : "tool";
          const raw =
            typeof msg.content === "string"
              ? msg.content
              : JSON.stringify(msg.content ?? "");
          const trimmed =
            raw.length > 2200 ? `${raw.slice(0, 2200)}\n... [truncated]` : raw;
          currentTurnTools.unshift(`[${tName}]:\n${trimmed}`);
        }
      }
      const closingSystemMsg = new SystemMessage(
        `${buildChatClosingPrompt(canvasText, state.requirements, {
          referencedEntities: state.referencedEntities,
        })}${continuationDirective}`,
      );
      const gatheredContextMessages =
        currentTurnTools.length > 0
          ? [
              new HumanMessage(
                `Inspected canvas results from this turn:\n\n${currentTurnTools.join("\n\n").slice(0, 8000)}\n\nAnswer the user's question directly in plain markdown now (no tool calls).`,
              ),
            ]
          : [];
      const response = await invokeTextOnlyLLM(
        llm,
        [closingSystemMsg, ...recentHistory, ...gatheredContextMessages],
        config,
      );
      return {
        messages: [response],
        activeBuilder: "",
      };
    }

    const turnMsgs = sliceCurrentSpecialistMessages(chatMessages, 6);
    const activeChatTools = suppressCanvasDelegation
      ? CHAT_TOOLS.filter((t) => t.name !== "delegate_to_canvas_subagents")
      : CHAT_TOOLS;
    const response = await invokeWithToolsRecovery(
      llm,
      toActionIntentTools(activeChatTools),
      [systemMsg, ...turnMsgs],
      config,
    );

    const toolCalls = getMessageToolCalls(response);
    const delegateCall = toolCalls.find(
      (c) => c.name === "delegate_to_canvas_subagents",
    );
    if (delegateCall) {
      const rawArgs = (delegateCall.args || {}) as {
        instruction?: unknown;
        domains?: unknown;
        mode?: unknown;
      };
      const instruction =
        typeof rawArgs.instruction === "string" && rawArgs.instruction.trim()
          ? rawArgs.instruction.trim()
          : "";
      const validDomains = Array.isArray(rawArgs.domains)
        ? rawArgs.domains.filter((d): d is SpecialistAgentKind =>
            (SPECIALIST_AGENT_KINDS as readonly string[]).includes(String(d)),
          )
        : [];
      const mode =
        rawArgs.mode === "full_architect" ? "full_architect" : "direct_edit";

      if (mode === "full_architect") {
        return {
          messages: [],
          intent: "EDIT_SYSTEM",
          planDecision: "not_applicable" as const,
          directCanvasEdit: false,
          directEditDomains: [],
          activeBuilder: "architectOrchestrator",
          ...(instruction
            ? {
                activeSpecialistTask: {
                  specialist: validDomains[0] ?? "webPage",
                  instruction,
                },
              }
            : {}),
        };
      }

      return {
        messages: [],
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
        directEditDomains: validDomains,
        activeBuilder: "canvasAgent",
        ...(instruction
          ? {
              activeSpecialistTask: {
                specialist: validDomains[0] ?? "webPage",
                instruction,
              },
            }
          : {}),
      };
    }

    if (toolCalls.length > 0) {
      return {
        messages: [response],
        activeBuilder: "chatAgent",
      };
    }

    return {
      messages: [response],
      activeBuilder: "",
    };
  };

  return { chatAgent };
}
