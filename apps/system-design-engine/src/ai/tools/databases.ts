import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  buildDatabaseData,
  buildDbRefData,
  buildEntityData,
  buildRedisCacheData,
  buildStorageData,
  buildStorageOperationRefData,
  buildVectorDbRefData,
  generateCanvasId,
  getBetterAuthTableDefinition,
  getLangGraphPostgresTableDefinition,
  getLangGraphRedisSchemaDefinition,
  getStorageBucketOutHandle,
  resolveBetterAuthTableColumns,
  STORAGE_REF_HEADER_HANDLE,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { convexUpsertEndpoint, convexUpsertNode, fetchCanvasElements } from "../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "./shared";
import type {
  EndpointDataForBinding,
  PipelineStepLike,
} from "@workspace/types";
import {
  enrichEndpointDbOperationSteps,
  getAvailableEntityDbOperations,
  normalizeIdentifier,
  resolveDbOperationForEntity,
} from "./dbOperationBindings";

// ─── 1. SchemaView: Database & Entity / Redis Instance & Schema ───────────────

export const upsertDatabaseAndEntityTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    let dbNode = input.databaseNodeId
      ? nodes.find((n) => n.id === input.databaseNodeId && n.type === "database")
      : nodes.find(
          (n) =>
            n.type === "database" &&
            (!input.dbEngine || n.data?.dbEngine === input.dbEngine),
        );

    const dbId = dbNode?.id || generateCanvasId("db");
    if (!dbNode) {
      const dbPos = computeNextTierPosition(nodes, "database", { isSchemaView: true });
      const dbData = buildDatabaseData({
        label: input.databaseLabel || `${(input.dbEngine || "postgres").toUpperCase()} Database`,
        dbEngine: input.dbEngine || "postgres",
      });
      await convexUpsertNode(convex, projectId, dbId, "database", dbPos, dbData);
      dbNode = { id: dbId, type: "database", position: dbPos, data: dbData };
      nodes.push(dbNode);
    }

    const createdEntities: Array<{
      id: string;
      label: string;
      tableName: string;
      dbType: string;
      indexesCount: number;
    }> = [];
    const dbConnectionsCreated: string[] = [];
    const foreignKeysCreated: Array<{
      fromTable: string;
      fromColumn: string;
      toTable: string;
      toColumn: string;
    }> = [];

    const ensureEntityIndexes = (
      tableName: string,
      columns: Array<{
        name: string;
        isPrimaryKey?: boolean;
        isForeignKey?: boolean;
        isUnique?: boolean;
        references?: { table: string; column: string };
      }> = [],
      explicitIndexes: Array<{ name: string; columns: string; isUnique?: boolean }> = [],
    ) => {
      const merged = [...explicitIndexes];
      const coveredCols = new Set(
        merged.flatMap((idx) =>
          idx.columns
            .split(",")
            .map((c) => c.trim().toLowerCase())
            .filter(Boolean),
        ),
      );
      for (const col of columns) {
        const colName = col.name.trim();
        if (!colName || col.isPrimaryKey) continue;
        const isFk = Boolean(col.isForeignKey || col.references?.table);
        if ((isFk || col.isUnique) && !coveredCols.has(colName.toLowerCase())) {
          merged.push({
            name: `${col.isUnique ? "uidx" : "idx"}_${tableName}_${colName}`,
            columns: colName,
            ...(col.isUnique ? { isUnique: true } : {}),
          });
          coveredCols.add(colName.toLowerCase());
        }
      }
      return merged;
    };

    for (const ent of input.entities || []) {
      const existingEnt = ent.nodeId
        ? nodes.find((n) => n.id === ent.nodeId && n.type === "entity")
        : nodes.find(
            (n) =>
              n.type === "entity" &&
              (n.data?.tableName === ent.label ||
                n.data?.tableName === ent.tableName ||
                n.data?.label === ent.label),
          );
      const entId = existingEnt?.id || generateCanvasId("entity");
      const entPos =
        existingEnt?.position ||
        computeNextTierPosition(nodes, "entity", { isSchemaView: true });
      const resolvedTableName = ent.tableName || ent.label;
      const canonicalAuthDef = getBetterAuthTableDefinition(resolvedTableName);
      const canonicalLangGraphDef = getLangGraphPostgresTableDefinition(
        resolvedTableName,
        true,
      );
      const dbEngine = String(dbNode.data?.dbEngine || input.dbEngine || "postgres");
      const entData = canonicalAuthDef
        ? buildEntityData({
            label: canonicalAuthDef.name,
            tableName: canonicalAuthDef.name,
            description: canonicalAuthDef.description,
            databaseId: dbId,
            dbType: "relational",
            columns: resolveBetterAuthTableColumns(canonicalAuthDef.defaultColumns, dbEngine),
            indexes: (canonicalAuthDef.defaultIndexes || []).map((idx) => ({ ...idx })),
            systemBadge: "auth",
            readOnly: true,
          })
        : canonicalLangGraphDef
          ? buildEntityData({
              label: canonicalLangGraphDef.name,
              tableName: canonicalLangGraphDef.name,
              description: canonicalLangGraphDef.description,
              databaseId: dbId,
              dbType: "relational",
              columns: canonicalLangGraphDef.columns.map((c) => ({ ...c })),
              indexes: (canonicalLangGraphDef.indexes || []).map((idx) => ({ ...idx })),
              systemBadge: "langgraph",
              readOnly: true,
            })
          : buildEntityData({
            label: ent.label,
            tableName: ent.tableName,
            description: ent.description,
            databaseId: dbId,
            dbType:
              ent.dbType ||
              (input.dbEngine === "pinecone" || input.dbEngine === "qdrant"
                ? "vector"
                : "relational"),
            columns: ent.columns?.map((col) => {
              const normCol = normalizeIdentifier(col.name);
              if (normCol === "createdat" || normCol === "updatedat") {
                return { ...col, isNotNull: false };
              }
              return col;
            }),
            indexes: ensureEntityIndexes(
              resolvedTableName,
              ent.columns || [],
              ent.indexes || [],
            ),
            embeddingModel: ent.embeddingModel,
            dimensions: ent.dimensions,
            metric: ent.metric,
          });
      const resolvedIndexes = entData.indexes || [];

      await convexUpsertNode(convex, projectId, entId, "entity", entPos, {
        ...(existingEnt?.data || {}),
        ...entData,
      });

      const existingIdx = nodes.findIndex((n) => n.id === entId);
      const updatedNode = {
        id: entId,
        type: "entity",
        position: entPos,
        data: entData,
      };
      if (existingIdx >= 0) {
        nodes[existingIdx] = updatedNode;
      } else {
        nodes.push(updatedNode);
      }

      const dbConnRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: dbId,
        targetNodeId: entId,
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      });
      if (dbConnRes.ok && dbConnRes.edgeId) {
        dbConnectionsCreated.push(dbConnRes.edgeId);
      }

      createdEntities.push({
        id: entId,
        label: ent.label,
        tableName: entData.tableName,
        dbType: entData.dbType,
        indexesCount: resolvedIndexes.length,
      });
    }

    // Resolve and wire Foreign-Key edges across SchemaView entity tables
    const normalizeTableKey = (s?: string) =>
      (s || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const allEntityNodes = nodes.filter((n) => n.type === "entity");

    for (const childMeta of createdEntities) {
      const childNode = allEntityNodes.find((n) => n.id === childMeta.id);
      const childCols =
        (childNode?.data?.columns as Array<{
          name: string;
          isPrimaryKey?: boolean;
          isForeignKey?: boolean;
          references?: { table: string; column: string };
        }> | undefined) || [];

      for (let fkColIdx = 0; fkColIdx < childCols.length; fkColIdx++) {
        const col = childCols[fkColIdx];
        if (!col || (!col.isForeignKey && !col.references?.table) || !col.references?.table) {
          continue;
        }
        const targetKey = normalizeTableKey(col.references.table);
        const parentNode = allEntityNodes.find(
          (n) =>
            n.id !== childMeta.id &&
            (normalizeTableKey(n.data?.tableName as string | undefined) === targetKey ||
              normalizeTableKey(n.data?.label as string | undefined) === targetKey),
        );
        if (!parentNode) continue;

        const parentCols =
          (parentNode.data?.columns as Array<{
            name: string;
            isPrimaryKey?: boolean;
          }> | undefined) || [];
        let pkColIdx = parentCols.findIndex(
          (c) =>
            normalizeTableKey(c.name) === normalizeTableKey(col.references?.column),
        );
        if (pkColIdx < 0) {
          pkColIdx = parentCols.findIndex((c) => Boolean(c.isPrimaryKey));
        }
        if (pkColIdx < 0) pkColIdx = 0;

        const fkRes = await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: parentNode.id,
          targetNodeId: childMeta.id,
          sourceHandle: `source-${pkColIdx}`,
          targetHandle: `target-${fkColIdx}`,
        });
        if (fkRes.ok) {
          foreignKeysCreated.push({
            fromTable: (parentNode.data?.tableName as string | undefined) || col.references.table,
            fromColumn: parentCols[pkColIdx]?.name || col.references.column || "id",
            toTable: childMeta.tableName,
            toColumn: col.name,
          });
        }
      }
    }

    return JSON.stringify({
      ok: true,
      databaseId: dbId,
      entities: createdEntities,
      databaseConnectionsCreated: dbConnectionsCreated.length,
      foreignKeysCreated,
    });
  },
  {
    name: "upsert_database_and_entity",
    description:
      "Create or update SchemaView `database` + `entity` tables (SQL/NoSQL tables with columns/PK/FK/unique/indexes OR Vector DB collections). Required before projecting `db_ref` or `vector_db_ref` nodes onto GraphView.",
    schema: z.object({
      databaseNodeId: z.string().optional(),
      databaseLabel: z.string().optional(),
      dbEngine: z
        .enum(["sqlite", "postgres", "mysql", "mongodb", "pinecone", "qdrant", "convex"])
        .optional(),
      entities: z
        .array(
          z.object({
            nodeId: z.string().optional(),
            label: z.string(),
            tableName: z.string().optional(),
            description: z.string().optional(),
            dbType: z.enum(["relational", "vector", "document", "key-value"]).optional(),
            columns: z
              .array(
                z.object({
                  name: z.string(),
                  type: z.string(),
                  isPrimaryKey: z.boolean().optional(),
                  isForeignKey: z.boolean().optional(),
                  isNotNull: z
                    .boolean()
                    .optional()
                    .describe("Set false/omit for auto-managed timestamp columns like createdAt/updatedAt"),
                  isUnique: z.boolean().optional(),
                  references: z.object({ table: z.string(), column: z.string() }).optional(),
                }),
              )
              .optional(),
            indexes: z
              .array(z.object({ name: z.string(), columns: z.string(), isUnique: z.boolean().optional() }))
              .optional(),
            embeddingModel: z.string().optional(),
            dimensions: z.number().optional(),
            metric: z.enum(["Cosine", "Dot Product", "Euclidean"]).optional(),
          }),
        )
        .default([]),
    }),
  },
);

export const upsertRedisInstanceAndSchemaTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    let inst = input.redisInstanceNodeId
      ? nodes.find((n) => n.id === input.redisInstanceNodeId)
      : nodes.find(
          (n) =>
            n.type === "redis_instance" ||
            (n.type === "database" && n.data?.dbEngine === "redis"),
        );
    const instId = inst?.id || generateCanvasId("redisinst");
    if (!inst) {
      const pos = computeNextTierPosition(nodes, "redis_instance", { isSchemaView: true });
      const data = buildDatabaseData({
        label: input.instanceLabel || "Redis Cache Instance",
        dbEngine: "redis",
      });
      await convexUpsertNode(convex, projectId, instId, "redis_instance", pos, data);
      inst = { id: instId, type: "redis_instance", position: pos, data };
      nodes.push(inst);
    }

    const schemaId = input.schemaNodeId || generateCanvasId("rschema");
    const pos = computeNextTierPosition(nodes, "redis_schema", { isSchemaView: true });
    const canonicalRedisLg = getLangGraphRedisSchemaDefinition(input.schemaLabel);
    const schemaData = canonicalRedisLg
      ? buildEntityData({
          label: canonicalRedisLg.name,
          tableName: canonicalRedisLg.name,
          description: canonicalRedisLg.description,
          databaseId: instId,
          dbType: "redis",
          redisDataStructure: canonicalRedisLg.redisDataStructure,
          keyTemplate: canonicalRedisLg.keyTemplate,
          columns: canonicalRedisLg.columns.map((c) => ({ ...c })),
          indexes: (canonicalRedisLg.indexes || []).map((idx) => ({ ...idx })),
          systemBadge: "langgraph",
          readOnly: true,
        })
      : buildEntityData({
          label: input.schemaLabel,
          databaseId: instId,
          dbType: "redis",
          redisDataStructure: input.redisDataStructure || "hash",
          keyTemplate: input.keyTemplate || `${input.schemaLabel.toLowerCase()}:{id}`,
          columns: input.columns || [{ name: "value", type: "string" }],
        });
    await convexUpsertNode(convex, projectId, schemaId, "redis_schema", pos, schemaData);

    return JSON.stringify({
      ok: true,
      redisInstanceId: instId,
      redisSchemaId: schemaId,
      redisDataStructure: schemaData.redisDataStructure,
    });
  },
  {
    name: "upsert_redis_instance_and_schema",
    description:
      "Create or update SchemaView `redis_instance` and `redis_schema` data structures (`hash`, `string`, `json`, `list`, `set`, `zset`, `stream`) so GraphView `redis-cache` nodes can reference them.",
    schema: z.object({
      redisInstanceNodeId: z.string().optional(),
      instanceLabel: z.string().optional(),
      schemaNodeId: z.string().optional(),
      schemaLabel: z.string(),
      redisDataStructure: z
        .enum(["hash", "string", "json", "set", "list", "zset", "geo", "stream"])
        .optional(),
      keyTemplate: z.string().optional(),
      columns: z.array(z.object({ name: z.string(), type: z.string() })).optional(),
    }),
  },
);

