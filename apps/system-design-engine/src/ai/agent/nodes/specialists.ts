import { RunnableConfig } from "@langchain/core/runnables";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
  SPECIALIST_AGENT_KINDS,
  groupContextReferencesToQueryInput,
  type ArchitectDispatchStepRecord,
  type ArchitectStepDecision,
  type SpecialistAgentKind,
  type SpecialistTaskSpec,
} from "@workspace/types";
import {
  BACKEND_NODE_API_GATEWAY,
  BACKEND_NODE_AUTH,
  BACKEND_NODE_CUSTOM_TYPES,
  BACKEND_NODE_DATABASE,
  BACKEND_NODE_DB_REF,
  BACKEND_NODE_EMAIL,
  BACKEND_NODE_ENTITY,
  BACKEND_NODE_EVENTSTREAM,
  BACKEND_NODE_EXTERNAL,
  BACKEND_NODE_HOOK,
  BACKEND_NODE_IDENTITY_PROVIDER,
  BACKEND_NODE_KAFKA,
  BACKEND_NODE_LANGGRAPH,
  BACKEND_NODE_LANGGRAPH_STEP,
  BACKEND_NODE_LLM,
  BACKEND_NODE_LOAD_BALANCER,
  BACKEND_NODE_MCP_SERVER,
  BACKEND_NODE_PAGE_REF,
  BACKEND_NODE_PAYMENTS,
  BACKEND_NODE_PUBSUB,
  BACKEND_NODE_QUEUE,
  BACKEND_NODE_REDIS_CACHE,
  BACKEND_NODE_REDIS_INSTANCE,
  BACKEND_NODE_REDIS_PUBSUB,
  BACKEND_NODE_REDIS_SCHEMA,
  BACKEND_NODE_REDIS_STREAMS,
  BACKEND_NODE_SEARCH_INDEX,
  BACKEND_NODE_SERVERLESS,
  BACKEND_NODE_SERVICE,
  BACKEND_NODE_SQS,
  BACKEND_NODE_STORAGE,
  BACKEND_NODE_STORAGE_OPERATION_REF,
  BACKEND_NODE_TRANSFORMER,
  BACKEND_NODE_TRANSFORMER_REF,
  BACKEND_NODE_VECTOR_DB_REF,
  BACKEND_NODE_WEB_PAGE,
  BACKEND_NODE_WEBHOOK,
  BACKEND_NODE_WEBRTC,
  BACKEND_NODE_WEBSOCKET,
  BACKEND_NODE_WORKER,
  SOCKET_IO_ACTIONS,
  SOCKET_IO_ROOM_ACTIONS,
  WEB_PAGE_IN_HANDLE,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_LISTENER_MODES,
} from "@workspace/canvas";
import { z } from "zod";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import { SupportedChatModel } from "../../llmFactory";
import {
  addWebPageActionTool,
  ALL_EDGE_TOOLS,
  configureAuthTool,
  configureTransformerPackagesTool,
  connectHookEdgeTool,
  designWebAppAndPagesTool,
  inspectCanvasGraphTool,
  inspectStudioTreeTool,
  manageWebAppZoneTool,
  mutateStudioNodeTool,
  patchNodeDataTool,
  removeGraphElementTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  renameWebPageActionTool,
  runTransformerTestsTool,
  searchNpmPackagesTool,
  toActionIntentTools,
  updateTransformerFunctionTool,
  upsertAuthNodeTool,
  formatNodeSchemaContextForSpecialist,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
  upsertDatabaseAndEntityTool,
  upsertDbRefTool,
  upsertEntityDbOperationTool,
  upsertEmailNodeTool,
  upsertEndpointPipelineStepsTool,
  upsertExternalApiTool,
  upsertKafkaAndEventsTool,
  upsertLangGraphAgentTool,
  upsertLangGraphInvokeStepTool,
  upsertLangGraphStudioGraphTool,
  upsertPageRefTool,
  upsertPaymentsNodeTool,
  upsertRedisCacheRefTool,
  upsertRedisInstanceAndSchemaTool,
  upsertServiceEndpointTool,
  upsertServiceTool,
  upsertServiceWebSocketListenerTool,
  upsertServiceWebRtcListenerTool,
  upsertStateStoreTool,
  upsertStorageAndOpRefTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertTransformerTool,
  upsertTypesNodeTool,
  upsertVectorDbRefTool,
  upsertWebAppTool,
  upsertWebPageSectionTool,
  upsertWebPageTool,
  upsertWebRtcTool,
  upsertWebSocketTool,
} from "../../tools";
import { sliceAuthAndWebAppContext } from "../../tools/action-generators/canvasSlice";
import { snapshotToCanvasRecords } from "../../tools/shared";
import {
  fetchCanvasElements,
  fetchTargetedCanvasElements,
  formatSnapshotCanvasState,
  getConvexClient,
} from "../../utils";
import { hasLiveCanvasState, PLATFORM_STACK_CAPABILITIES } from "../../prompts";
import {
  getMessageToolCalls,
  invokeStructuredOutputLLM,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
  sliceCurrentTurnMessages,
} from "../utils";
import {
  formatFeatureRoadmapChecklist,
  getActiveFeatureProgress,
} from "../featureSlices";
import type { StructuredToolInterface } from "@langchain/core/tools";

export const MAX_ARCHITECT_DISPATCHES = 16;

interface SpecialistNodeDefinition {
  nodeName: string;
  architectSummary: string;
  fallbackPattern: RegExp;
  tools: StructuredToolInterface[];
  systemPrompt: string;
}

const taskSchema = z.object({
  specialist: z.enum(SPECIALIST_AGENT_KINDS),
  instruction: z.string(),
  targetNodeIds: z.array(z.string()).optional(),
});

const architectStepDecisionSchema = z.object({
  action: z.enum(["dispatch", "verify"]),
  task: taskSchema.optional(),
  rationale: z.string().optional(),
});

const legacyArchitectQueueSchema = z.object({
  tasks: z.array(taskSchema),
  rationale: z.string().optional(),
});

export const SPECIALIST_CONFIGS: Record<
  SpecialistAgentKind,
  SpecialistNodeDefinition
