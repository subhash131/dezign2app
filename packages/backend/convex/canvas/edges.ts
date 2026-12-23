import { v, ConvexError } from "convex/values";
import { mutation } from "../_generated/server";
import { isValidConnection } from "@workspace/canvas/validators";
import { isBackendNode } from "@workspace/canvas/utils";
import { RULES_VERSION } from "@workspace/canvas/constants";
import { backendEdgeDataValidator } from "../schema/canvasValidators";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { log } from "../logger";
import { bumpCanvasRevision } from "./snapshotHelpers";

// Validates and upserts canvas backend edges with strict connection taxonomy

export const upsertBackendEdge = mutation({
  args: {
    projectId: v.id("projects"),
    edgeId: v.string(),
    source: v.string(),
    target: v.string(),
    type: v.string(),
    sourceHandle: v.optional(v.string()),
    targetHandle: v.optional(v.string()),
    data: v.optional(backendEdgeDataValidator),
    fractionalIndex: v.string(),
  },
  async handler(ctx, args) {
    log(`[upsertBackendEdge] Upserting edge ${args.edgeId} (${args.source} -> ${args.target}, type: ${args.type}) in project ${args.projectId}`);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    // --- Edge Validation (Primary Enforcement) ---
    // Look up source & target nodes to get their types
    const sourceNode = await ctx.db
      .query("canvas_backend_nodes")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.source),
      )
      .unique();

    const targetNode = await ctx.db
      .query("canvas_backend_nodes")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.target),
      )
      .unique();

    if (!sourceNode) {
      throw new ConvexError({
        code: "SOURCE_NODE_NOT_FOUND",
        message: `Source node "${args.source}" not found in project.`,
      });
    }
    if (!targetNode) {
      throw new ConvexError({
        code: "TARGET_NODE_NOT_FOUND",
        message: `Target node "${args.target}" not found in project.`,
      });
    }

    // Fetch existing edges for duplicate detection (exclude current edgeId for upsert case)
    const existingEdges = await ctx.db
      .query("canvas_backend_edges")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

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

    const existing = await ctx.db
      .query("canvas_backend_edges")
      .withIndex("by_project_edge", (q) =>
        q.eq("projectId", args.projectId).eq("edgeId", args.edgeId),
      )
      .unique();

    if (existing) {
      log(`[upsertBackendEdge] Patching existing edge ${args.edgeId} (_id: ${existing._id})`);
      await ctx.db.patch(existing._id, {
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
      log(`[upsertBackendEdge] Inserting new edge ${args.edgeId}`);
      await ctx.db.insert("canvas_backend_edges", {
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
  },
});

export const removeBackendEdge = mutation({
  args: { projectId: v.id("projects"), edgeId: v.string() },
  async handler(ctx, args) {
    log(`[removeBackendEdge] Removing edge ${args.edgeId} in project ${args.projectId}`);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_backend_edges")
      .withIndex("by_project_edge", (q) =>
        q.eq("projectId", args.projectId).eq("edgeId", args.edgeId),
      )
      .unique();

    if (existing) {
      log(`[removeBackendEdge] Deleting edge document ${existing._id}`);
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});
