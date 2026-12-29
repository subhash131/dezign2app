import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod";
import { z } from "zod";
import { transformerPackageImportSchema } from "@workspace/canvas/schemas";
import {
  envVarConvexValidator,
  nodeDependencyItemConvexValidator,
} from "./shared";

const langgraphPackageImportValidator = zodToConvex(
  transformerPackageImportSchema,
);

const compactScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

const compactParameterSchema = z.object({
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

const compactStepSourceSchema = z.object({
  kind: z.string(),
  field: z.string().optional(),
  stepId: z.string().optional(),
  value: compactScalarSchema.optional(),
});

const compactStepBindingSchema = z.object({
  argName: z.string(),
  source: compactStepSourceSchema,
});

const compactConditionExprSchema = z.object({
  left: compactStepSourceSchema.optional(),
  operator: z.string().optional(),
  right: compactStepSourceSchema.optional(),
  and: z.array(z.object({ operator: z.string().optional() })).optional(),
  or: z.array(z.object({ operator: z.string().optional() })).optional(),
});

const compactToolNestedStepSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  label: z.string().optional(),
  description: z.string().optional(),
  type: z.string(),
  enabled: z.boolean().optional(),
  statusCode: z.number().optional(),
  responseMode: z.string().optional(),
  databaseId: z.string().optional(),
  tableNodeId: z.string().optional(),
  dbRefNodeId: z.string().optional(),
  redisNodeId: z.string().optional(),
  schemaNodeId: z.string().optional(),
  externalNodeId: z.string().optional(),
  externalEndpointId: z.string().optional(),
  serviceId: z.string().optional(),
  endpointId: z.string().optional(),
  operationId: z.string().optional(),
  storageNodeId: z.string().optional(),
  bucketId: z.string().optional(),
  brokerNodeId: z.string().optional(),
  messagingResourceId: z.string().optional(),
  transformerNodeId: z.string().optional(),
  transformerRefNodeId: z.string().optional(),
  transformerName: z.string().optional(),
  inputBindings: z.array(compactStepBindingSchema).optional(),
  outputVariable: z.string().optional(),
  declarationKind: z.string().optional(),
  variableOperation: z.string().optional(),
  variableDataType: z.string().optional(),
  variableSource: compactStepSourceSchema.optional(),
  customCode: z.string().optional(),
});

const compactToolPipelineStepSchema = compactToolNestedStepSchema.extend({
  emailNodeId: z.string().optional(),
  emailTemplateId: z.string().optional(),
  emailTemplateName: z.string().optional(),
  emailMode: z.string().optional(),
  paymentsNodeId: z.string().optional(),
  paymentsAction: z.string().optional(),
  paymentsProductId: z.string().optional(),
  paymentsDiscountId: z.string().optional(),
  paymentsMeterId: z.string().optional(),
  websocketNodeId: z.string().optional(),
  websocketResourceId: z.string().optional(),
  webrtcNodeId: z.string().optional(),
  webrtcResourceId: z.string().optional(),
  runIf: compactConditionExprSchema.optional(),
  functionRef: z
    .object({
      name: z.string(),
      importPath: z.string().optional(),
      path: z.string().optional(),
      signature: z.string().optional(),
      isGlobal: z.boolean().optional(),
    })
    .optional(),
  outputSchema: z
    .array(
      z.object({
        name: z.string(),
        type: z.string(),
        required: z.boolean().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  transformerRef: z.string().optional(),
  systemPrompt: z.string().optional(),
  pushProtocol: z.string().optional(),
  llmConfig: z
    .object({
      enabled: z.boolean().optional(),
      provider: z.string().optional(),
      model: z.string().optional(),
      temperature: z.number().optional(),
    })
    .optional(),
  variableOperator: z.string().optional(),
  variablePropertyPath: z.string().optional(),
  variableMutationKind: z.string().optional(),
  conditionExpr: compactConditionExprSchema.optional(),
  thenSteps: z.array(compactToolNestedStepSchema).optional(),
  elseSteps: z.array(compactToolNestedStepSchema).optional(),
  trySteps: z.array(compactToolNestedStepSchema).optional(),
  catchSteps: z.array(compactToolNestedStepSchema).optional(),
  switchSource: compactStepSourceSchema.optional(),
  switchCases: z
    .array(
      z.object({
        id: z.string().optional(),
        value: z.union([z.string(), z.number(), z.boolean()]),
        label: z.string().optional(),
        steps: z.array(compactToolNestedStepSchema),
      }),
    )
    .optional(),
  switchDefault: z.array(compactToolNestedStepSchema).optional(),
  parallelBranches: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string().optional(),
        steps: z.array(compactToolNestedStepSchema),
      }),
    )
    .optional(),
  failureMode: z.string().optional(),
  loopKind: z.string().optional(),
  loopSource: compactStepSourceSchema.optional(),
  iteratorVariable: z.string().optional(),
  loopForStart: z.number().optional(),
  loopForEnd: z.number().optional(),
  loopForStep: z.number().optional(),
  loopConditionExpr: compactConditionExprSchema.optional(),
  loopMaxIterations: z.number().optional(),
  loopBody: z.array(compactToolNestedStepSchema).optional(),
});

