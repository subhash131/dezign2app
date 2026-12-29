import { zodToConvex } from "convex-helpers/server/zod";
import {
  apiGatewayDataSchema,
  clientDeliveryTargetMappingSchema,
  conditionClauseSchema,
  consumedEventSchema,
  endpointSchema,
  identityProviderSchema,
  paymentsActionEnum,
  pipelineStepInputBindingSchema,
  pipelineStepInputSourceSchema,
  pipelineStepOnErrorSchema,
  pipelineStepOutputSchemaFieldSchema,
  pipelineStepTypeEnum,
  serverlessDataSchema,
  serviceDataSchema,
  serviceWebSocketListenerSchema,
  serviceWebRtcListenerSchema,
  socketIoStepConfigSchema,
  stepSchemaFieldSchema,
  webSocketListenerItemSchema,
  webSocketNodeDataSchema,
  webRtcListenerItemSchema,
  webRtcNodeDataSchema,
} from "@workspace/canvas/schemas";
import { z } from "zod";

/**
 * Convex-safe non-recursive condition expression schema.
 */
const safeConditionExprLevel1Schema = z.union([
  conditionClauseSchema,
  z.object({ and: z.array(z.any()) }),
  z.object({ or: z.array(z.any()) }),
  z.object({ not: z.any() }),
]);

const safeConditionExprSchema = z.union([
  conditionClauseSchema,
  z.object({
    and: z.array(safeConditionExprLevel1Schema),
  }),
  z.object({
    or: z.array(safeConditionExprLevel1Schema),
  }),
  z.object({
    not: safeConditionExprLevel1Schema,
  }),
]);

const safeSwitchCaseSchema = z.object({
  id: z.string().optional(),
  value: z.union([z.string(), z.number(), z.boolean()]),
  label: z.string().optional(),
  steps: z.array(z.any()),
});

const safeParallelBranchSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  steps: z.array(z.any()),
});