// ─── 2. GraphView Ref Nodes (`db_ref`, `redis-cache`, `vector_db_ref`) ──────────

export const upsertDbRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const entity = nodes.find((n) => n.id === input.entityNodeId && n.type === "entity");
    if (!entity) {
      return `Error: SchemaView entity "${input.entityNodeId}" not found.`;
    }

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "db_ref")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("dbref");

    const built = buildDbRefData({
      label: input.label || (entity.data?.label as string | undefined) || "Table Ref",
      tableRef: entity.id,
      databaseId: input.databaseId || (entity.data?.databaseId as string | undefined),
      targetServiceId: input.wireToService?.serviceNodeId,
      endpointId: input.wireToService?.endpointId,
    });

    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "db_ref", {
        anchorNodeId: input.wireToService?.serviceNodeId,
        offsetX: 430,
      });

    await convexUpsertNode(convex, projectId, nodeId, "db_ref", position, built);

    let wireNote = "";
    if (input.wireToService) {
      const targetEp = snapshot.endpoints.find(
        (e) =>
          e.id === input.wireToService!.endpointId &&
          e.nodeId === input.wireToService!.serviceNodeId,
      );
      let opName = input.wireToService.operationName?.trim();
      if (!opName) {
        const rawEpSteps = (targetEp as { pipelineSteps?: PipelineStepLike[] } | undefined)?.pipelineSteps;
        const epSteps = Array.isArray(rawEpSteps) ? rawEpSteps : [];
        const existingDbStep = epSteps.find((s) => {
          if (s.type !== "db_operation") return false;
          if (!s.tableNodeId || s.tableNodeId === entity.id) return true;
          const stepTbl = normalizeIdentifier(s.tableNodeId);
          const entTbl = normalizeIdentifier(
            String(entity.data?.tableName || entity.data?.label || ""),
          );
          return Boolean(
            stepTbl &&
              entTbl &&
              (stepTbl === entTbl ||
                `${stepTbl}s` === entTbl ||
                stepTbl === `${entTbl}s`),
          );
        });
        const existingResolved = existingDbStep
          ? resolveDbOperationForEntity(existingDbStep, entity)
          : undefined;
        if (existingResolved) {
          opName = existingResolved.name;
        } else {
          const availableOps = getAvailableEntityDbOperations(entity);
          const method = String(targetEp?.type || "GET").toUpperCase();
          const route = String(targetEp?.name || "");
          const hasRouteParam = /:[a-zA-Z0-9_]+/.test(route);
          const desiredKind =
            method === "POST"
              ? "create"
              : method === "PUT" || method === "PATCH"
                ? "update"
                : method === "DELETE"
                  ? "delete"
                  : hasRouteParam
                    ? "findById"
                    : "findAll";
          opName =
            availableOps.find((o) => o.kind === desiredKind)?.name ||
            availableOps[0]?.name ||
            `findAll${built.label}`;
        }
      }
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: nodeId,
        targetNodeId: input.wireToService.serviceNodeId,
        sourceHandle: `func-out-${opName}`,
        targetHandle: `endpoint-in-${input.wireToService.endpointId}`,
      });
      wireNote = res.message;

      if (input.wireToService.inputBindings?.length) {
        const latestSnapshot = await fetchCanvasElements(convex, projectId);
        const { nodes: latestNodes } = snapshotToCanvasRecords(latestSnapshot);
        const ep = latestSnapshot.endpoints.find(
          (e) =>
            e.id === input.wireToService!.endpointId &&
            e.nodeId === input.wireToService!.serviceNodeId,
        );
        if (ep) {
          const { nodeId: _drop, ...cleanEp } = ep;
          const rawSteps = (cleanEp as { pipelineSteps?: PipelineStepLike[] }).pipelineSteps;
          const steps = Array.isArray(rawSteps) ? [...rawSteps] : [];
          const stepIdx = steps.findIndex(
            (s) =>
              s.type === "db_operation" &&
              (s.dbRefNodeId === nodeId ||
                s.tableNodeId === entity.id ||
                s.operationId === opName),
          );
          if (stepIdx >= 0) {
            const targetStep = steps[stepIdx]!;
            const existing = targetStep.inputBindings || [];
            const merged = [...existing];
            for (const b of input.wireToService.inputBindings) {
              const idx = merged.findIndex(
                (m) => normalizeIdentifier(m.argName) === normalizeIdentifier(b.argName),
              );
              if (idx >= 0) merged[idx] = b;
              else merged.push(b);
            }
            steps[stepIdx] = { ...targetStep, inputBindings: merged };
            const enriched = enrichEndpointDbOperationSteps(
              { ...cleanEp, pipelineSteps: steps } as EndpointDataForBinding,
              latestNodes,
            );
            await convexUpsertEndpoint(
              convex,
              projectId,
              input.wireToService.serviceNodeId,
              input.wireToService.endpointId,
              enriched,
            );
          }
        }
      }
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      tableRef: entity.id,
      databaseId: built.databaseId,
      wireNote,
    });
  },
  {
    name: "upsert_db_ref",
    description:
      "Create or update a GraphView Database Table Ref (`db_ref`) pointing to a SchemaView `entity`, and optionally wire an operation (`func-out-<opName>`) to a Service endpoint (`endpoint-in-<epId>`), adding the `db_operation` pipeline step.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      entityNodeId: z.string().describe("SchemaView entity ID"),
      databaseId: z.string().optional(),
      wireToService: z
        .object({
          serviceNodeId: z.string(),
          endpointId: z.string(),
          operationName: z.string().optional(),
          inputBindings: z
            .array(
              z.object({
                argName: z.string(),
                source: z.object({ kind: z.string() }).passthrough(),
              }),
            )
            .optional()
            .describe("Optional explicit input variable bindings for the linked db_operation step"),
        })
        .optional(),
    }),
  },
);

