import { z } from "zod";
import { RunnableConfig } from "@langchain/core/runnables";
import { BaseMessage, SystemMessage } from "@langchain/core/messages";
import {
  DEFAULT_PLAN,
  GraphAnnotation,
} from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { hasLiveCanvasState } from "../../prompts";
import { invokeStructuredOutputLLM, sanitizeMessages } from "../utils";
import {
  isAddWebPageRequest,
  isAddZoneLayoutRequest,
  isWebPageClarificationFollowUp,
} from "../webpageClarification";
import { isComponentClarificationFollowUp } from "../componentClarification";
import {
  isCanvasErrorFixRequest,
  isErrorFixClarificationFollowUp,
} from "../errorFixClarification";
import { isDirectNodeConnectionRequest } from "./directConnectionContext";
import { rollCompletedRequestIntoPriorContext } from "./miniWorkflow";

export { isCanvasErrorFixRequest };

const directIntentSchema = z.object({
  intent: z.enum(["EDIT_SYSTEM", "CHAT"]),
});

export const TRIVIAL_GREETING_RE =
  /^(?:hi|hello|hey|yo|hiya|howdy|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you|thx|cool|nice)[!.\s]*$/i;

const PLAN_OR_REQUIREMENTS_TERM_RE =
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|reqs?|requirements?|specs?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const DIRECT_CANVAS_COMPONENT_TARGETS =
  "(?:server|service|service\\s*node|microservice|webapp|web\\s*app|webapp\\s*node|webappnode|endpoint|api\\s+endpoint|route|database|db|db\\s*node|dbnode|db\\s*ref|table|entity|entity\\s*node|entitynode|redis|cache|kafka|kafka\\s*node|kafkanode|topic|broker|queue|storage|storage\\s*node|bucket|auth|auth\\s+node|authnode|payments?|payments?\\s+node|email|email\\s+node|webhook|websocket|client[\\s-]+(?:emit(?:ter)?|listen(?:er)?|consumer)|server[\\s-]+(?:emit(?:ter)?|listen(?:er)?|consumer)|transformer|state\\s+store|browser\\s+storage|custom\\s+hook|hook|(?:ai|langgraph)(?:\\s+(?:agent|studio|graph|workflow))?|external\\s+api|(?:section\\s+|zone\\s+)?layout|page\\s*section|section|ui\\s*action|action|event|handler|button|form|api\\s*call|node|edge|connection|wire)s?";

const DIRECT_CANVAS_COMPONENT_EDIT_RE = new RegExp(
  `\\b(add|create|insert|put|make|spin\\s*up|set\\s*up|update|edit|modify|patch|rename|change|remove|delete|drop|connect|wire|link|bind|attach|hook\\s*up|disconnect|unwire)\\b(?:\\s+[^\\s,;.!?]+){0,6}\\s+${DIRECT_CANVAS_COMPONENT_TARGETS}\\b`,
  "i",
);

const EXISTING_CANVAS_COMPONENT_BUILD_RE = new RegExp(
  `\\b(build|implement|scaffold)\\b(?:\\s+[^\\s,;.!?]+){0,6}\\s+${DIRECT_CANVAS_COMPONENT_TARGETS}\\b`,
  "i",
);

const AI_AGENT_SYSTEM_REQUEST_RE =
  /\b(?:help\s+(?:me|us)\s+)?(?:add|create|make|spin\s*up|set\s*up|build|implement|scaffold|design)\s+(?:a\s+|an\s+|new\s+|simple\s+|my\s+|our\s+){0,3}(?:ai\s+agent|langgraph\s+(?:agent|workflow))s?\b/i;

const DIRECT_PAGE_TO_ENDPOINT_EDIT_RE =
  /\b(invoke|call|trigger|hook\s*up|connect|wire|link|bind|attach|remove|delete|drop|rename|disconnect|unwire)\b[\s\S]{0,80}\b(web\s*page|webpage|page|layout|endpoint|service|action)\b/i;

/**
 * Returns true when the user is explicitly asking to add, modify, remove, or wire
 * a specific canvas component (e.g. "can you add a simple server? to create a conversation?",
 * "add an action on the page to invoke the create conversation")
 * rather than asking for a multi-component Mini-Design.
 */
export function isDirectCanvasComponentEditRequest(
  userText: string,
  hasExistingCanvas = false,
): boolean {
  const trimmed = userText.trim();
  if (!trimmed || PLAN_OR_REQUIREMENTS_TERM_RE.test(trimmed)) return false;
  if (!hasExistingCanvas && AI_AGENT_SYSTEM_REQUEST_RE.test(trimmed)) {
    return false;
  }
  return (
    DIRECT_CANVAS_COMPONENT_EDIT_RE.test(trimmed) ||
    (hasExistingCanvas && EXISTING_CANVAS_COMPONENT_BUILD_RE.test(trimmed)) ||
    DIRECT_PAGE_TO_ENDPOINT_EDIT_RE.test(trimmed) ||
    (hasExistingCanvas && isDirectNodeConnectionRequest(trimmed))
  );
}

