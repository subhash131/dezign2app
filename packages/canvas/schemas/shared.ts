import { z } from "zod";
import {
  WEBRTC_LISTENER_MODES,
  WEBSOCKET_LISTENER_MODES,
} from "../constants/realtime";
import { processingOperationEnum } from "./primitives";

export const parameterSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  required: z.boolean(),
  description: z.string().optional(),
  defaultValue: z.string().optional(),
  key: z.string().optional(),
  value: z.string().optional(),
  enabled: z.boolean().optional(),
  enumValues: z.array(z.string()).optional(),
  isArray: z.boolean().optional(),
});

export const parameterInputSchema = parameterSchema.extend({
  id: z.string().optional(),
  name: z.string().optional(),
  type: z.string().optional(),
  required: z.boolean().optional(),
});

export const responseFieldSchema = parameterSchema.extend({
  selectedColumns: z.array(z.string()).optional(),
});

export const responseFieldInputSchema = responseFieldSchema.extend({
  id: z.string().optional(),
});

export const schemaModelSchema = z.object({
  id: z.string(),
  fields: z.array(parameterSchema).optional(),
  rawJson: z.string().optional(),
  mode: z.enum(["field_builder", "raw_json"]).optional(),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional(),
});

export const schemaModelInputSchema = z.object({
  id: z.string().optional(),
  fields: z.array(parameterInputSchema).optional(),
  rawJson: z.string().optional(),
  mode: z.enum(["field_builder", "raw_json"]).optional(),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional(),
});

export const processingStepSchema = z.object({
  id: z.string(),
  text: z.string(),
  operation: processingOperationEnum.optional(),
  config: z
    .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});
export type ProcessingStep = z.infer<typeof processingStepSchema>;

export const processingStepInputSchema = processingStepSchema.extend({
  id: z.string().optional(),
});

export const architectureMetadataSchema = z.object({
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  createdByAI: z.boolean().optional(),
});

// ---------------------------------------------------------------------------
// Pipeline Step Input Binding
// Describes where a single function argument value comes from
// ---------------------------------------------------------------------------
export const pipelineStepInputSourceSchema = z.discriminatedUnion("kind", [
  /** A field from req.body */
  z.object({ kind: z.literal("req_body"), field: z.string().optional() }),
  /** A field from req.params */
  z.object({ kind: z.literal("req_params"), field: z.string().optional() }),
  /** A field from req.query */
  z.object({ kind: z.literal("req_query"), field: z.string().optional() }),
  /** A field from req.headers */
  z.object({ kind: z.literal("req_headers"), field: z.string().optional() }),
  /** A field from Kafka/event message headers (decoded UTF-8 strings) */
  z.object({ kind: z.literal("event_headers"), field: z.string().optional() }),
  /** A field from WebSocket / Socket.IO event context & socket connection metadata (eventMeta) */
  z.object({ kind: z.literal("ws_event_meta"), field: z.string().optional() }),
  /** A field from decrypted auth session token / user (auth) */
  z.object({ kind: z.literal("auth"), field: z.string().optional() }),
  /** An environment variable from process.env (.env) */
  z.object({ kind: z.literal("env"), field: z.string().optional() }),
  /** A field (or the whole object) from a prior step's output variable */
  z.object({
    kind: z.literal("step_output"),
    stepId: z.string(),
    /** If omitted, the entire step output object is passed */
    field: z.string().optional(),
  }),
  /** An inline value: plain literal (e.g. "gpt-4o", 100) or mixed text + ${...} tokens */
  z.object({
    kind: z.literal("inline"),
    value: z.union([z.string(), z.number(), z.boolean()]),
  }),
  /** A field from LangGraph graph state */
  z.object({ kind: z.literal("state"), field: z.string().optional() }),
]);
export type PipelineStepInputSource = z.infer<typeof pipelineStepInputSourceSchema>;

export const pipelineStepInputBindingSchema = z.object({
  /** Name of the argument in the called function's signature */
  argName: z.string(),
  source: pipelineStepInputSourceSchema,
});
export type PipelineStepInputBinding = z.infer<typeof pipelineStepInputBindingSchema>;

// ---------------------------------------------------------------------------
// Step Condition Expression
// Supports single clauses, cross-source comparisons, and AND / OR / NOT chains
// ---------------------------------------------------------------------------
export const conditionOperatorEnum = z.enum([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "truthy",
  "falsy",
  "exists",
  "not_exists",
  "contains",
  "starts_with",
  "ends_with",
]);
export type ConditionOperator = z.infer<typeof conditionOperatorEnum>;

export const conditionClauseSchema = z.object({
  left: pipelineStepInputSourceSchema,
  operator: conditionOperatorEnum,
  right: pipelineStepInputSourceSchema.optional(),
});
export type ConditionClause = z.infer<typeof conditionClauseSchema>;

export type ConditionExpr =
  | ConditionClause
  | { and: ConditionExpr[] }
  | { or: ConditionExpr[] }
  | { not: ConditionExpr };

export const conditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z.union([
    conditionClauseSchema,
    z.object({
      and: z.array(conditionExprSchema),
    }),
    z.object({
      or: z.array(conditionExprSchema),
    }),
    z.object({
      not: conditionExprSchema,
    }),
  ])
);

export interface ClientDeliveryTargetMapping {
  id: string;
  eventName?: string;
  room?: string;
  targetWebAppId?: string;
  targetPageId?: string;
  pageRefNodeId?: string;
  targetServerId?: string;
  targetEndpointId?: string;
  transformerId?: string;
}

