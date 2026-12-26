import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { hashApiKey, isUserAuthorizedForOrg } from "../auth_guards";
import { log } from "../logger";
import { targetedCanvasElementsFilterValidators } from "../schema/canvasValidators";

async function loadHydratedBackendElements(
  ctx: QueryCtx,
  projectId: Id<"projects">,
) {
  const [
    nodes,
    edges,
    endpoints,
    events,
    testCases,
    identityProviders,
    wpSections,
    wpActions,
    wpBindings,
    wpHooks,
    wpRealtimeConnections,
  ] = await Promise.all([
    ctx.db
      .query("canvas_backend_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_edges")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_endpoints")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_events")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_test_cases")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_identity_providers")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_sections")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_actions")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_component_bindings")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_hooks")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_webpage_realtime_connections")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
  ]);

  const hydratedNodes = nodes.map((node) => {
    if (node.type !== "webPage" || !node.data) return node;
    const nodeSections = wpSections.filter((s) => s.nodeId === node.nodeId);
    const nodeActions = wpActions.filter((a) => a.nodeId === node.nodeId);
    const nodeBindings = wpBindings.filter((b) => b.nodeId === node.nodeId);
    const nodeHooks = wpHooks.filter((h) => h.nodeId === node.nodeId);
    const nodeRealtime = wpRealtimeConnections.filter(
      (r) => r.nodeId === node.nodeId,
    );

    if (
      nodeSections.length === 0 &&
      nodeActions.length === 0 &&
      nodeBindings.length === 0 &&
      nodeHooks.length === 0 &&
      nodeRealtime.length === 0
    ) {
      return node;
    }

    const sections = nodeSections
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((sec) => ({
        id: sec.sectionId,
        name: sec.name,
        order: sec.order,
        renderMode: sec.renderMode,
        loadStrategy: sec.loadStrategy,
        description: sec.description,
        uiPrompt: sec.uiPrompt,
        title: sec.title,
        libraries: sec.libraries,
        stateObjects: sec.stateObjects,
        hookRefs: sec.hookRefs,
        separateUiAndCode: sec.separateUiAndCode,
        actions: nodeActions
          .filter((a) => a.sectionId === sec.sectionId)
          .map((a) => ({ ...a.data, id: a.actionId })),
        componentBindings: nodeBindings
          .filter((b) => b.sectionId === sec.sectionId)
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map((b) => ({ ...b.data, id: b.bindingId })),
        localHooks: nodeHooks
          .filter((h) => h.scope === "section" && h.sectionId === sec.sectionId)
          .map((h) => ({ ...h.data, id: h.hookId })),
      }));

    const pageEvents = nodeActions
      .filter((a) => !a.sectionId)
      .map((a) => ({ ...a.data, id: a.actionId }));
    const pageHooks = nodeHooks
      .filter((h) => h.scope === "page")
      .map((h) => ({ ...h.data, id: h.hookId }));
    const realtimeConnections = nodeRealtime.map((r) => ({
      ...r.data,
      id: r.connectionId,
    }));

    return {
      ...node,
      data: {
        ...node.data,
        ...(sections.length > 0 ? { sections } : {}),
        ...(pageEvents.length > 0 ? { events: pageEvents } : {}),
        ...(pageHooks.length > 0 ? { localHooks: pageHooks } : {}),
        ...(realtimeConnections.length > 0 ? { realtimeConnections } : {}),
      },
    };
  });

  hydratedNodes.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));
  edges.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));

  log(`[loadHydratedBackendElements] Returning: ${hydratedNodes.length} nodes, ${edges.length} edges, ${endpoints.length} endpoints, ${events.length} events, ${identityProviders.length} idps, ${testCases.length} testCases for project: ${projectId}`);

  return {
    nodes: hydratedNodes,
    edges,
    endpoints: endpoints.map((e) => ({
      ...e.data,
      nodeId: e.nodeId,
      id: e.endpointId,
    })),
    events: events.map((e) => ({
      ...e.data,
      nodeId: e.nodeId,
      variant: e.variant,
      id: e.eventId,
    })),
    testCases: testCases.map((t) => ({ ...t.data, id: t.testCaseId })),
    identityProviders: identityProviders.map((p) => ({
      ...p.data,
      nodeId: p.nodeId,
      id: p.providerId,
    })),
  };
}

