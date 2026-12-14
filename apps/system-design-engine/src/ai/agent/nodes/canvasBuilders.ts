import { RunnableConfig } from "@langchain/core/runnables";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { groupContextReferencesToQueryInput } from "@workspace/types";
import { detectLangGraphCheckpointerInText } from "@workspace/canvas";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation, RequirementsState } from "../../state";
import {
  ALL_EDGE_TOOLS,
  allTools,
  BACKEND_AND_INFRA_TOOLS,
  CLIENT_STATE_TYPES_TOOLS,
  connectGraphNodesTool,
  connectWebPageToZoneTool,
  ensureBetterAuthSchemaTablesOnCanvas,
  ensureLangGraphSchemaTablesOnCanvas,
  FRONTEND_AND_AUTH_TOOLS,
  FRONTEND_SECTIONS_TOOLS,
  patchNodeDataTool,
  removeGraphElementTool,
  SCHEMA_FOUNDATION_TOOLS,
  selectToolsForPlanStatus,
  snapshotToCanvasRecords,
  toActionIntentTools,
  UNIVERSAL_WIRING_AND_EDIT_TOOLS,
  upsertServiceWebSocketListenerTool,
  upsertWebSocketTool,
} from "../../tools";
import { hasLiveCanvasState, systemPromptTemplate } from "../../prompts";
import {
  fetchCanvasElements,
  fetchTargetedCanvasElements,
  formatSnapshotCanvasState,
  getConvexClient,
  type FetchedCanvasElements,
} from "../../utils";
import { SupportedChatModel } from "../../llmFactory";
import {
  getMessageToolCalls,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sliceCurrentTurnMessages,
} from "../utils";
import {
  analyzeWebPageAdditionConversationWithAI,
  analyzeZoneLayoutAdditionConversation,
  buildWebPageClarificationPrompt,
  buildZoneLayoutClarificationPrompt,
} from "../webpageClarification";
import {
  analyzeDirectComponentConflictWithAI,
  buildComponentConflictClarificationPrompt,
} from "../componentClarification";
import {
  analyzeErrorFixRequest,
  buildErrorFixClarificationPrompt,
  buildErrorFixExecutionDirective,
} from "../errorFixClarification";
import { buildDirectConnectionResolution } from "./directConnectionContext";

const FRONTEND_AUTH_INITIAL_FOCUS =
  "Focus THIS pass strictly on **Frontend & Auth Step A (Auth, Payments, Email, WebApp, WebPages)**: call `configure_auth`, `upsert_payments_node` (if billing needed), `upsert_email_node` (REQUIRED if magic link, email verification, email OTP, org invitations, or any email service is used), and `design_web_app_and_pages` to create the Next.js v16 `webApp` (`WebAppNode`) and all `webPage` routes (including zone layouts where needed). Do NOT create backend Services, `state_store`s, or page sections yet.";

const FRONTEND_TYPES_AND_STATE_FOCUS =
  "Focus THIS pass strictly on **Client Types, Shared StateStores & BrowserStorage (NO Page Sections yet)**: Inspect `Current Canvas State` (existing `TypesNode` items, `entity` tables, `service` endpoints, `webPage`s, and any existing `state_store` nodes).\n- First, ensure any non-primitive TypeScript interfaces/DTOs needed for DB entity slices or API responses (beyond `NavItem`, `ChatMessage`, and existing entity types) exist on `TypesNode` via `upsert_types_node` (reusing the existing global `types` node).\n- Second, call `upsert_state_store` **ONLY** for shared cross-page or layout state (e.g. `useAuthStore`, `useChatStore` — NEVER put single-page state in a store, NEVER create duplicate stores for an existing `storeName`, reuse its `nodeId`). For any non-primitive field (`Conversation[]`, `User`, DTOs), pass its `customTypeId` or exact `TypesNode` type name.\n- Call `upsert_browser_storage` / `upsert_custom_hook` if persistent localStorage/sessionStorage keys or reusable hooks are needed. Do NOT call `upsert_web_page_section` yet.";

const FRONTEND_SECTIONS_FOCUS =
  "Focus THIS pass strictly on **WebPage & Layout Sections, Rendering & Actions**: Inspect created `webPage` node IDs, `service` `endpointId`s, `TypesNode` item IDs, and `state_store` `nodeId`s + `fieldId`s in `Current Canvas State` and call `upsert_web_page_section` for EVERY interactive non-auth `webPage` (plus zone layouts `isLayout: true`, skipping `/not-found`).\n- Put single-page UI state in local `stateObjects[]` (`customTypeId` when non-primitive), and put cross-page/layout shared slices in store-linked `stateObjects[]` (`storeId`, `fieldId`, `customTypeId`) bound to rendering `componentBindings[]`.\n- Populate `actions[]` with explicit `event` triggers (`onMount`, `submit`, `click`, `change`, `sse`, `websocket`) and ordered declarative `actionSteps[]` (`api_call` with `method`/`route`/`serviceNodeId`/`endpointId`/`requestBindings`, `state_mutation` with `stateTargetKind: \"local\" | \"store\"`, `navigation`, `notification`, `browser_storage`, `storage_put`, `auth`, `transform` — NO `custom_code`). NEVER recreate duplicate `state_store`s.";

const BACKEND_SERVICES_FOCUS =
  "Cluster 1 nodes belong to Cluster 1. Focus THIS pass strictly on **Clusters 2–5 Step A (Backend API Services & Infra)**: create backend API `service` nodes via `upsert_service` (plus `upsert_storage_and_op_ref`, `upsert_kafka_and_events`, `upsert_external_api`, `upsert_langgraph_agent` where applicable). NEVER call `upsert_service` to represent the Next.js `webApp`.";

