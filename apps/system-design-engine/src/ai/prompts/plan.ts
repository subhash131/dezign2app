import {
  BETTER_AUTH_TABLE_DEFINITIONS,
  LANGGRAPH_POSTGRES_TABLE_DEFINITIONS,
  LANGGRAPH_REDIS_SCHEMA_DEFINITIONS,
  PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
  PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
} from "@workspace/canvas";
import { ImplementationPlanState, RequirementsState } from "../state";
import { formatLiveCanvasBlock, hasLiveCanvasState } from "./canvasContext";

function formatPredefinedTableLine(def: {
  name: string;
  category?: string;
  defaultColumns?: Array<{
    name: string;
    isPrimaryKey?: boolean;
    isUnique?: boolean;
    isForeignKey?: boolean;
    references?: { table: string; column: string };
  }>;
  columns?: Array<{
    name: string;
    type?: string;
    isPrimaryKey?: boolean;
    isUnique?: boolean;
    isForeignKey?: boolean;
    references?: { table: string; column: string };
  }>;
  defaultIndexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
  indexes?: Array<{ name: string; columns: string; isUnique?: boolean }>;
}): string {
  const colsList = def.defaultColumns ?? def.columns ?? [];
  const idxList = def.defaultIndexes ?? def.indexes ?? [];
  const cols = colsList
    .map((c) => {
      const flags: string[] = [];
      if (c.isPrimaryKey) flags.push("PK");
      if (c.isUnique) flags.push("UQ");
      if (c.isForeignKey && c.references) {
        flags.push(`FK->${c.references.table}.${c.references.column}`);
      }
      return flags.length > 0 ? `${c.name} (${flags.join(", ")})` : c.name;
    })
    .join(", ");
  const idxs = idxList
    .map((i) => `${i.name}(${i.columns}${i.isUnique ? ", unique" : ""})`)
    .join(", ");
  return `  - \`${def.name}\` [${def.category || "core"}]: ${cols}${idxs ? ` | Indexes: ${idxs}` : ""}`;
}

function buildPredefinedAuthAndBillingReference(): string {
  const authLines = BETTER_AUTH_TABLE_DEFINITIONS.map((def) =>
    formatPredefinedTableLine(def),
  );
  const billingLines = [
    PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
    PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
  ].map((def) => formatPredefinedTableLine(def));
  const langgraphPgLines = LANGGRAPH_POSTGRES_TABLE_DEFINITIONS.map((def) =>
    formatPredefinedTableLine({ ...def, category: "langgraph" }),
  );
  const langgraphRedisLines = LANGGRAPH_REDIS_SCHEMA_DEFINITIONS.map((def) => {
    const cols = def.columns.map((c) => `${c.name} (${c.type})`).join(", ");
    return `  - \`${def.name}\` [langgraph, ${def.redisDataStructure}] (${def.keyTemplate}): ${cols}`;
  });

  return `CANONICAL PREDEFINED TABLES (FIXED & READ-ONLY SCHEMA — use these EXACT singular table names, columns, FKs, and indexes whenever Auth / Payments / LangGraph AI Agent apply; NEVER alter their columns/types/indexes and NEVER invent \`users\`, \`sessions\`, \`organizations\`, \`org_members\`, \`password_hash\`, \`avatar_url\`, \`2fa_enabled\`, \`organizations.owner_id\`, \`agent_checkpoints\`, or \`chat_checkpoints\`; put any custom app user/thread fields in separate App Tables like \`user_settings\` or \`conversations\` with \`userId FK->user.id\`):
- BetterAuth v1.6 (FIXED read-only schema managed by AuthNode — core \`user\`, \`session\`, \`account\`, \`verification\` ALWAYS required; \`organization\`, \`member\`, \`invitation\` when orgs enabled; \`team\`, \`teamMember\` when teams enabled; \`jwks\` when \`jwt\`/\`bearer\` enabled [AuthNode default]; \`twoFactor\` when 2FA enabled; \`passkey\` when passkey enabled; \`rateLimit\` if DB-backed rate limit):
${authLines.join("\n")}
- Creem Payments (when paid/subscriptions apply, plus \`user.plan\` & \`user.creemCustomerId\`):
${billingLines.join("\n")}
- LangGraph AI Agent Checkpointer (FIXED read-only schema managed by LangGraph — ALWAYS required when an AI Agent / LangGraph workflow uses \`postgres\` [default persistent checkpointer] or \`redis\` checkpointer; composite PKs with NO physical foreign keys):
  - PostgreSQL (\`PostgresSaver\`, default):
${langgraphPgLines.join("\n")}
  - Redis (\`RedisSaver\`, when Redis checkpointer is selected):
${langgraphRedisLines.join("\n")}`;
}