export const upsertRedisCacheRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "redis-cache")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("rcache");

    const built = buildRedisCacheData({
      label: input.label,
      schemaRef: input.redisSchemaNodeId,
      databaseId: input.redisInstanceNodeId,
      description: input.description,
    });
    const position =
      existing?.position ||
      computeNextTierPosition(nodes, "redis-cache", {
        anchorNodeId: input.wireToService?.serviceNodeId,
        offsetX: 430,
      });

    await convexUpsertNode(convex, projectId, nodeId, "redis-cache", position, built);

    let wireNote = "";
    if (input.wireToService) {
      const res = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: input.wireToService.serviceNodeId,
        targetNodeId: nodeId,
        sourceHandle: `endpoint-out-${input.wireToService.endpointId}`,
        targetHandle: "database-target",
      });
      wireNote = res.message;
    }

    return JSON.stringify({
      ok: true,
      nodeId,
      targetHandle: "database-target",
      wireNote,
    });
  },
  {
    name: "upsert_redis_cache_ref",
    description:
      "Create or update a GraphView Redis Cache Ref (`redis-cache`) linked to a SchemaView `redis_schema`, and optionally wire a Service endpoint (`endpoint-out-<epId>`) -> `database-target`.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      redisSchemaNodeId: z.string(),
      redisInstanceNodeId: z.string().optional(),
      description: z.string().optional(),
      wireToService: z
        .object({
          serviceNodeId: z.string(),
          endpointId: z.string(),
        })
        .optional(),
    }),
  },
);