const BACKEND_ENDPOINTS_FOCUS =
  "Focus THIS pass strictly on **Clusters 2–5 Step B (ALL Server Endpoints & Declarative Pipeline Steps)**: Using the `service` nodeId(s) already on the canvas, call `upsert_service_endpoint` for **EVERY** `METHOD /path` endpoint needed to fulfill ALL WebPage actions, external clients, and inbound webhooks in Confirmed Requirements and the Design Plan (not just `/health`). Populate `pathParams`/`queryParams`/`requestBodyFields`, `responseBodyFields`, `requireAuth`/`requiredRoles`, concise code-free `summary` & `businessLogic`, AND ordered declarative `pipelineSteps[]` (`auth_verify`, `condition`/`early_return`, `db_operation`, `redis_operation`, `storage_operation`, `transform`, `payments_operation`, `email_send`, `kafka_publish`, `external_call`, `langgraph_invoke`, `websocket`, `push_to_client`, `return_response` with `outputVariable` and `inputBindings[]` — NO `custom_code` or raw TypeScript). When an endpoint invokes or fetches history from a `langgraph` node, call `upsert_langgraph_invoke_step` to configure streaming (`sse`/`raw`/`websocket`/`kafka`/`redis_stream`, `streamModes`, `targetPageId`, `eventName` + PageRef wiring), `messagesConfig`, `threadIdSource`, or history pagination.";

const BACKEND_REFS_FOCUS =
  "Focus THIS pass strictly on **Clusters 2–5 Step C (DB / Cache Refs & Wiring)**: Using the SchemaView `entity` IDs and Service `endpointId`s already on the canvas, call `upsert_db_ref` (with `wireToService`) for EVERY domain entity table used by your endpoints, plus `upsert_redis_cache_ref` and `upsert_transformer` where needed. If all endpoints and refs are already created, reply briefly without tool calls.";

const DIRECT_CANVAS_EDIT_FOCUS =
  "Focus strictly on executing the user's targeted canvas edit request immediately using the modern canvas tools (`connect_web_page_to_zone`, `add_web_page_action`, `rename_web_page_action`, `remove_web_page_action`, `upsert_web_page`, `upsert_web_page_section`, `upsert_service`, `upsert_service_endpoint`, `upsert_endpoint_pipeline_steps`, `upsert_langgraph_invoke_step`, `upsert_websocket`, `upsert_service_websocket_listener`, `upsert_transformer`, `update_transformer_function`, `configure_transformer_packages`, `search_npm_packages`, `run_transformer_tests`, `upsert_database_and_entity`, `upsert_db_ref`, `upsert_redis_instance_and_schema`, `connect_graph_nodes`, `patch_node_data`, `remove_graph_element`). For WebSocket tasks: use `upsert_websocket` (with `attachMode: 'attach'` + `hostServiceNodeId`, valid emitter `action` enum `'emit'|'send'|'emitWithAck'|'join'|'leave'|...` — never `action: 'io'`, `path` inside `serverConfig` — never `clientConfig.path`, and `rooms[]`/`roomId` for room events; NEVER wire `service-out` -> `ws-node-in` because `ServiceNode` has no `service-out` handle). To rename or update an existing WebSocket emitter or listener (`emitters[]`, `listeners[]`, `clientEmitters[]`, `clientListeners[]`), ALWAYS call `upsert_websocket` passing the node's `nodeId` + `label` and the item's existing `id` (or `previousName`) + new `name` so its handle, `pipelineSteps[]`, and edges are preserved (NEVER use `patch_node_data` on a `websocket` node). When connecting an **existing** WebPage action (`events-<actId>`) to an **existing** WebSocket client emitter (`ws-client-emit-in-<emitterId>`), call `connect_websocket_edge` (or `connect_graph_nodes`) (`sourceNodeId: <webPageId>`, `sourceHandle: 'events-<actId>'`, `targetNodeId: <wsNodeId>`, `targetHandle: 'ws-client-emit-in-<emitterId>'`) — this validates the edge, creates the connection, auto-adds the `websocket_emit` action step, and sets `websocketEnabled: true` on `webPage` (NEVER use `patch_node_data` on `webPage` or `websocket` just to wire an edge). When creating a new WebPage action for a WebSocket client emit, use `add_web_page_action` / `upsert_web_page_section` (`actionSteps` with `type: 'websocket_emit'`, auto-enabling `websocketEnabled: true` and wiring `events-<actId>` -> `ws-client-emit-in-<emitterId>`), and configure WebPage subscriptions via `upsert_web_page` (`websocketEnabled: true`, `websocketListeners[]`). When creating or updating a `TransformerNode`: note that `Current Canvas State` shows both the node's raw `data` JSON and its `compiledCode` (the full TypeScript file auto-generated from `packageImports`, `inputSchema`, `returnSchema`, `isAsync`, `functionName`, and `code`). To implement or update the function logic of an **existing** `TransformerNode`, ALWAYS use the dedicated `update_transformer_function` tool (NEVER use `patch_node_data` on `transformer` nodes; pass `nodeId` or `functionName` and `functionBody` with ONLY the inner function body — it preserves existing schemas/packages and returns the updated `compiledCode`). To add, update, or remove npm packages or top-level ES/TS imports (`packageImports`, e.g. importing `v4` from `uuid`) on an **existing** `TransformerNode`, ALWAYS call `configure_transformer_packages` (with `packages: [{ packageName, namedImports / defaultImport / namespaceImport }]`, plus optional `code`) — this is what generates the top-level `import` statements in `compiledCode`. When creating a **new** `TransformerNode` via `upsert_transformer`, configure `customDependencies` + `packageImports` for npm imports, `inputSchema` + `returnSchema` for typed I/O, `logicMode: 'code'`, and `code` containing **ONLY the inner function body** (statements + `return { ... };` matching `returnSchema`) — NEVER put `import`, `require(...)`, `export interface`, `export function`, `function fn(input)`, or `input.<field>` inside `code`/`functionBody`, NEVER emit placeholder `result: 'transformed'` code when real logic or an npm package was requested, reference `inputSchema` fields directly as destructured parameters (e.g. `id`, NOT `input.id`), call `packageImports` symbols directly (e.g. `v4()`), and ALWAYS `return` a plain object matching `returnSchema`; then run `run_transformer_tests` if `testCases` exist or were requested. When the user asks to connect, move, or assign a WebPage to a WebApp zone/section (e.g. \"connect the dashboard page to the webapp private section\"), ALWAYS call `connect_web_page_to_zone` (`webPageNodeId`, `zone`, optional `webAppNodeId`) — NEVER call `connect_graph_nodes`. ALWAYS inspect `Current Canvas State` first and REUSE existing nodes, `endpointId`s, and `sectionId`s instead of creating duplicates: if a matching Service endpoint (e.g. `POST /conversations`) already exists, do NOT call `upsert_service` or `upsert_service_endpoint` to create a duplicate — wire to the existing endpoint instead (or use `upsert_endpoint_pipeline_steps` / `upsert_langgraph_invoke_step` / `upsert_service_endpoint` with that exact `endpointId` when fixing/updating `pipelineSteps[]`, LangGraph streaming/history, or contract fields on that existing endpoint). When fixing `DETECTED PIPELINE / STEP ERRORS` (e.g. missing `thread_id`, missing `requestBodyFields`/`pathParams`/`queryParams`/`headers`, or unmapped `db_operation` / `langgraph_invoke` mappings): preserve all existing contract fields (`body=[...]`, `params=[...]`, `query=[...]`, `headers=[...]`) alongside any newly added fields, and preserve all existing `pipeline=[...]` steps when calling `upsert_service_endpoint` or `upsert_endpoint_pipeline_steps` (and prefer `upsert_langgraph_invoke_step` for `langgraph_invoke` streaming/messages/history updates). Remember the WebPage data model: a `webPage` holds **component sections** (`sections[]`, e.g. `\"Main Content\"` `[secId: \"...\"]`), and ALL UI state (`stateObjects[]`), actions (`actions[]`), and UI components (`componentBindings[]`) live **inside a section**. When the user asks to add a simple/demo button, control, or action on an existing WebPage (or has already @-referenced the target `webPage` in `USER-REFERENCED TARGET ENTITIES` and gives a short name like `\"demo action\"` / `\"simple action to test\"` without asking to create a separate page), DO NOT ask a multi-question form for confirmation or missing optional fields — immediately call the flat `add_web_page_action` tool (`webPageNodeId`, `sectionId`, `actionName`, `event: \"click\"`, `buttonLabel`, plus matched `method`/`route`/`serviceNodeId`/`endpointId` or `notifyMessage` if no backend endpoint is specified). It preserves the existing section, adds both the action and bound button, and auto-wires `webPage` (`events-<actionId>`) -> `service` (`endpoint-in-<endpointId>`). When the user asks to rename an existing action in a WebPage section, ALWAYS call `rename_web_page_action` (`webPageNodeId`, `sectionId`, `actionId` or `actionName`, `newActionName`) — NEVER remove and recreate the action via `remove_web_page_action` + `add_web_page_action`, because that destroys existing `actionSteps`, bindings, and connected edges. When the user asks to delete or remove an action from a WebPage section, ALWAYS call `remove_web_page_action` (`webPageNodeId`, `sectionId`, `actionId` or `actionName`) — NEVER call `remove_graph_element` on the `webPage` node or any other parent node when removing a sub-item (action, button, section, endpoint, step, or column). Use `upsert_web_page_section` when creating a new section or complex multi-state/multi-step sections (`stateObjects[]`, `sidebar`, `chat`). Never use `patch_node_data` to overwrite `webPage` `sections` when adding actions. When adding a new endpoint via `upsert_service_endpoint` while an `AuthNode` (`auth`) already exists on the canvas, set `requireAuth: true` (and `auth_verify` step as needed) unless the user explicitly requested a public/unauthenticated endpoint. Keep endpoint routes clean for navigation/calls (never append `-endpoint`, `-route`, or `-page` unless the user explicitly asked for that literal path). When adding a new `webPage`, NEVER default it to `private` ignoring auth protection: respect the user's chosen visibility (`public` vs `private`) and access control (`private`, `role-gated`, `org-gated`, `payment-gated`), and ensure `AuthNode`, `auth -> webApp`, and protected zones are configured before adding protected pages (leave unrelated existing nodes untouched). Also on WebPage nodes, `label` and `route` are unified as the route itself (e.g. `label: \"/chat\"`, `route: \"/chat\"`, or for dynamic routes `label: \"/c/[id]\"`, `route: \"/c/[id]\"`, with `pathParams`/`queryParams` configured for dynamic segments or query strings). NEVER include `'Page'`/`'page'` or `'-page'` in a `webPage` `label` or `route` (NEVER `\"Chat Page\"` or `\"/chat-page\"`) unless the user explicitly asked for a literal `-page` name like `\"chat-page\"`.";

