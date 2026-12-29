import type {
  AnyMessagingResource,
  BackendNodeData,
  BackendNodeType,
  EdgeData,
  Endpoint,
  IdentityProvider,
  SimulationTestCase,
} from "@workspace/canvas/types";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  extractBundleFromLegacyLangGraphDoc,
  insertLangGraphBundleIntoDb,
} from "./langgraphConversion";
import {
  getEdgeTableForType,
  getNodeTableForType,
  toSchemaNodeData,
} from "./tableRouting";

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

export type WireSnapshotStudioDocument = Omit<
  Doc<"webpage_studio_documents">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotStudioNode = Omit<
  Doc<"webpage_studio_nodes">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphGraph = Omit<
  Doc<"langgraph_graphs">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphTool = Omit<
  Doc<"langgraph_tools">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphAgent = Omit<
  Doc<"langgraph_agents">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphResource = Omit<
  Doc<"langgraph_resources">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphStep = Omit<
  Doc<"canvas_backend_langgraph_steps">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshotLangGraphEdge = Omit<
  Doc<"canvas_backend_langgraph_edges">,
  "_id" | "_creationTime" | "projectId"
>;

export type WireSnapshot = {
  nodes: WireSnapshotNode[];
  edges: WireSnapshotEdge[];
  endpoints: WireSnapshotEndpoint[];
  events: WireSnapshotEvent[];
  identityProviders: WireSnapshotIdentityProvider[];
  testCases: WireSnapshotTestCase[];
  studioDocuments?: WireSnapshotStudioDocument[];
  studioNodes?: WireSnapshotStudioNode[];
  langgraphGraphs?: WireSnapshotLangGraphGraph[];
  langgraphTools?: WireSnapshotLangGraphTool[];
  langgraphAgents?: WireSnapshotLangGraphAgent[];
  langgraphResources?: WireSnapshotLangGraphResource[];
  langgraphSteps?: WireSnapshotLangGraphStep[];
  langgraphEdges?: WireSnapshotLangGraphEdge[];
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
  studioChanged?: number;
};

export type AiCheckpointChangedNode = {
  nodeId: string;
  label: string;
  type: string;
  action: "added" | "modified" | "deleted";
};

export type AiCheckpointChangeEntry = {
  path: string;
  previous?: string;
  now?: string;
};

export type AiCheckpointChangeDetail = {
  kind: "node" | "edge" | "endpoint" | "event" | "identityProvider" | "testCase" | "studio";
  targetId: string;
  label: string;
  subType?: string;
  action: "added" | "modified" | "deleted";
  entries: AiCheckpointChangeEntry[];
};

export function parseSnapshot(json: string): WireSnapshot {
  return JSON.parse(json) as WireSnapshot;
}

