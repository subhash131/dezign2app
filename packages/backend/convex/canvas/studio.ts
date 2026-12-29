import { v, ConvexError, type ObjectType } from "convex/values";
import { mutation, query, type MutationCtx } from "../_generated/server";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { bumpCanvasRevision } from "./snapshotHelpers";
import {
  customStudioComponentValidator,
  studioNodeInputFields,
  studioNodeInputValidator,
  themeDesignTokensValidator,
} from "../schema/validators/studio";

export const getStudioDocumentsByProject = query({
  args: { projectId: v.id("projects") },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(args.projectId);
    if (!project?.isPublished && !identity) {
      throw new ConvexError("Not authenticated");
    }

    return await ctx.db
      .query("webpage_studio_documents")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const getStudioNodesByProject = query({
  args: { projectId: v.id("projects") },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    const project = await ctx.db.get(args.projectId);
    if (!project?.isPublished && !identity) {
      throw new ConvexError("Not authenticated");
    }

    return await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const upsertStudioDocument = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    docType: v.optional(v.union(v.literal("page"), v.literal("webapp"))),
    studioSchemaVersion: v.number(),
    rootNodeId: v.optional(v.string()),
    layoutScope: v.optional(
      v.union(v.literal("root"), v.literal("route-group"), v.literal("segment")),
    ),
    customComponents: v.optional(v.array(customStudioComponentValidator)),
    themeTokens: v.optional(themeDesignTokensValidator),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("webpage_studio_documents")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .unique();

    const now = Date.now();
    const payload = {
      docType: args.docType,
      studioSchemaVersion: args.studioSchemaVersion,
      ...(args.rootNodeId !== undefined ? { rootNodeId: args.rootNodeId } : {}),
      ...(args.layoutScope !== undefined ? { layoutScope: args.layoutScope } : {}),
      ...(args.customComponents !== undefined
        ? { customComponents: args.customComponents }
        : {}),
      ...(args.themeTokens !== undefined ? { themeTokens: args.themeTokens } : {}),
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("webpage_studio_documents", {
      projectId: args.projectId,
      nodeId: args.nodeId,
      ...payload,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const upsertStudioNode = mutation({
  args: {
    projectId: v.id("projects"),
    ...studioNodeInputFields,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .unique();

    const now = Date.now();
    const { projectId, ...fields } = args;

    if (existing) {
      await ctx.db.replace(existing._id, {
        projectId,
        ...fields,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("webpage_studio_nodes", {
      projectId,
      ...fields,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

const syncPageStudioNodesArgs = {
  projectId: v.id("projects"),
  pageNodeId: v.string(),
  rootNodeId: v.string(),
  docType: v.optional(v.union(v.literal("page"), v.literal("webapp"))),
  studioSchemaVersion: v.number(),
  layoutScope: v.optional(
    v.union(v.literal("root"), v.literal("route-group"), v.literal("segment")),
  ),
  nodes: v.array(studioNodeInputValidator),
};

export async function syncPageStudioNodesHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof syncPageStudioNodesArgs>,
) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const now = Date.now();

    // Ensure parent document metadata exists / updates rootNodeId
    const existingDoc = await ctx.db
      .query("webpage_studio_documents")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.pageNodeId),
      )
      .unique();

    if (existingDoc) {
      await ctx.db.patch(existingDoc._id, {
        docType: args.docType ?? existingDoc.docType,
        studioSchemaVersion: args.studioSchemaVersion,
        rootNodeId: args.rootNodeId,
        ...(args.layoutScope !== undefined ? { layoutScope: args.layoutScope } : {}),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("webpage_studio_documents", {
        projectId: args.projectId,
        nodeId: args.pageNodeId,
        docType: args.docType,
        studioSchemaVersion: args.studioSchemaVersion,
        rootNodeId: args.rootNodeId,
        ...(args.layoutScope !== undefined ? { layoutScope: args.layoutScope } : {}),
        updatedAt: now,
      });
    }

    const existingRows = await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project_page", (q) =>
        q.eq("projectId", args.projectId).eq("pageNodeId", args.pageNodeId),
      )
      .collect();

    const existingByNodeId = new Map(existingRows.map((row) => [row.nodeId, row]));
    const incomingNodeIds = new Set(args.nodes.map((n) => n.nodeId));

    // Delete nodes removed from this page/layout
    for (const row of existingRows) {
      if (!incomingNodeIds.has(row.nodeId)) {
        await ctx.db.delete(row._id);
      }
    }

    // Upsert all current nodes for this page/layout
    for (const node of args.nodes) {
      const existingRow = existingByNodeId.get(node.nodeId);
      if (existingRow) {
        // Full document replace so optional fields omitted by flattenStudioTreeToRecords
        // (e.g. removed bindings, valueStateName, actionId, repeat, visibilityRule) are deleted.
        await ctx.db.replace(existingRow._id, {
          projectId: args.projectId,
          ...node,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("webpage_studio_nodes", {
          projectId: args.projectId,
          ...node,
          updatedAt: now,
        });
      }
    }
    await bumpCanvasRevision(ctx, args.projectId);
}

export const syncPageStudioNodes = mutation({
  args: syncPageStudioNodesArgs,
  handler: syncPageStudioNodesHandler,
});

export const deleteStudioNodeRow = mutation({
  args: {
    projectId: v.id("projects"),
    pageNodeId: v.string(),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const pageRows = await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project_page", (q) =>
        q.eq("projectId", args.projectId).eq("pageNodeId", args.pageNodeId),
      )
      .collect();

    const childrenByParent = new Map<string, string[]>();
    const rowByNodeId = new Map(pageRows.map((r) => [r.nodeId, r]));
    for (const row of pageRows) {
      if (row.parentId) {
        const list = childrenByParent.get(row.parentId) ?? [];
        list.push(row.nodeId);
        childrenByParent.set(row.parentId, list);
      }
    }

    const toDelete = new Set<string>();
    const queue = [args.nodeId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (toDelete.has(current)) continue;
      toDelete.add(current);
      const kids = childrenByParent.get(current) ?? [];
      for (const kid of kids) {
        queue.push(kid);
      }
    }

    const targetRow = rowByNodeId.get(args.nodeId);
    if (targetRow?.parentId) {
      const parentRow = rowByNodeId.get(targetRow.parentId);
      if (parentRow?.childrenIds) {
        await ctx.db.patch(parentRow._id, {
          childrenIds: parentRow.childrenIds.filter((id) => id !== args.nodeId),
          updatedAt: Date.now(),
        });
      }
    }

    for (const nodeId of toDelete) {
      const row = rowByNodeId.get(nodeId);
      if (row) {
        await ctx.db.delete(row._id);
      }
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeStudioDocument = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("webpage_studio_documents")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    const pageRows = await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project_page", (q) =>
        q.eq("projectId", args.projectId).eq("pageNodeId", args.nodeId),
      )
      .collect();

    for (const row of pageRows) {
      await ctx.db.delete(row._id);
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});
