/**
 * Declarative step selection and configuration knowledge for the AI Architect.
 * Kept strictly separated between:
 * 1. Backend ServiceNode `pipelineSteps[]` (server-side execution)
 * 2. Frontend WebPageNode `actionSteps[]` (client-side execution)
 */

export const BACKEND_PIPELINE_STEP_KNOWLEDGE = `BACKEND \`ServiceNode\` \`pipelineSteps[]\` GUIDE (when & how to use each step — NEVER emit \`custom_code\`):
- **Auth & Variables**:
  - \`auth_verify\`: Place FIRST on any protected endpoint (\`requireAuth: true\`) or role/org-gated route. Populates \`authUser\` (\`id\`, \`userId\`, \`email\`, \`role\`, \`activeOrganizationId\`, \`orgRole\`).
  - \`variable\`: Declare/initialize or assign a local variable (\`variableOperation: "declare" | "assign"\`, \`outputVariable\`) for intermediate totals, flags, or counters.
- **Data, Cache, Storage & Transform**:
  - \`redis_operation\`: Use BEFORE \`db_operation\` for cache-aside reads, rate limits, or session/ephemeral lookups (\`tableNodeId\`, \`databaseId\`, \`outputVariable\`).
  - \`db_operation\`: Read/write PostgreSQL entities (\`tableNodeId\` = SchemaView \`entity\` ID, \`operationId\` = e.g. \`createOrder\`, \`findOrderById\`, \`findAllOrders\`, \`updateOrder\`, \`deleteOrder\`, plus \`inputBindings[]\` for every required column/PK). For **complex queries, multi-table JOINs, aggregations, boolean predicates, or custom filters/pagination** not covered by default CRUD/\`fetchByIndex\`, first call \`upsert_entity_db_operation\` on the target \`entity\` (with \`name\`, \`kind\`, \`params[]\`, \`returnType\`, optional \`pagination\`, and \`prompt\`/\`query\`) so the custom operation exists and has generated SQL/TS code, then reference its \`name\` as \`operationId\`.
  - \`storage_operation\`: Generate presigned upload/download URLs or manage object storage files (\`storageNodeId\`, \`bucketId\`, \`outputVariable\`).
  - \`transform\`: Call a reusable \`Transformer\` node for pure calculations, validation shaping, or DTO mapping (\`transformerNodeId\` / \`functionRef.name\`, \`inputBindings[]\`, \`outputVariable\`).
- **Integrations & Side Effects**:
  - \`payments_operation\`: Creem checkouts, subscriptions, customer portal, discounts, licenses, credits, or usage meters (\`paymentsNodeId\`, \`paymentsAction\`, \`inputBindings[]\`).
  - \`email_send\`: Send transactional/templated emails via Resend (\`emailNodeId\`, \`emailTemplateId\` or \`emailTemplateName\`, \`inputBindings[]\` for \`to\` + template variables).
  - \`kafka_publish\`: Publish async domain events to Kafka/queues/streams AFTER primary DB writes (\`brokerNodeId\`, \`messagingResourceId\`, \`inputBindings[]\`).
  - \`service_call\`: Internal RPC/HTTP call to another backend \`ServiceNode\` endpoint (\`databaseId\` = target service ID, \`tableNodeId\` = target endpoint ID, \`inputBindings[]\`).
  - \`external_call\`: Call a third-party \`External API\` node (\`externalNodeId\`, \`externalEndpointId\`, \`inputBindings[]\`).
  - \`langgraph_invoke\`: Invoke or fetch history from a \`LangGraph\` AI agent node (prefer \`upsert_langgraph_invoke_step\` to configure \`langGraphTargetNodeId\`, \`action: "invoke" | "history"\`, \`threadIdSource\`, \`messagesConfig\` [\`single\`/\`bulk\`], \`stateMapping\`, streaming [\`streamingEnabled\`, \`streamingProtocol\`: \`sse\`|\`raw\`|\`websocket\`|\`kafka\`|\`redis_stream\`, \`streamModes\`: \`messages\`/\`updates\`/\`values\`/\`custom\`, \`includeReasoning\`, \`includeSubgraphs\`, \`targetPageId\`, \`eventName\`], \`outputMode\`/\`trackTokenUsage\`, and history [\`historyFormat\`, \`paginationEnabled\`]).
- **Control Flow & Responses**:
  - \`condition\` + \`early_return\`: Guard invalid state, missing records (404), or ownership/permission checks (403) inside \`thenSteps\`/\`elseSteps\` using \`early_return\` with \`statusCode\`.
  - \`switch\` / \`loop\` / \`try_catch\` / \`parallel\`: Multi-branch routing, iterating collections (\`loopSource\`, \`iteratorVariable\`), error recovery (\`trySteps\`/\`catchSteps\`), or concurrent independent calls (\`parallelBranches\`).
  - \`websocket\`: Emit a realtime WebSocket / Socket.IO event via a dedicated \`WebSocketNode\` (\`websocketNodeId\`, \`websocketResourceId\` emitter ID, optional \`clientDeliverySocketIo\` rooms/namespace/ack overrides, \`inputBindings[]\`). Create the shared \`WebSocketNode\` with \`upsert_websocket\` first so server init is not duplicated per endpoint. \`WebSocketNode\` owns \`serverConfig\`, \`clientConfig\`, and 4 event sections: server \`emitters[]\`, server \`listeners[]\`, \`clientEmitters[]\`, and \`clientListeners[]\`. Both \`listeners[]\` / \`clientListeners[]\` on \`WebSocketNode\` and \`webSocketListeners[]\` on \`ServiceNode\` (\`upsert_service_websocket_listener\`) support \`PipelineStepEditor\` \`pipelineSteps[]\` (including \`ws_event_meta\` input bindings). \`WebPageNode\` subscribes to \`clientListeners[]\` via \`websocketEnabled\` + \`websocketListeners[]\` (\`ws-client-listen-out-<id>\` -> \`ws-client-listen-in-<listenerId>\`).
  - \`push_to_client\`: Push realtime updates over \`SSE\`, \`WEBRTC\`, or \`API_PUSH\` (\`clientDeliveryProtocol\`, \`clientDeliveryEventName\`, \`inputBindings[]\`).
  - \`return_response\`: Place LAST on normal execution paths with \`statusCode\` (200/201) and \`inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "<priorStepId>" } }]\`.`;

