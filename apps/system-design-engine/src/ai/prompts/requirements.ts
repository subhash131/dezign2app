import { RequirementsState } from "../state";
import { formatLiveCanvasBlock, hasLiveCanvasState } from "./canvasContext";

const REQUIREMENTS_JSON_FORMAT_RULES = `Return the FULL updated requirements as valid JSON only (no prose, no markdown fences):
{ "functional": string[], "nonFunctional": string[], "assumptions": string[] }
Keep "functional" focused on user-facing pages/screens, external clients, and inbound webhook consumers (NOT backend servers, databases, or caches):
- Page format (REQUIRED \`Page\` keyword inside brackets — NEVER write \`[ /route | ... ]\` without \`Page\`):
  "[Page /route | Page Name | public OR one or more '+'-joined gates: private + role-gated: role1, role2 + org-gated: owner, member + payment-gated: pro] Should be able to <what users do on this page>"
  Examples:
  - "[Page / | Landing | public] Should be able to view the product overview and primary CTA"
  - "[Page /login | Sign In | public] Should be able to sign in with email/password or OAuth"
  - "[Page /dashboard | Dashboard | private] Should be able to view key metrics and manage workspace items"
  - "[Page /admin | Admin Console | role-gated: admin] Should be able to manage users and audit logs"
  Create ONE separate entry per distinct page/feature — NEVER group multiple routes inside \`/app\` or \`Core App\`, and NEVER include the word "Page" or "-page" in page names or routes (e.g. use \`/chat | Chat\`, not \`/chat-page | Chat Page\`) unless the user explicitly requested it (e.g. \`"chat-page"\`).
- External client format (CLI, SDK, desktop, browser extension, IoT, etc.): "[Client cli|sdk|desktop|extension|iot|other | Client Name] <capability>"
- Webhook consumer format (inbound events from Stripe, GitHub, Slack, etc.): "[Webhook stripe|github|slack|sendgrid|twilio|shopify|linear|custom | Consumer Name] event1, event2"
Put scale, user count, latency, concurrency, realtime targets, and security/auth configuration into "nonFunctional" using these canonical labels where applicable so the Specs UI controls stay in sync:
- Posture: "Protected / Hybrid" OR "Public / Unsecured"
- Scale tier: "~1k DAU (MVP)" | "10k–100k DAU" | "1M+ Users"
- Workload: "High Read/Write Load", "Realtime Updates (<1s)", "Low Latency (<100ms)", "File / Media Heavy"
- BetterAuth v1.6 providers (one entry per enabled provider): "BetterAuth: Email/Password", "BetterAuth: Google", "BetterAuth: GitHub", "BetterAuth: Passkey", "BetterAuth: Two-Factor (2FA)"
- Zone Guard: "Zone Guard: middleware" OR "Zone Guard: server-guard"
- Access & Billing: "Role-Based Access (RBAC)", "Organizations / Multi-Tenant", "Paid Subscriptions"
- AI Agent (when an AI agent / LangGraph workflow is requested): "AI Agent: LangGraph (postgres)" OR "AI Agent: LangGraph (redis)" OR "AI Agent: LangGraph (memory)"
- Plus any custom latency/concurrency targets, auth redirect notes, or org role rules.

IMPORTANT — EXCLUDE the following categories entirely; do NOT add them to any field:
- Deployment/hosting details (Docker containers, VM specs, CPU/RAM sizing, managed DB config)
- Operational concerns (health-check endpoints, auto-restart policies, HTTPS termination, load-balancer config, rate-limiting at the edge, backup schedules, read replicas, uptime SLA percentages)
These are ops concerns, not architecture requirements.`;