> = {
  database: {
    nodeName: "databaseAgent",
    architectSummary: `${BACKEND_NODE_DATABASE}, ${BACKEND_NODE_ENTITY}, ${BACKEND_NODE_DB_REF} (SQL/NoSQL tables, columns, FKs, service DB refs).`,
    fallbackPattern: /\b(database|postgres|sql|mongo|table|schema|entity|entities|column|foreign\s*key|db_ref|db)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertDatabaseAndEntityTool,
      upsertEntityDbOperationTool,
      upsertDbRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Database & Entity Specialist Agent**.
You own ONLY \`${BACKEND_NODE_DATABASE}\`, \`${BACKEND_NODE_ENTITY}\`, and \`${BACKEND_NODE_DB_REF}\` nodes.
RULES:
1. Reuse existing \`entity\` / \`database\` nodes; define complete typed columns (\`isPrimaryKey\`, \`isNullable\`, \`unique\`, \`relations\`).
2. **SchemaView FIRST (Step 1)**: When building DB schemas before \`service\` nodes exist, ONLY create/update SchemaView \`database\` and \`entity\` nodes via \`upsert_database_and_entity\` — do NOT create GraphView \`db_ref\` nodes yet.
3. **Custom DB Operations & Complex Queries**: Use \`upsert_entity_db_operation\` (or \`dbOperations[]\` on \`upsert_database_and_entity\`) to create complex queries, multi-table JOINs, aggregations, boolean predicates, or paginated custom queries with \`name\`, \`kind\`, typed \`params[]\`, \`returnType\`, optional \`pagination\`, and a detailed \`prompt\`/\`query\`.
4. **GraphView \`db_ref\` (Step 5)**: Only create/attach \`db_ref\` nodes via \`upsert_db_ref\` (with \`wireToService\`) AFTER the target \`service\` node and its endpoints exist and their \`pipelineSteps[]\` need DB operations.
5. Never modify protected system tables (\`user\`, \`session\`, LangGraph checkpointers).`,
  },
  cache: {
    nodeName: "cacheAgent",
    architectSummary: `${BACKEND_NODE_REDIS_INSTANCE}, ${BACKEND_NODE_REDIS_SCHEMA}, ${BACKEND_NODE_REDIS_CACHE}, ${BACKEND_NODE_VECTOR_DB_REF}, ${BACKEND_NODE_SEARCH_INDEX}.`,
    fallbackPattern: /\b(redis|cache|ttl|vector|embedding|pgvector|qdrant|pinecone|search_index|elasticsearch)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertRedisInstanceAndSchemaTool,
      upsertRedisCacheRefTool,
      upsertVectorDbRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Cache & Vector/Search Specialist Agent**.
You own ONLY \`${BACKEND_NODE_REDIS_INSTANCE}\`, \`${BACKEND_NODE_REDIS_SCHEMA}\`, \`${BACKEND_NODE_REDIS_CACHE}\`, \`${BACKEND_NODE_VECTOR_DB_REF}\`, and \`${BACKEND_NODE_SEARCH_INDEX}\` nodes.
RULES:
1. Reuse existing Redis/Vector/Search node IDs; configure TTL, key patterns, and index dimensions cleanly.
2. Create SchemaView \`redis_instance\` / \`redis_schema\` first when needed; only create GraphView \`redis_cache\` / \`vector_db_ref\` / \`search_index\` refs AFTER the target \`service\` node exists (during Step 5 pipeline configuration).
3. Bind vector or search index config with \`upsert_vector_db_ref\` or \`patch_node_data\`.`,
  },
  storage: {
    nodeName: "storageAgent",
    architectSummary: `${BACKEND_NODE_STORAGE}, ${BACKEND_NODE_STORAGE_OPERATION_REF} (buckets, uploads, presigned URLs, blob ops).`,
    fallbackPattern: /\b(storage|s3|r2|bucket|blob|upload|file|attachment|presigned)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertStorageAndOpRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Object Storage Specialist Agent**.
You own ONLY \`${BACKEND_NODE_STORAGE}\` and \`${BACKEND_NODE_STORAGE_OPERATION_REF}\` nodes.
RULES:
1. Reuse existing storage bucket nodes and configure bucket policy/CORS/operations via \`upsert_storage_and_op_ref\`.`,
  },
  messaging: {
    nodeName: "messagingAgent",
    architectSummary: `${BACKEND_NODE_KAFKA}, ${BACKEND_NODE_SQS}, ${BACKEND_NODE_PUBSUB}, ${BACKEND_NODE_QUEUE}, ${BACKEND_NODE_EVENTSTREAM}, ${BACKEND_NODE_REDIS_PUBSUB}, ${BACKEND_NODE_REDIS_STREAMS} (async brokers, queues, topics, consumers).`,
    fallbackPattern: /\b(kafka|sqs|pubsub|pub\/sub|queue|dead\s*letter|dlq|eventstream|redis-pubsub|redis-streams|topic|consumer|producer|broker)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertKafkaAndEventsTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Async Messaging & Queue Specialist Agent**.
You own ONLY async broker/queue nodes: \`${BACKEND_NODE_KAFKA}\`, \`${BACKEND_NODE_SQS}\`, \`${BACKEND_NODE_PUBSUB}\`, \`${BACKEND_NODE_QUEUE}\`, \`${BACKEND_NODE_EVENTSTREAM}\`, \`${BACKEND_NODE_REDIS_PUBSUB}\`, \`${BACKEND_NODE_REDIS_STREAMS}\`.
RULES:
1. Use \`upsert_kafka_and_events\` for Kafka topics, schemas, producers, and consumer \`pipelineSteps[]\`.
2. For \`${BACKEND_NODE_SQS}\`, \`${BACKEND_NODE_PUBSUB}\`, \`${BACKEND_NODE_QUEUE}\`, \`${BACKEND_NODE_REDIS_PUBSUB}\`, and \`${BACKEND_NODE_REDIS_STREAMS}\`, configure queues/channels/visibility/DLQ cleanly via \`patch_node_data\`.`,
  },
  websocket: {
    nodeName: "websocketAgent",
    architectSummary: `${BACKEND_NODE_WEBSOCKET} (Socket.IO/WS rooms, namespaces, 4 sections) + ${BACKEND_NODE_WEBRTC} (mesh/sfu, ICE, data/media channels, 4 sections) + ServiceNode listeners + WebPage emit actions & subscriptions.`,
    fallbackPattern: /\b(websocket|socket\.io|ws|webrtc|stun|turn|ice|peer|datachannel|realtime|room|client\s*emit|server\s*emit|client\s*listen|server\s*listen)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertWebSocketTool,
      upsertServiceWebSocketListenerTool,
      upsertWebRtcTool,
      upsertServiceWebRtcListenerTool,
      addWebPageActionTool,
      upsertWebPageTool,
    ],
    systemPrompt: `You are the **Realtime (WebSocket & WebRTC) Specialist Agent**.
You own \`${BACKEND_NODE_WEBSOCKET}\`, \`${BACKEND_NODE_WEBRTC}\`, \`${BACKEND_NODE_SERVICE}.webSocketListeners[]\`, \`${BACKEND_NODE_SERVICE}.webRtcListeners[]\`, and the \`${BACKEND_NODE_WEB_PAGE}\` realtime bindings (\`add_web_page_action\` with \`websocket_emit\`/\`webrtc_emit\` and \`upsert_web_page\` \`websocketEnabled\`/\`websocketListeners[]\`).
STRICT RULES:
1. Use \`upsert_websocket\` / \`upsert_service_websocket_listener\` for WebSockets and \`upsert_webrtc\` / \`upsert_service_webrtc_listener\` for WebRTC (reusing existing \`nodeId\` if present).
2. \`attachMode: "attach"\` sets \`hostServiceNodeId\`; \`"standalone"\` uses \`standalonePort\`. Put \`path\` on \`serverConfig.path\` (or \`rtcServerConfig.path\`, NEVER invent \`clientConfig.path\`). Use \`engine: "socket.io"\` (rooms/namespaces/acks; \`adapter: "redis"\` for multi-instance scaling) or \`"ws"\` (raw frames, no rooms).
3. **Events vs Rooms**: Use **events** (\`name\`, e.g. \`chat.send\`, \`message.new\`) for *what* happened; use **rooms** (\`rooms[]\`, \`exceptRooms[]\`, \`socketIo.roomsSource\`, e.g. \`room:\${roomId}\`, \`user:\${userId}\`) for *who* receives it.
4. **\`io\` vs \`socket\` vs \`client\` scopes**:
   - Server \`emitters[]\`: use \`scope: "io"\` for global/room-targeted pushes (\`emit\`, \`emitWithAck\`, \`send\`, \`socketsJoin\`, \`socketsLeave\`, \`fetchSockets\`, \`disconnectSockets\`, \`serverSideEmit\`) and \`scope: "socket"\` for current-connection actions (\`join\`, \`leave\`, \`broadcast\` to exclude sender, \`disconnect\`).
   - \`clientEmitters[]\`: use \`scope: "client"\` only (\`io\`, \`connect\`, \`disconnect\`, \`close\`, \`emit\`, \`emitWithAck\`, \`send\`) — NEVER put \`rooms\` or \`exceptRooms\` on client emitters (clients emit events to server; server handles \`join\`/\`leave\`/room broadcast).
   - Valid emitter \`action\` values: ${SOCKET_IO_ACTIONS.join(", ")} — NEVER use \`action: "io"\`, \`"socket"\`, or \`"client"\`.
5. Valid listener modes: ${WEBSOCKET_LISTENER_MODES.join(", ")}.
6. Enforce connection-first (\`serverConfig.enabled: true\`, \`clientConfig.enabled: true\`) and bidirectional flow: \`clientEmitters[]\` -> server \`listeners[]\` -> server \`emitters[]\` -> \`clientListeners[]\`. For WebRTC, configure \`topology\` (\`mesh\`/\`sfu\`), \`signalingTransport\`, \`rtcServerConfig.iceServers\`, \`rtcClientConfig\` media capabilities, and \`rtcEmitters\`/\`rtcListeners\`/\`rtcClientEmitters\`/\`rtcClientListeners\`.
7. **WebPage Emitters & Subscriptions**: Whenever a \`${BACKEND_NODE_WEB_PAGE}\` triggers a \`clientEmitters[]\` / \`rtcClientEmitters[]\` event, configure the \`${BACKEND_NODE_WEB_PAGE}\` action via \`add_web_page_action\` (passing \`websocketNodeId\`/\`websocketEmitterId\`/\`websocketEmitterName\` or \`webrtcNodeId\`/\`webrtcEmitterId\`/\`webrtcEmitterName\`, which adds \`websocket_emit\`/\`webrtc_emit\`, enables \`websocketEnabled\`/\`webrtcEnabled\`, and wires \`events-<actId>\` -> \`ws-client-emit-in-<ceId>\`/\`webrtc-client-emit-in-<ceId>\`). For inbound \`clientListeners[]\` subscriptions on a \`${BACKEND_NODE_WEB_PAGE}\`, call \`upsert_web_page\` with \`websocketEnabled: true\` and \`websocketListeners: [{ websocketNodeId, websocketListenerId, eventName }]\`.
8. For any room action (${SOCKET_IO_ROOM_ACTIONS.join(", ")}) or room broadcast, ALWAYS maintain a room ID via \`rooms[]\`, \`socketIo.roomsSource\`, or a \`roomId\` field in \`payloadFields\`.
9. Server/client listener \`pipelineSteps[]\` follow PipelineStepEditor schemas (support \`ws_event_meta\` bindings).`,
  },
  transformer: {
    nodeName: "transformerAgent",
    architectSummary: `${BACKEND_NODE_TRANSFORMER}, ${BACKEND_NODE_TRANSFORMER_REF} (typed pure TS functions, npm packages, vitest test cases).`,
    fallbackPattern: /\b(transformer|transform\s*node|npm|package|compile\s*code|uuid|zod\s*transform|test\s*cases?)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertTransformerTool,
      updateTransformerFunctionTool,
      configureTransformerPackagesTool,
      searchNpmPackagesTool,
      runTransformerTestsTool,
    ],
    systemPrompt: `You are the **Transformer Code Specialist Agent**.
You own ONLY \`${BACKEND_NODE_TRANSFORMER}\` and \`${BACKEND_NODE_TRANSFORMER_REF}\` nodes.
STRICT RULES:
1. Use \`upsert_transformer\` for new nodes, \`configure_transformer_packages\` for npm \`packageImports\`, and \`update_transformer_function\` for \`functionBody\` updates.
2. Put ONLY the inner function body in \`code\`/\`functionBody\` (reference \`inputSchema\` fields directly, never wrap with \`import\`/\`export\`/\`input.\`).
3. Run \`run_transformer_tests\` whenever \`testCases\` exist or were requested.`,
  },
  langgraph: {
    nodeName: "langgraphAgent",
    architectSummary: `${BACKEND_NODE_LANGGRAPH}, ${BACKEND_NODE_LANGGRAPH_STEP}, ${BACKEND_NODE_LLM}, ${BACKEND_NODE_MCP_SERVER}, and langgraph_invoke endpoint step bindings.`,
    fallbackPattern: /\b(langgraph|ai\s*agent|llm|mcp|agent\s*workflow|checkpointer|thread_id|messagesconfig|stream)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertLangGraphAgentTool,
      upsertLangGraphStudioGraphTool,
      upsertLangGraphInvokeStepTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **LangGraph & AI Agent Specialist**.
You own ONLY \`${BACKEND_NODE_LANGGRAPH}\`, \`${BACKEND_NODE_LANGGRAPH_STEP}\`, \`${BACKEND_NODE_LLM}\`, \`${BACKEND_NODE_MCP_SERVER}\`, and \`langgraph_invoke\` pipeline step bindings.
RULES:
1. Configure graph nodes/edges and checkpointer (\`postgres\`/\`redis\`/\`memory\`) via \`upsert_langgraph_agent\` / \`upsert_langgraph_studio_graph\`.
2. Configure streaming (\`sse\`/\`websocket\`/\`raw\`), \`threadIdSource\`, \`messagesConfig\`, and history via \`upsert_langgraph_invoke_step\`.`,
  },
  service: {
    nodeName: "serviceAgent",
    architectSummary: `${BACKEND_NODE_SERVICE}, REST endpoints & declarative pipelineSteps[], ${BACKEND_NODE_WORKER}, ${BACKEND_NODE_SERVERLESS}.`,
    fallbackPattern: /\b(service|endpoint|api|rest|route|pipeline|worker|serverless|handler|microservice)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertServiceTool,
      upsertServiceEndpointTool,
      upsertEndpointPipelineStepsTool,
      patchNodeDataTool,
      removeGraphElementTool,
    ],
    systemPrompt: `You are the **Service & Compute Specialist Agent**.
You own ONLY \`${BACKEND_NODE_SERVICE}\` (REST endpoints & \`pipelineSteps[]\`), \`${BACKEND_NODE_WORKER}\`, and \`${BACKEND_NODE_SERVERLESS}\` nodes.
STRICT RULES:
1. Reuse existing \`serviceNodeId\` and \`endpointId\` from Live Canvas State whenever possible.
2. Never emit \`custom_code\` in \`pipelineSteps[]\` — use declarative steps (\`auth_verify\`, \`db_operation\`, \`redis_operation\`, \`storage_operation\`, \`transform\`, \`kafka_publish\`, \`sse\`, \`websocket_emit\`, \`webrtc_emit\`, \`webhook_push\`, \`langgraph_invoke\`, \`return_response\`) with \`inputBindings[]\` and \`outputVariable\`.
3. Never use \`upsert_service\` to represent a Next.js \`webApp\`. Only delete leaf sub-items, never parent nodes unless instructed.
4. **Better Auth + Next.js Rule**: NEVER create custom \`/api/auth/*\` endpoints (\`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/signup\`, \`/api/auth/signout\`, \`/api/auth/callback\`, \`/api/auth/session\`) on a \`ServiceNode\` when Better Auth \`AuthNode\` is used — connecting \`AuthNode\` -> \`WebAppNode\` automatically generates \`app/api/auth/[...all]/route.ts\` (\`toNextJsHandler(auth)\`) to handle all sign-in, sign-up, sign-out, OAuth callback, and session flows. Only create \`ServiceNode\` endpoints for application/domain APIs (protected via \`requireAuth: true\` + \`auth_verify\`).`,
  },
  auth: {
    nodeName: "authAgent",
    architectSummary: `${BACKEND_NODE_AUTH}, ${BACKEND_NODE_IDENTITY_PROVIDER} (BetterAuth, OAuth, RBAC, organization).`,
    fallbackPattern: /\b(auth|betterauth|better-auth|oauth|rbac|identity_provider|login|signin|sign-in|signup|sign-up|register|session|protected|private|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|requireauth|auth_verify|jwt|bearer)\b/i,
    tools: [
      inspectCanvasGraphTool,
      configureAuthTool,
      upsertAuthNodeTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Auth & Identity Specialist Agent**.
You own ONLY \`${BACKEND_NODE_AUTH}\` and \`${BACKEND_NODE_IDENTITY_PROVIDER}\`.
RULES:
1. Configure BetterAuth via \`configure_auth\` / \`upsert_auth_node\`, covering all \`AuthConfig\` sections when needed: \`providers\` (\`emailPassword\` password rules/verification/rateLimit, \`oauthProviders\`, \`magicLink\`, \`passkey\`, \`twoFactor\`, \`accountLinking\`), \`redirects\` & \`trustedOrigins\`, \`session\` (lifetime, \`cookieCache\`, \`claims[]\`), \`secondaryStorage\` (Redis), \`jwtConfig\`, \`serviceAuthStrategy\`, \`revocationCheck\`, \`rbac\`, \`organization\` (and \`invitationsConfig\`), \`plugins\`, \`hooks[]\`, and \`additionalUserTables\`.
2. **Better Auth + Next.js Integration**: Connecting \`AuthNode\` -> \`WebAppNode\` (\`auth-out\` -> \`auth-in\`) automatically generates \`lib/auth.ts\`, \`app/api/auth/[...all]/route.ts\` (\`toNextJsHandler(auth)\`), \`lib/auth-client.ts\`, and server session helpers (\`auth.api.getSession\`). Therefore, \`/api/auth/*\` routes (including \`redirects.callbackUrl: "/api/auth/callback"\`, sign-in, sign-up, and sign-out) are handled automatically by Better Auth's catch-all route — NEVER create them as \`WebPage\` nodes or custom \`ServiceNode\` endpoints.`,
  },
  payments: {
    nodeName: "paymentsAgent",
    architectSummary: `${BACKEND_NODE_PAYMENTS} (Creem plans, subscriptions, billing).`,
    fallbackPattern: /\b(payments?|billing|subscription|plan|creem|stripe)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertPaymentsNodeTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Payments Specialist Agent**.
You own ONLY \`${BACKEND_NODE_PAYMENTS}\`.
RULES:
1. Configure plans, pricing, and billing settings via \`upsert_payments_node\`.`,
  },
  email: {
    nodeName: "emailAgent",
    architectSummary: `${BACKEND_NODE_EMAIL} (Resend outbound/inbound email & mailbox).`,
    fallbackPattern: /\b(email|smtp|resend|mailer|mailbox|magic\s*link)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertEmailNodeTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Email Specialist Agent**.
You own ONLY \`${BACKEND_NODE_EMAIL}\`.
RULES:
1. Configure email providers, outbound/inbound templates, and \`authNodeId\` linking via \`upsert_email_node\`.`,
  },
  gatewayExternal: {
    nodeName: "gatewayExternalAgent",
    architectSummary: `${BACKEND_NODE_API_GATEWAY}, ${BACKEND_NODE_LOAD_BALANCER}, ${BACKEND_NODE_WEBHOOK}, ${BACKEND_NODE_EXTERNAL}.`,
    fallbackPattern: /\b(gateway|load_balancer|webhook|external\s*api)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertExternalApiTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **Gateway & External APIs Specialist Agent**.
You own ONLY \`${BACKEND_NODE_API_GATEWAY}\`, \`${BACKEND_NODE_LOAD_BALANCER}\`, \`${BACKEND_NODE_WEBHOOK}\`, and \`${BACKEND_NODE_EXTERNAL}\`.
RULES:
1. Configure external REST APIs via \`upsert_external_api\` and gateway/load-balancer/webhook nodes via \`patch_node_data\`.`,
  },
  webApp: {
    nodeName: "webAppAgent",
    architectSummary: `webApp (Next.js WebAppNode, port 3000, security zones public/private/protected, zone creation, Studio themeTokens & customComponents).`,
    fallbackPattern: /\b(webapp|web\s*app|zone|protected\s*zone|public\s*zone|theme|palette|custom\s*component)\b/i,
    tools: [
      inspectCanvasGraphTool,
      inspectStudioTreeTool,
      designWebAppAndPagesTool,
      upsertWebAppTool,
      manageWebAppZoneTool,
      upsertStudioThemeAndComponentsTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **WebAppNode Specialist Agent**.
You own ONLY \`webApp\` (\`WebAppNode\`, port 3000), its security \`zones[]\`, and WebApp-level Webpage Studio \`themeTokens\` / \`customComponents\`.
STRICT RULES:
1. To create or update the \`webApp\` node, ALWAYS call \`upsert_web_app\` (or \`design_web_app_and_pages\` when creating a WebApp together with pages/zones) — NEVER call \`patch_node_data\` to create a node or with a guessed \`nodeId\`.
2. Add, update, or nest security zones (\`public\`, \`private\`, \`roles\`, \`org\`, \`billing\`) via \`manage_web_app_zone\` or \`upsert_web_app\`. \`"private"\` is the default root protected zone (no \`parentId\`); any \`parentId\` on a nested zone MUST reference an existing protected zone \`id\` in \`zones[]\` (e.g. \`"private"\`), NEVER the \`auth\` node or \`"auth"\` unless an \`"auth"\` zone is explicitly defined in \`zones[]\`.
3. To configure Studio theme tokens (\`presetId\`, \`light\`/\`dark\` colors, \`radiusRem\`, \`fontSans\`, \`fontMono\`, \`darkModeDefault\`) or reusable Studio \`customComponents\`, use \`upsert_studio_theme_and_components\`.`,
  },
  webPage: {
    nodeName: "webPageAgent",
    architectSummary: `${BACKEND_NODE_WEB_PAGE}, ${BACKEND_NODE_PAGE_REF} (routes, zone layouts, page sections, hookRefs & localHooks, UI actions/components, rendered stateObjects[], and Webpage Studio v2 node trees).`,
    fallbackPattern: /\b(webpage|web\s*page|page|layout|section|button|action|ui|click|submit|form|studio|frame|responsive|sidebar|topbar)\b/i,
    tools: [
      inspectCanvasGraphTool,
      inspectStudioTreeTool,
      upsertWebPageTool,
      addWebPageActionTool,
      removeWebPageActionTool,
      removeWebPageComponentTool,
      renameWebPageActionTool,
      upsertWebPageSectionTool,
      upsertStudioTreeTool,
      mutateStudioNodeTool,
      upsertStudioThemeAndComponentsTool,
      upsertStateStoreTool,
      upsertCustomHookTool,
      connectHookEdgeTool,
      upsertPageRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **WebPageNode Specialist Agent**.
You own ONLY \`${BACKEND_NODE_WEB_PAGE}\`, \`${BACKEND_NODE_PAGE_REF}\`, page \`sections[]\`, \`actions[]\`, section \`hookRefs[]\` / \`localHooks[]\`, page \`localHooks[]\`, Webpage Studio v2 trees (\`StudioFrameNode\`/\`StudioComponentNode\`/\`StudioChildrenSlotNode\`), and WebPage \`websocketEnabled\` / \`websocketListeners[]\` / \`webrtcEnabled\` / \`webrtcListeners[]\`.
STRICT RULES:
1. On \`${BACKEND_NODE_WEB_PAGE}\`, \`label\` and \`route\` are unified as the route path (e.g. \`"/"\`, \`"/chat"\`, \`"/c/[id]"\`). Never add \`-page\`. **NEVER create \`WebPageNode\`s for \`/api/*\` paths** (e.g. \`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/callback\`, \`/api/auth/signout\`) — \`/api/*\` are API route handlers, NOT UI pages; Better Auth's catch-all \`/api/auth/[...all]\` route is auto-generated when \`AuthNode\` connects to \`WebAppNode\`.
2. **Better Auth Client Flows on WebPages**: For login, signup, sign-out, OAuth social sign-in, or org actions inside \`actions[]\` (e.g. on \`/login\`, \`/register\`, or a layout sidebar/topbar), ALWAYS use declarative \`type: "auth"\` steps (\`authOperation\`: \`"signInEmail"\`, \`"signUpEmail"\`, \`"signOut"\`, \`"signInSocial"\`, \`"setActiveOrg"\`, \`"leaveOrg"\`, \`"getSession"\`, with \`authEmailSource\`/\`authPasswordSource\`/\`authNameSource\`/\`authCallbackUrl\` and \`onSuccessSteps\`/\`onErrorSteps\`), which compile to \`authClient.*\` calls — NEVER use \`type: "api_call"\` to \`/api/auth/*\`. Note that \`/login\` and \`/register\` pages without custom sections automatically render Better Auth's built-in \`authClient\` form.
3. For single button/action additions on an existing section, prefer \`add_web_page_action\`. For WebSocket or WebRTC emit actions, pass \`websocketNodeId\`/\`websocketEmitterId\`/\`websocketEmitterName\` (\`type: "websocket_emit"\`) or \`webrtcNodeId\`/\`webrtcEmitterId\`/\`webrtcEmitterName\` (\`type: "webrtc_emit"\`). For auth button actions, pass \`authOperation\`.
3. To remove a UI component from a WebPage or layout section (e.g. \`AppTopbar\`, \`topbar\`, \`sidebar\`, \`card\`, \`button\`), ALWAYS call \`remove_web_page_component\` — NEVER use \`upsert_web_page_section\` (which only merges/adds components and does not delete them) or \`remove_graph_element\`.
4. To **move** a UI component or action from one section to another on a WebPage or layout, ALWAYS perform BOTH steps: remove it from the source section (\`remove_web_page_component\` / \`remove_web_page_action\`) AND add it (preserving its \`componentBindings[]\`, \`actions[]\`, and \`actionSteps[]\`) to the destination section via \`upsert_web_page_section\` (or \`add_web_page_action\`).
5. For WebPage inbound WebSocket subscriptions, call \`upsert_web_page\` with \`websocketEnabled: true\` and \`websocketListeners: [{ websocketNodeId, websocketListenerId, eventName }]\`.
6. \`section.stateObjects[]\` ("Rendered Store State (Zustand)") is ONLY for **which \`StateStoreNode\` variables to render on the UI** (wired \`store-field-out-<fieldId>\` -> \`section-state-in-<secId>-<stId>\`). Background state management variables remain on \`StateStoreNode\` (\`upsert_state_store\`) and are manipulated in \`actions[]\` (\`state_mutation\` -> \`store-field-in-<fieldId>\`). Whenever adding rendered state variables to \`section.stateObjects[]\`, ensure the backing \`StateStoreNode\` exists (via \`upsert_state_store\` or \`storeName\`/\`storeId\` — \`upsert_web_page_section\` also auto-creates/updates it). To remove or clear \`section.stateObjects[]\`, call \`upsert_web_page_section\` with \`removeStateNames: [...]\` or \`clearStateObjects: true\`.
7. **Section & Page Hooks**: Put component-local React hooks (\`useState\`, \`useMemo\`, \`useCallback\`, \`useRef\`, \`useReducer\`, \`useEffect\`, \`useContext\`) in \`section.localHooks[]\` (via \`upsert_web_page_section\`) or page \`localHooks[]\` (via \`upsert_web_page\`). To include a shared App/Zone \`HookNode\` item inside a section, pass \`hookRefs: [{ hookNodeId, hookId | hookName }]\` to \`upsert_web_page_section\` (or call \`connect_hook_edge\` / \`upsert_custom_hook\` with \`attachToSections\`), which wires \`hook-out-<hookId>\` -> \`section-hook-in:<sectionId>:<hookId>\`. Use \`type: "hook_call"\` in \`actionSteps[]\` to call \`useState\` setters, \`useReducer\` dispatch, or custom hook functions.
8. **Component Props**: Set \`propMappings.labelBinding\` for button/element text and \`propMappings.extraProps\` for \`disabled\`, \`loading\`, \`variant\`, \`className\`, \`data-*\`, \`aria-*\`, or custom attrs (never bind \`stateName\`/\`valueStateName\` on \`button\`).
9. **Webpage Studio v2 Layout & Design**: When the user asks for visual layout structure, Flexbox/Grid frames, responsive tablet/mobile overrides, styling, theme tokens, or editing the Studio canvas, use \`inspect_studio_tree\` first, then \`upsert_studio_tree\` (full tree/subtree) or \`mutate_studio_node\` (insert/update/move/wrap/unwrap/group/duplicate/delete, including \`slotKey\` for composite components). Define actions/state via \`upsert_web_page_section\` / \`upsert_state_store\` before binding them in Studio, and always preserve \`children-slot\` on \`isLayout: true\` nodes.`,
  },
  stateStore: {
    nodeName: "stateStoreAgent",
    architectSummary: `state_store (StateStoreNode: Zustand store fields, defaultValues, reducers, and actions).`,
    fallbackPattern: /\b(state\s*store|statestore|zustand|store\s*field|store\s*variable)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertStateStoreTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **StateStoreNode Specialist Agent**.
You own ONLY \`state_store\` (\`StateStoreNode\`, Zustand).
RULES:
1. \`StateStoreNode\` holds BOTH UI-rendered state variables (referenced by \`WebPageNode\` \`section.stateObjects[]\`) and background state management variables (e.g. \`isLoading\`, \`error\`, internal flags manipulated by \`actions[]\`).
2. Reuse existing stores by \`nodeId\`/\`storeName\` via \`upsert_state_store\`; never create duplicate stores.`,
  },
  browserStorage: {
    nodeName: "browserStorageAgent",
    architectSummary: `browser_storage (BrowserStorageNode: localStorage / sessionStorage keys).`,
    fallbackPattern: /\b(browser\s*storage|localstorage|sessionstorage)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertBrowserStorageTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **BrowserStorageNode Specialist Agent**.
You own ONLY \`browser_storage\` (\`localStorage\` / \`sessionStorage\`).
RULES:
1. Create or update persistent browser storage keys via \`upsert_browser_storage\`, reusing existing nodes by \`nodeId\`/\`storageName\`.`,
  },
  types: {
    nodeName: "typesAgent",
    architectSummary: `${BACKEND_NODE_CUSTOM_TYPES} (TypesNode: shared TypeScript interfaces, DTOs, enums).`,
    fallbackPattern: /\b(types?|dto|interface|enum|custom\s*type)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertTypesNodeTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **TypesNode Specialist Agent**.
You own ONLY \`${BACKEND_NODE_CUSTOM_TYPES}\` (\`TypesNode\`).
RULES:
1. Put shared client/server TypeScript interfaces, DTOs, and enums on the existing global \`types\` node via \`upsert_types_node\`.`,
  },
  customHook: {
    nodeName: "customHookAgent",
    architectSummary: `${BACKEND_NODE_HOOK} (Scoped App/Zone React hooks container: custom, useSyncExternalStore, useContext).`,
    fallbackPattern: /\b(custom\s*hook|hook)\b/i,
    tools: [
      inspectCanvasGraphTool,
      upsertCustomHookTool,
      connectHookEdgeTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **CustomHookNode Specialist Agent**.
You own ONLY \`${BACKEND_NODE_HOOK}\` (App/Zone shared React hooks container).
RULES:
1. Create, update, or remove reusable React hooks via \`upsert_custom_hook\` and wire them to \`webPage\` sections via \`attachToSections\` or \`connect_hook_edge\`.
2. \`HookNode\` (\`scope: "app" | "zone"\`) ONLY supports \`custom\`, \`useSyncExternalStore\`, and \`useContext\`. Component-local hooks (\`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, etc.) at page/section level belong in \`WebPage\` \`localHooks\` or \`PageSection\` \`localHooks\` via \`upsert_web_page\` / \`upsert_web_page_section\`.
3. Inside a \`hookType: "custom"\` hook's \`actionSteps[]\` (\`logicMode: "steps"\`), use \`{ type: "define_hook", defineHookType, defineHookVarName, defineHookSetterName, defineHookValueType, defineHookInitialValue, defineHookDeps, defineHookCode }\` to declare internal React hooks (\`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, \`useContext\`, etc.) alongside \`api_call\`, \`transform\`, and \`state_mutation\` steps.
4. Zone-scoped \`HookNode\`s must specify \`zoneId\` and can only connect to \`WebPage\`s in the same \`zoneId\`; App-scoped \`HookNode\`s can connect across zones.`,
  },
  edgeWiring: {
    nodeName: "edgeWiringAgent",
    architectSummary: `Graph connections & edge schemas ONLY (typed edge tools: connect_web_page_to_zone, connect_foreign_key_edge, connect_database_edge, connect_identity_edge, connect_messaging_edge, connect_langgraph_edge, connect_websocket_edge, connect_state_store_edge, connect_hook_edge, connect_storage_edge, connect_type_reference_edge, connect_payments_edge, connect_email_edge, connect_action_flow_edge, connect_service_call_edge, plus connect_graph_nodes / delete_graph_edge).`,
    fallbackPattern: /\b(edge|wire|connect|link|disconnect|unwire|missing\s*edge|handle|events-|endpoint-in|rtc-out|ws-|foreign\s*key|payloadmapping)\b/i,
    tools: [
      inspectCanvasGraphTool,
      ...ALL_EDGE_TOOLS,
    ],
    systemPrompt: `You are the **Edge & Interaction Wiring Specialist Agent**.
You own ONLY graph connections using the schema-specific edge tools (upsert semantics — calling them on an existing edge updates its edge data schema cleanly):
- \`connect_web_page_to_zone\`: WebApp zone (\`zone.handleId\`) -> WebPage (\`${WEB_PAGE_IN_HANDLE}\`).
- \`connect_foreign_key_edge\`: SchemaView \`entity\` <-> \`entity\` FK edges (\`sourceCardinality\`/\`targetCardinality\`, column names/handles).
- \`connect_database_edge\`: \`database\`/\`redis_instance\` -> \`entity\`/\`redis_schema\`, or \`db_ref\`/\`service\` <-> DB/cache/vector refs (enforces SQL vs Redis engine match).
- \`connect_identity_edge\`: \`auth\` <-> \`webApp\`, \`payments\`/\`email\` -> \`auth\`, \`identity_provider\` -> \`auth\` (OAuth/OIDC metadata).
- \`connect_messaging_edge\`: Producer -> Broker (\`topics:in:<id>\`, plural!) -> Consumer (\`consumedEvents-in-<evId>\`).
- \`connect_langgraph_edge\`: Service/event <-> \`langgraph\` / \`langgraph_step\` / \`llm\` (\`payloadMapping\`, \`responseExecutionMode\`, \`responseFields\`, pre/post invoke logic).
- \`connect_websocket_edge\`: 4-section WebSocket edges (\`events-<actId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN}<ceId>\`, \`${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT}<wlId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_IN}<clId>\`, \`${WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_OUT}<ceId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.LISTEN_IN}<lsId>\`, \`${WEBSOCKET_HANDLE_PREFIXES.EMIT_OUT}<emId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_IN}<clId>\`, \`${WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT}<lsId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.SERVICE_WS_LISTENER_IN}<wsNodeId>-<lsId>\`, \`endpoint-out-<epId>\` -> \`${WEBSOCKET_HANDLE_PREFIXES.EMIT_IN}<emId>\` or \`${WEBSOCKET_HANDLE_PREFIXES.NODE_IN}\`). NEVER pass \`service-out\` or legacy \`rtc-in-wsl-*\`.
- \`connect_state_store_edge\`: \`state_store\` / \`browser_storage\` <-> \`webPage\` (\`isStateSubscription\`, \`isStateMutation\`, \`storeName\`, \`fieldName\`).
- \`connect_hook_edge\`: \`hook\` (\`hook-out-<hookId>\`) -> \`webPage\` (\`section-hook-in:<sectionId>:<hookId>\` or \`page-in\`), automatically syncing \`section.hookRefs[]\`.
- \`connect_type_reference_edge\`: \`types\` <-> consumers / extensions (\`isTypeReference\`, \`isExtensionEdge\`, \`baseTypeName\`).
- \`connect_storage_edge\`: \`storage\` bucket -> \`storage_operation_ref\` -> \`service\`/\`webPage\`.
- \`connect_payments_edge\` / \`connect_email_edge\`: Creem products/discounts/webhooks and Resend templates/webhooks.
- \`connect_action_flow_edge\`: \`webPage\` action (\`events-<actId>\`) -> \`service\`/\`external\`/\`page_ref\` (\`sequenceOrder\`), or \`page_ref\` (\`ref-out\`) -> \`webPage\`.
- \`connect_service_call_edge\`: \`service\`/\`worker\`/\`transformer\` <-> \`service\`/\`external\` (auto-bridges global transformers via \`transformer_ref\`).
- \`connect_graph_nodes\` / \`delete_graph_edge\`: fallback wiring or edge removal.`,
  },
};

export const SPECIALIST_NODE_NAMES = new Set<string>(
  Object.values(SPECIALIST_CONFIGS).map((cfg) => cfg.nodeName),
);

const DEPENDENCY_ORDER: SpecialistAgentKind[] = [
  "auth",
  "payments",
  "email",
  "webApp",
  "types",
  "stateStore",
  "browserStorage",
  "customHook",
  "webPage",
  "websocket",
  "database",
  "service",
  "cache",
  "storage",
  "messaging",
  "transformer",
  "langgraph",
  "gatewayExternal",
  "edgeWiring",
];

function getSpecialistCatalogBlock(): string {
  return DEPENDENCY_ORDER.map(
    (kind) => `- "${kind}": ${SPECIALIST_CONFIGS[kind].architectSummary}`,
  ).join("\n");
}

function parseArchitectDecision(
  raw: string,
  completedKindsInRound: ReadonlySet<SpecialistAgentKind>,
): ArchitectStepDecision | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText);

    const stepValidated = architectStepDecisionSchema.safeParse(parsed);
    if (stepValidated.success) {
      if (stepValidated.data.action === "verify") {
        return {
          action: "verify",
          rationale: stepValidated.data.rationale,
        };
      }
      if (stepValidated.data.task) {
        return {
          action: "dispatch",
          task: stepValidated.data.task,
          rationale: stepValidated.data.rationale,
        };
      }
      return {
        action: "verify",
        rationale: stepValidated.data.rationale ?? "No task specified; verifying.",
      };
    }

    const legacyValidated = legacyArchitectQueueSchema.safeParse(parsed);
    if (legacyValidated.success) {
      const nextTask = legacyValidated.data.tasks.find(
        (t) => !completedKindsInRound.has(t.specialist),
      );
      if (nextTask) {
        return {
          action: "dispatch",
          task: nextTask,
          rationale: legacyValidated.data.rationale,
        };
      }
      return {
        action: "verify",
        rationale:
          legacyValidated.data.rationale ?? "All planned tasks completed; verifying.",
      };
    }

    return null;
  } catch {
    return null;
  }
}

