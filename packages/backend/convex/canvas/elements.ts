import { v } from "convex/values";
import { query } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { log } from "../logger";
import { targetedCanvasElementsFilterValidators } from "../schema/canvasValidators";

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

    const nodes = await ctx.db
      .query("canvas_backend_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const edges = await ctx.db
      .query("canvas_backend_edges")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const endpoints = await ctx.db
      .query("canvas_backend_endpoints")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const events = await ctx.db
      .query("canvas_backend_events")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const testCases = await ctx.db
      .query("canvas_backend_test_cases")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    const identityProviders = await ctx.db
      .query("canvas_backend_identity_providers")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .collect();

    // Sort by fractionalIndex for correct ordering
    nodes.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));
    edges.sort((a, b) => (a.fractionalIndex < b.fractionalIndex ? -1 : 1));

    log(`[getBackendElements] Returning: ${nodes.length} nodes, ${edges.length} edges, ${endpoints.length} endpoints, ${events.length} events, ${identityProviders.length} idps, ${testCases.length} testCases for project: ${args.projectId}`);

    return {
      nodes,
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