const SUPPORTED_PLATFORM_STACK_RULES = `SUPPORTED & IMPLEMENTED PLATFORM STACK ONLY (CRITICAL — NEVER recommend unimplemented/unsupported tech):
- **Frontend (\`WebAppNode\` / \`WebPageNode\`)**: ONLY **Next.js v16** (\`nextjs 16.x\`), **Zustand** (\`state_store\`), \`localStorage\`/\`sessionStorage\` (\`browser_storage\`), and custom hooks (\`hook\`). NEVER suggest Vite, Remix, Astro, Vue, Svelte, tRPC, or GraphQL.
- **Backend API (\`ServiceNode\`)**: ONLY **Express.js (\`4.x\`, default)**, **FastAPI (\`0.110.x\`)**, **Next.js API (\`16.x\`)**, or **Go Gin (\`1.23\`)** with REST endpoints + optional built-in WebSocket/SSE. Prefer a **single monolithic \`ServiceNode\`** for small/MVP scale; NEVER invent unnecessary microservices (e.g. a separate "File Service" or "Auth Service") and NEVER suggest NestJS, Hono, Django, Spring Boot, Socket.io, or GraphQL.
- **Database & Data Access**: ONLY **PostgreSQL (\`16.x\`, default)**, **SQLite (\`3.x\`)**, **MySQL (\`8.x\`)**, or **Convex (\`1.x\`)** (plus **Redis \`7.x\`** for cache/pub-sub/streams, and **Pinecone**/**Qdrant** only if AI vector search is needed). Dezign2App compiles native SQL DDL + typed query helpers in \`@workspace/db\` — **NEVER recommend Prisma, Drizzle, TypeORM, Sequelize, or Mongoose**.
- **Object Storage (\`StorageNode\`)**: ONLY S3-compatible **\`StorageNode\`** (**\`s3\`** default, or **\`minio\`**; only use \`r2\` or \`gcs\` if the user explicitly requested Cloudflare R2 or GCS) accessed directly via \`storage_operation\` pipeline steps on the main \`ServiceNode\` (presigned URLs / upload / download).
- **Auth, Billing & Email**: ONLY **BetterAuth v1.6** (using built-in \`@workspace/db\`, NOT Prisma/Drizzle), **Creem Payments**, and **Resend v6.21**. NEVER suggest Clerk, Auth0, NextAuth, Stripe, SendGrid, or Nodemailer.
- **Messaging**: ONLY **Kafka** (\`kafka\`), **Redis Pub/Sub / Streams**, or **SQS**. NEVER suggest RabbitMQ, BullMQ, Celery, or NATS.
- **AI Agent**: ONLY **LangGraph** (and ONLY when the user explicitly requested AI/LLM agent features).`;

