import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { api } from "@workspace/backend/_generated/api";
import { logger } from "@workspace/logger";
import { z } from "zod";
import {
  DEFAULT_PLAN,
  DEFAULT_REQUIREMENTS,
  GraphAnnotation,
  ImplementationPlanState,
  RequirementsState,
} from "../../state";
import {
  createChatModel,
  type LlmRuntimeOverride,
  type SupportedChatModel,
} from "../../llmFactory";
import {
  extractVisibleTextFromMessage,
  stripInlineThinkTags,
} from "../../reasoningStream";
import { formatLiveCanvasBlock, formatReferencedEntitiesBlock, PLATFORM_STACK_CAPABILITIES } from "../../prompts/canvasContext";
import { getConvexClient } from "../../utils";
import { invokeStructuredOutputLLM, invokeTextOnlyLLM, sanitizeMessages } from "../utils";
import { ensureFeatureRoadmapInPlan } from "../featureSlices";

const CANON_PAGE_ROUTE_TOKEN = String.raw`(?:[^|\[\]]|\[[^\]]+\])+?`;
const CANON_PAGE_ENTRY_RE = new RegExp(
  String.raw`^\[\s*(?:Page(?:\s*:\s*|\s+)(?=[^|\]]+)|(?=\/))(${CANON_PAGE_ROUTE_TOKEN})(?:\s*\|\s*([^|\]]+?))?(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$`,
  "i",
);
const CANON_CLIENT_ENTRY_RE =
  /^\[\s*Client(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;
const CANON_WEBHOOK_ENTRY_RE =
  /^\[\s*Webhook(?:\s*:\s*|\s+)([^|\]]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\s*(.*)$/i;

function normalizeCanonicalRoute(rawRoute: string): string {
  const cleaned = rawRoute.trim().replace(/\s+/g, "-");
  if (!cleaned || cleaned === "/") return "/";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

function defaultTitleFromRoute(route: string): string {
  if (route === "/") return "Landing";
  const seg = route
    .split("/")
    .filter(Boolean)
    .pop()
    ?.replace(/^\[(.+)\]$/, "$1")
    .replace(/[-_]/g, " ");
  if (!seg) return "Page";
  return seg.charAt(0).toUpperCase() + seg.slice(1);
}

function canonicalizeFunctionalEntry(rawEntry: string): string {
  let current = rawEntry.trim();
  if (!current) return "";

  for (let depth = 0; depth < 3; depth++) {
    const pageMatch = current.match(CANON_PAGE_ENTRY_RE);
    if (pageMatch) {
      const route = normalizeCanonicalRoute(pageMatch[1] ?? "/");
      const name = (pageMatch[2] ?? "").trim() || defaultTitleFromRoute(route);
      const access = (pageMatch[3] ?? "").trim() || "public";
      const feature = (pageMatch[4] ?? "").trim();

      if (
        route === "/app" &&
        name.toLowerCase() === "core app" &&
        feature.startsWith("[") &&
        (CANON_PAGE_ENTRY_RE.test(feature) ||
          CANON_CLIENT_ENTRY_RE.test(feature) ||
          CANON_WEBHOOK_ENTRY_RE.test(feature))
      ) {
        current = feature;
        continue;
      }

      const prefix = `[Page ${route} | ${name} | ${access}]`;
      return feature ? `${prefix} ${feature}` : prefix;
    }

    const clientMatch = current.match(CANON_CLIENT_ENTRY_RE);
    if (clientMatch) {
      const clientType = (clientMatch[1] ?? "other").trim().toLowerCase() || "other";
      const name = (clientMatch[2] ?? "").trim() || "Client";
      const cap = (clientMatch[3] ?? "").trim();
      const prefix = `[Client ${clientType} | ${name}]`;
      return cap ? `${prefix} ${cap}` : prefix;
    }

    const webhookMatch = current.match(CANON_WEBHOOK_ENTRY_RE);
    if (webhookMatch) {
      const platform = (webhookMatch[1] ?? "custom").trim().toLowerCase() || "custom";
      const name = (webhookMatch[2] ?? "").trim() || "Webhook";
      const events = (webhookMatch[3] ?? "").trim();
      const prefix = `[Webhook ${platform} | ${name}]`;
      return events ? `${prefix} ${events}` : prefix;
    }

    break;
  }

  return current;
}

function dedupeTrimmed(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function canonicalizeRequirementsPayload(input: {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
}): {
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
} {
  return {
    functional: dedupeTrimmed(input.functional.map(canonicalizeFunctionalEntry)),
    nonFunctional: dedupeTrimmed(input.nonFunctional),
    assumptions: dedupeTrimmed(input.assumptions),
  };
}

const UNSUPPORTED_PLATFORM_QUESTION_RE =
  /\b(?:web[\s-]*only|also\s+mobile|mobile\s+(?:app|apps|client|clients|platform|platforms|support|version)|ios|android|react\s+native|flutter|native\s+(?:mobile|app)|which\s+platform(?:\(s\)|s)?|target\s+platform(?:\(s\)|s)?)\b/i;

const UNSUPPORTED_STACK_QUESTION_RE =
  /\b(?:tech(?:nology)?\s*stack|specific\s+stack|programming\s+language|coding\s+language|(?:which|what|preferred)\s+(?:database|db\b|framework|language|runtime|tech\s*stack)|(?:frontend|ui|backend)\s+framework|(?:plain\s+)?react\s+(?:spa|app|only)|(?:react|next\.?js|vue|angular|svelte|typescript|javascript)\s*(?:,|\/|\bor\b|\bvs\.?\b)|(?:python|fastapi|django|flask|golang|java|spring|ruby|rails|php|laravel|rust|c#|\.net)|(?:firebase|firestore|mongodb|mysql|sqlite|dynamodb|couchdb|mariadb))\b/i;

/**
 * Strips clarifying questions about fixed platform/stack choices (web vs mobile,
 * React vs Next.js, non-TypeScript languages, or non-PostgreSQL primary databases).
 */
export function filterUnsupportedClarificationQuestions(
  questions: readonly string[],
): string[] {
  return questions
    .map((q) => q.trim())
    .filter(
      (q) =>
        Boolean(q) &&
        !UNSUPPORTED_PLATFORM_QUESTION_RE.test(q) &&
        !UNSUPPORTED_STACK_QUESTION_RE.test(q),
    );
}

export const MAX_PRIOR_CONTEXT_CHARS = 1800;

const miniClarifyResponseSchema = z.object({
  needsClarification: z.boolean().optional(),
  questions: z.array(z.string()).optional(),
  functional: z.array(z.string()).optional(),
  nonFunctional: z.array(z.string()).optional(),
  assumptions: z.array(z.string()).optional(),
});

function extractTextContent(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  const visible = extractVisibleTextFromMessage(msg);
  if (visible) return visible;
  return (
    typeof msg.content === "string"
      ? msg.content
      : JSON.stringify(msg.content ?? "")
  ).trim();
}

function summarizeCompletedPhase(
  phase: number,
  req: RequirementsState,
  plan: ImplementationPlanState,
): string {
  const funcPart =
    req.functional.length > 0
      ? req.functional.slice(0, 4).join("; ")
      : "No functional items";
  const nfrPart =
    req.nonFunctional.length > 0
      ? ` | Constraints: ${req.nonFunctional.slice(0, 3).join("; ")}`
      : "";
  const planFirstLines = plan.content
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .slice(0, 3)
    .join(" ")
    .slice(0, 260);
  const designPart = planFirstLines ? ` | Design: ${planFirstLines}` : "";
  return `Request/Phase ${phase}: ${funcPart}${nfrPart}${designPart}`;
}

function trimPriorContextByBoundary(
  text: string,
  maxChars: number,
  separator: string,
): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length <= maxChars) return trimmed;

  const primaryBlocks = trimmed
    .split(separator)
    .map((b) => b.trim())
    .filter(Boolean);
  const blocks =
    primaryBlocks.length > 1
      ? primaryBlocks
      : trimmed
        .split("\n")
        .map((b) => b.trim())
        .filter(Boolean);

  const activeSep = primaryBlocks.length > 1 ? separator : "\n";

  if (blocks.length > 1) {
    const kept: string[] = [];
    let currentLen = 0;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i]!;
      const addedLen = kept.length === 0 ? block.length : block.length + activeSep.length;
      if (currentLen + addedLen > maxChars) break;
      kept.unshift(block);
      currentLen += addedLen;
    }
    if (kept.length > 0) {
      return kept.join(activeSep);
    }
  }

  // Single oversized block: cut cleanly at the last line or word boundary.
  const latest = blocks[blocks.length - 1] ?? trimmed;
  const budget = Math.max(1, maxChars - 3);
  const slice = latest.slice(0, budget);
  const lastBreak = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
  const cleanCut = lastBreak > Math.floor(budget * 0.5) ? slice.slice(0, lastBreak) : slice;
  return `${cleanCut.trimEnd()}...`;
}

/**
 * Compresses accumulated prior-phase summaries using the provided LLM when they
 * exceed `maxChars`, falling back to whole-block/line boundary trimming if no LLM
 * is supplied or the call fails (never mid-character slicing).
 */
export async function compressPriorPhasesContext(
  priorText: string,
  options?: {
    llm?: SupportedChatModel;
    config?: RunnableConfig;
    maxChars?: number;
    separator?: string;
  },
): Promise<string> {
  const maxChars = options?.maxChars ?? MAX_PRIOR_CONTEXT_CHARS;
  const separator = options?.separator ?? "\n";
  const trimmed = priorText.trim();
  if (!trimmed || trimmed.length <= maxChars) {
    return trimmed;
  }

  if (options?.llm) {
    try {
      const systemPrompt = new SystemMessage(
        `You compress completed system-design phase summaries into a compact architectural baseline under ${maxChars} characters.
Rules:
- Preserve exact technical identifiers: page routes (e.g. /chat), service/table/transformer/queue/WebSocket node names, API method+paths, WebSocket event names & room IDs, and auth/scale constraints.
- Condense older phases aggressively into dense summary lines while keeping the most recent phase's details high-fidelity.
- Do NOT invent details or drop existing component/route names.
- Output ONLY the compressed baseline text (no markdown code fences or commentary).`,
      );
      const userPrompt = new HumanMessage(
        `Compress these completed phases to under ${maxChars} characters:\n\n${trimmed}`,
      );
      const res = await invokeTextOnlyLLM(options.llm, [systemPrompt, userPrompt], options.config);
      const compressed = extractTextContent(res)
        .replace(/^```[\w-]*\n?|\n?```$/g, "")
        .trim();
      if (compressed.length > 0) {
        return compressed.length <= maxChars
          ? compressed
          : trimPriorContextByBoundary(compressed, maxChars, "\n");
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.warn(
        `[compressPriorPhasesContext] LLM compression failed; falling back to boundary trim: ${reason}`,
      );
    }
  }

  return trimPriorContextByBoundary(trimmed, maxChars, separator);
}

/**
 * Rolls a completed request (`requirements` + `implementationPlan`) into a bounded
 * `priorPhasesContext` string and resets the active state slots for the next request.
 */
export async function rollCompletedRequestIntoPriorContext(
  state: {
    phase?: number;
    priorPhasesContext?: string;
    requirements?: RequirementsState;
    implementationPlan?: ImplementationPlanState;
  },
  options?: {
    llm?: SupportedChatModel;
    config?: RunnableConfig;
  },
): Promise<Partial<typeof GraphAnnotation.State>> {
  const currentPhase = state.phase ?? 1;
  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  const plan = state.implementationPlan ?? DEFAULT_PLAN;
  const summaryLine = summarizeCompletedPhase(currentPhase, req, plan);
  const combined = [state.priorPhasesContext?.trim(), summaryLine]
    .filter(Boolean)
    .join("\n");
  const bounded = await compressPriorPhasesContext(combined, {
    llm: options?.llm,
    config: options?.config,
    maxChars: MAX_PRIOR_CONTEXT_CHARS,
    separator: "\n",
  });

  return {
    phase: currentPhase + 1,
    priorPhasesContext: bounded,
    requirements: {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending",
    },
    implementationPlan: {
      content: "",
      status: "none",
    },
    activeSpecialistTask: null,
    specialistQueue: [],
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    verifyRetries: 0,
    lastVerifyToolCallCount: 0,
    verificationResult: {
      passed: false,
      canRetry: false,
      missingItems: [],
      auditWarnings: [],
      summary: "",
    },
  };
}

function parseMiniClarifyJson(raw: string): z.infer<typeof miniClarifyResponseSchema> | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText);
    const validated = miniClarifyResponseSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export function createMiniWorkflowNodes(
  routerLlm: SupportedChatModel,
  plannerLlm: SupportedChatModel,
  llmOverride?: LlmRuntimeOverride,
) {
  async function persistRequirements(
    state: typeof GraphAnnotation.State,
    requirements: RequirementsState,
    phase: number,
  ) {
    if (!state.projectId || !state.convexUrl) return;
    try {
      const convex = getConvexClient(state);
      await convex.mutation(api.requirements.upsert, {
        projectId: state.projectId,
        phase,
        functional: requirements.functional,
        nonFunctional: requirements.nonFunctional,
        assumptions: requirements.assumptions,
        status: requirements.status,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error("[DEBUG] Error upserting mini-workflow requirements:", reason);
    }
  }

  async function persistPlan(
    state: typeof GraphAnnotation.State,
    status: Exclude<ImplementationPlanState["status"], "none">,
    content: string,
    phase: number,
  ) {
    if (!state.projectId || !state.convexUrl) return;
    try {
      const convex = getConvexClient(state);
      await convex.mutation(api.requirements.upsertPlan, {
        projectId: state.projectId,
        phase,
        content,
        status,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`[DEBUG] Error upserting mini-design plan (${status}):`, reason);
    }
  }

  const miniClarifyAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const existingReq = state.requirements ?? DEFAULT_REQUIREMENTS;
    const recentMsgs = sanitizeMessages(state.messages.slice(-8));
    const latestHuman = [...recentMsgs]
      .reverse()
      .find((m) => m.type === "human");
    const userText = extractTextContent(latestHuman);
    const hasDefaultsOrConfirm =
      /\b(use defaults|use sensible defaults|you decide|default setup|just build|skip questions|confirm|proceed|go ahead)\b/i.test(
        userText,
      );
    const prevAiWasClarification = (() => {
      const prevAi = [...recentMsgs]
        .slice(0, -1)
        .reverse()
        .find((m) => m.type === "ai");
      const text = extractTextContent(prevAi);
      return Boolean(text && text.includes("?") && !text.includes("MINI_DESIGN"));
    })();

    const liveCanvasBlock = formatLiveCanvasBlock(
      state.canvasStateContext,
      "Live Canvas Topology",
      3500,
    );
    const refsBlock = formatReferencedEntitiesBlock(state.referencedEntities);
    const priorBlock = state.priorPhasesContext?.trim()
      ? `\n\nPrior Completed Requests:\n${state.priorPhasesContext}`
      : "";

    const clarifyPrompt = new SystemMessage(
      `You are the Requirements Clarifier for an incremental system-design request (Normal Mode).
Inspect the user's request, conversation history, live canvas state, and prior completed requests.

${PLATFORM_STACK_CAPABILITIES}

Decide whether key product / behavioral / architectural details are still ambiguous or missing:
- Product scope & tenancy (e.g. single-tenant vs multi-tenant workspaces/orgs, core user flows/pages),
- Target page/service/node (when multiple exist and none is specified or @-referenced),
- Trigger & realtime flow (e.g. button click vs submit vs onMount; voice/video calls via WebRTC vs text messaging via WebSocket + file uploads via Object Storage; room IDs for room events),
- Data/auth/contract details (fields, auth methods, role/org permissions) ONLY when genuinely ambiguous.

Rules:
- NEVER ask about target platform (e.g. web only vs mobile iOS/Android), frontend framework (e.g. React vs Next.js), programming language (e.g. TypeScript vs Python/Node/Go), primary database (e.g. PostgreSQL vs MongoDB/MySQL/Firebase/SQLite), or general "tech stack preference" — those are fixed by Dezign2App above.
- Record the fixed stack in \`assumptions[]\` (e.g. "Web app built with Next.js (TypeScript), TypeScript backend services, and PostgreSQL") when designing a new app or stack layer.
- If the user ALREADY provided clear details, answered a prior clarification question, or explicitly said "use defaults" / "proceed", set \`needsClarification: false\` and produce clean confirmed \`functional[]\`, \`nonFunctional[]\`, and \`assumptions[]\`.
- Only set \`needsClarification: true\` when critical product/behavioral details are missing; ask 2-4 crisp, numbered questions (no fluff) AND populate draft \`functional[]\` / \`nonFunctional[]\` / \`assumptions[]\`.
- Return ONLY valid JSON:
{
  "needsClarification": boolean,
  "questions": string[],
  "functional": string[],
  "nonFunctional": string[],
  "assumptions": string[]
}
${priorBlock}${refsBlock}${liveCanvasBlock}

Existing Draft Requirements:
- Functional: ${existingReq.functional.join("; ") || "none"}
- Non-Functional: ${existingReq.nonFunctional.join("; ") || "none"}
- Assumptions: ${existingReq.assumptions.join("; ") || "none"}`,
    );

    const structured = await invokeStructuredOutputLLM(
      routerLlm,
      miniClarifyResponseSchema,
      [clarifyPrompt, ...recentMsgs],
      config,
      { name: "mini_clarify_response" },
    );
    const parsed = structured.parsed ?? parseMiniClarifyJson(structured.rawText);

    const canonicalized = canonicalizeRequirementsPayload({
      functional:
        parsed?.functional && parsed.functional.length > 0
          ? parsed.functional
          : existingReq.functional.length > 0
            ? existingReq.functional
            : userText
              ? [userText]
              : [],
      nonFunctional:
        parsed?.nonFunctional && parsed.nonFunctional.length > 0
          ? parsed.nonFunctional
          : existingReq.nonFunctional,
      assumptions:
        parsed?.assumptions && parsed.assumptions.length > 0
          ? parsed.assumptions
          : existingReq.assumptions,
    });

    const filteredQuestions = Array.isArray(parsed?.questions)
      ? filterUnsupportedClarificationQuestions(parsed.questions)
      : [];

    const shouldAskQuestions =
      Boolean(parsed?.needsClarification) &&
      !hasDefaultsOrConfirm &&
      !prevAiWasClarification &&
      filteredQuestions.length > 0;

    if (shouldAskQuestions) {
      const pendingReqs: RequirementsState = {
        ...canonicalized,
        status: "pending",
      };
      await persistRequirements(state, pendingReqs, activePhase);
      const qLines = filteredQuestions
        .slice(0, 4)
        .map((q, idx) => `${idx + 1}. ${q.replace(/^\d+[.)]\s*/, "").trim()}`)
        .join("\n");
      const msgText = `Before drafting the mini-design, please clarify these details (or reply **"use defaults"**):\n\n${qLines}`;
      return {
        requirements: pendingReqs,
        messages: [new AIMessage(msgText)],
      };
    }

    const confirmedReqs: RequirementsState = {
      ...canonicalized,
      status: "confirmed",
    };
    await persistRequirements(state, confirmedReqs, activePhase);
    return {
      requirements: confirmedReqs,
    };
  };

  const miniDesignAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const priorPlan = state.implementationPlan ?? DEFAULT_PLAN;
    const isRevision =
      priorPlan.status === "proposed" && priorPlan.content.trim().length > 0;

    const liveCanvasBlock = formatLiveCanvasBlock(
      state.canvasStateContext,
      "Live Canvas Topology (REUSE exact existing nodeIds, endpointIds, sectionIds, and WebSocket IDs)",
      4000,
    );
    const refsBlock = formatReferencedEntitiesBlock(state.referencedEntities);
    const priorBlock = state.priorPhasesContext?.trim()
      ? `\n\nPrior Completed Requests:\n${state.priorPhasesContext}`
      : "";

    const designPrompt = new SystemMessage(
      `You are proposing a concise **Design** before any canvas tools execute.
- If the request is a full app or multi-feature system (e.g. "build a Slack-like app"), define the **entire architecture** across Sections 1–3, and break implementation into ordered **1-feature-at-a-time vertical slices** in Section 4.
- If the request is a single incremental feature (e.g. "add send message flow"), define that feature's end-to-end design across Sections 1–3 and list that 1 vertical slice in Section 4.
${isRevision ? `The user requested revisions to the previous Design:\n${priorPlan.content}\n\nUpdate the Design to address their feedback.` : ""}

${PLATFORM_STACK_CAPABILITIES}

Confirmed Request Requirements:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}
- Assumptions: ${req.assumptions.join("; ") || "none"}
${priorBlock}${refsBlock}${liveCanvasBlock}

Write a clean, well-formatted Markdown Design using indexed subsections, blank lines between sections, and scannable bullets.
NEVER use the phrase "Mini-Design". NEVER repeat a category prefix on every bullet (put the category in the indexed subsection heading instead, and write plain bullets underneath).

Structure it exactly as:

### Design: <Short Title>

#### 1. Design and Flow

##### 1.1 Auth & Access
- Auth provider (\`AuthNode\` Better Auth connected to \`WebAppNode\` via \`auth-out -> auth-in\`, which auto-generates \`lib/auth.ts\`, \`app/api/auth/[...all]/route.ts\` via \`toNextJsHandler(auth)\`, \`lib/auth-client.ts\`, and server \`auth.api.getSession\` guards), public vs. protected routes, and redirect rules.

##### 1.2 API & Data Flow
- UI triggers (\`type: "auth"\` using \`authClient\` for login/signup/signout/OAuth; \`type: "api_call"\` for domain endpoints) -> session-authenticated REST endpoints (\`auth_verify\`) -> validation & DB read/write.

##### 1.3 Realtime Flow *(omit if not applicable)*
- WebSocket connection, room scoping (e.g., \`conversation:<id>\`, \`user:<id>\`), and emit/broadcast flow.

##### 1.4 Flow Diagram
- Include a valid Mermaid \`sequenceDiagram\` inside a fenced \`\`\`mermaid code block showing the end-to-end interaction across components (e.g., \`Webpage\`, \`Auth\`, \`Service\`, \`WebSocket\`, \`Database\`). Use clean participant aliases (e.g., \`participant W as Webpage\`), and ensure every message line strictly follows \`ActorA->>ActorB: label\` or \`ActorA-->>ActorB: label\` (always include target actor and \`:\`, no special characters in actor IDs).

#### 2. Planned Canvas Changes

##### 2.1 Reuse & Updates
- Exact existing node IDs/labels/test cases to reuse or modify.

##### 2.2 Web Pages & Linked Frontend Artifacts
- Cleanly grouped Next.js UI page routes ONLY (e.g., Public \`/\`, \`/login\`, \`/register\` vs. Private \`/dashboard\`) and shared layouts/nav. NEVER list \`/api/*\` routes (like \`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/callback\`, \`/api/auth/signout\`) as Web Pages.
- For each page where UI/interactivity is relevant (including auth/onboarding pages like \`/login\` or \`/signup\` when the design calls for custom controls or actions), consider and list the needed interactable UI components (\`componentBindings[]\` such as inputs, buttons, forms, cards, tables, and/or Studio v2 layout in \`WebpageStudioWorkspace\`) alongside \`localHooks\` (\`useState\`/\`useReducer\`/etc. for single-page form inputs, toggles, drafts, refs), \`TypesNode\` DTOs/enums, \`StateStoreNode\` (ONLY for shared cross-page/layout/multi-section state) / \`BrowserStorageNode\`, \`HooksNode\` (shared hooks), and \`actions[]\` (\`actionSteps[]\`).

##### 2.3 Data & Services
- Database tables and backend application/domain services/endpoints ONLY (protected via \`requireAuth\` + \`auth_verify\`). NEVER list custom \`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/signup\`, \`/api/auth/signout\`, or \`/api/auth/callback\` endpoints — Better Auth's auto-generated \`/api/auth/[...all]\` route handles them.

##### 2.4 WebSocket & Wiring *(omit if not applicable)*
- WebSocket node, client/server events, and high-level wiring in plain terms (do NOT dump raw internal handle templates like \`events-<actId>\` or \`ws-listen-in-wsl-...\`).

#### 3. Verification Criteria
- Concrete, testable checks covering auth/guards, core features, and realtime/edge cases.

#### 4. Feature Implementation Roadmap
List ordered vertical end-to-end feature slices (each item implements 1 complete feature from Auth/UI -> Realtime/Integrations -> Backend Endpoint/DB -> Wiring before moving to the next; NEVER group by horizontal layer like "all tables" or "all endpoints"):
- [ ] **Feature 1: <Short Feature Name>** — <Auth (if needed) -> TypesNode/StateStore/Hooks (if needed) -> WebApp/WebPage route, sections, interactable UI components/bindings, actions/actionSteps & Studio UI (as needed) -> WebSocket/realtime (if needed) -> Entity & specific Service endpoint(s)/pipelineSteps -> db_ref & wiring>
- [ ] **Feature 2: <Short Feature Name>** — <only include additional items if the design has multiple distinct features>

Keep each bullet concise (1–2 lines) and readable. End with a blank line followed by:
"Reply **approve** to implement this design (1 feature end-to-end at a time), or tell me what to adjust."`,
    );

    const recentMsgs = sanitizeMessages(state.messages.slice(-8));
    const cleanDesignContent = (raw: BaseMessage | undefined): string =>
      stripInlineThinkTags(extractTextContent(raw))
        .replace(/<!--\s*MINI_DESIGN_CARD\s*-->/g, "")
        .trim();

    let response = await invokeTextOnlyLLM(
      plannerLlm,
      [designPrompt, ...recentMsgs],
      config,
    );
    let content = cleanDesignContent(response);
    if (!content) {
      let fallbackLlm: SupportedChatModel = routerLlm;
      try {
        fallbackLlm = createChatModel({
          role: "planner",
          temperature: 0,
          streaming: false,
          thinkingEnabled: false,
          llmOverride,
        });
      } catch {
        fallbackLlm = routerLlm;
      }
      const compactPrompt = new HumanMessage(
        `Draft a concise Markdown system design for this request:\nFunctional: ${req.functional.join("; ") || "none"}\nNon-Functional: ${req.nonFunctional.join("; ") || "none"}\nAssumptions: ${req.assumptions.join("; ") || "none"}\n\nInclude Auth & Access, API & Data Flow, Planned Canvas Changes (Web Pages, PostgreSQL Data & TypeScript Services, Realtime/WebSocket if needed), and Verification Criteria. End with: "Reply **approve** to implement this design, or tell me what to adjust."`,
      );
      response = await invokeTextOnlyLLM(
        fallbackLlm,
        [designPrompt, compactPrompt],
        config,
      );
      content = cleanDesignContent(response);
    }
    if (!content) {
      throw new Error(
        "Design Planner returned an empty response from the model. Please retry or check your model configuration.",
      );
    }
    const implementationPlan: ImplementationPlanState = {
      content,
      status: "proposed",
    };

    await persistPlan(state, "proposed", content, activePhase);

    return {
      messages: [new AIMessage(`<!-- MINI_DESIGN_CARD -->\n${content}`)],
      implementationPlan,
    };
  };

  const approveMiniDesign = async (
    state: typeof GraphAnnotation.State,
    config?: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const lastHuman = [...state.messages].reverse().find((m) => m.type === "human");
    const approvalText = extractTextContent(lastHuman);
    const hasExtraApprovalNotes =
      Boolean(approvalText) &&
      approvalText.split(/\s+/).length > 3 &&
      !/^(?:please\s+)?(?:approve|proceed|go ahead|looks good|sounds good|build it|let'?s do it)[!.\s]*$/i.test(
        approvalText,
      );

    const baseContent = plan.content.trim();
    const withRoadmap = await ensureFeatureRoadmapInPlan({
      planContent: baseContent,
      llm: routerLlm,
      config,
    });
    const updatedContent = hasExtraApprovalNotes
      ? `${withRoadmap}\n\n#### Approval Notes\n- ${approvalText}`
      : withRoadmap;
    const approved: ImplementationPlanState = {
      content: updatedContent,
      status: "approved",
    };
    await persistPlan(state, "approved", updatedContent, activePhase);

    const updatedRequirements: RequirementsState | undefined = hasExtraApprovalNotes
      ? {
          ...req,
          nonFunctional: dedupeTrimmed([...req.nonFunctional, approvalText]),
        }
      : undefined;
    if (updatedRequirements) {
      await persistRequirements(state, updatedRequirements, activePhase);
    }

    return {
      ...(updatedRequirements ? { requirements: updatedRequirements } : {}),
      implementationPlan: approved,
      activeSpecialistTask: null,
      specialistQueue: [],
      architectAction: "idle" as const,
      architectDispatchCount: 0,
      completedSpecialistSteps: [],
      verifyRetries: 0,
      lastVerifyToolCallCount: state.toolCallCount ?? 0,
      verificationResult: {
        passed: false,
        canRetry: false,
        missingItems: [],
        auditWarnings: [],
        summary: "",
      },
    };
  };

  return {
    miniClarifyAgent,
    miniDesignAgent,
    approveMiniDesign,
  };
}
