import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { bumpCanvasRevision } from "./snapshotHelpers";
import {
  hookItemConvexValidator,
  pageStateObjectConvexValidator,
  realtimeConnectionConvexValidator,
  sectionComponentBindingConvexValidator,
  webPageEventConvexValidator,
} from "../schema/validators/frontend";

const hookRefConvexValidator = v.object({
  hookNodeId: v.string(),
  hookId: v.string(),
  hookName: v.optional(v.string()),
  hookType: v.optional(v.string()),
  hookScope: v.optional(v.union(v.literal("app"), v.literal("zone"))),
});

export const getWebPageDetails = query({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        sections: [],
        actions: [],
        componentBindings: [],
        hooks: [],
        realtimeConnections: [],
      };
    }

    const [sections, actions, componentBindings, hooks, realtimeConnections] =
      await Promise.all([
        ctx.db
          .query("canvas_webpage_sections")
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect(),
        ctx.db
          .query("canvas_webpage_actions")
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect(),
        ctx.db
          .query("canvas_webpage_component_bindings")
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect(),
        ctx.db
          .query("canvas_webpage_hooks")
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect(),
        ctx.db
          .query("canvas_webpage_realtime_connections")
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect(),
      ]);

    return {
      sections,
      actions,
      componentBindings,
      hooks,
      realtimeConnections,
    };
  },
});

export const upsertWebPageSection = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.string(),
    name: v.string(),
    order: v.optional(v.number()),
    renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
    loadStrategy: v.optional(
      v.union(
        v.literal("eager"),
        v.literal("dynamic"),
        v.literal("dynamic-no-ssr"),
      ),
    ),
    description: v.optional(v.string()),
    uiPrompt: v.optional(v.string()),
    title: v.optional(v.string()),
    libraries: v.optional(v.array(v.string())),
    stateObjects: v.optional(v.array(pageStateObjectConvexValidator)),
    hookRefs: v.optional(v.array(hookRefConvexValidator)),
    separateUiAndCode: v.optional(v.boolean()),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const { projectId, ...fields } = args;

    const existing = await ctx.db
      .query("canvas_webpage_sections")
      .withIndex("by_node_section", (q) =>
        q.eq("nodeId", args.nodeId).eq("sectionId", args.sectionId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, fields);
    } else {
      await ctx.db.insert("canvas_webpage_sections", {
        projectId,
        ...fields,
      });
    }
    await bumpCanvasRevision(ctx, projectId);
  },
});

export const removeWebPageSection = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_sections")
      .withIndex("by_node_section", (q) =>
        q.eq("nodeId", args.nodeId).eq("sectionId", args.sectionId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
    }

    const [actions, bindings, hooks] = await Promise.all([
      ctx.db
        .query("canvas_webpage_actions")
        .withIndex("by_project_section", (q) =>
          q
            .eq("projectId", args.projectId)
            .eq("nodeId", args.nodeId)
            .eq("sectionId", args.sectionId),
        )
        .collect(),
      ctx.db
        .query("canvas_webpage_component_bindings")
        .withIndex("by_project_section", (q) =>
          q
            .eq("projectId", args.projectId)
            .eq("nodeId", args.nodeId)
            .eq("sectionId", args.sectionId),
        )
        .collect(),
      ctx.db
        .query("canvas_webpage_hooks")
        .withIndex("by_project_section", (q) =>
          q
            .eq("projectId", args.projectId)
            .eq("nodeId", args.nodeId)
            .eq("sectionId", args.sectionId),
        )
        .collect(),
    ]);

    for (const row of [...actions, ...bindings, ...hooks]) {
      await ctx.db.delete(row._id);
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const upsertWebPageAction = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.optional(v.string()),
    actionId: v.string(),
    data: webPageEventConvexValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_actions")
      .withIndex("by_node_action", (q) =>
        q.eq("nodeId", args.nodeId).eq("actionId", args.actionId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        sectionId: args.sectionId,
        data: args.data,
      });
    } else {
      await ctx.db.insert("canvas_webpage_actions", {
        projectId: args.projectId,
        nodeId: args.nodeId,
        sectionId: args.sectionId,
        actionId: args.actionId,
        data: args.data,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeWebPageAction = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    actionId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_actions")
      .withIndex("by_node_action", (q) =>
        q.eq("nodeId", args.nodeId).eq("actionId", args.actionId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

export const upsertWebPageComponentBinding = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.string(),
    bindingId: v.string(),
    order: v.optional(v.number()),
    data: sectionComponentBindingConvexValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_component_bindings")
      .withIndex("by_node_binding", (q) =>
        q.eq("nodeId", args.nodeId).eq("bindingId", args.bindingId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        sectionId: args.sectionId,
        order: args.order,
        data: args.data,
      });
    } else {
      await ctx.db.insert("canvas_webpage_component_bindings", {
        projectId: args.projectId,
        nodeId: args.nodeId,
        sectionId: args.sectionId,
        bindingId: args.bindingId,
        order: args.order,
        data: args.data,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeWebPageComponentBinding = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    bindingId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_component_bindings")
      .withIndex("by_node_binding", (q) =>
        q.eq("nodeId", args.nodeId).eq("bindingId", args.bindingId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

export const upsertWebPageHook = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sectionId: v.optional(v.string()),
    hookId: v.string(),
    scope: v.union(v.literal("page"), v.literal("section")),
    data: hookItemConvexValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_hooks")
      .withIndex("by_node_hook", (q) =>
        q.eq("nodeId", args.nodeId).eq("hookId", args.hookId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        sectionId: args.sectionId,
        scope: args.scope,
        data: args.data,
      });
    } else {
      await ctx.db.insert("canvas_webpage_hooks", {
        projectId: args.projectId,
        nodeId: args.nodeId,
        sectionId: args.sectionId,
        hookId: args.hookId,
        scope: args.scope,
        data: args.data,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeWebPageHook = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    hookId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_hooks")
      .withIndex("by_node_hook", (q) =>
        q.eq("nodeId", args.nodeId).eq("hookId", args.hookId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

export const upsertWebPageRealtimeConnection = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    connectionId: v.string(),
    data: realtimeConnectionConvexValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_realtime_connections")
      .withIndex("by_node_connection", (q) =>
        q.eq("nodeId", args.nodeId).eq("connectionId", args.connectionId),
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { data: args.data });
    } else {
      await ctx.db.insert("canvas_webpage_realtime_connections", {
        projectId: args.projectId,
        nodeId: args.nodeId,
        connectionId: args.connectionId,
        data: args.data,
      });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});

export const removeWebPageRealtimeConnection = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    connectionId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const existing = await ctx.db
      .query("canvas_webpage_realtime_connections")
      .withIndex("by_node_connection", (q) =>
        q.eq("nodeId", args.nodeId).eq("connectionId", args.connectionId),
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});
