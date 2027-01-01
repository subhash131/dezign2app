import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildDatabaseData,
  buildEntityData,
  buildLangGraphData,
  ensureLangGraphDataReachability,
  generateCanvasId,
  getEndpointInHandle,
  LANGGRAPH_OUT_HANDLE,
  planLangGraphSchemaTables,
  splitLangGraphNodeData,
  type EdgeLike,
  type LangGraphEdgeConfig,
  type LangGraphStateChannel,
  type LangGraphStepConfig,
  type NodeLike,
} from "@workspace/canvas";
import {
  agentDefinitionSchema,
  langgraphDataSchema,
  memoryDefinitionSchema,
  middlewareDefinitionSchema,
  reducerTypeImportSchema,
  transformerPackageImportSchema,
} from "@workspace/canvas/schemas";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexSyncLangGraphStudio,
  convexUpsertNode,
  fetchCanvasElements,
  fetchTargetedCanvasElements,
} from "../utils";
import { validateNodeDataAgainstSchema } from "./nodeSchemaContext";
import {
  langGraphToolInputSchema,
  mergeToolDefinitionsByIdOrName,
  normalizeAndEnrichLangGraphTools,
  normalizeLangGraphToolInput,
  toLangGraphSplitInput,
} from "./langgraphToolSteps";
import { parseJsonIfString } from "./pipeline-steps/inputNormalization";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import { isPlainObject, pickNonEmptyString, stripNullishFields } from "./gateway-and-auth/helpers";

export interface EnsureLangGraphSchemaParams {
  convex: Parameters<typeof fetchCanvasElements>[0];
  projectId: string;
  nodes: NodeLike[];
  edges: EdgeLike[];
  checkpointerType?: "postgres" | "redis" | string;
  checkpointerNodeId?: string;
}

/**
 * Deterministically ensures the backing PostgreSQL or Redis node and canonical LangGraph
 * checkpointer SchemaView entities + database-connection edges exist.
 */
