import type {
  AnyMessagingResource,
  BackendNodeData,
  BackendNodeType,
  EdgeData,
  Endpoint,
  IdentityProvider,
  SimulationTestCase,
} from "@workspace/canvas/types";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type WireSnapshotNode = {
  nodeId: string;
  type: BackendNodeType;
  position: { x: number; y: number };
  data: BackendNodeData;
  fractionalIndex: string;
};

export type WireSnapshotEdge = {
  edgeId: string;
  source: string;
  target: string;
  type: string;
  sourceHandle?: string;
  targetHandle?: string;
  data: EdgeData;
  fractionalIndex: string;
  rulesVersion?: number;
};

export type WireSnapshotEndpoint = {
  nodeId: string;
  endpointId: string;
  data: Endpoint;
};

export type WireSnapshotEvent = {
  nodeId: string;
  eventId: string;
  variant: "publish" | "consume";
  data: AnyMessagingResource;
};

export type WireSnapshotIdentityProvider = {
  nodeId: string;
  providerId: string;
  data: IdentityProvider;
};

export type WireSnapshotTestCase = {
  testCaseId: string;
  data: SimulationTestCase;
};

export type WireSnapshot = {
  nodes: WireSnapshotNode[];
  edges: WireSnapshotEdge[];
  endpoints: WireSnapshotEndpoint[];
  events: WireSnapshotEvent[];
  identityProviders: WireSnapshotIdentityProvider[];
  testCases: WireSnapshotTestCase[];
};

export type AiCheckpointChangeSummary = {
  nodesAdded: number;
  nodesModified: number;
  nodesDeleted: number;
  edgesAdded: number;
  edgesDeleted: number;
  endpointsChanged: number;
  eventsChanged: number;
  identityProvidersChanged: number;
  testCasesChanged: number;
};

export type AiCheckpointChangedNode = {
  nodeId: string;
  label: string;
  type: string;
  action: "added" | "modified" | "deleted";
};

export function parseSnapshot(json: string): WireSnapshot {
  return JSON.parse(json) as WireSnapshot;
}

export async function collectCanvasSnapshot(
  ctx: MutationCtx,
  projectId: Id<"projects">,
) {
  const rawNodes = await ctx.db
    .query("canvas_backend_nodes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawEdges = await ctx.db
    .query("canvas_backend_edges")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawEndpoints = await ctx.db
    .query("canvas_backend_endpoints")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawEvents = await ctx.db
    .query("canvas_backend_events")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawIdentityProviders = await ctx.db
    .query("canvas_backend_identity_providers")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawTestCases = await ctx.db
    .query("canvas_backend_test_cases")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  return {
    nodes: rawNodes.map((n) => ({
      nodeId: n.nodeId,
      type: n.type,
      position: n.position,
      data: n.data,
      fractionalIndex: n.fractionalIndex,
    })),
    edges: rawEdges.map((e) => ({
      edgeId: e.edgeId,
      source: e.source,
      target: e.target,
      type: e.type,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
      data: e.data,
      fractionalIndex: e.fractionalIndex,
      rulesVersion: e.rulesVersion,
    })),
    endpoints: rawEndpoints.map((ep) => ({
      nodeId: ep.nodeId,
      endpointId: ep.endpointId,
      data: ep.data,
    })),
    events: rawEvents.map((ev) => ({
      nodeId: ev.nodeId,
      eventId: ev.eventId,
      variant: ev.variant,
      data: ev.data,
    })),
    identityProviders: rawIdentityProviders.map((idp) => ({
      nodeId: idp.nodeId,
      providerId: idp.providerId,
      data: idp.data,
    })),
    testCases: rawTestCases.map((tc) => ({
      testCaseId: tc.testCaseId,
      data: tc.data,
    })),
  };
}

export async function applyCanvasSnapshot(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  snapshot: WireSnapshot,
): Promise<{ deletedNodesCount: number; deletedEdgesCount: number }> {
  const currentNodes = await ctx.db
    .query("canvas_backend_nodes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const n of currentNodes) {
    await ctx.db.delete(n._id);
  }

  const currentEdges = await ctx.db
    .query("canvas_backend_edges")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const e of currentEdges) {
    await ctx.db.delete(e._id);
  }

  const currentEndpoints = await ctx.db
    .query("canvas_backend_endpoints")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const ep of currentEndpoints) {
    await ctx.db.delete(ep._id);
  }

  const currentEvents = await ctx.db
    .query("canvas_backend_events")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const ev of currentEvents) {
    await ctx.db.delete(ev._id);
  }

  const currentIdentityProviders = await ctx.db
    .query("canvas_backend_identity_providers")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const idp of currentIdentityProviders) {
    await ctx.db.delete(idp._id);
  }

  const currentTestCases = await ctx.db
    .query("canvas_backend_test_cases")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();
  for (const tc of currentTestCases) {
    await ctx.db.delete(tc._id);
  }

  for (const node of snapshot.nodes || []) {
    await ctx.db.insert("canvas_backend_nodes", {
      projectId,
      nodeId: node.nodeId,
      type: node.type,
      position: node.position,
      data: node.data,
      fractionalIndex: node.fractionalIndex,
    });
  }

  for (const edge of snapshot.edges || []) {
    await ctx.db.insert("canvas_backend_edges", {
      projectId,
      edgeId: edge.edgeId,
      source: edge.source,
      target: edge.target,
      type: edge.type,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      data: edge.data,
      fractionalIndex: edge.fractionalIndex,
      rulesVersion: edge.rulesVersion,
    });
  }

  for (const ep of snapshot.endpoints || []) {
    await ctx.db.insert("canvas_backend_endpoints", {
      projectId,
      nodeId: ep.nodeId,
      endpointId: ep.endpointId,
      data: ep.data,
    });
  }

  for (const ev of snapshot.events || []) {
    await ctx.db.insert("canvas_backend_events", {
      projectId,
      nodeId: ev.nodeId,
      eventId: ev.eventId,
      variant: ev.variant,
      data: ev.data,
    });
  }

  for (const idp of snapshot.identityProviders || []) {
    await ctx.db.insert("canvas_backend_identity_providers", {
      projectId,
      nodeId: idp.nodeId,
      providerId: idp.providerId,
      data: idp.data,
    });
  }

  for (const tc of snapshot.testCases || []) {
    await ctx.db.insert("canvas_backend_test_cases", {
      projectId,
      testCaseId: tc.testCaseId,
      data: tc.data,
    });
  }

  return {
    deletedNodesCount: currentNodes.length,
    deletedEdgesCount: currentEdges.length,
  };
}