export const safeToolDefinitionSchema = z.object({
  id: z.string().optional(),
  toolId: z.string().optional(),
  label: z.string().optional(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  inputSchema: z.string().optional(),
  inputFields: z.array(compactParameterSchema).optional(),
  endpointUrl: z.string().optional(),
  mcpConnectionId: z.string().optional(),
  remoteToolName: z.string().optional(),
  returnDirect: z.boolean().optional(),
  returnType: z.string().optional(),
  outputSchema: z.string().optional(),
  outputFields: z.array(compactParameterSchema).optional(),
  returnBinding: compactStepBindingSchema.optional(),
  commandConfig: z
    .object({
      stateUpdates: z.array(
        z.object({
          channelKey: z.string(),
          mode: z.string().optional(),
          value: z.string().optional(),
        }),
      ),
    })
    .optional(),
  functionBody: z.string().optional(),
  implementationMode: z.string().optional(),
  prompt: z.string().optional(),
  pipelineSteps: z.array(compactToolPipelineStepSchema).optional(),
  executionMode: z.string().optional(),
  headless: z.boolean().optional(),
  contextAccess: z
    .object({
      enabled: z.boolean().optional(),
      fields: z.array(z.string()).optional(),
    })
    .optional(),
  storeAccess: z
    .object({
      enabled: z.boolean().optional(),
      namespace: z.string().optional(),
      operations: z.array(z.string()).optional(),
    })
    .optional(),
  streamWriter: z.boolean().optional(),
  errorHandling: z
    .object({
      enabled: z.boolean().optional(),
      retryCount: z.number().optional(),
      customErrorMessage: z.string().optional(),
    })
    .optional(),
  testCases: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.string().optional(),
        description: z.string().optional(),
        rawInputJson: z.string().optional(),
        expectedOutput: z.string().optional(),
        expectError: z.boolean().optional(),
        lastStatus: z.string().optional(),
        lastOutput: z.string().optional(),
        lastError: z.string().optional(),
        lastRunAt: z.string().optional(),
      }),
    )
    .optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
});

export const toolDefinitionConvexValidator = zodToConvex(safeToolDefinitionSchema);
export const langgraphPipelineStepConvexValidator = zodToConvex(
  compactToolPipelineStepSchema,
);

// ─── Concrete Strict Sub-Validators (Zero v.any()) ────────────────────────────

export const langgraphPositionValidator = v.object({
  x: v.number(),
  y: v.number(),
});

export const langgraphScalarValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.null(),
);

export const langgraphChannelDefaultValueValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.array(v.string()),
  v.record(v.string(), v.union(v.string(), v.number(), v.boolean())),
);

export const langgraphCustomTypeFieldValidator = v.object({
  id: v.string(),
  name: v.string(),
  type: v.string(),
  required: v.optional(v.boolean()),
  isArray: v.optional(v.boolean()),
  description: v.optional(v.string()),
  defaultValue: v.optional(v.string()),
  enumValues: v.optional(v.array(v.string())),
  isInherited: v.optional(v.boolean()),
  isOmitted: v.optional(v.boolean()),
});

export const langgraphCustomTypeItemValidator = v.object({
  id: v.string(),
  name: v.string(),
  kind: v.union(
    v.literal("interface"),
    v.literal("type"),
    v.literal("enum"),
    v.literal("function"),
  ),
  description: v.optional(v.string()),
  fields: v.optional(v.array(langgraphCustomTypeFieldValidator)),
  enumValues: v.optional(v.array(v.string())),
  typeAliasValue: v.optional(v.string()),
  returnType: v.optional(v.string()),
  rawCode: v.optional(v.string()),
  packageSource: v.optional(v.string()),
  isReadOnly: v.optional(v.boolean()),
  isExtendable: v.optional(v.boolean()),
  extendedFrom: v.optional(v.string()),
  extendedFromTypeId: v.optional(v.string()),
});

export const langgraphInputChannelValidator = v.object({
  id: v.optional(v.string()),
  key: v.string(),
  type: v.union(
    v.literal("string"),
    v.literal("messages"),
    v.literal("number"),
    v.literal("boolean"),
    v.literal("object"),
    v.literal("array"),
  ),
  required: v.optional(v.boolean()),
  description: v.optional(v.string()),
  defaultValue: v.optional(langgraphChannelDefaultValueValidator),
  source: v.optional(v.union(v.literal("request"), v.literal("custom"))),
  stateChannelKey: v.optional(v.string()),
  transition: v.optional(
    v.union(
      v.literal("direct"),
      v.literal("as_human_message"),
      v.literal("append_to_list"),
      v.literal("merge_object"),
      v.literal("parse_json"),
      v.literal("transformer"),
    ),
  ),
  reducerAction: v.optional(v.string()),
  transformerRef: v.optional(v.string()),
});

export const langgraphStateChannelValidator = v.object({
  key: v.string(),
  type: v.union(
    v.literal("messages"),
    v.literal("string"),
    v.literal("number"),
    v.literal("boolean"),
    v.literal("array"),
    v.literal("object"),
  ),
  reducer: v.string(),
  description: v.optional(v.string()),
  defaultValue: v.optional(langgraphChannelDefaultValueValidator),
  customReducerCode: v.optional(v.string()),
  packageImports: v.optional(v.array(langgraphPackageImportValidator)),
  customTypeId: v.optional(v.string()),
  customTypeName: v.optional(v.string()),
  customTypeSchema: v.optional(langgraphCustomTypeItemValidator),
});

export const langgraphCustomReducerValidator = v.object({
  id: v.string(),
  name: v.string(),
  code: v.string(),
  description: v.optional(v.string()),
  targetField: v.optional(v.string()),
});

