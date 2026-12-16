import { v, ConvexError } from "convex/values";
import { mutation, query } from "../_generated/server";
import { assertActiveSubscriptionForProject } from "../auth_guards";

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

export const upsertStudioDocument = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    docType: v.optional(v.union(v.literal("page"), v.literal("webapp"))),
    studioSchemaVersion: v.number(),
    studioRoot: v.optional(v.any()),
    layoutScope: v.optional(
      v.union(v.literal("root"), v.literal("route-group"), v.literal("segment")),
    ),
    customComponents: v.optional(v.array(v.any())),
    themeTokens: v.optional(v.any()),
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
      ...(args.studioRoot !== undefined ? { studioRoot: args.studioRoot } : {}),
      ...(args.layoutScope !== undefined ? { layoutScope: args.layoutScope } : {}),
      ...(args.customComponents !== undefined
        ? { customComponents: args.customComponents }
        : {}),
      ...(args.themeTokens !== undefined ? { themeTokens: args.themeTokens } : {}),
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
      return existing._id;
    }

    return await ctx.db.insert("webpage_studio_documents", {
      projectId: args.projectId,
      nodeId: args.nodeId,
      ...payload,
    });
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
  },
});