export function createIntentIdentifierNode(llm: SupportedChatModel) {
  const intentIdentifier = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ): Promise<Partial<typeof GraphAnnotation.State>> => {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage || lastMessage.type !== "human") return {};

    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const isCanvasEmpty = !hasLiveCanvasState(state.canvasStateContext);

    const prevAiMsg = [...state.messages]
      .slice(0, -1)
      .reverse()
      .find((m) => m.type === "ai");
    const prevAiText = prevAiMsg
      ? (typeof prevAiMsg.content === "string"
          ? prevAiMsg.content
          : JSON.stringify(prevAiMsg.content ?? "")
        ).trim()
      : "";

    const userText = (
      typeof lastMessage.content === "string"
        ? lastMessage.content
        : JSON.stringify(lastMessage.content)
    ).trim();
    const firstLine = (userText.split("\n")[0] ?? userText).trim();

    if (userText.length <= 40 && TRIVIAL_GREETING_RE.test(userText)) {
      return {
        intent: "CHAT",
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
      };
    }

    const isErrorFixCmd =
      isCanvasErrorFixRequest(
        userText,
        prevAiText,
        state.canvasStateContext ?? "",
        !isCanvasEmpty,
      ) || isErrorFixClarificationFollowUp(userText, prevAiText);

    if (isErrorFixCmd) {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
      };
    }

    const isExplicitMiniApproval =
      /^(approve|approved|looks good|lgtm|proceed|go ahead|yes|ok|okay|start build|build it|implement(?: it)?)\b/i.test(
        firstLine,
      ) &&
      !/\b(revise|change|instead|except|but|remove|delete|don't|adjust)\b/i.test(
        firstLine,
      );

    const hasTargetedEditCommand =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0 &&
      /\b(?:rename|patch|update|edit|modify|change|remove|delete|drop|disconnect|unwire)\b/i.test(
        userText.replace(/@[^\s]+/g, " "),
      );

    if (
      !isCanvasEmpty &&
      !isExplicitMiniApproval &&
      (isDirectNodeConnectionRequest(userText) || hasTargetedEditCommand)
    ) {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
      };
    }

    const isClarificationFollowUp =
      isWebPageClarificationFollowUp(userText, prevAiText) ||
      isComponentClarificationFollowUp(userText, prevAiText);

    if (isClarificationFollowUp) {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
      };
    }

    if (plan.status === "proposed") {
      if (isExplicitMiniApproval) {
        return {
          intent: "EDIT_SYSTEM",
          planDecision: "approve" as const,
          directCanvasEdit: false,
        };
      }
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "revise" as const,
        directCanvasEdit: false,
      };
    }

    if (plan.status === "approved") {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
      };
    }

    const isDirectCommand =
      isDirectCanvasComponentEditRequest(userText, !isCanvasEmpty) ||
      isAddWebPageRequest(userText) ||
      isAddZoneLayoutRequest(userText) ||
      isClarificationFollowUp;

    let directIntent: "CHAT" | "EDIT_SYSTEM" = isDirectCommand
      ? "EDIT_SYSTEM"
      : "CHAT";
    if (!isDirectCommand) {
      const conversationContext = sanitizeMessages(state.messages)
        .slice(-6)
        .map(
          (m: BaseMessage) =>
            `${m.type.toUpperCase()}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
        )
        .join("\n\n");
      const directPrompt = new SystemMessage(
        `Decide if the user's latest message asks to create, build, add, edit, fix, resolve, map, delete, or wire anything on the canvas ("EDIT_SYSTEM") or is purely a question/discussion ("CHAT").\nReturn ONLY JSON: { "intent": "EDIT_SYSTEM" | "CHAT" }\n\nConversation:\n${conversationContext}`,
      );
      const structuredDirect = await invokeStructuredOutputLLM(
        llm,
        directIntentSchema,
        [directPrompt],
        config,
        { name: "normal_mode_intent" },
      );
      if (structuredDirect.parsed) {
        directIntent = structuredDirect.parsed.intent;
      } else {
        try {
          const cleaned = structuredDirect.rawText
            .replace(/```json|```/g, "")
            .trim();
          const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
          const parsed = JSON.parse(jsonText);
          directIntent = parsed.intent === "CHAT" ? "CHAT" : "EDIT_SYSTEM";
        } catch {
          const text = structuredDirect.rawText.toUpperCase();
          directIntent =
            text.includes("CHAT") && !text.includes("EDIT_SYSTEM")
              ? "CHAT"
              : "EDIT_SYSTEM";
        }
      }
    }

    if (directIntent === "CHAT") {
      return {
        intent: "CHAT",
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
      };
    }

    const rolledUpdate =
      plan.status === "edges_built"
        ? await rollCompletedRequestIntoPriorContext(state, { llm, config })
        : {};

    return {
      ...rolledUpdate,
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable" as const,
      directCanvasEdit: false,
    };
  };

  return { intentIdentifier };
}
