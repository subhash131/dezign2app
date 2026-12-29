import {
  getNodePipelineValidationIssues,
  getWebPageActionOutHandle,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type CanvasElements,
  type CanvasGraph,
  type EdgeData,
  type PageSection,
  type RawEndpointRecord,
  type RawEventRecord,
  type RawTestCaseRecord,
  type ValidationEdgeLike,
} from "@workspace/canvas";
import { buildGraph } from "../../graph/engine/builder";
import { resolveHandleLabel } from "../../graph/engine/formatters";
import { hydrateEntityDbOperationsForValidation } from "../tools/dbOperationBindings";
import { encodeToon } from "../toon";
import { formatCanvasNodeDetails } from "./canvasNodeFormatting";
import type {
  CanvasNodeDataRecord,
  CanvasSnapshotElements,
  FetchedCanvasElements,
} from "./canvasSnapshot";

export interface FormatCanvasStateOptions {
  detail?: "full" | "topology";
  includeToon?: boolean;
  /** How connections are formatted: 'flat' (legacy `### EXISTING CONNECTIONS`) or 'grouped' (node-scoped `in:`/`out:` with labels + IDs). */
  connectionFormat?: "flat" | "grouped";
  /** When set, only primary nodes expand into node blocks; remaining nodes serve only for inline neighbor labels/IDs. */
  primaryNodeIds?: ReadonlySet<string>;
  /** Filter displayed connections by direction relative to nodes (default 'both'). */
  edgeDirection?: "in" | "out" | "both";
  /** Include edge IDs (`[edge-...]`) on connection lines (default true in flat mode, false in grouped mode). */
  includeEdgeIds?: boolean;
  /** Include `(x, y)` coordinates on node headers (default true in flat non-topology mode, false in grouped/topology modes). */
  includePositions?: boolean;
  /** Include deterministic derived handles (`events-<actId>`, `section-state-in-...`, `sourceNodeId` on WebApp zones). */
  includeDeterministicHandles?: boolean;
  /** Group homogeneous bulk edges (e.g. `database-connection`, `type-reference`) onto a single line per node & type. */
  collapseBulkEdges?: boolean;
  /** Include raw Auth `tableMappings` UUID blobs and duplicate `data:` JSON on transformers (default true in flat mode, false in grouped mode). */
  includeInternalMappings?: boolean;
  /** Collapse auto-synthesized CRUD column lists into operation names only (default false in flat mode, true in grouped mode). */
  collapseCrudOps?: boolean;
  /** Optional associated neighbor nodes used only for edge connectivity/label resolution without expanding them into the node list. */
  connectedNodes?: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    position?: { x: number; y: number };
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  /** Optional incident edges used only for connectivity resolution without expanding the displayed edge list. */
  connectedEdges?: ReadonlyArray<ValidationEdgeLike>;
  /** Optional full-canvas nodes used strictly for pipeline/step validation without expanding displayed nodes or connections. */
  validationNodes?: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    position?: { x: number; y: number };
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  /** Optional full-canvas edges used strictly for pipeline/step validation without expanding displayed edges or connections. */
  validationEdges?: ReadonlyArray<ValidationEdgeLike>;
  /** Suppress false-positive disconnection errors when formatting a partial subgraph whose edges were omitted. */
  omitDisconnectedDiagnostics?: boolean;
}

export function formatSnapshotCanvasState(
  snapshot: FetchedCanvasElements,
  options?: FormatCanvasStateOptions,
): string {
  return formatCanvasState(
    {
      nodes: snapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        nodeId: n.nodeId,
        type: n.type,
        data: n.data,
        position: n.position,
      })),
      edges: snapshot.rawEdges.map((e) => ({
        id: e.edgeId,
        edgeId: e.edgeId,
        source: e.source,
        target: e.target,
        type: e.type,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      })),
      endpoints: snapshot.endpoints,
      events: snapshot.events,
      identityProviders: snapshot.identityProviders,
      testCases: snapshot.testCases,
    },
    options,
  );
}