function readNodeDisplayLabel(node: { nodeId: string; type: string; data?: unknown }): string {
  const data = (node.data && typeof node.data === "object" ? node.data : {}) as Record<string, unknown>;
  const candidates = [
    data.label,
    data.tableName,
    data.storeName,
    data.hookName,
    data.functionName,
    data.route,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim();
  }
  return node.type || node.nodeId;
}

function countRecordMapDiff<T>(
  beforeItems: readonly T[],
  afterItems: readonly T[],
  getKey: (item: T) => string,
  getComparable: (item: T) => unknown,
): number {
  const beforeMap = new Map(beforeItems.map((item) => [getKey(item), JSON.stringify(getComparable(item))]));
  const afterMap = new Map(afterItems.map((item) => [getKey(item), JSON.stringify(getComparable(item))]));
  let changed = 0;
  for (const [k, v] of afterMap) {
    if (beforeMap.get(k) !== v) changed++;
  }
  for (const k of beforeMap.keys()) {
    if (!afterMap.has(k)) changed++;
  }
  return changed;
}

export function computeDetailedCanvasDiff(
  before: WireSnapshot,
  after: {
    nodes: Array<{ nodeId: string; type: string; position: { x: number; y: number }; data?: unknown }>;
    edges: Array<{ edgeId: string }>;
    endpoints: Array<{ nodeId: string; endpointId: string; data: unknown }>;
    events: Array<{ nodeId: string; eventId: string; variant: string; data: unknown }>;
    identityProviders: Array<{ nodeId: string; providerId: string; data: unknown }>;
    testCases: Array<{ testCaseId: string; data: unknown }>;
  },
): {
  summary: AiCheckpointChangeSummary;
  changedNodes: AiCheckpointChangedNode[];
  hasChanges: boolean;
} {
  const beforeNodesMap = new Map((before.nodes || []).map((n) => [n.nodeId, n]));
  const afterNodesMap = new Map((after.nodes || []).map((n) => [n.nodeId, n]));

  let nodesAdded = 0;
  let nodesModified = 0;
  let nodesDeleted = 0;
  const changedNodes: AiCheckpointChangedNode[] = [];
  const changedNodeIds = new Set<string>();

  for (const [nodeId, currNode] of afterNodesMap) {
    const prevNode = beforeNodesMap.get(nodeId);
    if (!prevNode) {
      nodesAdded++;
      changedNodeIds.add(nodeId);
      if (changedNodes.length < 25) {
        changedNodes.push({
          nodeId,
          label: readNodeDisplayLabel(currNode),
          type: currNode.type,
          action: "added",
        });
      }
    } else {
      const posChanged =
        prevNode.position.x !== currNode.position.x ||
        prevNode.position.y !== currNode.position.y;
      const dataChanged =
        JSON.stringify(prevNode.data) !== JSON.stringify(currNode.data);
      if (posChanged || dataChanged) {
        nodesModified++;
        changedNodeIds.add(nodeId);
        if (changedNodes.length < 25) {
          changedNodes.push({
            nodeId,
            label: readNodeDisplayLabel(currNode),
            type: currNode.type,
            action: "modified",
          });
        }
      }
    }
  }

  for (const [nodeId, prevNode] of beforeNodesMap) {
    if (!afterNodesMap.has(nodeId)) {
      nodesDeleted++;
      changedNodeIds.add(nodeId);
      if (changedNodes.length < 25) {
        changedNodes.push({
          nodeId,
          label: readNodeDisplayLabel(prevNode),
          type: prevNode.type,
          action: "deleted",
        });
      }
    }
  }

  const beforeEdgesSet = new Set((before.edges || []).map((e) => e.edgeId));
  const afterEdgesSet = new Set((after.edges || []).map((e) => e.edgeId));
  let edgesAdded = 0;
  let edgesDeleted = 0;
  for (const eid of afterEdgesSet) {
    if (!beforeEdgesSet.has(eid)) edgesAdded++;
  }
  for (const eid of beforeEdgesSet) {
    if (!afterEdgesSet.has(eid)) edgesDeleted++;
  }

  const endpointsChanged = countRecordMapDiff(
    before.endpoints || [],
    after.endpoints || [],
    (ep) => `${ep.nodeId}::${ep.endpointId}`,
    (ep) => ep.data,
  );
  const eventsChanged = countRecordMapDiff(
    before.events || [],
    after.events || [],
    (ev) => `${ev.nodeId}::${ev.variant}::${ev.eventId}`,
    (ev) => ev.data,
  );
  const identityProvidersChanged = countRecordMapDiff(
    before.identityProviders || [],
    after.identityProviders || [],
    (p) => `${p.nodeId}::${p.providerId}`,
    (p) => p.data,
  );
  const testCasesChanged = countRecordMapDiff(
    before.testCases || [],
    after.testCases || [],
    (tc) => tc.testCaseId,
    (tc) => tc.data,
  );

  // Also surface parent nodes whose sub-records (endpoints/events/idps) changed when the node doc itself didn't
  const subRecordTouchedNodeIds = new Set<string>();
  if (endpointsChanged > 0) {
    const beforeEp = new Map((before.endpoints || []).map((e) => [`${e.nodeId}::${e.endpointId}`, JSON.stringify(e.data)]));
    const afterEp = new Map((after.endpoints || []).map((e) => [`${e.nodeId}::${e.endpointId}`, JSON.stringify(e.data)]));
    for (const [k, v] of afterEp) {
      if (beforeEp.get(k) !== v) subRecordTouchedNodeIds.add(k.split("::")[0]!);
    }
    for (const k of beforeEp.keys()) {
      if (!afterEp.has(k)) subRecordTouchedNodeIds.add(k.split("::")[0]!);
    }
  }
  if (eventsChanged > 0) {
    const beforeEv = new Map((before.events || []).map((e) => [`${e.nodeId}::${e.variant}::${e.eventId}`, JSON.stringify(e.data)]));
    const afterEv = new Map((after.events || []).map((e) => [`${e.nodeId}::${e.variant}::${e.eventId}`, JSON.stringify(e.data)]));
    for (const [k, v] of afterEv) {
      if (beforeEv.get(k) !== v) subRecordTouchedNodeIds.add(k.split("::")[0]!);
    }
    for (const k of beforeEv.keys()) {
      if (!afterEv.has(k)) subRecordTouchedNodeIds.add(k.split("::")[0]!);
    }
  }
  for (const nid of subRecordTouchedNodeIds) {
    if (changedNodeIds.has(nid)) continue;
    const node = afterNodesMap.get(nid) ?? beforeNodesMap.get(nid);
    if (node && changedNodes.length < 25) {
      changedNodeIds.add(nid);
      changedNodes.push({
        nodeId: nid,
        label: readNodeDisplayLabel(node),
        type: node.type,
        action: "modified",
      });
    }
  }

  const summary: AiCheckpointChangeSummary = {
    nodesAdded,
    nodesModified,
    nodesDeleted,
    edgesAdded,
    edgesDeleted,
    endpointsChanged,
    eventsChanged,
    identityProvidersChanged,
    testCasesChanged,
  };

  const hasChanges =
    nodesAdded > 0 ||
    nodesModified > 0 ||
    nodesDeleted > 0 ||
    edgesAdded > 0 ||
    edgesDeleted > 0 ||
    endpointsChanged > 0 ||
    eventsChanged > 0 ||
    identityProvidersChanged > 0 ||
    testCasesChanged > 0;

  return { summary, changedNodes, hasChanges };
}
