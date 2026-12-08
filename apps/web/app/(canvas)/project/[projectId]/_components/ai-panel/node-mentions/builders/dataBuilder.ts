import type { BackendNode } from "@/types/canvas";
import type { MentionPartItem } from "../types";
import {
  buildEnvVarsPart,
  getPrimaryNodeLabel,
  makePart,
} from "../helpers";

export function buildEntityChildren(
  node: BackendNode,
  idPrefix?: string,
): MentionPartItem[] {
  const data = node.data;
  const prefix = idPrefix ?? node.id;
  const columns = data.columns ?? [];
  const indexes = data.indexes ?? [];
  const dbOps = data.dbOperations ?? [];

  const parts: MentionPartItem[] = [
    makePart(`${prefix}-columns`, "Columns", "section", {
      detail: columns.length > 0 ? `${columns.length} cols` : "empty",
      children: columns.map((col, idx) => {
        const flags: string[] = [];
        if (col.isPrimaryKey || col.isPrimary || col.primaryKey) flags.push("PK");
        if (col.isForeignKey) flags.push("FK");
        if (col.isUnique) flags.push("UQ");
        return makePart(`${prefix}-col-${idx}`, col.name, "column", {
          detail: `${col.type}${flags.length ? ` · ${flags.join(",")}` : ""}`,
        });
      }),
    }),
    makePart(`${prefix}-db-ops`, "DB Operations", "section", {
      detail: dbOps.length > 0 ? `${dbOps.length} ops` : "empty",
      children: dbOps.map((op, idx) =>
        makePart(op.id || `${prefix}-op-${idx}`, op.name, "operation", {
          detail: op.kind,
          meta: { operationId: op.id },
          children: [
            makePart(`${op.id}-params`, "Params", "section", {
              detail: op.params?.length ? `${op.params.length}` : "none",
              children: (op.params ?? []).map((p, pIdx) =>
                makePart(`${op.id}-p-${pIdx}`, p.name, "param", {
                  detail: p.type,
                }),
              ),
            }),
            makePart(`${op.id}-query`, "Query & Logic", "config", {
              detail: op.logicMode ?? op.kind,
            }),
            ...(op.pagination?.enabled
              ? [
                  makePart(`${op.id}-pagination`, "Pagination", "config", {
                    detail: op.pagination.mode,
                  }),
                ]
              : []),
            ...(op.testCases?.length
              ? [
                  makePart(`${op.id}-test-cases`, "Test Cases", "section", {
                    detail: `${op.testCases.length} ${op.testCases.length === 1 ? "case" : "cases"}`,
                    meta: { operationId: op.id },
                    children: op.testCases.map((tc, tIdx) =>
                      makePart(
                        tc.id || `${op.id}-tc-${tIdx}`,
                        tc.name || `Test Case ${tIdx + 1}`,
                        "test_case",
                        { meta: { operationId: op.id, testCaseId: tc.id } },
                      ),
                    ),
                  }),
                ]
              : []),
          ],
        }),
      ),
    }),
    makePart(`${prefix}-indexes`, "Indexes", "section", {
      detail: indexes.length > 0 ? `${indexes.length}` : "empty",
      children: indexes.map((ix, idx) =>
        makePart(`${prefix}-ix-${idx}`, ix.name, "index", {
          detail: `${ix.columns}${ix.isUnique ? " · unique" : ""}`,
        }),
      ),
    }),
  ];

  if (data.seedRows?.length) {
    parts.push(
      makePart(`${prefix}-seed`, "Seed Rows", "config", {
        detail: `${data.seedRows.length} rows`,
      }),
    );
  }

  return parts;
}

export function buildDbRefChildren(
  node: BackendNode,
  allNodes: BackendNode[],
): MentionPartItem[] {
  const data = node.data;
  const targetEntity = allNodes.find(
    (n) =>
      n.type === "entity" &&
      (n.id === data.tableRef || n.data?.tableName === data.tableRef),
  );
  const parts: MentionPartItem[] = [
    makePart(`${node.id}-table-ref`, "Table Ref", "config", {
      detail: targetEntity
        ? getPrimaryNodeLabel(targetEntity)
        : (data.tableRef ?? "unlinked"),
      ...(targetEntity ? { meta: { targetEntityId: targetEntity.id } } : {}),
    }),
  ];
  if (targetEntity) {
    parts.push(...buildEntityChildren(targetEntity, `${node.id}-ref`));
  } else {
    parts.push(
      makePart(`${node.id}-columns`, "Columns", "section", {
        detail: "from entity",
      }),
      makePart(`${node.id}-db-ops`, "DB Operations", "section", {
        detail: "from entity",
      }),
    );
  }
  if (data.endpointId || data.stepId || data.consumedEventId) {
    parts.push(
      makePart(`${node.id}-binding`, "Linked Step / Endpoint", "config", {
        detail: data.stepId || data.endpointId || data.consumedEventId,
      }),
    );
  }
  return parts;
}