export const clientDeliveryTargetMappingSchema = z.object({
  id: z.string(),
  eventName: z.string().optional(),
  room: z.string().optional(),
  targetWebAppId: z.string().optional(),
  targetPageId: z.string().optional(),
  pageRefNodeId: z.string().optional(),
  targetServerId: z.string().optional(),
  targetEndpointId: z.string().optional(),
  transformerId: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Pipeline Step
// One ordered step in an endpoint or event handler
// ---------------------------------------------------------------------------
export const pipelineStepTypeEnum = z.enum([
  "variable",         // declare (let/const) or assign/mutate a variable
  "transform",        // call a transformer helper function
  "db_operation",     // call a DB helper (createX, findById, etc.)
  "redis_operation",  // call a Redis cache helper
  "storage_operation",// call a storage helper (uploadObject, getUploadPresignedUrl, etc.)
  "kafka_publish",    // publishKafkaEvent
  "service_call",     // HTTP / gRPC call to another service
  "external_call",    // HTTP call to an external 3rd-party API
  "email_send",       // Send or reply to an email via connected Email (Resend) node
  "payments_operation", // Invoke a Creem.io billing/payments action via connected Payments node
  "custom_code",      // raw TypeScript block
  "return_response",  // explicit return response step
  "condition",        // if / else branching
  "try_catch",        // try / catch outcome branching
  "switch",           // multi-way switch routing
  "parallel",         // concurrent fan-out (Promise.all / allSettled)
  "loop",             // collection iteration (forEach / map)
  "early_return",     // mid-pipeline short circuit response
  "sse",              // deliver real-time server-sent events stream to web-page client
  "websocket_emit",   // invoke a configured emitter function on a WebSocketNode
  "webrtc_emit",      // invoke a configured data channel / signaling emitter on a WebRtcNode
  "webhook_push",     // outbound HTTP webhook push to external/server endpoint
  "langgraph_invoke", // invoke a LangGraph agent (streaming or sync)
  "auth_verify",      // verify an incoming Bearer/JWT/session token in HTTP endpoints or Kafka consumers
]);
export type PipelineStepType = z.infer<typeof pipelineStepTypeEnum>;

export const paymentsActionEnum = z.enum([
  "create_checkout",
  "get_checkout",
  "list_products",
  "create_portal",
  "get_customer",
  "create_customer",
  "get_subscription",
  "upgrade_subscription",
  "update_subscription",
  "cancel_subscription",
  "pause_subscription",
  "resume_subscription",
  "get_discount",
  "create_discount",
  "delete_discount",
  "list_transactions",
  "activate_license",
  "validate_license",
  "deactivate_license",
  "create_credit_account",
  "get_credit_balance",
  "credit_account",
  "debit_account",
  "create_meter",
  "record_meter_event",
]);
export type PaymentsAction = z.infer<typeof paymentsActionEnum>;

export const pipelineStepOutputSchemaFieldSchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean().optional(),
  description: z.string().optional(),
  isArray: z.boolean().optional(),
});

export const stepSchemaFieldSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string(),
  required: z.boolean().optional(),
  description: z.string().optional(),
  defaultValue: z.string().optional(),
  key: z.string().optional(),
  value: z.string().optional(),
  enabled: z.boolean().optional(),
  enumValues: z.array(z.string()).optional(),
  isArray: z.boolean().optional(),
});

export interface SwitchCase {
  id?: string;
  value: string | number | boolean;
  label?: string;
  steps: PipelineStep[];
}

export const switchCaseSchema: z.ZodType<SwitchCase> = z.lazy(() =>
  z.object({
    id: z.string().optional(),
    value: z.union([z.string(), z.number(), z.boolean()]),
    label: z.string().optional(),
    steps: z.array(pipelineStepSchema),
  })
);

export interface ParallelBranch {
  id?: string;
  label?: string;
  steps: PipelineStep[];
}

export const parallelBranchSchema: z.ZodType<ParallelBranch> = z.lazy(() =>
  z.object({
    id: z.string().optional(),
    label: z.string().optional(),
    steps: z.array(pipelineStepSchema),
  })
);

export const pipelineStepOnErrorSchema = z.object({
  action: z.enum(["throw", "fallback", "early_return", "ignore"]),
  statusCode: z.number().optional(),
  errorMessage: z.string().optional(),
  fallbackValue: z.string().optional(),
  retries: z.number().optional(),
});
export type PipelineStepOnError = z.infer<typeof pipelineStepOnErrorSchema>;

export const pipelineStepCacheMissSchema = z.object({
  enabled: z.boolean().optional(),
  action: z
    .enum(["fallback_db", "early_return", "fallback_value", "throw_error"])
    .optional(),
  databaseId: z.string().optional(),
  tableNodeId: z.string().optional(),
  operationId: z.string().optional(),
  functionRef: z
    .object({
      name: z.string(),
      importPath: z.string(),
      signature: z.string().optional(),
      isGlobal: z.boolean().optional(),
      inputSchema: z.array(stepSchemaFieldSchema).optional(),
      returnSchema: z.array(stepSchemaFieldSchema).optional(),
    })
    .optional(),
  inputBindings: z.array(pipelineStepInputBindingSchema).optional(),
  writeBackToCache: z.boolean().optional(),
  writeBackOperationId: z.string().optional(),
  writeBackFunctionRef: z
    .object({
      name: z.string(),
      importPath: z.string(),
      signature: z.string().optional(),
    })
    .optional(),
  writeBackInputBindings: z.array(pipelineStepInputBindingSchema).optional(),
  reassignVariable: z.string().optional(),
  ttlSeconds: z.number().optional(),
  statusCode: z.number().optional(),
  errorMessage: z.string().optional(),
  fallbackValue: z.string().optional(),
});
export type PipelineStepCacheMiss = z.infer<typeof pipelineStepCacheMissSchema>;

export type LangGraphStreamMode = "messages" | "updates" | "values" | "custom";

