/**
 * Declarative step selection and configuration knowledge for the AI Architect.
 * Kept strictly separated between:
 * 1. Backend ServiceNode `pipelineSteps[]` (server-side execution)
 * 2. Frontend WebPageNode `actionSteps[]` (client-side execution)
 */

export const BACKEND_PIPELINE_STEP_KNOWLEDGE = `BACKEND \`ServiceNode\` \`pipelineSteps[]\` GUIDE (when & how to use each step — NEVER emit \`custom_code\`):
- **Auth & Variables**:
  - \`auth_verify\`: Place FIRST on any protected endpoint (\`requireAuth: true\`) or role/org-gated route. Populates \`authUser\` (\`id\`, \`userId\`, \`email\`, \`role\`, \`activeOrganizationId\`, \`orgRole\`).
  - \`variable\`: Declare/initialize or mutate a local variable (\`variableOperation: "declare" | "mutate"\`, \`outputVariable\`) for intermediate totals, flags, or counters.
- **Data, Cache, Storage & Transform**:
  - \`redis_operation\`: Use BEFORE \`db_operation\` for cache-aside reads, rate limits, or session/ephemeral lookups (\`tableNodeId\`, \`databaseId\`, \`outputVariable\`).
  - \`db_operation\`: Read/write PostgreSQL entities (\`tableNodeId\` = SchemaView \`entity\` ID, \`operationId\` = e.g. \`createOrder\`, \`findOrderById\`, \`findAllOrders\`, \`updateOrder\`, \`deleteOrder\`, plus \`inputBindings[]\` for every required column/PK).
  - \`storage_operation\`: Generate presigned upload/download URLs or manage object storage files (\`storageNodeId\`, \`bucketId\`, \`outputVariable\`).
  - \`transform\`: Call a reusable \`Transformer\` node for pure calculations, validation shaping, or DTO mapping (\`transformerNodeId\` / \`functionRef.name\`, \`inputBindings[]\`, \`outputVariable\`).
- **Integrations & Side Effects**:
  - \`payments_operation\`: Creem checkouts, subscriptions, customer portal, discounts, licenses, credits, or usage meters (\`paymentsNodeId\`, \`paymentsAction\`, \`inputBindings[]\`).
  - \`email_send\`: Send transactional/templated emails via Resend (\`emailNodeId\`, \`emailTemplateId\` or \`emailTemplateName\`, \`inputBindings[]\` for \`to\` + template variables).
  - \`kafka_publish\`: Publish async domain events to Kafka/queues/streams AFTER primary DB writes (\`brokerNodeId\`, \`messagingResourceId\`, \`inputBindings[]\`).
  - \`service_call\`: Internal RPC/HTTP call to another backend \`ServiceNode\` endpoint (\`databaseId\` = target service ID, \`tableNodeId\` = target endpoint ID, \`inputBindings[]\`).
  - \`external_call\`: Call a third-party \`External API\` node (\`externalNodeId\`, \`externalEndpointId\`, \`inputBindings[]\`).
  - \`langgraph_invoke\`: Invoke or fetch history from a \`LangGraph\` AI agent node (\`langgraphTargetNodeId\`, \`langGraphAction: "invoke" | "history"\`, \`langGraphThreadIdSource\`, \`langGraphMessagesConfig\`, \`langGraphStateMapping\`, streaming flags).
- **Control Flow & Responses**:
  - \`condition\` + \`early_return\`: Guard invalid state, missing records (404), or ownership/permission checks (403) inside \`thenSteps\`/\`elseSteps\` using \`early_return\` with \`statusCode\`.
  - \`switch\` / \`loop\` / \`try_catch\` / \`parallel\`: Multi-branch routing, iterating collections (\`loopCollectionSource\`, \`loopItemVar\`), error recovery (\`trySteps\`/\`catchSteps\`), or concurrent independent calls (\`parallelBranches\`).
  - \`push_to_client\`: Push realtime updates over \`WEBSOCKET\` or \`SSE\` (\`clientDeliveryProtocol\`, \`clientDeliveryEventName\`, \`inputBindings[]\`).
  - \`return_response\`: Place LAST on normal execution paths with \`statusCode\` (200/201) and \`inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "<priorStepId>" } }]\`.`;

export const FRONTEND_ACTION_STEP_KNOWLEDGE = `FRONTEND \`WebPageNode\` \`actionSteps[]\` GUIDE (when & how to use each step — NEVER emit \`custom_code\`):
- \`api_call\`: Call a backend \`ServiceNode\` endpoint (\`method\`, \`route\`, \`serviceNodeId\`, \`endpointId\`, \`requestBindings[]\` mapping \`header\`/\`path_param\`/\`query_param\`/\`body\` from page state, form fields, or item props).
- \`auth\`: Trigger Better Auth client flows (\`authOperation\`: \`signInEmail\`, \`signUpEmail\`, \`signOut\`, \`signInSocial\`, \`setActiveOrg\`, \`leaveOrg\`, \`getSession\`). Use \`auth\` instead of raw \`api_call\` for auth UI actions.
- \`storage_put\`: Upload a binary file directly to a \`Storage\` bucket via presigned URL (\`storageNodeId\`, \`bucketId\`).
- \`state_mutation\`: Update local section \`stateObjects\` (\`stateTargetKind: "local"\`, \`stateKey\`, \`stateUpdateType\`) or global Zustand \`StateStoreNode\` (\`stateTargetKind: "store"\`, \`stateStoreNodeId\`, \`stateKey\`). Use after \`api_call\` on \`onMount\`/\`submit\`/\`click\`.
- \`browser_storage\`: Persist/read client preferences or tokens in \`localStorage\`/\`sessionStorage\` (\`storageEngine\`, \`storageOperation\`, \`storageKey\`).
- \`transform\`: Run a shared \`Transformer\` function on client data before rendering or submitting.
- \`condition\`: Branch client steps (\`conditionExpr\`, \`thenSteps\`, \`elseSteps\`) e.g. checking auth status or form validity.
- \`update_query_params\`: Sync filters, search, or pagination to URL query parameters in-place without full navigation.
- \`notification\`: Show user feedback (\`notifyType: "toast" | "alert"\`, \`notifyLevel: "success" | "error" | "info" | "warning"\`, \`notifyMessage\`).
- \`reset_form\`: Clear form inputs and validation state after successful submission.
- \`navigation\`: Route to another \`WebPageNode\` (\`navType: "page" | "route"\`, \`targetRoute\`, \`targetPageId\`, \`navCondition: "direct" | "on_success" | "on_error"\`).`;