export function buildDatabaseChildren(
  node: BackendNode,
  allNodes: BackendNode[],
): MentionPartItem[] {
  const data = node.data;
  const childEntities = allNodes.filter(
    (n) =>
      n.type === "entity" &&
      (n.data?.databaseId === node.id || n.parentId === node.id),
  );
  const tableItems: MentionPartItem[] =
    childEntities.length > 0
      ? childEntities.map((ent) =>
          makePart(ent.id, getPrimaryNodeLabel(ent), "table", {
            detail: `${ent.data?.columns?.length ?? 0} cols`,
            meta: { entityNodeId: ent.id },
            children: buildEntityChildren(ent, `${node.id}-${ent.id}`),
          }),
        )
      : (data.tables ?? []).map((tbl, idx) =>
          makePart(
            tbl.id || `${node.id}-tbl-${idx}`,
            tbl.name || tbl.label || `table_${idx + 1}`,
            "table",
            {
              detail: `${(tbl.columns ?? tbl.fields ?? []).length} cols`,
              children: (tbl.columns ?? tbl.fields ?? []).map((col, cIdx) =>
                makePart(
                  `${tbl.id ?? idx}-c-${cIdx}`,
                  col.name || `col_${cIdx + 1}`,
                  "column",
                  { detail: col.type },
                ),
              ),
            },
          ),
        );

  return [
    makePart(`${node.id}-tables`, "Tables", "section", {
      detail: tableItems.length > 0 ? `${tableItems.length} tables` : "empty",
      children: tableItems,
    }),
    makePart(`${node.id}-conn`, "Connection Config", "config", {
      detail: String(data.dbEngine ?? data.dbType ?? "postgres"),
    }),
    buildEnvVarsPart(node.id, data.envVars),
  ];
}

export function buildStorageChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-buckets`, "Buckets", "section", {
      detail: data.buckets?.length
        ? `${data.buckets.length}`
        : data.bucketName || "empty",
      children: (data.buckets ?? []).map((b, idx) =>
        makePart(b.id || `${node.id}-b-${idx}`, b.name, "bucket"),
      ),
    }),
    makePart(`${node.id}-ops`, "Operations", "section", {
      detail: data.storageOperations?.length
        ? `${data.storageOperations.length}`
        : "empty",
      children: (data.storageOperations ?? []).map((op, idx) =>
        makePart(
          op.id || `${node.id}-sop-${idx}`,
          op.label || op.name,
          "operation",
          {
            detail: op.kind,
            children: (op.params ?? []).map((p, pIdx) =>
              makePart(`${op.id}-p-${pIdx}`, p.name, "param", {
                detail: p.type,
              }),
            ),
          },
        ),
      ),
    }),
    makePart(`${node.id}-provider`, "Provider Config", "config", {
      detail: data.storageProvider ?? "s3",
    }),
    buildEnvVarsPart(node.id, data.envVars),
  ];
}

export function buildRedisInstanceChildren(
  node: BackendNode,
  allNodes: BackendNode[],
): MentionPartItem[] {
  const data = node.data;
  const childSchemas = allNodes.filter(
    (n) =>
      n.type === "redis_schema" &&
      (n.data?.databaseId === node.id || n.parentId === node.id),
  );
  return [
    makePart(`${node.id}-schemas`, "Schemas", "section", {
      detail: childSchemas.length > 0 ? `${childSchemas.length}` : "empty",
      children: childSchemas.map((s) =>
        makePart(s.id, getPrimaryNodeLabel(s), "schema", {
          detail: s.data?.redisDataStructure,
        }),
      ),
    }),
    makePart(`${node.id}-server`, "Server Config", "config", {
      detail: data.maxmemoryPolicy ?? data.persistenceMode ?? "redis",
    }),
    buildEnvVarsPart(node.id, data.envVars, "empty"),
  ];
}

export function buildRedisSchemaChildren(node: BackendNode): MentionPartItem[] {
  const data = node.data;
  return [
    makePart(`${node.id}-cfg`, "Redis Config", "config", {
      detail:
        data.redisDataStructure ??
        data.cacheStrategy ??
        data.keyTemplate ??
        "cache",
    }),
    ...(data.hashConfig?.fields?.length
      ? [
          makePart(`${node.id}-hash-fields`, "Hash Fields", "section", {
            detail: `${data.hashConfig.fields.length}`,
            children: data.hashConfig.fields.map((f, idx) =>
              makePart(`${node.id}-hf-${idx}`, f.name, "field", {
                detail: f.type,
              }),
            ),
          }),
        ]
      : []),
    makePart(`${node.id}-sot`, "Source of Truth", "config", {
      detail: data.sourceOfTruth?.tableName ?? data.schemaRef,
    }),
    makePart(`${node.id}-inv`, "Invalidation Rules", "config"),
  ];
}