export async function ensureLangGraphSchemaTablesOnCanvas(
  params: EnsureLangGraphSchemaParams,
): Promise<{
  checkpointerType: "postgres" | "redis";
  checkpointerNodeId: string;
  checkpointerEnvVar: string;
  entityCount: number;
}> {
  const { convex, projectId, nodes, edges } = params;
  const checkpointerType: "postgres" | "redis" =
    params.checkpointerType === "redis" ? "redis" : "postgres";

  let storageNode = params.checkpointerNodeId
    ? nodes.find((n) => n.id === params.checkpointerNodeId)
    : checkpointerType === "redis"
      ? nodes.find(
          (n) =>
            n.type === "redis_instance" ||
            (n.type === "database" && n.data?.dbEngine === "redis"),
        )
      : nodes.find(
          (n) =>
            n.type === "database" &&
            n.data?.dbEngine !== "redis" &&
            n.data?.dbType !== "vector",
        );

  if (!storageNode) {
    if (checkpointerType === "redis") {
      const redisId = generateCanvasId("redisinst");
      const redisPos = computeNextTierPosition(nodes, "redis_instance", {
        isSchemaView: true,
      });
      const redisData = buildDatabaseData({
        label: "Redis Checkpointer Instance",
        dbEngine: "redis",
      });
      await convexUpsertNode(
        convex,
        projectId,
        redisId,
        "redis_instance",
        redisPos,
        redisData,
      );
      storageNode = {
        id: redisId,
        type: "redis_instance",
        position: redisPos,
        data: redisData,
      };
      nodes.push(storageNode);
    } else {
      const dbId = generateCanvasId("db");
      const dbPos = computeNextTierPosition(nodes, "database", {
        isSchemaView: true,
      });
      const dbData = buildDatabaseData({
        label: "Primary PostgreSQL DB",
        dbEngine: "postgres",
      });
      await convexUpsertNode(convex, projectId, dbId, "database", dbPos, dbData);
      storageNode = {
        id: dbId,
        type: "database",
        position: dbPos,
        data: dbData,
      };
      nodes.push(storageNode);
    }
  }

  const storageId = storageNode.id;
  const checkpointerEnvVar = String(
    storageNode.data?.connectionStringEnv ||
      (checkpointerType === "redis" ? "REDIS_URL" : "DATABASE_URL"),
  );

  const planned = planLangGraphSchemaTables({
    databaseId: storageId,
    checkpointerType,
    existingEntities: nodes,
  });

  for (const ent of planned.entities) {
    const existingNode = nodes.find((n) => n.id === ent.entityId);
    const entPos =
      existingNode?.position ||
      computeNextTierPosition(nodes, ent.nodeType, { isSchemaView: true });
    const entData = buildEntityData({
      label: ent.tableName,
      tableName: ent.tableName,
      description: ent.description,
      databaseId: storageId,
      dbType: ent.dbType,
      columns: ent.columns,
      indexes: ent.indexes,
      ...(ent.redisDataStructure
        ? { redisDataStructure: ent.redisDataStructure }
        : {}),
      ...(ent.keyTemplate ? { keyTemplate: ent.keyTemplate } : {}),
      systemBadge: "langgraph",
      readOnly: true,
    });

    await convexUpsertNode(
      convex,
      projectId,
      ent.entityId,
      ent.nodeType,
      entPos,
      entData,
    );
    if (!existingNode) {
      nodes.push({
        id: ent.entityId,
        type: ent.nodeType,
        position: entPos,
        data: entData,
      });
    } else {
      existingNode.data = entData;
    }

    const hasDbConn = edges.some(
      (e) =>
        e.type === "database-connection" &&
        e.source === storageId &&
        e.target === ent.entityId,
    );
    if (!hasDbConn) {
      const dbConnRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: storageId,
        targetNodeId: ent.entityId,
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
      if (dbConnRes.ok) {
        edges.push({
          id: dbConnRes.edgeId || generateCanvasId("edge"),
          source: storageId,
          target: ent.entityId,
          type: dbConnRes.edgeType || "database-connection",
          sourceHandle: dbConnRes.sourceHandle || "database-source",
          targetHandle: dbConnRes.targetHandle || "database-entity-target",
        });
      }
    }
  }

  return {
    checkpointerType,
    checkpointerNodeId: storageId,
    checkpointerEnvVar,
    entityCount: planned.entities.length,
  };
}

const langGraphStepTypeSchema = z.enum([
  "llm_call",
  "tool_node",
  "evaluator",
  "summarizer",
  "custom_code",
  "transformer",
  "transform",
  "human_gate",
  "interrupt",
  "vector_search",
  "router",
]);

export const langGraphStepInputSchema = z
  .object({
    id: z.string().optional(),
    name: z.string(),
    type: langGraphStepTypeSchema,
    modelConfig: z
      .object({
        provider: z.string().optional(),
        model: z.string().optional(),
        temperature: z.number().optional(),
        maxTokens: z.number().optional(),
        systemPrompt: z.string().optional(),
        customLlmNodeId: z.string().optional(),
      })
      .passthrough()
      .optional(),
    routerConfig: z
      .object({
        branches: z.array(
          z
            .object({
              id: z.string(),
              label: z.string(),
              field: z.string(),
              operator: z.string(),
              value: z.string().optional(),
              isDefault: z.boolean().optional(),
              targetId: z.string().optional(),
            })
            .passthrough(),
        ),
        defaultBranchId: z.string().optional(),
      })
      .optional(),
    humanGateConfig: z
      .object({
        approvalPrompt: z.string(),
        timeoutMs: z.number().optional(),
        requiredRole: z.string().optional(),
      })
      .optional(),
    tools: z.array(z.string()).optional(),
    transformers: z.array(z.string()).optional(),
    outputVariable: z.string().optional(),
    stateUpdates: z
      .array(
        z.object({
          channelKey: z.string(),
          value: z.string().optional(),
          mode: z.enum(["set", "append", "expression"]).optional(),
        }),
      )
      .optional(),
    position: z.object({ x: z.number(), y: z.number() }).optional(),
  })
  .passthrough();

const langGraphScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

export { langGraphToolInputSchema };

export const langGraphMiddlewareInputSchema = middlewareDefinitionSchema.extend({
  type: z.union([middlewareDefinitionSchema.shape.type, z.string()]),
});

export const langGraphMemoryInputSchema = memoryDefinitionSchema;

export const langGraphAgentDefInputSchema = agentDefinitionSchema.extend({
  modelConfig: z
    .object({
      provider: z.string().optional(),
      model: z.string().optional(),
      temperature: z.number().optional(),
      maxTokens: z.number().optional(),
    })
    .optional(),
});

export const langGraphEdgeInputSchema = z
  .object({
    id: z.string().optional(),
    source: z.string().describe("'START', step id, or step name"),
    sourceHandle: z.string().optional(),
    targetHandle: z.string().optional(),
    targets: z.array(
      z.object({
        id: z.string().describe("Step id/name, output port id, or 'END'"),
        kind: z.enum(["step", "port", "end"]),
        targetHandle: z.string().optional(),
      }),
    ),
    condition: z
      .object({
        field: z.string().optional(),
        operator: z.string().optional(),
        value: langGraphScalarSchema.optional(),
      })
      .optional(),
    isDefault: z.boolean().optional(),
  })
  .passthrough();

const langGraphStateDefaultScalarSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
]);

export const langGraphStateChannelInputSchema = z.object({
  key: z.string(),
  type: z.enum(["messages", "string", "number", "boolean", "array", "object"]),
  reducer: z.string(),
  description: z.string().optional(),
  defaultValue: z
    .union([
      langGraphStateDefaultScalarSchema,
      z.array(z.string()),
      z.record(langGraphStateDefaultScalarSchema),
    ])
    .optional(),
  customReducerCode: z
    .string()
    .optional()
    .describe(
      "Optional custom TypeScript reducer `(prev, next) => ...` without inline `import` statements; declare imports via `packageImports` and `typeImports`.",
    ),
  packageImports: z
    .array(transformerPackageImportSchema)
    .optional()
    .describe(
      "NPM package imports for this channel's reducer (supports `isTypeOnly: true` for `import type`).",
    ),
  typeImports: z
    .array(reducerTypeImportSchema)
    .optional()
    .describe(
      "Canvas TypesNode interfaces imported into this channel's reducer as `import type { ... } from \"@workspace/types\"`.",
    ),
  customTypeId: z.string().optional(),
  customTypeName: z.string().optional(),
});

function mergeStateChannelsWithExisting(
  incoming: Array<z.infer<typeof langGraphStateChannelInputSchema>> | undefined,
  existing: LangGraphStateChannel[] | undefined,
): LangGraphStateChannel[] | undefined {
  if (!incoming) return existing;
  const existingByKey = new Map(
    (existing || []).map((ch) => [ch.key, ch]),
  );
  return incoming.map((ch) => {
    const prev = existingByKey.get(ch.key);
    if (!prev) return ch;
    return {
      ...prev,
      ...ch,
      description: ch.description ?? prev.description,
      customReducerCode: ch.customReducerCode ?? prev.customReducerCode,
      packageImports: ch.packageImports ?? prev.packageImports,
      typeImports: ch.typeImports ?? prev.typeImports,
      customTypeId: ch.customTypeId ?? prev.customTypeId,
      customTypeName: ch.customTypeName ?? prev.customTypeName,
    };
  });
}

export const langGraphInputChannelInputSchema = z.object({
  key: z.string(),
  type: z.enum(["string", "messages", "json", "number", "boolean", "object", "array"]).optional(),
  required: z.boolean().optional(),
  stateChannelKey: z.string().optional(),
});

export const langGraphOutputChannelInputSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.enum(["sse", "websocket", "event", "webhook", "rest"]).optional(),
  targetStateChannel: z.string().optional(),
});