export function buildArchitecturePlanPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  priorPlan: ImplementationPlanState;
  isRevision: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
}): string {
  const {
    activePhase,
    req,
    priorPlan,
    isRevision,
    priorPhasesContext,
    canvasStateContext,
  } = params;

  const priorContextBlock = priorPhasesContext?.trim()
    ? `\nPrior Phases Baseline (already designed/built — build Phase ${activePhase} incrementally on top of this):\n${priorPhasesContext}`
    : "";
  const hasLiveCanvas = hasLiveCanvasState(canvasStateContext);
  const liveCanvasSnippet = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas Topology (CURRENT CODEBASE STATE — reuse existing DBs/tables/services/endpoints/webApp/pages/auth/LangGraph node IDs cleanly and build on top of or extend them without recreating from scratch)",
    4500,
  ).replace(/^\n\n/, "\n");
  const incrementalDirective =
    activePhase > 1
      ? `This is **Phase ${activePhase}** (an iterative milestone on an existing project). Design ONLY the **incremental changes and additions** (new tables/columns, new routes/zones, Auth/Billing updates, Redis/Kafka/AI extensions, service endpoints, and rewiring) needed on top of the existing canvas and earlier phases.\n`
      : hasLiveCanvas
        ? `The live canvas already contains existing nodes/schemas/pages/services representing the current codebase state. Your Phase ${activePhase} architecture plan MUST account for and preserve those existing components (reusing their exact IDs, table names, routes, and endpoints) while designing any extensions, modifications, or wiring needed.\n`
        : "";

  return `You are a senior software architect. ${isRevision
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

REQUIREMENTS-TO-DESIGN TRACEABILITY (CRITICAL — DO NOT SKIP DOMAIN LOGIC):
- Auth/Billing tables are only the security foundation; the main design MUST fully model the app's actual product functionality.
- Trace EVERY \`[Page /route | Name | ...]\` capability, \`[Client ...]\` capability, and \`[Webhook ...]\` event in Confirmed Requirements to:
  1. Every **domain/application PostgreSQL table** (plus Redis structures / Object Storage / Vector collections if needed) required to persist and query that feature.
  2. Every **\`WebPageNode\` section, UI event, state, & \`actionSteps\`** (\`event: onMount|click|submit|change|interval|sse|websocket\` -> ordered \`actionSteps\`: \`api_call\`, \`auth\`, \`state_mutation\`, \`navigation\`, \`notification\`, \`browser_storage\`, \`storage_put\`, \`transform\`).
  3. Every **backend \`ServiceNode\` API endpoint** (\`METHOD /path\`) with its request/response fields and **ordered \`EndpointConfig\` \`pipelineSteps\`** (\`auth_verify\`, \`condition\`/\`early_return\`, \`db_operation\`, \`redis_operation\`, \`storage_operation\`, \`transform\`, \`payments_operation\`, \`email_send\`, \`kafka_publish\`, \`external_call\`, \`langgraph_invoke\`, \`push_to_client\`, \`return_response\`) — **NO implementation code**.

FORMAT — this is as important as the content:
- Target 1000-2200 words total so ALL domain tables, page events/actions/steps, and ALL required service endpoints with their \`pipelineSteps\` fit without truncation.
- REQUIRED SECTIONS: Every plan MUST include \`## Architecture\`, \`## SchemaView (Data Storage & Auth Tables)\`, \`## GraphView Cluster 1 — WebApp, Pages & Security\`, and \`## GraphView Clusters 2-4 — Services, Pipelines & Transforms\`. NEVER stop after \`SchemaView\`; keep \`SchemaView\` compact (especially canonical \`[auth]\`/\`[payments]\`/\`[langgraph]\` tables) so all \`GraphView\` sections are always generated in full.
- NEVER write raw SQL DDL, TypeScript/JavaScript code, React JSX, or route handler bodies in the plan — describe behavior strictly as schema tables, \`WebPageNode\` events/actions, and \`ServiceNode\` \`pipelineSteps\`.
- Structure with clean \`##\` top-level section headings and \`###\` subheadings (never nest everything inside a single giant flat bullet list).
- Use concise single-level bullet points under each \`###\` subheading so it is easy to scan in a narrow sidebar.
- No "why not X / alternatives considered" discussion, no generic explanations of what a
  pattern or technology is. State the choice, not the reasoning essay behind it.
- Skip any section that isn't needed for these requirements entirely (e.g. no caching
  section if nothing warrants a cache).
- Name real, specific technologies from the supported stack below, never vague terms like
  "a suitable database".

${SUPPORTED_PLATFORM_STACK_RULES}

${buildPredefinedAuthAndBillingReference()}

CONTENT — cover only what applies, mapped 1-to-1 to Dezign2App's 3 canvases using \`##\` headings:
- \`## Architecture\`
  - **Pattern**: monolith / microservices / event-driven / agentic
  - **Security Posture**: public/unsecured vs protected/hybrid
- \`## SchemaView (Data Storage & Auth Tables)\`
  - Group stores cleanly with \`###\` subheadings:
    - \`### PostgreSQL — App Tables\` (FIRST — REQUIRED for every app feature: list **every** domain/application table needed for all page functionalities, external clients, and webhooks, with key columns \`PK\`, \`FK->...\` referencing \`user.id\` / \`organization.id\` / parent domain tables, core fields, and \`| Indexes: ...\`, e.g. \`- \\\`messages\\\` (id PK, channelId FK->channel.id, userId FK->user.id, body, createdAt) | Indexes: idx_messages_channelId(channelId), idx_messages_channel_created(channelId, createdAt)\`).
    - \`### PostgreSQL — Auth & Billing Tables\` (SECOND, only when Auth/Payments apply: list **every** applicable canonical BetterAuth v1.6 table \`user\`, \`session\`, \`account\`, \`verification\`, plus \`organization\`, \`member\`, \`invitation\`, \`team\`, \`teamMember\`, \`jwks\`, \`twoFactor\`, \`passkey\`, \`rateLimit\` as enabled, and Creem billing tables \`subscription\`, \`webhook_event\` using exact singular names and \`| Indexes: ...\`. The BetterAuth schema is **fixed and read-only** — keep canonical lines compact, e.g. \`- \\\`session\\\` [auth] | Indexes: idx_session_token(token, unique), idx_session_userId(userId)\`, and NEVER add, remove, or rename BetterAuth columns; model app-specific user attributes in App Tables referencing \`user.id\`).
    - \`### PostgreSQL — LangGraph Checkpointer Tables\` (THIRD, whenever an AI Agent / LangGraph workflow is selected with \`postgres\` checkpointer [default for persistent AI Agents]: list ALL 4 canonical fixed read-only tables \`checkpoints\`, \`checkpoint_blobs\`, \`checkpoint_writes\`, \`checkpoint_migrations\` with \`[langgraph]\` and \`| Indexes: ...\` — e.g. \`- \\\`checkpoints\\\` [langgraph] | Indexes: idx_checkpoints_thread_id(thread_id), idx_checkpoints_thread_ns(thread_id, checkpoint_ns), idx_checkpoints_parent(parent_checkpoint_id)\` — and NEVER add, remove, or rename their columns/PKs/indexes).
    - \`### Redis\` (if caching/pub-sub OR LangGraph \`redis\` checkpointer applies: key patterns + TTL/data structures, plus canonical \`langgraph_checkpoints\`, \`langgraph_checkpoint_writes\`, \`langgraph_checkpoint_blobs\` \`[langgraph]\` entries when \`RedisSaver\` is selected).
  - EVERY domain/app table bullet MUST include its columns/fields in parentheses BEFORE \`| Indexes: ...\` and MUST end with explicit \`| Indexes: ...\` listing unique, FK, and query/sort indexes. NEVER omit app domain tables.
- \`## GraphView Cluster 1 — WebApp, Pages & Security\` (REQUIRED):
  - \`### WebApp & Zones\`: \`webApp\` (WebAppNode, NOT ServiceNode, Next.js v16 port 3000), routing/security \`zones\` structured hierarchically when applicable (\`public\`, base \`private\` auth zone as parent, and nested sub-sections via \`parentId\` such as \`roles\` [auth + role-gated], \`org\` [auth + org-gated], \`billing\` [auth + subscribed/paid], or custom sub-groups inheriting parent auth checks) + \`protectionMode\` (\`middleware\` or \`server-guard\`) + redirect targets (e.g. \`/login\`).
  - \`### Pages & Client State\`: list EVERY route from requirements per zone (plus zone \`layout\`s; keep page names and routes clean for navigation WITHOUT \`"Page"\`/\`"-page"\` unless the user explicitly asked for e.g. \`"chat-page"\`), its sections, **Client State** (distinguishing page-local \`stateObjects\` vs shared domain Zustand \`state_store\`s for cross-page/layout state vs \`browser_storage\` for reload persistence, plus \`TypesNode\` DB-entity/API-response DTO contracts for non-primitive objects/lists), and **every \`WebPageNode\` event + action flow** (e.g. \`/orders\`: Orders Table [\`onMount\` -> \`api_call GET /api/orders\` -> \`state_mutation orders\`], Create Order Form [\`submit\` -> \`api_call POST /api/orders\` -> \`state_mutation orders\` + \`notification\`]).
  - \`### Auth & Billing\` (when protected/paid): **BetterAuth v1.6** providers, global \`rbac\` roles, \`organization\` config, \`serviceAuthStrategy\`, redirect routing (\`signInPageUrl\`, \`signUpPageUrl\`, \`signInRedirectUrl\`, \`signUpRedirectUrl\`, \`signOutRedirectUrl\`, \`unauthorizedUrl\`, \`pricingUrl\`, \`callbackUrl\`), **Resend** \`email\` node (REQUIRED whenever Magic Link, email verification, email OTP, org invitations, or transactional/inbound email is used, wired \`injects-plugin-out -> email-plugin-in\`), and **Creem** billing mode (\`better_auth_plugin\` vs \`standalone_sdk\`) + plans/credits.
- \`## GraphView Clusters 2-4 — Services, Pipelines & Transforms\` (REQUIRED):
  - One \`### <ServiceName>\` subheading per backend API \`service\` node (ServiceNode — Express/FastAPI/Go/headless Next.js API, distinct from \`webApp\`), tech stack, and **EVERY** \`METHOD /path\` endpoint needed to fulfill ALL page actions, external clients, and inbound webhooks (never omit endpoints for brevity; keep endpoint routes clean for navigation/calls without appending \`"-endpoint"\`, \`"-route"\`, or \`"-page"\` unless explicitly requested). For each endpoint, list auth/role/ownership guards, key request/response fields, and the **ordered \`pipelineSteps\`** (e.g. \`auth_verify -> db_operation(orders.create) -> kafka_publish(order.created) -> return_response(201)\`) plus any reusable Transformers.
- \`## Messaging & External APIs\` (only if needed): Kafka topics + event payloads; external 3rd-party HTTP API calls; inbound webhook verification/handlers and API-key/token endpoints for external clients.
- \`## LangGraphStudioView\` (ONLY if the user explicitly requested an AI agent, LLM workflow, or LangGraph — NEVER include LangGraph or LangGraph checkpointer tables for non-AI apps): multi-step \`graphSteps\` (LLM/router/tool nodes), \`customMiddlewareNodes\`, \`stateChannels\`, checkpointer (\`postgres\`/\`redis\`/\`memory\`), streaming mode (SSE/WS).

CRITICAL: Do NOT include a deployment plan, hosting details, infrastructure operations, or raw implementation code (SQL/TypeScript/JSX) in the architecture plan. Focus strictly on structured software architecture (DB schemas, \`WebPageNode\` events/actions, \`ServiceNode\` endpoints/pipelineSteps, brokers).

End with a single short line asking the user to approve or say what to change. Do not
restate the requirements back to them.`;
}