export const upsertVectorDbRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const existing = input.nodeId
      ? nodes.find((n) => n.id === input.nodeId && n.type === "vector_db_ref")
      : undefined;
    const nodeId = existing?.id || generateCanvasId("vecref");
    const built = buildVectorDbRefData({
      label: input.label,
      collectionRef: input.collectionEntityId,
      dbRef: input.vectorDbNodeId,
      description: input.description,
    });
    const position = existing?.position || computeNextTierPosition(nodes, "vector_db_ref");
    await convexUpsertNode(convex, projectId, nodeId, "vector_db_ref", position, built);

    return JSON.stringify({
      ok: true,
      nodeId,
      targetHandle: "database-target",
    });
  },
  {
    name: "upsert_vector_db_ref",
    description:
      "Create or update a GraphView Vector DB Ref (`vector_db_ref`) pointing to a vector collection entity.",
    schema: z.object({
      nodeId: z.string().optional(),
      label: z.string().optional(),
      collectionEntityId: z.string(),
      vectorDbNodeId: z.string().optional(),
      description: z.string().optional(),
    }),
  },
);

// ─── 3. Object Storage & StorageOperationRef ──────────────────────────────────

export const upsertStorageAndOpRefTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const storageId = input.storageNodeId || generateCanvasId("storage");
    const storageData = buildStorageData({
      label: input.label,
      description: input.description,
      storageProvider: input.storageProvider,
      defaultRegion: input.defaultRegion,
      endpointUrl: input.endpointUrl,
      cdnUrl: input.cdnUrl,
      buckets: input.buckets,
    });
    const storagePos = computeNextTierPosition(nodes, "storage");
    await convexUpsertNode(convex, projectId, storageId, "storage", storagePos, storageData);

    const refIds: Array<{ refNodeId: string; bucketId: string; bucketName: string }> = [];
    if (input.createBucketRefs !== false) {
      for (const b of storageData.buckets) {
        const refId = generateCanvasId("stref");
        const refPos = computeNextTierPosition(nodes, "storage_operation_ref", {
          anchorNodeId: storageId,
          offsetX: -360,
        });
        const refData = buildStorageOperationRefData({
          label: `${b.name} Ops`,
          storageNodeId: storageId,
          storageProvider: storageData.storageProvider,
          bucketId: b.id,
          bucketName: b.name,
        });
        await convexUpsertNode(convex, projectId, refId, "storage_operation_ref", refPos, refData);
        await applyConnectionWithEffects({
          convex,
          projectId,
          sourceNodeId: storageId,
          targetNodeId: refId,
          sourceHandle: getStorageBucketOutHandle(b.id),
          targetHandle: STORAGE_REF_HEADER_HANDLE,
        });
        refIds.push({ refNodeId: refId, bucketId: b.id, bucketName: b.name });
      }
    }

    return JSON.stringify({
      ok: true,
      storageNodeId: storageId,
      buckets: storageData.buckets.map((b) => ({
        id: b.id,
        name: b.name,
        outHandle: getStorageBucketOutHandle(b.id),
      })),
      operationRefs: refIds,
    });
  },
  {
    name: "upsert_storage_and_op_ref",
    description:
      "Create or update an Object Storage node (`s3`, `r2`, `gcs`, `minio`) with buckets AND linked `storage_operation_ref` cards (`storage-reference` via `buckets:out:<bucketId>` -> `storage-ref-header`).",
    schema: z.object({
      storageNodeId: z.string().optional(),
      label: z.string(),
      description: z.string().optional(),
      storageProvider: z.string().default("s3"),
      defaultRegion: z.string().optional(),
      endpointUrl: z.string().optional(),
      cdnUrl: z.string().optional(),
      buckets: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            public: z.boolean().optional(),
            description: z.string().optional(),
          }),
        )
        .optional(),
      createBucketRefs: z.boolean().optional(),
    }),
  },
);
