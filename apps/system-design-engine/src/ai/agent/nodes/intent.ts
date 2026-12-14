import { z } from "zod";
import { RunnableConfig } from "@langchain/core/runnables";
import { BaseMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  RequirementsState,
} from "../../state";
import { getConvexClient } from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  buildIntentIdentifierPrompt,
  hasLiveCanvasState,
} from "../../prompts";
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

const planIntentSchema = z.object({
  intent: z.string().optional(),
  affectsRequirements: z.boolean().optional(),
  readyForRequirementsSync: z.boolean().optional(),
  planDecision: z.enum(["approve", "revise", "not_applicable"]).optional(),
});

async function persistPendingRequirements(
  state: typeof GraphAnnotation.State,
  req: Pick<RequirementsState, "functional" | "nonFunctional" | "assumptions">,
) {
  if (!state.projectId || !state.convexUrl) return;
  try {
    const convex = getConvexClient(state);
    await convex.mutation(api.requirements.upsert, {
      projectId: state.projectId,
      phase: state.phase ?? 1,
      functional: req.functional,
      nonFunctional: req.nonFunctional,
      assumptions: req.assumptions,
      status: "pending",
    });
  } catch {
    // Non-fatal if persistence fails during intent reset
  }
}

export const TRIVIAL_GREETING_RE =
  /^(?:hi|hello|hey|yo|hiya|howdy|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you|thx|cool|nice)[!.\s]*$/i;

const PLAN_OR_REQUIREMENTS_TERM_RE =
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|reqs?|requirements?|specs?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const REQUIREMENTS_EDIT_REQUEST_RE =
  /\b(?:missing|absent|forgot|omitted|add|include|append|update|edit|change|revise|modify|remove|drop)\b[\s\S]{0,80}\b(?:in|from|to|on|within|under)?\s*(?:the\s+)?(?:reqs?|requirements?|specs?)\b|\b(?:reqs?|requirements?|specs?)\b[\s\S]{0,40}\b(?:missing|incomplete|outdated|need(?:s)?\s+(?:updating|to\s+include|changes?)|should\s+(?:include|have|mention|cover))\b/i;

const EXPLICIT_SPECS_OPEN_OR_RESET_RE =
  /\b(?:edit|update|modify|change|revise|open|show|reopen|pull\s+up|reset)\b[\s\S]{0,40}\b(?:reqs?|requirements?|specs?|discovery|design\s*(?:&|and)\s*security\s*input)\b|\b(?:from\s+scratch|start\s+over)\b/i;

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
 * rather than asking for discovery or a full Design Specification.
 */
function hasActiveDiscoveryInMessages(messages: BaseMessage[]): boolean {
  for (let i = messages.length - 2; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.type !== "ai") continue;
    const text =
      typeof msg.content === "string"
        ? msg.content
        : JSON.stringify(msg.content ?? "");
    if (
      /<!--\s*(?:CONFIRMED_DISCOVERY|DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC|STAGE_APPROVAL_CARD)\s*-->/i.test(
        text,
      )
    ) {
      return false;
    }
    if (/<!--\s*(?:DISCOVERY_CARD|DISCOVERY_DRAFT)\s*-->/i.test(text)) {
      return true;
    }
  }
  return false;
}

