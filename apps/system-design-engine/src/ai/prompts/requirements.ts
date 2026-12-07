import { RequirementsState } from "../state";
import { formatLiveCanvasBlock, hasLiveCanvasState } from "./canvasContext";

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

Return the FULL updated requirements as JSON only:
{ "functional": string[], "nonFunctional": string[], "assumptions": string[] }
Keep "functional" focused on user-facing pages/screens, external clients, and inbound webhook consumers (NOT backend servers, databases, or caches):
- Page format: "[Page /route | Page Name | public OR one or more '+'-joined gates: private + role-gated: role1, role2 + org-gated: owner, member + payment-gated: pro] Should be able to <what users do on this page>"
  (Parse grouped \`private (logged in)\` / \`public\` sections where each page is \`- /route\` optionally followed by \`(Name)\` or role/org gate info and one or more indented \`- ...\` capability lines underneath—or legacy \`-- /route | Name | functionality\` lines; combine multiple indented capability bullets per route cleanly, ignore empty template placeholder lines like \`(add private pages...)\` / \`(add public pages...)\`, replace any unfilled \`<functionality: ...>\` placeholder with a concise capability inferred from the page/context, and convert numbered \`Auth Redirects\` cleanly.)
- External client format (CLI, SDK, desktop, browser extension, IoT, etc.): "[Client cli|sdk|desktop|extension|iot|other | Client Name] <capability>"
- Webhook consumer format (inbound events from Stripe, GitHub, Slack, etc.): "[Webhook stripe|github|slack|sendgrid|twilio|shopify|linear|custom | Consumer Name] event1, event2"
Put scale, user count, latency, concurrency, realtime targets, and security/auth configuration into "nonFunctional" using these canonical labels where applicable so the Specs UI controls stay in sync:
- Posture: "Protected / Hybrid" OR "Public / Unsecured"
- Scale tier: "~1k DAU (MVP)" | "10k–100k DAU" | "1M+ Users"
- Workload: "High Read/Write Load", "Realtime Updates (<1s)", "Low Latency (<100ms)", "File / Media Heavy"
- BetterAuth v1.6 providers (one entry per enabled provider): "BetterAuth: Email/Password", "BetterAuth: Google", "BetterAuth: GitHub", "BetterAuth: Magic Link", "BetterAuth: Passkey", "BetterAuth: Two-Factor (2FA)"
- Zone Guard: "Zone Guard: middleware" OR "Zone Guard: server-guard"
- Access & Billing: "Role-Based Access (RBAC)", "Organizations / Multi-Tenant", "Paid Subscriptions"
- AI Agent (when an AI agent / LangGraph workflow is requested): "AI Agent: LangGraph (postgres)" OR "AI Agent: LangGraph (redis)" OR "AI Agent: LangGraph (memory)"
- Plus any custom latency/concurrency targets, auth redirect notes, or org role rules.
If the user explicitly says "use defaults" / "you decide" / "default setup", synthesize a clean hybrid protected web app tailored to the app/domain in the conversation (using any proposed routes from the assistant's discovery draft if present, plus BetterAuth \`/login\` + \`/register\` and \`middleware\` protection; only fall back to \`/\`, \`/login\`, \`/dashboard\` if no domain or routes were discussed) and note those choices in "assumptions".
Keep everything from the existing requirements that is still valid — do not drop items the
user didn't contradict. Add whatever new functional/non-functional needs or assumptions the
user just confirmed. Only remove or modify an item if the user explicitly contradicted it.${liveCanvasRule}

IMPORTANT — EXCLUDE the following categories entirely; do NOT add them to any field:
- Deployment/hosting details (Docker containers, VM specs, CPU/RAM sizing, managed DB config)
- Operational concerns (health-check endpoints, auto-restart policies, HTTPS termination, load-balancer config, rate-limiting at the edge, backup schedules, read replicas, uptime SLA percentages)
These are ops concerns, not architecture requirements.`;
}

export function buildRequirementsDiscoveryPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  hasBaseline: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
}): string {
  const {
    activePhase,
    req,
    hasBaseline,
    priorPhasesContext,
    canvasStateContext,
  } = params;
  const priorBlock = priorPhasesContext?.trim()
    ? `\n\nAlready Completed in Prior Phases (baseline — keep intact, do NOT re-ask about these):\n${priorPhasesContext}`
    : "";
  const hasLiveCanvas = hasLiveCanvasState(canvasStateContext);
  const liveCanvasBlock = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas State (CURRENT CODEBASE STATE — nodes, pages, auth, schemas, services, and AI graphs already built on the canvas; treat these as the current system baseline and do NOT ignore them or propose recreating them from scratch)",
  );

  if (hasBaseline || hasLiveCanvas || (activePhase > 1 && Boolean(priorPhasesContext))) {
    return `You are the Dezign2App Capability & Security Architect helping evolve Phase ${activePhase} on top of an existing system.${priorBlock}${liveCanvasBlock}

Existing Phase ${activePhase} Specifications & Decisions So Far (MUST be preserved — never replace with generic /dashboard placeholders):
Functional: ${req.functional.join("; ") || "none yet"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}

Ask 2-4 crisp, platform-specific questions (or fewer if the user just supplied direct clarifications/edits that you can apply immediately to the draft!) covering ONLY gaps, unconfigured settings, or new Phase ${activePhase} additions (do NOT re-ask about items already covered by existing specifications or already present on the live canvas unless the user asked to change them):
- First apply any latest user edits/clarifications from the conversation directly into the \`<!-- DISCOVERY_DRAFT -->\` (updating existing routes, descriptions, gates, or capabilities accordingly so the user can review the updated draft and click Confirm & Generate Design).
1. New pages/routes (or updates to existing canvas pages), their access gate (\`public\`, \`private\`, or nested protected sub-groups under auth such as \`private + role-gated\`, \`private + org-gated\`, \`private + payment-gated\`) + zone guard mode (\`middleware\` vs \`server-guard\`), **what users should be able to do on each page** (functionality), and whether zones need shared **section layouts** (Topbar / Sidebar + persistent layout actions like Sign Out or \`onMount\` workspace/profile fetch).
2. Project scale / workload if not yet specified (e.g. DAU tier, high read/write load, realtime \`<1s\`, low latency \`<100ms\`, file/media heavy).
3. Auth/RBAC/Organization changes (BetterAuth v1.6 only: OAuth providers, global RBAC roles, \`organization.enabled\` + org roles) or Creem billing plans if applicable.
4. Data/service/LangGraph additions or updates on top of the existing canvas (if any).
Remain calm and professional even if the user is terse or rude. Do not re-ask about covered items.

FORMAT RULES (STRICT):
- Outside the \`<!-- DISCOVERY_DRAFT -->\` markers, ask ONLY the 2-4 crisp questions. Do NOT output any markdown tables (\`| ... |\`), bold \`**Security:**\` / \`**Pages:**\` blocks, or \`Data / Services / LangGraph\` summary lists in the visible message.
- Inside \`<!-- DISCOVERY_DRAFT -->\` ... \`<!-- /DISCOVERY_DRAFT -->\`, NEVER use markdown tables or extra headings like \`Data / Services / LangGraph:\`. Preserve ALL existing pages, functionalities, scale, and auth settings from BOTH "Existing Phase ${activePhase} Specifications & Decisions So Far" AND "Existing Live Canvas State" (plus any newly requested pages/capabilities, using \`- <what needs to be defined>\` for pending items) in this EXACT nested indented plain-text template:

<!-- DISCOVERY_DRAFT -->
Security: Protected / Hybrid (BetterAuth v1.6, middleware)

Scale: <existing scale tier + traits>

Pages:
  private (logged in):
    - /<route> (<Page Name><optional: , role-gated: admin | , org-gated: owner, admin>)
      - <functionality 1>
      - <functionality 2>

  public:
    - / (Landing)
      - <functionality>
    - /not-found (Not Found)
      - 404 fallback page
    - /login (Sign In)
      - <functionality>
    - /register (Sign Up)
      - <functionality>

Auth Providers: <comma-separated BetterAuth providers>

Auth Redirects:
  1. signIn = /login
  2. signUp = /register
  3. onSignIn = /<route>
  4. onSignUp = /<route>
  5. onSignOut = /login

Roles / Org: <none | Global RBAC (...) | Organizations (...)>
<!-- /DISCOVERY_DRAFT -->

If the app is Public / Unsecured, use \`Security: Public / Unsecured (no authentication)\` and omit \`private (logged in)\`, \`Auth Providers\`, \`Auth Redirects\`, and \`Roles / Org\`. Include \`6. on403 = /unauthorized\` and \`/unauthorized\` under \`public:\` only when RBAC or Organizations are enabled. Keep \`STRICT ROUTE CONSISTENCY\`. Reply in plain markdown text only.`;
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

Keep the questions above scannable (bulleted, under 150 words).

Immediately after the questions, append a tailored pre-filled draft inside \`<!-- DISCOVERY_DRAFT -->\` and \`<!-- /DISCOVERY_DRAFT -->\` markers so the UI's editable Discovery Card starts with pages, functionalities, scale, and auth pre-customized for the user's requested app (never fall back to generic \`/dashboard\` KPI placeholders when the user named a specific app type like a social/Twitter-like app, marketplace, chat app, etc.):

<!-- DISCOVERY_DRAFT -->
Security: Protected / Hybrid (BetterAuth v1.6, middleware)

Scale: <pick one tier: ~1k DAU (MVP) | 10k–100k DAU | 1M+ Users><optional comma-separated workload traits from: High Read/Write Load, Realtime Updates (<1s), Low Latency (<100ms), File / Media Heavy>

Pages:
  private (logged in):
    - /<app-specific-private-route> (<Page Title>)
      - <concrete functionality on this page for the user's app>
    - (add private pages: - /route followed by indented - functionality lines)

  public:
    - / (Landing)
      - <concrete landing overview/CTA tailored to the user's app>
    - /<optional-app-specific-public-route> (<Page Title>)
      - <concrete functionality on this page for the user's app>
    - /not-found (Not Found)
      - 404 fallback page
    - /login (Sign In)
      - Sign-in form & auth provider buttons
    - /register (Sign Up)
      - Account registration & post-signup redirect
    - (add public pages: - /route followed by indented - functionality lines)

Auth Providers: Email/Password<optional: , Google, GitHub, Magic Link, Passkey, Two-Factor (2FA)>

Auth Redirects:
  1. signIn = /login
  2. signUp = /register
  3. onSignIn = /<primary-authenticated-route>
  4. onSignUp = /<primary-authenticated-route-or-onboarding>
  5. onSignOut = /login

Roles / Org: none
<!-- /DISCOVERY_DRAFT -->

STRICT ROUTE CONSISTENCY: Every route referenced under \`Auth Redirects\` (\`signIn\`, \`signUp\`, \`onSignIn\`, \`onSignUp\`, \`onSignOut\`, and \`on403\` when RBAC/Org is enabled) MUST exist as a route under \`Pages\`. Never put \`/onboarding\` in \`onSignUp\` unless \`- /onboarding (Onboarding)\` is listed in \`Pages: private (logged in):\`, and never include \`6. on403 = /unauthorized\` unless RBAC or Organizations are enabled and \`- /unauthorized (Unauthorized)\` is listed in \`Pages: public:\`.
If the user explicitly asked for a public/unsecured app with no login, use \`Security: Public / Unsecured (no authentication)\` and omit \`private (logged in)\`, \`Auth Providers\`, \`Auth Redirects\`, and \`Roles / Org\`. Include \`/admin (Admin, role-gated: admin)\` or \`/org (Organization, org-gated: owner, admin, member)\` + \`/unauthorized\` and \`6. on403 = /unauthorized\` only if the user's app calls for RBAC or multi-tenant organizations. Reply in plain markdown text only.`;
}
