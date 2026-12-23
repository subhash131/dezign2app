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
} from "../../tools";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";
import { fetchStudioSummaryBlock } from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { formatSnapshotCanvasState, getConvexClient } from "../../utils";
import { auditCanvasInvariants } from "./audit";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sanitizeMessages,
  sliceCurrentSpecialistMessages,
} from "../utils";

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

const CHAT_TOOLS = [
  ...CANVAS_QUERY_TOOLS,
  inspectStudioTreeTool,
  inspectCanvasGraphTool,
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
          const { nodes, edges } = snapshotToCanvasRecords(fresh.snapshot);
          const baseCanvas = formatSnapshotCanvasState(fresh.snapshot, {
            includeToon: false,
          });
          const auditWarnings = auditCanvasInvariants(fresh.snapshot);
          const auditBlock =
            auditWarnings.length > 0
              ? `### STRUCTURAL & COMPLETENESS AUDIT (${auditWarnings.length})\n${auditWarnings.map((w) => `- ${w}`).join("\n")}`
              : "";
          const sectionTraversal = formatWebPageSectionTraversal(nodes, edges);
          const studioSummary = await fetchStudioSummaryBlock({
            convex: getConvexClient(state),
            projectId: state.projectId,
            nodes,
          });
          // Put audit warnings & page section traversal BEFORE baseCanvas so
          // prompt truncation never drops critical page completeness gaps.
          canvasText = [
            auditBlock,
            sectionTraversal,
            studioSummary,
            baseCanvas,
          ]
            .filter(Boolean)
            .join("\n\n");
        }
      } catch {
        // Fallback to existing state context
      }
    }
    const systemMsg = new SystemMessage(
      buildChatAssistantPrompt(canvasText, state.requirements, {
        referencedEntities: state.referencedEntities,
      }),
    );

    let toolTurnsSinceLastHuman = 0;
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const msg = state.messages[i];
      if (!msg) continue;
      if (msg.type === "human") break;
      if (getMessageToolCalls(msg).length > 0) {
        toolTurnsSinceLastHuman += 1;
      }
    }

    if (!llm.bindTools || toolTurnsSinceLastHuman >= MAX_CHAT_TOOL_TURNS) {
      const recentHistory = sanitizeMessages(state.messages).slice(-8);
      const currentTurnTools: string[] = [];
      for (let i = state.messages.length - 1; i >= 0; i--) {
        const msg = state.messages[i];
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
        buildChatClosingPrompt(canvasText, state.requirements, {
          referencedEntities: state.referencedEntities,
        }),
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

    const turnMsgs = sliceCurrentSpecialistMessages(state.messages, 6);
    const response = await invokeWithToolsRecovery(
      llm,
      toActionIntentTools(CHAT_TOOLS),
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