export const langgraphOutputChannelValidator = v.object({
  id: v.string(),
  name: v.string(),
  type: v.union(
    v.literal("sse"),
    v.literal("websocket"),
    v.literal("event"),
    v.literal("webhook"),
    v.literal("rest"),
  ),
  topicOrEventName: v.optional(v.string()),
  targetStateChannel: v.optional(v.string()),
  description: v.optional(v.string()),
  streamContentMode: v.optional(
    v.union(
      v.literal("ai_node_tokens"),
      v.literal("structured_output"),
      v.literal("step_output"),
      v.literal("full_state"),
    ),
  ),
  sourceStepId: v.optional(v.string()),
  boundRouteIds: v.optional(v.array(v.string())),
  schemaJson: v.optional(v.string()),
  position: v.optional(langgraphPositionValidator),
});

export const langgraphOutputPortValidator = v.object({
  id: v.string(),
  label: v.string(),
  description: v.optional(v.string()),
});

export const langgraphVectorStoreConfigValidator = v.object({
  enabled: v.optional(v.boolean()),
  provider: v.optional(
    v.union(
      v.literal("convex"),
      v.literal("pinecone"),
      v.literal("pgvector"),
      v.literal("qdrant"),
    ),
  ),
  embeddingModel: v.optional(v.string()),
  collection: v.optional(v.string()),
  topK: v.optional(v.number()),
  similarityThreshold: v.optional(v.number()),
});

export const langgraphMemoryConfigValidator = v.object({
  enabled: v.optional(v.boolean()),
  checkpointer: v.optional(v.string()),
  checkpointerNodeId: v.optional(v.string()),
  checkpointerEnvVar: v.optional(v.string()),
  checkpointerConnectionId: v.optional(v.string()),
  connectionString: v.optional(v.string()),
  threadIdKey: v.optional(v.string()),
  threadScope: v.optional(
    v.union(v.literal("session"), v.literal("user"), v.literal("global")),
  ),
  autoSummarize: v.optional(v.boolean()),
  maxWindowMessages: v.optional(v.number()),
  vectorStore: v.optional(langgraphVectorStoreConfigValidator),
});

export const langgraphMcpConnectionValidator = v.object({
  id: v.string(),
  name: v.string(),
  url: v.string(),
  transport: v.optional(v.union(v.literal("sse"), v.literal("http"))),
  authRef: v.optional(v.string()),
});

export const langgraphEndNodeValidator = v.object({
  id: v.string(),
  label: v.optional(v.string()),
  position: v.optional(langgraphPositionValidator),
});

export const langgraphModelConfigValidator = v.object({
  provider: v.optional(v.string()),
  model: v.optional(v.string()),
  temperature: v.optional(v.number()),
  maxTokens: v.optional(v.number()),
  systemPrompt: v.optional(v.string()),
  baseUrl: v.optional(v.string()),
  url: v.optional(v.string()),
  method: v.optional(v.string()),
  headersJson: v.optional(v.string()),
  bodyJson: v.optional(v.string()),
  apiKey: v.optional(v.string()),
  apiKeyHeader: v.optional(v.string()),
  customLlmNodeId: v.optional(v.string()),
});

export const langgraphStateUpdateItemValidator = v.object({
  channelKey: v.string(),
  reducer: v.optional(v.string()),
  action: v.optional(v.string()),
  source: v.optional(
    v.union(
      v.literal("structured_field"),
      v.literal("structured_full"),
      v.literal("message_content"),
      v.literal("message_object"),
      v.literal("tool_output"),
      v.literal("expression"),
      v.literal("literal"),
      v.literal("none"),
    ),
  ),
  schemaField: v.optional(v.string()),
  mode: v.optional(
    v.union(v.literal("set"), v.literal("append"), v.literal("expression")),
  ),
  value: v.optional(v.string()),
});

export const langgraphRouterBranchConditionValidator = v.object({
  field: v.optional(v.string()),
  operator: v.optional(v.string()),
  value: v.optional(v.string()),
});

export const langgraphRouterBranchValidator = v.object({
  id: v.string(),
  label: v.string(),
  field: v.string(),
  operator: v.union(
    v.literal("eq"),
    v.literal("neq"),
    v.literal("gt"),
    v.literal("gte"),
    v.literal("lt"),
    v.literal("lte"),
    v.literal("contains"),
    v.literal("is_not_null"),
    v.literal("has_tool_calls"),
    v.literal("expression"),
  ),
  value: v.optional(v.string()),
  isDefault: v.optional(v.boolean()),
  conditions: v.optional(v.array(langgraphRouterBranchConditionValidator)),
  targetId: v.optional(v.string()),
});

export const langgraphRouterConfigValidator = v.object({
  branches: v.array(langgraphRouterBranchValidator),
  defaultBranchId: v.optional(v.string()),
});

export const langgraphStepTypeValidator = v.union(
  v.literal("llm_call"),
  v.literal("tool_node"),
  v.literal("evaluator"),
  v.literal("summarizer"),
  v.literal("custom_code"),
  v.literal("transformer"),
  v.literal("transform"),
  v.literal("human_gate"),
  v.literal("interrupt"),
  v.literal("vector_search"),
  v.literal("router"),
);

export const langgraphHumanGateConfigValidator = v.object({
  approvalPrompt: v.string(),
  timeoutMs: v.optional(v.number()),
  requiredRole: v.optional(v.string()),
});

export const langgraphInterruptConfigValidator = v.object({
  callbackKey: v.string(),
  timeoutMs: v.optional(v.number()),
});

export const langgraphCustomCodeValidator = v.object({
  body: v.string(),
  timeoutMs: v.optional(v.number()),
  memoryLimitMb: v.optional(v.number()),
});

export const langgraphRetryPolicyValidator = v.object({
  maxAttempts: v.number(),
  backoffFactor: v.number(),
});

export const langgraphStepInputBindingValidator = zodToConvex(
  compactStepBindingSchema,
);