export const upsertLangGraphAgentBaseSchema = z.object({
  nodeId: z.string().optional(),
  label: z.string().default("AI Agent"),
  description: z.string().optional(),
  provider: z.string().optional().describe("e.g. 'groq', 'openai', 'anthropic', 'google'"),
  model: z.string().optional(),
  systemPrompt: z.string().optional(),
  checkpointer: z.string().optional().describe("'postgres' (default) | 'redis' | 'memory'"),
  checkpointerNodeId: z.string().optional(),
  autoProvisionCheckpointerTables: z.boolean().optional(),
  recursionLimit: z.number().optional(),
  stepTimeoutMs: z.number().optional(),
  stateChannels: z.array(langGraphStateChannelInputSchema).optional(),
  inputChannels: z.array(langGraphInputChannelInputSchema).optional(),
  outputChannels: z.array(langGraphOutputChannelInputSchema).optional(),
  graphSteps: z.array(langGraphStepInputSchema).optional(),
  graphEdges: z.array(langGraphEdgeInputSchema).optional(),
  customReducers: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        code: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  customLlmNodes: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string(),
        provider: z.string(),
        model: z.string(),
        temperature: z.number().optional(),
        maxTokens: z.number().optional(),
      }),
    )
    .optional(),
  toolDefinitions: z.array(langGraphToolInputSchema).optional(),
  middlewareDefinitions: z.array(langGraphMiddlewareInputSchema).optional(),
  memoryDefinitions: z.array(langGraphMemoryInputSchema).optional(),
  agentDefinitions: z.array(langGraphAgentDefInputSchema).optional(),
  wireToService: z
    .object({
      serviceNodeId: z.string(),
      endpointId: z.string(),
    })
    .optional(),
});

function normalizeToolDefinitionsArray(rawTools: unknown): unknown {
  const parsed = parseJsonIfString(rawTools);
  if (!Array.isArray(parsed)) return rawTools;
  return parsed.map(normalizeLangGraphToolInput);
}

function normalizeUpsertLangGraphAgentInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const label = pickNonEmptyString(next.label, next.name, next.agentName, next.title);
  if (label) {
    next.label = label;
  }
  if (next.toolDefinitions !== undefined) {
    next.toolDefinitions = normalizeToolDefinitionsArray(next.toolDefinitions);
  }
  return next;
}

function normalizeUpsertLangGraphStudioGraphInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const nodeId = pickNonEmptyString(
    next.nodeId,
    next.langGraphNodeId,
    next.langgraphNodeId,
  );
  if (nodeId) {
    next.nodeId = nodeId;
  }
  if (next.toolDefinitions !== undefined) {
    next.toolDefinitions = normalizeToolDefinitionsArray(next.toolDefinitions);
  }
  return next;
}

