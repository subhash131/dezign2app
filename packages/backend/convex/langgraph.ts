import { ConvexError, v, type ObjectType } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertActiveSubscriptionForProject } from "./auth_guards";
import {
  buildLangGraphBundlesByNodeId,
  extractBundleFromLegacyLangGraphDoc,
  insertLangGraphBundleIntoDb,
} from "./canvas/langgraphConversion";
import { bumpCanvasRevision } from "./canvas/snapshotHelpers";
import {
  findCanvasNode,
  type AnyCanvasEdgeDoc,
  type AnyCanvasNodeDoc,
} from "./canvas/tableRouting";
import { log } from "./logger";
import {
  langgraphAgentFieldsValidator,
  langgraphEdgeFieldsValidator,
  langgraphGraphFieldsValidator,
  langgraphResourceFieldsValidator,
  langgraphResourceKindValidator,
  langgraphScalarValidator,
  langgraphStepFieldsValidator,
  langgraphToolFieldsValidator,
} from "./schema/validators/langgraph";

const LANGGRAPH_CATALOG_NODE_TYPES = new Set<string>([
  "database",
  "entity",
  "redis_instance",
  "redis_schema",
  "storage",
  "kafka",
  "sqs",
  "eventstream",
  "pubsub",
  "queue",
  "redis-pubsub",
  "redis-streams",
  "redis-cache",
  "service",
  "external",
  "transformer",
  "types",
  "payments",
  "email",
  "auth",
]);

async function assertProjectReadable(
  ctx: QueryCtx,
  projectId: Id<"projects">,
): Promise<void> {
  const identity = await ctx.auth.getUserIdentity();
  const project = await ctx.db.get(projectId);
  if (!project?.isPublished && !identity) {
    throw new ConvexError("Not authenticated");
  }
}

function endpointReferencesLangGraphNode(
  endpointDoc: Doc<"canvas_backend_endpoints">,
  nodeId: string,
): boolean {
  const steps = endpointDoc.data.pipelineSteps;
  if (!Array.isArray(steps)) return false;
  return steps.some((step) => {
    if (!step || typeof step !== "object") return false;
    return (
      "langGraphTargetNodeId" in step && step.langGraphTargetNodeId === nodeId
    );
  });
}

// ----------------------------------------------------------------------------
// LANGGRAPH STUDIO QUERIES
// ----------------------------------------------------------------------------