export const getCanvasRevision = query({
  args: { projectId: v.id("projects") },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { revision: 0 };
    }
    const project = await ctx.db.get(args.projectId);
    return { revision: project?.canvasRevision ?? 0 };
  },
});


export const getBackendElements = query({
  args: {
    projectId: v.id("projects"),
    view: v.optional(
      v.union(
        v.literal("graph"),
        v.literal("schema"),
        v.literal("sequence"),
        v.literal("all"),
      ),
    ),
  },
  async handler(ctx, args) {
    log(`[getBackendElements] Querying canvas elements for project: ${args.projectId}`);
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        testCases: [],
        identityProviders: [],
      };
    }

    return loadHydratedBackendElements(ctx, args.projectId);
  },
});

/**
 * Queries hydrated backend canvas elements using a validated API key for MCP clients.
 */
export const getBackendElementsByApiKey = query({
  args: {
    apiKey: v.string(),
    projectId: v.id("projects"),
  },
  async handler(ctx, args) {
    const keyHash = await hashApiKey(args.apiKey);
    const keyRecord = await ctx.db
      .query("api_keys")
      .withIndex("by_key_hash", (q) => q.eq("keyHash", keyHash))
      .unique();

    if (!keyRecord) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Invalid API key",
      });
    }

    if (keyRecord.projectId && keyRecord.projectId !== args.projectId) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "API key is not authorized for this project",
      });
    }

    const project = await ctx.db.get(args.projectId);
    if (!project) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Project not found",
      });
    }

    let isAuthorized = project.isPublished === true;
    if (!isAuthorized) {
      if (project.organizationId) {
        isAuthorized =
          project.createdBy === keyRecord.userId ||
          (await isUserAuthorizedForOrg(
            ctx,
            keyRecord.userId,
            project.organizationId,
            keyRecord.orgId,
          ));
      } else {
        isAuthorized = project.createdBy === keyRecord.userId;
      }
    }

    if (!isAuthorized) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Not authorized to access this project",
      });
    }

    return loadHydratedBackendElements(ctx, args.projectId);
  },
});