export interface PipelineStep {
  id: string;
  name: string;
  /** Optional human-readable description or note for the step */
  description?: string;
  type: PipelineStepType;
  enabled?: boolean;
  /** Optional single-step skip guard */
  runIf?: ConditionExpr;
  /** Optional step-level error handling policy */
  onError?: PipelineStepOnError;
  /** Optional cache miss handling policy for Redis operations */
  cacheMiss?: PipelineStepCacheMiss;
  /** Child pipeline steps executed on Redis cache miss (result is null/undefined) */
  cacheMissSteps?: PipelineStep[];
  /** HTTP status code for return_response / early_return step (e.g. 200, 201, 204, 400, 404, 500) */
  statusCode?: number;
  /** Mode for return_response step */
  responseMode?: string;
  /** For DB/Redis operation steps: ID of the selected database node */
  databaseId?: string;
  /** For DB/Redis operation steps: ID of the selected table/entity node */
  tableNodeId?: string;
  /** For DB operation steps: ID of the dedicated table_ref (db_ref) canvas node linked to this step */
  dbRefNodeId?: string;
  /** For external_call steps: ID of the selected external node */
  externalNodeId?: string;
  /** For external_call steps: ID of the selected external endpoint */
  externalEndpointId?: string;
  /** For email_send steps: ID of the connected email (Resend) node */
  emailNodeId?: string;
  /** For email_send steps: ID or name of the template to render */
  emailTemplateId?: string;
  /** For email_send steps: single transactional send, batch send, or threaded reply */
  emailMode?: "send" | "batch" | "reply";
  /** For payments_operation steps: ID of the connected Payments (Creem) node */
  paymentsNodeId?: string;
  /** For payments_operation steps: Creem action to execute */
  paymentsAction?: PaymentsAction;
  /** For payments_operation steps: optional selected plan/product ID from PaymentsNode */
  paymentsProductId?: string;
  /** For payments_operation steps: optional selected discount ID from PaymentsNode */
  paymentsDiscountId?: string;
  /** For payments_operation steps: optional selected meter ID from PaymentsNode */
  paymentsMeterId?: string;
  /** For service_call steps: ID of the target service node */
  serviceId?: string;
  /** For service_call steps: ID of the target endpoint */
  endpointId?: string;
  /** For DB/Redis operation steps: ID of the selected operation */
  operationId?: string;
  /** For storage_operation steps: ID of the storage node */
  storageNodeId?: string;
  /** For storage_operation steps: ID or name of the bucket */
  bucketId?: string;
  /** For Kafka/messaging publish steps: ID of the broker node */
  brokerNodeId?: string;
  /** For Kafka/messaging publish steps: ID of the topic / messaging resource */
  messagingResourceId?: string;
  /** Reference to the function being called (name + importPath from ReusableFunction / transformer) */
  functionRef?: {
    name: string;
    importPath: string;
    path?: string;
    signature?: string;
    isGlobal?: boolean;
    inputSchema?: z.infer<typeof stepSchemaFieldSchema>[];
    returnSchema?: z.infer<typeof stepSchemaFieldSchema>[];
    returnType?: string;
    returnIsArray?: boolean;
  };
  /** Optional reference to the canvas transformer node ID */
  transformerNodeId?: string;
  /** Optional reference to the canvas transformer_ref node ID */
  transformerRefNodeId?: string;
  /** Optional name or label of the transformer */
  transformerName?: string;
  /** Optional ID of the connecting canvas edge */
  edgeId?: string;
  /** Explicit per-argument input bindings - user decides where every arg comes from */
  inputBindings?: PipelineStepInputBinding[];
  /** Variable name assigned to this step's return value (usable by subsequent steps) */
  outputVariable?: string;
  /** Declaration kind for step output or variable step: 'const' (default), 'let', or 'reassign' */
  declarationKind?: "const" | "let" | "reassign";
  /** For variable steps: declaration vs assignment operation */
  variableOperation?: "declare" | "assign";
  /** For variable steps: explicit data type annotation (e.g. string, number, boolean, any) */
  variableDataType?: string;
  /** For variable steps: initial or assigned value source */
  variableSource?: PipelineStepInputSource;
  /** For variable assignment steps: assignment operator ('=', '+=', '-=', 'push') */
  variableOperator?: "=" | "+=" | "-=" | "push";
  /** Optional sub-property path on the target variable (e.g. "status" or "address.city") */
  variablePropertyPath?: string;
  /** Mutation mode for assign operations: root variable, object property, or array push */
  variableMutationKind?: "variable" | "property" | "array_push";
  /** Declared output schema - fields available to downstream steps and response builder */
  outputSchema?: z.infer<typeof pipelineStepOutputSchemaFieldSchema>[];
  /** For custom_code steps: raw TypeScript to inline */
  customCode?: string;

  // ─── Control Flow: condition step (if / else) ───
  conditionExpr?: ConditionExpr;
  thenSteps?: PipelineStep[];
  elseSteps?: PipelineStep[];

  // ─── Control Flow: try_catch step ───
  trySteps?: PipelineStep[];
  catchSteps?: PipelineStep[];

  // ─── Control Flow: switch step ───
  switchSource?: PipelineStepInputSource;
  switchCases?: SwitchCase[];
  switchDefault?: PipelineStep[];

  // ─── Control Flow: parallel step ───
  parallelBranches?: ParallelBranch[];
  failureMode?: "all" | "any";

  // ─── Control Flow: loop step ───
  loopKind?: "for" | "for_each" | "while" | "do_while";
  loopSource?: PipelineStepInputSource;
  iteratorVariable?: string;
  loopForStart?: number;
  loopForEnd?: number;
  loopForStep?: number;
  loopConditionExpr?: ConditionExpr;
  loopMaxIterations?: number;
  loopBody?: PipelineStep[];