function hasActiveDesignSpecInMessages(messages: BaseMessage[]): boolean {
  for (let i = messages.length - 2; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.type !== "ai") continue;
    const text =
      typeof msg.content === "string"
        ? msg.content
        : JSON.stringify(msg.content ?? "");
    if (/<!--\s*(?:CONFIRMED_DESIGN_SPEC|STAGE_APPROVAL_CARD)\s*-->/i.test(text)) {
      return false;
    }
    if (/<!--\s*DESIGN_SPEC_CARD\s*-->/i.test(text)) {
      return true;
    }
  }
  return false;
}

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
  ) => {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage || lastMessage.type !== "human") return {};

    const existing = state.requirements ?? DEFAULT_REQUIREMENTS;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const hasPriorAssistantTurns = state.messages.some((m) => m.type === "ai");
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
        readyForRequirementsSync: false,
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
      };
    }

    if (state.planMode === false) {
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
          readyForRequirementsSync: false,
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
          readyForRequirementsSync: false,
          planDecision: "not_applicable" as const,
          directCanvasEdit: true,
        };
      }

      if (plan.status === "proposed") {
        if (isExplicitMiniApproval) {
          return {
            intent: "EDIT_SYSTEM",
            readyForRequirementsSync: false,
            planDecision: "approve" as const,
            directCanvasEdit: false,
          };
        }
        return {
          intent: "EDIT_SYSTEM",
          readyForRequirementsSync: false,
          planDecision: "revise" as const,
          directCanvasEdit: false,
        };
      }

      if (plan.status === "approved") {
        return {
          intent: "EDIT_SYSTEM",
          readyForRequirementsSync: false,
          planDecision: "not_applicable" as const,
          directCanvasEdit: false,
        };
      }

      const isDirectCommand =
        isDirectCanvasComponentEditRequest(userText, !isCanvasEmpty) ||
        isAddWebPageRequest(userText) ||
        isAddZoneLayoutRequest(userText) ||
        isWebPageClarificationFollowUp(userText, prevAiText) ||
        isComponentClarificationFollowUp(userText, prevAiText);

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
          readyForRequirementsSync: false,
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
        readyForRequirementsSync: false,
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
      };
    }

    const isConfirmedDesignSpecSubmission =
      /^(Confirmed|Approved) Design Spec:/i.test(userText);
    const isStageExecutionCommand =
      /^Approve (design|Schema|Nodes) and (execute|build|complete)/i.test(
        firstLine,
      ) || /^Execute Stage [123]:/i.test(firstLine);
    const isActiveStageExecution =
      plan.status === "approved" ||
      plan.status === "schema_approved" ||
      plan.status === "nodes_approved";
    const isAwaitingApproval =
      plan.status === "proposed" ||
      plan.status === "schema_built" ||
      plan.status === "nodes_built";
    const isWebPageClarificationReply = isWebPageClarificationFollowUp(
      userText,
      prevAiText,
    );
    const isComponentConflictReply = isComponentClarificationFollowUp(
      userText,
      prevAiText,
    );
    const isErrorFixReply = isErrorFixClarificationFollowUp(
      userText,
      prevAiText,
    );
    const isAddWebPageEdit =
      (isAddWebPageRequest(userText) || isAddZoneLayoutRequest(userText)) &&
      (existing.status === "confirmed" || isCanvasEmpty || hasPriorAssistantTurns);
    const matchesDirectEditPattern =
      isDirectCanvasComponentEditRequest(userText, !isCanvasEmpty) ||
      isCanvasErrorFixRequest(
        userText,
        prevAiText,
        state.canvasStateContext ?? "",
        !isCanvasEmpty,
      ) ||
      isErrorFixReply ||
      isAddWebPageEdit ||
      isWebPageClarificationReply ||
      isComponentConflictReply;
    const isExplicitApproval =
      isConfirmedDesignSpecSubmission ||
      isStageExecutionCommand ||
      (!matchesDirectEditPattern &&
        !isErrorFixReply &&
        !isWebPageClarificationReply &&
        !isComponentConflictReply &&
        /^(approve|approved|looks good|lgtm|proceed|go ahead|yes|ok|okay|start build|build it)\b/i.test(
          firstLine,
        ) &&
        !/\b(revise|change|instead|except|but|remove|delete|don't)\b/i.test(
          firstLine,
        ));
    const isExplicitStageRevision =
      isAwaitingApproval && /^Revise current stage:/i.test(firstLine);
    const isUiDesignTrigger =
      /^Propose the (complete|incremental Phase \d+) architecture design plan/i.test(
        userText,
      ) ||
      /^(?:Phase \d+ )?requirements are confirmed\.\s*Propose the (?:complete|incremental) system architecture design/i.test(
        userText,
      );
    const isConfirmAndGenerateTrigger =
      /^(?:Phase \d+ )?requirements are confirmed\.\s*Propose the (?:complete|incremental) system architecture design/i.test(
        userText,
      );
    const hasDummyOrEmptySpecs =
      existing.functional.length === 0 ||
      existing.functional.every((f) =>
        /architecture defined via approved design specification/i.test(f),
      );
    const isDesignPlanFromConfirmedReq =
      isUiDesignTrigger ||
      (existing.status === "confirmed" &&
        !hasDummyOrEmptySpecs &&
        /\b(?:propose|generate|create|draft|proceed\s+to|move\s+to|go\s+to|start|open)\b[\s\S]{0,80}\b(?:architecture(?:\s+design)?(?:\s*plan)?|design\s*(?:plan|spec(?:ification)?)|system\s*design|2\.\s*design)\b|\b(?:design|architect)\s+(?:the|our)\s+(?:system|app|application|architecture)\b/i.test(
          userText,
        ) &&
        (plan.status === "none" ||
          /\b(confirmed\s+(?:requirements?|specs?)|our\s+(?:requirements?|specs?)|existing\s+(?:requirements?|specs?)|from\s+(?:the\s+)?(?:requirements?|specs?)|based\s+on\s+(?:our\s+|the\s+)?(?:requirements?|specs?))\b/i.test(
            userText,
          )));
    const isConfirmedCardSubmission = /^Confirmed Design Input:/i.test(userText);
    const hasExplicitDefaultsCommand =
      /\b(use defaults|use sensible defaults|you decide|default setup|just build|skip questions)\b/i.test(
        userText,
      );
    const hasExplicitRequirementsConfirmCommand =
      isConfirmedCardSubmission ||
      hasExplicitDefaultsCommand ||
      isConfirmAndGenerateTrigger ||
      isDesignPlanFromConfirmedReq ||
      /^(?:approve|approved|confirm(?:ed)?|looks\s+good|lgtm|proceed|go\s+ahead|lock\s+(?:it|in|reqs?|specs?|requirements?)|finalize|generate\s+(?:design|plan))\b/i.test(
        firstLine,
      ) ||
      /\b(?:confirm\s+(?:the\s+)?(?:reqs?|specs?|requirements?)|finalize\s+(?:the\s+)?(?:reqs?|specs?|requirements?)|proceed\s+to\s+(?:the\s+)?design|generate\s+(?:the\s+)?(?:design|architecture))\b/i.test(
        userText,
      );
    const isRequirementsUpdateRequest =
      !isUiDesignTrigger &&
      !isConfirmAndGenerateTrigger &&
      !isDesignPlanFromConfirmedReq &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isExplicitStageRevision &&
      !isWebPageClarificationReply &&
      !isComponentConflictReply &&
      (REQUIREMENTS_EDIT_REQUEST_RE.test(userText) ||
        EXPLICIT_SPECS_OPEN_OR_RESET_RE.test(userText) ||
        (/edit the existing Specs|edit Specs\s*\/\s*Design/i.test(prevAiText) &&
          /^(?:yes|yeah|yep|sure|ok|okay|please|edit(?:\s+specs?)?|update(?:\s+specs?)?)\b/i.test(
            firstLine,
          )));
    const isActiveDiscoveryDiscussion =
      existing.status !== "confirmed" &&
      hasActiveDiscoveryInMessages(state.messages) &&
      !isWebPageClarificationReply &&
      !isComponentConflictReply &&
      !hasExplicitRequirementsConfirmCommand;
    const isActiveDesignSpecDiscussion =
      existing.status === "confirmed" &&
      plan.status === "proposed" &&
      isCanvasEmpty &&
      hasActiveDesignSpecInMessages(state.messages) &&
      !isWebPageClarificationReply &&
      !isComponentConflictReply &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand;
    const isDirectComponentEdit =
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isExplicitStageRevision &&
      !isUiDesignTrigger &&
      !isDesignPlanFromConfirmedReq &&
      !isRequirementsUpdateRequest &&
      !(isAwaitingApproval && isExplicitApproval) &&
      !isActiveDiscoveryDiscussion &&
      !isActiveDesignSpecDiscussion &&
      matchesDirectEditPattern;

    const canBypassIntentLlm =
      isDirectComponentEdit ||
      isRequirementsUpdateRequest ||
      isConfirmedCardSubmission ||
      isConfirmedDesignSpecSubmission ||
      isStageExecutionCommand ||
      (isAwaitingApproval && isExplicitApproval) ||
      isExplicitStageRevision ||
      (isDesignPlanFromConfirmedReq &&
        existing.status === "confirmed" &&
        !hasDummyOrEmptySpecs);

    let intent = isDirectComponentEdit ? "EDIT_SYSTEM" : "CHAT";
    let affectsRequirements = false;
    let readyForRequirementsSync = false;
    let planDecision: "approve" | "revise" | "not_applicable" = "not_applicable";

    if (!canBypassIntentLlm) {
      const conversationContext = sanitizeMessages(state.messages)
        .slice(-6)
        .map(
          (m: BaseMessage) =>
            `${m.type.toUpperCase()}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
        )
        .join("\n\n");

      const intentPrompt = new SystemMessage(
        buildIntentIdentifierPrompt({
          hasPriorAssistantTurns,
          existing,
          plan,
          conversationContext,
          canvasStateContext: state.canvasStateContext,
          referencedEntities: state.referencedEntities,
        }),
      );

      const structuredPlan = await invokeStructuredOutputLLM(
        llm,
        planIntentSchema,
        [intentPrompt],
        config,
        { name: "plan_mode_intent" },
      );

      if (structuredPlan.parsed) {
        intent = structuredPlan.parsed.intent ?? "CHAT";
        affectsRequirements = Boolean(structuredPlan.parsed.affectsRequirements);
        readyForRequirementsSync = Boolean(structuredPlan.parsed.readyForRequirementsSync);
        if (
          structuredPlan.parsed.planDecision === "approve" ||
          structuredPlan.parsed.planDecision === "revise"
        ) {
          planDecision = structuredPlan.parsed.planDecision;
        }
      } else {
        try {
          const cleaned = structuredPlan.rawText
            .replace(/```json|```/g, "")
            .trim();
          const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
          const parsed = JSON.parse(jsonText);
          intent = parsed.intent ?? "CHAT";
          affectsRequirements = Boolean(parsed.affectsRequirements);
          readyForRequirementsSync = Boolean(parsed.readyForRequirementsSync);
          if (parsed.planDecision === "approve" || parsed.planDecision === "revise") {
            planDecision = parsed.planDecision;
          }
        } catch {
          intent = structuredPlan.rawText.trim();
        }
      }
    }

    if (isRequirementsUpdateRequest) {
      intent = existing.functional.length > 0 ? "EDIT_SYSTEM" : "CREATE_SYSTEM";
      affectsRequirements = true;
      readyForRequirementsSync = false;
      planDecision = "not_applicable";
    } else if (isAwaitingApproval && isExplicitApproval) {
      planDecision = "approve";
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    } else if (isExplicitStageRevision) {
      planDecision = "revise";
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    } else if (
      existing.status === "confirmed" &&
      !hasDummyOrEmptySpecs &&
      (plan.status === "none" || (isCanvasEmpty && plan.status === "proposed")) &&
      !isActiveDesignSpecDiscussion &&
      !isDesignPlanFromConfirmedReq &&
      !isUiDesignTrigger &&
      !isConfirmAndGenerateTrigger &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isDirectComponentEdit &&
      (intent === "CREATE_SYSTEM" || (isCanvasEmpty && intent === "EDIT_SYSTEM")) &&
      !affectsRequirements
    ) {
      const isQuestionLike =
        userText.includes("?") ||
        /^(?:what|why|how|which|where|when|who|can\s+(?:you|we)|do\s+we|should\s+we|is\s+there|are\s+there|tell\s+me|explain)\b/i.test(
          firstLine,
        );
      if (isQuestionLike) {
        intent = "CHAT";
        planDecision = "not_applicable";
      } else if (!isCanvasEmpty) {
        intent = "EDIT_SYSTEM";
        planDecision = "not_applicable";
      } else {
        intent = "EDIT_SYSTEM";
        affectsRequirements = true;
        readyForRequirementsSync = false;
        planDecision = "not_applicable";
      }
    }

    const isPostDesignCanvasEdit =
      intent === "EDIT_SYSTEM" &&
      !affectsRequirements &&
      planDecision === "not_applicable" &&
      !isActiveDiscoveryDiscussion &&
      !isActiveDesignSpecDiscussion &&
      !isDesignPlanFromConfirmedReq &&
      !isUiDesignTrigger &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      existing.status === "confirmed" &&
      (!isCanvasEmpty || plan.status === "edges_built") &&
      (plan.status === "none" ||
        plan.status === "proposed" ||
        plan.status === "edges_built");
    const directCanvasEdit = isDirectComponentEdit || isPostDesignCanvasEdit;

    if (
      isActiveDesignSpecDiscussion &&
      !affectsRequirements &&
      planDecision === "not_applicable" &&
      intent === "EDIT_SYSTEM"
    ) {
      planDecision = "revise";
    }

    const isFreshChatBuildStart =
      !directCanvasEdit &&
      !isRequirementsUpdateRequest &&
      !hasPriorAssistantTurns &&
      !isDesignPlanFromConfirmedReq &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      !hasExplicitDefaultsCommand &&
      !(isAwaitingApproval && (isExplicitApproval || planDecision === "revise")) &&
      (intent === "CREATE_SYSTEM" ||
        (intent === "EDIT_SYSTEM" && (isCanvasEmpty || hasDummyOrEmptySpecs)));

    if (directCanvasEdit) {
      intent = "EDIT_SYSTEM";
      affectsRequirements = false;
      readyForRequirementsSync = false;
      planDecision = "not_applicable";
    } else if (isConfirmedCardSubmission) {
      readyForRequirementsSync = true;
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "CREATE_SYSTEM";
      }
    } else if (isConfirmedDesignSpecSubmission || isStageExecutionCommand) {
      readyForRequirementsSync = false;
      affectsRequirements = false;
      if (intent === "CHAT") {
        intent = "EDIT_SYSTEM";
      }
    } else if (
      isDesignPlanFromConfirmedReq &&
      existing.status === "confirmed" &&
      !hasDummyOrEmptySpecs
    ) {
      readyForRequirementsSync = false;
      affectsRequirements = false;
      planDecision = "not_applicable";
      if (intent === "CHAT") {
        intent = "CREATE_SYSTEM";
      }
    } else if (isFreshChatBuildStart) {
      readyForRequirementsSync = false;
    } else if (
      existing.status !== "confirmed" &&
      readyForRequirementsSync &&
      !hasExplicitRequirementsConfirmCommand
    ) {
      readyForRequirementsSync = false;
    }

    const hasConfiguredSpecs =
      existing.status === "confirmed" && !hasDummyOrEmptySpecs;
    const isExplicitResetFromScratch = /\b(?:from\s+scratch|start\s+over)\b/i.test(
      userText,
    );

    const update: Partial<typeof GraphAnnotation.State> = {
      intent,
      readyForRequirementsSync,
      planDecision,
      directCanvasEdit,
      askBeforeSpecOrPlanEdit: false,
    };

    if (directCanvasEdit) {
      return update;
    }

    if (
      isConfirmAndGenerateTrigger &&
      hasConfiguredSpecs &&
      plan.status !== "none" &&
      plan.status !== "proposed"
    ) {
      update.implementationPlan = { content: plan.content, status: "none" };
    }

    if (isConfirmedCardSubmission) {
      // Re-route through syncRequirements -> planAgent so edited specs update 1. Specs only on user confirm
      update.requirements = { ...existing, status: "pending" };
      update.implementationPlan = { ...plan, status: "none" };
      update.readyForRequirementsSync = true;
    } else if (isConfirmedDesignSpecSubmission) {
      const submittedSpec = userText
        .replace(/^(Confirmed|Approved) Design Spec:\s*/i, "")
        .trim();
      if (plan.status === "none" || plan.status === "proposed") {
        update.planDecision = "approve";
        update.implementationPlan = {
          content: submittedSpec || plan.content,
          status: "proposed",
        };
      } else if (submittedSpec) {
        update.implementationPlan = {
          ...plan,
          content: submittedSpec,
        };
      }
    } else if (
      hasConfiguredSpecs &&
      !isRequirementsUpdateRequest &&
      !isDesignPlanFromConfirmedReq &&
      !isUiDesignTrigger &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      !(isAwaitingApproval && (isExplicitApproval || planDecision === "revise")) &&
      !isActiveDesignSpecDiscussion &&
      !isActiveDiscoveryDiscussion &&
      (isFreshChatBuildStart || affectsRequirements)
    ) {
      // Specs are already configured and the user didn't explicitly ask to edit them:
      // ask first via chatAgent instead of pulling up Design & Security Input or wiping specs/plan.
      update.intent = "CHAT";
      update.readyForRequirementsSync = false;
      update.planDecision = "not_applicable";
      update.directCanvasEdit = false;
      update.askBeforeSpecOrPlanEdit = true;
    } else if (isFreshChatBuildStart) {
      // Specs are not configured yet (or user explicitly asked to start over from scratch)
      const keepExistingForIncrementalCanvas =
        !isExplicitResetFromScratch &&
        ((!isCanvasEmpty && !hasDummyOrEmptySpecs) ||
          (existing.status === "pending" && !hasDummyOrEmptySpecs));
      const filteredFunctional = existing.functional.filter(
        (f) => !/architecture defined via approved design specification/i.test(f),
      );
      update.requirements = {
        functional: keepExistingForIncrementalCanvas ? filteredFunctional : [],
        nonFunctional: keepExistingForIncrementalCanvas ? existing.nonFunctional : [],
        assumptions: keepExistingForIncrementalCanvas ? existing.assumptions : [],
        status: "pending",
      };
      update.implementationPlan = { content: "", status: "none" };
      update.readyForRequirementsSync = false;
      await persistPendingRequirements(state, {
        functional: filteredFunctional,
        nonFunctional: existing.nonFunctional,
        assumptions: existing.assumptions,
      });
    } else if (
      existing.status === "confirmed" &&
      hasDummyOrEmptySpecs &&
      !isUiDesignTrigger &&
      !hasExplicitDefaultsCommand &&
      !isConfirmedCardSubmission &&
      !isConfirmedDesignSpecSubmission &&
      !isStageExecutionCommand &&
      !isActiveStageExecution &&
      !(isAwaitingApproval && isExplicitApproval)
    ) {
      const resetRequirements = {
        ...existing,
        functional: existing.functional.filter(
          (f) => !/architecture defined via approved design specification/i.test(f),
        ),
        status: "pending" as const,
      };
      update.requirements = resetRequirements;
      update.implementationPlan = { content: "", status: "none" };
      update.readyForRequirementsSync = false;
      await persistPendingRequirements(state, resetRequirements);
    } else if (
      (affectsRequirements || isRequirementsUpdateRequest) &&
      planDecision !== "approve" &&
      existing.status === "confirmed" &&
      !isStageExecutionCommand &&
      !isActiveStageExecution
    ) {
      const nextReqs = isExplicitResetFromScratch
        ? { functional: [], nonFunctional: [], assumptions: [] }
        : existing;
      update.requirements = { ...nextReqs, status: "pending" };
      update.implementationPlan = { ...plan, status: "none" };
      update.readyForRequirementsSync = hasExplicitDefaultsCommand;
      await persistPendingRequirements(state, nextReqs);
    }

    return update;
  };

  return { intentIdentifier };
}
