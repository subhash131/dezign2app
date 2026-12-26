import {
  getNodePipelineValidationIssues,
  type BackendEdgeType,
  type BackendNodeData,
  type BackendNodeType,
  type CanvasElements,
  type EdgeData,
  type RawEndpointRecord,
  type RawEventRecord,
  type RawTestCaseRecord,
} from "@workspace/canvas";
import { buildGraph } from "../../graph/engine/builder";
import { resolveHandleLabel } from "../../graph/engine/formatters";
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
  /** Optional associated neighbor nodes used only for edge connectivity/label resolution without expanding them into the node list. */
  connectedNodes?: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  /** Optional incident edges used only for connectivity resolution without expanding the displayed edge list. */
  connectedEdges?: ReadonlyArray<{
    source?: string;
    target?: string;
  }>;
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
 * Rich lossless GraphView + SchemaView snapshot serializer for LangGraph planning,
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
  const includeToon = options?.includeToon === true;
  const omitDisconnectedDiagnostics = Boolean(options?.omitDisconnectedDiagnostics);
  const lines: string[] = [];
  const detectedErrors: string[] = [];
  const rawNodes = elements?.nodes || [];
  const rawEdges = elements?.edges || [];
  const allKnownEdges: ReadonlyArray<{ source?: string; target?: string }> =
    options?.connectedEdges?.length ? [...rawEdges, ...options.connectedEdges] : rawEdges;
  const endpoints = elements?.endpoints || [];
  const events = elements?.events || [];

  const seenKnownNodeIds = new Set<string>();
  const allKnownNodes: Array<{
    id?: string;
    nodeId?: string;
    type?: string;
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }> = [];
  for (const n of [...rawNodes, ...(options?.connectedNodes ?? [])]) {
    const knownId = n.nodeId || n.id || "";
    if (!knownId || seenKnownNodeIds.has(knownId)) continue;
    seenKnownNodeIds.add(knownId);
    allKnownNodes.push(n);
  }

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
      !isTopology && rawNode.position
        ? ` (${Math.round(rawNode.position.x)}, ${Math.round(rawNode.position.y)})`
        : "";

    lines.push(
      isTopology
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
      endpoints,
      events,
      lines,
      detectedErrors,
    });

    if (
      !omitDisconnectedDiagnostics &&
      type !== "service" &&
      type !== "serverless" &&
      type !== "api_gateway"
    ) {
      const uiFormatNodes = rawNodes.map((n) => ({
        id: n.nodeId || n.id || "unknown",
        type: n.type,
        position: n.position,
        data: n.data || {},
      }));
      const nodeIssues = getNodePipelineValidationIssues(
        nid,
        uiFormatNodes,
        rawEdges,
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
  }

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
        : `- [${eid}] \`${e.source}\` (${srcLbl}) --[\`${e.type || "connection"}\`]--> \`${e.target}\` (${tgtLbl})`,
    );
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