  // ─── realtime delivery step fields (sse / websocket_emit / webrtc_emit / webhook_push) ───
  /** Delivery protocol used to push data to the connected client (web app or server) */
  clientDeliveryProtocol?: "SSE" | "WEBSOCKET" | "WEBRTC" | "API_PUSH";
  /** Target kind: frontend web application or backend/external server */
  clientDeliveryTargetType?: "web_app" | "server";
  /** Optional ID of the WebAppNode containing the target page */
  clientDeliveryTargetWebAppId?: string;
  /** ID of the WebPageNode this step targets (stored as a reference, no graph edge drawn) */
  clientDeliveryTargetPageId?: string;
  /** Optional ID of the PageRefNode connected to this step on the canvas */
  clientDeliveryPageRefNodeId?: string;
  /** Optional ID of the target Server node (service, serverless, worker, external, webhook) */
  clientDeliveryTargetServerId?: string;
  /** Optional ID of the target endpoint / task / event on the target Server node */
  clientDeliveryTargetEndpointId?: string;
  /** SSE event name or WebSocket message type (e.g. "order.updated") */
  clientDeliveryEventName?: string;
  /** WebSocket / WebRTC broadcast room / channel key */
  clientDeliveryRoom?: string;
  /** WebRTC media streaming mode (defaults to "data") */
  clientDeliveryMediaMode?: "data" | "audio" | "video" | "audio-video";
  clientDeliveryEnableDataChannel?: boolean;
  clientDeliveryEnableAudio?: boolean;
  clientDeliveryEnableMic?: boolean;
  clientDeliveryEnableSpeaker?: boolean;
  clientDeliveryEnableVideo?: boolean;
  clientDeliveryEnableCamera?: boolean;
  clientDeliveryEnableScreenShare?: boolean;
  clientDeliveryEnableRemoteVideo?: boolean;
  /** Optional custom STUN/TURN server URL for WebRTC */
  clientDeliveryIceServer?: string;
  /** API_PUSH: target webhook URL */
  clientDeliveryWebhookUrl?: string;
  /** API_PUSH: HTTP method */
  clientDeliveryWebhookMethod?: "POST" | "PUT" | "PATCH";
  /** Optional filter expression — only push when this evaluates to truthy */
  clientDeliveryFilterExpr?: string;
  /** Optional payload mapping — reshape the data object before pushing */
  clientDeliveryPayloadMapping?: string;
  /** Parameter mappings for dynamic target page routes (e.g. { id: "params.id" }) */
  clientDeliveryPathParamBindings?: Record<string, string>;
  /** Query parameter mappings for target page routes (e.g. { tab: "query.tab" }) */
  clientDeliveryQueryParamBindings?: Record<string, string>;
  /** Full Socket.IO v4 delivery, room, server, client, and acknowledgement configuration */
  clientDeliverySocketIo?: SocketIoStepConfig;
  /** Optional per-event / per-room target page & transformer mappings */
  clientDeliveryTargetMappings?: ClientDeliveryTargetMapping[];

  // ─── websocket step (dedicated WebSocketNode operations) ───
  /** ID of the target WebSocketNode on the canvas */
  websocketNodeId?: string;
  /** ID of the defined emitter or listener resource on the target WebSocketNode */
  websocketResourceId?: string;

  // ─── webrtc_emit step (dedicated WebRtcNode operations) ───
  /** ID of the target WebRtcNode on the canvas */
  webrtcNodeId?: string;
  /** ID of the defined channel/emitter resource on the target WebRtcNode */
  webrtcResourceId?: string;

  // ─── langgraph_invoke step ───
  /** ID of the LangGraph canvas node to invoke */
  langGraphTargetNodeId?: string;
  /** Maps incoming request fields → graph state channel keys (e.g. { messages: "body.message" }) */
  langGraphStateMapping?: Record<string, string>;
  /**
   * Whether to stream the graph output to the client.
   * When true the route emits Server-Sent Events via `graph.stream()`;
   * when false it awaits `graph.invoke()` and returns the final state.
   */
  langGraphStreamingEnabled?: boolean;
  /** Streaming delivery protocol (only relevant when langGraphStreamingEnabled = true) */
  langGraphStreamingProtocol?: "sse" | "raw" | "websocket" | "kafka" | "redis_stream";
  /** Target Kafka broker node on canvas */
  langGraphStreamingKafkaNodeId?: string;
  /** Target Kafka topic for streaming chunks (when langGraphStreamingProtocol = "kafka") */
  langGraphStreamingKafkaTopic?: string;
  /** Key expression for Kafka messages (defaults to thread_id) */
  langGraphStreamingKafkaKey?: string;
  /** Target Redis node on canvas */
  langGraphStreamingRedisNodeId?: string;
  /** Target Redis stream key for streaming chunks (when langGraphStreamingProtocol = "redis_stream") */
  langGraphStreamingRedisKey?: string;
  /** Target WebSocket room or channel for streaming chunks (when langGraphStreamingProtocol = "websocket") */
  langGraphStreamingRoom?: string;
  /** Which state channel keys to forward to the client as streaming chunks (empty = all) */
  langGraphStreamingFields?: string[];
  /**
   * LangGraph streaming mode(s) as per official LangGraph docs:
   * - "messages": Stream LLM tokens + metadata tuples
   * - "updates": Stream agent progress / state updates after each node step
   * - "values": Stream full state values snapshot after each step
   * - "custom": Stream custom data from inside graph nodes using writer
   * Can be configured as single or multiple modes (e.g. ["messages", "updates"]).
   */
  langGraphStreamModes?: LangGraphStreamMode[];
  /**
   * Whether to stream thinking / reasoning tokens as they are generated (models with extended thinking/reasoning).
   */
  langGraphStreamIncludeReasoning?: boolean;
  /**
   * Whether to include subgraph namespace in streamed chunks (subgraphs: true).
   */
  langGraphStreamSubgraphs?: boolean;
  /** What the step exposes as its output variable */
  langGraphOutputMode?: "full_state" | "specific_fields" | "last_message";
  /** State channel keys to include when outputMode = "specific_fields" */
  langGraphOutputFields?: string[];
  /**
   * Whether to track and extract input/output/total/reasoning token usage metrics for this invocation.
   * When enabled, exposes `usage.input_tokens`, `usage.output_tokens`, `usage.total_tokens`, `usage.reasoning_tokens` on the step output.
   */
  langGraphTrackTokenUsage?: boolean;
  /**
   * Source expression for thread_id when invoking LangGraph agent with memory/checkpointer.
   * Passed as config.configurable.thread_id to graph.invoke() or graph.stream().
   */
  langGraphThreadIdSource?: string;
  /**
   * Dedicated configuration for conversation history and messages input.
   * Supports single turn (user + dynamic system message) or bulk message array.
   */
  langGraphMessagesConfig?: LangGraphMessagesConfig;
  /** Execution action: 'invoke' (run/stream agent) or 'history' (fetch checkpoint state) */
  langGraphAction?: "invoke" | "history";
  /** History response format: clean chat messages array or raw state snapshot */
  langGraphHistoryFormat?: "chat_messages" | "full_state";
  /** Whether to exclude internal tool execution messages from the chat messages array */
  langGraphHistoryExcludeToolMessages?: boolean;
  /** Whether to enable cursor/limit pagination for history */
  langGraphHistoryPaginationEnabled?: boolean;
  /** Source expression for limit (e.g. 'query.limit') */
  langGraphHistoryLimitSource?: string;
  /** Default limit count (default: 10) */
  langGraphHistoryLimitDefault?: number;
  /** Source expression for cursor / before checkpoint_id (e.g. 'query.before') */
  langGraphHistoryBeforeSource?: string;
  /** Specific state channels to select (e.g. ['values.messages']) */
  langGraphHistorySelect?: string[];