export const getLangGraphStudioState = query({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    await assertProjectReadable(ctx, args.projectId);

    const [
      parentNode,
      graph,
      tools,
      agents,
      resources,
      steps,
      edges,
      outgoingEdges,
      incomingEdges,
      allEndpoints,
      allEvents,
      allTestCases,
    ] = await Promise.all([
      ctx.db
        .query("canvas_architecture_nodes")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique(),
      ctx.db
        .query("langgraph_graphs")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique(),
      ctx.db
        .query("langgraph_tools")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("langgraph_agents")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("langgraph_resources")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("canvas_backend_langgraph_steps")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("canvas_backend_langgraph_edges")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("canvas_architecture_edges")
        .withIndex("by_project_source", (q) =>
          q.eq("projectId", args.projectId).eq("source", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("canvas_architecture_edges")
        .withIndex("by_project_target", (q) =>
          q.eq("projectId", args.projectId).eq("target", args.nodeId),
        )
        .collect(),
      ctx.db
        .query("canvas_backend_endpoints")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("canvas_backend_events")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("canvas_backend_test_cases")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
    ]);

    const connectedEdgeMap = new Map<string, AnyCanvasEdgeDoc>();
    for (const edge of [...outgoingEdges, ...incomingEdges]) {
      connectedEdgeMap.set(edge.edgeId, edge);
    }
    const connectedEdges = Array.from(connectedEdgeMap.values());

    const connectedPeerNodeIds = new Set<string>();
    for (const edge of connectedEdges) {
      if (edge.source !== args.nodeId) connectedPeerNodeIds.add(edge.source);
      if (edge.target !== args.nodeId) connectedPeerNodeIds.add(edge.target);
    }

    const peerNodeDocs = (
      await Promise.all(
        Array.from(connectedPeerNodeIds).map((peerNodeId) =>
          findCanvasNode(ctx, args.projectId, peerNodeId).then(
            (res) => res?.doc ?? null,
          ),
        ),
      )
    ).filter((doc): doc is AnyCanvasNodeDoc => doc !== null);

    const callerEndpoints = allEndpoints
      .filter(
        (ep) =>
          connectedPeerNodeIds.has(ep.nodeId) ||
          endpointReferencesLangGraphNode(ep, args.nodeId),
      )
      .map((ep) => ({
        ...ep.data,
        nodeId: ep.nodeId,
        id: ep.endpointId,
      }));

    const callerEvents = allEvents
      .filter((ev) => connectedPeerNodeIds.has(ev.nodeId))
      .map((ev) => ({
        ...ev.data,
        nodeId: ev.nodeId,
        variant: ev.variant,
        id: ev.eventId,
      }));

    const testCases = allTestCases
      .filter((tc) => tc.data.targetNodeId === args.nodeId)
      .map((tc) => ({ ...tc.data, id: tc.testCaseId }));

    const bundleMap = buildLangGraphBundlesByNodeId({
      graphs: graph ? [graph] : [],
      tools,
      agents,
      resources,
      steps,
      edges,
    });

    return {
      parentNode,
      bundle: bundleMap[args.nodeId] ?? {
        nodeId: args.nodeId,
        tools: [],
        agents: [],
        resources: [],
        steps: [],
        edges: [],
      },
      connectedEdges,
      peerNodes: peerNodeDocs,
      callerEndpoints,
      callerEvents,
      testCases,
    };
  },
});

export const getLangGraphBundleByProject = query({
  args: {
    projectId: v.id("projects"),
  },
  async handler(ctx, args) {
    await assertProjectReadable(ctx, args.projectId);

    const [graphs, tools, agents, resources, steps, edges] = await Promise.all([
      ctx.db
        .query("langgraph_graphs")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("langgraph_tools")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("langgraph_agents")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("langgraph_resources")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("canvas_backend_langgraph_steps")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
      ctx.db
        .query("canvas_backend_langgraph_edges")
        .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
        .collect(),
    ]);

    return buildLangGraphBundlesByNodeId({
      graphs,
      tools,
      agents,
      resources,
      steps,
      edges,
    });
  },
});

export const getLangGraphResourceCatalog = query({
  args: {
    projectId: v.id("projects"),
  },
  async handler(ctx, args) {
    await assertProjectReadable(ctx, args.projectId);

    const [schemaNodes, archNodes, schemaEdges, archEdges, allEndpoints, allEvents] =
      await Promise.all([
        ctx.db
          .query("canvas_schema_nodes")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_architecture_nodes")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_schema_edges")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_architecture_edges")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_backend_endpoints")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
        ctx.db
          .query("canvas_backend_events")
          .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
          .collect(),
      ]);
    const allNodes: AnyCanvasNodeDoc[] = [...schemaNodes, ...archNodes];
    const allEdges: AnyCanvasEdgeDoc[] = [...schemaEdges, ...archEdges];

    const catalogNodes = allNodes.filter((node) =>
      LANGGRAPH_CATALOG_NODE_TYPES.has(node.type),
    );
    const catalogNodeIdSet = new Set(catalogNodes.map((node) => node.nodeId));
    const langgraphNodeIdSet = new Set(
      allNodes.filter((n) => n.type === "langgraph").map((n) => n.nodeId),
    );

    const catalogEdges = allEdges.filter(
      (edge) =>
        (catalogNodeIdSet.has(edge.source) ||
          langgraphNodeIdSet.has(edge.source)) &&
        (catalogNodeIdSet.has(edge.target) ||
          langgraphNodeIdSet.has(edge.target)),
    );

    const catalogEndpoints = allEndpoints
      .filter((ep) => catalogNodeIdSet.has(ep.nodeId))
      .map((ep) => ({
        ...ep.data,
        nodeId: ep.nodeId,
        id: ep.endpointId,
      }));

    const catalogEvents = allEvents
      .filter((ev) => catalogNodeIdSet.has(ev.nodeId))
      .map((ev) => ({
        ...ev.data,
        nodeId: ev.nodeId,
        variant: ev.variant,
        id: ev.eventId,
      }));

    return {
      nodes: catalogNodes,
      edges: catalogEdges,
      endpoints: catalogEndpoints,
      events: catalogEvents,
    };
  },
});

