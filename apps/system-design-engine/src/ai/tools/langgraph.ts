import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildDatabaseData,
  buildEntityData,
  buildLangGraphData,
  generateCanvasId,
  getEndpointInHandle,
  LANGGRAPH_OUT_HANDLE,
  planLangGraphSchemaTables,
  type EdgeLike,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertEdge, convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";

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
      const edgeId = generateCanvasId("edge");
      await convexUpsertEdge(convex, projectId, {
        edgeId,
        source: storageId,
        target: ent.entityId,
        type: "database-connection",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
      edges.push({
        id: edgeId,
        source: storageId,
        target: ent.entityId,
        type: "database-connection",
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
    }
  }

  return {
    checkpointerType,
    checkpointerNodeId: storageId,
    checkpointerEnvVar,
    entityCount: planned.entities.length,
  };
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
      input.checkpointer ||
      ((existing?.data?.memoryConfig as { checkpointer?: string } | undefined)
        ?.checkpointer as string | undefined) ||
      "postgres";
    let checkpointerNodeId =
      input.checkpointerNodeId ||
      ((existing?.data?.memoryConfig as { checkpointerNodeId?: string } | undefined)
        ?.checkpointerNodeId as string | undefined);
    let checkpointerEnvVar = (
      existing?.data?.memoryConfig as { checkpointerEnvVar?: string } | undefined
    )?.checkpointerEnvVar;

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

    const built = buildLangGraphData({
      label: input.label,
      description: input.description,
      recursionLimit: input.recursionLimit,
      stepTimeoutMs: input.stepTimeoutMs,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.systemPrompt,
      checkpointer: resolvedCheckpointer,
      checkpointerNodeId,
      checkpointerEnvVar,
      stateChannels: input.stateChannels,
      inputChannels: input.inputChannels,
      outputChannels: input.outputChannels,
    });

    const mergedData = existing ? { ...existing.data, ...built } : built;
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "langgraph", {
        anchorNodeId: input.wireToService?.serviceNodeId,
        offsetX: -360,
      });

    await convexUpsertNode(convex, projectId, nodeId, "langgraph", position, mergedData);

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
      "Create or update a LangGraph AI Agent node (`stateChannels`, `inputChannels`, `outputChannels`, `graphSteps`, valid `START`->step->`END` `graphEdges`, LLM provider/model, memory checkpointer; auto-provisions canonical SchemaView checkpointer tables for `postgres`/`redis`) and optionally wire `langgraph-out` -> a Service endpoint (`langgraph_invoke` pipeline step).",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string(),
      description: z.string().optional(),
      provider: z.string().optional().describe("e.g. 'groq', 'openai', 'anthropic', 'google'"),
      model: z.string().optional(),
      systemPrompt: z.string().optional(),
      checkpointer: z.string().optional().describe("'postgres' (default) | 'redis' | 'memory'"),
      checkpointerNodeId: z.string().optional(),
      autoProvisionCheckpointerTables: z.boolean().optional(),
      recursionLimit: z.number().optional(),
      stepTimeoutMs: z.number().optional(),
      stateChannels: z
        .array(
          z.object({
            key: z.string(),
            type: z.enum(["messages", "string", "number", "boolean", "array", "object"]),
            reducer: z.string(),
          }),
        )
        .optional(),
      inputChannels: z
        .array(
          z.object({
            key: z.string(),
            type: z.enum(["string", "messages", "json", "number", "boolean", "object", "array"]).optional(),
            required: z.boolean().optional(),
            stateChannelKey: z.string().optional(),
          }),
        )
        .optional(),
      outputChannels: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            type: z.enum(["sse", "websocket", "event", "webhook", "rest"]).optional(),
            targetStateChannel: z.string().optional(),
          }),
        )
        .optional(),
      wireToService: z
        .object({
          serviceNodeId: z.string(),
          endpointId: z.string(),
        })
        .optional(),
    }),
  },
);
