import { ChatGroq } from "@langchain/groq";
import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, SystemMessage, BaseMessage } from "@langchain/core/messages";
import {
  GraphAnnotation,
  DEFAULT_REQUIREMENTS,
  DEFAULT_PLAN,
  ImplementationPlanState,
} from "../state";
import { getConvexClient } from "../utils";
import { api } from "@workspace/backend/_generated/api";
import { invokeTextOnlyLLM, sanitizeMessages, parseRequirementsWithRetry } from "./utils";
import { SupportedChatModel } from "../llmFactory";

export function createRequirementsAndPlanNodes(llm: SupportedChatModel) {
  const syncRequirements = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const existing = state.requirements ?? {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending" as const,
    };

    const conversation = state.messages
      .slice(-12)
      .map(
        (m: BaseMessage) =>
          `${m.type}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`,
      )
      .join("\n");

    const prompt = `Existing confirmed requirements (may be empty on a first-time build):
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
  (Ignore empty template placeholder lines like "(add private pages here)" / "(add public pages here)", and convert grouped \`private (logged in)\` / \`public\` items + numbered \`Auth Redirects\` cleanly.)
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

    const parsed = await parseRequirementsWithRetry(llm, prompt, config);

    const requirements = parsed
      ? { ...parsed, status: "confirmed" as const }
      : { ...existing, status: "confirmed" as const };

    const activePhase = state.phase ?? 1;

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsert, {
          projectId: state.projectId,
          phase: activePhase,
          ...requirements,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error("[DEBUG] Error upserting requirements:", reason);
        throw new Error(`Failed to persist requirements to Convex: ${reason}`);
      }
    }

    return { requirements };
  };

  const requirementsAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const meaningfulFunctional = req.functional.filter(
      (f) => !/architecture defined via approved design specification/i.test(f),
    );
    const hasBaseline =
      meaningfulFunctional.length > 0 ||
      req.nonFunctional.length > 0 ||
      req.assumptions.length > 0;
    const priorBlock = state.priorPhasesContext?.trim()
      ? `\n\nAlready Completed in Prior Phases (baseline — keep intact, do NOT re-ask about these):\n${state.priorPhasesContext}`
      : "";

    const prompt = new SystemMessage(
      hasBaseline || (activePhase > 1 && Boolean(state.priorPhasesContext))
        ? `You are the Dezign2App Capability & Security Architect helping evolve Phase ${activePhase} on top of an existing system.${priorBlock}

Current Phase ${activePhase} Confirmed Decisions So Far:
Functional: ${req.functional.join("; ") || "none yet"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}

Ask 2-4 crisp, platform-specific questions covering ONLY the new Phase ${activePhase} additions:
1. New pages/routes and their access gate (\`public\`, \`private\`, \`role-gated\`, \`org-gated\`, or \`payment-gated\`) + zone guard mode (\`middleware\` vs \`server-guard\`).
2. Auth/RBAC/Organization changes (BetterAuth v1.6 only: OAuth providers, global RBAC roles, \`organization.enabled\` + org roles) or Creem billing plans if applicable.
3. Data/service/LangGraph additions (if any).
Remain calm and professional even if the user is terse or rude. Do not re-ask about covered items. Reply concisely in plain markdown text only.`
        : `You are the Dezign2App Capability & Security Architect designing Phase ${activePhase} to match our actual canvas capabilities (SchemaView, GraphView, and LangGraphStudioView).
Even if the user's message is terse, vague, or rude, stay calm, skip filler, and guide them through the exact security & design choices we support before generating a blueprint:

1. **App Security Posture**: Ask whether they want a **Public / Unsecured** app (defaults to \`/\` + \`/not-found\`) OR a **Protected / Hybrid** app.
2. **Pages & Access Matrix**: Note that \`/\` (landing) and \`/not-found\` are included by default (plus BetterAuth auth pages \`/login\`, \`/register\`, and redirect targets like \`/dashboard\`, \`/unauthorized\`, \`/pricing\` when protected). Ask for their custom **public pages** and **protected pages** (\`private\`, \`role-gated\`, \`org-gated\`, or \`payment-gated\`) and zone guard mode (\`middleware\` vs \`server-guard\`).
3. **Authentication Implementation (BetterAuth v1.6 only)**: Explicitly tell them we currently support **BetterAuth (v1.6)** and list the configurable options to pick from if the app is protected:
   - Sign-in methods: Email & Password (with optional email verification), OAuth (e.g. Google, GitHub), Magic Link, Passkey, Two-Factor (2FA)
   - Global RBAC roles (e.g. \`user\`, \`admin\`)
   - Organizations / Multi-tenancy (\`organization.enabled\`, org-level roles like \`owner\`, \`admin\`, \`member\`, teams/invitations)
   - Auth Redirect Routing: Sign-In (\`/login\`), Sign-Up (\`/register\`), **Sign-In Success** (\`/dashboard\`), **Sign-Up Success** (\`/onboarding\`), **Sign-Out** (\`/\` or \`/login\`), **403 Unauthorized** (\`/unauthorized\`), **Pricing** (\`/pricing\`), and OAuth callback base (\`/api/auth/callback\`).
4. **Core Purpose / Data (optional quick note)**: Briefly ask what main domain data or AI workflow (if any) the app handles, and mention they can reply **"use defaults"** if they want a standard protected setup.

Keep it scannable (bulleted, under 180 words). Reply in plain markdown text only.`,
    );

    console.log("[DEBUG] Node: requirementsAgent invoking LLM");
    const response = await invokeTextOnlyLLM(
      llm,
      [prompt, ...sanitizeMessages(state.messages)],
      config,
    );
    const rawContent =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");
    const markedContent = rawContent.includes("<!-- DISCOVERY_CARD -->")
      ? rawContent
      : `<!-- DISCOVERY_CARD -->\n${rawContent}`;
    return { messages: [new AIMessage(markedContent)] };
  };

  const planAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const activePhase = state.phase ?? 1;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const priorPlan = state.implementationPlan ?? DEFAULT_PLAN;
    const isRevision =
      priorPlan.status === "proposed" && priorPlan.content.length > 0;
    const priorContextBlock = state.priorPhasesContext?.trim()
      ? `\nPrior Phases Baseline (already designed/built — build Phase ${activePhase} incrementally on top of this):\n${state.priorPhasesContext}`
      : "";
    const liveCanvasSnippet =
      activePhase > 1 && state.canvasStateContext?.trim()
        ? `\nExisting Live Canvas Topology (reuse existing DBs/services/webApp/auth IDs cleanly without recreating from scratch):\n${state.canvasStateContext.slice(0, 2200)}`
        : "";
    const incrementalDirective =
      activePhase > 1
        ? `This is **Phase ${activePhase}** (an iterative milestone on an existing project). Design ONLY the **incremental changes and additions** (new tables/columns, new routes/zones, Auth/Billing updates, Redis/Kafka/AI extensions, service endpoints, and rewiring) needed on top of the existing canvas and earlier phases.\n`
        : "";

    const prompt = new SystemMessage(
      `You are a senior software architect. ${
        isRevision
          ? `Revise the previously proposed Phase ${activePhase} implementation plan based on the user's latest feedback, keeping everything they did not object to.`
          : `Propose an implementation plan for Phase ${activePhase} review.`
      } ${incrementalDirective}This is a chat message a user will skim on their phone before approving — reply in plain markdown text only.