export const langgraphStepFieldsValidator = {
  stepId: v.string(),
  name: v.string(),
  type: langgraphStepTypeValidator,
  modelConfig: v.optional(langgraphModelConfigValidator),
  humanGateConfig: v.optional(langgraphHumanGateConfigValidator),
  interruptConfig: v.optional(langgraphInterruptConfigValidator),
  vectorSearchConfig: v.optional(langgraphVectorStoreConfigValidator),
  customCode: v.optional(langgraphCustomCodeValidator),
  routerConfig: v.optional(langgraphRouterConfigValidator),
  tools: v.optional(v.array(v.string())),
  transformers: v.optional(v.array(v.string())),
  retryPolicy: v.optional(langgraphRetryPolicyValidator),
  transformerNodeId: v.optional(v.string()),
  transformerRef: v.optional(v.string()),
  functionRef: v.optional(
    v.object({
      name: v.string(),
      importPath: v.optional(v.string()),
    }),
  ),
  inputBindings: v.optional(v.array(langgraphStepInputBindingValidator)),
  outputVariable: v.optional(v.string()),
  outputSchema: v.optional(
    v.array(
      v.object({
        name: v.string(),
        type: v.string(),
        required: v.optional(v.boolean()),
      }),
    ),
  ),
  pipelineSteps: v.optional(v.array(langgraphPipelineStepConvexValidator)),
  stateUpdates: v.optional(
    v.array(
      v.object({
        channelKey: v.string(),
        value: v.optional(v.string()),
        mode: v.optional(
          v.union(v.literal("set"), v.literal("append"), v.literal("expression")),
        ),
      }),
    ),
  ),
  position: v.optional(langgraphPositionValidator),
};

export const langgraphEdgeTargetValidator = v.object({
  id: v.string(),
  kind: v.union(v.literal("step"), v.literal("port"), v.literal("end")),
  targetHandle: v.optional(v.string()),
});

export const langgraphEdgeConditionValidator = v.object({
  field: v.optional(v.string()),
  operator: v.optional(v.string()),
  value: v.optional(langgraphScalarValidator),
});

export const langgraphSendConfigValidator = v.object({
  enabled: v.optional(v.boolean()),
  itemsField: v.optional(v.string()),
  itemTarget: v.optional(
    v.object({
      id: v.string(),
      kind: v.union(v.literal("step"), v.literal("port"), v.literal("end")),
    }),
  ),
  joinStepId: v.optional(v.string()),
  batchErrorPolicy: v.optional(v.string()),
});

export const langgraphEdgeFieldsValidator = {
  edgeId: v.string(),
  source: v.string(),
  sourceHandle: v.optional(v.string()),
  targetHandle: v.optional(v.string()),
  targets: v.array(langgraphEdgeTargetValidator),
  condition: v.optional(langgraphEdgeConditionValidator),
  isDefault: v.optional(v.boolean()),
  sendConfig: v.optional(langgraphSendConfigValidator),
};

export const langgraphAgentStreamConfigValidator = v.object({
  enabled: v.optional(v.boolean()),
  version: v.optional(v.string()),
  selectedEvents: v.optional(v.array(v.string())),
  envelope: v.optional(
    v.object({
      includeEvent: v.optional(v.boolean()),
      includeAgent: v.optional(v.boolean()),
      includeRunId: v.optional(v.boolean()),
      includeTimestamp: v.optional(v.boolean()),
      includeDelta: v.optional(v.boolean()),
      includeContent: v.optional(v.boolean()),
      includeTool: v.optional(v.boolean()),
      includeInputs: v.optional(v.boolean()),
      includeOutput: v.optional(v.boolean()),
      includeUsage: v.optional(v.boolean()),
      flattenPayload: v.optional(v.boolean()),
      stripEmptyDeltas: v.optional(v.boolean()),
    }),
  ),
  transformer: v.optional(
    v.object({
      mode: v.optional(
        v.union(
          v.literal("standard_sse"),
          v.literal("ai_sdk"),
          v.literal("openai_chunk"),
          v.literal("minimal"),
          v.literal("full_trace"),
          v.literal("custom"),
        ),
      ),
      customCode: v.optional(v.string()),
    }),
  ),
});

export const langgraphAgentResponseFormatValidator = v.object({
  enabled: v.optional(v.boolean()),
  strategy: v.optional(
    v.union(v.literal("auto"), v.literal("provider"), v.literal("tool")),
  ),
  schemaType: v.optional(
    v.union(
      v.literal("json_schema"),
      v.literal("zod"),
      v.literal("standard_schema"),
    ),
  ),
  schemaName: v.optional(v.string()),
  schemaJson: v.optional(v.string()),
  toolMessageContent: v.optional(v.string()),
  handleErrorMode: v.optional(
    v.union(
      v.literal("default"),
      v.literal("custom_message"),
      v.literal("disabled"),
    ),
  ),
  customErrorMessage: v.optional(v.string()),
});

export const langgraphAgentMemoryConfigValidator = v.object({
  enabled: v.optional(v.boolean()),
  checkpointer: v.optional(v.string()),
  threadIdKey: v.optional(v.string()),
  threadScope: v.optional(
    v.union(v.literal("session"), v.literal("user"), v.literal("global")),
  ),
  autoSummarize: v.optional(v.boolean()),
  maxWindowMessages: v.optional(v.number()),
  saveMessages: v.optional(v.boolean()),
});