  // ─── auth_verify step (HTTP endpoints & Kafka consumers) ───
  /** Target canvas AuthNode ID to verify tokens against */
  authVerifyAuthNodeId?: string;
  /** Verification mode: "auto" | "jwks" (stateless IdP public keys) | "better_auth_session" (Better Auth only) */
  authVerifyMode?: "auto" | "jwks" | "better_auth_session";
  /**
   * Token expiration handling:
   * - "strict": reject expired tokens (default for HTTP endpoints)
   * - "verify_signature_ignore_exp": verify cryptographic signature + optional Redis revocation even if JWT exp elapsed during Kafka queue lag/retries
   */
  authVerifyExpirationPolicy?: "strict" | "verify_signature_ignore_exp";
  /** Optional list of allowed global user roles enforced after token signature verification */
  authVerifyRequiredRoles?: string[];
  /** Optional list of allowed organization membership roles enforced after token signature verification */
  authVerifyRequiredOrgRoles?: string[];
  /**
   * Role matching policy when both `authVerifyRequiredRoles` (global user roles) and
   * `authVerifyRequiredOrgRoles` (organization roles) are configured:
   * - "all" (default): user must satisfy both global role and org role
   * - "any": user passes if either global role OR org role matches
   */
  authVerifyRoleMatchMode?: "all" | "any";
  /** Whether to check Redis revocation blocklist after cryptographic signature verification */
  authVerifyCheckRedisRevocation?: boolean;
}

export interface LangGraphMessagesConfig {
  mode?: "single" | "bulk";
  userMessageSource?: string;
  systemMessageSource?: string;
  aiMessageSource?: string;
  bulkMessagesSource?: string;
  operation?: "append" | "overwrite";
}

export const langGraphMessagesConfigSchema = z.object({
  mode: z.enum(["single", "bulk"]).optional(),
  userMessageSource: z.string().optional(),
  systemMessageSource: z.string().optional(),
  aiMessageSource: z.string().optional(),
  bulkMessagesSource: z.string().optional(),
  operation: z.enum(["append", "overwrite"]).optional(),
});

// ---------------------------------------------------------------------------
// Socket.IO v4 Step Configuration (for websocket_emit / WebSocket delivery)
// ---------------------------------------------------------------------------
export const socketIoScopeEnum = z.enum(["io", "socket", "client"]);
export type SocketIoScope = z.infer<typeof socketIoScopeEnum>;

export const socketIoActionEnum = z.enum([
  "io",
  "open",
  "manager",
  "managerSocket",
  "managerOpen",
  "connect",
  "close",
  "emit",
  "emitWithAck",
  "send",
  "broadcast",
  "serverSideEmit",
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
  "disconnect",
  "disconnectSockets",
  "fetchSockets",
]);
export type SocketIoAction = z.infer<typeof socketIoActionEnum>;

export const webSocketListenerModeEnum = z.enum(WEBSOCKET_LISTENER_MODES);
export type WebSocketListenerMode = z.infer<typeof webSocketListenerModeEnum>;

export const webRtcListenerModeEnum = z.enum(WEBRTC_LISTENER_MODES);
export type WebRtcListenerMode = z.infer<typeof webRtcListenerModeEnum>;

export const socketIoMiddlewareSchema = z.object({
  scope: z.enum(["io", "socket"]),
  name: z.string(),
});

export const socketIoServerListenerSchema = z.object({
  event: z.string(),
  mode: z.enum([
    "on",
    "once",
    "off",
    "listeners",
    "onAny",
    "prependAny",
    "offAny",
    "onAnyOutgoing",
  ]),
  handlerName: z.string().optional(),
});

export const socketIoClientEventEnum = z.enum([
  "connect",
  "disconnect",
  "connect_error",
]);
export type SocketIoClientEvent = z.infer<typeof socketIoClientEventEnum>;

export const socketIoManagerEventEnum = z.enum([
  "open",
  "close",
  "packet",
  "ping",
  "error",
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
]);
export type SocketIoManagerEventType = z.infer<typeof socketIoManagerEventEnum>;

export const socketIoClientListenerSchema = z.object({
  event: z.string(),
  mode: z.enum([
    "on",
    "once",
    "off",
    "onAny",
    "prependAny",
    "offAny",
    "removeAllListeners",
  ]),
  handlerName: z.string().optional(),
});

export const socketIoAckConfigSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(["emitWithAck", "callback"]).optional(),
  resultVariable: z.string().optional(),
  receiverCallbackExpr: z.string().optional(),
});
export type SocketIoAckConfig = z.infer<typeof socketIoAckConfigSchema>;