Phase ${activePhase} Confirmed Requirements:
Functional: ${req.functional.join("; ") || "none"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}${priorContextBlock}${liveCanvasSnippet}

${isRevision ? `Previously Proposed Plan:\n${priorPlan.content}` : ""}

SCALE THE ARCHITECTURE TO THE STATED REQUIREMENTS — this overrides any default instinct
toward a "textbook" or "impressive" design:
- Infer an approximate scale tier from the requirements (e.g. DAU/traffic figures, read/write
  ratio, number of features). If no scale is given, assume small/MVP scale rather than defaulting
  to enterprise-scale patterns.
- For small scale (roughly hundreds to low tens-of-thousands of users, or whenever the
  requirements don't call for independent scaling of separate concerns): prefer a single
  monolithic service over microservices. Only split into multiple services if the
  requirements name distinct domains that need to scale, deploy, or fail independently.
- Only introduce container orchestration (Kubernetes) if the stated scale or requirements
  explicitly justify it (e.g. multi-region, elastic autoscaling, many independently-scaled
  services). Otherwise prefer a single container/VM/managed platform deployment.
- Only introduce a caching layer (Redis, CDN edge cache, etc.) if the requirements name a
  latency target or read volume that a plain database query wouldn't satisfy. Do not add
  caching "just in case."
- Only introduce message brokers/queues if the requirements involve asynchronous processing,
  fan-out, or decoupled services. Do not add messaging infra for a simple synchronous CRUD flow.
- If you are unsure whether a piece of infrastructure is justified by the requirements, leave
  it out rather than including it for completeness.

FORMAT — this is as important as the content:
- Target 200-400 words total. Hard cap 500.
- Use bullet points. You may use sub-bullets (up to two levels deep) to detail schemas and fields.
- No "why not X / alternatives considered" discussion, no generic explanations of what a
  pattern or technology is. State the choice, not the reasoning essay behind it.
- Skip any section that isn't needed for these requirements entirely (e.g. no caching
  section if nothing warrants a cache).
- Name real, specific technologies (e.g. "PostgreSQL", "Kafka"), never vague terms like
  "a suitable database".