export const safePipelineStepCacheMissSchema = z.object({
  enabled: z.boolean().optional(),
  action: z
    .enum(["fallback_db", "early_return", "fallback_value", "throw_error"])
    .optional(),
  databaseId: z.string().optional(),
  tableNodeId: z.string().optional(),
  dbRefNodeId: z.string().optional(),
  operationId: z.string().optional(),
  functionRef: z
    .object({
      name: z.string(),
      importPath: z.string(),
      signature: z.string().optional(),
      isGlobal: z.boolean().optional(),
      inputSchema: z.array(stepSchemaFieldSchema).optional(),
      returnSchema: z.array(stepSchemaFieldSchema).optional(),
      returnIsArray: z.boolean().optional(),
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

/**
 * Full Convex-safe pipeline step schema with all exact field schemas.
 */
export const safePipelineStepSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  type: pipelineStepTypeEnum,
  enabled: z.boolean().optional(),
  runIf: safeConditionExprSchema.optional(),
  onError: pipelineStepOnErrorSchema.optional(),
  cacheMiss: safePipelineStepCacheMissSchema.optional(),
  statusCode: z.number().optional(),
  responseMode: z.string().optional(),
  databaseId: z.string().optional(),
  tableNodeId: z.string().optional(),
  dbRefNodeId: z.string().optional(),
  externalNodeId: z.string().optional(),
  externalEndpointId: z.string().optional(),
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
      importPath: z.string().optional(),
      path: z.string().optional(),
      signature: z.string().optional(),
      isGlobal: z.boolean().optional(),
      inputSchema: z.array(stepSchemaFieldSchema).optional(),
      returnSchema: z.array(stepSchemaFieldSchema).optional(),
      returnIsArray: z.boolean().optional(),
    })
    .optional(),
  transformerNodeId: z.string().optional(),
  transformerRefNodeId: z.string().optional(),
  transformerName: z.string().optional(),
  inputBindings: z.array(pipelineStepInputBindingSchema).optional(),
  outputVariable: z.string().optional(),
  declarationKind: z.enum(["const", "let", "reassign"]).optional(),
  variableOperation: z.enum(["declare", "assign"]).optional(),
  variableDataType: z.string().optional(),
  variableSource: pipelineStepInputSourceSchema.optional(),
  variableOperator: z.enum(["=", "+=", "-=", "push"]).optional(),
  variablePropertyPath: z.string().optional(),
  variableMutationKind: z.enum(["variable", "property", "array_push"]).optional(),
  outputSchema: z.array(pipelineStepOutputSchemaFieldSchema).optional(),
  customCode: z.string().optional(),

  conditionExpr: safeConditionExprSchema.optional(),
  thenSteps: z.array(z.any()).optional(),
  elseSteps: z.array(z.any()).optional(),
  trySteps: z.array(z.any()).optional(),
  catchSteps: z.array(z.any()).optional(),
  cacheMissSteps: z.array(z.any()).optional(),
  switchSource: pipelineStepInputSourceSchema.optional(),
  switchCases: z.array(safeSwitchCaseSchema).optional(),
  switchDefault: z.array(z.any()).optional(),
  parallelBranches: z.array(safeParallelBranchSchema).optional(),
  failureMode: z.enum(["all", "any"]).optional(),
  loopKind: z.enum(["for", "for_each", "while", "do_while"]).optional(),
  loopSource: pipelineStepInputSourceSchema.optional(),
  iteratorVariable: z.string().optional(),
  loopForStart: z.number().optional(),
  loopForEnd: z.number().optional(),
  loopForStep: z.number().optional(),
  loopConditionExpr: safeConditionExprSchema.optional(),
  loopMaxIterations: z.number().optional(),
  loopBody: z.array(z.any()).optional(),

  // realtime delivery fields (sse / websocket_emit / webrtc_emit / webhook_push)
  clientDeliveryProtocol: z
    .enum(["SSE", "WEBSOCKET", "WEBRTC", "API_PUSH"])
    .optional(),
  clientDeliveryTargetType: z.enum(["web_app", "server"]).optional(),
  clientDeliveryTargetWebAppId: z.string().optional(),
  clientDeliveryTargetPageId: z.string().optional(),
  clientDeliveryPageRefNodeId: z.string().optional(),
  clientDeliveryTargetServerId: z.string().optional(),
  clientDeliveryTargetEndpointId: z.string().optional(),
  clientDeliveryEventName: z.string().optional(),
  clientDeliveryRoom: z.string().optional(),
  clientDeliveryMediaMode: z
    .enum(["data", "audio", "video", "audio-video"])
    .optional(),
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
  langGraphStreamingProtocol: z
    .enum(["sse", "raw", "websocket", "kafka", "redis_stream"])
    .optional(),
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
  langGraphOutputMode: z
    .enum(["full_state", "specific_fields", "last_message"])
    .optional(),
  langGraphOutputFields: z.array(z.string()).optional(),
  langGraphTrackTokenUsage: z.boolean().optional(),
  langGraphAction: z.enum(["invoke", "history"]).optional(),
  langGraphHistoryFormat: z.enum(["chat_messages", "full_state"]).optional(),
  langGraphHistoryExcludeToolMessages: z.boolean().optional(),
  langGraphHistoryPaginationEnabled: z.boolean().optional(),
  langGraphHistoryLimitSource: z.string().optional(),
  langGraphHistoryLimitDefault: z.number().optional(),
  langGraphHistoryBeforeSource: z.string().optional(),
  langGraphHistorySelect: z.array(z.string()).optional(),
  langGraphMessagesConfig: z
    .object({
      mode: z.enum(["single", "bulk"]).optional(),
      userMessageSource: z.string().optional(),
      systemMessageSource: z.string().optional(),
      aiMessageSource: z.string().optional(),
      bulkMessagesSource: z.string().optional(),
      operation: z.enum(["append", "overwrite"]).optional(),
    })
    .optional(),

  // auth_verify fields
  authVerifyAuthNodeId: z.string().optional(),
  authVerifyMode: z.enum(["auto", "jwks", "better_auth_session"]).optional(),
  authVerifyExpirationPolicy: z
    .enum(["strict", "verify_signature_ignore_exp"])
    .optional(),
  authVerifyRequiredRoles: z.array(z.string()).optional(),
  authVerifyRequiredOrgRoles: z.array(z.string()).optional(),
  authVerifyRoleMatchMode: z.enum(["all", "any"]).optional(),
  authVerifyCheckRedisRevocation: z.boolean().optional(),

  // email_send fields
  emailNodeId: z.string().optional(),
  emailTemplateId: z.string().optional(),
  emailTemplateName: z.string().optional(),
  emailMode: z.enum(["send", "batch", "reply"]).optional(),

  // payments_operation fields
  paymentsNodeId: z.string().optional(),
  paymentsAction: paymentsActionEnum.optional(),
  paymentsProductId: z.string().optional(),
  paymentsDiscountId: z.string().optional(),
  paymentsMeterId: z.string().optional(),
});