export const upsertLangGraphAgentTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "langgraph")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("lg");

    const resolvedCheckpointer =
      input.checkpointer || existing?.data?.memoryConfig?.checkpointer || "postgres";
    let checkpointerNodeId =
      input.checkpointerNodeId || existing?.data?.memoryConfig?.checkpointerNodeId;
    let checkpointerEnvVar = existing?.data?.memoryConfig?.checkpointerEnvVar;

    if (
      input.autoProvisionCheckpointerTables !== false &&
      (resolvedCheckpointer === "postgres" || resolvedCheckpointer === "redis")
    ) {
      const provisioned = await ensureLangGraphSchemaTablesOnCanvas({
        convex,
        projectId,
        nodes,
        edges,
        checkpointerType: resolvedCheckpointer,
        checkpointerNodeId,
      });
      checkpointerNodeId = provisioned.checkpointerNodeId;
      checkpointerEnvVar = provisioned.checkpointerEnvVar;
    }

    const existingData = existing?.data as Record<string, unknown> | undefined;
    const existingTools = Array.isArray(existingData?.toolDefinitions)
      ? (existingData.toolDefinitions as Array<Record<string, unknown>>)
      : [];
    const resolvedToolDefinitions = input.toolDefinitions
      ? mergeToolDefinitionsByIdOrName(
          existingTools,
          normalizeAndEnrichLangGraphTools({
            tools: input.toolDefinitions as Array<Record<string, unknown>>,
            existingTools,
            nodes,
          }),
        )
      : existingTools.length > 0
        ? existingTools
        : undefined;

    const built = buildLangGraphData({
      label: input.label ?? (typeof existingData?.label === "string" ? existingData.label : "AI Agent"),
      description:
        input.description ??
        (typeof existingData?.description === "string" ? existingData.description : undefined),
      recursionLimit:
        input.recursionLimit ??
        (typeof existingData?.recursionLimit === "number" ? existingData.recursionLimit : undefined),
      stepTimeoutMs:
        input.stepTimeoutMs ??
        (typeof existingData?.stepTimeoutMs === "number" ? existingData.stepTimeoutMs : undefined),
      provider:
        input.provider ??
        (typeof existingData?.provider === "string" ? existingData.provider : undefined),
      model:
        input.model ??
        (typeof existingData?.model === "string" ? existingData.model : undefined),
      systemPrompt:
        input.systemPrompt ??
        (typeof existingData?.systemPrompt === "string" ? existingData.systemPrompt : undefined),
      checkpointer: resolvedCheckpointer,
      checkpointerNodeId,
      checkpointerEnvVar,
      stateChannels: mergeStateChannelsWithExisting(
        input.stateChannels,
        existing?.data?.stateChannels as LangGraphStateChannel[] | undefined,
      ),
      inputChannels:
        input.inputChannels ||
        (existing?.data?.inputChannels as typeof input.inputChannels),
      outputChannels:
        input.outputChannels ||
        (existing?.data?.outputChannels as typeof input.outputChannels),
      graphSteps:
        (input.graphSteps as Array<
          Omit<Partial<LangGraphStepConfig>, "name" | "type"> & {
            name: string;
            type: LangGraphStepConfig["type"];
          }
        > | undefined) ||
        (existing?.data?.graphSteps as LangGraphStepConfig[] | undefined),
      graphEdges:
        (input.graphEdges as Array<
          Omit<Partial<LangGraphEdgeConfig>, "source" | "targets"> & {
            source: string;
            targets: LangGraphEdgeConfig["targets"];
          }
        > | undefined) ||
        (existing?.data?.graphEdges as LangGraphEdgeConfig[] | undefined),
      customReducers:
        input.customReducers ||
        (existing?.data?.customReducers as typeof input.customReducers),
      customLlmNodes:
        input.customLlmNodes ||
        (existing?.data?.customLlmNodes as typeof input.customLlmNodes),
      toolDefinitions: resolvedToolDefinitions,
      customLlmRefNodes: existing?.data?.customLlmRefNodes as
        | Array<{
            id: string;
            label?: string;
            llmRef?: string;
            position?: { x: number; y: number };
          }>
        | undefined,
      customToolRefNodes: existing?.data?.customToolRefNodes as
        | Array<{
            id: string;
            label?: string;
            toolRef?: string;
            toolRefs?: string[];
            position?: { x: number; y: number };
          }>
        | undefined,
      customMiddlewareRefNodes: existing?.data?.customMiddlewareRefNodes as
        | Array<{
            id: string;
            label?: string;
            middlewareRef?: string;
            middlewareRefs?: string[];
            position?: { x: number; y: number };
          }>
        | undefined,
      middlewareDefinitions:
        input.middlewareDefinitions ||
        (existing?.data?.middlewareDefinitions as Array<Record<string, unknown>> | undefined),
      memoryDefinitions:
        input.memoryDefinitions ||
        (existing?.data?.memoryDefinitions as Array<Record<string, unknown>> | undefined),
      agentDefinitions:
        input.agentDefinitions ||
        (existing?.data?.agentDefinitions as Array<Record<string, unknown>> | undefined),
    });

    const mergedData = existing
      ? deepMergePlainObjects(existing.data, built)
      : built;
    const schemaCheck = validateNodeDataAgainstSchema("langgraph", mergedData);
    if (!schemaCheck.ok) {
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: schemaCheck.message,
      });
    }
    const parsedLangGraph = langgraphDataSchema.safeParse(mergedData);
    if (!parsedLangGraph.success) {
      const details = parsedLangGraph.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: details,
      });
    }

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "langgraph", {
        anchorNodeId: input.wireToService?.serviceNodeId,
        offsetX: -360,
      });

    const { slimData, bundle } = splitLangGraphNodeData(
      nodeId,
      toLangGraphSplitInput(parsedLangGraph.data, input.label ?? "AI Agent"),
    );
    await convexUpsertNode(convex, projectId, nodeId, "langgraph", position, {
      ...slimData,
      studioNormalized: true,
    });
    await convexSyncLangGraphStudio(convex, projectId, bundle);

    let wireNote = "";
    if (input.wireToService) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: input.wireToService.serviceNodeId,
        sourceHandle: LANGGRAPH_OUT_HANDLE,
        targetHandle: getEndpointInHandle(input.wireToService.endpointId),
      });
      wireNote = res.message;
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      checkpointer: resolvedCheckpointer,
      checkpointerNodeId,
      outHandle: LANGGRAPH_OUT_HANDLE,
      graphStepCount: mergedData.graphSteps?.length ?? 0,
      graphEdgeCount: mergedData.graphEdges?.length ?? 0,
      outputChannels: built.outputChannels.map((c) => ({
        id: c.id,
        name: c.name,
        outHandle: `channel-out-${c.id}`,
      })),
      wireNote,
    });
  },
  {
    name: "upsert_langgraph_agent",
    description:
      "Create or update a LangGraph AI Agent node (`stateChannels`, `inputChannels`, `outputChannels`, multi-step `graphSteps`, `graphEdges` including conditional/router branches, `toolDefinitions` with optional `inputFields[]` and declarative `pipelineSteps[]`, `middlewareDefinitions`, LLM provider/model, memory checkpointer; auto-provisions canonical SchemaView checkpointer tables for `postgres`/`redis`) and optionally wire `langgraph-out` -> a Service endpoint (`langgraph_invoke` pipeline step).",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertLangGraphAgentInput,
      upsertLangGraphAgentBaseSchema,
    ),
  },
);

export const upsertLangGraphStudioGraphTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot =
      input.toolDefinitions && input.toolDefinitions.length > 0
        ? await fetchCanvasElements(convex, projectId)
        : await fetchTargetedCanvasElements(convex, projectId, {
            nodeIds: [input.nodeId],
          });
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = nodes.find(
      (n) => n.id === input.nodeId && n.type === "langgraph",
    );
    if (!existing) {
      throw new Error(
        `LangGraph node "${input.nodeId}" not found. Create it first with upsert_langgraph_agent.`,
      );
    }

    const existingData = existing.data;
    const existingMemory = existingData?.memoryConfig;
    const primaryLlm = existingData?.customLlmNodes?.[0];
    const existingTools = Array.isArray(existingData?.toolDefinitions)
      ? (existingData.toolDefinitions as Array<Record<string, unknown>>)
      : [];
    const resolvedToolDefinitions = input.toolDefinitions
      ? mergeToolDefinitionsByIdOrName(
          existingTools,
          normalizeAndEnrichLangGraphTools({
            tools: input.toolDefinitions as Array<Record<string, unknown>>,
            existingTools,
            nodes,
          }),
        )
      : existingTools.length > 0
        ? existingTools
        : undefined;

    const built = buildLangGraphData({
      label: String(existingData?.label || "AI Agent Graph"),
      description: existingData?.description,
      recursionLimit:
        typeof existingData?.recursionLimit === "number"
          ? existingData.recursionLimit
          : undefined,
      stepTimeoutMs:
        typeof existingData?.stepTimeoutMs === "number"
          ? existingData.stepTimeoutMs
          : undefined,
      provider: primaryLlm?.provider,
      model: primaryLlm?.model,
      checkpointer: existingMemory?.checkpointer,
      checkpointerNodeId: existingMemory?.checkpointerNodeId,
      checkpointerEnvVar: existingMemory?.checkpointerEnvVar,
      memoryEnabled: existingMemory?.enabled,
      stateChannels: mergeStateChannelsWithExisting(
        input.stateChannels,
        existingData?.stateChannels as LangGraphStateChannel[] | undefined,
      ),
      inputChannels:
        input.inputChannels ||
        (existingData?.inputChannels as typeof input.inputChannels),
      outputChannels:
        input.outputChannels ||
        (existingData?.outputChannels as typeof input.outputChannels),
      graphSteps:
        (input.graphSteps as Array<
          Omit<Partial<LangGraphStepConfig>, "name" | "type"> & {
            name: string;
            type: LangGraphStepConfig["type"];
          }
        > | undefined) || existingData?.graphSteps,
      graphEdges:
        (input.graphEdges as Array<
          Omit<Partial<LangGraphEdgeConfig>, "source" | "targets"> & {
            source: string;
            targets: LangGraphEdgeConfig["targets"];
          }
        > | undefined) || existingData?.graphEdges,
      customReducers:
        input.customReducers ||
        (existingData?.customReducers as typeof input.customReducers),
      customLlmNodes:
        input.customLlmNodes ||
        (existingData?.customLlmNodes as typeof input.customLlmNodes),
      toolDefinitions: resolvedToolDefinitions,
      customLlmRefNodes: existingData?.customLlmRefNodes as
        | Array<{
            id: string;
            label?: string;
            llmRef?: string;
            position?: { x: number; y: number };
          }>
        | undefined,
      customToolRefNodes: existingData?.customToolRefNodes as
        | Array<{
            id: string;
            label?: string;
            toolRef?: string;
            toolRefs?: string[];
            position?: { x: number; y: number };
          }>
        | undefined,
      customMiddlewareRefNodes: existingData?.customMiddlewareRefNodes as
        | Array<{
            id: string;
            label?: string;
            middlewareRef?: string;
            middlewareRefs?: string[];
            position?: { x: number; y: number };
          }>
        | undefined,
      middlewareDefinitions:
        input.middlewareDefinitions ||
        (existingData?.middlewareDefinitions as Array<Record<string, unknown>> | undefined),
      memoryDefinitions:
        input.memoryDefinitions ||
        (existingData?.memoryDefinitions as Array<Record<string, unknown>> | undefined),
      agentDefinitions:
        input.agentDefinitions ||
        (existingData?.agentDefinitions as Array<Record<string, unknown>> | undefined),
    });

    const hasExistingAgents =
      (Array.isArray(input.agentDefinitions) && input.agentDefinitions.length > 0) ||
      (Array.isArray(existingData?.agentDefinitions) &&
        existingData.agentDefinitions.length > 0);
    const preserveEmptyStepsForAgentGraph =
      hasExistingAgents &&
      (Array.isArray(input.graphSteps)
        ? input.graphSteps.length === 0
        : !Array.isArray(existingData?.graphSteps) ||
          existingData.graphSteps.length === 0);

    const mergedData = ensureLangGraphDataReachability({
      ...existingData,
      ...built,
      ...(preserveEmptyStepsForAgentGraph
        ? {
            graphSteps: [],
            graphEdges: built.graphEdges,
          }
        : {}),
      ...(!input.inputChannels && Array.isArray(existingData?.inputChannels)
        ? { inputChannels: existingData.inputChannels }
        : {}),
      ...(existingMemory
        ? { memoryConfig: existingMemory }
        : {}),
      ...(!input.customLlmNodes && Array.isArray(existingData?.envVars)
        ? { envVars: existingData.envVars }
        : {}),
    });
    const schemaCheck = validateNodeDataAgainstSchema("langgraph", mergedData);
    if (!schemaCheck.ok) {
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: schemaCheck.message,
      });
    }
    const parsedLangGraph = langgraphDataSchema.safeParse(mergedData);
    if (!parsedLangGraph.success) {
      const details = parsedLangGraph.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: details,
      });
    }

    const splitBase = toLangGraphSplitInput(
      parsedLangGraph.data,
      String(existingData?.label || "AI Agent Graph"),
    );
    const { slimData, bundle } = splitLangGraphNodeData(existing.id, {
      ...splitBase,
      ...(existingMemory
        ? { memoryConfig: existingMemory as typeof splitBase.memoryConfig }
        : {}),
      ...(!input.inputChannels && Array.isArray(existingData?.inputChannels)
        ? { inputChannels: existingData.inputChannels as typeof splitBase.inputChannels }
        : {}),
      ...(!input.customLlmNodes && Array.isArray(existingData?.envVars)
        ? { envVars: existingData.envVars as typeof splitBase.envVars }
        : {}),
    });
    await convexUpsertNode(
      convex,
      projectId,
      existing.id,
      "langgraph",
      existing.position || computeNextTierPosition(nodes, "langgraph"),
      {
        ...slimData,
        studioNormalized: true,
      },
    );
    await convexSyncLangGraphStudio(convex, projectId, bundle);

    return JSON.stringify({
      ok: true,
      nodeId: existing.id,
      graphSteps: (parsedLangGraph.data.graphSteps || []).map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
      })),
      graphEdgeCount: parsedLangGraph.data.graphEdges?.length ?? 0,
      toolDefinitionCount: parsedLangGraph.data.toolDefinitions?.length ?? 0,
      middlewareDefinitionCount: parsedLangGraph.data.middlewareDefinitions?.length ?? 0,
    });
  },
  {
    name: "upsert_langgraph_studio_graph",
    description:
      "Configure or update the inner LangGraphStudioView graph (`graphSteps`, `graphEdges` with conditional/router branches, `toolDefinitions` including `inputFields[]` and `pipelineSteps[]`, `middlewareDefinitions`, `memoryDefinitions`, `agentDefinitions`, `customLlmNodes`, `customReducers`, `stateChannels`, `inputChannels`, `outputChannels`) on an existing `langgraph` node. Merges `toolDefinitions` by `id`/`toolId`/`name` to preserve sibling tools; for targeted updates to a single tool's pipeline steps, prefer `upsert_langgraph_tool_pipeline_steps`. For custom channel reducers (`stateChannels[].customReducerCode`), never write inline `import` statements inside `customReducerCode`: configure NPM package imports (including `isTypeOnly`) via `stateChannels[].packageImports` and `TypesNode` interfaces via `stateChannels[].typeImports`.",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertLangGraphStudioGraphInput,
      z.object({
        nodeId: z.string().describe("Existing `langgraph` node ID"),
        graphSteps: z.array(langGraphStepInputSchema).optional(),
        graphEdges: z.array(langGraphEdgeInputSchema).optional(),
        stateChannels: z.array(langGraphStateChannelInputSchema).optional(),
        inputChannels: z.array(langGraphInputChannelInputSchema).optional(),
        outputChannels: z.array(langGraphOutputChannelInputSchema).optional(),
        customReducers: z
          .array(
            z.object({
              id: z.string().optional(),
              name: z.string(),
              code: z.string(),
              description: z.string().optional(),
            }),
          )
          .optional(),
        customLlmNodes: z
          .array(
            z.object({
              id: z.string().optional(),
              label: z.string(),
              provider: z.string(),
              model: z.string(),
              temperature: z.number().optional(),
              maxTokens: z.number().optional(),
            }),
          )
          .optional(),
        toolDefinitions: z.array(langGraphToolInputSchema).optional(),
        middlewareDefinitions: z.array(langGraphMiddlewareInputSchema).optional(),
        memoryDefinitions: z.array(langGraphMemoryInputSchema).optional(),
        agentDefinitions: z.array(langGraphAgentDefInputSchema).optional(),
      }),
    ),
  },
);
