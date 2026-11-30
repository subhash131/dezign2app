import { ChatGroq } from "@langchain/groq";
import { RunnableConfig } from "@langchain/core/runnables";
import { SystemMessage, BaseMessage } from "@langchain/core/messages";
import {
  GraphAnnotation,
  DEFAULT_REQUIREMENTS,
  DEFAULT_PLAN,
  ImplementationPlanState,
} from "../state";
import { getConvexClient } from "../utils";
import { api } from "@workspace/backend/_generated/api";
import { sanitizeMessages, parseRequirementsWithRetry } from "./utils";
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
- External client format (CLI, SDK, desktop, browser extension, IoT, etc.): "[Client cli|sdk|desktop|extension|iot|other | Client Name] <capability>"
- Webhook consumer format (inbound events from Stripe, GitHub, Slack, etc.): "[Webhook stripe|github|slack|sendgrid|twilio|shopify|linear|custom | Consumer Name] event1, event2"
Put scale, user count, latency, concurrency, realtime targets, and whether multi-tenant organizations / RBAC / paid subscriptions apply in "nonFunctional".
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
        console.error("[DEBUG] Error upserting requirements:", error);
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
    const hasBaseline =
      req.functional.length > 0 ||
      req.nonFunctional.length > 0 ||
      req.assumptions.length > 0;
    const priorBlock = state.priorPhasesContext?.trim()
      ? `\n\nAlready Completed in Prior Phases (baseline — keep intact, do NOT re-ask about these):\n${state.priorPhasesContext}`
      : "";

    const prompt = new SystemMessage(
      hasBaseline || (activePhase > 1 && Boolean(state.priorPhasesContext))
        ? `The user is defining requirements for Phase ${activePhase} on top of an existing system.${priorBlock}

Current Phase ${activePhase} Requirements So Far:
Functional: ${req.functional.join("; ") || "none yet"}
Non-Functional: ${req.nonFunctional.join("; ") || "none"}
Assumptions: ${req.assumptions.join("; ") || "none"}

Ask 2-4 focused clarifying questions about ONLY the new Phase ${activePhase} additions — page functionality, access gating (public, private, role-gated, org-gated, payment-gated), scale jump, and how it interacts with the existing system. Do not re-ask about anything already covered above. Do not propose an implementation plan yet; that happens after this. Be concise.`
        : `The user wants to design a new system (Phase ${activePhase}). Ask 2-3 short clarifying questions focused strictly on:
- What pages/screens the app needs, who can access them (public, signed-in, specific roles, organizations/teams, or paid plans), and what users do on each page
- Expected user scale, traffic volume, or latency/realtime needs
Do NOT ask about specific backend servers, microservices, databases, or deployment infrastructure (those belong in Design). Do not propose an implementation plan yet. Be concise.`,
    );

    console.log("[DEBUG] Node: requirementsAgent invoking LLM");
    const response = await llm.invoke(
      [prompt, ...sanitizeMessages(state.messages)],
      config,
    );
    return { messages: [response] };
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
      } ${incrementalDirective}This is a chat message a user will skim on their phone before approving — do NOT
call any tools, just describe it.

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

CONTENT — cover only what applies, each as terse bullets covering ALL GraphView & SchemaView layers:
- **Architecture**: one line naming the pattern (monolith/microservices/event-driven/agentic).
- **Data storage & Schemas** (SchemaView): one line per database/redis store — engine + sub-bullets detailing entity tables & key columns (including BetterAuth core tables if authentication is used, and Vector DB collections if AI RAG is used).
- **Auth & Billing** (GraphView Cluster 1, when auth/payments apply): BetterAuth providers (email/password, OAuth), RBAC/org roles, and Creem.io subscription plans if paid.
- **WebApp & Client Pages** (GraphView Cluster 1, when UI applies): WebApp zones (public vs protected + zone layouts/sidebars), page routes, Zustand \`state_store\` stores, \`browser_storage\`, custom hooks, and key interactive page actions.
- **Services, Pipelines & Transforms** (GraphView Cluster 2-3): each Service node, tech stack, 2-4 representative "METHOD /path" endpoints, DB/Redis/Storage refs, and reusable data Transformers.
- **Messaging & External APIs** (only if needed): Kafka topics + event payloads; external 3rd-party HTTP API calls; inbound webhook verification/handlers (e.g. Stripe/GitHub/Slack) and API-key/token endpoints for external clients (CLI/SDK/extension).
- **AI Agents** (only if needed): LangGraph workflows, state channels, checkpointer, streaming mode (SSE/WS).

CRITICAL: Do NOT include a deployment plan, hosting details, or infrastructure operations in the architecture plan. Focus strictly on software architecture (services, schemas, APIs, brokers).

End with a single short line asking the user to approve or say what to change. Do not
restate the requirements back to them.`,
    );

    console.log("[DEBUG] Node: planAgent invoking LLM");
    const response = await llm.invoke(
      [prompt, ...sanitizeMessages(state.messages.slice(-8))],
      config,
    );
    const content = response.content.toString();
    const implementationPlan: ImplementationPlanState = {
      content,
      status: "proposed",
    };

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsertPlan, {
          projectId: state.projectId,
          phase: activePhase,
          content,
          status: "proposed",
        });
      } catch (error) {
        console.error("[DEBUG] Error upserting plan (proposed):", error);
      }
    }

    return { messages: [response], implementationPlan };
  };

  const approvePlan = async (state: typeof GraphAnnotation.State) => {
    const activePhase = state.phase ?? 1;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const approved: ImplementationPlanState = { ...plan, status: "approved" };

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsertPlan, {
          projectId: state.projectId,
          phase: activePhase,
          content: approved.content,
          status: "approved",
        });
      } catch (error) {
        console.error("[DEBUG] Error upserting plan (approved):", error);
      }
    }

    return { implementationPlan: approved };
  };

  const approveSchema = async (state: typeof GraphAnnotation.State) => {
    const activePhase = state.phase ?? 1;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const approved: ImplementationPlanState = {
      ...plan,
      status: "schema_approved",
    };

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsertPlan, {
          projectId: state.projectId,
          phase: activePhase,
          content: approved.content,
          status: "schema_approved",
        });
      } catch (error) {
        console.error("[DEBUG] Error upserting plan (schema_approved):", error);
      }
    }

    return { implementationPlan: approved };
  };

  const approveNodes = async (state: typeof GraphAnnotation.State) => {
    const activePhase = state.phase ?? 1;
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const approved: ImplementationPlanState = {
      ...plan,
      status: "nodes_approved",
    };

    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        await convex.mutation(api.requirements.upsertPlan, {
          projectId: state.projectId,
          phase: activePhase,
          content: approved.content,
          status: "nodes_approved",
        });
      } catch (error) {
        console.error("[DEBUG] Error upserting plan (nodes_approved):", error);
      }
    }

    return { implementationPlan: approved };
  };

  return {
    syncRequirements,
    requirementsAgent,
    planAgent,
    approvePlan,
    approveSchema,
    approveNodes,
  };
}
