import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod";
import { z } from "zod";
import { envVarConvexValidator } from "./shared";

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

export const langgraphConvexDataValidator = v.object({
  label: v.optional(v.string()),
  description: v.optional(v.string()),
  parentId: v.optional(v.string()),
  position: v.optional(v.object({ x: v.number(), y: v.number() })),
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
  version: v.optional(v.number()),
  recursionLimit: v.optional(v.number()),
  stepTimeoutMs: v.optional(v.number()),
  inputChannels: v.optional(v.array(v.any())),
  outputChannels: v.optional(v.array(v.any())),
  stateChannels: v.optional(v.array(v.any())),
  customReducers: v.optional(v.array(v.any())),
  outputPorts: v.optional(v.array(v.any())),
  tools: v.optional(v.array(v.any())),
  customLlmNodes: v.optional(v.array(v.any())),
  customLlmRefNodes: v.optional(v.array(v.any())),
  customToolRefNodes: v.optional(v.array(v.any())),
  customMiddlewareRefNodes: v.optional(v.array(v.any())),
  customMemoryRefNodes: v.optional(v.array(v.any())),
  customAgentRefNodes: v.optional(v.array(v.any())),
  customNodeRefNodes: v.optional(v.array(v.any())),
  customStateReducerRefNodes: v.optional(v.array(v.any())),
  customTransformerNodes: v.optional(v.array(v.any())),
  customTransformerRefNodes: v.optional(v.array(v.any())),
  transformerDefinitions: v.optional(v.array(v.any())),
  customTypesNodes: v.optional(v.array(v.any())),
  customTypesRefNodes: v.optional(v.array(v.any())),
  typesDefinitions: v.optional(v.array(v.any())),
  toolDefinitions: v.optional(v.array(toolDefinitionConvexValidator)),
  middlewareDefinitions: v.optional(v.array(v.any())),
  agentDefinitions: v.optional(v.array(v.any())),
  memoryDefinitions: v.optional(v.array(v.any())),
  graphSteps: v.optional(v.array(v.any())),
  graphEdges: v.optional(v.array(v.any())),
  memoryConfig: v.optional(v.any()),
  startNodePosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  stateNodePosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  checkpointerNodePosition: v.optional(
    v.object({ x: v.number(), y: v.number() }),
  ),
  endNodePosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  agentNodePosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  endNodes: v.optional(v.array(v.any())),
  stackOrder: v.optional(v.number()),
});