export const safePublishedEventSchema = z.object({
  id: z.string(),
  name: z.string(),
  publishedWhen: z.string().optional(),
  brokerNodeId: z.string().optional(),
  messagingResourceId: z.string().optional(),
  resourceType: z.string().optional(),
  payloadSchema: z
    .object({
      id: z.string(),
      fields: z.array(z.any()).optional(),
      rawJson: z.string().optional(),
      mode: z.string().optional(),
      requestBodyMode: z.string().optional(),
    })
    .optional(),
  version: z.string().optional(),
  category: z.string().optional(),
  delivery: z.string().optional(),
  ordering: z.string().optional(),
  correlationId: z.string().optional(),
  deprecated: z.boolean().optional(),
  replacementEventId: z.string().optional(),
  targetNodeId: z.string().optional(),
  metadata: z
    .object({
      createdAt: z.number().optional(),
      updatedAt: z.number().optional(),
      createdByAI: z.boolean().optional(),
    })
    .optional(),
});

export const safeEndpointSchema = endpointSchema
  .omit({ pipelineSteps: true, publishedEvents: true })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
    publishedEvents: z.array(safePublishedEventSchema).optional(),
  });

export const safeConsumedEventSchema = consumedEventSchema
  .omit({
    pipelineSteps: true,
    retryPolicy: true,
    isIdempotent: true,
    name: true,
    eventId: true,
    brokerNodeId: true,
    messagingResourceId: true,
  })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
    retryPolicy: z.string().optional(),
    isIdempotent: z.boolean().optional(),
    name: z.string().optional(),
    eventId: z.string().optional(),
    brokerNodeId: z.string().optional(),
    messagingResourceId: z.string().optional(),
  });

export const safeBackendEventSchema = z.union([
  safePublishedEventSchema,
  safeConsumedEventSchema,
]);

const safeRouteGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  basePath: z.string(),
  endpoints: z.array(safeEndpointSchema),
});

const safeServiceWebSocketListenerSchema = serviceWebSocketListenerSchema
  .omit({
    pipelineSteps: true,
  })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
  });

const safeServiceWebRtcListenerSchema = serviceWebRtcListenerSchema
  .omit({
    pipelineSteps: true,
  })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
  });

const safeWebSocketListenerItemSchema = webSocketListenerItemSchema
  .omit({
    pipelineSteps: true,
  })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
  });

const safeWebRtcListenerItemSchema = webRtcListenerItemSchema
  .omit({
    pipelineSteps: true,
  })
  .extend({
    pipelineSteps: z.array(safePipelineStepSchema).optional(),
  });

export const safeWebSocketNodeDataSchema = webSocketNodeDataSchema
  .omit({
    listeners: true,
    clientListeners: true,
  })
  .extend({
    listeners: z.array(safeWebSocketListenerItemSchema).optional(),
    clientListeners: z.array(safeWebSocketListenerItemSchema).optional(),
  });

export const safeWebRtcNodeDataSchema = webRtcNodeDataSchema
  .omit({
    rtcListeners: true,
    rtcClientListeners: true,
  })
  .extend({
    rtcListeners: z.array(safeWebRtcListenerItemSchema).optional(),
    rtcClientListeners: z.array(safeWebRtcListenerItemSchema).optional(),
  });

export const safeServiceDataSchema = serviceDataSchema
  .omit({
    endpoints: true,
    consumedEvents: true,
    publishedEvents: true,
    routeGroups: true,
    webSocketListeners: true,
    webRtcListeners: true,
  })
  .extend({
    endpoints: z.array(safeEndpointSchema).optional(),
    consumedEvents: z.array(safeConsumedEventSchema).optional(),
    publishedEvents: z.array(safePublishedEventSchema).optional(),
    routeGroups: z.array(safeRouteGroupSchema).optional(),
    webSocketListeners: z.array(safeServiceWebSocketListenerSchema).optional(),
    webRtcListeners: z.array(safeServiceWebRtcListenerSchema).optional(),
  });

export const safeServerlessDataSchema = serverlessDataSchema
  .omit({
    endpoints: true,
  })
  .extend({
    endpoints: z.array(safeEndpointSchema).optional(),
  });

export const safeApiGatewayDataSchema = apiGatewayDataSchema
  .omit({
    endpoints: true,
    routeGroups: true,
  })
  .extend({
    endpoints: z.array(safeEndpointSchema).optional(),
    routeGroups: z.array(safeRouteGroupSchema).optional(),
  });

export const backendEndpointDataValidator = zodToConvex(safeEndpointSchema);

export const backendIdentityProviderDataValidator = zodToConvex(
  identityProviderSchema,
);

export const backendEventDataValidator = zodToConvex(
  z.union([safePublishedEventSchema, safeConsumedEventSchema]),
);