CONTENT — cover only what applies, each as terse bullets mapped 1-to-1 to Dezign2App's 3 canvases:
- **Architecture**: one line naming the pattern (monolith/microservices/event-driven/agentic) and security posture (public/unsecured vs protected/hybrid).
- **SchemaView (Data Storage & Auth Tables)**: one line per database/redis store — engine + sub-bullets detailing entity tables, PK/FK/indexes (noting BetterAuth v1.6 core/org tables and LangGraph checkpointer tables are auto-provisioned when enabled).
- **GraphView Cluster 1 — WebApp, Pages & Security**:
  - \`webApp\`: Next.js v16 app, routing/security \`zones\` (\`public\`, \`private\`, \`role-gated\`, \`org-gated\`, \`payment-gated\`) + \`protectionMode\` (\`middleware\` or \`server-guard\`) + redirect targets (e.g. \`/login\`).
  - \`webPage\` & Client State: routes per zone (plus zone \`layout\`s), Zustand \`state_store\`, \`browser_storage\`, and interactive page actions.
  - \`auth\` (when protected): **BetterAuth v1.6** — providers (email/password, OAuth, magicLink, passkey, twoFactor), global \`rbac\` roles, \`organization\` config (enabled, org-level roles, teams), \`serviceAuthStrategy\`, and redirect routing (\`signInPageUrl\`, \`signUpPageUrl\`, \`signInRedirectUrl\`, \`signUpRedirectUrl\`, \`signOutRedirectUrl\`, \`unauthorizedUrl\`, \`pricingUrl\`, \`callbackUrl\`).
  - \`payments\` (when paid): **Creem** billing mode (\`better_auth_plugin\` vs \`standalone_sdk\`), plans/credits.
- **GraphView Clusters 2-4 — Services, Pipelines & Transforms**: each Service node, tech stack, 2-4 representative "METHOD /path" endpoints with \`requireAuth\` (default true; explicit false for public) and ownership guards on \`:id\` routes, DB/Redis/Storage refs, and reusable Transformers.
- **Messaging & External APIs** (only if needed): Kafka topics + event payloads; external 3rd-party HTTP API calls; inbound webhook verification/handlers and API-key/token endpoints for external clients.
- **LangGraphStudioView** (only if AI applies): multi-step \`graphSteps\` (LLM/router/tool nodes), \`customMiddlewareNodes\`, \`stateChannels\`, checkpointer (\`postgres\`/\`redis\`/\`memory\`), streaming mode (SSE/WS).

CRITICAL: Do NOT include a deployment plan, hosting details, or infrastructure operations in the architecture plan. Focus strictly on software architecture (services, schemas, APIs, brokers).

End with a single short line asking the user to approve or say what to change. Do not
restate the requirements back to them.`,
    );

    console.log("[DEBUG] Node: planAgent invoking LLM");
    const response = await invokeTextOnlyLLM(
      llm,
      [prompt, ...sanitizeMessages(state.messages.slice(-8))],
      config,
    );
    const rawContent =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");
    const cleanContent = rawContent
      .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
      .trim();
    const implementationPlan: ImplementationPlanState = {
      content: cleanContent,
      status: "proposed",
    };

    await persistPlanStatus(state, "proposed", cleanContent);

    const markedContent = `<!-- DESIGN_SPEC_CARD -->\n${cleanContent}`;
    return { messages: [new AIMessage(markedContent)], implementationPlan };
  };

  async function persistPlanStatus(
    state: typeof GraphAnnotation.State,
    status: Exclude<ImplementationPlanState["status"], "none">,
    content: string,
  ) {
    if (!state.projectId || !state.convexUrl) return;
    try {
      const convex = getConvexClient(state);
      await convex.mutation(api.requirements.upsertPlan, {
        projectId: state.projectId,
        phase: state.phase ?? 1,
        content,
        status,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(`[DEBUG] Error upserting plan (${status}):`, reason);
      throw new Error(`Failed to save design plan (${status}) to Convex: ${reason}`);
    }
  }

  function resolveApprovedPlanContent(state: typeof GraphAnnotation.State): string {
    const existingContent = state.implementationPlan?.content?.trim();
    if (existingContent) return existingContent;

    for (let i = state.messages.length - 1; i >= 0; i--) {
      const msg = state.messages[i];
      if (msg?.type !== "ai") continue;
      const text = (
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content)
      )
        .replace(/<!--\s*(DESIGN_SPEC_CARD|CONFIRMED_DESIGN_SPEC)\s*-->/g, "")
        .trim();
      if (text.length > 40) return text;
    }
    return "";
  }

  function createStageApprover(
    status: "approved" | "schema_approved" | "nodes_approved",
  ) {
    return async (state: typeof GraphAnnotation.State) => {
      const content =
        status === "approved"
          ? resolveApprovedPlanContent(state)
          : (state.implementationPlan ?? DEFAULT_PLAN).content;
      const approved: ImplementationPlanState = { content, status };
      await persistPlanStatus(state, status, content);
      return { implementationPlan: approved };
    };
  }

  const approvePlan = createStageApprover("approved");
  const approveSchema = createStageApprover("schema_approved");
  const approveNodes = createStageApprover("nodes_approved");

  return {
    syncRequirements,
    requirementsAgent,
    planAgent,
    approvePlan,
    approveSchema,
    approveNodes,
  };
}