export const langgraphAgentFieldsValidator = {
  agentId: v.string(),
  name: v.string(),
  systemPrompt: v.optional(v.string()),
  llmNodeId: v.optional(v.string()),
  modelConfig: v.optional(langgraphModelConfigValidator),
  llmConfig: v.optional(
    v.object({
      enabled: v.optional(v.boolean()),
      provider: v.optional(v.string()),
      model: v.optional(v.string()),
      temperature: v.optional(v.number()),
    }),
  ),
  stateUpdatesConfig: v.optional(v.object({ enabled: v.optional(v.boolean()) })),
  middlewareConfig: v.optional(v.object({ enabled: v.optional(v.boolean()) })),
  streamConfig: v.optional(langgraphAgentStreamConfigValidator),
  trackTokenUsage: v.optional(v.boolean()),
  langGraphTrackTokenUsage: v.optional(v.boolean()),
  responseFormat: v.optional(langgraphAgentResponseFormatValidator),
  memoryConfig: v.optional(langgraphAgentMemoryConfigValidator),
  stateUpdates: v.optional(v.array(langgraphStateUpdateItemValidator)),
  customCode: v.optional(v.object({ body: v.optional(v.string()) })),
  nodeSteps: v.optional(v.array(v.string())),
  pipelineSteps: v.optional(v.array(langgraphPipelineStepConvexValidator)),
  tools: v.optional(v.array(v.string())),
  middleware: v.optional(v.array(v.string())),
  transformers: v.optional(v.array(v.string())),
  memory: v.optional(v.array(v.string())),
  position: v.optional(langgraphPositionValidator),
};

export const langgraphGraphFieldsValidator = {
  version: v.optional(v.number()),
  recursionLimit: v.optional(v.number()),
  stepTimeoutMs: v.optional(v.number()),
  trackTokenUsage: v.optional(v.boolean()),
  langGraphTrackTokenUsage: v.optional(v.boolean()),
  inputChannels: v.array(langgraphInputChannelValidator),
  stateChannels: v.array(langgraphStateChannelValidator),
  customReducers: v.optional(v.array(langgraphCustomReducerValidator)),
  outputChannels: v.optional(v.array(langgraphOutputChannelValidator)),
  outputPorts: v.optional(v.array(langgraphOutputPortValidator)),
  memoryConfig: v.optional(langgraphMemoryConfigValidator),
  mcpServerConnections: v.optional(v.array(langgraphMcpConnectionValidator)),
  startNodePosition: v.optional(langgraphPositionValidator),
  stateNodePosition: v.optional(langgraphPositionValidator),
  checkpointerNodePosition: v.optional(langgraphPositionValidator),
  endNodePosition: v.optional(langgraphPositionValidator),
  agentNodePosition: v.optional(langgraphPositionValidator),
  endNodes: v.optional(v.array(langgraphEndNodeValidator)),
};

export const langgraphToolFieldsValidator = {
  toolId: v.string(),
  label: v.optional(v.string()),
  name: v.string(),
  description: v.string(),
  source: v.string(),
  inputSchema: v.optional(v.string()),
  inputFields: v.optional(zodToConvex(z.array(compactParameterSchema))),
  endpointUrl: v.optional(v.string()),
  mcpConnectionId: v.optional(v.string()),
  remoteToolName: v.optional(v.string()),
  returnDirect: v.optional(v.boolean()),
  returnType: v.optional(v.string()),
  outputSchema: v.optional(v.string()),
  outputFields: v.optional(zodToConvex(z.array(compactParameterSchema))),
  returnBinding: v.optional(langgraphStepInputBindingValidator),
  commandConfig: v.optional(
    v.object({
      stateUpdates: v.array(
        v.object({
          channelKey: v.string(),
          mode: v.optional(v.string()),
          value: v.optional(v.string()),
        }),
      ),
    }),
  ),
  functionBody: v.optional(v.string()),
  implementationMode: v.optional(v.string()),
  prompt: v.optional(v.string()),
  pipelineSteps: v.optional(v.array(langgraphPipelineStepConvexValidator)),
  executionMode: v.optional(v.string()),
  headless: v.optional(v.boolean()),
  contextAccess: v.optional(
    v.object({
      enabled: v.optional(v.boolean()),
      fields: v.optional(v.array(v.string())),
    }),
  ),
  storeAccess: v.optional(
    v.object({
      enabled: v.optional(v.boolean()),
      namespace: v.optional(v.string()),
      operations: v.optional(v.array(v.string())),
    }),
  ),
  streamWriter: v.optional(v.boolean()),
  errorHandling: v.optional(
    v.object({
      enabled: v.optional(v.boolean()),
      retryCount: v.optional(v.number()),
      customErrorMessage: v.optional(v.string()),
    }),
  ),
  testCases: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        kind: v.optional(v.string()),
        description: v.optional(v.string()),
        rawInputJson: v.optional(v.string()),
        expectedOutput: v.optional(v.string()),
        expectError: v.optional(v.boolean()),
        lastStatus: v.optional(v.string()),
        lastOutput: v.optional(v.string()),
        lastError: v.optional(v.string()),
        lastRunAt: v.optional(v.string()),
      }),
    ),
  ),
  position: v.optional(langgraphPositionValidator),
};

export const langgraphResourceKindValidator = v.union(
  v.literal("llm"),
  v.literal("llm_ref"),
  v.literal("tool_ref"),
  v.literal("middleware"),
  v.literal("middleware_ref"),
  v.literal("memory"),
  v.literal("memory_ref"),
  v.literal("agent_ref"),
  v.literal("node_ref"),
  v.literal("state_reducer_ref"),
  v.literal("transformer"),
  v.literal("transformer_ref"),
  v.literal("types"),
  v.literal("types_ref"),
);

