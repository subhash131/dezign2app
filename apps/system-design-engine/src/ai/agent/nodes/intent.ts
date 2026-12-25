import { z } from "zod";
import { RunnableConfig } from "@langchain/core/runnables";
import { BaseMessage, SystemMessage } from "@langchain/core/messages";
import { SPECIALIST_AGENT_KINDS, type SpecialistAgentKind } from "@workspace/types";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import { hasLiveCanvasState } from "../../prompts";
import { invokeStructuredOutputLLM, sanitizeMessages } from "../utils";
import { rollCompletedRequestIntoPriorContext } from "./miniWorkflow";
import {
  buildConfirmedProposalInstruction,
  buildContinuationInstruction,
  extractInterruptedEditContext,
  extractPrecedingAssistantContext,
  isAssistantProposalOrClarificationPrompt,
  isGenericContinuationText,
  isProposalConfirmationReply,
  isProposedPlanRevisionReply,
} from "../proposalConfirmation";

const intentClassificationSchema = z.object({
  route: z.enum([
    "CHAT",
    "DIRECT_CANVAS_EDIT",
    "CONFIRM_ASSISTANT_PROPOSAL",
    "MINI_DESIGN",
    "APPROVE_PLAN",
    "REVISE_PLAN",
  ]),
  targetDomains: z.array(z.enum(SPECIALIST_AGENT_KINDS)).optional(),
  resolvedInstruction: z.string().optional(),
});

type IntentRoute = z.infer<typeof intentClassificationSchema>["route"];

const DOMAIN_DIRECTORY = [
  '- "webApp": Next.js `WebAppNode` (`webApp`, port 3000), security zones (`public`/`private`/`protected`), zone management (also include `"auth"` if protected/auth zones or login config are requested).',
  '- "webPage": `WebPageNode` (`webPage`), routes, zone layouts, page sections, UI actions/buttons/components, Studio v2 UI (`WebpageStudioWorkspace`), `page_ref` (also include `"auth"` when adding private/protected/role-gated/org-gated/payment-gated pages; include `"stateStore"` / `"types"` / `"customHook"` / `"edgeWiring"` when the edit introduces new state variables, custom DTO/interface types, hooks, or wires actions/stores/endpoints).',
  '- "stateStore": `StateStoreNode` (`state_store`, Zustand fields, defaultValues, reducers/actions).',
  '- "browserStorage": `BrowserStorageNode` (`browser_storage`, `localStorage`/`sessionStorage` keys).',
  '- "types": `TypesNode` (`types`, shared TypeScript interfaces, DTOs, enums).',
  '- "customHook": `HooksNode` (`hook`, ONLY for complex reusable app/zone custom hooks, `useSyncExternalStore`, or `useContext` providers — NOT simple `useState`/form field updates, which belong in `webPage` `localHooks`).',
  '- "service": Backend API services (`service`), REST endpoints, endpoint `pipelineSteps[]`, workers, serverless (also include `"auth"` when protected/authenticated endpoints or `auth_verify` are requested).',
  '- "database": SchemaView `database`, `entity` (tables/columns/FKs/indexes), `db_ref` (service DB bindings).',
  '- "cache": Redis instance (`redis_instance`), `redis_schema`, `redis_cache_ref`, `vector_db_ref`.',
  '- "storage": Object storage (`storage`), buckets, `storage_operation_ref`.',
  '- "messaging": Kafka (`kafka`), topics, published/consumed events.',
  '- "websocket": WebSocket (`websocket`), client/server emitters & listeners, service WS listeners.',
  '- "webrtc": WebRTC (`webrtc`), peer/media/data channels, ICE/STUN/TURN, service WebRTC signaling listeners.',
  '- "transformer": Data transformer (`transformer`), npm packages, function body, tests.',
  '- "langgraph": LangGraph AI agent (`langgraph`), studio graph steps/edges/tools, `langgraph_invoke` steps.',
  '- "auth": `AuthNode` (`auth`), BetterAuth, OAuth, RBAC, `identity_provider` (MUST be included whenever auth, BetterAuth, login/signup, protected zones/pages, or protected endpoints are needed).',
  '- "payments": `PaymentsNode` (`payments`), Creem plans, billing.',
  '- "email": `EmailNode` (`email`), Resend outbound/inbound email.',
  '- "gatewayExternal": `api_gateway`, `load_balancer`, `webhook`, `external` APIs.',
  '- "edgeWiring": Connecting, wiring, or disconnecting existing nodes/handles/edges.',
].join("\n");

