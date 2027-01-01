import { v, type Infer } from "convex/values";
import { mutation, query, type MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { bumpCanvasRevision } from "./snapshotHelpers";
import {
  hookItemConvexValidator,
  pageSectionConvexValidator,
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
    include: v.optional(
      v.array(
        v.union(
          v.literal("sections"),
          v.literal("actions"),
          v.literal("componentBindings"),
          v.literal("hooks"),
          v.literal("realtimeConnections"),
        ),
      ),
    ),
    sectionId: v.optional(v.string()),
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

    const includeSet =
      args.include && args.include.length > 0 ? new Set(args.include) : null;
    const shouldFetch = (
      slice:
        | "sections"
        | "actions"
        | "componentBindings"
        | "hooks"
        | "realtimeConnections",
    ) => !includeSet || includeSet.has(slice);

    const [
      rawSections,
      rawActions,
      rawBindings,
      rawHooks,
      realtimeConnections,
    ] = await Promise.all([
      shouldFetch("sections")
        ? ctx.db
            .query("canvas_webpage_sections")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
            )
            .collect()
        : Promise.resolve([]),
      shouldFetch("actions")
        ? ctx.db
            .query("canvas_webpage_actions")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
            )
            .collect()
        : Promise.resolve([]),
      shouldFetch("componentBindings")
        ? ctx.db
            .query("canvas_webpage_component_bindings")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
            )
            .collect()
        : Promise.resolve([]),
      shouldFetch("hooks")
        ? ctx.db
            .query("canvas_webpage_hooks")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
            )
            .collect()
        : Promise.resolve([]),
      shouldFetch("realtimeConnections")
        ? ctx.db
            .query("canvas_webpage_realtime_connections")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
            )
            .collect()
        : Promise.resolve([]),
    ]);

    const targetSectionId = args.sectionId?.trim() || undefined;
    const sections = targetSectionId
      ? rawSections.filter((s) => s.sectionId === targetSectionId)
      : rawSections;
    const actions = targetSectionId
      ? rawActions.filter((a) => a.sectionId === targetSectionId)
      : rawActions;
    const componentBindings = targetSectionId
      ? rawBindings.filter((b) => b.sectionId === targetSectionId)
      : rawBindings;
    const hooks = targetSectionId
      ? rawHooks.filter(
          (h) => h.scope === "page" || h.sectionId === targetSectionId,
        )
      : rawHooks;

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

/**
 * Atomically syncs a WebPage node's normalized sub-resources (sections, actions,
 * component bindings, local hooks, and realtime connections) into the dedicated
 * `canvas_webpage_*` tables in a single transaction.
 */
export interface SyncWebPageSubResourcesArgs {
  projectId: Id<"projects">;
  nodeId: string;
  sections?: Array<Infer<typeof pageSectionConvexValidator>>;
  events?: Array<Infer<typeof webPageEventConvexValidator>>;
  localHooks?: Array<Infer<typeof hookItemConvexValidator>>;
  realtimeConnections?: Array<Infer<typeof realtimeConnectionConvexValidator>>;
}