const langgraphLlmDefValidator = v.object({
  id: v.string(),
  label: v.string(),
  provider: v.optional(v.string()),
  url: v.optional(v.string()),
  baseUrl: v.optional(v.string()),
  method: v.optional(v.string()),
  headersJson: v.optional(v.string()),
  bodyJson: v.optional(v.string()),
  model: v.optional(v.string()),
  apiKey: v.optional(v.string()),
  apiKeyHeader: v.optional(v.string()),
  temperature: v.optional(v.number()),
  maxTokens: v.optional(v.number()),
  position: v.optional(langgraphPositionValidator),
});

const langgraphMiddlewareTypeValidator = v.union(
  v.literal("human_in_the_loop"),
  v.literal("rate_limit"),
  v.literal("logging_tracing"),
  v.literal("summarization"),
  v.literal("model_call_limit"),
  v.literal("tool_call_limit"),
  v.literal("model_fallback"),
  v.literal("pii_detection"),
  v.literal("todo_list"),
  v.literal("llm_tool_selector"),
  v.literal("tool_retry"),
  v.literal("model_retry"),
  v.literal("llm_tool_emulator"),
  v.literal("context_editing"),
  v.literal("provider_tool_search"),
  v.literal("filesystem"),
  v.literal("subagent"),
  v.literal("custom"),
);

const langgraphMiddlewareDefValidator = v.object({
  id: v.optional(v.string()),
  middlewareId: v.optional(v.string()),
  name: v.string(),
  type: langgraphMiddlewareTypeValidator,
  humanInTheLoopConfig: v.optional(
    v.object({
      interruptOn: v.optional(v.record(v.string(), v.boolean())),
      approvalPrompt: v.optional(v.string()),
      requiredRole: v.optional(v.string()),
    }),
  ),
  rateLimitConfig: v.optional(
    v.object({
      requestsPerMinute: v.number(),
      windowMs: v.optional(v.number()),
    }),
  ),
  loggingConfig: v.optional(
    v.object({
      logLevel: v.union(
        v.literal("debug"),
        v.literal("info"),
        v.literal("warn"),
        v.literal("error"),
      ),
      tracingTarget: v.optional(
        v.union(
          v.literal("langsmith"),
          v.literal("opentelemetry"),
          v.literal("convex"),
        ),
      ),
    }),
  ),
  summarizationConfig: v.optional(
    v.object({
      model: v.optional(v.string()),
      triggerTokens: v.optional(v.number()),
      triggerMessages: v.optional(v.number()),
      triggerFraction: v.optional(v.number()),
      keepMessages: v.optional(v.number()),
      keepTokens: v.optional(v.number()),
      keepFraction: v.optional(v.number()),
      summaryPrompt: v.optional(v.string()),
      trimTokensToSummarize: v.optional(v.number()),
      summaryPrefix: v.optional(v.string()),
    }),
  ),
  modelCallLimitConfig: v.optional(
    v.object({
      threadLimit: v.optional(v.number()),
      runLimit: v.optional(v.number()),
      exitBehavior: v.optional(v.union(v.literal("end"), v.literal("error"))),
    }),
  ),
  toolCallLimitConfig: v.optional(
    v.object({
      toolName: v.optional(v.string()),
      threadLimit: v.optional(v.number()),
      runLimit: v.optional(v.number()),
      exitBehavior: v.optional(
        v.union(v.literal("continue"), v.literal("error"), v.literal("end")),
      ),
    }),
  ),
  modelFallbackConfig: v.optional(
    v.object({ fallbackModels: v.optional(v.array(v.string())) }),
  ),
  piiConfig: v.optional(
    v.object({
      piiType: v.optional(v.string()),
      strategy: v.optional(
        v.union(
          v.literal("redact"),
          v.literal("block"),
          v.literal("mask"),
          v.literal("hash"),
        ),
      ),
      detectorPattern: v.optional(v.string()),
      applyToInput: v.optional(v.boolean()),
      applyToOutput: v.optional(v.boolean()),
      applyToToolResults: v.optional(v.boolean()),
    }),
  ),
  todoListConfig: v.optional(
    v.object({
      enableWriteTodos: v.optional(v.boolean()),
      autoInjectPrompt: v.optional(v.boolean()),
      initialTasks: v.optional(v.string()),
    }),
  ),
  llmToolSelectorConfig: v.optional(
    v.object({
      model: v.optional(v.string()),
      maxTools: v.optional(v.number()),
      alwaysInclude: v.optional(v.array(v.string())),
      systemPrompt: v.optional(v.string()),
    }),
  ),
  toolRetryConfig: v.optional(
    v.object({
      maxRetries: v.optional(v.number()),
      backoffFactor: v.optional(v.number()),
      initialDelayMs: v.optional(v.number()),
      maxDelayMs: v.optional(v.number()),
      jitter: v.optional(v.boolean()),
      onFailure: v.optional(
        v.union(v.literal("continue"), v.literal("error")),
      ),
      tools: v.optional(v.array(v.string())),
    }),
  ),
  modelRetryConfig: v.optional(
    v.object({
      maxRetries: v.optional(v.number()),
      backoffFactor: v.optional(v.number()),
      initialDelayMs: v.optional(v.number()),
      maxDelayMs: v.optional(v.number()),
      jitter: v.optional(v.boolean()),
      onFailure: v.optional(
        v.union(v.literal("continue"), v.literal("error")),
      ),
    }),
  ),
  toolEmulatorConfig: v.optional(
    v.object({
      model: v.optional(v.string()),
      emulatedTools: v.optional(v.array(v.string())),
    }),
  ),
  contextEditingConfig: v.optional(
    v.object({
      triggerTokens: v.optional(v.number()),
      keep: v.optional(v.number()),
      clearToolInputs: v.optional(v.boolean()),
      excludeTools: v.optional(v.array(v.string())),
      placeholder: v.optional(v.string()),
    }),
  ),
  providerToolSearchConfig: v.optional(
    v.object({ searchableTools: v.optional(v.array(v.string())) }),
  ),
  filesystemConfig: v.optional(
    v.object({
      backend: v.optional(
        v.union(v.literal("state"), v.literal("store"), v.literal("composite")),
      ),
      memoriesPath: v.optional(v.string()),
      systemPrompt: v.optional(v.string()),
      customToolDescriptions: v.optional(v.string()),
    }),
  ),
  subagentConfig: v.optional(
    v.object({
      defaultModel: v.optional(v.string()),
      defaultTools: v.optional(v.array(v.string())),
      subagentsJson: v.optional(v.string()),
    }),
  ),
  customBody: v.optional(v.string()),
  implementationMode: v.optional(
    v.union(v.literal("natural_language"), v.literal("code")),
  ),
  prompt: v.optional(v.string()),
  position: v.optional(langgraphPositionValidator),
});

