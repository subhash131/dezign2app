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
import { invokeTextOnlyLLM, sanitizeMessages } from "../utils";
import {
  isAddWebPageRequest,
  isWebPageClarificationFollowUp,
} from "../webpageClarification";
import { isComponentClarificationFollowUp } from "../componentClarification";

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
  /\b(design\s*plan|design\s*spec|architecture\s*(?:plan|design|spec)|requirements?|discovery|revise\s+(?:the\s+)?(?:design|plan|spec)|from\s+scratch|entire\s+(?:app|system)|whole\s+(?:app|system))\b/i;

const DIRECT_CANVAS_COMPONENT_EDIT_RE =
  /\b(add|create|insert|put|make|spin\s*up|set\s*up|update|edit|modify|patch|rename|change|remove|delete|drop|connect|wire|link|bind|attach|hook\s*up|disconnect|unwire)\b(?:\s+[^\s,;.!?]+){0,6}\s+(server|service|service\s*node|microservice|webapp|web\s*app|webapp\s*node|webappnode|endpoint|api\s+endpoint|route|database|db|db\s*node|dbnode|db\s*ref|table|entity|entity\s*node|entitynode|redis|cache|kafka|kafka\s*node|kafkanode|topic|broker|queue|storage|storage\s*node|bucket|auth|auth\s+node|authnode|payments?|payments?\s+node|email|email\s+node|webhook|transformer|state\s+store|browser\s+storage|custom\s+hook|hook|langgraph(?:\s+(?:agent|studio|graph|workflow))?|external\s+api|page\s*section|section|ui\s*action|action|event|handler|button|form|api\s*call|node|edge|connection|wire)s?\b/i;

const DIRECT_PAGE_TO_ENDPOINT_EDIT_RE =
  /\b(invoke|call|trigger|hook\s*up|connect|wire|link|bind|attach|remove|delete|drop|rename|disconnect|unwire)\b[\s\S]{0,80}\b(web\s*page|webpage|page|endpoint|service|action)\b/i;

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

export function isDirectCanvasComponentEditRequest(userText: string): boolean {
  const trimmed = userText.trim();
  if (!trimmed || PLAN_OR_REQUIREMENTS_TERM_RE.test(trimmed)) return false;
  return (
    DIRECT_CANVAS_COMPONENT_EDIT_RE.test(trimmed) ||
    DIRECT_PAGE_TO_ENDPOINT_EDIT_RE.test(trimmed)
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
    const isAddWebPageEdit =
      isAddWebPageRequest(userText) &&
      (existing.status === "confirmed" || isCanvasEmpty || hasPriorAssistantTurns);
    const matchesDirectEditPattern =
      isDirectCanvasComponentEditRequest(userText) ||
      isAddWebPageEdit ||
      isWebPageClarificationReply ||
      isComponentConflictReply;
    const isExplicitApproval =
      isConfirmedDesignSpecSubmission ||
      isStageExecutionCommand ||
      (!matchesDirectEditPattern &&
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
        /\b(propose|generate|create|draft)\b[\s\S]{0,80}\b(architecture(?:\s+design)?(?:\s*plan)?|design\s*plan|system\s*design)\b/i.test(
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
    const isActiveDiscoveryDiscussion =
      existing.status !== "confirmed" &&
      isCanvasEmpty &&
      hasActiveDiscoveryInMessages(state.messages) &&
      !isWebPageClarificationReply &&
      !isComponentConflictReply &&
      !isConfirmedCardSubmission &&
      !hasExplicitDefaultsCommand;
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
      !(isAwaitingApproval && isExplicitApproval) &&
      !isActiveDiscoveryDiscussion &&
      !isActiveDesignSpecDiscussion &&
      matchesDirectEditPattern;

    const canBypassIntentLlm =
      isDirectComponentEdit ||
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
        }),
      );

      const response = await invokeTextOnlyLLM(llm, [intentPrompt], config);

      try {
        const cleaned = response.content
          .toString()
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
        intent = response.content.toString().trim();
      }
    }

    if (isAwaitingApproval && isExplicitApproval) {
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
    }

    const hasPriorAssistantQuestions = state.messages.some(
      (m) => m.type === "ai" && typeof m.content === "string" && m.content.includes("?"),
    );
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
      !hasPriorAssistantQuestions &&
      !hasExplicitDefaultsCommand
    ) {
      const mentionsSecurityAndPages =
        /\b(public|unsecured|protected|private|login|auth|better\s*auth|rbac|org)\b/i.test(
          userText,
        ) && userText.length > 60;
      if (!mentionsSecurityAndPages) {
        readyForRequirementsSync = false;
      }
    }

    const update: Partial<typeof GraphAnnotation.State> = {
      intent,
      readyForRequirementsSync,
      planDecision,
      directCanvasEdit,
    };

    if (directCanvasEdit) {
      return update;
    }

    if (
      isConfirmAndGenerateTrigger &&
      existing.status === "confirmed" &&
      !hasDummyOrEmptySpecs &&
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
    } else if (isFreshChatBuildStart) {
      // Starting a build in a brand-new chat must pause at the editable Discovery Card,
      // even if an earlier chat in this project left confirmed specs or a proposed plan in Convex.
      const keepExistingForIncrementalCanvas =
        (intent === "EDIT_SYSTEM" && !isCanvasEmpty && !hasDummyOrEmptySpecs) ||
        (existing.status === "pending" && !hasDummyOrEmptySpecs);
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
      affectsRequirements &&
      planDecision !== "approve" &&
      existing.status === "confirmed" &&
      !isStageExecutionCommand &&
      !isActiveStageExecution
    ) {
      update.requirements = { ...existing, status: "pending" };
      update.implementationPlan = { ...plan, status: "none" };
      update.readyForRequirementsSync = hasExplicitDefaultsCommand;
      await persistPendingRequirements(state, existing);
    }

    return update;
  };

  return { intentIdentifier };
}