function buildPlanSharedContext(params: {
  activePhase: number;
  req: RequirementsState;
  priorPlan: ImplementationPlanState;
  isRevision: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
}) {
  const {
    activePhase,
    req,
    priorPlan,
    isRevision,
    priorPhasesContext,
    canvasStateContext,
  } = params;
  const priorContextBlock = priorPhasesContext?.trim()
    ? `\nPrior Phases Baseline (already designed/built — build Phase ${activePhase} incrementally on top of this):\n${priorPhasesContext}`
    : "";
  const liveCanvasSnippet = formatLiveCanvasBlock(
    canvasStateContext,
    "Existing Live Canvas Topology (reuse existing IDs/tables/services/pages cleanly)",
    3000,
  ).replace(/^\n\n/, "\n");
  const revisionBlock = isRevision
    ? `\nPrevious Design Plan (update/revise cleanly):\n${priorPlan.content}\n`
    : "";
  return `Phase ${activePhase} Confirmed Requirements:
- Functional: ${JSON.stringify(req.functional)}
- Non-Functional: ${JSON.stringify(req.nonFunctional)}
- Assumptions: ${JSON.stringify(req.assumptions)}
${priorContextBlock}${liveCanvasSnippet}${revisionBlock}`;
}

export function buildSchemaPlanPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  priorPlan: ImplementationPlanState;
  isRevision: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
}): string {
  return `You are Dezign2App's Schema & Architecture Designer (Step 1 of 3).
Output ONLY these two \`##\` sections — do NOT output GraphView, Services, or code:
1. \`## Architecture\`
   - **Pattern**, **Security Posture**, **Auth**, **Billing** (if paid), **AI** (ONLY if AI/LangGraph is explicitly requested), **Real-time**, **File Storage** (S3 / MinIO \`StorageNode\`, unless user explicitly requested R2/GCS), **Data Store** (native \`@workspace/db\` SQL/Convex — NO Prisma/Drizzle/Mongoose).
2. \`## SchemaView (Data Storage & Auth Tables)\`
   - \`### PostgreSQL — App Tables\`: list EVERY domain/application table needed for all functional requirements with columns (\`PK\`, \`FK->...\`, core fields) and \`| Indexes: ...\`.
   - \`### PostgreSQL — Auth & Billing Tables\` (when Auth/Payments apply): compact canonical BetterAuth v1.6 & Creem tables with \`[auth]\` / \`[payments]\` and \`| Indexes: ...\`.
   - \`### PostgreSQL — LangGraph Checkpointer Tables\` (ONLY if AI/LangGraph with postgres checkpointer applies).
   - \`### Redis\` (only if caching/pub-sub/Redis checkpointer applies).

${SUPPORTED_PLATFORM_STACK_RULES}

${buildPredefinedAuthAndBillingReference()}

${buildPlanSharedContext(params)}`;
}