const langgraphMemoryDefValidator = v.object({
  id: v.optional(v.string()),
  memoryId: v.optional(v.string()),
  name: v.optional(v.string()),
  enabled: v.optional(v.boolean()),
  checkpointer: v.string(),
  checkpointerConnectionId: v.optional(v.string()),
  threadIdKey: v.optional(v.string()),
  threadScope: v.optional(
    v.union(v.literal("session"), v.literal("user"), v.literal("global")),
  ),
  autoSummarize: v.optional(v.boolean()),
  maxWindowMessages: v.optional(v.number()),
  saveMessages: v.optional(v.boolean()),
  position: v.optional(langgraphPositionValidator),
});

const langgraphTransformerDefValidator = v.object({
  id: v.string(),
  label: v.optional(v.string()),
  functionName: v.optional(v.string()),
  scope: v.optional(v.union(v.literal("global"), v.literal("local"))),
  isGlobal: v.optional(v.boolean()),
  code: v.optional(v.string()),
  inputSchema: v.optional(
    v.array(
      v.object({
        id: v.optional(v.string()),
        name: v.string(),
        type: v.string(),
        required: v.optional(v.boolean()),
        description: v.optional(v.string()),
      }),
    ),
  ),
  returnSchema: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        type: v.string(),
        required: v.boolean(),
        description: v.optional(v.string()),
      }),
    ),
  ),
  position: v.optional(langgraphPositionValidator),
});

const langgraphTypesDefValidator = v.object({
  id: v.string(),
  label: v.optional(v.string()),
  typesId: v.optional(v.string()),
  types: v.optional(v.array(langgraphCustomTypeItemValidator)),
  rawTypeScript: v.optional(v.string()),
  definitionMode: v.optional(v.union(v.literal("visual"), v.literal("raw"))),
  position: v.optional(langgraphPositionValidator),
});