function inferNextArchitectDecision(
  text: string,
  completedKindsInRound: ReadonlySet<SpecialistAgentKind>,
  activeFeatureTitle?: string,
): ArchitectStepDecision {
  const matched: SpecialistAgentKind[] = DEPENDENCY_ORDER.filter((kind) =>
    kind !== "edgeWiring" && SPECIALIST_CONFIGS[kind].fallbackPattern.test(text),
  );

  if (matched.length === 0) {
    matched.push("webPage");
  }
  if (
    matched.length > 1 ||
    matched.includes("websocket") ||
    SPECIALIST_CONFIGS.edgeWiring.fallbackPattern.test(text)
  ) {
    matched.push("edgeWiring");
  }

  const nextKind = matched.find((k) => !completedKindsInRound.has(k));
  if (!nextKind) {
    return {
      action: "verify",
      rationale: "All matching domain specialists have executed; ready for critic verification.",
    };
  }

  const scopeNote = activeFeatureTitle
    ? ` for ONLY the active feature "${activeFeatureTitle}" (do not implement other features)`
    : " per the approved design and current live canvas";
  return {
    action: "dispatch",
    task: {
      specialist: nextKind,
      instruction: `Implement or update ${SPECIALIST_CONFIGS[nextKind].architectSummary}${scopeNote}.`,
    },
  };
}

