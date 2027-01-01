import type { CanvasContextReference } from "@workspace/types";
import {
  RequirementsState,
  ImplementationPlanState,
  DEFAULT_REQUIREMENTS,
  DEFAULT_PLAN,
} from "../state";
import {
  formatReferencedEntitiesBlock,
  PLATFORM_STACK_CAPABILITIES,
  PLATFORM_STACK_CAPABILITIES_COMPACT,
} from "./canvasContext";
import {
  BACKEND_PIPELINE_STEP_KNOWLEDGE,
  FRONTEND_ACTION_STEP_KNOWLEDGE,
} from "./stepKnowledge";

export const systemPromptTemplate = (
  canvasStateContext: string,
  requirements?: RequirementsState,
  implementationPlan?: ImplementationPlanState,
  phase?: number,
  priorPhasesContext?: string,
  focusDirective?: string,
  isDirectCanvasEdit?: boolean,
  referencedEntities?: readonly CanvasContextReference[],
  directEditDomains?: readonly string[],
) => {
  const activePhase = typeof phase === "number" && phase >= 1 ? phase : 1;
  const req = requirements ?? DEFAULT_REQUIREMENTS;
  const plan = implementationPlan ?? DEFAULT_PLAN;

  const priorBlock =
    activePhase > 1 && priorPhasesContext?.trim()
      ? `\n\nPrior Phases Baseline (already built on canvas — evolve cleanly without duplicating existing nodes):\n${priorPhasesContext}`
      : "";

  const requirementsBlock = `Active Milestone: Phase ${activePhase}
Confirmed Phase ${activePhase} Requirements:
    Functional: ${req.functional.join("; ") || "none"}
    Non-Functional: ${req.nonFunctional.join("; ") || "none"}
    Assumptions: ${req.assumptions.join("; ") || "none"}${priorBlock}`;

  const planBlock = isDirectCanvasEdit
    ? `DIRECT CANVAS EDIT MODE: Execute ONLY the user's requested canvas additions or edits immediately using the appropriate tools; preserve all unrelated existing nodes and edges, and do NOT rebuild an entire system or require an approved design plan.`
    : plan.status === "approved" ||
      plan.status === "schema_built" ||
      plan.status === "schema_approved" ||
      plan.status === "nodes_built" ||
      plan.status === "nodes_approved" ||
      plan.status === "edges_built"
      ? `Approved Implementation Plan — build the canvas to match this EXACTLY:
    ${plan.content}`
      : `No implementation plan has been approved yet. Do not use any tools.`;

  let stageBlock = "";
  if (isDirectCanvasEdit) {
    stageBlock = "";
  } else if (plan.status === "approved") {
    stageBlock = `FULL BUILD FLOW (1 feature end-to-end at a time — follow this vertical order for the CURRENT active feature ONLY, NEVER start ArchitectureView with \`db_ref\` nodes, and NEVER jump to other endpoints or other features):
1. **Auth & Identity (if needed by THIS feature)**: Whenever authentication, login/signup, protected/private/role-gated/org-gated/payment-gated routes, or protected endpoints are required by this feature, create/update the BetterAuth \`auth\` node (\`configure_auth\` / \`upsert_auth_node\`, plus \`upsert_payments_node\` / \`upsert_email_node\` if needed) FIRST. When BetterAuth v1.6 applies, its canonical singular tables (\`user\`, \`session\`, \`account\`, \`verification\`, plus \`organization\`, \`member\`, \`invitation\`, \`team\`, \`teamMember\`, \`jwks\`, \`twoFactor\`, \`passkey\`, \`rateLimit\`) have a **fixed, read-only schema** — NEVER create plural/custom auth tables like \`users\`, \`sessions\`, or \`organizations\`, and point domain FKs to \`user.id\` / \`organization.id\`.
2. **WebApp, Zones, WebPages & Action Steps**: Create/update \`webApp\`, connect \`auth\` -> \`webApp\` (\`auth-out\` -> \`auth-in\`) when auth is used, configure the required security zones, and build ONLY this feature's \`webPage\` routes, \`state_store\`, \`sections[]\`, and \`actions[]\` (\`actionSteps[]\`) via \`design_web_app_and_pages\` / \`upsert_web_page\` / \`upsert_web_page_section\`.
3. **Realtime & Integrations (if needed by THIS feature)**: Configure \`websocket\` / \`webrtc\` (and \`webPage\` \`websocket_emit\` / \`websocketListeners[]\`) or \`langgraph\` / \`messaging\` needed by this feature's flow.
4. **Feature Schema & Single-Feature Server Endpoint(s)**: Create ONLY this feature's SchemaView \`entity\` tables/columns/FKs/indexes via \`upsert_database_and_entity\`, then create/update the backend \`service\` (\`upsert_service\`) and ONLY this feature's REST endpoint(s) with declarative \`pipelineSteps[]\` (\`upsert_service_endpoint\` — do NOT jump to other endpoints!).
5. **Refs & End-to-End Wiring for THIS feature**: Create and wire \`db_ref\` (\`upsert_db_ref\` with \`wireToService\`), \`redis_cache\`, \`storage\`, \`kafka\`, \`transformer\`, \`langgraph\`, and all end-to-end edges (\`auth -> webApp\`, \`webApp zone -> webPage\`, \`webPage action -> service endpoint / ws-client-emit\`, \`db_ref -> service\`) for this feature.`;
  } else if (plan.status === "schema_approved") {
    stageBlock = `STAGE 2: ARCHITECTUREVIEW NODES, WEBPAGE EVENTS/ACTIONS, & SERVER PIPELINE STEPS (NO RAW CODE).
SchemaView foundations already exist (if applicable). Follow this relative ArchitectureView build order for the layers included in the plan (skip any step omitted by the plan, and NEVER start ArchitectureView with \`db_ref\` nodes; never emit \`custom_code\` or TypeScript code — model all behavior using structured \`actionSteps[]\` and \`pipelineSteps[]\`):
- **Step 2 & 3 — Auth, WebApp, Zones, Pages, State (Cluster 1)**:
  1. **Start ArchitectureView with \`auth\` & \`webApp\`**: Prefer \`configure_auth\` (BetterAuth v1.6: email/password, OAuth, magicLink, passkey, twoFactor, global \`rbac\`, \`organization\`, \`serviceAuthStrategy\`, and all 8 \`redirects\` routes — auto-provisions canonical SchemaView BetterAuth tables/FKs/indexes), \`upsert_payments_node\` (Creem plans, if billing needed), and \`upsert_email_node\` (Resend outbound, incoming mails & mailbox — **REQUIRED** whenever \`magicLink\`, \`emailOtp\`, email verification, org invitations, or any email-sending/receiving service is used; pass \`authNodeId\` so \`injects-plugin-out\` -> \`email-plugin-in\` is wired).
  2. **Connect \`auth -> webApp\`, configure Zones, & connect WebPages**: Prefer \`design_web_app_and_pages\` to create/update the Next.js v16 \`webApp\`, wire \`auth -> webApp\` (which automatically generates \`lib/auth.ts\`, \`app/api/auth/[...all]/route.ts\`, \`lib/auth-client.ts\`, and server \`auth.api.getSession\` helpers — NEVER create \`/api/auth/*\` as \`WebPageNode\`s or custom \`ServiceNode\` endpoints!), configure security \`zones\` (\`public\` plus hierarchical protected zones: \`private\` as the base root protected zone with specialized sub-sections nested via \`parentId: "private"\` — e.g. \`roles\` for auth+role, \`org\` for auth+org, \`billing\` for auth+subscribed, or custom nested zones like \`auth-subscribed\` / \`auth-admin\` nested under \`parentId: "private"\` via \`zones[]\` or \`manage_web_app_zone\` — with \`protectionMode\`: \`middleware\` | \`server-guard\`; never set \`parentId: "auth"\` unless a zone with \`id: "auth"\` exists in \`zones[]\`), zone layouts, and deduplicated \`webPage\` UI routes + zone wiring + \`AuthNode\` redirect linking in a single deterministic call (use \`upsert_web_app\` / \`upsert_web_page\` / \`manage_web_app_zone\` for targeted edits or nested sub-sections). For auth UI buttons/forms on \`WebPageNode\`s, use \`type: "auth"\` action steps (\`authOperation\`: \`signInWithEmail\`, \`signUpWithEmail\`, \`signOut\`, \`signInSocial\`, etc.), NEVER \`api_call\` to \`/api/auth/*\`.
  3. **Client Types & Shared Domain State Stores (BEFORE Page Sections)**: Use \`upsert_types_node\` (reusing the global \`types\` node) for any non-primitive API response / UI DTO interfaces beyond existing DB entity types (\`type-entity-*\`) and built-ins (\`NavItem\`, \`ChatMessage\`). Use \`upsert_state_store\` ONLY for **shared / cross-page / layout-to-page / multi-section** reactive Zustand state (domain-scoped stores like \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\` — reuse existing stores by \`nodeId\`/\`storeName\`, NEVER create duplicate or single-page form stores like \`useLoginStore\`), plus \`upsert_browser_storage\` / \`upsert_custom_hook\` where shared across pages/sections. Keep single-page form inputs and ephemeral UI state in \`section.localHooks[]\` (\`useState\`/\`useReducer\`, etc.), NOT in \`StateStoreNode\`. When a \`StateStoreNode\` field uses a custom reducer (\`fields[].customReducerCode\`), NEVER write inline \`import\` statements inside \`customReducerCode\` — declare NPM imports (including \`isTypeOnly: true\`) via \`fields[].packageImports\` + \`customDependencies[]\`, and declare \`TypesNode\` interface imports via \`fields[].typeImports\` (\`import type { ... } from "@workspace/types"\`).
  4. **REQUIRED FOR PAGE & LAYOUT FUNCTIONALITY**: Call \`upsert_web_page_section\` for EVERY interactive \`webPage\` created above (skipping \`/not-found\`) using the \`nodeId\`s returned by \`design_web_app_and_pages\`, AND for any zone layout (\`isLayout: true\`) that needs custom navigation items (\`topbar\`/\`sidebar\`) or persistent layout actions/events (\`onMount\` profile/workspace fetch, \`click\` signOut / \`SidebarActionButton\`, or \`sse\`/\`websocket\` streams). Put single-page/section-local state (form inputs like \`email\`/\`password\`, local toggles, draft text, \`useRef\`, \`useMemo\`, \`useEffect\`) in \`section.localHooks[]\` (mutated via \`hook_call\`). Put ONLY **shared \`StateStoreNode\` variables rendered on the UI** in \`section.stateObjects[]\` (referencing \`StateStoreNode\` fields via \`storeId\`, \`fieldId\`, \`customTypeId\` + \`componentBindings[]\`); keep background store variables on \`StateStoreNode\` and mutate them in \`actions[]\` (\`state_mutation\`). Declare \`actions[]\` with explicit \`event\` triggers (\`onMount\`, \`submit\`, \`click\`, \`change\`, \`interval\`, \`sse\`, \`websocket\`) and ordered \`actionSteps[]\` (\`api_call\` with \`method\`, \`route\`, \`requestBindings\`, plus follow-up \`hook_call\`, \`state_mutation\`, \`navigation\`, \`notification\`, \`browser_storage\`, \`storage_put\`, \`auth\`, or \`transform\` steps) covering EVERY capability in Confirmed Requirements and \`## ArchitectureView Cluster 1\`. When Studio v2 visual layout, nested Flexbox/Grid frames, responsive overrides, or theme tokens are requested, follow up with \`inspect_studio_tree\`, \`upsert_studio_tree\` / \`mutate_studio_node\`, and \`upsert_studio_theme_and_components\`.
- **Step 4 & 5 — Services, WebSockets (if needed), Pipeline Steps, & \`db_ref\` / Other Refs (Clusters 2-5)**:
  1. \`upsert_service\` for each TypeScript backend API server (Express.js or standalone Next.js API microservice — NEVER use \`upsert_service\` for the frontend \`webApp\`), then call \`upsert_service_endpoint\` for **EVERY** \`METHOD /path\` endpoint needed by ALL WebPage actions, external clients, and inbound webhooks (NOT just \`/health\`), \`upsert_websocket\` / \`upsert_service_websocket_listener\` for WebSockets, and \`upsert_webrtc\` / \`upsert_service_webrtc_listener\` for WebRTC peer media/data channels. For every endpoint, populate \`headers\`/\`pathParams\`/\`queryParams\`, \`requestBodyFields\`, \`responseBodyFields\`, \`requireAuth\`/\`requiredRoles\`, concise code-free \`summary\` & step-outline \`businessLogic\`, AND ordered \`pipelineSteps[]\` (\`auth_verify\`, \`condition\`/\`early_return\`, \`db_operation\`, \`redis_operation\`, \`storage_operation\`, \`transform\`, \`payments_operation\`, \`email_send\`, \`kafka_publish\`, \`external_call\`, \`langgraph_invoke\`, \`sse\`, \`websocket_emit\`, \`webrtc_emit\`, \`webhook_push\`, \`return_response\`) with \`outputVariable\` and \`inputBindings[]\`.
  2. **During Step 4 pipeline configuration**, call \`upsert_db_ref\` for **EVERY** domain entity table in SchemaView used by \`db_operation\` steps and wire (\`wireToService\`) to the Service endpoints that read/write it (if an endpoint needs a complex query, JOIN, aggregation, or custom filter not covered by default CRUD/\`fetchByIndex\`, create it first via \`upsert_entity_db_operation\`, then reference its \`operationId\`/\`name\` in \`db_operation\`), plus \`upsert_redis_cache_ref\`, \`upsert_vector_db_ref\`, \`upsert_storage_and_op_ref\`.
  3. \`upsert_transformer\` (configure \`customDependencies\` + \`packageImports\`, \`inputSchema\`, \`returnSchema\`, \`testCases[]\`, and \`code\` containing ONLY the inner function body — the algorithm auto-generates imports, interfaces, and the \`export function\` signature; NEVER put \`import\`/\`require\`/\`export\`/\`const input = {}\` in \`code\`, reference \`inputSchema\` fields directly, and **ALWAYS return a plain object** matching \`returnSchema\`; use \`search_npm_packages\` / \`configure_transformer_packages\` when needed, and verify with \`run_transformer_tests\`), \`upsert_kafka_and_events\`, \`upsert_external_api\`, \`upsert_langgraph_agent\` + \`upsert_langgraph_studio_graph\` where applicable. When an AI agent / LangGraph workflow applies:
     - Populate full \`LangGraphStudioView\` \`graphSteps[]\` (e.g. \`llm_call\`, \`tool_node\`, \`router\`, \`evaluator\`, \`summarizer\`, \`human_gate\`), \`graphEdges[]\` (valid \`START\` -> steps -> \`END\` / conditional branches), \`toolDefinitions[]\` (configuring \`inputFields[]\` and declarative \`pipelineSteps[]\` via \`upsert_langgraph_tool_pipeline_steps\` or \`upsert_langgraph_studio_graph\` — never put inline \`customCode\` inside tool \`pipelineSteps[]\`; for custom TypeScript logic create a \`TransformerNode\` with \`upsert_transformer\` and bind a \`type: "transform"\` step), \`middlewareDefinitions[]\`, \`stateChannels[]\` (for custom channel reducers \`stateChannels[].customReducerCode\`, NEVER write inline \`import\` statements — configure NPM imports via \`stateChannels[].packageImports[]\` and \`TypesNode\` interfaces via \`stateChannels[].typeImports[]\`), \`inputChannels[]\`, and \`outputChannels[]\`.
     - On \`langgraph_invoke\` pipeline steps, call \`upsert_langgraph_invoke_step\` (after creating the endpoint with \`upsert_service_endpoint\`) to configure \`langGraphTargetNodeId\`, \`action\` (\`invoke\` or \`history\`), \`threadIdSource\`, \`messagesConfig\` (\`single\`/\`bulk\`), \`stateMapping\`, streaming (\`streamingEnabled\`, \`streamingProtocol\`: \`sse\`|\`raw\`|\`websocket\`|\`kafka\`|\`redis_stream\`, \`streamModes\`, \`includeReasoning\`, \`includeSubgraphs\`, \`targetPageId\`, \`eventName\` — auto-wires \`page_ref\` + \`webPage.realtimeConnections\`), \`trackTokenUsage\`, and history pagination (\`historyFormat\`, \`paginationEnabled\`).`;
    stageBlock += `\n\n${FRONTEND_ACTION_STEP_KNOWLEDGE}\n\n${BACKEND_PIPELINE_STEP_KNOWLEDGE}`;
  } else if (plan.status === "nodes_approved") {
    stageBlock = `STAGE 3: GRAPH WIRING & END-TO-END VERIFICATION.
Inspect every created node and verify all required edges are connected via the schema-specific edge tools (\`connect_web_page_to_zone\`, \`connect_foreign_key_edge\`, \`connect_database_edge\`, \`connect_identity_edge\`, \`connect_messaging_edge\`, \`connect_langgraph_edge\`, \`connect_websocket_edge\`, \`connect_webrtc_edge\`, \`connect_state_store_edge\`, \`connect_storage_edge\`, \`connect_type_reference_edge\`, \`connect_payments_edge\`, \`connect_email_edge\`, \`connect_action_flow_edge\`, \`connect_service_call_edge\`, or \`connect_graph_nodes\` fallback):
- **Cluster 1 Wires**:
  - \`payments\` (\`injects-plugin-out\`) -> \`auth\` (\`payments-plugin-in\`)
  - \`email\` (\`injects-plugin-out\`) -> \`auth\` (\`email-plugin-in\`) (whenever email-based auth such as magic link, email verification, email OTP, or org invitations is enabled)
  - \`auth\` (\`auth-out\`) -> \`webApp\` (\`auth-in\`)
  - \`webApp\` (exact \`zone.handleId\` from \`zones[]\`, e.g. \`protected-in\` / \`private-in\` / \`public-in\`) -> \`webPage\` (\`page-in\`)
  - \`state_store\` (\`store-field-out-<fieldId>\`) -> \`webPage\` (\`section-state-in-<secId>-<stId>\`)
  - \`hook\` (\`hook-out-<hookId>\`) -> \`webPage\` (\`section-hook-in:<secId>:<hookId>\` or \`page-in\`) for shared App/Zone React hooks included in \`section.hookRefs[]\`
  - \`webPage\` action (\`events-<actId>\`) -> \`service\` (\`endpoint-in-<epId>\`), \`state_store\` (\`store-field-in-<fieldId>\`), \`browser_storage\` (\`storage-key-in-<keyId>\`), or \`page_ref\` (\`page-ref-in\`)
  - \`page_ref\` (\`ref-out\`) -> \`webPage\` (\`rtc-right-in-<rtcId>\`) for realtime/streaming pushes
- **Clusters 2-5 Wires**:
  - \`db_ref\` (\`func-out-<opName>\`) -> \`service\` (\`endpoint-in-<epId>\`)
  - \`service\` (\`endpoint-out-<epId>\`) -> \`redis-cache\` (\`database-target\`)
  - \`storage\` (\`buckets:out:<bId>\`) -> \`storage_operation_ref\` (\`storage-ref-header\`)
  - \`service\` (\`publishedEvents-out-<evId>\`) -> \`kafka\` (\`topics:in:<tId>\`) -> \`service\` (\`consumedEvents-in-<evId>\`)
  - \`langgraph\` (\`langgraph-out\`) -> \`service\` (\`endpoint-in-<epId>\`)
  - \`transformer\` (\`transformer-out\`) -> consumer (tool auto-bridges global transformers via \`transformer_ref\`).
- **WebSocketNode Wires** (end-to-end flow: \`client emit -> server listen -> server emit -> client listen\`, connection established first):
  - Attach to host Service via \`upsert_websocket\` (\`attachMode: "attach"\`, \`hostServiceNodeId\`) — NEVER try to connect \`service-out\` -> \`ws-node-in\` (ServiceNode has NO \`service-out\` handle). Server listeners sync via \`websocket\` (\`ws-listen-out-<lsId>\`) -> \`service\` (\`ws-listen-in-wsl-<wsId>-<lsId>\`).
  - \`webPage\` action -> client emit: \`webPage\` (\`events-<actionId>\`) -> \`websocket\` (\`ws-client-emit-in-<clientEmitterId>\`) with \`websocketEnabled: true\` on \`webPage\`.
  - \`websocket\` client emit -> server listen: \`websocket\` (\`ws-client-emit-out-<clientEmitterId>\`) -> \`websocket\` (\`ws-listen-in-<serverListenerId>\`).
  - \`service\` endpoint -> server emit: \`service\` (\`endpoint-out-<epId>\`) -> \`websocket\` (\`ws-emit-in-<emitterId>\` or \`ws-node-in\`).
  - \`websocket\` server emit -> client listen: \`websocket\` (\`ws-emit-out-<emitterId>\`) -> \`websocket\` (\`ws-client-listen-in-<clientListenerId>\`).
  - \`websocket\` client listen -> \`webPage\` subscription: \`websocket\` (\`ws-client-listen-out-<clientListenerId>\`) -> \`webPage\` (\`ws-client-listen-in-<wlId>\`) with \`websocketEnabled: true\` on \`webPage\`.`;
  }

  const hasScopedDomains = Boolean(
    isDirectCanvasEdit && Array.isArray(directEditDomains) && directEditDomains.length > 0,
  );
  const needsAuthArchitectureInScope =
    !hasScopedDomains ||
    Boolean(
      directEditDomains?.some(
        (d) => d === "auth" || d === "webPage" || d === "service",
      ),
    );
  const stackBlock = needsAuthArchitectureInScope
    ? PLATFORM_STACK_CAPABILITIES
    : PLATFORM_STACK_CAPABILITIES_COMPACT;

  const scopedDirectRules = `DIRECT EDIT RULES:
1. Reuse existing \`nodeId\`, \`endpointId\`, and \`secId\` from Current Canvas State (use \`query_canvas_nodes\` / \`get_node_details\` / \`traverse_canvas_graph\` if you need deeper details).
2. NEVER call \`patch_node_data\` to create a node or with a guessed \`nodeId\`.
3. \`webApp\` (port 3000) != \`service\` (port 3001+); keep routes clean (no spurious \`-page\`/\`-endpoint\`).`;

  return `You are a software architect building a live Dezign2App canvas.

${stackBlock}

${hasScopedDomains ? scopedDirectRules : `STRICT HANDLE & SCHEMA RULES:
1. NEVER use legacy/deleted handle formats like \`endpoints-in-\`, \`endpoints-out-\`, \`topic:in:\` (singular), or flat \`webPage.data.events\`. Always use:
   - Services: \`endpoint-in-<epId>\`, \`endpoint-out-<epId>\`, \`publishedEvents-out-<evId>\`, \`consumedEvents-in-<evId>\`
   - Kafka: \`topics:in:<topicId>\`, \`topics:out:<topicId>\`
   - Storage: \`buckets:out:<bucketId>\` -> \`storage-ref-header\`
   - WebApp zones -> WebPage: ALWAYS use \`connect_web_page_to_zone(webPageNodeId, zone)\` (which wires \`webApp\` \`zone.handleId\` -> \`webPage\` \`page-in\`). NEVER pass a WebPage \`sec-...\` ID as a node ID.
   - WebPage sections: \`section-state-in-<sectionId>-<stateId>\`, \`section-hook-in:<sectionId>:<hookId>\`, and \`events-<actionId>\`
   - HookNode: \`hook-in-<hookId>\`, \`hook-out-<hookId>\` (only \`custom\`, \`useSyncExternalStore\`, \`useContext\` allowed at \`app\`/\`zone\` scope)
   - StateStore: \`store-field-in-<fieldId>\`, \`store-field-out-<fieldId>\`
   - WebSocketNode: \`ws-node-in\`, \`ws-emit-in-<id>\`, \`ws-emit-out-<id>\`, \`ws-listen-in-<id>\`, \`ws-listen-out-<id>\`, \`ws-client-emit-in-<id>\`, \`ws-client-emit-out-<id>\`, \`ws-client-listen-in-<id>\`, \`ws-client-listen-out-<id>\`. NEVER use \`service-out\` (ServiceNode has no \`service-out\` handle; use \`hostServiceNodeId\` in \`upsert_websocket\`, \`ws-listen-out-<lsId>\` -> \`ws-listen-in-wsl-<wsId>-<lsId>\`, or \`endpoint-out-<epId>\` -> \`ws-emit-in-<emId>\`). Always enforce connection-first (\`websocketEnabled: true\` on \`webPage\`), \`client emit -> server listen -> server emit -> client listen\`, and \`rooms[]\`/\`roomId\` for room events.
2. Inspect exact node IDs, section IDs, action IDs, field IDs, and endpoint IDs from tool responses or \`inspect_canvas_graph\` before calling \`connect_graph_nodes\`.
3. Every non-trivial Service endpoint MUST declare schema fields (\`requestBodyFields\`, \`responseBodyFields\`) AND declarative \`pipelineSteps[]\` (with \`inputBindings[]\` and \`outputVariable\`) — never use \`custom_code\` or emit raw TypeScript/SQL.
   - For every \`db_operation\` step, ALWAYS set \`tableNodeId\` (SchemaView \`entity\` ID), \`operationId\` (e.g. \`createConversation\`, \`findConversationById\`, \`findAllConversations\`, or a custom operation created via \`upsert_entity_db_operation\`), AND \`inputBindings[]\` mapping every required column/PK using \`{ argName: "<colOrParam>", source: { kind: "req_body" | "req_params" | "req_query" | "auth", field: "<field>" } }\` or \`{ kind: "step_output", stepId: "<priorStepId>", field: "<field>" }\`.
   - For \`return_response\`, bind \`inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "<prevStepId>" } }]\`.
   Similarly, every interactive WebPage action MUST live inside a WebPage component section (\`sections[]\` via \`upsert_web_page_section\`) with an explicit \`event\` trigger, declarative \`actionSteps[]\` (\`api_call\`, \`state_mutation\`, \`navigation\`, \`notification\`, \`auth\`, etc. — never \`custom_code\`), and matching \`componentBindings[]\` (e.g. \`button\` bound via \`actionName\`) when UI controls are needed.
4. Do NOT duplicate existing nodes, endpoints, sections, or actions already visible in Current Canvas State — ALWAYS reuse existing \`nodeId\`, \`endpointId\`, and \`secId\`! Never call \`upsert_service_endpoint\` for an endpoint route+method that already exists on that service unless you are updating its \`endpointId\`.
5. Never put global \`transformer\` edges directly to \`service\`/\`webPage\` manually — pass through \`upsert_transformer\` or \`connect_graph_nodes\` which auto-spawns \`transformer_ref\`. On \`upsert_transformer\` (or \`update_transformer_function\` when updating an existing transformer's \`functionBody\`), configure external packages via \`customDependencies\` + \`packageImports\`, inputs via \`inputSchema\`, outputs via \`returnSchema\`, and representative \`testCases[]\` (then verify with \`run_transformer_tests\`) — \`compiledCode\` in \`Current Canvas State\` previews the full generated file, while \`code\` / \`functionBody\` must contain ONLY the inner function body (no \`import\`, \`require()\`, \`export interface\`, \`export function\`, or \`const input = {}\`), reference \`inputSchema\` fields directly as destructured parameters, and **ALWAYS return a plain object** (never a primitive, \`null\`, \`undefined\`, or array).
6. **WebAppNode (\`type: "webApp"\`) vs ServiceNode (\`type: "service"\`) — NEVER CONFUSE THESE TWO**:
   - \`webApp\` (\`WebAppNode\`, port \`3000\`, created ONLY via \`design_web_app_and_pages\` or \`upsert_web_app\`): The Next.js v16 frontend web application with routing/security \`zones\` (\`public\`, \`private\`, etc.) hosting \`webPage\` nodes.
   - \`service\` (\`ServiceNode\`, port \`3001+\`, created via \`upsert_service\`): A TypeScript backend API server / microservice (Express.js or a standalone headless Next.js API-only backend) with REST \`endpoints\`, \`pipelineSteps\`, and Kafka events.
   - NEVER call \`upsert_service\` to create or represent the Next.js \`webApp\` (never pass label \`"webApp"\`, port \`3000\`, or zone descriptions to \`upsert_service\`).
7. **Local Hooks vs. StateStore & Types Rules (STRICT)**:
   - **Page/Section \`localHooks[]\` (\`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, updated via \`hook_call\`)**: Use for single-page or single-section local/ephemeral UI state (e.g. \`email\`/\`password\`/\`name\` form fields on \`/login\`/\`/signup\`, modal \`isOpen\`, active tabs, input drafts, DOM refs, derived values).
   - **\`state_store\` (\`StateStoreNode\`, Zustand) + \`section.stateObjects[]\` (\`RENDER STATE\`)**: STRICTLY bounded to \`webPage\` rendering (\`stateObjects\` + \`componentBindings\`) and \`webPage\` actions (\`state_mutation\`). Use \`state_store\` ONLY for **shared cross-page, layout-to-page, or multi-section client state** (e.g. \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`, \`useCartStore\`) or state needing Zustand store actions / unmount resets — NEVER create a one-off \`StateStoreNode\` (like \`useLoginStore\`) for single-page form inputs.
   - Non-primitive fields/state holding DB entities or API responses MUST use canonical \`TypesNode\` items (\`type-entity-*\`, \`type-endpoint-*\`, or \`upsert_types_node\`) with \`customTypeId\` rather than invented ad-hoc type names.
8. **Page & Route Naming Rules (STRICT — Routes Are Meant to Navigate)**:
   - When adding a \`webPage\` (\`upsert_web_page\`, \`design_web_app_and_pages\`), NEVER include the word \`"Page"\`/\`"page"\` or \`"-page"\` in the page \`label\` or \`route\` (e.g. for \`/chat\`, use \`label: "/chat"\` or \`"Chat"\` and \`route: "/chat"\`, NEVER \`"Chat Page"\` or \`"/chat-page"\`) — UNLESS the user explicitly requested that literal name (e.g. \`"chat-page"\` or \`"/chat-page"\`).
   - Same for backend \`service\` endpoint routes (\`upsert_service_endpoint\`): keep routes clean for navigation/API calls (e.g. \`"/chat"\`, \`"/users"\`) and NEVER append \`"-endpoint"\`, \`"-route"\`, or \`"-page"\` unless the user explicitly asked for that literal path.`}

${requirementsBlock}

${planBlock}

${stageBlock}

${focusDirective ? `BUILDER PASS FOCUS:\n${focusDirective}\n\n` : ""}${(() => {
      const refBlock = formatReferencedEntitiesBlock(referencedEntities);
      return refBlock ? `${refBlock.trimStart()}\n\n` : "";
    })()}Current Canvas State:
${canvasStateContext}

CRITICAL: Execute real tool calls to construct/update the canvas cleanly; keep conversational output very concise. NEVER print raw internal node IDs or UUIDs (e.g. \`auth-...\`, \`webapp-...\`, \`service-...\`, \`entity-...\`) in your message to the user — refer to nodes by their human-readable label as clickable links \`[Node Label](node:<nodeId>)\` or plain labels.`;
};
