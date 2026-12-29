import { v, ConvexError, type ObjectType } from "convex/values";
import { mutation, type MutationCtx } from "../_generated/server";
import { isValidConnection } from "@workspace/canvas/validators";
import { isBackendNode } from "@workspace/canvas/utils";
import { RULES_VERSION } from "@workspace/canvas/constants";
import { backendEdgeDataValidator } from "../schema/canvasValidators";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { log } from "../logger";
import { bumpCanvasRevision } from "./snapshotHelpers";
import {
  findCanvasEdge,
  findCanvasNode,
  getEdgeTableForType,
} from "./tableRouting";

// Validates and upserts canvas backend edges with strict connection taxonomy

const upsertBackendEdgeArgs = {
  projectId: v.id("projects"),
  edgeId: v.string(),
  source: v.string(),
  target: v.string(),
  type: v.string(),
  sourceHandle: v.optional(v.string()),
  targetHandle: v.optional(v.string()),
  data: v.optional(backendEdgeDataValidator),
  fractionalIndex: v.string(),
};

export async function upsertBackendEdgeHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof upsertBackendEdgeArgs>,
) {
    log(`[upsertBackendEdge] Upserting edge ${args.edgeId} (${args.source} -> ${args.target}, type: ${args.type}) in project ${args.projectId}`);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    // --- Edge Validation (Primary Enforcement) ---
    // Look up source & target nodes across canvas_schema_nodes and canvas_architecture_nodes
    const [sourceFound, targetFound] = await Promise.all([
      findCanvasNode(ctx, args.projectId, args.source),
      findCanvasNode(ctx, args.projectId, args.target),
    ]);

    if (!sourceFound) {
      throw new ConvexError({
        code: "SOURCE_NODE_NOT_FOUND",
        message: `Source node "${args.source}" not found in project.`,
      });
    }
    if (!targetFound) {
      throw new ConvexError({
        code: "TARGET_NODE_NOT_FOUND",
        message: `Target node "${args.target}" not found in project.`,
      });
    }
    const sourceNode = sourceFound.doc;
    const targetNode = targetFound.doc;

    // Fetch existing edges across both tables for duplicate detection (exclude current edgeId)
    const [schemaEdges, archEdges] = await Promise.all([
      ctx.db
        .query("canvas_schema_edges")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("canvas_architecture_edges")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
    ]);
    const existingEdges = [...schemaEdges, ...archEdges];

    const otherEdges = existingEdges
      .filter((e) => e.edgeId !== args.edgeId)
      .map((e) => ({
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      }));

    if (!isBackendNode(sourceNode.type) || !isBackendNode(targetNode.type)) {
      throw new ConvexError("Invalid node type");
    }

    const result = isValidConnection(
      sourceNode.type,
      args.sourceHandle,
      targetNode.type,
      args.targetHandle,
      {
        sourceNodeId: args.source,
        targetNodeId: args.target,
        existingEdges: otherEdges,
      },
    );

    if (!result.valid) {
      if (result.code === "DUPLICATE_EDGE") {
        log(
          `[upsertBackendEdge] Edge ${args.edgeId} (${args.source} -> ${args.target}) already exists between these exact handles; skipping duplicate insert.`,
        );
        return;
      }
      throw new ConvexError({
        code: result.code,
        message: result.message,
        ...(result.suggestion && { suggestion: result.suggestion }),
      });
    }

    // Use validated edge type — the mutation is authoritative, not the client
    const validatedType = result.edgeType;
    const enrichedData = {
      ...args.data,
      ...(result.resourceKind && { resourceKind: result.resourceKind }),
    };

    const targetEdgeTable = getEdgeTableForType(validatedType);
    const existingFound = await findCanvasEdge(ctx, args.projectId, args.edgeId);

    if (existingFound && existingFound.table === targetEdgeTable) {
      log(`[upsertBackendEdge] Patching existing edge ${args.edgeId} (_id: ${existingFound.doc._id})`);
      await ctx.db.patch(existingFound.doc._id, {
        source: args.source,
        target: args.target,
        type: validatedType,
        sourceHandle: args.sourceHandle,
        targetHandle: args.targetHandle,
        data: enrichedData,
        fractionalIndex: args.fractionalIndex,
        rulesVersion: RULES_VERSION,
      });
    } else {
      if (existingFound) {
        await ctx.db.delete(existingFound.doc._id);
      }
      log(`[upsertBackendEdge] Inserting new edge ${args.edgeId} into ${targetEdgeTable}`);
      await ctx.db.insert(targetEdgeTable, {
        projectId: args.projectId,
        edgeId: args.edgeId,
        source: args.source,
        target: args.target,
        type: validatedType,
        sourceHandle: args.sourceHandle,
        targetHandle: args.targetHandle,
        data: enrichedData,
        fractionalIndex: args.fractionalIndex,
        rulesVersion: RULES_VERSION,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
}

export const upsertBackendEdge = mutation({
  args: upsertBackendEdgeArgs,
  handler: upsertBackendEdgeHandler,
});

const removeBackendEdgeArgs = {
  projectId: v.id("projects"),
  edgeId: v.string(),
};

export async function removeBackendEdgeHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof removeBackendEdgeArgs>,
) {
    log(`[removeBackendEdge] Removing edge ${args.edgeId} in project ${args.projectId}`);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const found = await findCanvasEdge(ctx, args.projectId, args.edgeId);

    if (found) {
      log(`[removeBackendEdge] Deleting edge document ${found.doc._id} from ${found.table}`);
      await ctx.db.delete(found.doc._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
}

export const removeBackendEdge = mutation({
  args: removeBackendEdgeArgs,
  handler: removeBackendEdgeHandler,
});