function parseIntentFallback(rawText: string): {
  route: IntentRoute;
  targetDomains: SpecialistAgentKind[];
  resolvedInstruction?: string;
} {
  const cleaned = rawText.replace(/```json|```/g, "").trim();
  const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
  try {
    const parsed = JSON.parse(jsonText) as {
      route?: unknown;
      intent?: unknown;
      targetDomains?: unknown;
      resolvedInstruction?: unknown;
    };
    const rawRoute =
      typeof parsed.route === "string"
        ? parsed.route
        : typeof parsed.intent === "string"
          ? parsed.intent
          : "";
    const validRoute = intentClassificationSchema.shape.route.safeParse(rawRoute);
    const validDomains = Array.isArray(parsed.targetDomains)
      ? parsed.targetDomains.filter((d): d is SpecialistAgentKind =>
          (SPECIALIST_AGENT_KINDS as readonly string[]).includes(String(d)),
        )
      : [];
    const resolvedInstruction =
      typeof parsed.resolvedInstruction === "string" &&
      parsed.resolvedInstruction.trim()
        ? parsed.resolvedInstruction.trim()
        : undefined;
    if (validRoute.success) {
      return {
        route: validRoute.data,
        targetDomains: validDomains,
        resolvedInstruction,
      };
    }
  } catch {
    // Fall through to keyword inspection
  }

  const upper = rawText.toUpperCase();
  if (upper.includes("CONFIRM_ASSISTANT_PROPOSAL")) {
    return { route: "CONFIRM_ASSISTANT_PROPOSAL", targetDomains: [] };
  }
  if (upper.includes("APPROVE_PLAN")) return { route: "APPROVE_PLAN", targetDomains: [] };
  if (upper.includes("REVISE_PLAN")) return { route: "REVISE_PLAN", targetDomains: [] };
  if (upper.includes("DIRECT_CANVAS_EDIT")) {
    return { route: "DIRECT_CANVAS_EDIT", targetDomains: [] };
  }
  if (upper.includes("MINI_DESIGN")) return { route: "MINI_DESIGN", targetDomains: [] };
  if (upper.includes("CHAT") && !upper.includes("EDIT_SYSTEM")) {
    return { route: "CHAT", targetDomains: [] };
  }
  return { route: "DIRECT_CANVAS_EDIT", targetDomains: [] };
}

const EDIT_OR_BUILD_INTENT_RE =
  /\b(?:add|adding|create|creating|update|updating|edit|editing|implement|implementing|complete|completing|rename|renaming|delete|deleting|remove|removing|connect|connecting|wire|wiring|disconnect|disconnecting|fix|fixing|build|building|design|designing|architect|plan|change|changing|modify|modifying|set|setting|configure|configuring|replace|replacing|move|moving|use|using|make|making|proceed|approve|approved|confirm|confirmed|yes|yeah|yep|yup|ok|okay|sure)\b/i;

function looksLikePureQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (EDIT_OR_BUILD_INTENT_RE.test(trimmed)) return false;
  return (
    trimmed.endsWith("?") ||
    /^(?:what|which|how|why|where|when|who|is|are|does|do|can|could|would|should|list|show|explain|tell)\b/i.test(
      trimmed,
    )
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
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const hasLiveCanvas = hasLiveCanvasState(state.canvasStateContext);

    const latestUserText =
      typeof lastMessage.content === "string"
        ? lastMessage.content
        : JSON.stringify(lastMessage.content ?? "");
    const interruptedCtx = extractInterruptedEditContext(state.messages);
    const isGenericContinue = isGenericContinuationText(latestUserText);
    const isResumingInterruptedNonVerifyTurn = Boolean(
      isGenericContinue &&
        interruptedCtx &&
        interruptedCtx.kind !== "direct_edit_failure" &&
        interruptedCtx.unresolvedUserText &&
        interruptedCtx.unresolvedHumanIndex !== undefined &&
        interruptedCtx.unresolvedHumanIndex >= 0,
    );

    // When retrying an interrupted or errored turn via generic "Continue",
    // classify the interrupted user message directly so the trailing error and
    // "Continue" token do not bias the classifier toward an earlier proposal or roadmap.
    const messagesForClassifier = isResumingInterruptedNonVerifyTurn
      ? state.messages.slice(0, (interruptedCtx!.unresolvedHumanIndex ?? 0) + 1)
      : state.messages;

    const conversationContext = sanitizeMessages(messagesForClassifier)
      .slice(-6)
      .map(
        (m: BaseMessage) =>
          `${m.type.toUpperCase()}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
      )
      .join("\n\n");

    const refSummary =
      Array.isArray(state.referencedEntities) && state.referencedEntities.length > 0
        ? state.referencedEntities
            .map((r) => {
              const label =
                "name" in r
                  ? String(r.name)
                  : String((r as { kind?: string }).kind ?? "reference");
              const nodeType =
                "nodeType" in r
                  ? r.nodeType
                  : "parentNodeType" in r
                    ? r.parentNodeType
                    : "";
              return `${label}${nodeType ? ` (${nodeType})` : ""}`;
            })
            .join(", ")
        : "none";

    const interruptedNotice = interruptedCtx
      ? interruptedCtx.kind === "direct_edit_failure"
        ? `\n- IMPORTANT CONTINUATION CONTEXT: The immediately preceding turn was an interrupted or failed targeted canvas edit ("${interruptedCtx.unresolvedUserText || "previous edit"}"), NOT an approved multi-feature roadmap checkpoint. If the user is saying "continue" / "resume" / "try again", classify as "${interruptedCtx.precedingProposal && isProposalConfirmationReply(interruptedCtx.unresolvedUserText) ? "CONFIRM_ASSISTANT_PROPOSAL" : "DIRECT_CANVAS_EDIT"}" to finish that edit rather than "MINI_DESIGN".`
        : `\n- IMPORTANT CONTINUATION CONTEXT: The user's previous turn ("${interruptedCtx.unresolvedUserText}") was interrupted or failed with an error before completing — it is NOT an approved multi-feature roadmap checkpoint. The user said "${latestUserText}" ONLY to retry/complete that exact request ("${interruptedCtx.unresolvedUserText}"). Classify the route for "${interruptedCtx.unresolvedUserText}" itself (use "CHAT" if it is a question/explanation, "CONFIRM_ASSISTANT_PROPOSAL" ONLY if "${interruptedCtx.unresolvedUserText}" itself confirms an immediately preceding proposal, "DIRECT_CANVAS_EDIT" if it asks to modify the canvas, or "MINI_DESIGN" if it asks to design/plan a system).`
      : "";

    const classifierPrompt = new SystemMessage(
      `Classify the user's latest message into one route for the System Design Architect.

Current State:
- implementationPlan.status: "${plan.status}"
- requirements.status: "${req.status}"
- hasLiveCanvas: ${hasLiveCanvas}
- referencedEntities: ${refSummary}${interruptedNotice}

Routes:
- "CHAT": Pure greetings, thanks, questions, or explanations asking about canvas state/errors WITHOUT asking to modify, fix, add, implement, or build anything, AND without confirming or revising an assistant proposal.
- "CONFIRM_ASSISTANT_PROPOSAL": ONLY when the user is approving/accepting (e.g. "yes", "proceed", "approve", "ok", "looks good", "go ahead") a concrete fix, design, or proposed plan in the immediately preceding ASSISTANT message AS-IS (not a Design Card with implementationPlan.status === "proposed", and NOT when the user is requesting changes/revisions to the plan).
- "DIRECT_CANVAS_EDIT": Asking to add, create, update, edit, implement, complete, rename, delete, connect, wire, disconnect, or fix specific node(s), page UI/sections/components, sub-item(s), edge(s), or pipeline error(s) on the canvas right now — INCLUDING when the user suggests changes/modifications/revisions to a Proposed Plan in the immediately preceding ASSISTANT message (so the planner can re-draft the updated plan and ask for confirmation again), continuing an interrupted/failed targeted edit, and @-mentioned targeted edits.
- "MINI_DESIGN": Asking to design, architect, or plan an entire app/system or multi-component feature from scratch, answering requirements-discovery questions for a full design plan, or saying "Continue" / "next" / "proceed" / "resume" (or naming the next roadmap feature to build) when implementationPlan.status is "approved" AND the user is resuming an approved roadmap feature (NOT continuing an interrupted or failed targeted edit).
- "APPROVE_PLAN": (Only when implementationPlan.status === "proposed") User approves/confirms/says to proceed with the proposed Design Card plan to start building — including with minor build-time instructions (e.g. "approve", "proceed", "go ahead", "looks good", "approved, but take care of X while building").
- "REVISE_PLAN": (Only when implementationPlan.status === "proposed") User asks to modify or re-draft the proposed design plan for review before building.

When route is "DIRECT_CANVAS_EDIT" or "CONFIRM_ASSISTANT_PROPOSAL":
- Select 1-5 relevant \`targetDomains\` from:
${DOMAIN_DIRECTORY}
- When route is "CONFIRM_ASSISTANT_PROPOSAL" (or a short follow-up), also set \`resolvedInstruction\` to a concise, concrete summary of the exact canvas edits to implement from the conversation (including any extra tweaks in the user's latest message).

Return ONLY JSON: { "route": "...", "targetDomains": ["..."], "resolvedInstruction": "..." }

Conversation:
${conversationContext}`,
    );

    const structured = await invokeStructuredOutputLLM(
      llm,
      intentClassificationSchema,
      [classifierPrompt],
      config,
      { name: "intent_classifier" },
    );

    const classified = structured.parsed
      ? {
          route: structured.parsed.route,
          targetDomains: structured.parsed.targetDomains ?? [],
          resolvedInstruction: structured.parsed.resolvedInstruction?.trim() || undefined,
        }
      : parseIntentFallback(structured.rawText);

    const precedingContext =
      isGenericContinue && interruptedCtx
        ? interruptedCtx.precedingProposal
        : extractPrecedingAssistantContext(state.messages);
    const effectiveUserTextForMatch =
      isGenericContinue && interruptedCtx?.unresolvedUserText
        ? interruptedCtx.unresolvedUserText
        : latestUserText;

    let route = classified.route;
    if (plan.status !== "proposed" && route === "APPROVE_PLAN") {
      route = precedingContext ? "CONFIRM_ASSISTANT_PROPOSAL" : "MINI_DESIGN";
    } else if (plan.status !== "proposed" && route === "REVISE_PLAN") {
      route = "MINI_DESIGN";
    }

    if (
      plan.status !== "proposed" &&
      isGenericContinue &&
      interruptedCtx &&
      route === "MINI_DESIGN"
    ) {
      if (interruptedCtx.kind === "direct_edit_failure") {
        route =
          interruptedCtx.precedingProposal &&
          isProposalConfirmationReply(effectiveUserTextForMatch)
            ? "CONFIRM_ASSISTANT_PROPOSAL"
            : "DIRECT_CANVAS_EDIT";
      } else if (
        interruptedCtx.precedingProposal &&
        isProposalConfirmationReply(effectiveUserTextForMatch)
      ) {
        route = "CONFIRM_ASSISTANT_PROPOSAL";
      } else if (looksLikePureQuestion(effectiveUserTextForMatch)) {
        route = "CHAT";
      } else {
        route = "DIRECT_CANVAS_EDIT";
      }
    }

    if (
      plan.status !== "proposed" &&
      precedingContext &&
      isProposalConfirmationReply(effectiveUserTextForMatch) &&
      isAssistantProposalOrClarificationPrompt(precedingContext.assistantMessageText) &&
      (route === "MINI_DESIGN" || route === "DIRECT_CANVAS_EDIT")
    ) {
      route = "CONFIRM_ASSISTANT_PROPOSAL";
    }

    const isDirectPlanRevision =
      plan.status !== "proposed" &&
      Boolean(precedingContext) &&
      isProposedPlanRevisionReply(
        effectiveUserTextForMatch,
        precedingContext!.assistantMessageText,
      );

    if (
      isDirectPlanRevision &&
      route === "CONFIRM_ASSISTANT_PROPOSAL" &&
      !looksLikePureQuestion(effectiveUserTextForMatch)
    ) {
      route = "DIRECT_CANVAS_EDIT";
    }

    const inferFallbackDomainsFromText = (text: string): SpecialistAgentKind[] => {
      const domains: SpecialistAgentKind[] = [];
      if (/\b(page|route|signup|sign-up|login|signin|sign-in|register|form|button|input|ui|section|component|layout|redirect)\b/i.test(text)) {
        domains.push("webPage");
      }
      if (/\b(auth|betterauth|better-auth|oauth|rbac|signup|sign-up|login|signin|sign-in|register|session|protected|private)\b/i.test(text)) {
        domains.push("auth");
      }
      if (/\b(service|endpoint|api|backend|pipeline)\b/i.test(text)) {
        domains.push("service");
      }
      if (/\b(database|table|entity|schema|column|db_ref)\b/i.test(text)) {
        domains.push("database");
      }
      if (/\b(websocket|socket\.io)\b/i.test(text)) {
        domains.push("websocket");
      }
      return domains.length > 0 ? domains : ["webPage"];
    };

    const resolvedDomains =
      classified.targetDomains.length > 0
        ? classified.targetDomains
        : isGenericContinue && interruptedCtx
          ? inferFallbackDomainsFromText(
              [
                interruptedCtx.unresolvedUserText,
                interruptedCtx.precedingProposal?.assistantMessageText ?? "",
                interruptedCtx.failureSummary ?? "",
              ].join("\n"),
            )
          : route === "CONFIRM_ASSISTANT_PROPOSAL" && precedingContext
            ? inferFallbackDomainsFromText(
                [
                  precedingContext.initiatingUserText,
                  precedingContext.assistantMessageText,
                ].join("\n"),
              )
            : classified.targetDomains;

    if (route === "CHAT") {
      return {
        intent: "CHAT",
        planDecision: "not_applicable" as const,
        directCanvasEdit: false,
        directEditDomains: [],
        activeBuilder: "",
        activeSpecialistTask: null,
      };
    }

    if (route === "APPROVE_PLAN") {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "approve" as const,
        directCanvasEdit: false,
        directEditDomains: [],
        activeBuilder: "",
        activeSpecialistTask: null,
      };
    }

    if (route === "REVISE_PLAN") {
      return {
        intent: "EDIT_SYSTEM",
        planDecision: "revise" as const,
        directCanvasEdit: false,
        directEditDomains: [],
        activeBuilder: "",
        activeSpecialistTask: null,
      };
    }

    const rolledUpdate =
      plan.status === "edges_built"
        ? await rollCompletedRequestIntoPriorContext(state, { llm, config })
        : {};

    if (route === "CONFIRM_ASSISTANT_PROPOSAL") {
      const instruction =
        isGenericContinue && interruptedCtx
          ? buildContinuationInstruction({
              ctx: interruptedCtx,
              resolvedInstruction: classified.resolvedInstruction,
              latestUserText,
            })
          : buildConfirmedProposalInstruction({
              ctx: precedingContext,
              resolvedInstruction: classified.resolvedInstruction,
              latestUserText,
            });
      return {
        ...rolledUpdate,
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
        directEditDomains: resolvedDomains,
        activeBuilder: "",
        ...(instruction
          ? {
              activeSpecialistTask: {
                specialist: resolvedDomains[0] ?? "webPage",
                instruction,
              },
            }
          : { activeSpecialistTask: null }),
      };
    }

    if (route === "DIRECT_CANVAS_EDIT") {
      const continuationInstruction =
        isGenericContinue && interruptedCtx
          ? buildContinuationInstruction({
              ctx: interruptedCtx,
              resolvedInstruction: classified.resolvedInstruction,
              latestUserText,
            })
          : isDirectPlanRevision
            ? undefined
            : classified.resolvedInstruction;
      return {
        ...rolledUpdate,
        intent: "EDIT_SYSTEM",
        planDecision: "not_applicable" as const,
        directCanvasEdit: true,
        directEditDomains: resolvedDomains,
        activeBuilder: "",
        ...(continuationInstruction
          ? {
              activeSpecialistTask: {
                specialist: resolvedDomains[0] ?? "webPage",
                instruction: continuationInstruction,
              },
            }
          : { activeSpecialistTask: null }),
      };
    }

    return {
      ...rolledUpdate,
      intent: "EDIT_SYSTEM",
      planDecision: "not_applicable" as const,
      directCanvasEdit: false,
      directEditDomains: [],
      activeBuilder: "",
      activeSpecialistTask: null,
    };
  };

  return { intentIdentifier };
}