export const socketIoEventDeliveryOptionsSchema = z.object({
  /** Target namespace override via `io.of("/ns")` for this event or room */
  namespace: z.string().optional(),
  /** Excluded rooms via `.except(room)` for this event or room */
  exceptRooms: z.array(z.string()).optional(),
  /** Bulk array source for excluded rooms (e.g. `body.excludedRooms`) for this event or room */
  exceptRoomsSource: z.string().optional(),
  /** Multi-server: restrict to current node via `io.local.emit()` */
  localOnly: z.boolean().optional(),
  /** Delivery flag: `.volatile` (may drop if client isn't ready) */
  volatile: z.boolean().optional(),
  /** Delivery flag: `.compress(boolean)` (set false to disable per-packet compression) */
  compress: z.boolean().optional(),
  /** Delivery flag: `.timeout(ms)` (number or binding string) */
  timeoutMs: z.union([z.number(), z.string()]).optional(),
  /** Acknowledgement configuration for `emit` callbacks & `emitWithAck` */
  ack: socketIoAckConfigSchema.optional(),
});
export type SocketIoEventDeliveryOptions = z.infer<
  typeof socketIoEventDeliveryOptionsSchema
>;

export const socketIoStepConfigSchema = z.object({
  /** Execution target: Server (`io`), Server-side `socket`, or Client `socket` */
  scope: socketIoScopeEnum.optional(),
  /** Socket.IO v4 operation to perform */
  action: socketIoActionEnum.optional(),
  /** Event name (used by emit, emitWithAck, broadcast, serverSideEmit) */
  eventName: z.string().optional(),
  /** Multiple event names (0 or more events to emit) */
  eventNames: z.array(z.string()).optional(),
  /** Bulk array source for event names (e.g. `body.events` or `step1.eventNames`) */
  eventNamesSource: z.string().optional(),
  /** Per-event payload bindings keyed by event name (falls back to step inputBindings when unset) */
  eventPayloads: z.record(z.array(pipelineStepInputBindingSchema)).optional(),
  /** Per-event delivery flags and acknowledgement options keyed by event name */
  eventDeliveryOptions: z.record(socketIoEventDeliveryOptionsSchema).optional(),
  /** Target namespace via `io.of("/ns")` (defaults to "/") */
  namespace: z.string().optional(),
  /** Room selector method: `.to(room)` vs `.in(room)` */
  roomMethod: z.enum(["to", "in"]).optional(),
  /** Target rooms / channels (supports inline strings or bindings like `room:${auth.userId}`) */
  rooms: z.array(z.string()).optional(),
  /** Bulk array source for target rooms (e.g. `body.roomIds` or `step1.rooms`) */
  roomsSource: z.string().optional(),
  /** Per-room payload bindings keyed by room name (falls back to event/step payload when unset) */
  roomPayloads: z.record(z.array(pipelineStepInputBindingSchema)).optional(),
  /** Per-room delivery flags and acknowledgement options keyed by room name (overrides event/step options) */
  roomDeliveryOptions: z.record(socketIoEventDeliveryOptionsSchema).optional(),
  /** Excluded rooms via `.except(room)` */
  exceptRooms: z.array(z.string()).optional(),
  /** Bulk array source for excluded rooms (e.g. `body.excludedRooms` or `step1.exceptRooms`) */
  exceptRoomsSource: z.string().optional(),
  /** Multi-server: restrict to current node via `io.local.emit()` */
  localOnly: z.boolean().optional(),
  /** Delivery flag: `.volatile` (may drop if client isn't ready) */
  volatile: z.boolean().optional(),
  /** Delivery flag: `.compress(boolean)` (set false to disable per-packet compression) */
  compress: z.boolean().optional(),
  /** Delivery flag: `.timeout(ms)` (number or binding string) */
  timeoutMs: z.union([z.number(), z.string()]).optional(),
  /** For `socket.disconnect(close?)` or `io.disconnectSockets(close?)` */
  closeConnection: z.boolean().optional(),
  /** Acknowledgement configuration for `emit` callbacks & `emitWithAck` */
  ack: socketIoAckConfigSchema.optional(),
  /** Server (`io`) and server-side `socket` options */
  server: z
    .object({
      enabled: z.boolean().optional(),
      adapter: z.enum(["memory", "redis", "custom"]).optional(),
      adapterConfig: z.string().optional(),
      attachMode: z.enum(["attach", "standalone", "closeOnShutdown"]).optional(),
      corsOrigin: z.string().optional(),
      path: z.string().optional(),
      pingIntervalMs: z.number().optional(),
      pingTimeoutMs: z.number().optional(),
      connectionStateRecovery: z.boolean().optional(),
      middlewares: z.array(socketIoMiddlewareSchema).optional(),
      listeners: z.array(socketIoServerListenerSchema).optional(),
      builtInEvents: z
        .array(z.enum(["connection", "disconnect", "disconnecting", "error"]))
        .optional(),
      exposedProps: z
        .array(z.enum(["id", "rooms", "handshake", "data", "connected", "recovered"]))
        .optional(),
    })
    .optional(),
  /** Client (`socket` & `socket.io` Manager) options for the target WebPage */
  client: z
    .object({
      enabled: z.boolean().optional(),
      urlOverride: z.string().optional(),
      path: z.string().optional(),
      autoConnect: z.boolean().optional(),
      lifecycleAction: z
        .enum(["auto", "connect", "open", "disconnect", "close"])
        .optional(),
      authBindings: z.record(z.string()).optional(),
      queryBindings: z.record(z.string()).optional(),
      listeners: z.array(socketIoClientListenerSchema).optional(),
      events: z.array(socketIoClientEventEnum).optional(),
      managerEvents: z.array(socketIoManagerEventEnum).optional(),
      exposedProps: z.array(z.enum(["id", "connected", "active", "io"])).optional(),
      flags: z
        .object({
          volatile: z.boolean().optional(),
          compress: z.boolean().optional(),
          timeoutMs: z.union([z.number(), z.string()]).optional(),
        })
        .optional(),
    })
    .optional(),
});
export type SocketIoStepConfig = z.infer<typeof socketIoStepConfigSchema>;