function detectBetterAuthConfigFromSpecs(
  requirements: RequirementsState | undefined,
  planContent: string,
): {
  enabled: boolean;
  isOrgEnabled: boolean;
  teamsEnabled: boolean;
  plugins: string[];
  hasPasskey: boolean;
  hasMagicLink: boolean;
  hasTwoFactor: boolean;
} {
  const req = requirements ?? DEFAULT_REQUIREMENTS;
  const combined = [
    ...req.functional,
    ...req.nonFunctional,
    ...req.assumptions,
    planContent,
  ].join("\n");
  const nfrJoined = req.nonFunctional.join(" | ");
  const explicitlyPublic =
    /\bpublic\s*\/\s*unsecured\b/i.test(nfrJoined) &&
    !/\bprotected\s*\/\s*hybrid\b/i.test(nfrJoined) &&
    !/\bbetterauth\b/i.test(nfrJoined);

  const hasAuthSignals =
    !explicitlyPublic &&
    (/\b(betterauth|better_auth|protected\s*\/\s*hybrid|role-based\s*access|rbac|organizations?\s*\/\s*multi-tenant|two-?factor|2fa|passkey|magic\s*link|oauth)\b/i.test(
      combined,
    ) ||
      /\|\s*(?:private|role-gated|org-gated|payment-gated)\b/i.test(
        req.functional.join("\n"),
      ));

  const isOrgEnabled =
    /\b(organizations?\s*\/\s*multi-tenant|org-gated|organization\.enabled|\borganization\b[^.\n]*\bmember\b)\b/i.test(
      combined,
    );
  const teamsEnabled = /\b(teamMember|\bteams\b)\b/i.test(combined);
  const hasRbac = /\b(role-based\s*access|rbac|role-gated)\b/i.test(combined);
  const hasPasskey = /\bpasskey\b/i.test(combined);
  const hasMagicLink = /\bmagic\s*link\b/i.test(combined);
  const hasTwoFactor = /\b(two-?factor|2fa|twoFactor)\b/i.test(combined);

  const plugins = ["bearer", "jwt"];
  if (isOrgEnabled) plugins.push("organization");
  if (hasRbac) plugins.push("admin");
  if (hasPasskey) plugins.push("passkey");
  if (hasMagicLink) plugins.push("magicLink");
  if (hasTwoFactor) plugins.push("twoFactor");

  return {
    enabled: hasAuthSignals,
    isOrgEnabled,
    teamsEnabled,
    plugins,
    hasPasskey,
    hasMagicLink,
    hasTwoFactor,
  };
}