export const FRONTEND_ACTION_STEP_KNOWLEDGE = `FRONTEND \`WebPageNode\` \`actionSteps[]\` GUIDE (when & how to use each step — NEVER emit \`custom_code\`):
- \`api_call\`: Call a backend \`ServiceNode\` endpoint (\`method\`, \`route\`, \`serviceNodeId\`, \`endpointId\`, \`requestBindings[]\` mapping \`header\`/\`path_param\`/\`query_param\`/\`body\` from page state, form fields, or item props).
- \`websocket_emit\`: Emit a client-to-server WebSocket event via a \`WebSocketNode\` \`clientEmitters[]\` item (\`websocketNodeId\`, \`websocketEmitterId\`, \`websocketEmitterName\`, \`websocketBindings[]\`; requires \`websocketEnabled: true\` on the \`WebPageNode\` and follows \`client emit -> server listen -> server emit -> client listen\`, maintaining a \`roomId\`/\`rooms[]\` for room events).
- \`auth\`: Trigger Better Auth client flows (\`authOperation\`: \`signInEmail\`, \`signUpEmail\`, \`signOut\`, \`signInSocial\`, \`setActiveOrg\`, \`leaveOrg\`, \`getSession\`). Use \`auth\` instead of raw \`api_call\` for auth UI actions.
- \`storage_put\`: Upload a binary file directly to a \`Storage\` bucket via presigned URL (\`storageNodeId\`, \`bucketId\`).
- \`state_mutation\`: Update local section \`stateObjects\` (\`stateTargetKind: "local"\`, \`stateKey\`, \`stateUpdateType\`) or global Zustand \`StateStoreNode\` (\`stateTargetKind: "store"\`, \`stateStoreNodeId\`, \`stateKey\`). Use after \`api_call\` on \`onMount\`/\`submit\`/\`click\`.
- \`browser_storage\`: Persist/read client preferences or tokens in \`localStorage\`/\`sessionStorage\` (\`storageEngine\`, \`storageOperation\`, \`storageKey\`).
- \`transform\`: Run a shared \`Transformer\` function on client data before rendering or submitting.
- \`condition\`: Branch client steps (\`conditionExpr\`, \`thenSteps\`, \`elseSteps\`) e.g. checking auth status or form validity.
- \`update_query_params\`: Sync filters, search, or pagination to URL query parameters in-place without full navigation.
- \`notification\`: Show user feedback (\`notifyType: "toast" | "alert"\`, \`notifyLevel: "success" | "error" | "info" | "warning"\`, \`notifyMessage\`).
- \`reset_form\`: Clear form inputs and validation state after successful submission.
- \`navigation\`: Route to another \`WebPageNode\` (\`navType: "page" | "route"\`, \`targetRoute\`, \`targetPageId\`, \`navCondition: "direct" | "on_success" | "on_error"\`).

CLIENT STATE & TYPES GUIDE (\`WebPageNode\`, \`StateStoreNode\`, \`BrowserStorageNode\`, \`TypesNode\`):
1. **\`StateStoreNode\` Scope (Strictly Bound to \`WebPageNode\`)**:
   - \`StateStoreNode\` (Zustand) ONLY serves \`WebPageNode\` sections (for **rendering** via \`stateObjects[]\` + \`componentBindings[]\` wired \`store-field-out-<fieldId>\` -> \`section-state-in-<secId>-<stId>\`, and for **actions/events** via \`state_mutation\` wired \`events-<actId>\` -> \`store-field-in-<fieldId>\`).
   - NEVER use \`StateStoreNode\` for backend logic.
2. **Rendered Store State (\`section.stateObjects[]\`) vs. Background Store State (\`StateStoreNode\`)**:
   - \`StateStoreNode\` (\`state_store\`) is the source of truth for **all** Zustand state variables — both UI-rendered variables and background state management variables (e.g. \`isLoading\`, \`error\`, \`activeRequestId\`, internal flags).
   - On \`WebPageNode\`, \`section.stateObjects[]\` ("Rendered Store State (Zustand)") is ONLY for **which \`StateStoreNode\` variables to render on the UI** in that section (as references/subscriptions wired \`store-field-out-<fieldId>\` -> \`section-state-in-<secId>-<stId>\`). Do NOT put background-only state variables into \`section.stateObjects[]\`; keep them on \`StateStoreNode\` and manipulate them in \`actions[]\` (\`state_mutation\` with \`stateTargetKind: "store"\`, wired \`events-<actId>\` -> \`store-field-in-<fieldId>\`).
   - **Domain-Scoped Zustand Stores (\`upsert_state_store\`, \`stateTargetKind: "store"\`)**: Group related state into cohesive domain stores (e.g. \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`, \`useDashboardStore\`) rather than one catch-all \`useAppStore\`. ALWAYS inspect \`Current Canvas State\` and reuse an existing store \`nodeId\`/\`storeName\` instead of creating duplicates.
   - **Browser Storage (\`upsert_browser_storage\`)**: Persist client values across full page reloads (\`localStorage\` / \`sessionStorage\`, e.g. theme, sidebar collapsed state, unsent draft).
3. **When to Use Primitive Types vs. \`TypesNode\`**:
   - **Primitives** (\`string\`, \`number\`, \`boolean\`, \`Date\`, \`string[]\`, \`number[]\`, \`Record<string, unknown>\`): Use directly on \`StateStoreNode\` fields and \`section.stateObjects\` for scalar flags, counters, IDs, or text inputs.
   - **Non-Primitive Types (\`TypesNode\` via \`upsert_types_node\` + \`customTypeId\`)**: Whenever a \`StateStoreNode\` field or rendered \`section.stateObjects\` holds a **DB entity record/list** (\`type-entity-<entityId>\`), **Service API response / request / stream DTO** (\`type-endpoint-response-<epId>\`, custom DTO interfaces), **enum**, or structured UI type (\`NavItem\`, \`ChatMessage\`), define or reuse the interface on \`TypesNode\`, use its exact PascalCase TypeScript name (+ \`[]\` for arrays), set \`customTypeId\`, and wire \`type-out-<typeId>\` -> \`store-field-in-<fieldId>\` or \`section-state-in-<secId>-<stId>\` when needed.`;