export const pipelineStepSchema: z.ZodType<PipelineStep> = z.lazy(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    type: pipelineStepTypeEnum,
    enabled: z.boolean().optional().default(true),
    runIf: conditionExprSchema.optional(),
    onError: pipelineStepOnErrorSchema.optional(),
    cacheMiss: pipelineStepCacheMissSchema.optional(),
    statusCode: z.number().optional(),
    responseMode: z.string().optional(),
    databaseId: z.string().optional(),
    tableNodeId: z.string().optional(),
    dbRefNodeId: z.string().optional(),
    externalNodeId: z.string().optional(),
    externalEndpointId: z.string().optional(),
    emailNodeId: z.string().optional(),
    emailTemplateId: z.string().optional(),
    emailMode: z.enum(["send", "batch", "reply"]).optional(),
    paymentsNodeId: z.string().optional(),
    paymentsAction: paymentsActionEnum.optional(),
    paymentsProductId: z.string().optional(),
    paymentsDiscountId: z.string().optional(),
    paymentsMeterId: z.string().optional(),
    serviceId: z.string().optional(),
    endpointId: z.string().optional(),
    operationId: z.string().optional(),
    storageNodeId: z.string().optional(),
    bucketId: z.string().optional(),
    brokerNodeId: z.string().optional(),
    messagingResourceId: z.string().optional(),
    functionRef: z
      .object({
        name: z.string(),
        importPath: z.string(),
        path: z.string().optional(),
        signature: z.string().optional(),
        isGlobal: z.boolean().optional(),
        inputSchema: z.array(stepSchemaFieldSchema).optional(),
        returnSchema: z.array(stepSchemaFieldSchema).optional(),
        returnType: z.string().optional(),
        returnIsArray: z.boolean().optional(),
      })
      .optional(),
    transformerNodeId: z.string().optional(),
    transformerRefNodeId: z.string().optional(),
    transformerName: z.string().optional(),
    edgeId: z.string().optional(),
    inputBindings: z.array(pipelineStepInputBindingSchema).optional().default([]),
    outputVariable: z.string().optional().default(""),
    declarationKind: z.enum(["const", "let", "reassign"]).optional().default("const"),
    variableOperation: z.enum(["declare", "assign"]).optional().default("declare"),
    variableDataType: z.string().optional(),
    variableSource: pipelineStepInputSourceSchema.optional(),
    variableOperator: z.enum(["=", "+=", "-=", "push"]).optional().default("="),
    variablePropertyPath: z.string().optional(),
    variableMutationKind: z.enum(["variable", "property", "array_push"]).optional().default("variable"),
    outputSchema: z.array(pipelineStepOutputSchemaFieldSchema).optional(),
    customCode: z.string().optional(),

    conditionExpr: conditionExprSchema.optional(),
    thenSteps: z.array(pipelineStepSchema).optional(),
    elseSteps: z.array(pipelineStepSchema).optional(),

    trySteps: z.array(pipelineStepSchema).optional(),
    catchSteps: z.array(pipelineStepSchema).optional(),

    cacheMissSteps: z.array(pipelineStepSchema).optional(),

    switchSource: pipelineStepInputSourceSchema.optional(),
    switchCases: z.array(switchCaseSchema).optional(),
    switchDefault: z.array(pipelineStepSchema).optional(),

    parallelBranches: z.array(parallelBranchSchema).optional(),
    failureMode: z.enum(["all", "any"]).optional(),

    loopKind: z.enum(["for_each", "while", "do_while", "for"]).optional(),
    loopSource: pipelineStepInputSourceSchema.optional(),
    iteratorVariable: z.string().optional(),
    loopForStart: z.number().optional(),
    loopForEnd: z.number().optional(),
    loopForStep: z.number().optional(),
    loopConditionExpr: conditionExprSchema.optional(),
    loopMaxIterations: z.number().optional(),
    loopBody: z.array(pipelineStepSchema).optional(),

    // realtime delivery fields (sse / websocket_emit / webrtc_emit / webhook_push)
    clientDeliveryProtocol: z.enum(["SSE", "WEBSOCKET", "WEBRTC", "API_PUSH"]).optional(),
    clientDeliveryTargetType: z.enum(["web_app", "server"]).optional(),
    clientDeliveryTargetWebAppId: z.string().optional(),
    clientDeliveryTargetPageId: z.string().optional(),
    clientDeliveryPageRefNodeId: z.string().optional(),
    clientDeliveryTargetServerId: z.string().optional(),
    clientDeliveryTargetEndpointId: z.string().optional(),
    clientDeliveryEventName: z.string().optional(),
    clientDeliveryRoom: z.string().optional(),
    clientDeliveryMediaMode: z.enum(["data", "audio", "video", "audio-video"]).optional(),
    clientDeliveryEnableDataChannel: z.boolean().optional(),
    clientDeliveryEnableAudio: z.boolean().optional(),
    clientDeliveryEnableMic: z.boolean().optional(),
    clientDeliveryEnableSpeaker: z.boolean().optional(),
    clientDeliveryEnableVideo: z.boolean().optional(),
    clientDeliveryEnableCamera: z.boolean().optional(),
    clientDeliveryEnableScreenShare: z.boolean().optional(),
    clientDeliveryEnableRemoteVideo: z.boolean().optional(),
    clientDeliveryIceServer: z.string().optional(),
    clientDeliveryWebhookUrl: z.string().optional(),
    clientDeliveryWebhookMethod: z.enum(["POST", "PUT", "PATCH"]).optional(),
    clientDeliveryFilterExpr: z.string().optional(),
    clientDeliveryPayloadMapping: z.string().optional(),
    clientDeliveryPathParamBindings: z.record(z.string()).optional(),
    clientDeliveryQueryParamBindings: z.record(z.string()).optional(),
    clientDeliverySocketIo: socketIoStepConfigSchema.optional(),
    clientDeliveryTargetMappings: z.array(clientDeliveryTargetMappingSchema).optional(),

    // websocket fields
    websocketNodeId: z.string().optional(),
    websocketResourceId: z.string().optional(),

    // webrtc_emit fields
    webrtcNodeId: z.string().optional(),
    webrtcResourceId: z.string().optional(),

    // langgraph_invoke fields
    langGraphTargetNodeId: z.string().optional(),
    langGraphStateMapping: z.record(z.string()).optional(),
    langGraphThreadIdSource: z.string().optional(),
    langGraphStreamingEnabled: z.boolean().optional(),
    langGraphStreamingProtocol: z.enum(["sse", "raw", "websocket", "kafka", "redis_stream"]).optional(),
    langGraphStreamingKafkaNodeId: z.string().optional(),
    langGraphStreamingKafkaTopic: z.string().optional(),
    langGraphStreamingKafkaKey: z.string().optional(),
    langGraphStreamingRedisNodeId: z.string().optional(),
    langGraphStreamingRedisKey: z.string().optional(),
    langGraphStreamingRoom: z.string().optional(),
    langGraphStreamingFields: z.array(z.string()).optional(),
    langGraphStreamModes: z
      .array(z.enum(["messages", "updates", "values", "custom"]))
      .optional(),
    langGraphStreamIncludeReasoning: z.boolean().optional(),
    langGraphStreamSubgraphs: z.boolean().optional(),
    langGraphOutputMode: z.enum(["full_state", "specific_fields", "last_message"]).optional(),
    langGraphOutputFields: z.array(z.string()).optional(),
    langGraphTrackTokenUsage: z.boolean().optional(),
    langGraphMessagesConfig: langGraphMessagesConfigSchema.optional(),
    langGraphAction: z.enum(["invoke", "history"]).optional(),
    langGraphHistoryFormat: z.enum(["chat_messages", "full_state"]).optional(),
    langGraphHistoryExcludeToolMessages: z.boolean().optional(),
    langGraphHistoryPaginationEnabled: z.boolean().optional(),
    langGraphHistoryLimitSource: z.string().optional(),
    langGraphHistoryLimitDefault: z.number().optional(),
    langGraphHistoryBeforeSource: z.string().optional(),
    langGraphHistorySelect: z.array(z.string()).optional(),

    // auth_verify fields
    authVerifyAuthNodeId: z.string().optional(),
    authVerifyMode: z.enum(["auto", "jwks", "better_auth_session"]).optional(),
    authVerifyExpirationPolicy: z.enum(["strict", "verify_signature_ignore_exp"]).optional(),
    authVerifyRequiredRoles: z.array(z.string()).optional(),
    authVerifyRequiredOrgRoles: z.array(z.string()).optional(),
    authVerifyRoleMatchMode: z.enum(["all", "any"]).optional(),
    authVerifyCheckRedisRevocation: z.boolean().optional(),
  })
);

