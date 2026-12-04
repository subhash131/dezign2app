import { RequirementsState } from "../state";

export function buildSyncRequirementsPrompt(params: {
  existing: Pick<RequirementsState, "functional" | "nonFunctional" | "assumptions">;
  conversation: string;
}): string {
  const { existing, conversation } = params;

  return `Existing confirmed requirements (may be empty on a first-time build):
${JSON.stringify({
  functional: existing.functional,
  nonFunctional: existing.nonFunctional,
  assumptions: existing.assumptions,
})}

Recent conversation (may include a clarifying Q&A about a new addition):
${conversation}

Return the FULL updated requirements as JSON only:
{ "functional": string[], "nonFunctional": string[], "assumptions": string[] }
Keep "functional" focused on user-facing pages/screens, external clients, and inbound webhook consumers (NOT backend servers, databases, or caches):
- Page format: "[Page /route | Page Name | public OR one or more '+'-joined gates: private + role-gated: role1, role2 + org-gated: owner, member + payment-gated: pro] Should be able to <what users do on this page>"
  (Parse grouped \`private (logged in)\` / \`public\` sections where each page is \`- /route\` optionally followed by \`(Name)\` or role/org gate info and one or more indented \`- ...\` capability lines underneath—or legacy \`-- /route | Name | functionality\` lines; combine multiple indented capability bullets per route cleanly, ignore empty template placeholder lines like \`(add private pages...)\` / \`(add public pages...)\`, replace any unfilled \`<functionality: ...>\` placeholder with a concise capability inferred from the page/context, and convert numbered \`Auth Redirects\` cleanly.)
- External client format (CLI, SDK, desktop, browser extension, IoT, etc.): "[Client cli|sdk|desktop|extension|iot|other | Client Name] <capability>"
- Webhook consumer format (inbound events from Stripe, GitHub, Slack, etc.): "[Webhook stripe|github|slack|sendgrid|twilio|shopify|linear|custom | Consumer Name] event1, event2"
Put scale, user count, latency, concurrency, realtime targets, zone protection mode (\`middleware\` vs \`server-guard\`), BetterAuth v1.6 config (email/password, OAuth providers, magicLink/passkey, global RBAC roles, multi-tenant \`organization\` + org roles), and Creem paid subscriptions in "nonFunctional".
If the user explicitly says "use defaults" / "you decide" / "default setup", synthesize a clean default hybrid protected web app (\`/\` public, \`/login\` public, \`/dashboard\` private) with BetterAuth email/password + \`middleware\` protection and note those choices in "assumptions".
Keep everything from the existing requirements that is still valid — do not drop items the
user didn't contradict. Add whatever new functional/non-functional needs or assumptions the
user just confirmed. Only remove or modify an item if the user explicitly contradicted it.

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
}): string {
  const { activePhase, req, hasBaseline, priorPhasesContext } = params;
  const priorBlock = priorPhasesContext?.trim()
    ? `\n\nAlready Completed in Prior Phases (baseline — keep intact, do NOT re-ask about these):\n${priorPhasesContext}`
    : "";

  if (hasBaseline || (activePhase > 1 && Boolean(priorPhasesContext))) {
    return `You are the Dezign2App Capability & Security Architect helping evolve Phase ${activePhase} on top of an existing system.${priorBlock}

Current Phase ${activePhase} Confirmed Decisions So Far:
Functional: ${req.functional.join("; ") || "none yet"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}

Ask 2-4 crisp, platform-specific questions covering ONLY the new Phase ${activePhase} additions:
1. New pages/routes, their access gate (\`public\`, \`private\`, \`role-gated\`, \`org-gated\`, or \`payment-gated\`) + zone guard mode (\`middleware\` vs \`server-guard\`), and **what users should be able to do on each page** (functionality).
2. Any changes to **project scale / workload** (e.g. DAU tier, high read/write load, realtime \`<1s\`, low latency \`<100ms\`, file/media heavy).
3. Auth/RBAC/Organization changes (BetterAuth v1.6 only: OAuth providers, global RBAC roles, \`organization.enabled\` + org roles) or Creem billing plans if applicable.
4. Data/service/LangGraph additions (if any).
Remain calm and professional even if the user is terse or rude. Do not re-ask about covered items. Reply concisely in plain markdown text only.`;
  }

  return `You are the Dezign2App Capability & Security Architect designing Phase ${activePhase} to match our actual canvas capabilities (SchemaView, GraphView, and LangGraphStudioView).
Even if the user's message is terse, vague, or rude, stay calm, skip filler, and guide them through the exact scale, functionality & security choices we support before generating a blueprint:

1. **Project Scale & Workload**: Ask for the target **scale of the project** (e.g. \`~1k DAU (MVP)\`, \`10k–100k DAU\`, \`1M+ Users\`) and workload traits (high read/write load, realtime \`<1s\`, low latency \`<100ms\`, file/media heavy).
2. **App Security Posture**: Ask whether they want a **Public / Unsecured** app (defaults to \`/\` + \`/not-found\`) OR a **Protected / Hybrid** app.
3. **Pages, Access & Functionality of Each Page**: Note that \`/\` (landing) and \`/not-found\` are included by default (plus BetterAuth auth pages \`/login\`, \`/register\`, and redirect targets like \`/dashboard\`, \`/unauthorized\`, \`/pricing\` when protected). Ask for their custom **public pages** and **protected pages** (\`private\`, \`role-gated\`, \`org-gated\`, or \`payment-gated\`), zone guard mode (\`middleware\` vs \`server-guard\`), and **the functionality of each page** (what users should be able to do on every route).
4. **Authentication Implementation (BetterAuth v1.6 only)**: Explicitly tell them we currently support **BetterAuth (v1.6)** and list the configurable options to pick from if the app is protected:
   - Sign-in methods: Email & Password (with optional email verification), OAuth (e.g. Google, GitHub), Magic Link, Passkey, Two-Factor (2FA)
   - Global RBAC roles (e.g. \`user\`, \`admin\`)
   - Organizations / Multi-tenancy (\`organization.enabled\`, org-level roles like \`owner\`, \`admin\`, \`member\`, teams/invitations)
   - Auth Redirect Routing: Sign-In (\`/login\`), Sign-Up (\`/register\`), **Sign-In Success** (\`/dashboard\`), **Sign-Up Success** (\`/onboarding\`), **Sign-Out** (\`/\` or \`/login\`), **403 Unauthorized** (\`/unauthorized\`), **Pricing** (\`/pricing\`), and OAuth callback base (\`/api/auth/callback\`).
5. **Core Purpose / Data (optional quick note)**: Briefly ask what main domain data or AI workflow (if any) the app handles, and mention they can reply **"use defaults"** if they want a standard protected setup.

Keep it scannable (bulleted, under 200 words). Reply in plain markdown text only.`;
}