export function buildWebAppPlanPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  priorPlan: ImplementationPlanState;
  isRevision: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
  schemaDraft: string;
}): string {
  return `You are Dezign2App's WebApp & Page Designer (Step 2 of 3).
Output ONLY \`## GraphView Cluster 1 — WebApp, Pages & Security\` — do NOT repeat Architecture or SchemaView, and do NOT output Services.
Use ONLY supported platform tech: Next.js v16 (\`webApp\`), Zustand (\`state_store\`), \`browser_storage\`, BetterAuth v1.6, and Creem Payments.

Include:
- \`### WebApp & Zones\`: \`webApp\` (Next.js v16 port 3000), \`sections\`/zone layouts (\`isLayout: true\`, e.g. \`AppTopbar\` for public zones, \`AppSidebar\` for protected zones, plus any layout-level \`actions[]\` such as \`onMount\` profile/workspace load or \`click\` Sign Out / \`SidebarActionButton\`), hierarchical routing/security \`zones\` (\`public\`, base \`private\` auth parent zone, and nested sub-sections via \`parentId\` like \`roles\` [auth + role-gated], \`org\` [auth + org-gated], \`billing\` [auth + subscribed/paid] inheriting parent auth checks), \`protectionMode\` (\`middleware\` or \`server-guard\`), and redirect targets.
- \`### Pages & Client State\`: for EVERY route in Confirmed Requirements (plus zone layouts; keep page names and routes clean for navigation WITHOUT \`"Page"\`/\`"-page"\` unless the user explicitly asked for e.g. \`"chat-page"\`), list:
  - **Sections / Components** on the page (e.g. Header, Filter Bar, Data Table, Create Modal).
  - **Client State & Types**: local section \`stateObjects\` (page-only UI/form/fetch state) vs shared domain Zustand \`state_store\` (ONLY cross-page/layout reactive slices like \`useAuthStore\` / \`useChatStore\`, never duplicate stores) vs \`browser_storage\` (reload persistence), plus \`TypesNode\` interfaces/DTOs for non-primitive DB entities or API responses.
  - **Events & Ordered \`actionSteps\`**: every UI event (\`onMount\`, \`click\`, \`submit\`, \`change\`, \`sse\`, \`websocket\`) -> ordered \`actionSteps\` (\`api_call METHOD /path\` with exact query/body params, \`state_mutation\`, \`navigation\`, \`notification\`, \`auth\`).
- \`### Auth & Billing\` (when protected/paid): BetterAuth v1.6 providers, \`rbac\` roles, \`organization\` config, redirect URLs, Resend \`email\` node (REQUIRED if Magic Link, email verification, email OTP, or org invitations are enabled, wired \`injects-plugin-out -> email-plugin-in\`), and Creem billing mode.

Schema Draft (for table/column alignment):
${params.schemaDraft}

${buildPlanSharedContext(params)}`;
}