export function formatSnapshotTopologyState(snapshot: FetchedCanvasElements): string {
  return formatSnapshotCanvasState(snapshot, {
    detail: "topology",
    includeToon: false,
    connectionFormat: "grouped",
    collapseBulkEdges: true,
    includeEdgeIds: false,
    includePositions: false,
    includeDeterministicHandles: false,
    includeInternalMappings: false,
  });
}

/**
 * Strips redundant raw JSON / compiled code / TOON dumps from an already-formatted
 * canvas text string when no structured snapshot is available (e.g. unit tests).
 */
export function compactCanvasTextToTopology(rawCanvasText: string): string {
  if (!rawCanvasText) return "";
  return rawCanvasText
    .replace(/\n*### FULL CANVAS DATA \(TOON\)[\s\S]*$/m, "")
    .replace(/\n  compiledCode:\n```[\s\S]*?\n```/g, "")
    .replace(/\n  data: \{[^\n]*\}/g, "")
    .trim();
}

const TRANSIENT_UI_KEYS = new Set([
  "selected",
  "dragging",
  "measured",
  "positionAbsolute",
  "resizing",
  "hidden",
]);

function resolveSectionContextForHandle(
  node: { type?: string; data?: CanvasNodeDataRecord | Record<string, unknown> } | undefined,
  handleId: string | null | undefined,
): string | null {
  if (!node || !handleId || node.type !== "webPage") return null;
  const sections = Array.isArray(node.data?.sections)
    ? (node.data.sections as PageSection[])
    : [];
  for (const sec of sections) {
    if (
      handleId.startsWith(`section-state-in-${sec.id}-`) ||
      handleId.startsWith(`section-hook-in:${sec.id}:`)
    ) {
      return `section "${sec.name || sec.id}"`;
    }
    for (const act of sec.actions || []) {
      if (
        handleId === getWebPageActionOutHandle(act.id) ||
        handleId.startsWith(`events-in-${act.id}`)
      ) {
        return `section "${sec.name || sec.id}" / action "${act.name}"`;
      }
    }
  }
  return null;
}

function isBoilerplateHandlePair(
  edgeType: string,
  srcLbl: string,
  tgtLbl: string,
): boolean {
  if (
    edgeType === "database-connection" &&
    (srcLbl === "database-source" || srcLbl === "default") &&
    (tgtLbl === "database-entity-target" || tgtLbl === "default")
  ) {
    return true;
  }
  if (
    edgeType === "type-reference" &&
    srcLbl === "default" &&
    (tgtLbl === "types-in" || tgtLbl === "default")
  ) {
    return true;
  }
  return srcLbl === "default" && tgtLbl === "default";
}

function resolveNodeDisplayMeta(
  nodeId: string,
  knownNodeById: ReadonlyMap<
    string,
    { id?: string; nodeId?: string; type?: string; data?: CanvasNodeDataRecord | Record<string, unknown> }
  >,
): { label: string; type: string } {
  const n = knownNodeById.get(nodeId);
  const data = n?.data as Record<string, unknown> | undefined;
  const label = String(data?.route || data?.label || nodeId);
  const type = String(n?.type || "node");
  return { label, type };
}

function appendGroupedConnectionsForNode(params: {
  nid: string;
  nodeType: string;
  displayedNodesCount: number;
  displayedNodeIds: ReadonlySet<string>;
  rawEdges: NonNullable<CanvasSnapshotElements["edges"]>;
  allKnownEdges: ReadonlyArray<{
    source?: string;
    target?: string;
    type?: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>;
  knownNodeById: ReadonlyMap<
    string,
    { id?: string; nodeId?: string; type?: string; data?: CanvasNodeDataRecord | Record<string, unknown> }
  >;
  uniqueLabelCounts: ReadonlyMap<string, number>;
  graph: CanvasGraph;
  graphElements: CanvasElements;
  edgeDirection: "in" | "out" | "both";
  isTargetedFocus: boolean;
  includeEdgeIds: boolean;
  collapseBulkEdges: boolean;
  lines: string[];
}): void {
  const {
    nid,
    nodeType,
    displayedNodesCount,
    displayedNodeIds,
    rawEdges,
    allKnownEdges,
    knownNodeById,
    uniqueLabelCounts,
    graph,
    graphElements,
    edgeDirection,
    isTargetedFocus,
    includeEdgeIds,
    collapseBulkEdges,
    lines,
  } = params;

  const formatPeerRef = (peerId: string, edgeId: string, omitTypeTag: boolean): string => {
    const meta = resolveNodeDisplayMeta(peerId, knownNodeById);
    const inDisplayed = displayedNodeIds.has(peerId);
    const isUnique = (uniqueLabelCounts.get(`${meta.type}||${meta.label}`) ?? 0) === 1;
    const needsId = !inDisplayed || displayedNodesCount <= 3 || !isUnique;
    const typePrefix = omitTypeTag ? "" : `[${meta.type}] `;
    const idSuffix = needsId ? ` (\`${peerId}\`)` : "";
    const edgeSuffix = includeEdgeIds && edgeId ? ` {edge:${edgeId}}` : "";
    return `${typePrefix}"${meta.label}"${idSuffix}${edgeSuffix}`;
  };

  const emitDirectionGroups = (
    dirLabel: "in" | "out",
    edges: NonNullable<CanvasSnapshotElements["edges"]>,
  ) => {
    if (edges.length === 0) return;

    type GroupEntry = {
      edgeType: string;
      handleSummary: string;
      items: Array<{ peerId: string; peerType: string; edgeId: string }>;
    };
    const groups = new Map<string, GroupEntry>();

    for (const e of edges) {
      const edgeType = e.type || "connection";
      const srcId = e.source || "";
      const tgtId = e.target || "";
      const peerId = dirLabel === "out" ? tgtId : srcId;
      const peerMeta = resolveNodeDisplayMeta(peerId, knownNodeById);
      const srcGraphNode = graph.nodes.get(srcId);
      const tgtGraphNode = graph.nodes.get(tgtId);
      const srcRaw = knownNodeById.get(srcId);
      const tgtRaw = knownNodeById.get(tgtId);
      const srcLbl =
        resolveSectionContextForHandle(srcRaw, e.sourceHandle) ||
        resolveHandleLabel(srcGraphNode, e.sourceHandle, graphElements) ||
        e.sourceHandle ||
        "default";
      const tgtLbl =
        resolveSectionContextForHandle(tgtRaw, e.targetHandle) ||
        resolveHandleLabel(tgtGraphNode, e.targetHandle, graphElements) ||
        e.targetHandle ||
        "default";
      const handleSummary = isBoilerplateHandlePair(edgeType, srcLbl, tgtLbl)
        ? ""
        : `${srcLbl} -> ${tgtLbl}`;

      const key =
        collapseBulkEdges &&
        (edgeType === "database-connection" || edgeType === "type-reference") &&
        !handleSummary
          ? `${edgeType}||`
          : `${edgeType}||${handleSummary}`;

      let group = groups.get(key);
      if (!group) {
        group = { edgeType, handleSummary, items: [] };
        groups.set(key, group);
      }
      group.items.push({
        peerId,
        peerType: peerMeta.type,
        edgeId: e.edgeId || e.id || "",
      });
    }

    for (const group of groups.values()) {
      const allSameType =
        group.items.length > 2 &&
        group.items.every((item) => item.peerType === group.items[0]!.peerType);
      const omitTypeTag =
        allSameType &&
        (group.edgeType === "database-connection" || group.edgeType === "type-reference");
      const peerStr = group.items
        .map((item) => formatPeerRef(item.peerId, item.edgeId, omitTypeTag))
        .join(", ");
      const countBadge = group.items.length > 3 ? ` (${group.items.length})` : "";
      const handlePart = group.handleSummary ? ` (${group.handleSummary})` : "";
      lines.push(`  ${dirLabel}[${group.edgeType}]${handlePart}${countBadge}: ${peerStr}`);
    }
  };

  if (edgeDirection === "in" || edgeDirection === "both") {
    const incoming = rawEdges.filter((e) => {
      if (e.target !== nid) return false;
      if (edgeDirection === "in" || isTargetedFocus) return true;
      if (
        collapseBulkEdges &&
        e.type === "type-reference" &&
        nodeType === "types" &&
        displayedNodeIds.has(e.source || "")
      ) {
        return true;
      }
      return !displayedNodeIds.has(e.source || "");
    });
    emitDirectionGroups("in", incoming);
  }

  if (edgeDirection === "out" || edgeDirection === "both") {
    const outgoing = rawEdges.filter((e) => {
      if (e.source !== nid) return false;
      if (
        !isTargetedFocus &&
        edgeDirection === "both" &&
        collapseBulkEdges &&
        e.type === "type-reference" &&
        displayedNodeIds.has(e.target || "") &&
        knownNodeById.get(e.target || "")?.type === "types"
      ) {
        return false;
      }
      return true;
    });
    emitDirectionGroups("out", outgoing);
  }

  // When inspecting a WebPage whose parent WebApp is only a neighbor, surface any
  // WebApp->Auth/Payments/Email integration edge inline so auth status stays clear.
  if (nodeType === "webPage") {
    const parentAppIds = new Set<string>();
    for (const e of allKnownEdges) {
      if (e.source !== nid && e.target !== nid) continue;
      const otherId = e.source === nid ? e.target || "" : e.source || "";
      if (!otherId || displayedNodeIds.has(otherId)) continue;
      if (knownNodeById.get(otherId)?.type === "webApp") {
        parentAppIds.add(otherId);
      }
    }
    const integrationTypes = new Set(["auth", "payments", "email", "identity_provider"]);
    const seenIntegrations = new Set<string>();
    for (const appId of parentAppIds) {
      const appMeta = resolveNodeDisplayMeta(appId, knownNodeById);
      for (const e of allKnownEdges) {
        if (e.source !== appId && e.target !== appId) continue;
        const otherId = e.source === appId ? e.target || "" : e.source || "";
        if (!otherId || displayedNodeIds.has(otherId)) continue;
        const otherMeta = resolveNodeDisplayMeta(otherId, knownNodeById);
        if (!integrationTypes.has(otherMeta.type)) continue;
        const srcMeta = resolveNodeDisplayMeta(e.source || "", knownNodeById);
        const tgtMeta = resolveNodeDisplayMeta(e.target || "", knownNodeById);
        const srcH = e.sourceHandle || "default";
        const tgtH = e.targetHandle || "default";
        const dedupeKey = `${appId}||${otherId}||${srcH}||${tgtH}`;
        if (seenIntegrations.has(dedupeKey)) continue;
        seenIntegrations.add(dedupeKey);
        lines.push(
          `  webAppIntegration: [${otherMeta.type}] "${otherMeta.label}" (\`${otherId}\`) via "${appMeta.label}" (\`${srcMeta.label}\` ${srcH} -> \`${tgtMeta.label}\` ${tgtH})`,
        );
      }
    }
  }
}

function stripTransientUiFields<T extends object>(record: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!TRANSIENT_UI_KEYS.has(key)) {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Rich lossless ArchitectureView + SchemaView snapshot serializer for LangGraph planning,
 * surgical multi-turn edits, and reflection verification.
 */
export function formatCanvasState(
  elements: CanvasSnapshotElements | null | undefined,
  options?: FormatCanvasStateOptions,
): string {
  const testCases = elements?.testCases || [];
  if (!elements?.nodes?.length && testCases.length === 0) {
    return "The canvas is currently EMPTY (0 nodes, 0 edges).";
  }

  const isTopology = options?.detail === "topology";
  const isFullDetail = options?.detail === "full";
  const isGrouped = options?.connectionFormat === "grouped";
  const includeToon = options?.includeToon === true;
  const omitDisconnectedDiagnostics = Boolean(options?.omitDisconnectedDiagnostics);
  const edgeDirection = options?.edgeDirection ?? "both";
  const includeEdgeIds = options?.includeEdgeIds ?? !isGrouped;
  const includePositions = options?.includePositions ?? (!isTopology && !isGrouped);
  const includeDeterministicHandles = options?.includeDeterministicHandles ?? !isGrouped;
  const includeInternalMappings = options?.includeInternalMappings ?? !isTopology;
  const collapseCrudOps = options?.collapseCrudOps ?? isTopology;
  const collapseBulkEdges = options?.collapseBulkEdges ?? isGrouped;
  const lines: string[] = [];
  const detectedErrors: string[] = [];
  const allRawNodes = elements?.nodes || [];
  const primaryIdSet =
    options?.primaryNodeIds && options.primaryNodeIds.size > 0
      ? options.primaryNodeIds
      : null;
  const rawNodes = primaryIdSet
    ? allRawNodes.filter((n) => primaryIdSet.has(n.nodeId || n.id || ""))
    : allRawNodes;
  const implicitNeighborNodes = primaryIdSet
    ? allRawNodes.filter((n) => !primaryIdSet.has(n.nodeId || n.id || ""))
    : [];
  const rawEdges = elements?.edges || [];
  const allKnownEdges: ReadonlyArray<ValidationEdgeLike> = options?.connectedEdges?.length
    ? [...rawEdges, ...options.connectedEdges]
    : rawEdges;
  const endpoints = elements?.endpoints || [];
  const events = elements?.events || [];

  const seenKnownNodeIds = new Set<string>();
  const allKnownNodes: Array<{
    id?: string;
    nodeId?: string;
    type?: string;
    position?: { x: number; y: number };
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }> = [];
  for (const n of [
    ...rawNodes,
    ...implicitNeighborNodes,
    ...(options?.connectedNodes ?? []),
  ]) {
    const knownId = n.nodeId || n.id || "";
    if (!knownId || seenKnownNodeIds.has(knownId)) continue;
    seenKnownNodeIds.add(knownId);
    allKnownNodes.push(n);
  }

  const seenValidationNodeIds = new Set<string>();
  const validationNodePool: Array<{
    id: string;
    type?: string;
    position: { x: number; y: number };
    data: Record<string, unknown>;
  }> = [];
  for (const n of [...allKnownNodes, ...(options?.validationNodes ?? [])]) {
    const vid = n.nodeId || n.id || "";
    if (!vid || seenValidationNodeIds.has(vid)) continue;
    seenValidationNodeIds.add(vid);
    validationNodePool.push({
      id: vid,
      type: n.type,
      position: n.position ?? { x: 0, y: 0 },
      data: (n.data || {}) as Record<string, unknown>,
    });
  }
  const validationNodes = hydrateEntityDbOperationsForValidation(validationNodePool);

  const seenValidationEdgeKeys = new Set<string>();
  const validationEdges: ValidationEdgeLike[] = [];
  for (const e of [...allKnownEdges, ...(options?.validationEdges ?? [])]) {
    const key =
      e.edgeId ||
      e.id ||
      `${e.source ?? ""}->${e.target ?? ""}:${e.sourceHandle ?? ""}:${e.targetHandle ?? ""}:${e.type ?? ""}`;
    if (seenValidationEdgeKeys.has(key)) continue;
    seenValidationEdgeKeys.add(key);
    validationEdges.push({
      id: e.edgeId || e.id,
      edgeId: e.edgeId,
      source: e.source ?? "",
      target: e.target ?? "",
      type: e.type,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    });
  }

  const knownNodeById = new Map(
    allKnownNodes.map((n) => [n.nodeId || n.id || "", n]),
  );
  const displayedNodeIds = new Set(
    rawNodes.map((n) => n.nodeId || n.id || "").filter(Boolean),
  );
  const uniqueLabelCounts = new Map<string, number>();
  for (const n of rawNodes) {
    const nid = n.nodeId || n.id || "";
    const meta = resolveNodeDisplayMeta(nid, knownNodeById);
    const key = `${meta.type}||${meta.label}`;
    uniqueLabelCounts.set(key, (uniqueLabelCounts.get(key) ?? 0) + 1);
  }
  const isTargetedFocus = Boolean(primaryIdSet) || rawNodes.length <= 2;

  const graphElements: CanvasElements = {
    nodes: allKnownNodes.map((n) => ({
      id: n.id,
      nodeId: n.nodeId,
      type: n.type as BackendNodeType | undefined,
      data: n.data as BackendNodeData | undefined,
    })),
    edges: rawEdges.map((e) => ({
      id: e.id,
      edgeId: e.edgeId,
      source: e.source ?? "",
      target: e.target ?? "",
      type: e.type as BackendEdgeType | undefined,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      data: e.data as EdgeData | undefined,
    })),
    endpoints: endpoints as RawEndpointRecord[],
    events: events as RawEventRecord[],
    testCases: testCases as RawTestCaseRecord[],
  };
  const graph = buildGraph(graphElements);

  lines.push(`### EXISTING CANVAS NODES (${rawNodes.length})`);
  for (const rawNode of rawNodes) {
    const nid = rawNode.nodeId || rawNode.id || "unknown";
    const type = rawNode.type || "unknown";
    const data = (rawNode.data || {}) as CanvasNodeDataRecord;
    const label = data.label || nid;
    const pos =
      includePositions && rawNode.position
        ? ` (${Math.round(rawNode.position.x)}, ${Math.round(rawNode.position.y)})`
        : "";

    lines.push(
      isTopology && !isGrouped
        ? `- **${label}** [id: \`${nid}\`, type: \`${type}\`]`
        : `\n- **${label}** [id: \`${nid}\`, type: \`${type}\`]${pos}`,
    );
    if (!isTopology && data.description) lines.push(`  desc: ${data.description}`);

    formatCanvasNodeDetails({
      nid,
      type,
      label,
      data,
      position: rawNode.position,
      isTopology,
      isFullDetail,
      omitDisconnectedDiagnostics,
      rawNodes,
      rawEdges,
      allKnownNodes,
      allKnownEdges,
      validationNodes,
      validationEdges,
      endpoints,
      events,
      lines,
      detectedErrors,
      includeDeterministicHandles,
      includeInternalMappings,
      collapseCrudOps,
    });

    if (
      !omitDisconnectedDiagnostics &&
      type !== "service" &&
      type !== "serverless" &&
      type !== "api_gateway"
    ) {
      const nodeIssues = getNodePipelineValidationIssues(
        nid,
        validationNodes,
        validationEdges,
        endpoints,
        events,
      );
      if (nodeIssues.length > 0) {
        for (const msg of nodeIssues) {
          detectedErrors.push(`**${label}** (nodeId=\`${nid}\`, type=\`${type}\`): ${msg}`);
        }
        if (!isTopology) {
          lines.push(`  nodeErrors: [${nodeIssues.join(" | ")}]`);
        }
      }
    }

    if (isGrouped) {
      appendGroupedConnectionsForNode({
        nid,
        nodeType: type,
        displayedNodesCount: rawNodes.length,
        displayedNodeIds,
        rawEdges,
        allKnownEdges,
        knownNodeById,
        uniqueLabelCounts,
        graph,
        graphElements,
        edgeDirection,
        isTargetedFocus,
        includeEdgeIds,
        collapseBulkEdges,
        lines,
      });
    }
  }

  if (!isGrouped) {
    lines.push(`\n### EXISTING CONNECTIONS (${rawEdges.length})`);
    for (const e of rawEdges) {
      const eid = e.edgeId || e.id || "";
      const srcNode = graph.nodes.get(e.source || "");
      const tgtNode = graph.nodes.get(e.target || "");
      const srcLbl =
        resolveHandleLabel(srcNode, e.sourceHandle, graphElements) || e.sourceHandle || "default";
      const tgtLbl =
        resolveHandleLabel(tgtNode, e.targetHandle, graphElements) || e.targetHandle || "default";
      lines.push(
        isTopology
          ? `- \`${e.source}\` (${srcLbl}) --> \`${e.target}\` (${tgtLbl})`
          : `- ${includeEdgeIds ? `[${eid}] ` : ""}\`${e.source}\` (${srcLbl}) --[\`${e.type || "connection"}\`]--> \`${e.target}\` (${tgtLbl})`,
      );
    }
  }

  if (testCases.length > 0) {
    lines.push(`\n### TEST CASES (${testCases.length})`);
    for (const tc of testCases) {
      const tcName = tc.name || tc.label || tc.id;
      const metaParts = [
        `id="${tc.id}"`,
        tc.targetNodeId ? `targetNodeId="${tc.targetNodeId}"` : "",
        tc.targetRouteId ? `targetRouteId="${tc.targetRouteId}"` : "",
        tc.targetEventId ? `targetEventId="${tc.targetEventId}"` : "",
        tc.expectedStatus !== undefined ? `expectedStatus=${tc.expectedStatus}` : "",
      ].filter(Boolean);
      lines.push(`- **${tcName}** (${metaParts.join(", ")})`);
      if (!isTopology) {
        if (tc.request && Object.keys(tc.request).length > 0) {
          lines.push(`  request: ${JSON.stringify(tc.request)}`);
        }
        if (tc.initialState && Object.keys(tc.initialState).length > 0) {
          lines.push(`  initialState: ${JSON.stringify(tc.initialState)}`);
        }
        if (tc.expectedBody !== undefined) {
          lines.push(`  expectedBody: ${JSON.stringify(tc.expectedBody)}`);
        }
        if (tc.expectedState && Object.keys(tc.expectedState).length > 0) {
          lines.push(`  expectedState: ${JSON.stringify(tc.expectedState)}`);
        }
        if (tc.expectedPath && tc.expectedPath.length > 0) {
          lines.push(`  expectedPath: [${tc.expectedPath.join(" -> ")}]`);
        }
        if (tc.lastError) {
          lines.push(`  lastError: ${tc.lastError}`);
        }
      }
      if (tc.lastError) {
        detectedErrors.push(
          `TestCase "${tcName}" (id=\`${tc.id}\`${tc.targetNodeId ? `, targetNodeId=\`${tc.targetNodeId}\`` : ""}): ${tc.lastError}`,
        );
      }
    }
  }

  if (detectedErrors.length > 0) {
    lines.unshift(
      `### DETECTED PIPELINE / STEP ERRORS (${detectedErrors.length})\n${detectedErrors
        .map((err) => `- ${err}`)
        .join("\n")}\n`,
    );
  }

  if (includeToon) {
    const fullCanvasPayload: Record<string, unknown> = {};
    if (rawNodes.length > 0) {
      fullCanvasPayload.nodes = rawNodes.map((n) => stripTransientUiFields(n));
    }
    if (rawEdges.length > 0) {
      fullCanvasPayload.edges = rawEdges.map((e) => stripTransientUiFields(e));
    }
    if (endpoints.length > 0) {
      fullCanvasPayload.endpoints = endpoints;
    }
    if (events.length > 0) {
      fullCanvasPayload.events = events;
    }
    const identityProviders = elements?.identityProviders || [];
    if (identityProviders.length > 0) {
      fullCanvasPayload.identityProviders = identityProviders;
    }
    if (testCases.length > 0) {
      fullCanvasPayload.testCases = testCases;
    }
    if (Object.keys(fullCanvasPayload).length > 0) {
      lines.push(
        `\n### FULL CANVAS DATA (TOON)\n\`\`\`toon\n${encodeToon(fullCanvasPayload)}\n\`\`\``,
      );
    }
  }

  return lines.join("\n");
}
