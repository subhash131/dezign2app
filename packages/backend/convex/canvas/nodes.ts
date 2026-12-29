import { v, ConvexError, type ObjectType } from "convex/values";
import { mutation, type MutationCtx } from "../_generated/server";
import { backendNodeDataValidator } from "../schema/canvasValidators";
import { log } from "../logger";
import { assertActiveSubscriptionForProject } from "../auth_guards";
import { bumpCanvasRevision } from "./snapshotHelpers";
import {
  findCanvasNode,
  getNodeTableForType,
  listConnectedCanvasEdges,
  toSchemaNodeData,
} from "./tableRouting";

const upsertBackendNodeArgs = {
  projectId: v.id("projects"),
  nodeId: v.string(),
  type: v.string(),
  position: v.object({ x: v.number(), y: v.number() }),
  data: backendNodeDataValidator,
  fractionalIndex: v.string(),
};

export async function upsertBackendNodeHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof upsertBackendNodeArgs>,
) {
    const labelToLog =
      "label" in args.data && typeof args.data.label === "string"
        ? args.data.label
        : undefined;
    log("upsertBackendNode called with args:", {
      nodeId: args.nodeId,
      type: args.type,
      label: labelToLog,
    });
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    if (args.type === "auth" && typeof args.data === "object" && args.data !== null) {
      if ("dbNodeId" in args.data) {
        delete args.data.dbNodeId;
      }
      if ("dbConnectionStringEnv" in args.data) {
        delete args.data.dbConnectionStringEnv;
      }
    }

    if (
      args.data &&
      "label" in args.data &&
      typeof args.data.label === "string" &&
      args.data.label.trim() !== ""
    ) {
      const targetTable = getNodeTableForType(args.type);
      const [schemaNodes, archNodes] = await Promise.all([
        ctx.db
          .query("canvas_schema_nodes")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_architecture_nodes")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
      ]);
      const allNodes = targetTable === "canvas_schema_nodes"
        ? [...schemaNodes, ...archNodes]
        : [...archNodes, ...schemaNodes];

      const label = args.data.label.trim();
      const isWebPage = args.type === "webPage";
      const exists = allNodes.some(
        (n) =>
          n.nodeId !== args.nodeId &&
          (isWebPage ? n.type === "webPage" : n.type !== "webPage") &&
          n.data?.label &&
          typeof n.data.label === "string" &&
          n.data.label.trim().toLowerCase() === label.toLowerCase(),
      );

      if (exists) {
        log(
          `[upsertBackendNode] Duplicate label "${label}" detected in project ${args.projectId}. Allowed in DB; highlighted in UI.`,
        );
      }
    }

    if (
      args.type === "entity" &&
      "columns" in args.data &&
      Array.isArray(args.data.columns)
    ) {
      const seen = new Set<string>();
      for (const col of args.data.columns) {
        if (
          !col ||
          typeof col !== "object" ||
          !("name" in col) ||
          typeof col.name !== "string" ||
          col.name.trim() === ""
        )
          continue;
        const lowerName = col.name.toLowerCase();
        if (seen.has(lowerName)) {
          throw new ConvexError(
            `A column with the name "${col.name}" already exists in this table.`,
          );
        }
        seen.add(lowerName);
      }
    }

    const targetTable = getNodeTableForType(args.type);

    if (targetTable === "canvas_schema_nodes") {
      const existing = await ctx.db
        .query("canvas_schema_nodes")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique();
      const schemaData = toSchemaNodeData(args.type, args.data);

      if (existing) {
        log(`[upsertBackendNode] Patching existing schema node ${args.nodeId} (${args.type}) in project ${args.projectId}`);
        await ctx.db.patch(existing._id, {
          type: args.type,
          position: args.position,
          data: schemaData,
          fractionalIndex: args.fractionalIndex,
        });
      } else {
        log(`[upsertBackendNode] Inserting new schema node ${args.nodeId} (${args.type}) in project ${args.projectId}`);
        await ctx.db.insert("canvas_schema_nodes", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          type: args.type,
          position: args.position,
          data: schemaData,
          fractionalIndex: args.fractionalIndex,
        });
      }
    } else {
      const existing = await ctx.db
        .query("canvas_architecture_nodes")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique();

      if (existing) {
        log(`[upsertBackendNode] Patching existing architecture node ${args.nodeId} (${args.type}) in project ${args.projectId}`);
        await ctx.db.patch(existing._id, {
          type: args.type,
          position: args.position,
          data: args.data,
          fractionalIndex: args.fractionalIndex,
        });
      } else {
        log(`[upsertBackendNode] Inserting new architecture node ${args.nodeId} (${args.type}) in project ${args.projectId}`);
        await ctx.db.insert("canvas_architecture_nodes", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          type: args.type,
          position: args.position,
          data: args.data,
          fractionalIndex: args.fractionalIndex,
        });
      }
    }

    // Trigger background sync to System Design Engine
    // TODO: ctx.scheduler.runAfter(0, internal.sync.triggerWebhook, { projectId: args.projectId });
    await bumpCanvasRevision(ctx, args.projectId);
}