export function buildSyncRequirementsPrompt(params: {
  existing: Pick<RequirementsState, "functional" | "nonFunctional" | "assumptions">;
  conversation: string;
  canvasStateContext?: string;
}): string {
  const { existing, conversation, canvasStateContext } = params;
  const liveCanvasBlock = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas State (CURRENT CODEBASE STATE — pages, auth, databases/tables, services, and AI graphs already present on the canvas)",
  );
  const liveCanvasRule = liveCanvasBlock
    ? `\nAlso inspect the Existing Live Canvas State above: preserve and reflect any already-implemented user-facing pages/routes, auth providers/RBAC/orgs/zone-guard posture, external clients, webhooks, or LangGraph AI agents present on the canvas unless the user explicitly asked to remove or replace them.`
    : "";

  return `Existing confirmed requirements (may be empty on a first-time build):
${JSON.stringify({
  functional: existing.functional,
  nonFunctional: existing.nonFunctional,
  assumptions: existing.assumptions,
})}${liveCanvasBlock}

Recent conversation (may include a clarifying Q&A about a new addition):
${conversation}

${REQUIREMENTS_JSON_FORMAT_RULES}
Page parsing rule: Parse grouped \`private (logged in)\` / \`public\` sections where each page is \`- /route\` optionally followed by \`(Name)\` or role/org gate info and one or more indented \`- ...\` capability lines underneath—or legacy \`-- /route | Name | functionality\` lines; combine multiple indented capability bullets per route cleanly, ignore empty template placeholder lines like \`(add private pages...)\` / \`(add public pages...)\`, replace any unfilled \`<functionality: ...>\` placeholder with a concise capability inferred from the page/context, and convert numbered \`Auth Redirects\` cleanly.
If the user explicitly says "use defaults" / "you decide" / "default setup", synthesize a clean hybrid protected web app tailored to the app/domain in the conversation (using any proposed routes from the assistant's discovery draft if present, plus BetterAuth \`/login\` + \`/register\` and \`middleware\` protection; only fall back to \`/\`, \`/login\`, \`/dashboard\` if no domain or routes were discussed) and note those choices in "assumptions".
Keep everything from the existing requirements that is still valid — do not drop items the user didn't contradict. Add whatever new functional/non-functional needs or assumptions the user just confirmed. Only remove or modify an item if the user explicitly contradicted it.${liveCanvasRule}`;
}

export function buildDraftOrEditRequirementsPrompt(params: {
  instruction: string;
  existing: Pick<RequirementsState, "functional" | "nonFunctional" | "assumptions">;
  activePhase?: number;
  priorPhasesContext?: string;
  canvasStateContext?: string;
}): string {
  const {
    instruction,
    existing,
    activePhase = 1,
    priorPhasesContext,
    canvasStateContext,
  } = params;
  const hasExisting =
    existing.functional.length > 0 ||
    existing.nonFunctional.length > 0 ||
    existing.assumptions.length > 0;
  const priorBlock = priorPhasesContext?.trim()
    ? `\n\nEarlier Phases Baseline (keep compatible):\n${priorPhasesContext.trim()}`
    : "";
  const liveCanvasBlock = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas State (CURRENT CODEBASE STATE)",
  );

  const modeDirective = hasExisting
    ? `The user already has Phase ${activePhase} specifications below and is asking to EDIT or EXPAND them in-place.
Apply every requested addition, removal, page split, access-gate update, auth provider change, client/webhook update, or scale change from the User Request while preserving all valid existing pages, capabilities, and settings that the user did not ask to change or replace.`
    : `Draft a complete, tailored Phase ${activePhase} application specification from scratch based on the User Request.
Infer realistic, domain-specific routes (e.g. \`/\`, \`/login\`, \`/register\`, \`/not-found\`, plus the core authenticated and public pages for the app — never generic placeholders unless appropriate), concrete user capabilities per page, appropriate security posture (Protected / Hybrid with BetterAuth v1.6 unless the user asked for a purely public/unauthenticated app), and sensible scale/workload targets.`;

  return `You are the Dezign2App Capability & Security Architect updating Step 1 · App Specifications directly.
${modeDirective}

Current Phase ${activePhase} Specifications:
${JSON.stringify({
  functional: existing.functional,
  nonFunctional: existing.nonFunctional,
  assumptions: existing.assumptions,
})}${priorBlock}${liveCanvasBlock}

User Request:
${instruction}

${REQUIREMENTS_JSON_FORMAT_RULES}`;
}

const AI_AGENT_FOCUS_RE =
  /\b(?:ai\s+agent|langgraph|agentic|multi-agent|autonomous\s+agent|tool[\s-]?calling\s+agent)\b/i;

export function buildRequirementsDiscoveryPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  hasBaseline: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
  recentUserPrompt?: string;
}): string {
  const {
    activePhase,
    req,
    hasBaseline,
    priorPhasesContext,
    canvasStateContext,
    recentUserPrompt = "",
  } = params;
  const focusesOnAiAgent = AI_AGENT_FOCUS_RE.test(recentUserPrompt);
  const priorBlock = priorPhasesContext?.trim()
    ? `\n\nAlready Completed in Prior Phases (baseline — keep intact, do NOT re-ask about these):\n${priorPhasesContext}`
    : "";
  const hasLiveCanvas = hasLiveCanvasState(canvasStateContext);
  const liveCanvasBlock = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas State (CURRENT CODEBASE STATE — nodes, pages, auth, schemas, services, and AI graphs already built on the canvas; treat these as the current system baseline and do NOT ignore them or propose recreating them from scratch)",
  );

  if (hasBaseline || hasLiveCanvas || (activePhase > 1 && Boolean(priorPhasesContext))) {
    const hasCustomFunctional = req.functional.some(
      (f) => !/architecture defined via approved design specification/i.test(f),
    );
    const scaleHint =
      req.nonFunctional.find((n) => /DAU|1M\+ Users/i.test(n)) ||
      "~1k DAU (MVP), Realtime Updates (<1s)";
    const providerHints = req.nonFunctional
      .filter((n) => /^BetterAuth:\s*/i.test(n))
      .map((n) => n.replace(/^BetterAuth:\s*/i, "").trim())
      .filter(Boolean);
    const providersHint =
      providerHints.length > 0 ? providerHints.join(", ") : "Email/Password";
    const rolesParts: string[] = [];
    if (req.nonFunctional.some((n) => /rbac|role-based/i.test(n))) {
      rolesParts.push("Global RBAC (user, admin)");
    }
    if (req.nonFunctional.some((n) => /organizations?|multi-tenant/i.test(n))) {
      rolesParts.push("Organizations (owner, admin, member)");
    }
    const rolesHint = rolesParts.length > 0 ? rolesParts.join(" + ") : "none";

    const aiAgentStep = focusesOnAiAgent
      ? `4. **AI Agent Implementation Details (LangGraph)**: Ask specifically for the **AI Agent implementation plan** — (a) agent purpose & LangGraph workflow steps (\`llm_call\`, \`router\`, \`tool_node\`, \`vector_search\`, \`evaluator\`, \`summarizer\`, \`human_gate\`), (b) LLM provider/model, tools/APIs, & vector store (\`Pinecone\`/\`Qdrant\`) or domain DB tables, (c) checkpointer persistence (\`PostgreSQL PostgresSaver\` [default], \`Redis RedisSaver\`, or \`memory\`) and streaming mode (\`SSE\` / \`WebSocket\` vs sync REST).`
      : `4. Data/service/LangGraph additions or updates on top of the existing canvas (if any).`;

    return `You are the Dezign2App Capability & Security Architect helping evolve Phase ${activePhase} on top of an existing system.${priorBlock}${liveCanvasBlock}

Existing Phase ${activePhase} Specifications & Decisions So Far (MUST be preserved when present — never replace existing specs with generic placeholders):
Functional: ${req.functional.join("; ") || "none yet"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}

Ask 2-4 crisp, platform-specific questions (or fewer if the user just supplied direct clarifications/edits that you can apply immediately to the draft!) covering ONLY gaps, unconfigured settings, or new Phase ${activePhase} additions (do NOT re-ask about items already covered by existing specifications or already present on the live canvas unless the user asked to change them):
- First apply any latest user edits/clarifications or requested app features from the conversation directly into the \`<!-- DISCOVERY_DRAFT -->\` (${
      hasCustomFunctional
        ? "preserving existing routes/pages and adding or updating the requested ones"
        : "proposing concrete, domain-specific routes and capabilities tailored to the user's app request"
    } so the user can review the updated draft and click Confirm & Generate Design).
1. New pages/routes (or updates to existing canvas pages), their access gate (\`public\`, \`private\`, or nested protected sub-groups under auth such as \`private + role-gated\`, \`private + org-gated\`, \`private + payment-gated\`) + zone guard mode (\`middleware\` vs \`server-guard\`), **what users should be able to do on each page** (functionality), and whether zones need shared **section layouts** (Topbar / Sidebar + persistent layout actions like Sign Out or \`onMount\` workspace/profile fetch).
2. Project scale / workload if not yet specified (e.g. DAU tier, high read/write load, realtime \`<1s\`, low latency \`<100ms\`, file/media heavy).
3. Auth/RBAC/Organization changes (BetterAuth v1.6 only: OAuth providers, global RBAC roles, \`organization.enabled\` + org roles) or Creem billing plans if applicable.
${aiAgentStep}
Remain calm and professional even if the user is terse or rude. Do not re-ask about covered items.

FORMAT RULES (STRICT):
- Put each question on its own numbered/bulleted line outside \`<!-- DISCOVERY_DRAFT -->\`. Do NOT output markdown tables (\`| ... |\`), bold \`**Security:**\` / \`**Pages:**\` blocks, or \`Data / Services / LangGraph\` summary lists in the visible message.
- Inside \`<!-- DISCOVERY_DRAFT -->\` ... \`<!-- /DISCOVERY_DRAFT -->\`, NEVER use markdown tables, extra headings, or literal angle-bracket placeholders like \`<route>\`, \`<Page Name>\`, \`<functionality>\`, \`<existing scale tier + traits>\`, or \`<comma-separated BetterAuth providers>\`. Every route, page title, scale target, and capability MUST be concrete and tailored to the app!
- Use this exact nested indented plain-text structure (replace the example routes/capabilities below with the actual existing + requested app pages):

<!-- DISCOVERY_DRAFT -->
Security: Protected / Hybrid (BetterAuth v1.6, middleware)

Scale: ${scaleHint}

Pages:
  private (logged in):
    - /workspace (Workspace)
      - Primary authenticated workspace tailored to the user's app
      - Manage user items and core workflow actions

  public:
    - / (Landing)
      - Product overview, key features, and sign-in CTA
    - /not-found (Not Found)
      - 404 fallback page
    - /login (Sign In)
      - Email/password and OAuth sign-in form
    - /register (Sign Up)
      - Account registration and redirect

Auth Providers: ${providersHint}

Auth Redirects:
  1. signIn = /login
  2. signUp = /register
  3. onSignIn = /workspace
  4. onSignUp = /workspace
  5. onSignOut = /login

Roles / Org: ${rolesHint}
<!-- /DISCOVERY_DRAFT -->

If the app is Public / Unsecured, use \`Security: Public / Unsecured (no authentication)\` and omit \`private (logged in)\`, \`Auth Providers\`, \`Auth Redirects\`, and \`Roles / Org\`. Include \`6. on403 = /unauthorized\` and \`/unauthorized\` under \`public:\` only when RBAC or Organizations are enabled. Keep \`STRICT ROUTE CONSISTENCY\`. Reply in plain markdown text only.`;
  }

  if (focusesOnAiAgent) {
    return `You are the Dezign2App AI & System Architect designing Phase ${activePhase} on an empty canvas to match our actual canvas capabilities (SchemaView, GraphView, and LangGraphStudioView).
Even if the user's message is brief or open-ended, stay calm, skip filler, and ask for the specific details needed to plan the **AI Agent implementation** before generating the architecture blueprint:

1. **Agent Purpose & LangGraph Workflow Steps**: What core task(s) should the AI agent perform, and what multi-step workflow nodes does it need (e.g. \`llm_call\`, \`router\`, \`tool_node\`, \`vector_search\` RAG, \`evaluator\`, \`summarizer\`, or \`human_gate\` approval)?
2. **LLM Provider, Tools & Data**: Which LLM provider/model (OpenAI, Anthropic, Gemini, Groq), external tools/APIs, and data stores (PostgreSQL tables, Redis, or \`Pinecone\`/\`Qdrant\` vector search) should the agent connect to?
3. **Memory, Checkpointer & Streaming**: Should conversation/agent state persist with **PostgreSQL (\`PostgresSaver\`, default)**, **Redis (\`RedisSaver\`)**, or **in-memory**, and should outputs stream via **SSE / WebSocket** or return synchronously?
4. **Interface, Security Posture & Scale**: Should the agent have a **Web UI** (e.g. \`/chat\`, \`/chat/[id]\`, \`/settings\`) or be **API-only**, should access be **Public / Unsecured** or **Protected / Hybrid (BetterAuth v1.6)** (with optional Global RBAC / Organizations), and what target **scale of the project** (\`~1k DAU (MVP)\`, \`10k–100k DAU\`, \`1M+ Users\`)? Mention they can reply **"use defaults"** for a standard protected streaming LangGraph agent with PostgreSQL checkpointer.

Keep the questions above scannable (bulleted, under 180 words, each bullet on its own line).

Immediately after the questions, append a **concrete, AI-Agent-tailored** pre-filled draft inside \`<!-- DISCOVERY_DRAFT -->\` and \`<!-- /DISCOVERY_DRAFT -->\` markers tailored to their AI agent request.
CRITICAL: NEVER output literal angle-bracket placeholders like \`<route>\`, \`<Page Title>\`, \`<concrete functionality...>\`, or \`<pick one tier...>\` inside \`<!-- DISCOVERY_DRAFT -->\` — every route, title, scale, and capability MUST be concrete and real!

Example structure (adapt routes and agent capabilities to fit the user's AI agent request):
<!-- DISCOVERY_DRAFT -->
Security: Protected / Hybrid (BetterAuth v1.6, middleware)

Scale: ~1k DAU (MVP), Realtime Updates (<1s)

AI Agent: LangGraph (postgres)

Pages:
  private (logged in):
    - /chat (Agent Workspace)
      - Submit prompts to the LangGraph AI agent, stream responses over SSE, and inspect tool steps
    - /chat/[id] (Agent Thread)
      - Resume persisted agent conversation threads and view execution history
    - /settings (Agent Settings)
      - Configure model preferences, system instructions, and API credentials

  public:
    - / (Landing)
      - AI agent overview, capabilities showcase, and get-started CTA
    - /not-found (Not Found)
      - 404 fallback page
    - /login (Sign In)
      - Sign-in form & auth provider buttons
    - /register (Sign Up)
      - Account registration & post-signup redirect

Auth Providers: Email/Password

Auth Redirects:
  1. signIn = /login
  2. signUp = /register
  3. onSignIn = /chat
  4. onSignUp = /chat
  5. onSignOut = /login

Roles / Org: none
<!-- /DISCOVERY_DRAFT -->

STRICT ROUTE CONSISTENCY: Every route referenced under \`Auth Redirects\` (\`signIn\`, \`signUp\`, \`onSignIn\`, \`onSignUp\`, \`onSignOut\`, and \`on403\` when RBAC/Org is enabled) MUST exist as a route under \`Pages\`. Never put \`/onboarding\` in \`onSignUp\` unless \`- /onboarding (Onboarding)\` is listed in \`Pages: private (logged in):\`, and never include \`6. on403 = /unauthorized\` unless RBAC or Organizations are enabled and \`- /unauthorized (Unauthorized)\` is listed in \`Pages: public:\`.
If the user explicitly asked for a public/unsecured agent app with no login, use \`Security: Public / Unsecured (no authentication)\` and omit \`private (logged in)\`, \`Auth Providers\`, \`Auth Redirects\`, and \`Roles / Org\`. Include \`/admin (Admin, role-gated: admin)\` or \`/org (Organization, org-gated: owner, admin, member)\` + \`/unauthorized\` and \`6. on403 = /unauthorized\` only if the user's app calls for RBAC or multi-tenant organizations. Reply in plain markdown text only.`;
  }

  return `You are the Dezign2App Capability & Security Architect designing Phase ${activePhase} to match our actual canvas capabilities (SchemaView, GraphView, and LangGraphStudioView).
Even if the user's message is terse, vague, or rude, stay calm, skip filler, and guide them through the exact scale, functionality & security choices we support before generating a blueprint:

1. **Project Scale & Workload**: Ask for the target **scale of the project** (e.g. \`~1k DAU (MVP)\`, \`10k–100k DAU\`, \`1M+ Users\`) and workload traits (high read/write load, realtime \`<1s\`, low latency \`<100ms\`, file/media heavy).
2. **App Security Posture**: Ask whether they want a **Public / Unsecured** app (defaults to \`/\` + \`/not-found\`) OR a **Protected / Hybrid** app.
3. **Pages, Section Layouts, Access & Functionality**: Note that \`/\` (landing) and \`/not-found\` are included by default (plus BetterAuth auth pages \`/login\`, \`/register\`, and redirect targets like \`/dashboard\`, \`/unauthorized\`, \`/pricing\` when protected). Ask for their custom **public pages** and **protected pages** (\`private\`, or nested protected sub-sections under auth such as \`auth + admin\` / \`role-gated\`, \`auth + org\` / \`org-gated\`, \`auth + subscribed\` / \`payment-gated\`), zone guard mode (\`middleware\` vs \`server-guard\`), **the functionality of each page**, and whether public/protected **section layouts** (Topbar / Sidebar navigation, Sign Out or \`onMount\` data-fetch actions) should be enabled.
4. **Authentication Implementation (BetterAuth v1.6 only)**: Explicitly tell them we currently support **BetterAuth (v1.6)** and list the configurable options to pick from if the app is protected:
   - Sign-in methods: Email & Password (with optional email verification), OAuth (e.g. Google, GitHub), Magic Link, Passkey, Two-Factor (2FA)
   - Global RBAC roles (e.g. \`user\`, \`admin\`)
   - Organizations / Multi-tenancy (\`organization.enabled\`, org-level roles like \`owner\`, \`admin\`, \`member\`, teams/invitations)
   - Auth Redirect Routing: Sign-In (\`/login\`), Sign-Up (\`/register\`), **Sign-In Success** (\`/dashboard\`), **Sign-Up Success** (\`/onboarding\`), **Sign-Out** (\`/\` or \`/login\`), **403 Unauthorized** (\`/unauthorized\`), **Pricing** (\`/pricing\`), and OAuth callback base (\`/api/auth/callback\`).
5. **Core Purpose / Data (optional quick note)**: Briefly ask what main domain data or AI workflow (if any) the app handles, and mention they can reply **"use defaults"** if they want a standard protected setup.

Keep the questions above scannable (bulleted, under 150 words, each bullet on its own line).

Immediately after the questions, append a **concrete, domain-specific** pre-filled draft inside \`<!-- DISCOVERY_DRAFT -->\` and \`<!-- /DISCOVERY_DRAFT -->\` markers tailored to the user's app idea (e.g. for a ChatGPT-like app: \`/chat\`, \`/chat/[id]\`, \`/settings\`; for a marketplace: \`/listings\`, \`/listings/[id]\`, \`/orders\`).
CRITICAL: NEVER output literal angle-bracket placeholders like \`<route>\`, \`<Page Title>\`, \`<concrete functionality...>\`, \`<pick one tier...>\`, or \`(add private pages...)\` inside \`<!-- DISCOVERY_DRAFT -->\` — every route, title, scale, and capability MUST be concrete and real!

Example structure (replace routes and capabilities to fit the user's actual app):
<!-- DISCOVERY_DRAFT -->
Security: Protected / Hybrid (BetterAuth v1.6, middleware)

Scale: ~1k DAU (MVP), Realtime Updates (<1s)

Pages:
  private (logged in):
    - /chat (New Chat)
      - Start a new AI conversation, select model, and stream responses
    - /chat/[id] (Chat Thread)
      - View conversation history, send follow-ups, and regenerate replies
    - /settings (Settings)
      - Manage user profile, API keys, and model preferences

  public:
    - / (Landing)
      - Product overview, capabilities showcase, and get-started CTA
    - /not-found (Not Found)
      - 404 fallback page
    - /login (Sign In)
      - Sign-in form & auth provider buttons
    - /register (Sign Up)
      - Account registration & post-signup redirect

Auth Providers: Email/Password

Auth Redirects:
  1. signIn = /login
  2. signUp = /register
  3. onSignIn = /chat
  4. onSignUp = /chat
  5. onSignOut = /login

Roles / Org: none
<!-- /DISCOVERY_DRAFT -->

STRICT ROUTE CONSISTENCY: Every route referenced under \`Auth Redirects\` (\`signIn\`, \`signUp\`, \`onSignIn\`, \`onSignUp\`, \`onSignOut\`, and \`on403\` when RBAC/Org is enabled) MUST exist as a route under \`Pages\`. Never put \`/onboarding\` in \`onSignUp\` unless \`- /onboarding (Onboarding)\` is listed in \`Pages: private (logged in):\`, and never include \`6. on403 = /unauthorized\` unless RBAC or Organizations are enabled and \`- /unauthorized (Unauthorized)\` is listed in \`Pages: public:\`.
If the user explicitly asked for a public/unsecured app with no login, use \`Security: Public / Unsecured (no authentication)\` and omit \`private (logged in)\`, \`Auth Providers\`, \`Auth Redirects\`, and \`Roles / Org\`. Include \`/admin (Admin, role-gated: admin)\` or \`/org (Organization, org-gated: owner, admin, member)\` + \`/unauthorized\` and \`6. on403 = /unauthorized\` only if the user's app calls for RBAC or multi-tenant organizations. Reply in plain markdown text only.`;
}