export const langgraphResourcePayloadValidator = v.union(
  v.object({ kind: v.literal("llm"), llm: langgraphLlmDefValidator }),
  v.object({
    kind: v.literal("llm_ref"),
    llmRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      llmRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("tool_ref"),
    toolRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      toolRef: v.optional(v.string()),
      toolRefs: v.optional(v.array(v.string())),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("middleware"),
    middleware: langgraphMiddlewareDefValidator,
  }),
  v.object({
    kind: v.literal("middleware_ref"),
    middlewareRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      middlewareRef: v.optional(v.string()),
      middlewareRefs: v.optional(v.array(v.string())),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("memory"),
    memory: langgraphMemoryDefValidator,
  }),
  v.object({
    kind: v.literal("memory_ref"),
    memoryRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      memoryRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("agent_ref"),
    agentRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      agentRef: v.optional(v.string()),
      nodeRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("node_ref"),
    nodeRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      nodeRef: v.optional(v.string()),
      agentRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("state_reducer_ref"),
    stateReducerRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      reducerRef: v.optional(v.string()),
      targetChannelKey: v.optional(v.string()),
      mode: v.optional(
        v.union(
          v.literal("append"),
          v.literal("set"),
          v.literal("overwrite"),
          v.literal("untracked"),
        ),
      ),
      customValue: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("transformer"),
    transformer: langgraphTransformerDefValidator,
  }),
  v.object({
    kind: v.literal("transformer_ref"),
    transformerRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      transformerRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
  v.object({
    kind: v.literal("types"),
    typesNode: langgraphTypesDefValidator,
  }),
  v.object({
    kind: v.literal("types_ref"),
    typesRef: v.object({
      id: v.string(),
      label: v.optional(v.string()),
      typesRef: v.optional(v.string()),
      position: v.optional(langgraphPositionValidator),
    }),
  }),
);

export const langgraphResourceFieldsValidator = {
  resourceId: v.string(),
  kind: langgraphResourceKindValidator,
  label: v.optional(v.string()),
  position: v.optional(langgraphPositionValidator),
  payload: langgraphResourcePayloadValidator,
};

/**
 * Slim parent `langgraph` node validator for `canvas_architecture_nodes.data`.
 * Keeps strictly-typed optional legacy fields so unnormalized `langgraph`
 * documents validate cleanly without any `v.any()`.
 */
export const langgraphConvexDataValidator = v.object({
  label: v.optional(v.string()),
  description: v.optional(v.string()),
  parentId: v.optional(v.string()),
  position: v.optional(langgraphPositionValidator),
  style: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  color: v.optional(v.string()),
  techStack: v.optional(v.string()),
  techVersion: v.optional(v.string()),
  systemBadge: v.optional(v.string()),
  readOnly: v.optional(v.boolean()),
  isReadOnly: v.optional(v.boolean()),
  targetServiceId: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
  envVars: v.optional(v.array(envVarConvexValidator)),
  customDependencies: v.optional(v.array(nodeDependencyItemConvexValidator)),
  version: v.optional(v.number()),
  recursionLimit: v.optional(v.number()),
  stepTimeoutMs: v.optional(v.number()),
  trackTokenUsage: v.optional(v.boolean()),
  langGraphTrackTokenUsage: v.optional(v.boolean()),
  studioNormalized: v.optional(v.boolean()),
  stackOrder: v.optional(v.number()),
  // Legacy fields retained strictly typed for Deployment 1 compatibility before backfill cleanup
  inputChannels: v.optional(v.array(langgraphInputChannelValidator)),
  outputChannels: v.optional(v.array(langgraphOutputChannelValidator)),
  stateChannels: v.optional(v.array(langgraphStateChannelValidator)),
  customReducers: v.optional(v.array(langgraphCustomReducerValidator)),
  outputPorts: v.optional(v.array(langgraphOutputPortValidator)),
  tools: v.optional(
    v.array(v.union(v.string(), toolDefinitionConvexValidator)),
  ),
  customLlmNodes: v.optional(v.array(langgraphLlmDefValidator)),
  customLlmRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        llmRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customToolRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        toolRef: v.optional(v.string()),
        toolRefs: v.optional(v.array(v.string())),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customMiddlewareRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        middlewareRef: v.optional(v.string()),
        middlewareRefs: v.optional(v.array(v.string())),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customMemoryRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        memoryRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customAgentRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        agentRef: v.optional(v.string()),
        nodeRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customNodeRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        nodeRef: v.optional(v.string()),
        agentRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customStateReducerRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        reducerRef: v.optional(v.string()),
        targetChannelKey: v.optional(v.string()),
        mode: v.optional(
          v.union(
            v.literal("append"),
            v.literal("set"),
            v.literal("overwrite"),
            v.literal("untracked"),
          ),
        ),
        customValue: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  customTransformerNodes: v.optional(v.array(langgraphTransformerDefValidator)),
  customTransformerRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        transformerRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  transformerDefinitions: v.optional(v.array(langgraphTransformerDefValidator)),
  customTypesNodes: v.optional(v.array(langgraphTypesDefValidator)),
  customTypesRefNodes: v.optional(
    v.array(
      v.object({
        id: v.string(),
        label: v.optional(v.string()),
        typesRef: v.optional(v.string()),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  typesDefinitions: v.optional(v.array(langgraphTypesDefValidator)),
  toolDefinitions: v.optional(v.array(toolDefinitionConvexValidator)),
  middlewareDefinitions: v.optional(v.array(langgraphMiddlewareDefValidator)),
  agentDefinitions: v.optional(v.array(v.object(langgraphAgentFieldsValidator))),
  memoryDefinitions: v.optional(v.array(langgraphMemoryDefValidator)),
  mcpServerConnections: v.optional(v.array(langgraphMcpConnectionValidator)),
  graphSteps: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        type: langgraphStepTypeValidator,
        modelConfig: v.optional(langgraphModelConfigValidator),
        humanGateConfig: v.optional(langgraphHumanGateConfigValidator),
        interruptConfig: v.optional(langgraphInterruptConfigValidator),
        vectorSearchConfig: v.optional(langgraphVectorStoreConfigValidator),
        customCode: v.optional(langgraphCustomCodeValidator),
        routerConfig: v.optional(langgraphRouterConfigValidator),
        tools: v.optional(v.array(v.string())),
        transformers: v.optional(v.array(v.string())),
        retryPolicy: v.optional(langgraphRetryPolicyValidator),
        transformerNodeId: v.optional(v.string()),
        transformerRef: v.optional(v.string()),
        functionRef: v.optional(
          v.object({
            name: v.string(),
            importPath: v.optional(v.string()),
          }),
        ),
        inputBindings: v.optional(v.array(langgraphStepInputBindingValidator)),
        outputVariable: v.optional(v.string()),
        outputSchema: v.optional(
          v.array(
            v.object({
              name: v.string(),
              type: v.string(),
              required: v.optional(v.boolean()),
            }),
          ),
        ),
        pipelineSteps: v.optional(v.array(langgraphPipelineStepConvexValidator)),
        stateUpdates: v.optional(
          v.array(
            v.object({
              channelKey: v.string(),
              value: v.optional(v.string()),
              mode: v.optional(
                v.union(
                  v.literal("set"),
                  v.literal("append"),
                  v.literal("expression"),
                ),
              ),
            }),
          ),
        ),
        position: v.optional(langgraphPositionValidator),
      }),
    ),
  ),
  graphEdges: v.optional(
    v.array(
      v.object({
        id: v.string(),
        source: v.string(),
        sourceHandle: v.optional(v.string()),
        targetHandle: v.optional(v.string()),
        targets: v.array(langgraphEdgeTargetValidator),
        condition: v.optional(langgraphEdgeConditionValidator),
        isDefault: v.optional(v.boolean()),
        sendConfig: v.optional(langgraphSendConfigValidator),
      }),
    ),
  ),
  memoryConfig: v.optional(langgraphMemoryConfigValidator),
  startNodePosition: v.optional(langgraphPositionValidator),
  stateNodePosition: v.optional(langgraphPositionValidator),
  checkpointerNodePosition: v.optional(langgraphPositionValidator),
  endNodePosition: v.optional(langgraphPositionValidator),
  agentNodePosition: v.optional(langgraphPositionValidator),
  endNodes: v.optional(v.array(langgraphEndNodeValidator)),
});