export const upsertBackendNode = mutation({
  args: upsertBackendNodeArgs,
  handler: upsertBackendNodeHandler,
});

const removeBackendNodeArgs = {
  projectId: v.id("projects"),
  nodeId: v.string(),
};

export async function removeBackendNodeHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof removeBackendNodeArgs>,
) {
    log(`[removeBackendNode] Removing node ${args.nodeId} in project ${args.projectId}`);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const found = await findCanvasNode(ctx, args.projectId, args.nodeId);

    if (found) {
      log(`[removeBackendNode] Deleting node document ${found.doc._id} from ${found.table}`);
      await ctx.db.delete(found.doc._id);
    }

    // Remove all connected edges across both canvas_schema_edges and canvas_architecture_edges
    const connectedEdges = await listConnectedCanvasEdges(
      ctx,
      args.projectId,
      args.nodeId,
    );

    let removedEdgeCount = 0;
    for (const edge of connectedEdges) {
      await ctx.db.delete(edge.doc._id);
      removedEdgeCount++;
    }
    if (removedEdgeCount > 0) {
      log(`[removeBackendNode] Deleted ${removedEdgeCount} connected edges for node ${args.nodeId}`);
    }

    if (!found || found.table === "canvas_architecture_nodes") {
      // Also remove any transformer test cases belonging to this node
      const transformerTestCases = await ctx.db
        .query("canvas_backend_transformer_test_cases")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect();
      for (const tc of transformerTestCases) {
        await ctx.db.delete(tc._id);
      }

      // Also remove any Webpage Studio UI document belonging to this node
      const studioDoc = await ctx.db
        .query("webpage_studio_documents")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique();
      if (studioDoc) {
        await ctx.db.delete(studioDoc._id);
      }

      // Also remove any normalized WebPage sub-resources belonging to this node
      const webpageTables = [
        "canvas_webpage_sections",
        "canvas_webpage_actions",
        "canvas_webpage_component_bindings",
        "canvas_webpage_hooks",
        "canvas_webpage_realtime_connections",
      ] as const;
      for (const table of webpageTables) {
        const rows = await ctx.db
          .query(table)
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect();
        for (const row of rows) {
          await ctx.db.delete(row._id);
        }
      }

      // Also remove any normalized LangGraph Studio records belonging to this node
      const langgraphNodeTables = [
        "langgraph_graphs",
        "langgraph_tools",
        "langgraph_agents",
        "langgraph_resources",
        "canvas_backend_langgraph_steps",
        "canvas_backend_langgraph_edges",
      ] as const;
      for (const table of langgraphNodeTables) {
        const rows = await ctx.db
          .query(table)
          .withIndex("by_project_node", (q) =>
            q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
          )
          .collect();
        for (const row of rows) {
          await ctx.db.delete(row._id);
        }
      }
    }

    await bumpCanvasRevision(ctx, args.projectId);
}

export const removeBackendNode = mutation({
  args: removeBackendNodeArgs,
  handler: removeBackendNodeHandler,
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function deepMergePlainObjects(
  base: Record<string, unknown> | undefined,
  patch: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = base ? { ...base } : {};
  if (!patch) return result;
  for (const [key, patchVal] of Object.entries(patch)) {
    if (patchVal === undefined) continue;
    const baseVal = result[key];
    if (isPlainObject(baseVal) && isPlainObject(patchVal)) {
      result[key] = deepMergePlainObjects(baseVal, patchVal);
    } else {
      result[key] = patchVal;
    }
  }
  return result;
}

/**
 * Lightweight mutation used by the system-design-engine page editor to
 * patch specific fields on a node's `data` object without requiring the
 * full node payload. Deep-merges plain objects into the existing data.
 */
export const patchNodeData = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    patch: v.any(),
  },
  async handler(ctx, args) {
    log(`[patchNodeData] Patching node ${args.nodeId} in project ${args.projectId}:`, args.patch);
    await assertActiveSubscriptionForProject(ctx, args.projectId);

    const found = await findCanvasNode(ctx, args.projectId, args.nodeId);

    if (!found) {
      throw new ConvexError(
        `Node ${args.nodeId} not found in project ${args.projectId}`,
      );
    }

    const mergedData = deepMergePlainObjects(
      isPlainObject(found.doc.data) ? found.doc.data : {},
      isPlainObject(args.patch) ? args.patch : {},
    );
    if (found.table === "canvas_schema_nodes") {
      await ctx.db.patch(found.doc._id, {
        data: toSchemaNodeData(found.doc.type, mergedData),
      });
    } else {
      await ctx.db.patch(found.doc._id, { data: mergedData });
    }
    await bumpCanvasRevision(ctx, args.projectId);
  },
});