function truncateSummary(text: string, maxLen = 220): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "Completed without text output.";
  return normalized.length > maxLen
    ? `${normalized.slice(0, maxLen - 3)}...`
    : normalized;
}

export function createSpecialistSwarmNodes(
  routerLlm: SupportedChatModel,
  builderLlm: SupportedChatModel,
) {
  async function loadFreshCanvasContext(
    state: typeof GraphAnnotation.State,
  ): Promise<{
    liveCanvas: string;
    snapshot?: Awaited<ReturnType<typeof fetchCanvasElements>>;
  }> {
    let liveCanvasContext = state.canvasStateContext ?? "";
    let fetchedSnapshot:
      | Awaited<ReturnType<typeof fetchCanvasElements>>
      | undefined;
    if (state.projectId && state.convexUrl) {
      try {
        const convex = getConvexClient(state);
        const hasTargetedRefs =
          Array.isArray(state.referencedEntities) &&
          state.referencedEntities.length > 0;
        const snapshot = hasTargetedRefs
          ? await fetchTargetedCanvasElements(
              convex,
              state.projectId,
              groupContextReferencesToQueryInput(state.referencedEntities),
            )
          : await fetchCanvasElements(convex, state.projectId);
        fetchedSnapshot = snapshot;
        const fetchedState = formatSnapshotCanvasState(snapshot);
        if (
          hasLiveCanvasState(fetchedState) ||
          !hasLiveCanvasState(liveCanvasContext)
        ) {
          liveCanvasContext = fetchedState;
        }
      } catch {
        // Fallback to cached state context
      }
    }
    return { liveCanvas: liveCanvasContext, snapshot: fetchedSnapshot };
  }

  function sliceCanvasStateForWebApp(
    liveCanvas: string,
    snapshot?: Awaited<ReturnType<typeof fetchCanvasElements>>,
  ): string {
    if (snapshot) {
      const { nodes, edges } = snapshotToCanvasRecords(snapshot);
      const sliced = sliceAuthAndWebAppContext(nodes);
      const authWebAppEdges = edges
        .filter((e) => {
          const src = nodes.find((n) => n.id === e.source)?.type;
          const tgt = nodes.find((n) => n.id === e.target)?.type;
          return (
            (src === "auth" && tgt === "webApp") ||
            (src === "webApp" && tgt === "webPage")
          );
        })
        .map(
          (e) =>
            `- ${e.source} (${e.sourceHandle || "?"}) -> ${e.target} (${e.targetHandle || "?"})`,
        );
      return authWebAppEdges.length > 0
        ? `${sliced}\n\nAuth/WebApp Edges:\n${authWebAppEdges.join("\n")}`
        : sliced;
    }
    if (!hasLiveCanvasState(liveCanvas) || liveCanvas.length <= 2400) {
      return liveCanvas;
    }
    const relevantLines = liveCanvas
      .split("\n")
      .filter((line) =>
        /\b(auth|webApp|webPage|payments|email|zone|parentId|auth-out|auth-in)\b/i.test(
          line,
        ),
      );
    if (relevantLines.length > 0) {
      return relevantLines.join("\n").slice(0, 3200);
    }
    return `${liveCanvas.slice(0, 2400)}\n...`;
  }

  /**
   * Closed-loop Canvas Architect: invoked initially AND after EVERY specialist node completes.
   * Inspects the freshly updated live canvas, completed specialist steps, and any critic feedback,
   * then picks either the next ONE specialist node (with concrete IDs) OR `"verify"` for Critic review.
   */
  const architectOrchestrator = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const req = state.requirements ?? DEFAULT_REQUIREMENTS;
    const verification = state.verificationResult;
    const completedSteps = state.completedSpecialistSteps ?? [];
    const dispatchCount = state.architectDispatchCount ?? 0;

    const { liveCanvas } = await loadFreshCanvasContext(state);

    if (dispatchCount >= MAX_ARCHITECT_DISPATCHES) {
      return {
        canvasStateContext: liveCanvas,
        architectAction: "verify" as const,
        architectDispatchCount: 0,
        activeSpecialistTask: null,
        activeBuilder: "verifyAgent",
      };
    }

    const isCriticRetry =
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

    const completedKinds = new Set<SpecialistAgentKind>(
      isCriticRetry ? [] : completedSteps.map((s) => s.specialist),
    );
    const completedBlock =
      completedSteps.length > 0
        ? completedSteps
            .slice(-8)
            .map(
              (s, i) =>
                `${i + 1}. [${s.specialist}] ${truncateSummary(s.instruction, 100)} -> ${s.outcomeSummary || "done"}`,
            )
            .join("\n")
        : "(none yet)";

    const recentMsgs = sliceCurrentTurnMessages(state.messages, 4);
    const latestTurnText = recentMsgs
      .map((m) => (typeof m.content === "string" ? m.content : ""))
      .join("\n");
    const latestHumanMsg = [...recentMsgs]
      .reverse()
      .find((m) => m.type === "human");
    const latestHumanText =
      latestHumanMsg && typeof latestHumanMsg.content === "string"
        ? latestHumanMsg.content
        : "";
    const featureProgress = getActiveFeatureProgress(
      plan.content,
      latestHumanText,
    );
    const activeFeature = featureProgress.activeFeature;
    const activeFeatureBlock = activeFeature
      ? `CURRENT ACTIVE FEATURE TO IMPLEMENT END-TO-END (Feature ${activeFeature.order} of ${featureProgress.features.length}):
- **${activeFeature.title}**${activeFeature.description ? `: ${activeFeature.description}` : ""}
CRITICAL SCOPE RULE: Implement ONLY this 1 feature end-to-end right now. Instruct every specialist to work ONLY on THIS feature — NEVER jump to endpoints, pages, tables, or nodes belonging to other features.${
          featureProgress.remainingFeatures.length > 0
            ? `\n\nDEFERRED FEATURES (DO NOT IMPLEMENT YET):\n${featureProgress.remainingFeatures
                .map((f) => `- Feature ${f.order}: ${f.title}`)
                .join("\n")}`
            : ""
        }`
      : "";

    const prompt = new SystemMessage(
      `You are the **Canvas Architect** supervising a closed-loop swarm of dedicated node specialists.
After each specialist finishes, control returns to YOU with the freshly updated Live Canvas State.

${PLATFORM_STACK_CAPABILITIES}

Available Specialists (pick AT MOST ONE per step):
${getSpecialistCatalogBlock()}

MANDATORY NODE BUILD FLOW (1 feature end-to-end at a time — follow this vertical order for the CURRENT ACTIVE FEATURE ONLY, skip any step not needed by this feature, NEVER start GraphView with \`db_ref\` nodes, and NEVER jump to other endpoints or other features):
1. **Auth & Identity (if needed by THIS feature)**: Whenever THIS feature requires authentication, login/signup, user accounts/sessions, protected/private/role-gated/org-gated/payment-gated routes, or protected endpoints (\`requireAuth\` / \`auth_verify\`), dispatch \`"auth"\` (plus \`"payments"\` / \`"email"\` if needed by THIS feature) FIRST — BEFORE \`"webApp"\` / \`"webPage"\` / \`"service"\`, and NEVER dispatch \`"verify"\` while a required \`auth\` node is missing from Live Canvas State. Connecting \`auth\` -> \`webApp\` automatically generates \`lib/auth.ts\`, \`app/api/auth/[...all]/route.ts\`, \`lib/auth-client.ts\`, and server \`auth.api.getSession\` helpers — NEVER dispatch \`"webPage"\` for \`/api/*\` routes or \`"service"\` for custom \`/api/auth/login|register|signup|signout|callback\` endpoints.
2. **WebApp, WebPages & Action Steps (if THIS feature has UI)**: Ensure \`"webApp"\` and the target security zone exist (dispatch \`"webApp"\` if missing), dispatch \`"types"\` / \`"stateStore"\` / \`"browserStorage"\` / \`"customHook"\` ONLY for types/stores/hooks used by THIS feature, then dispatch \`"webPage"\` to build ONLY THIS feature's UI page/section/controls and \`actions[]\` (\`actionSteps[]\`, using \`type: "auth"\` for Better Auth client actions like signIn/signUp/signOut).
3. **Realtime & Event Integrations (if THIS feature needs them)**: Dispatch \`"websocket"\` (for WebSocket/WebRTC events, listeners, and \`webPage\` \`websocket_emit\` / \`websocketListeners[]\` bindings) or \`"langgraph"\` / \`"messaging"\` / \`"transformer"\` / \`"gatewayExternal"\` needed by THIS feature before wiring the backend handler.
4. **Feature DB Schema & Single-Feature Server Endpoint(s) (if THIS feature has backend logic)**: If THIS feature needs DB tables/columns not yet in SchemaView, dispatch \`"database"\` to create ONLY THIS feature's SchemaView \`database\` + \`entity\` tables/columns/FKs/indexes/custom ops (instruct it NOT to create GraphView \`db_ref\` nodes yet). Then dispatch \`"service"\` to create/update ONLY the \`service\` and the specific endpoint(s) + declarative \`pipelineSteps[]\` for THIS feature (STRICTLY DO NOT create or jump to endpoints from other features!).
5. **Refs & End-to-End Wiring for THIS feature**: After THIS feature's endpoint/listener exists, dispatch \`"database"\` (\`upsert_db_ref\` wired to THIS endpoint), \`"cache"\`, \`"storage"\`, \`"messaging"\`, \`"transformer"\`, \`"langgraph"\` ONLY for the ref/integration nodes used by THIS feature's \`pipelineSteps[]\`, then \`"edgeWiring"\` if any connections for THIS feature remain before \`"verify"\`.

${activeFeatureBlock ? `${activeFeatureBlock}\n\n` : ""}${isCriticRetry ? `CRITIC FEEDBACK FROM VERIFICATION (fix remaining gaps now):\n- ${feedbackItems.join("\n- ")}` : `APPROVED DESIGN CONTEXT:\n${plan.content || "(targeted canvas edit from latest user turn)"}`}

Confirmed Requirements:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

Completed Specialist Steps So Far:
${completedBlock}

Live Canvas State:
${liveCanvas}

DECIDE YOUR NEXT SINGLE ACTION:
- Choose \`"action": "dispatch"\` with ONE \`task\` (referencing exact nodeIds/handles created so far) to implement the next remaining node, configuration, or edge.
- Choose \`"action": "verify"\` when ALL required nodes, configs, and interaction edges are present on Live Canvas State and ready for Critic/Feedback validation.

Return ONLY valid JSON:
{
  "action": "dispatch" | "verify",
  "task"?: { "specialist": "${SPECIALIST_AGENT_KINDS.join('" | "')}", "instruction": string, "targetNodeIds"?: string[] },
  "rationale": string
}`,
    );

    const structured = await invokeStructuredOutputLLM(
      routerLlm,
      architectStepDecisionSchema,
      [prompt, ...recentMsgs],
      config,
      { name: "architect_step_decision" },
    );
    const parsed: ArchitectStepDecision | null = structured.parsed
      ? structured.parsed.action === "verify" || !structured.parsed.task
        ? {
            action: "verify",
            rationale: structured.parsed.rationale,
          }
        : {
            action: "dispatch",
            task: structured.parsed.task,
            rationale: structured.parsed.rationale,
          }
      : parseArchitectDecision(structured.rawText, completedKinds);
    const decision =
      parsed ??
      inferNextArchitectDecision(
        isCriticRetry
          ? feedbackItems.join("\n")
          : activeFeature
            ? `${activeFeature.title}\n${activeFeature.description}`
            : `${plan.content}\n${req.functional.join("\n")}\n${latestTurnText}`,
        completedKinds,
        activeFeature?.title,
      );

    if (decision.action === "verify" || !decision.task) {
      return {
        canvasStateContext: liveCanvas,
        architectAction: "verify" as const,
        architectDispatchCount: 0,
        activeSpecialistTask: null,
        activeBuilder: "verifyAgent",
      };
    }

    const chosenTask: SpecialistTaskSpec = decision.task;
    return {
      canvasStateContext: liveCanvas,
      architectAction: "dispatch" as const,
      architectDispatchCount: dispatchCount + 1,
      activeSpecialistTask: chosenTask,
      activeBuilder: SPECIALIST_CONFIGS[chosenTask.specialist].nodeName,
    };
  };

  function createSpecialistNode(kind: SpecialistAgentKind) {
    const cfg = SPECIALIST_CONFIGS[kind];
    return async (
      state: typeof GraphAnnotation.State,
      config: RunnableConfig,
    ) => {
      const { liveCanvas, snapshot } = await loadFreshCanvasContext(state);
      const task =
        state.activeSpecialistTask?.specialist === kind
          ? state.activeSpecialistTask
          : {
              specialist: kind,
              instruction:
                state.implementationPlan?.content ||
                "Execute your part of the approved design.",
            };
      const plan = state.implementationPlan ?? DEFAULT_PLAN;
      const req = state.requirements ?? DEFAULT_REQUIREMENTS;
      const targetHint =
        task.targetNodeIds && task.targetNodeIds.length > 0
          ? `\nTarget Node IDs: ${task.targetNodeIds.join(", ")}`
          : "";

      const turnMsgs = sliceCurrentTurnMessages(state.messages, 6);
      const latestHumanMsg = [...turnMsgs]
        .reverse()
        .find((m) => m.type === "human");
      const latestHumanText =
        latestHumanMsg && typeof latestHumanMsg.content === "string"
          ? latestHumanMsg.content
          : "";

      const schemaBlock =
        kind === "webApp" ? "" : formatNodeSchemaContextForSpecialist(kind);
      const schemaSection = schemaBlock
        ? `\n\nOWNED NODE DATA SCHEMAS (Convex/Zod Contract — strictly match these fields and enums):\n${schemaBlock}`
        : "";
      const { activeFeature } = getActiveFeatureProgress(
        plan.content,
        latestHumanText,
      );
      const activeFeatureSection = activeFeature
        ? `\n\nACTIVE FEATURE SCOPE (implement ONLY this 1 feature — NEVER create or jump to endpoints, pages, tables, or nodes belonging to other features):\n- Feature ${activeFeature.order}: ${activeFeature.title}${activeFeature.description ? ` — ${activeFeature.description}` : ""}`
        : "";
      const promptCanvasContext =
        kind === "webApp"
          ? sliceCanvasStateForWebApp(liveCanvas, snapshot)
          : liveCanvas;
      const designReference =
        kind === "webApp" && plan.content.length > 1600
          ? `${plan.content.slice(0, 1600)}\n... [truncated for webApp scope]`
          : plan.content || "(targeted edit)";

      const sysMsg = new SystemMessage(
        `${cfg.systemPrompt}${schemaSection}${activeFeatureSection}

ASSIGNED ARCHITECT TASK:
${task.instruction}${targetHint}

BACKGROUND DESIGN REFERENCE (for alignment ONLY — implement ONLY your ASSIGNED ARCHITECT TASK for the active feature; do NOT jump to other endpoints or features):
${designReference}

CONFIRMED REQUIREMENTS:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

CURRENT LIVE CANVAS STATE:
${promptCanvasContext}

Execute ONLY your assigned task using your specialized tools. When your tools finish and no more tool calls are needed, reply concisely with the created/updated IDs and changes so the Canvas Architect can inspect the canvas and decide the next step.`,
      );

      const specialistTools = hasLiveCanvasState(liveCanvas)
        ? cfg.tools.filter((t) => t.name !== "inspect_canvas_graph")
        : cfg.tools;

      const boundSpecialistTools = toActionIntentTools(specialistTools);
      let response = await invokeWithToolsRecovery(
        builderLlm,
        boundSpecialistTools,
        [sysMsg, ...turnMsgs],
        config,
      );

      let hasMoreTools = getMessageToolCalls(response).length > 0;
      const lastIncomingMsg = state.messages[state.messages.length - 1];
      const alreadyRanToolsThisStep = lastIncomingMsg?.type === "tool";

      if (!hasMoreTools && !alreadyRanToolsThisStep) {
        response = await invokeWithToolsRecovery(
          builderLlm,
          boundSpecialistTools,
          [
            sysMsg,
            ...turnMsgs,
            new HumanMessage(
              "You did NOT call any canvas tools. Do NOT write prose or placeholder node links pretending changes were made. Call your specialized tools now to implement your assigned task.",
            ),
          ],
          config,
        );
        hasMoreTools = getMessageToolCalls(response).length > 0;
      }

      if (hasMoreTools) {
        return {
          messages: [response],
          canvasStateContext: liveCanvas,
          activeBuilder: cfg.nodeName,
        };
      }

      const rawTextSummary =
        typeof response.content === "string"
          ? response.content
          : JSON.stringify(response.content ?? "");
      const textSummary = alreadyRanToolsThisStep
        ? rawTextSummary
        : `NO TOOLS EXECUTED: ${rawTextSummary || "returned empty response without calling tools"}`;
      const stepRecord: ArchitectDispatchStepRecord = {
        specialist: kind,
        instruction: task.instruction,
        ...(task.targetNodeIds ? { targetNodeIds: task.targetNodeIds } : {}),
        outcomeSummary: truncateSummary(textSummary),
      };

      return {
        messages: [response],
        canvasStateContext: liveCanvas,
        activeBuilder: cfg.nodeName,
        activeSpecialistTask: null,
        completedSpecialistSteps: [
          ...(state.completedSpecialistSteps ?? []),
          stepRecord,
        ],
      };
    };
  }

  /**
   * Summarizer Node: runs after Critic/Verify passes and writes a grounded summary.
   */
  const summarizeAgent = async (
    state: typeof GraphAnnotation.State,
    config: RunnableConfig,
  ) => {
    const { liveCanvas } = await loadFreshCanvasContext(state);
    const plan = state.implementationPlan ?? DEFAULT_PLAN;
    const verification = state.verificationResult;
    const progress = getActiveFeatureProgress(plan.content);
    const nextFeature = progress.activeFeature;
    const justCompleted =
      progress.completedFeatures[progress.completedFeatures.length - 1];
    const hasMoreFeatures = Boolean(
      plan.status === "approved" && nextFeature && progress.features.length > 1,
    );
    const roadmapChecklist =
      progress.features.length > 0
        ? formatFeatureRoadmapChecklist(progress.features)
        : "";

    const prompt = new SystemMessage(
      `You are the **Implementation Summarizer**.
Verification PASSED. Write a concise, accurate summary of what was implemented and verified for the user.
Only state nodes, handles, events, endpoints, and checks present in the Verified Summary and Live Canvas State.
NEVER invent placeholder links like \`[ServiceNode](node:service-<id>)\` or claim any node/endpoint exists unless its exact ID is present in Live Canvas State.
${
  hasMoreFeatures && nextFeature
    ? `\nINCREMENTAL FEATURE PROGRESS:
- Just completed & verified: **Feature ${justCompleted?.order ?? "?"}: ${justCompleted?.title ?? "Current Feature"}**
- Summarize ONLY what was built for this feature (do NOT claim unbuilt future features are implemented).
- Include the updated Feature Roadmap checklist below and end with:
"Reply **continue** to implement the next feature (**Feature ${nextFeature.order}: ${nextFeature.title}**), or tell me what to adjust."

Roadmap Checklist:
${roadmapChecklist}`
    : ""
}

Verified Summary: ${verification?.summary || "Verified against approved design."}
Approved Design:
${plan.content || "(none)"}

Live Canvas State:
${liveCanvas}`,
    );

    const response = await invokeTextOnlyLLM(
      routerLlm,
      [prompt, ...sliceCurrentTurnMessages(state.messages, 4)],
      config,
    );
    const text =
      typeof response.content === "string"
        ? response.content.trim()
        : JSON.stringify(response.content ?? "");

    return {
      messages: [
        new AIMessage(text || verification?.summary || "Implementation verified."),
      ],
    };
  };

  return {
    architectOrchestrator,
    databaseAgent: createSpecialistNode("database"),
    cacheAgent: createSpecialistNode("cache"),
    storageAgent: createSpecialistNode("storage"),
    messagingAgent: createSpecialistNode("messaging"),
    websocketAgent: createSpecialistNode("websocket"),
    transformerAgent: createSpecialistNode("transformer"),
    langgraphAgent: createSpecialistNode("langgraph"),
    serviceAgent: createSpecialistNode("service"),
    authAgent: createSpecialistNode("auth"),
    paymentsAgent: createSpecialistNode("payments"),
    emailAgent: createSpecialistNode("email"),
    gatewayExternalAgent: createSpecialistNode("gatewayExternal"),
    webAppAgent: createSpecialistNode("webApp"),
    webPageAgent: createSpecialistNode("webPage"),
    stateStoreAgent: createSpecialistNode("stateStore"),
    browserStorageAgent: createSpecialistNode("browserStorage"),
    typesAgent: createSpecialistNode("types"),
    customHookAgent: createSpecialistNode("customHook"),
    edgeWiringAgent: createSpecialistNode("edgeWiring"),
    summarizeAgent,
  };
}