export function buildServicePlanPrompt(params: {
  activePhase: number;
  req: RequirementsState;
  priorPlan: ImplementationPlanState;
  isRevision: boolean;
  priorPhasesContext?: string;
  canvasStateContext?: string;
  schemaDraft: string;
  webAppDraft: string;
}): string {
  return `You are Dezign2App's Backend Service & Pipeline Designer (Step 3 of 3).
Output ONLY:
1. \`## GraphView Clusters 2-4 — Services, Pipelines & Transforms\`
   - One \`### <ServiceName>\` subheading per backend \`ServiceNode\` (ONLY supported runtimes: **Express 4.x**, **FastAPI 0.110.x**, **Next.js API 16.x**, or **Go Gin 1.23**; keep a **single monolithic ServiceNode** unless scale/domain boundaries clearly require splitting — do NOT invent separate File/Auth microservices).
   - List EVERY \`METHOD /path\` endpoint required to fulfill ALL \`api_call\`s from the WebApp & Pages draft, external clients, and inbound webhooks (keep endpoint routes clean for navigation/calls without appending \`"-endpoint"\`, \`"-route"\`, or \`"-page"\` unless explicitly requested).
   - For each endpoint: auth/role/ownership guards, exact request params/body & response fields, and **ordered \`pipelineSteps\`** (\`auth_verify -> condition -> db_operation(...) -> redis_operation -> storage_operation(...) -> email_send -> payments_operation -> kafka_publish -> langgraph_invoke -> push_to_client -> return_response(status)\`).
   - Use ONLY implemented Dezign2App tech: native \`@workspace/db\` helpers (NEVER Prisma/Drizzle/Mongoose), \`StorageNode\` (\`s3\`/\`minio\`, or \`r2\`/\`gcs\` only if explicitly requested) via \`storage_operation\`, \`Resend\` for email, \`Creem\` for payments, \`Kafka\`/\`Redis\` for messaging/cache.
2. \`## Messaging & External APIs\` (only if Kafka/queues/3rd-party APIs/webhooks apply).
3. \`## LangGraphStudioView\` (ONLY if the user explicitly requested an AI agent, LLM workflow, or LangGraph — NEVER include for non-AI apps).

End with a single short line asking the user to approve or say what to change.

Schema Draft:
${params.schemaDraft}

WebApp & Pages Draft (match EVERY \`api_call\` endpoint & params):
${params.webAppDraft}

${buildPlanSharedContext(params)}`;
}