export const pipelineStepInputSchema = z.lazy(() =>
  pipelineStepSchema.and(
    z.object({
      id: z.string().optional(),
    })
  )
);

// ---------------------------------------------------------------------------
// Transformer Helper Definition
// A small, pure data-transformation function (3 sections: Input | Logic | Return)
// Lives either as a global shared package or attached locally to a service node
// ---------------------------------------------------------------------------
export const transformerHelperFieldSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string(),
  required: z.boolean().optional().default(true),
  description: z.string().optional(),
  defaultValue: z.string().optional(),
  key: z.string().optional(),
  value: z.string().optional(),
  enabled: z.boolean().optional(),
  enumValues: z.array(z.string()).optional(),
  isArray: z.boolean().optional(),
});
export type TransformerHelperField = z.infer<typeof transformerHelperFieldSchema>;

export const transformerHelperFieldInputSchema = transformerHelperFieldSchema.extend({
  name: z.string().optional(),
  type: z.string().optional(),
  required: z.boolean().optional(),
});

export const transformerHelperDependencySchema = z
  .object({
    name: z.string(),
    version: z.string().optional(),
    isDev: z.boolean().optional(),
    description: z.string().optional(),
    category: z.string().optional(),
    source: z.string().optional(),
  })
  .passthrough();

export const transformerHelperSchema = z.object({
  id: z.string(),
  name: z.string().describe("camelCase function name, e.g. slugifyProductInput"),
  description: z.string().optional(),
  /** global = compiled into packages/transformers | local = compiled into service src/helpers */
  scope: z.enum(["global", "local"]),
  /** For local scope: which service node this helper belongs to */
  targetServiceId: z.string().optional(),
  /** Section 1: Input - typed fields this function accepts */
  inputSchema: z.array(transformerHelperFieldSchema),
  /** Section 2: Logic - how the transformation is defined */
  logicMode: z.enum(["natural_language", "code"]),
  prompt: z.string().optional().describe("Natural language description of the transformation"),
  code: z.string().optional().describe("TypeScript function body (return statement only, no function signature)"),
  /** Section 3: Return - typed fields this function returns */
  returnSchema: z.array(transformerHelperFieldSchema),
  isAsync: z.boolean().optional().default(false),
  importedTransformerIds: z.array(z.string()).optional(),
  customDependencies: z
    .array(transformerHelperDependencySchema)
    .optional(),
});
export type TransformerHelperDefinition = z.infer<typeof transformerHelperSchema>;

export const transformerHelperInputSchema = transformerHelperSchema.extend({
  id: z.string().optional(),
  inputSchema: z.array(transformerHelperFieldInputSchema).optional(),
  returnSchema: z.array(transformerHelperFieldInputSchema).optional(),
  importedTransformerIds: z.array(z.string()).optional(),
  customDependencies: z.array(transformerHelperDependencySchema).optional(),
});

export const transformerPackageImportSchema = z.object({
  id: z.string(),
  packageName: z.string(),
  namedImports: z.array(z.string()).optional(),
  defaultImport: z.string().optional(),
  namespaceImport: z.string().optional(),
  isTypeOnly: z.boolean().optional(),
});

export const transformerPackageImportInputSchema = transformerPackageImportSchema.extend({
  id: z.string().optional(),
});

export const reducerTypeImportSchema = z.object({
  id: z.string(),
  name: z.string(),
  typesNodeId: z.string().optional(),
  typesNodeLabel: z.string().optional(),
});
