import {
  databaseDataSchema,
  entityDataSchema,
  simpleDataSchema,
} from "@workspace/canvas/schemas";
import {
  isSchemaCanvasEdgeType,
  isSchemaCanvasNodeType,
} from "@workspace/canvas/constants";
import type { BackendNodeData } from "@workspace/canvas/types";
import type { Value } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type CanvasNodeTableName =
  | "canvas_schema_nodes"
  | "canvas_architecture_nodes";

export type CanvasEdgeTableName =
  | "canvas_schema_edges"
  | "canvas_architecture_edges";

export type AnyCanvasNodeDoc =
  | Doc<"canvas_schema_nodes">
  | Doc<"canvas_architecture_nodes">;

export type AnyCanvasEdgeDoc =
  | Doc<"canvas_schema_edges">
  | Doc<"canvas_architecture_edges">;

export function getNodeTableForType(type: string): CanvasNodeTableName {
  return isSchemaCanvasNodeType(type)
    ? "canvas_schema_nodes"
    : "canvas_architecture_nodes";
}

export function getEdgeTableForType(type: string): CanvasEdgeTableName {
  return isSchemaCanvasEdgeType(type)
    ? "canvas_schema_edges"
    : "canvas_architecture_edges";
}

type SchemaDataInput =
  | Doc<"canvas_architecture_nodes">["data"]
  | BackendNodeData
  | { [key: string]: Value | undefined }
  | undefined;

export function toSchemaNodeData(
  type: string,
  data: SchemaDataInput,
): NonNullable<Doc<"canvas_schema_nodes">["data"]> {
  const input = data ?? { label: type };
  if (type === "entity" || type === "redis_schema") {
    const parsed = entityDataSchema.safeParse(input);
    if (parsed.success) return parsed.data;
  }
  if (type === "database" || type === "redis_instance") {
    const parsed = databaseDataSchema.safeParse(input);
    if (parsed.success) return parsed.data;
  }
  const parsedSimple = simpleDataSchema.safeParse(input);
  if (parsedSimple.success) return parsedSimple.data;

  const fallbackLabel =
    "label" in input && typeof input.label === "string" ? input.label : type;
  return { label: fallbackLabel };
}

export async function findCanvasNode(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  nodeId: string,
): Promise<
  | { table: "canvas_schema_nodes"; doc: Doc<"canvas_schema_nodes"> }
  | { table: "canvas_architecture_nodes"; doc: Doc<"canvas_architecture_nodes"> }
  | null
> {
  const schemaDoc = await ctx.db
    .query("canvas_schema_nodes")
    .withIndex("by_project_node", (q) =>
      q.eq("projectId", projectId).eq("nodeId", nodeId),
    )
    .unique();
  if (schemaDoc) {
    return { table: "canvas_schema_nodes", doc: schemaDoc };
  }

  const archDoc = await ctx.db
    .query("canvas_architecture_nodes")
    .withIndex("by_project_node", (q) =>
      q.eq("projectId", projectId).eq("nodeId", nodeId),
    )
    .unique();
  if (archDoc) {
    return { table: "canvas_architecture_nodes", doc: archDoc };
  }

  return null;
}

export async function findCanvasEdge(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  edgeId: string,
): Promise<
  | { table: "canvas_schema_edges"; doc: Doc<"canvas_schema_edges"> }
  | { table: "canvas_architecture_edges"; doc: Doc<"canvas_architecture_edges"> }
  | null
> {
  const schemaEdge = await ctx.db
    .query("canvas_schema_edges")
    .withIndex("by_project_edge", (q) =>
      q.eq("projectId", projectId).eq("edgeId", edgeId),
    )
    .unique();
  if (schemaEdge) {
    return { table: "canvas_schema_edges", doc: schemaEdge };
  }

  const archEdge = await ctx.db
    .query("canvas_architecture_edges")
    .withIndex("by_project_edge", (q) =>
      q.eq("projectId", projectId).eq("edgeId", edgeId),
    )
    .unique();
  if (archEdge) {
    return { table: "canvas_architecture_edges", doc: archEdge };
  }

  return null;
}

export async function listConnectedCanvasEdges(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  nodeId: string,
): Promise<
  Array<
    | { table: "canvas_schema_edges"; doc: Doc<"canvas_schema_edges"> }
    | { table: "canvas_architecture_edges"; doc: Doc<"canvas_architecture_edges"> }
  >
> {
  const [schemaOut, schemaIn, archOut, archIn] = await Promise.all([
    ctx.db
      .query("canvas_schema_edges")
      .withIndex("by_project_source", (q) =>
        q.eq("projectId", projectId).eq("source", nodeId),
      )
      .collect(),
    ctx.db
      .query("canvas_schema_edges")
      .withIndex("by_project_target", (q) =>
        q.eq("projectId", projectId).eq("target", nodeId),
      )
      .collect(),
    ctx.db
      .query("canvas_architecture_edges")
      .withIndex("by_project_source", (q) =>
        q.eq("projectId", projectId).eq("source", nodeId),
      )
      .collect(),
    ctx.db
      .query("canvas_architecture_edges")
      .withIndex("by_project_target", (q) =>
        q.eq("projectId", projectId).eq("target", nodeId),
      )
      .collect(),
  ]);

  const seenIds = new Set<string>();
  const results: Array<
    | { table: "canvas_schema_edges"; doc: Doc<"canvas_schema_edges"> }
    | { table: "canvas_architecture_edges"; doc: Doc<"canvas_architecture_edges"> }
  > = [];

  for (const doc of [...schemaOut, ...schemaIn]) {
    if (seenIds.has(doc.edgeId)) continue;
    seenIds.add(doc.edgeId);
    results.push({ table: "canvas_schema_edges", doc });
  }
  for (const doc of [...archOut, ...archIn]) {
    if (seenIds.has(doc.edgeId)) continue;
    seenIds.add(doc.edgeId);
    results.push({ table: "canvas_architecture_edges", doc });
  }

  return results;
}