export async function syncWebPageSubResourcesHandler(
  ctx: MutationCtx,
  args: SyncWebPageSubResourcesArgs,
) {
  await assertActiveSubscriptionForProject(ctx, args.projectId);

    const [
      existingSections,
      existingActions,
      existingBindings,
      existingHooks,
      existingRealtime,
    ] = await Promise.all([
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

    const secById = new Map(existingSections.map((s) => [s.sectionId, s]));
    const actById = new Map(existingActions.map((a) => [a.actionId, a]));
    const bindById = new Map(existingBindings.map((b) => [b.bindingId, b]));
    const hookById = new Map(existingHooks.map((h) => [h.hookId, h]));
    const rtById = new Map(existingRealtime.map((r) => [r.connectionId, r]));

    const seenSecIds = new Set<string>();
    const seenSectionActIds = new Set<string>();
    const seenBindIds = new Set<string>();
    const seenSectionHookIds = new Set<string>();
    const seenPageActIds = new Set<string>();
    const seenPageHookIds = new Set<string>();
    const seenRtIds = new Set<string>();

    if (args.sections !== undefined) {
      for (let sIdx = 0; sIdx < args.sections.length; sIdx++) {
        const sec = args.sections[sIdx];
        if (!sec) continue;
        seenSecIds.add(sec.id);
        const secPayload = {
          nodeId: args.nodeId,
          sectionId: sec.id,
          name: sec.name,
          order: sec.order ?? sIdx,
          renderMode: sec.renderMode,
          loadStrategy: sec.loadStrategy,
          description: sec.description,
          uiPrompt: sec.uiPrompt,
          title: sec.title,
          libraries: sec.libraries,
          stateObjects: sec.stateObjects,
          hookRefs: sec.hookRefs,
          separateUiAndCode: sec.separateUiAndCode,
        };
        const prevSec = secById.get(sec.id);
        if (prevSec) {
          await ctx.db.patch(prevSec._id, secPayload);
        } else {
          await ctx.db.insert("canvas_webpage_sections", {
            projectId: args.projectId,
            ...secPayload,
          });
        }

        for (const act of sec.actions ?? []) {
          const actionId = act.id;
          if (!actionId) continue;
          seenSectionActIds.add(actionId);
          const prevAct = actById.get(actionId);
          if (prevAct) {
            await ctx.db.patch(prevAct._id, {
              sectionId: sec.id,
              data: act,
            });
          } else {
            await ctx.db.insert("canvas_webpage_actions", {
              projectId: args.projectId,
              nodeId: args.nodeId,
              sectionId: sec.id,
              actionId,
              data: act,
            });
          }
        }

        const bindings = sec.componentBindings ?? [];
        for (let bIdx = 0; bIdx < bindings.length; bIdx++) {
          const binding = bindings[bIdx];
          if (!binding?.id) continue;
          seenBindIds.add(binding.id);
          const prevBind = bindById.get(binding.id);
          if (prevBind) {
            await ctx.db.patch(prevBind._id, {
              sectionId: sec.id,
              order: bIdx,
              data: binding,
            });
          } else {
            await ctx.db.insert("canvas_webpage_component_bindings", {
              projectId: args.projectId,
              nodeId: args.nodeId,
              sectionId: sec.id,
              bindingId: binding.id,
              order: bIdx,
              data: binding,
            });
          }
        }

        for (const hook of sec.localHooks ?? []) {
          seenSectionHookIds.add(hook.id);
          const prevHook = hookById.get(hook.id);
          if (prevHook) {
            await ctx.db.patch(prevHook._id, {
              sectionId: sec.id,
              scope: "section",
              data: hook,
            });
          } else {
            await ctx.db.insert("canvas_webpage_hooks", {
              projectId: args.projectId,
              nodeId: args.nodeId,
              sectionId: sec.id,
              hookId: hook.id,
              scope: "section",
              data: hook,
            });
          }
        }
      }

      for (const row of existingSections) {
        if (!seenSecIds.has(row.sectionId)) await ctx.db.delete(row._id);
      }
      for (const row of existingActions) {
        if (row.sectionId && !seenSectionActIds.has(row.actionId)) {
          await ctx.db.delete(row._id);
        }
      }
      for (const row of existingBindings) {
        if (!seenBindIds.has(row.bindingId)) await ctx.db.delete(row._id);
      }
      for (const row of existingHooks) {
        const isSectionHook = row.scope === "section" || Boolean(row.sectionId);
        if (isSectionHook && !seenSectionHookIds.has(row.hookId)) {
          await ctx.db.delete(row._id);
        }
      }
    }

    if (args.events !== undefined) {
      for (const evt of args.events) {
        const actionId = evt.id;
        if (!actionId) continue;
        seenPageActIds.add(actionId);
        const prevAct = actById.get(actionId);
        if (prevAct) {
          await ctx.db.patch(prevAct._id, {
            sectionId: undefined,
            data: evt,
          });
        } else {
          await ctx.db.insert("canvas_webpage_actions", {
            projectId: args.projectId,
            nodeId: args.nodeId,
            sectionId: undefined,
            actionId,
            data: evt,
          });
        }
      }

      for (const row of existingActions) {
        if (!row.sectionId && !seenPageActIds.has(row.actionId)) {
          await ctx.db.delete(row._id);
        }
      }
    }

    if (args.localHooks !== undefined) {
      for (const hook of args.localHooks) {
        seenPageHookIds.add(hook.id);
        const prevHook = hookById.get(hook.id);
        if (prevHook) {
          await ctx.db.patch(prevHook._id, {
            sectionId: undefined,
            scope: "page",
            data: hook,
          });
        } else {
          await ctx.db.insert("canvas_webpage_hooks", {
            projectId: args.projectId,
            nodeId: args.nodeId,
            sectionId: undefined,
            hookId: hook.id,
            scope: "page",
            data: hook,
          });
        }
      }

      for (const row of existingHooks) {
        const isPageHook = row.scope === "page" || (!row.sectionId && row.scope !== "section");
        if (isPageHook && !seenPageHookIds.has(row.hookId)) {
          await ctx.db.delete(row._id);
        }
      }
    }

    if (args.realtimeConnections !== undefined) {
      for (const rt of args.realtimeConnections) {
        seenRtIds.add(rt.id);
        const prevRt = rtById.get(rt.id);
        if (prevRt) {
          await ctx.db.patch(prevRt._id, { data: rt });
        } else {
          await ctx.db.insert("canvas_webpage_realtime_connections", {
            projectId: args.projectId,
            nodeId: args.nodeId,
            connectionId: rt.id,
            data: rt,
          });
        }
      }

      for (const row of existingRealtime) {
        if (!seenRtIds.has(row.connectionId)) await ctx.db.delete(row._id);
      }
    }

    await bumpCanvasRevision(ctx, args.projectId);
}

export const syncWebPageSubResources = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    sections: v.optional(v.array(pageSectionConvexValidator)),
    events: v.optional(v.array(webPageEventConvexValidator)),
    localHooks: v.optional(v.array(hookItemConvexValidator)),
    realtimeConnections: v.optional(v.array(realtimeConnectionConvexValidator)),
  },
  async handler(ctx, args) {
    return syncWebPageSubResourcesHandler(ctx, args);
  },
});