// ----------------------------------------------------------------------------
// GRAPH CONFIG MUTATIONS
// ----------------------------------------------------------------------------

export const upsertLangGraphGraph = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphGraphFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    const existing = await ctx.db
      .query("langgraph_graphs")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .unique();

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("langgraph_graphs", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

// ----------------------------------------------------------------------------
// TOOLS MUTATIONS
// ----------------------------------------------------------------------------

export const upsertLangGraphTool = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphToolFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    const existing = await ctx.db
      .query("langgraph_tools")
      .withIndex("by_project_node_tool", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("toolId", args.toolId),
      )
      .unique();

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("langgraph_tools", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const removeLangGraphTool = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    toolId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const existing = await ctx.db
      .query("langgraph_tools")
      .withIndex("by_project_node_tool", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("toolId", args.toolId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

// ----------------------------------------------------------------------------
// AGENTS MUTATIONS
// ----------------------------------------------------------------------------

export const upsertLangGraphAgent = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphAgentFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    const existing = await ctx.db
      .query("langgraph_agents")
      .withIndex("by_project_node_agent", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("agentId", args.agentId),
      )
      .unique();

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("langgraph_agents", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const removeLangGraphAgent = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    agentId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const existing = await ctx.db
      .query("langgraph_agents")
      .withIndex("by_project_node_agent", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("agentId", args.agentId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

// ----------------------------------------------------------------------------
// RESOURCES MUTATIONS
// ----------------------------------------------------------------------------

export const upsertLangGraphResource = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphResourceFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    const existingRows = await ctx.db
      .query("langgraph_resources")
      .withIndex("by_project_node_resource", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("resourceId", args.resourceId),
      )
      .collect();
    const existing = existingRows.find((r) => r.kind === args.kind);

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("langgraph_resources", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const removeLangGraphResource = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    resourceId: v.string(),
    kind: v.optional(langgraphResourceKindValidator),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const existingRows = await ctx.db
      .query("langgraph_resources")
      .withIndex("by_project_node_resource", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("resourceId", args.resourceId),
      )
      .collect();

    let deleted = false;
    for (const row of existingRows) {
      if (!args.kind || row.kind === args.kind) {
        await ctx.db.delete(row._id);
        deleted = true;
      }
    }
    if (deleted) {
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

// ----------------------------------------------------------------------------
// LANGGRAPH PIPELINE STEPS MUTATIONS & QUERIES
// ----------------------------------------------------------------------------

export const upsertLangGraphStep = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphStepFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    log(
      `[upsertLangGraphStep] Upserting step "${args.name}" (${args.stepId}) on node ${args.nodeId} in project ${args.projectId}`,
    );
    const existing = await ctx.db
      .query("canvas_backend_langgraph_steps")
      .withIndex("by_project_node_step", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("stepId", args.stepId),
      )
      .unique();

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("canvas_backend_langgraph_steps", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const removeLangGraphStep = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    stepId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const existing = await ctx.db
      .query("canvas_backend_langgraph_steps")
      .withIndex("by_project_node_step", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("stepId", args.stepId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

export const getLangGraphSteps = query({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    await assertProjectReadable(ctx, args.projectId);
    return await ctx.db
      .query("canvas_backend_langgraph_steps")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
  },
});

// ----------------------------------------------------------------------------
// LANGGRAPH TOPOLOGY EDGES MUTATIONS & QUERIES
// ----------------------------------------------------------------------------

export const upsertLangGraphEdge = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    ...langgraphEdgeFieldsValidator,
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();
    log(
      `[upsertLangGraphEdge] Upserting edge ${args.edgeId} (source=${args.source}) on node ${args.nodeId} in project ${args.projectId}`,
    );
    const existing = await ctx.db
      .query("canvas_backend_langgraph_edges")
      .withIndex("by_project_node_edge", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("edgeId", args.edgeId),
      )
      .unique();

    if (existing) {
      await ctx.db.replace(existing._id, {
        ...args,
        updatedAt: now,
      });
      await bumpCanvasRevision(ctx, args.projectId);
      return existing._id;
    }

    const insertedId = await ctx.db.insert("canvas_backend_langgraph_edges", {
      ...args,
      updatedAt: now,
    });
    await bumpCanvasRevision(ctx, args.projectId);
    return insertedId;
  },
});

export const removeLangGraphEdge = mutation({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
    edgeId: v.string(),
  },
  async handler(ctx, args) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const existing = await ctx.db
      .query("canvas_backend_langgraph_edges")
      .withIndex("by_project_node_edge", (q) =>
        q
          .eq("projectId", args.projectId)
          .eq("nodeId", args.nodeId)
          .eq("edgeId", args.edgeId),
      )
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      await bumpCanvasRevision(ctx, args.projectId);
    }
  },
});

export const getLangGraphEdges = query({
  args: {
    projectId: v.id("projects"),
    nodeId: v.string(),
  },
  async handler(ctx, args) {
    await assertProjectReadable(ctx, args.projectId);
    return await ctx.db
      .query("canvas_backend_langgraph_edges")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
  },
});

// ----------------------------------------------------------------------------
// ATOMIC STUDIO SYNC & LEGACY MIGRATION
// ----------------------------------------------------------------------------

const syncLangGraphStudioStateArgs = {
  projectId: v.id("projects"),
  nodeId: v.string(),
  graph: v.optional(v.object(langgraphGraphFieldsValidator)),
  tools: v.array(v.object(langgraphToolFieldsValidator)),
  agents: v.array(v.object(langgraphAgentFieldsValidator)),
  resources: v.array(v.object(langgraphResourceFieldsValidator)),
  steps: v.array(v.object(langgraphStepFieldsValidator)),
  edges: v.array(v.object(langgraphEdgeFieldsValidator)),
};

export async function syncLangGraphStudioStateHandler(
  ctx: MutationCtx,
  args: ObjectType<typeof syncLangGraphStudioStateArgs>,
) {
    await assertActiveSubscriptionForProject(ctx, args.projectId);
    const now = Date.now();

    if (args.graph !== undefined) {
      const existingGraph = await ctx.db
        .query("langgraph_graphs")
        .withIndex("by_project_node", (q) =>
          q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
        )
        .unique();
      if (existingGraph) {
        await ctx.db.replace(existingGraph._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...args.graph,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("langgraph_graphs", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...args.graph,
          updatedAt: now,
        });
      }
    }

    // 1. Tools diff/replace
    const existingTools = await ctx.db
      .query("langgraph_tools")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
    const existingToolsById = new Map(existingTools.map((t) => [t.toolId, t]));
    const incomingToolIds = new Set(args.tools.map((t) => t.toolId));
    for (const row of existingTools) {
      if (!incomingToolIds.has(row.toolId)) {
        await ctx.db.delete(row._id);
      }
    }
    for (const tool of args.tools) {
      const prev = existingToolsById.get(tool.toolId);
      if (prev) {
        await ctx.db.replace(prev._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...tool,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("langgraph_tools", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...tool,
          updatedAt: now,
        });
      }
    }

    // 2. Agents diff/replace
    const existingAgents = await ctx.db
      .query("langgraph_agents")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
    const existingAgentsById = new Map(
      existingAgents.map((a) => [a.agentId, a]),
    );
    const incomingAgentIds = new Set(args.agents.map((a) => a.agentId));
    for (const row of existingAgents) {
      if (!incomingAgentIds.has(row.agentId)) {
        await ctx.db.delete(row._id);
      }
    }
    for (const agent of args.agents) {
      const prev = existingAgentsById.get(agent.agentId);
      if (prev) {
        await ctx.db.replace(prev._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...agent,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("langgraph_agents", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...agent,
          updatedAt: now,
        });
      }
    }

    // 3. Resources diff/replace
    const existingResources = await ctx.db
      .query("langgraph_resources")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
    const existingResourcesByKey = new Map(
      existingResources.map((r) => [`${r.kind}:${r.resourceId}`, r]),
    );
    const incomingResourceKeys = new Set(
      args.resources.map((r) => `${r.kind}:${r.resourceId}`),
    );
    for (const row of existingResources) {
      if (!incomingResourceKeys.has(`${row.kind}:${row.resourceId}`)) {
        await ctx.db.delete(row._id);
      }
    }
    for (const res of args.resources) {
      const prev = existingResourcesByKey.get(`${res.kind}:${res.resourceId}`);
      if (prev) {
        await ctx.db.replace(prev._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...res,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("langgraph_resources", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...res,
          updatedAt: now,
        });
      }
    }

    // 4. Steps diff/replace
    const existingSteps = await ctx.db
      .query("canvas_backend_langgraph_steps")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
    const existingStepsById = new Map(existingSteps.map((s) => [s.stepId, s]));
    const incomingStepIds = new Set(args.steps.map((s) => s.stepId));
    for (const row of existingSteps) {
      if (!incomingStepIds.has(row.stepId)) {
        await ctx.db.delete(row._id);
      }
    }
    for (const step of args.steps) {
      const prev = existingStepsById.get(step.stepId);
      if (prev) {
        await ctx.db.replace(prev._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...step,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("canvas_backend_langgraph_steps", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...step,
          updatedAt: now,
        });
      }
    }

    // 5. Edges diff/replace
    const existingEdges = await ctx.db
      .query("canvas_backend_langgraph_edges")
      .withIndex("by_project_node", (q) =>
        q.eq("projectId", args.projectId).eq("nodeId", args.nodeId),
      )
      .collect();
    const existingEdgesById = new Map(existingEdges.map((e) => [e.edgeId, e]));
    const incomingEdgeIds = new Set(args.edges.map((e) => e.edgeId));
    for (const row of existingEdges) {
      if (!incomingEdgeIds.has(row.edgeId)) {
        await ctx.db.delete(row._id);
      }
    }
    for (const edge of args.edges) {
      const prev = existingEdgesById.get(edge.edgeId);
      if (prev) {
        await ctx.db.replace(prev._id, {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...edge,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("canvas_backend_langgraph_edges", {
          projectId: args.projectId,
          nodeId: args.nodeId,
          ...edge,
          updatedAt: now,
        });
      }
    }

    await bumpCanvasRevision(ctx, args.projectId);
}

export const syncLangGraphStudioState = mutation({
  args: syncLangGraphStudioStateArgs,
  handler: syncLangGraphStudioStateHandler,
});

export async function migrateLegacyLangGraphNodeIfNeeded(
  ctx: MutationCtx,
  nodeDoc: Doc<"canvas_architecture_nodes">,
): Promise<boolean> {
  if (nodeDoc.type !== "langgraph" || !nodeDoc.data) return false;

  const existingGraph = await ctx.db
    .query("langgraph_graphs")
    .withIndex("by_project_node", (q) =>
      q.eq("projectId", nodeDoc.projectId).eq("nodeId", nodeDoc.nodeId),
    )
    .unique();

  const extracted = extractBundleFromLegacyLangGraphDoc(
    nodeDoc.nodeId,
    nodeDoc.data,
  );
  if (!extracted) return false;

  if (!existingGraph) {
    await insertLangGraphBundleIntoDb(
      ctx,
      nodeDoc.projectId,
      extracted.bundle,
    );
  }

  await ctx.db.patch(nodeDoc._id, {
    data: extracted.slimData,
  });

  return true;
}

export const migrateLegacyLangGraphNodes = internalMutation({
  args: {
    limit: v.optional(v.number()),
  },
  async handler(ctx, args) {
    const batchLimit = args.limit ?? 100;
    const nodes = await ctx.db.query("canvas_architecture_nodes").take(batchLimit);
    let migrated = 0;
    for (const node of nodes) {
      if (node.type === "langgraph") {
        const didMigrate = await migrateLegacyLangGraphNodeIfNeeded(ctx, node);
        if (didMigrate) migrated++;
      }
    }
    return { scanned: nodes.length, migrated };
  },
});

// ----------------------------------------------------------------------------
// THREAD CHECKPOINTS MUTATIONS & QUERIES
// ----------------------------------------------------------------------------

export const saveCheckpoint = mutation({
  args: {
    projectId: v.optional(v.id("projects")),
    threadId: v.string(),
    checkpointId: v.string(),
    status: v.string(),
    stateSnapshot: v.record(
      v.string(),
      v.union(
        langgraphScalarValidator,
        v.array(langgraphScalarValidator),
        v.record(v.string(), langgraphScalarValidator),
      ),
    ),
    waitingPortId: v.optional(v.string()),
  },
  async handler(ctx, args) {
    log(
      `[saveCheckpoint] Saving checkpoint ${args.checkpointId} (status=${args.status}) for thread ${args.threadId}`,
    );
    const existing = await ctx.db
      .query("langgraph_checkpoints")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .first();

    const updatedAt = Date.now();
    if (existing) {
      log(`[saveCheckpoint] Patching existing checkpoint ${existing._id}`);
      await ctx.db.patch(existing._id, { ...args, updatedAt });
      return existing._id;
    } else {
      log(
        `[saveCheckpoint] Inserting new checkpoint for thread ${args.threadId}`,
      );
      return await ctx.db.insert("langgraph_checkpoints", {
        ...args,
        updatedAt,
      });
    }
  },
});

export const getCheckpoint = query({
  args: {
    threadId: v.string(),
  },
  async handler(ctx, args) {
    log(`[getCheckpoint] Fetching checkpoint for thread ${args.threadId}`);
    return await ctx.db
      .query("langgraph_checkpoints")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .first();
  },
});

// ----------------------------------------------------------------------------
// ATOMIC SINGLE-USE RESUME TOKEN VERIFICATION (TOCTOU ELIMINATION)
// ----------------------------------------------------------------------------

export const createResumeToken = mutation({
  args: {
    threadId: v.string(),
    resumeToken: v.string(),
    waitingPortId: v.string(),
    timeoutMs: v.number(),
  },
  async handler(ctx, args) {
    log(
      `[createResumeToken] Creating token for thread ${args.threadId} (timeout=${args.timeoutMs}ms)`,
    );
    const now = Date.now();
    const expiresAt = now + args.timeoutMs;
    return await ctx.db.insert("langgraph_resume_tokens", {
      threadId: args.threadId,
      resumeToken: args.resumeToken,
      waitingPortId: args.waitingPortId,
      expiresAt,
      createdAt: now,
    });
  },
});

export const atomicConsumeResumeToken = mutation({
  args: {
    threadId: v.string(),
    tokenInput: v.string(),
  },
  async handler(ctx, args) {
    log(
      `[atomicConsumeResumeToken] Consuming token for thread ${args.threadId}`,
    );
    // ATOMIC OPERATIONAL DELETE: The deletion IS the verification.
    const tokenDoc = await ctx.db
      .query("langgraph_resume_tokens")
      .withIndex("by_token", (q) => q.eq("resumeToken", args.tokenInput))
      .first();

    if (!tokenDoc) {
      log(`[atomicConsumeResumeToken] Token not found or already consumed`);
      throw new ConvexError(
        "InvalidResumeTokenError: Resume token is invalid, expired, or already consumed.",
      );
    }

    if (tokenDoc.threadId !== args.threadId) {
      log(`[atomicConsumeResumeToken] Token thread mismatch`);
      throw new ConvexError(
        "InvalidResumeTokenError: Token does not match active thread session.",
      );
    }

    if (tokenDoc.expiresAt < Date.now()) {
      log(`[atomicConsumeResumeToken] Token expired`);
      await ctx.db.delete(tokenDoc._id);
      throw new ConvexError(
        "InvalidResumeTokenError: Resume token has expired.",
      );
    }

    // IMMEDIATELY INVALIDATE (DELETE) TOKEN IN THE ATOMIC TRANSACTION
    await ctx.db.delete(tokenDoc._id);
    log(`[atomicConsumeResumeToken] Token consumed and deleted atomically`);

    const checkpointDoc = await ctx.db
      .query("langgraph_checkpoints")
      .withIndex("by_thread", (q) => q.eq("threadId", args.threadId))
      .first();

    return {
      tokenDoc,
      checkpointDoc,
    };
  },
});