export const getTargetedBackendElements = query({
  args: {
    projectId: v.id("projects"),
    ...targetedCanvasElementsFilterValidators,
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        nodes: [],
        edges: [],
        endpoints: [],
        events: [],
        testCases: [],
        identityProviders: [],
      };
    }

    const explicitNodeIds = new Set(
      (args.nodeIds ?? []).map((id) => id.trim()).filter(Boolean),
    );
    const uniqueTestCaseIds = Array.from(
      new Set((args.testCaseIds ?? []).map((id) => id.trim()).filter(Boolean)),
    );

    // 1. Fetch targeted test cases first so any targetNodeId can join the node fetch set
    const testCaseDocs = (
      await Promise.all(
        uniqueTestCaseIds.map((testCaseId) =>
          ctx.db
            .query("canvas_backend_test_cases")
            .withIndex("by_project_test_case", (q) =>
              q.eq("projectId", args.projectId).eq("testCaseId", testCaseId),
            )
            .unique(),
        ),
      )
    ).filter((doc): doc is Doc<"canvas_backend_test_cases"> => doc !== null);

    const allNodeIdsToFetch = new Set<string>(explicitNodeIds);
    for (const ref of args.endpointRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const ref of args.eventRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const ref of args.identityProviderRefs ?? []) {
      if (ref.nodeId.trim()) allNodeIdsToFetch.add(ref.nodeId.trim());
    }
    for (const tc of testCaseDocs) {
      if (tc.data.targetNodeId?.trim()) {
        allNodeIdsToFetch.add(tc.data.targetNodeId.trim());
      }
    }

    // 2. Fetch targeted nodes + child sub-items for explicitly referenced nodes + specific sub-item refs
    const includeEdges = args.includeConnectedEdges !== false;

    const [
      explicitAndParentNodeDocs,
      nodeEndpointLists,
      specificEndpointDocs,
      nodeEventLists,
      specificEventDocs,
      nodeProviderLists,
      specificProviderDocs,
      outgoingEdgeLists,
      incomingEdgeLists,
    ] = await Promise.all([
      Promise.all(
        Array.from(allNodeIdsToFetch).map((nodeId) =>
          ctx.db
            .query("canvas_backend_nodes")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .unique(),
        ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_endpoints")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.endpointRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_endpoints")
              .withIndex("by_node_endpoint", (q) =>
                q.eq("nodeId", r.nodeId).eq("endpointId", r.endpointId),
              )
              .first(),
          ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_events")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.eventRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_events")
              .withIndex("by_node_event", (q) =>
                q.eq("nodeId", r.nodeId).eq("eventId", r.eventId),
              )
              .first(),
          ),
      ),
      Promise.all(
        Array.from(explicitNodeIds).map((nodeId) =>
          ctx.db
            .query("canvas_backend_identity_providers")
            .withIndex("by_project_node", (q) =>
              q.eq("projectId", args.projectId).eq("nodeId", nodeId),
            )
            .collect(),
        ),
      ),
      Promise.all(
        (args.identityProviderRefs ?? [])
          .filter((r) => !explicitNodeIds.has(r.nodeId))
          .map((r) =>
            ctx.db
              .query("canvas_backend_identity_providers")
              .withIndex("by_node_provider", (q) =>
                q.eq("nodeId", r.nodeId).eq("providerId", r.providerId),
              )
              .unique(),
          ),
      ),
      includeEdges
        ? Promise.all(
            Array.from(allNodeIdsToFetch).map((nodeId) =>
              ctx.db
                .query("canvas_backend_edges")
                .withIndex("by_project_source", (q) =>
                  q.eq("projectId", args.projectId).eq("source", nodeId),
                )
                .collect(),
            ),
          )
        : Promise.resolve([] as Doc<"canvas_backend_edges">[][]),
      includeEdges
        ? Promise.all(
            Array.from(allNodeIdsToFetch).map((nodeId) =>
              ctx.db
                .query("canvas_backend_edges")
                .withIndex("by_project_target", (q) =>
                  q.eq("projectId", args.projectId).eq("target", nodeId),
                )
                .collect(),
            ),
          )
        : Promise.resolve([] as Doc<"canvas_backend_edges">[][]),
    ]);

    const nodeMap = new Map<string, Doc<"canvas_backend_nodes">>();
    for (const doc of explicitAndParentNodeDocs) {
      if (doc) nodeMap.set(doc.nodeId, doc);
    }

    const edgeMap = new Map<string, Doc<"canvas_backend_edges">>();
    for (const edge of [...outgoingEdgeLists.flat(), ...incomingEdgeLists.flat()]) {
      edgeMap.set(edge.edgeId, edge);
    }

    // Fetch 1-hop neighbor nodes referenced by connected edges so connections format with labels
    if (includeEdges && edgeMap.size > 0) {
      const neighborNodeIds = new Set<string>();
      for (const edge of edgeMap.values()) {
        if (!nodeMap.has(edge.source)) neighborNodeIds.add(edge.source);
        if (!nodeMap.has(edge.target)) neighborNodeIds.add(edge.target);
      }
      if (neighborNodeIds.size > 0) {
        const neighborDocs = await Promise.all(
          Array.from(neighborNodeIds).map((nodeId) =>
            ctx.db
              .query("canvas_backend_nodes")
              .withIndex("by_project_node", (q) =>
                q.eq("projectId", args.projectId).eq("nodeId", nodeId),
              )
              .unique(),
          ),
        );
        for (const doc of neighborDocs) {
          if (doc) nodeMap.set(doc.nodeId, doc);
        }

        // For any 1-hop parent WebApp neighbor (e.g. when the user @-references a WebPage),
        // also include its auth/payments/email integration edges and nodes so callers never
        // conclude that AuthNode is disconnected from the WebApp.
        const neighborWebApps = neighborDocs.filter(
          (doc): doc is Doc<"canvas_backend_nodes"> =>
            doc !== null && doc.type === "webApp",
        );
        if (neighborWebApps.length > 0) {
          const [webAppOutLists, webAppInLists] = await Promise.all([
            Promise.all(
              neighborWebApps.map((app) =>
                ctx.db
                  .query("canvas_backend_edges")
                  .withIndex("by_project_source", (q) =>
                    q.eq("projectId", args.projectId).eq("source", app.nodeId),
                  )
                  .collect(),
              ),
            ),
            Promise.all(
              neighborWebApps.map((app) =>
                ctx.db
                  .query("canvas_backend_edges")
                  .withIndex("by_project_target", (q) =>
                    q.eq("projectId", args.projectId).eq("target", app.nodeId),
                  )
                  .collect(),
              ),
            ),
          ]);
          const webAppNodeIds = new Set(neighborWebApps.map((w) => w.nodeId));
          const candidateEdges = [...webAppOutLists.flat(), ...webAppInLists.flat()];
          const secondHopNodeIds = new Set<string>();
          for (const edge of candidateEdges) {
            const otherId = webAppNodeIds.has(edge.source) ? edge.target : edge.source;
            if (!nodeMap.has(otherId)) secondHopNodeIds.add(otherId);
          }
          const integrationTypes = new Set([
            "auth",
            "payments",
            "email",
            "identity_provider",
          ]);
          const includedSecondHopIds = new Set<string>();
          if (secondHopNodeIds.size > 0) {
            const secondHopDocs = await Promise.all(
              Array.from(secondHopNodeIds).map((nodeId) =>
                ctx.db
                  .query("canvas_backend_nodes")
                  .withIndex("by_project_node", (q) =>
                    q.eq("projectId", args.projectId).eq("nodeId", nodeId),
                  )
                  .unique(),
              ),
            );
            for (const doc of secondHopDocs) {
              if (doc && integrationTypes.has(String(doc.type || ""))) {
                nodeMap.set(doc.nodeId, doc);
                includedSecondHopIds.add(doc.nodeId);
              }
            }
          }
          for (const edge of candidateEdges) {
            const otherId = webAppNodeIds.has(edge.source) ? edge.target : edge.source;
            const existingOther = nodeMap.get(otherId);
            if (
              includedSecondHopIds.has(otherId) ||
              (existingOther && integrationTypes.has(String(existingOther.type || "")))
            ) {
              edgeMap.set(edge.edgeId, edge);
            }
          }
        }
      }
    }

    const endpointMap = new Map<string, Doc<"canvas_backend_endpoints">>();
    for (const ep of [
      ...nodeEndpointLists.flat(),
      ...specificEndpointDocs.filter(
        (d): d is Doc<"canvas_backend_endpoints"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      endpointMap.set(`${ep.nodeId}:${ep.endpointId}`, ep);
    }

    const eventMap = new Map<string, Doc<"canvas_backend_events">>();
    for (const ev of [
      ...nodeEventLists.flat(),
      ...specificEventDocs.filter(
        (d): d is Doc<"canvas_backend_events"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      eventMap.set(`${ev.nodeId}:${ev.eventId}`, ev);
    }

    const providerMap = new Map<string, Doc<"canvas_backend_identity_providers">>();
    for (const prov of [
      ...nodeProviderLists.flat(),
      ...specificProviderDocs.filter(
        (d): d is Doc<"canvas_backend_identity_providers"> =>
          d !== null && d.projectId === args.projectId,
      ),
    ]) {
      providerMap.set(`${prov.nodeId}:${prov.providerId}`, prov);
    }

    const nodes = Array.from(nodeMap.values()).sort((a, b) =>
      a.fractionalIndex < b.fractionalIndex ? -1 : 1,
    );
    const edges = Array.from(edgeMap.values()).sort((a, b) =>
      a.fractionalIndex < b.fractionalIndex ? -1 : 1,
    );

    log(
      `[getTargetedBackendElements] Returning ${nodes.length} nodes, ${edges.length} edges, ${endpointMap.size} endpoints, ${eventMap.size} events, ${providerMap.size} idps, ${testCaseDocs.length} testCases for project: ${args.projectId}`,
    );

    return {
      nodes,
      edges,
      endpoints: Array.from(endpointMap.values()).map((e) => ({
        ...e.data,
        nodeId: e.nodeId,
        id: e.endpointId,
      })),
      events: Array.from(eventMap.values()).map((e) => ({
        ...e.data,
        nodeId: e.nodeId,
        variant: e.variant,
        id: e.eventId,
      })),
      testCases: testCaseDocs.map((t) => ({ ...t.data, id: t.testCaseId })),
      identityProviders: Array.from(providerMap.values()).map((p) => ({
        ...p.data,
        nodeId: p.nodeId,
        id: p.providerId,
      })),
    };
  },
});
