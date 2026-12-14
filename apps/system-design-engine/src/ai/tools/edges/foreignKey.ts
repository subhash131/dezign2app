import { BACKEND_EDGE_FOREIGN_KEY } from "@workspace/canvas";
import { foreignKeyEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

interface EntityColLike {
  name?: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  references?: { table?: string; column?: string };
}

function readEntityColumns(data: Record<string, unknown> | undefined): EntityColLike[] {
  return Array.isArray(data?.columns) ? (data.columns as EntityColLike[]) : [];
}

function findColumnIndexByName(cols: readonly EntityColLike[], name: string): number {
  const norm = name.trim().toLowerCase();
  return cols.findIndex((c) => String(c.name || "").trim().toLowerCase() === norm);
}

export const foreignKeyEdgeEntry = defineEdgeTool({
  kind: "foreign_key",
  name: "connect_foreign_key_edge",
  description:
    "Create or update a SchemaView foreign-key edge (`foreign-key`) between two `entity` table nodes with cardinality (`sourceCardinality`/`targetCardinality`: '1' | 'N') and column handles (`source-<colIdx>` -> `target-<colIdx>`, or pass `sourceColumnName`/`targetColumnName`). Auto-syncs `isForeignKey` and `references` on the referencing column.",
  edgeTypes: [BACKEND_EDGE_FOREIGN_KEY],
  allowedSourceNodeTypes: ["entity"],
  allowedTargetNodeTypes: ["entity"],
  schema: z.object({
    ...baseEdgeEndpointSchema,
    sourceColumnName: z
      .string()
      .optional()
      .describe("Optional column name on source entity (auto-resolved to 'source-<index>')"),
    targetColumnName: z
      .string()
      .optional()
      .describe("Optional column name on target entity (auto-resolved to 'target-<index>')"),
    ...foreignKeyEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    if (sourceNode.id === targetNode.id) {
      return {
        valid: false,
        error: "self_foreign_key",
        message: "Cannot create a foreign-key edge from an entity to itself via connect_foreign_key_edge.",
      };
    }

    const srcCols = readEntityColumns(sourceNode.data);
    const tgtCols = readEntityColumns(targetNode.data);

    let resolvedSrcHandle = sourceHandle;
    let resolvedTgtHandle = targetHandle;

    if (!resolvedSrcHandle && input.sourceColumnName) {
      const idx = findColumnIndexByName(srcCols, input.sourceColumnName);
      if (idx === -1) {
        return {
          valid: false,
          error: "missing_source_column",
          message: `Column "${input.sourceColumnName}" not found on source entity "${sourceNode.id}".`,
        };
      }
      resolvedSrcHandle = `source-${idx}`;
    }

    if (!resolvedTgtHandle && input.targetColumnName) {
      const idx = findColumnIndexByName(tgtCols, input.targetColumnName);
      if (idx === -1) {
        return {
          valid: false,
          error: "missing_target_column",
          message: `Column "${input.targetColumnName}" not found on target entity "${targetNode.id}".`,
        };
      }
      resolvedTgtHandle = `target-${idx}`;
    }

    // Auto-derive PK -> FK handles if handles were omitted
    if (!resolvedSrcHandle || !resolvedTgtHandle) {
      const srcTable = String(sourceNode.data?.tableName || sourceNode.data?.label || "");
      const fkIdx = tgtCols.findIndex(
        (c) =>
          c.isForeignKey &&
          (!srcTable ||
            c.references?.table === sourceNode.data?.label ||
            c.references?.table === sourceNode.data?.tableName),
      );
      const fkCol = fkIdx !== -1 ? tgtCols[fkIdx] : undefined;
      let pkIdx = fkCol?.references?.column
        ? findColumnIndexByName(srcCols, fkCol.references.column)
        : -1;
      if (pkIdx === -1) {
        pkIdx = srcCols.findIndex((c) => c.isPrimaryKey);
      }
      if (!resolvedSrcHandle && pkIdx !== -1) resolvedSrcHandle = `source-${pkIdx}`;
      if (!resolvedTgtHandle && fkIdx !== -1) resolvedTgtHandle = `target-${fkIdx}`;
    }

    return {
      valid: true,
      sourceHandle: resolvedSrcHandle,
      targetHandle: resolvedTgtHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      sourceCardinality: input.sourceCardinality,
      targetCardinality: input.targetCardinality,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "entity";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "entity";
    const card =
      args.sourceCardinality || args.targetCardinality
        ? ` (${args.sourceCardinality || "1"}:${args.targetCardinality || "N"})`
        : "";
    return `Foreign Key: ${src} -> ${tgt}${card}`;
  },
});

export const connectForeignKeyEdgeTool = foreignKeyEdgeEntry.tool;