export async function collectCanvasSnapshot(
  ctx: MutationCtx,
  projectId: Id<"projects">,
) {
  const [rawSchemaNodes, rawArchNodes, rawSchemaEdges, rawArchEdges] =
    await Promise.all([
      ctx.db
        .query("canvas_schema_nodes")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_architecture_nodes")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_schema_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_architecture_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);
  const rawNodes = [...rawSchemaNodes, ...rawArchNodes];
  const rawEdges = [...rawSchemaEdges, ...rawArchEdges];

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

  const rawStudioDocs = await ctx.db
    .query("webpage_studio_documents")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const rawStudioNodes = await ctx.db
    .query("webpage_studio_nodes")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .collect();

  const [
    rawLanggraphGraphs,
    rawLanggraphTools,
    rawLanggraphAgents,
    rawLanggraphResources,
    rawLanggraphSteps,
    rawLanggraphEdges,
  ] = await Promise.all([
    ctx.db
      .query("langgraph_graphs")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("langgraph_tools")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("langgraph_agents")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("langgraph_resources")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_langgraph_steps")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
    ctx.db
      .query("canvas_backend_langgraph_edges")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect(),
  ]);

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
    studioDocuments: rawStudioDocs.map((doc): WireSnapshotStudioDocument => {
      const { _id, _creationTime, projectId: _pid, ...fields } = doc;
      void _id;
      void _creationTime;
      void _pid;
      return fields;
    }),
    studioNodes: rawStudioNodes.map((row): WireSnapshotStudioNode => {
      const { _id, _creationTime, projectId: _pid, ...fields } = row;
      void _id;
      void _creationTime;
      void _pid;
      return fields;
    }),
    langgraphGraphs: rawLanggraphGraphs.map(
      (row): WireSnapshotLangGraphGraph => {
        const { _id, _creationTime, projectId: _pid, ...fields } = row;
        void _id;
        void _creationTime;
        void _pid;
        return fields;
      },
    ),
    langgraphTools: rawLanggraphTools.map((row): WireSnapshotLangGraphTool => {
      const { _id, _creationTime, projectId: _pid, ...fields } = row;
      void _id;
      void _creationTime;
      void _pid;
      return fields;
    }),
    langgraphAgents: rawLanggraphAgents.map(
      (row): WireSnapshotLangGraphAgent => {
        const { _id, _creationTime, projectId: _pid, ...fields } = row;
        void _id;
        void _creationTime;
        void _pid;
        return fields;
      },
    ),
    langgraphResources: rawLanggraphResources.map(
      (row): WireSnapshotLangGraphResource => {
        const { _id, _creationTime, projectId: _pid, ...fields } = row;
        void _id;
        void _creationTime;
        void _pid;
        return fields;
      },
    ),
    langgraphSteps: rawLanggraphSteps.map((row): WireSnapshotLangGraphStep => {
      const { _id, _creationTime, projectId: _pid, ...fields } = row;
      void _id;
      void _creationTime;
      void _pid;
      return fields;
    }),
    langgraphEdges: rawLanggraphEdges.map((row): WireSnapshotLangGraphEdge => {
      const { _id, _creationTime, projectId: _pid, ...fields } = row;
      void _id;
      void _creationTime;
      void _pid;
      return fields;
    }),
  };
}

export async function applyCanvasSnapshot(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  snapshot: WireSnapshot,
): Promise<{
  deletedNodesCount: number;
  deletedEdgesCount: number;
  restoredStudioDocsCount: number;
  restoredStudioNodesCount: number;
}> {
  const [currentSchemaNodes, currentArchNodes, currentSchemaEdges, currentArchEdges] =
    await Promise.all([
      ctx.db
        .query("canvas_schema_nodes")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_architecture_nodes")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_schema_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
      ctx.db
        .query("canvas_architecture_edges")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    ]);
  const currentNodes = [...currentSchemaNodes, ...currentArchNodes];
  for (const n of currentNodes) {
    await ctx.db.delete(n._id);
  }

  const currentEdges = [...currentSchemaEdges, ...currentArchEdges];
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
    const targetTable = getNodeTableForType(node.type);
    if (
      node.type === "langgraph" &&
      snapshot.langgraphGraphs === undefined
    ) {
      const inserted = await ctx.db.insert("canvas_architecture_nodes", {
        projectId,
        nodeId: node.nodeId,
        type: node.type,
        position: node.position,
        data: node.data,
        fractionalIndex: node.fractionalIndex,
      });
      const insertedDoc = await ctx.db.get(inserted);
      if (insertedDoc) {
        const extracted = extractBundleFromLegacyLangGraphDoc(
          node.nodeId,
          insertedDoc.data,
        );
        if (extracted) {
          await insertLangGraphBundleIntoDb(ctx, projectId, extracted.bundle);
          await ctx.db.patch(inserted, { data: extracted.slimData });
        }
      }
      continue;
    }

    if (targetTable === "canvas_schema_nodes") {
      await ctx.db.insert("canvas_schema_nodes", {
        projectId,
        nodeId: node.nodeId,
        type: node.type,
        position: node.position,
        data: toSchemaNodeData(node.type, node.data),
        fractionalIndex: node.fractionalIndex,
      });
    } else {
      await ctx.db.insert("canvas_architecture_nodes", {
        projectId,
        nodeId: node.nodeId,
        type: node.type,
        position: node.position,
        data: node.data,
        fractionalIndex: node.fractionalIndex,
      });
    }
  }

  for (const edge of snapshot.edges || []) {
    const targetEdgeTable = getEdgeTableForType(edge.type);
    await ctx.db.insert(targetEdgeTable, {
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

  const now = Date.now();
  let restoredStudioDocsCount = 0;
  let restoredStudioNodesCount = 0;

  // Only replace Studio tables when the snapshot explicitly captured them
  // so legacy checkpoints/versions never wipe out Webpage Studio designs.
  if (snapshot.studioDocuments !== undefined) {
    const currentStudioDocs = await ctx.db
      .query("webpage_studio_documents")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    for (const doc of currentStudioDocs) {
      await ctx.db.delete(doc._id);
    }
    for (const doc of snapshot.studioDocuments) {
      await ctx.db.insert("webpage_studio_documents", {
        ...doc,
        projectId,
        updatedAt: Math.max(now, doc.updatedAt ?? 0),
      });
      restoredStudioDocsCount++;
    }
  }

  if (snapshot.studioNodes !== undefined) {
    const currentStudioNodes = await ctx.db
      .query("webpage_studio_nodes")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
    for (const row of currentStudioNodes) {
      await ctx.db.delete(row._id);
    }
    for (const row of snapshot.studioNodes) {
      await ctx.db.insert("webpage_studio_nodes", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
      restoredStudioNodesCount++;
    }
  }

  const hasNormalizedLangGraphSnapshot =
    snapshot.langgraphGraphs !== undefined ||
    snapshot.langgraphTools !== undefined ||
    snapshot.langgraphAgents !== undefined ||
    snapshot.langgraphResources !== undefined ||
    snapshot.langgraphSteps !== undefined ||
    snapshot.langgraphEdges !== undefined;

  if (hasNormalizedLangGraphSnapshot) {
    const langgraphTablesToClear = [
      "langgraph_graphs",
      "langgraph_tools",
      "langgraph_agents",
      "langgraph_resources",
      "canvas_backend_langgraph_steps",
      "canvas_backend_langgraph_edges",
    ] as const;
    for (const table of langgraphTablesToClear) {
      const existingRows = await ctx.db
        .query(table)
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect();
      for (const row of existingRows) {
        await ctx.db.delete(row._id);
      }
    }

    for (const row of snapshot.langgraphGraphs ?? []) {
      await ctx.db.insert("langgraph_graphs", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
    for (const row of snapshot.langgraphTools ?? []) {
      await ctx.db.insert("langgraph_tools", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
    for (const row of snapshot.langgraphAgents ?? []) {
      await ctx.db.insert("langgraph_agents", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
    for (const row of snapshot.langgraphResources ?? []) {
      await ctx.db.insert("langgraph_resources", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
    for (const row of snapshot.langgraphSteps ?? []) {
      await ctx.db.insert("canvas_backend_langgraph_steps", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
    for (const row of snapshot.langgraphEdges ?? []) {
      await ctx.db.insert("canvas_backend_langgraph_edges", {
        ...row,
        projectId,
        updatedAt: Math.max(now, row.updatedAt ?? 0),
      });
    }
  }

  return {
    deletedNodesCount: currentNodes.length,
    deletedEdgesCount: currentEdges.length,
    restoredStudioDocsCount,
    restoredStudioNodesCount,
  };
}

type DiffNodeData =
  | BackendNodeData
  | Doc<"canvas_schema_nodes">["data"]
  | Doc<"canvas_architecture_nodes">["data"];

export type DiffSnapshotNodeInput = {
  nodeId: string;
  type: string;
  position: { x: number; y: number };
  data?: DiffNodeData;
};

export type DiffSnapshotEndpointInput = {
  nodeId: string;
  endpointId: string;
  data: Endpoint | Doc<"canvas_backend_endpoints">["data"];
};

export type DiffSnapshotEventInput = {
  nodeId: string;
  eventId: string;
  variant: string;
  data: AnyMessagingResource | Doc<"canvas_backend_events">["data"];
};

export type DiffSnapshotIdentityProviderInput = {
  nodeId: string;
  providerId: string;
  data: IdentityProvider | Doc<"canvas_backend_identity_providers">["data"];
};

export type DiffSnapshotTestCaseInput = {
  testCaseId: string;
  data: SimulationTestCase | Doc<"canvas_backend_test_cases">["data"];
};

function readNodeDisplayLabel(node: { nodeId: string; type: string; data?: DiffNodeData }): string {
  if (node.data && typeof node.data === "object") {
    const labels = new Map<string, string>();
    for (const [k, v] of Object.entries(node.data)) {
      if (typeof v === "string" && v.trim()) {
        labels.set(k, v.trim());
      }
    }
    for (const key of ["label", "tableName", "storeName", "functionName", "route"]) {
      const hit = labels.get(key);
      if (hit) return hit;
    }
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

function formatDiffValuePreview(value: unknown, maxLen = 420): string {
  if (value === undefined) return "—";
  if (typeof value === "string") {
    const quoted = JSON.stringify(value);
    return quoted.length > maxLen ? `${quoted.slice(0, maxLen - 1)}…"` : quoted;
  }
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return "—";
    return serialized.length > maxLen
      ? `${serialized.slice(0, maxLen - 1)}…`
      : serialized;
  } catch {
    return String(value).slice(0, maxLen);
  }
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function readArrayItemIdentityKey(item: unknown): string | null {
  if (!isPlainRecord(item)) return null;
  if (typeof item.id === "string" && item.id.trim()) return `id:${item.id.trim()}`;
  if (typeof item.name === "string" && item.name.trim()) return `name:${item.name.trim()}`;
  return null;
}

function readArrayItemDisplayLabel(item: unknown, fallbackKey: string): string {
  if (isPlainRecord(item)) {
    if (typeof item.name === "string" && item.name.trim()) return item.name.trim();
    if (typeof item.label === "string" && item.label.trim()) return item.label.trim();
    if (typeof item.id === "string" && item.id.trim()) return item.id.trim();
  }
  return fallbackKey;
}

function collectValueDiffEntries(
  prevVal: unknown,
  currVal: unknown,
  path: string,
  entries: AiCheckpointChangeEntry[],
  depth = 0,
  maxEntries = 14,
): void {
  if (entries.length >= maxEntries) return;
  if (JSON.stringify(prevVal) === JSON.stringify(currVal)) return;

  if (depth >= 6 || prevVal === undefined || currVal === undefined) {
    entries.push({
      path: path || "value",
      ...(prevVal !== undefined ? { previous: formatDiffValuePreview(prevVal) } : {}),
      ...(currVal !== undefined ? { now: formatDiffValuePreview(currVal) } : {}),
    });
    return;
  }

  if (Array.isArray(prevVal) && Array.isArray(currVal)) {
    const prevKeyed = prevVal.map((item) => readArrayItemIdentityKey(item));
    const currKeyed = currVal.map((item) => readArrayItemIdentityKey(item));
    const allKeyed =
      (prevVal.length === 0 || prevKeyed.every((k) => k !== null)) &&
      (currVal.length === 0 || currKeyed.every((k) => k !== null)) &&
      (prevVal.length > 0 || currVal.length > 0);

    if (allKeyed) {
      const prevMap = new Map<string, unknown>();
      for (let i = 0; i < prevVal.length; i++) {
        const k = prevKeyed[i]!;
        if (!prevMap.has(k)) prevMap.set(k, prevVal[i]);
      }
      const currMap = new Map<string, unknown>();
      for (let i = 0; i < currVal.length; i++) {
        const k = currKeyed[i]!;
        if (!currMap.has(k)) currMap.set(k, currVal[i]);
      }

      for (const [key, prevItem] of prevMap) {
        if (entries.length >= maxEntries) return;
        const label = readArrayItemDisplayLabel(prevItem, key);
        const itemPath = `${path}[${JSON.stringify(label)}]`;
        if (!currMap.has(key)) {
          entries.push({
            path: itemPath,
            previous: formatDiffValuePreview(prevItem),
          });
        } else {
          collectValueDiffEntries(
            prevItem,
            currMap.get(key),
            itemPath,
            entries,
            depth + 1,
            maxEntries,
          );
        }
      }
      for (const [key, currItem] of currMap) {
        if (entries.length >= maxEntries) return;
        if (prevMap.has(key)) continue;
        const label = readArrayItemDisplayLabel(currItem, key);
        entries.push({
          path: `${path}[${JSON.stringify(label)}]`,
          now: formatDiffValuePreview(currItem),
        });
      }
      return;
    }

    entries.push({
      path: path || "items",
      previous: formatDiffValuePreview(prevVal),
      now: formatDiffValuePreview(currVal),
    });
    return;
  }

  if (isPlainRecord(prevVal) && isPlainRecord(currVal)) {
    const keys = new Set([...Object.keys(prevVal), ...Object.keys(currVal)]);
    for (const key of keys) {
      if (entries.length >= maxEntries) return;
      const nextPath = path ? `${path}.${key}` : key;
      collectValueDiffEntries(
        prevVal[key],
        currVal[key],
        nextPath,
        entries,
        depth + 1,
        maxEntries,
      );
    }
    return;
  }

  entries.push({
    path: path || "value",
    previous: formatDiffValuePreview(prevVal),
    now: formatDiffValuePreview(currVal),
  });
}

function stripTransientNodeData(data: DiffNodeData | undefined): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (k !== "aiEditing") {
      result[k] = v;
    }
  }
  return result;
}

function stripUpdatedAt<T extends { updatedAt?: number }>(
  item: T,
): Omit<T, "updatedAt"> {
  const { updatedAt: _updatedAt, ...rest } = item;
  void _updatedAt;
  return rest;
}

function buildNodeDiffEntries(
  prevNode: WireSnapshotNode,
  currNode: { data?: DiffNodeData },
): AiCheckpointChangeEntry[] {
  const entries: AiCheckpointChangeEntry[] = [];
  collectValueDiffEntries(
    stripTransientNodeData(prevNode.data),
    stripTransientNodeData(currNode.data),
    "",
    entries,
    0,
    14,
  );
  return entries;
}

function formatEdgeLabel(edge: {
  edgeId: string;
  source?: string;
  target?: string;
  sourceHandle?: string;
  targetHandle?: string;
}): string {
  if (!edge.source || !edge.target) return edge.edgeId;
  const srcPart = edge.sourceHandle ? `${edge.source} (${edge.sourceHandle})` : edge.source;
  const tgtPart = edge.targetHandle ? `${edge.target} (${edge.targetHandle})` : edge.target;
  return `${srcPart} → ${tgtPart}`;
}

export function computeDetailedCanvasDiff(
  before: WireSnapshot,
  after: {
    nodes: Array<DiffSnapshotNodeInput>;
    edges: Array<{
      edgeId: string;
      source?: string;
      target?: string;
      sourceHandle?: string;
      targetHandle?: string;
    }>;
    endpoints: Array<DiffSnapshotEndpointInput>;
    events: Array<DiffSnapshotEventInput>;
    identityProviders: Array<DiffSnapshotIdentityProviderInput>;
    testCases: Array<DiffSnapshotTestCaseInput>;
    studioDocuments?: WireSnapshotStudioDocument[];
    studioNodes?: WireSnapshotStudioNode[];
    langgraphGraphs?: WireSnapshotLangGraphGraph[];
    langgraphTools?: WireSnapshotLangGraphTool[];
    langgraphAgents?: WireSnapshotLangGraphAgent[];
    langgraphResources?: WireSnapshotLangGraphResource[];
    langgraphSteps?: WireSnapshotLangGraphStep[];
    langgraphEdges?: WireSnapshotLangGraphEdge[];
  },
): {
  summary: AiCheckpointChangeSummary;
  changedNodes: AiCheckpointChangedNode[];
  changeDetails: AiCheckpointChangeDetail[];
  hasChanges: boolean;
} {
  const beforeNodesMap = new Map((before.nodes || []).map((n) => [n.nodeId, n]));
  const afterNodesMap = new Map((after.nodes || []).map((n) => [n.nodeId, n]));

  let nodesAdded = 0;
  let nodesModified = 0;
  let nodesDeleted = 0;
  const changedNodes: AiCheckpointChangedNode[] = [];
  const changeDetails: AiCheckpointChangeDetail[] = [];
  const changedNodeIds = new Set<string>();
  const MAX_DETAILS = 25;

  for (const [nodeId, currNode] of afterNodesMap) {
    const prevNode = beforeNodesMap.get(nodeId);
    if (!prevNode) {
      nodesAdded++;
      changedNodeIds.add(nodeId);
      const label = readNodeDisplayLabel(currNode);
      if (changedNodes.length < 25) {
        changedNodes.push({
          nodeId,
          label,
          type: currNode.type,
          action: "added",
        });
      }
      if (changeDetails.length < MAX_DETAILS) {
        changeDetails.push({
          kind: "node",
          targetId: nodeId,
          label,
          subType: currNode.type,
          action: "added",
          entries: [
            {
              path: "node",
              now: formatDiffValuePreview(currNode.data ?? { type: currNode.type }),
            },
          ],
        });
      }
    } else {
      const dataChanged =
        JSON.stringify(stripTransientNodeData(prevNode.data)) !==
        JSON.stringify(stripTransientNodeData(currNode.data));
      if (dataChanged) {
        nodesModified++;
        changedNodeIds.add(nodeId);
        const label = readNodeDisplayLabel(currNode);
        if (changedNodes.length < 25) {
          changedNodes.push({
            nodeId,
            label,
            type: currNode.type,
            action: "modified",
          });
        }
        if (changeDetails.length < MAX_DETAILS) {
          const entries = buildNodeDiffEntries(prevNode, currNode);
          if (entries.length > 0) {
            changeDetails.push({
              kind: "node",
              targetId: nodeId,
              label,
              subType: currNode.type,
              action: "modified",
              entries,
            });
          }
        }
      }
    }
  }

  for (const [nodeId, prevNode] of beforeNodesMap) {
    if (!afterNodesMap.has(nodeId)) {
      nodesDeleted++;
      changedNodeIds.add(nodeId);
      const label = readNodeDisplayLabel(prevNode);
      if (changedNodes.length < 25) {
        changedNodes.push({
          nodeId,
          label,
          type: prevNode.type,
          action: "deleted",
        });
      }
      if (changeDetails.length < MAX_DETAILS) {
        changeDetails.push({
          kind: "node",
          targetId: nodeId,
          label,
          subType: prevNode.type,
          action: "deleted",
          entries: [
            {
              path: "node",
              previous: formatDiffValuePreview(prevNode.data ?? { type: prevNode.type }),
            },
          ],
        });
      }
    }
  }

  const beforeEdgesMap = new Map((before.edges || []).map((e) => [e.edgeId, e]));
  const afterEdgesMap = new Map((after.edges || []).map((e) => [e.edgeId, e]));
  let edgesAdded = 0;
  let edgesDeleted = 0;
  for (const [eid, edge] of afterEdgesMap) {
    if (!beforeEdgesMap.has(eid)) {
      edgesAdded++;
      if (changeDetails.length < MAX_DETAILS) {
        const edgeLabel = formatEdgeLabel(edge);
        changeDetails.push({
          kind: "edge",
          targetId: eid,
          label: edgeLabel,
          action: "added",
          entries: [{ path: "edge", now: edgeLabel }],
        });
      }
    }
  }
  for (const [eid, edge] of beforeEdgesMap) {
    if (!afterEdgesMap.has(eid)) {
      edgesDeleted++;
      if (changeDetails.length < MAX_DETAILS) {
        const edgeLabel = formatEdgeLabel(edge);
        changeDetails.push({
          kind: "edge",
          targetId: eid,
          label: edgeLabel,
          action: "deleted",
          entries: [{ path: "edge", previous: edgeLabel }],
        });
      }
    }
  }

  const endpointsChanged = countRecordMapDiff(
    before.endpoints || [],
    after.endpoints || [],
    (ep) => `${ep.nodeId}::${ep.endpointId}`,
    (ep) => ep.data,
  );
  if (endpointsChanged > 0 && changeDetails.length < MAX_DETAILS) {
    const beforeEpMap = new Map(
      (before.endpoints || []).map((e) => [`${e.nodeId}::${e.endpointId}`, e]),
    );
    const afterEpMap = new Map(
      (after.endpoints || []).map((e) => [`${e.nodeId}::${e.endpointId}`, e]),
    );
    for (const [k, afterEp] of afterEpMap) {
      if (changeDetails.length >= MAX_DETAILS) break;
      const prevEp = beforeEpMap.get(k);
      const epRec: Record<string, unknown> = isPlainRecord(afterEp.data) ? afterEp.data : {};
      const epLabel =
        [epRec.type, epRec.name].filter((v) => typeof v === "string" && v).join(" ") ||
        afterEp.endpointId;
      if (!prevEp) {
        changeDetails.push({
          kind: "endpoint",
          targetId: afterEp.endpointId,
          label: epLabel,
          action: "added",
          entries: [{ path: "endpoint", now: formatDiffValuePreview(afterEp.data) }],
        });
      } else if (JSON.stringify(prevEp.data) !== JSON.stringify(afterEp.data)) {
        const entries: AiCheckpointChangeEntry[] = [];
        collectValueDiffEntries(prevEp.data, afterEp.data, "", entries, 0, 12);
        if (entries.length > 0) {
          changeDetails.push({
            kind: "endpoint",
            targetId: afterEp.endpointId,
            label: epLabel,
            action: "modified",
            entries,
          });
        }
      }
    }
    for (const [k, prevEp] of beforeEpMap) {
      if (changeDetails.length >= MAX_DETAILS) break;
      if (afterEpMap.has(k)) continue;
      const epRec: Record<string, unknown> = isPlainRecord(prevEp.data) ? prevEp.data : {};
      const epLabel =
        [epRec.type, epRec.name].filter((v) => typeof v === "string" && v).join(" ") ||
        prevEp.endpointId;
      changeDetails.push({
        kind: "endpoint",
        targetId: prevEp.endpointId,
        label: epLabel,
        action: "deleted",
        entries: [{ path: "endpoint", previous: formatDiffValuePreview(prevEp.data) }],
      });
    }
  }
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

  let studioChanged = 0;
  const studioTouchedNodeIds = new Set<string>();
  const shouldDiffStudioDocs =
    before.studioDocuments !== undefined || after.studioDocuments !== undefined;
  const shouldDiffStudioNodes =
    before.studioNodes !== undefined || after.studioNodes !== undefined;

  if (shouldDiffStudioDocs) {
    const beforeDocMap = new Map(
      (before.studioDocuments || []).map((d) => [d.nodeId, d]),
    );
    const afterDocMap = new Map(
      (after.studioDocuments || []).map((d) => [d.nodeId, d]),
    );

    for (const [docNodeId, currDoc] of afterDocMap) {
      const prevDoc = beforeDocMap.get(docNodeId);
      const currComp = stripUpdatedAt(currDoc);
      const prevComp = prevDoc ? stripUpdatedAt(prevDoc) : undefined;
      if (!prevComp) {
        studioChanged++;
        studioTouchedNodeIds.add(docNodeId);
        if (changeDetails.length < MAX_DETAILS) {
          const parentNode = afterNodesMap.get(docNodeId) ?? beforeNodesMap.get(docNodeId);
          changeDetails.push({
            kind: "studio",
            targetId: docNodeId,
            label: parentNode ? readNodeDisplayLabel(parentNode) : docNodeId,
            subType: currDoc.docType === "webapp" ? "theme/components" : "studioDoc",
            action: "added",
            entries: [{ path: "studioDoc", now: formatDiffValuePreview(currComp) }],
          });
        }
      } else if (JSON.stringify(prevComp) !== JSON.stringify(currComp)) {
        studioChanged++;
        studioTouchedNodeIds.add(docNodeId);
        if (changeDetails.length < MAX_DETAILS) {
          const entries: AiCheckpointChangeEntry[] = [];
          collectValueDiffEntries(prevComp, currComp, "", entries, 0, 12);
          if (entries.length > 0) {
            const parentNode = afterNodesMap.get(docNodeId) ?? beforeNodesMap.get(docNodeId);
            changeDetails.push({
              kind: "studio",
              targetId: docNodeId,
              label: parentNode ? readNodeDisplayLabel(parentNode) : docNodeId,
              subType: currDoc.docType === "webapp" ? "theme/components" : "studioDoc",
              action: "modified",
              entries,
            });
          }
        }
      }
    }

    for (const [docNodeId, prevDoc] of beforeDocMap) {
      if (afterDocMap.has(docNodeId)) continue;
      studioChanged++;
      studioTouchedNodeIds.add(docNodeId);
      if (changeDetails.length < MAX_DETAILS) {
        const parentNode = afterNodesMap.get(docNodeId) ?? beforeNodesMap.get(docNodeId);
        changeDetails.push({
          kind: "studio",
          targetId: docNodeId,
          label: parentNode ? readNodeDisplayLabel(parentNode) : docNodeId,
          subType: prevDoc.docType === "webapp" ? "theme/components" : "studioDoc",
          action: "deleted",
          entries: [
            { path: "studioDoc", previous: formatDiffValuePreview(stripUpdatedAt(prevDoc)) },
          ],
        });
      }
    }
  }

  if (shouldDiffStudioNodes) {
    const beforeStudioNodeMap = new Map(
      (before.studioNodes || []).map((sn) => [sn.nodeId, sn]),
    );
    const afterStudioNodeMap = new Map(
      (after.studioNodes || []).map((sn) => [sn.nodeId, sn]),
    );

    for (const [snId, currSn] of afterStudioNodeMap) {
      const prevSn = beforeStudioNodeMap.get(snId);
      const currComp = stripUpdatedAt(currSn);
      const prevComp = prevSn ? stripUpdatedAt(prevSn) : undefined;
      if (!prevComp) {
        studioChanged++;
        studioTouchedNodeIds.add(currSn.pageNodeId);
        if (changeDetails.length < MAX_DETAILS) {
          changeDetails.push({
            kind: "studio",
            targetId: snId,
            label: currSn.name || currSn.label || currSn.componentType || snId,
            subType: currSn.componentType || currSn.nodeType,
            action: "added",
            entries: [
              {
                path: "studioNode",
                now: formatDiffValuePreview({
                  name: currSn.name,
                  nodeType: currSn.nodeType,
                  componentType: currSn.componentType,
                  label: currSn.label,
                }),
              },
            ],
          });
        }
      } else if (JSON.stringify(prevComp) !== JSON.stringify(currComp)) {
        studioChanged++;
        studioTouchedNodeIds.add(currSn.pageNodeId);
        if (changeDetails.length < MAX_DETAILS) {
          const entries: AiCheckpointChangeEntry[] = [];
          collectValueDiffEntries(prevComp, currComp, "", entries, 0, 12);
          if (entries.length > 0) {
            changeDetails.push({
              kind: "studio",
              targetId: snId,
              label: currSn.name || currSn.label || currSn.componentType || snId,
              subType: currSn.componentType || currSn.nodeType,
              action: "modified",
              entries,
            });
          }
        }
      }
    }

    for (const [snId, prevSn] of beforeStudioNodeMap) {
      if (afterStudioNodeMap.has(snId)) continue;
      studioChanged++;
      studioTouchedNodeIds.add(prevSn.pageNodeId);
      if (changeDetails.length < MAX_DETAILS) {
        changeDetails.push({
          kind: "studio",
          targetId: snId,
          label: prevSn.name || prevSn.label || prevSn.componentType || snId,
          subType: prevSn.componentType || prevSn.nodeType,
          action: "deleted",
          entries: [
            {
              path: "studioNode",
              previous: formatDiffValuePreview({
                name: prevSn.name,
                nodeType: prevSn.nodeType,
                componentType: prevSn.componentType,
                label: prevSn.label,
              }),
            },
          ],
        });
      }
    }
  }

  // Diff normalized LangGraph Studio tables
  const diffLangGraphCollection = <
    T extends { nodeId: string; updatedAt?: number },
  >(
    beforeItems: readonly T[] | undefined,
    afterItems: readonly T[] | undefined,
    subType: string,
    getKey: (item: T) => string,
    getLabel: (item: T) => string,
  ) => {
    if (beforeItems === undefined && afterItems === undefined) return;
    const beforeMap = new Map((beforeItems ?? []).map((i) => [getKey(i), i]));
    const afterMap = new Map((afterItems ?? []).map((i) => [getKey(i), i]));

    for (const [key, curr] of afterMap) {
      const prev = beforeMap.get(key);
      const currComp = stripUpdatedAt(curr);
      const prevComp = prev ? stripUpdatedAt(prev) : undefined;
      if (!prevComp) {
        studioChanged++;
        studioTouchedNodeIds.add(curr.nodeId);
        if (changeDetails.length < MAX_DETAILS) {
          changeDetails.push({
            kind: "studio",
            targetId: key,
            label: getLabel(curr),
            subType,
            action: "added",
            entries: [
              { path: subType, now: formatDiffValuePreview(currComp) },
            ],
          });
        }
      } else if (JSON.stringify(prevComp) !== JSON.stringify(currComp)) {
        studioChanged++;
        studioTouchedNodeIds.add(curr.nodeId);
        if (changeDetails.length < MAX_DETAILS) {
          const entries: AiCheckpointChangeEntry[] = [];
          collectValueDiffEntries(prevComp, currComp, "", entries, 0, 12);
          if (entries.length > 0) {
            changeDetails.push({
              kind: "studio",
              targetId: key,
              label: getLabel(curr),
              subType,
              action: "modified",
              entries,
            });
          }
        }
      }
    }

    for (const [key, prev] of beforeMap) {
      if (afterMap.has(key)) continue;
      studioChanged++;
      studioTouchedNodeIds.add(prev.nodeId);
      if (changeDetails.length < MAX_DETAILS) {
        changeDetails.push({
          kind: "studio",
          targetId: key,
          label: getLabel(prev),
          subType,
          action: "deleted",
          entries: [
            {
              path: subType,
              previous: formatDiffValuePreview(stripUpdatedAt(prev)),
            },
          ],
        });
      }
    }
  };

  diffLangGraphCollection(
    before.langgraphGraphs,
    after.langgraphGraphs,
    "langgraphGraph",
    (g) => g.nodeId,
    (g) => {
      const parent = afterNodesMap.get(g.nodeId) ?? beforeNodesMap.get(g.nodeId);
      return parent ? readNodeDisplayLabel(parent) : g.nodeId;
    },
  );
  diffLangGraphCollection(
    before.langgraphTools,
    after.langgraphTools,
    "langgraphTool",
    (t) => `${t.nodeId}::${t.toolId}`,
    (t) => t.name || t.label || t.toolId,
  );
  diffLangGraphCollection(
    before.langgraphAgents,
    after.langgraphAgents,
    "langgraphAgent",
    (a) => `${a.nodeId}::${a.agentId}`,
    (a) => a.name || a.agentId,
  );
  diffLangGraphCollection(
    before.langgraphResources,
    after.langgraphResources,
    "langgraphResource",
    (r) => `${r.nodeId}::${r.kind}::${r.resourceId}`,
    (r) => r.label || r.resourceId,
  );
  diffLangGraphCollection(
    before.langgraphSteps,
    after.langgraphSteps,
    "langgraphStep",
    (s) => `${s.nodeId}::${s.stepId}`,
    (s) => s.name || s.stepId,
  );
  diffLangGraphCollection(
    before.langgraphEdges,
    after.langgraphEdges,
    "langgraphEdge",
    (e) => `${e.nodeId}::${e.edgeId}`,
    (e) => `${e.source} → ${e.targets.map((t) => t.id).join("|")}`,
  );

  // Also surface parent nodes whose sub-records (endpoints/events/idps/studio) changed when the node doc itself didn't
  const subRecordTouchedNodeIds = new Set<string>(studioTouchedNodeIds);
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
    ...(studioChanged > 0 ? { studioChanged } : {}),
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
    testCasesChanged > 0 ||
    studioChanged > 0;

  return { summary, changedNodes, changeDetails, hasChanges };
}

/**
 * Increments `projects.canvasRevision` (monotonic revision counter) on any canvas mutation
 * so readers/agents can detect manual UI edits or tool writes in O(1) without refetching all elements.
 */
export async function bumpCanvasRevision(
  ctx: MutationCtx,
  projectId: Id<"projects">,
): Promise<number> {
  const project = await ctx.db.get(projectId);
  if (!project) return 0;
  const nextRevision = (project.canvasRevision ?? 0) + 1;
  await ctx.db.patch(projectId, {
    canvasRevision: nextRevision,
    updatedAt: Date.now(),
  });
  return nextRevision;
}

export async function saveAutoSafetyVersion(
  ctx: MutationCtx,
  params: {
    projectId: Id<"projects">;
    identity: {
      subject: string;
      name?: string;
      nickname?: string;
      email?: string;
      pictureUrl?: string;
    };
    title: string;
    description: string;
    currentSnapshot: Awaited<ReturnType<typeof collectCanvasSnapshot>>;
    deletedNodesCount: number;
    deletedEdgesCount: number;
  },
): Promise<number> {
  const latestVersion = await ctx.db
    .query("project_versions")
    .withIndex("by_project", (q) => q.eq("projectId", params.projectId))
    .order("desc")
    .first();
  const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1;
  const authorId = params.identity.subject;
  const authorName =
    params.identity.name ??
    params.identity.nickname ??
    params.identity.email ??
    "Collaborator";
  const authorAvatar = params.identity.pictureUrl;

  await ctx.db.insert("project_versions", {
    projectId: params.projectId,
    versionNumber: nextVersionNumber,
    title: params.title,
    description: params.description,
    authorId,
    authorName,
    authorAvatar,
    snapshotJson: JSON.stringify(params.currentSnapshot),
    changeSummary: {
      nodesAdded: params.currentSnapshot.nodes.length,
      nodesModified: 0,
      nodesDeleted: params.deletedNodesCount,
      edgesAdded: params.currentSnapshot.edges.length,
      edgesDeleted: params.deletedEdgesCount,
    },
    isAutoSave: true,
    createdAt: Date.now(),
  });

  return nextVersionNumber;
}
