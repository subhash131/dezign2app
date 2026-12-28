import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod";
import { z } from "zod";
import {
  conditionClauseSchema,
  langGraphExtraToolStepSchema,
  toolDefinitionSchema,
} from "@workspace/canvas/schemas";
import { safePipelineStepSchema } from "./pipelineAndServices";
import { envVarConvexValidator } from "./shared";

const safeToolConditionExprLevel1Schema = z.union([
  conditionClauseSchema,
  z.object({ and: z.array(conditionClauseSchema) }),
  z.object({ or: z.array(conditionClauseSchema) }),
  z.object({ not: conditionClauseSchema }),
]);

const safeToolConditionExprSchema = z.union([
  conditionClauseSchema,
  z.object({ and: z.array(safeToolConditionExprLevel1Schema) }),
  z.object({ or: z.array(safeToolConditionExprLevel1Schema) }),
  z.object({ not: safeToolConditionExprLevel1Schema }),
]);

const safeToolPipelineLeafStepSchema = safePipelineStepSchema
  .omit({
    runIf: true,
    conditionExpr: true,
    loopConditionExpr: true,
    thenSteps: true,
    elseSteps: true,
    trySteps: true,
    catchSteps: true,
    cacheMissSteps: true,
    switchCases: true,
    switchDefault: true,
    parallelBranches: true,
    loopBody: true,
  })
  .extend({
    label: z.string().optional(),
    pushProtocol: z.enum(["sse", "websocket"]).optional(),
    transformerRef: z.string().optional(),
    systemPrompt: z.string().optional(),
    runIf: safeToolConditionExprSchema.optional(),
    conditionExpr: safeToolConditionExprSchema.optional(),
    loopConditionExpr: safeToolConditionExprSchema.optional(),
  });

const safeToolNestedStepSchema = z.union([
  safeToolPipelineLeafStepSchema,
  langGraphExtraToolStepSchema,
]);

const safeToolSwitchCaseSchema = z.object({
  id: z.string().optional(),
  value: z.union([z.string(), z.number(), z.boolean()]),
  label: z.string().optional(),
  steps: z.array(safeToolNestedStepSchema),
});

const safeToolParallelBranchSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  steps: z.array(safeToolNestedStepSchema),
});

const safeToolPipelineStepSchema = z.union([
  safeToolPipelineLeafStepSchema.extend({
    thenSteps: z.array(safeToolNestedStepSchema).optional(),
    elseSteps: z.array(safeToolNestedStepSchema).optional(),
    trySteps: z.array(safeToolNestedStepSchema).optional(),
    catchSteps: z.array(safeToolNestedStepSchema).optional(),
    cacheMissSteps: z.array(safeToolNestedStepSchema).optional(),
    switchCases: z.array(safeToolSwitchCaseSchema).optional(),
    switchDefault: z.array(safeToolNestedStepSchema).optional(),
    parallelBranches: z.array(safeToolParallelBranchSchema).optional(),
    loopBody: z.array(safeToolNestedStepSchema).optional(),
  }),
  langGraphExtraToolStepSchema,
]);

export const safeToolDefinitionSchema = toolDefinitionSchema
  .omit({ pipelineSteps: true })
  .extend({
    pipelineSteps: z.array(safeToolPipelineStepSchema).optional(),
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