function detectLangGraphConfigFromSpecs(
  requirements: RequirementsState | undefined,
  planContent: string,
): { enabled: boolean; checkpointer: "postgres" | "redis" | "memory" } {
  const req = requirements ?? DEFAULT_REQUIREMENTS;
  const combined = [
    ...req.functional,
    ...req.nonFunctional,
    ...req.assumptions,
    planContent,
  ].join("\n");
  return detectLangGraphCheckpointerInText(combined);
}

export function createCanvasBuilderNodes(
  llm: SupportedChatModel,
  semanticMatcherLlm?: SupportedChatModel,
) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  async function runCanvasBuilder(
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
    opts: {
      nodeName: string;
      tools: ReturnType<typeof selectToolsForPlanStatus>;
      focusDirective?: string;
      preloadedFullContext?: string;
      usePreloadedContext?: boolean;
    },
  ) {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;

    let liveCanvasContext =
      opts.usePreloadedContext && opts.preloadedFullContext
        ? opts.preloadedFullContext
        : state.canvasStateContext ?? "";
    const hasTargetedRefs =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0 &&
      (state.directCanvasEdit || !state.planMode);
    if (!opts.usePreloadedContext && state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        let snapshot = hasTargetedRefs
          ? await fetchTargetedCanvasElements(
              convex,
              state.projectId,
              groupContextReferencesToQueryInput(state.referencedEntities),
            )
          : await fetchCanvasElements(convex, state.projectId);

        // In Stage 1, deterministically provision canonical BetterAuth and LangGraph checkpointer
        // tables upfront so FK targets and system schemas exist immediately and LLM turns
        // focus on domain/application tables.
        if (opts.nodeName === "schemaBuilder" && plan.status === "approved") {
          const authCfg = detectBetterAuthConfigFromSpecs(
            state.requirements,
            plan.content,
          );
          if (authCfg.enabled) {
            const { nodes, edges } = snapshotToCanvasRecords(snapshot);
            const hasUserEntity = nodes.some(
              (n) =>
                n.type === "entity" &&
                String(n.data?.tableName || n.data?.label || "").toLowerCase() === "user",
            );
            if (!hasUserEntity) {
              await ensureBetterAuthSchemaTablesOnCanvas({
                convex,
                projectId: state.projectId,
                nodes,
                edges,
                isOrgEnabled: authCfg.isOrgEnabled,
                teamsEnabled: authCfg.teamsEnabled,
                enabledPlugins: authCfg.plugins,
                providers: {
                  emailPassword: { enabled: true, requireVerification: false, minLength: 8 },
                  magicLink: authCfg.hasMagicLink,
                  passkey: authCfg.hasPasskey,
                },
              });
              snapshot = await fetchCanvasElements(convex, state.projectId);
            }
          }

          const lgCfg = detectLangGraphConfigFromSpecs(
            state.requirements,
            plan.content,
          );
          if (
            lgCfg.enabled &&
            (lgCfg.checkpointer === "postgres" || lgCfg.checkpointer === "redis")
          ) {
            const { nodes, edges } = snapshotToCanvasRecords(snapshot);
            const targetName =
              lgCfg.checkpointer === "redis"
                ? "langgraph_checkpoints"
                : "checkpoints";
            const hasCheckpointerEntity = nodes.some(
              (n) =>
                (n.type === "entity" || n.type === "redis_schema") &&
                String(n.data?.tableName || n.data?.label || "").toLowerCase() ===
                targetName,
            );
            if (!hasCheckpointerEntity) {
              await ensureLangGraphSchemaTablesOnCanvas({
                convex,
                projectId: state.projectId,
                nodes,
                edges,
                checkpointerType: lgCfg.checkpointer,
              });
              snapshot = await fetchCanvasElements(convex, state.projectId);
            }
          }
        }

        const fetchedState = formatSnapshotCanvasState(snapshot);
        if (hasLiveCanvasState(fetchedState) || !hasLiveCanvasState(liveCanvasContext)) {
          liveCanvasContext = fetchedState;
        }
      } catch {
        // Fallback to initial context
      }
    }

    const verification = state.verificationResult;
    const isVerificationRepair =
      (state.verifyRetries ?? 0) > 0 &&
      Boolean(verification && !verification.passed);
    const feedbackItems =
      verification && !verification.passed
        ? verification.missingItems.length > 0
          ? verification.missingItems
          : verification.summary
            ? [verification.summary]
            : []
        : [];
    const verificationDirective =
      isVerificationRepair && feedbackItems.length > 0
        ? `\n\nVERIFICATION FEEDBACK (fix ONLY these missing/broken items from the previous pass):\n- ${feedbackItems.join("\n- ")}`
        : "";
    const combinedFocusDirective =
      [opts.focusDirective, verificationDirective].filter(Boolean).join("") ||
      undefined;

    const systemMsg = new SystemMessage(
      systemPromptTemplate(
        liveCanvasContext,
        state.requirements,
        plan,
        state.phase,
        state.priorPhasesContext,
        combinedFocusDirective,
        state.directCanvasEdit,
        state.referencedEntities,
      ),
    );
    const repairFeedbackMessages =
      isVerificationRepair && feedbackItems.length > 0
        ? [
            new HumanMessage(
              `Verification failed on the previous attempt. Fix ONLY the following issues on the live canvas now using tool calls (update existing nodes/edges in place; do not create duplicates):\n- ${feedbackItems.join("\n- ")}`,
            ),
          ]
        : [];
    const response = await invokeWithToolsRecovery(
      llm,
      toActionIntentTools(opts.tools),
      [systemMsg, ...sliceCurrentTurnMessages(state.messages, 6), ...repairFeedbackMessages],
      config,
    );
    const hasTools = getMessageToolCalls(response).length > 0;
    return {
      messages: [response],
      activeBuilder: opts.nodeName,
      ...(opts.nodeName === "frontendAuthBuilder" && hasTools
        ? { frontendToolTurns: 1 }
        : {}),
      ...(opts.nodeName === "backendBuilder" && hasTools
        ? { backendToolTurns: 1 }
        : {}),
      ...(opts.nodeName === "clientStateBuilder" && hasTools
        ? { clientStateToolTurns: 1 }
        : {}),
    };
  }

  const schemaBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "schemaBuilder",
      tools: [
        ...SCHEMA_FOUNDATION_TOOLS,
        connectGraphNodesTool,
        patchNodeDataTool,
        removeGraphElementTool,
      ],
    });

  const frontendAuthBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "frontendAuthBuilder",
      tools: [
        ...FRONTEND_AND_AUTH_TOOLS,
        ...UNIVERSAL_WIRING_AND_EDIT_TOOLS,
      ],
      focusDirective: FRONTEND_AUTH_INITIAL_FOCUS,
    });

  const clientStateBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const turn = state.clientStateToolTurns ?? 0;
    const isSectionsPass = turn >= 1;
    return runCanvasBuilder(state, config, {
      nodeName: "clientStateBuilder",
      tools: [
        ...(isSectionsPass ? FRONTEND_SECTIONS_TOOLS : CLIENT_STATE_TYPES_TOOLS),
        connectGraphNodesTool,
        patchNodeDataTool,
      ],
      focusDirective: isSectionsPass
        ? FRONTEND_SECTIONS_FOCUS
        : FRONTEND_TYPES_AND_STATE_FOCUS,
    });
  };

  const backendBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const turn = state.backendToolTurns ?? 0;
    const focusDirective =
      turn === 0
        ? BACKEND_SERVICES_FOCUS
        : turn === 1
          ? BACKEND_ENDPOINTS_FOCUS
          : BACKEND_REFS_FOCUS;
    return runCanvasBuilder(state, config, {
      nodeName: "backendBuilder",
      tools: [
        ...BACKEND_AND_INFRA_TOOLS,
        ...UNIVERSAL_WIRING_AND_EDIT_TOOLS,
      ],
      focusDirective,
    });
  };

  const wiringBuilder = (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) =>
    runCanvasBuilder(state, config, {
      nodeName: "wiringBuilder",
      tools: selectToolsForPlanStatus("nodes_approved"),
    });

  const canvasAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;

    let liveCanvasContext = state.canvasStateContext ?? "";
    let fullSnapshot: FetchedCanvasElements | undefined;
    const hasTargetedRefs =
      Array.isArray(state.referencedEntities) &&
      state.referencedEntities.length > 0 &&
      (state.directCanvasEdit || !state.planMode);
    if ((state.directCanvasEdit || state.planMode === false) && state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        const snapshot = hasTargetedRefs
          ? await fetchTargetedCanvasElements(
              convex,
              state.projectId,
              groupContextReferencesToQueryInput(state.referencedEntities),
            )
          : await fetchCanvasElements(convex, state.projectId);
        fullSnapshot = snapshot;
        const fetchedState = formatSnapshotCanvasState(snapshot);
        if (hasLiveCanvasState(fetchedState) || !hasLiveCanvasState(liveCanvasContext)) {
          liveCanvasContext = fetchedState;
        }
      } catch {
        // Fallback to state context
      }
    }

    const isVerificationRepair =
      (state.verifyRetries ?? 0) > 0 &&
      Boolean(state.verificationResult && !state.verificationResult.passed);

    let focusDirective = state.directCanvasEdit ? DIRECT_CANVAS_EDIT_FOCUS : undefined;
    if (state.directCanvasEdit && !isVerificationRepair) {
      const errorFixAnalysis = analyzeErrorFixRequest(
        state.messages,
        liveCanvasContext,
      );
      if (errorFixAnalysis.status === "needs_clarification") {
        const clarificationPrompt = new SystemMessage(
          buildErrorFixClarificationPrompt({
            errors: errorFixAnalysis.errors,
            ambiguousErrors: errorFixAnalysis.ambiguousErrors,
          }),
        );
        const response = await invokeTextOnlyLLM(
          llm,
          [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
          config,
        );
        return {
          messages: [response],
          activeBuilder: "canvasAgent",
        };
      }

      if (errorFixAnalysis.status === "ready_to_fix") {
        focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}${buildErrorFixExecutionDirective(
          errorFixAnalysis,
        )}`;
      } else {
        const webPageAnalysis = await analyzeWebPageAdditionConversationWithAI(
          state.messages,
          liveCanvasContext,
          semanticMatcherLlm,
          state.referencedEntities,
        );
      if (
        webPageAnalysis.status === "needs_webapp_selection" ||
        webPageAnalysis.status === "existing_page_conflict" ||
        webPageAnalysis.status === "needs_visibility" ||
        webPageAnalysis.status === "needs_access_control" ||
        webPageAnalysis.status === "needs_page_details"
      ) {
        const clarificationPrompt = new SystemMessage(
          buildWebPageClarificationPrompt({
            analysis: webPageAnalysis,
            canvasStateContext: liveCanvasContext,
          }),
        );
        const response = await invokeTextOnlyLLM(
          llm,
          [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
          config,
        );
        return {
          messages: [response],
          activeBuilder: "canvasAgent",
        };
      }

      if (webPageAnalysis.status === "ready") {
        const updateTargetNote =
          webPageAnalysis.mode === "update_existing" && webPageAnalysis.existingPage
            ? `\n- UPDATE EXISTING PAGE IN PLACE: reuse existing \`nodeId: "${webPageAnalysis.existingPage.id}"\` (\`route: "${webPageAnalysis.existingPage.route}"\`) instead of creating a duplicate node or route.`
            : "";
        const targetWebAppNote = webPageAnalysis.targetWebApp
          ? `\n- TARGET WEBAPP: Attach this \`webPage\` to existing \`webAppNodeId: "${webPageAnalysis.targetWebApp.id}"\` ("${webPageAnalysis.targetWebApp.label}").`
          : webPageAnalysis.noWebAppExists
            ? `\n- NO WEBAPP EXISTS YET: Create a Next.js \`webApp\` node via \`upsert_web_app\` (or let \`upsert_web_page\` auto-create a default one) before/when adding this \`webPage\`.`
            : "";
        const accessInstruction =
          webPageAnalysis.visibility === "public"
            ? `\n\nCONFIRMED WEBPAGE ACCESS (${webPageAnalysis.pageHint}):${updateTargetNote}${targetWebAppNote}\n- The user confirmed this webpage is **public** (\`accessType: "public"\`, \`requireAuth: false\`, \`zoneId: "public"\`).\n- Ensure a \`webApp\` exists (create one with \`upsert_web_app\` if missing), create/update and wire the \`webPage\` into the \`public\` zone (\`public-in\`), and call \`upsert_web_page_section\` for the page's requested requirements, \`stateObjects[]\`, \`componentBindings[]\`, and \`actions[]\` (\`actionSteps[]\`). On \`webPage\` nodes \`label\` and \`route\` are unified as the route itself (e.g. use \`label: "/chat"\`, \`route: "/chat"\`, or \`label: "/c/[id]"\`, \`route: "/c/[id]"\`), and NEVER include "Page"/"page" or "-page" unless the user explicitly asked for a literal \`-page\` route like \`"chat-page"\`. Keep your reply concise and scoped ONLY to this webpage.`
            : `\n\nCONFIRMED WEBPAGE ACCESS (${webPageAnalysis.pageHint}):${updateTargetNote}${targetWebAppNote}\n- The user confirmed this webpage is **private** with access control: "${webPageAnalysis.accessControlSummary}" (target \`accessType: "${webPageAnalysis.suggestedAccessType}"\`).\n- MANDATORY AUTH PROTECTION CHECKLIST (never ignore auth protection):\n  1. Inspect Current Canvas State: if no \`auth\` node (\`AuthNode\`) exists on the canvas yet, FIRST call \`configure_auth\` (or \`upsert_auth_node\`) to configure BetterAuth v1.6 protection (plus \`rbac\` roles if \`role-gated\`, or \`organization.enabled: true\` if \`org-gated\`), and ensure \`/login\` + \`/register\` public pages exist on \`webApp\`.\n  2. If \`AuthNode\` already exists and lacks required \`rbac.roles\` (for \`role-gated\`) or \`organization.enabled\` (for \`org-gated\`), update it via \`configure_auth\` / \`upsert_auth_node\`.\n  3. If \`payment-gated\`, ensure a \`payments\` node (\`upsert_payments_node\`) with the required plans exists and is linked to \`AuthNode\`.\n  4. Ensure \`webApp\` has a matching protected zone (\`private\`, \`roles\`, \`org\`, or \`billing\` with \`accessType: "protected"\`) via \`upsert_web_app\` / \`manage_web_app_zone\`, and ensure \`auth -> webApp\` (\`auth-out -> auth-in\`) is connected.\n  5. Call \`upsert_web_page\` with \`webAppNodeId\`, the protected \`zoneId\`, \`accessType: "${webPageAnalysis.suggestedAccessType}"\`, \`requireAuth: true\`, and \`allowedRoles\` / \`allowedOrgRoles\` / \`requiredPlans\` as applicable (do NOT include "Page"/"page" or "-page" in \`label\` or \`route\` unless the user explicitly asked for e.g. \`"chat-page"\`), AND call \`upsert_web_page_section\` for the page's requested requirements, \`stateObjects[]\`, \`componentBindings[]\`, and \`actions[]\` (\`actionSteps[]\`). Keep your reply concise and scoped ONLY to this webpage.`;
        focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}${accessInstruction}`;
      } else {
        const layoutAnalysis = analyzeZoneLayoutAdditionConversation(
          state.messages,
          liveCanvasContext,
        );
        if (
          layoutAnalysis.status === "needs_webapp_selection" ||
          layoutAnalysis.status === "needs_layout_details" ||
          layoutAnalysis.status === "existing_layout_conflict"
        ) {
          const clarificationPrompt = new SystemMessage(
            buildZoneLayoutClarificationPrompt({ analysis: layoutAnalysis }),
          );
          const response = await invokeTextOnlyLLM(
            llm,
            [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
            config,
          );
          return {
            messages: [response],
            activeBuilder: "canvasAgent",
          };
        }

        if (layoutAnalysis.status === "ready_layout") {
          const appNote = layoutAnalysis.targetWebApp
            ? `\n- TARGET WEBAPP: Attach this layout to \`webAppNodeId: "${layoutAnalysis.targetWebApp.id}"\` ("${layoutAnalysis.targetWebApp.label}").`
            : layoutAnalysis.noWebAppExists
              ? `\n- NO WEBAPP EXISTS YET: Create a Next.js \`webApp\` via \`upsert_web_app\` (or let \`upsert_web_page\` auto-create one) before/when adding this layout.`
              : "";
          const updateNote =
            layoutAnalysis.mode === "update_existing" && layoutAnalysis.existingLayout
              ? `\n- UPDATE EXISTING LAYOUT IN PLACE: Reuse \`nodeId: "${layoutAnalysis.existingLayout.id}"\`.`
              : "";
          const navVariantNote = layoutAnalysis.layoutNavVariant
            ? `, \`layoutNavVariant: "${layoutAnalysis.layoutNavVariant}"\``
            : "";
          focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED ZONE / SECTION LAYOUT (${layoutAnalysis.pageHint}):${updateNote}${appNote}\n- Target zone: \`zoneId: "${layoutAnalysis.targetZoneId}"\` (${layoutAnalysis.isProtectedZone ? "protected" : "public"}).\n- Call \`upsert_web_page\` with \`isLayout: true\`, \`label: "layout"\`, \`zoneId: "${layoutAnalysis.targetZoneId}"\`, \`accessType: "${layoutAnalysis.isProtectedZone ? "private" : "public"}"\`${navVariantNote}.\n- If the user requested layout navigation customizations, \`SidebarActionButton\` items (\`itemType: "action"\`, \`actionName\`, \`actionId\`), \`stateObjects[]\`, or persistent **actions/events** (\`onMount\`, \`click\`, \`submit\`, \`sse\`, \`websocket\` + \`actionSteps[]\`), call \`upsert_web_page_section\` on the layout \`nodeId\` (and wire any matching Service endpoints automatically).`;
        } else {
        const componentConflict = await analyzeDirectComponentConflictWithAI(
          state.messages,
          liveCanvasContext,
          semanticMatcherLlm,
          state.referencedEntities,
        );
        if (
          componentConflict.status === "existing_component_conflict" ||
          componentConflict.status === "needs_service_details" ||
          componentConflict.status === "needs_transformer_details" ||
          componentConflict.status === "needs_endpoint_details" ||
          componentConflict.status === "needs_component_details"
        ) {
          const clarificationPrompt = new SystemMessage(
            buildComponentConflictClarificationPrompt(
              componentConflict,
              liveCanvasContext,
            ),
          );
          const response = await invokeTextOnlyLLM(
            llm,
            [clarificationPrompt, ...sliceCurrentTurnMessages(state.messages, 6)],
            config,
          );
          return {
            messages: [response],
            activeBuilder: "canvasAgent",
          };
        }
        if (componentConflict.status === "update_existing") {
          const parentNote = componentConflict.parentServiceId
            ? ` on parent service \`nodeId: "${componentConflict.parentServiceId}"\``
            : "";
          focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nUPDATE EXISTING COMPONENT IN PLACE:\n- The user chose to update the existing ${componentConflict.kind} (\`id: "${componentConflict.existingId}"\`, "${componentConflict.existingLabel}"${parentNote}) in place rather than creating a duplicate. Reuse that exact \`nodeId\` / \`endpointId\` / table name and leave unrelated nodes untouched.`;
        } else if (componentConflict.status === "ready") {
          if (componentConflict.kind === "service") {
            const labelNote = componentConflict.targetLabel
              ? ` (${componentConflict.targetLabel})`
              : "";
            focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED SERVICE REQUIREMENTS${labelNote}:\n- User requirements & config:\n${componentConflict.combinedDetails}\n- Call \`upsert_service\` applying the confirmed runtime (\`techStack\`), \`port\`, \`cors\`, \`enableWebSocket\`, \`enableSse\`, \`interServiceProtocol\`, and any additional config via \`patch_node_data\` (e.g. allowed origins / rate limits / env vars).\n- For EVERY endpoint requested by the user, call \`upsert_service_endpoint\` on that \`serviceNodeId\` with full \`requestBodyFields\`/\`responseBodyFields\`, \`requireAuth\` (protected vs public), \`requiredRoles\` if specified, concise \`businessLogic\`, and ordered \`pipelineSteps[]\`. Keep your reply concise and scoped ONLY to this service.`;
          } else if (componentConflict.kind === "transformer") {
            const labelNote = componentConflict.targetLabel
              ? ` (${componentConflict.targetLabel})`
              : "";
            focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED TRANSFORMER REQUIREMENTS${labelNote}:\n- User requirements & config:\n${componentConflict.combinedDetails}\n- If an external npm package was requested and its exact package name/version is uncertain, call \`search_npm_packages\` first.\n- Call \`upsert_transformer\` configuring the node's declarative fields (the UI/compiler algorithm auto-generates top-level \`import\` statements, \`Input\`/\`Output\` TypeScript interfaces, and the outer \`export [async] function <functionName>({ ... })\` wrapper from these, as previewed in \`compiledCode\` in \`Current Canvas State\`):\n  - \`functionName\`, \`label\`, \`scope\` (default \`"global"\` unless local was requested)\n  - \`customDependencies\` + \`packageImports\` for any external npm packages & imported symbols (e.g. \`packageImports: [{ packageName: "uuid", namedImports: ["v4"] }]\`)\n  - \`inputSchema\` (confirmed input variables, or \`[]\` if none) and \`returnSchema\` (confirmed output variables)\n  - \`logicMode: "code"\` with \`code\` containing **ONLY the inner function body** (or \`logicMode: "natural_language"\` + \`prompt\` if only a natural-language prompt was given):\n    - **NEVER** write \`import ...\`, \`require(...)\`, \`export interface ...\`, \`export function ...\`, or \`const input = {}\` inside \`code\` — call imported symbols directly by their \`packageImports\` identifier (e.g. \`v4()\`) and reference \`inputSchema\` fields directly as destructured parameters (e.g. \`id\`, NOT \`input.id\`).\n    - **IMPORTANT: \`code\` MUST ALWAYS \`return\` a plain object** matching \`returnSchema\` (e.g. \`return { id: newUuid };\` — NEVER return a primitive, \`null\`, \`undefined\`, or an array, even when \`returnSchema\` has only 1 field or is empty).\n  - \`testCases\` (1–2 representative test cases with \`label\`, \`inputs\`, and \`expectedOutput\` or \`expectedPattern\` regex to assert the requirement).\n- If the user chose to reuse/import another existing transformer on the canvas, ALSO call \`connect_graph_nodes\` wiring that existing transformer's \`transformer-out\` handle to the new transformer's \`transformer-in\` handle (\`sourceHandle: "transformer-out"\`, \`targetHandle: "transformer-in"\`).\n- After \`upsert_transformer\` (and any wiring), call \`run_transformer_tests\` with the created \`nodeId\` to execute and verify the generated logic (and fix \`code\` if any test fails). Keep your reply concise and scoped ONLY to this transformer.`;
          } else {
            const epName =
              [componentConflict.method, componentConflict.route].filter(Boolean).join(" ") ||
              "requested endpoint";
            const authDirective =
              componentConflict.endpointVisibility === "public"
                ? "- Route access confirmed **public** (`requireAuth: false`). Do NOT require auth verification on this route."
                : `- Route access confirmed **protected**: "${componentConflict.accessControlSummary}" (\`requireAuth: true\`, include \`auth_verify\` at the start of \`pipelineSteps[]\`, and set \`requiredRoles\` if roles were specified). If no \`auth\` node (\`AuthNode\`) exists on the canvas yet, ensure \`configure_auth\` / \`upsert_auth_node\` configures auth protection first.`;
            focusDirective = `${DIRECT_CANVAS_EDIT_FOCUS}\n\nCONFIRMED ENDPOINT REQUIREMENTS (\`${epName}\`):\n- User requirements & detailed action:\n${componentConflict.combinedDetails}\n${authDirective}\n- Call \`upsert_service_endpoint\` on the appropriate \`serviceNodeId\` with complete \`pathParams\`/\`queryParams\`/\`requestBodyFields\`, \`responseBodyFields\`, concise \`businessLogic\`, and ordered declarative \`pipelineSteps[]\` implementing the detailed action. Keep your reply concise and scoped ONLY to this endpoint.`;
          }
        }
        }
      }
      }
    }

    const latestUserText = (() => {
      const turnMsgs = sliceCurrentTurnMessages(state.messages ?? []);
      const lastHuman = [...turnMsgs]
        .reverse()
        .find((m) => m.type === "human" || m._getType() === "human");
      if (!lastHuman) return "";
      return typeof lastHuman.content === "string"
        ? lastHuman.content
        : JSON.stringify(lastHuman.content ?? "");
    })();
    const isDirectZoneWireRequest =
      (state.directCanvasEdit || state.planMode === false) &&
      /\b(?:connect|move|wire|assign|attach|link|put)\b/i.test(latestUserText) &&
      /\b(?:private|protected|public|zone|webapp)\b/i.test(latestUserText) &&
      /\b(?:section|zone|area)\b/i.test(latestUserText) &&
      !/\b(?:endpoint|service|api|button|action|store|state|database|db|kafka|redis|transformer|hook)\b/i.test(
        latestUserText,
      );

    let directConnectionResolution =
      !isDirectZoneWireRequest &&
      (state.directCanvasEdit || state.planMode === false) &&
      fullSnapshot
        ? buildDirectConnectionResolution({
            userText: latestUserText,
            referencedEntities: state.referencedEntities,
            snapshot: fullSnapshot,
          })
        : undefined;

    if (
      directConnectionResolution?.isDirectConnection &&
      !directConnectionResolution.resolvedAllEndpoints &&
      hasTargetedRefs &&
      state.projectId &&
      state.convexUrl
    ) {
      try {
        const convex = getConvexClient(state);
        const expandedSnapshot = await fetchCanvasElements(convex, state.projectId);
        fullSnapshot = expandedSnapshot;
        const fetchedState = formatSnapshotCanvasState(expandedSnapshot);
        if (hasLiveCanvasState(fetchedState)) {
          liveCanvasContext = fetchedState;
        }
        directConnectionResolution = buildDirectConnectionResolution({
          userText: latestUserText,
          referencedEntities: state.referencedEntities,
          snapshot: expandedSnapshot,
        });
      } catch {
        // Keep targeted snapshot fallback
      }
    }

    const wsSubItemRefs = (state.referencedEntities ?? []).filter(
      (r): r is Extract<typeof r, { kind: "subItem" }> =>
        r.kind === "subItem" && r.parentNodeType === "websocket",
    );
    const isDirectWebSocketSubItemEdit =
      !isDirectZoneWireRequest &&
      !directConnectionResolution?.isDirectConnection &&
      wsSubItemRefs.length > 0 &&
      (state.directCanvasEdit || state.planMode === false) &&
      !/\b(?:add|create|remove|delete|drop|connect|wire|link)\b/i.test(
        latestUserText.replace(/@[^\s]+/g, " "),
      );

    const wsSubItemDirective = isDirectWebSocketSubItemEdit
      ? `\n\nTARGETED WEBSOCKET ITEM UPDATE (do NOT call \`patch_node_data\` or \`inspect_canvas_graph\`):\n${wsSubItemRefs
          .map((ref) => {
            const sectionKey = /client\s*emitters/i.test(ref.path)
              ? "clientEmitters"
              : /client\s*(?:consumers|listeners)/i.test(ref.path)
                ? "clientListeners"
                : /server\s*emitters/i.test(ref.path)
                  ? "emitters"
                  : "listeners";
            return `- Call \`upsert_websocket\` with \`nodeId: "${ref.parentNodeId}"\`, \`label: "${ref.parentNodeName}"\`, and \`${sectionKey}: [{ id: "${ref.id}", previousName: "${ref.name}", name: "<new name from user>" }]\` (preserving existing IDs, \`pipelineSteps[]\`, and edges).`;
          })
          .join("\n")}`
      : "";

    const hasApprovedMiniDesign =
      state.planMode === false && plan.status === "approved";
    const req = state.requirements;
    const miniDesignPrefix = hasApprovedMiniDesign
      ? `MINI-DESIGN EXECUTION MODE: Implement the approved Mini-Design below completely and accurately on the live canvas, then verify all connections and rules.\n\nAPPROVED MINI-DESIGN:\n${plan.content}\n\nCONFIRMED REQUIREMENTS:\n- Functional: ${req?.functional?.join("; ") || "none"}\n- Non-Functional: ${req?.nonFunctional?.join("; ") || "none"}\n- Assumptions: ${req?.assumptions?.join("; ") || "none"}\n\n`
      : "";
    const directModePrefix =
      !hasApprovedMiniDesign && state.planMode === false
        ? "DIRECT COMMAND MODE (Plan Mode OFF): Execute the user's instructions directly on the live canvas using the available tools, and respond concisely.\n\n"
        : "";
    const connectionResolutionSuffix = directConnectionResolution?.directive
      ? `\n\n${directConnectionResolution.directive}`
      : "";
    const effectiveFocusDirective =
      miniDesignPrefix ||
      directModePrefix ||
      focusDirective ||
      connectionResolutionSuffix ||
      wsSubItemDirective
        ? `${miniDesignPrefix}${directModePrefix}${focusDirective ?? DIRECT_CANVAS_EDIT_FOCUS}${connectionResolutionSuffix}${wsSubItemDirective}`
        : undefined;

    const focusedEdgeTools = ALL_EDGE_TOOLS.filter((t) => t.name !== "delete_graph_edge");

    return runCanvasBuilder(state, config, {
      nodeName: "canvasAgent",
      tools: isDirectZoneWireRequest
        ? [connectWebPageToZoneTool]
        : directConnectionResolution?.resolvedAllEndpoints
          ? focusedEdgeTools
          : isDirectWebSocketSubItemEdit
            ? [upsertWebSocketTool, upsertServiceWebSocketListenerTool]
            : state.directCanvasEdit || state.planMode === false
              ? allTools
              : selectToolsForPlanStatus(plan.status),
      focusDirective: effectiveFocusDirective,
      preloadedFullContext: liveCanvasContext,
      usePreloadedContext: Boolean(directConnectionResolution?.resolvedAllEndpoints),
    });
  };

  return {
    schemaBuilder,
    frontendAuthBuilder,
    backendBuilder,
    clientStateBuilder,
    wiringBuilder,
    canvasAgent,
  };
}
