import type {
  CanvasGraph,
  CanvasElements,
  GraphNode,
  NodeId,
  EndpointSummary,
  TestCaseSummary,
} from "@workspace/canvas";
import {
  formatGroupedGraphConnections,
  formatNodeDataLines,
} from "./formatters";

const ARCH_ENDPOINT_HANDLED_KEYS = new Set([
  "id",
  "nodeId",
  "name",
  "type",
  "summary",
  "businessLogic",
  "requiredRoles",
  "pathParams",
  "queryParams",
  "headers",
  "requestBody",
  "responseBody",
  "responseFields",
  "pipelineSteps",
  "steps",
]);

/**
 * Serialises a subgraph (relevant nodes + associated endpoints/test cases)
 * into a structured text block for MCP tool output.
 */
export function serializeSubgraph(
  graph: CanvasGraph,
  relevantNodes: GraphNode[],
  endpoints: EndpointSummary[],
  testCases: TestCaseSummary[],
  elements?: CanvasElements,
): string {
  if (relevantNodes.length === 0) {
    return "No matching nodes found in the architecture graph.";
  }

  const displayedNodeIds = new Set(relevantNodes.map((n) => n.nodeId));
  const endpointsByNodeId = new Map<string, EndpointSummary[]>();
  for (const ep of endpoints) {
    let list = endpointsByNodeId.get(ep.nodeId);
    if (!list) endpointsByNodeId.set(ep.nodeId, (list = []));
    list.push(ep);
  }
  const rawEndpointByKey = new Map<string, Record<string, unknown>>();
  for (const rawEp of elements?.endpoints ?? []) {
    const rec = rawEp as unknown as Record<string, unknown>;
    rawEndpointByKey.set(`${String(rec.nodeId || "")}:${String(rec.id || "")}`, rec);
  }
  const testCasesByNodeId = new Map<string, TestCaseSummary[]>();
  for (const tc of testCases) {
    let list = testCasesByNodeId.get(tc.nodeId);
    if (!list) testCasesByNodeId.set(tc.nodeId, (list = []));
    list.push(tc);
  }

  const lines: string[] = [
    `# Architecture Subgraph (${relevantNodes.length} node${relevantNodes.length === 1 ? "" : "s"})`,
    "",
  ];

  for (const node of relevantNodes) {
    lines.push(...formatNodeDataLines(node));

    const connLines = formatGroupedGraphConnections({
      node,
      graph,
      displayedNodeIds,
      elements,
    });
    lines.push(...connLines);

    const nodeEndpoints = endpointsByNodeId.get(node.nodeId) ?? [];
    if (nodeEndpoints.length > 0) {
      lines.push("Endpoints:");
      for (const ep of nodeEndpoints) {
        const roleStr =
          ep.requiredRoles.length > 0
            ? ` [roles: ${ep.requiredRoles.join(", ")}]`
            : "";
        lines.push(`  ${ep.type} ${ep.name}${roleStr}`);
        if (ep.summary) lines.push(`    Summary: ${ep.summary}`);
        if (ep.businessLogic) lines.push(`    Logic: ${ep.businessLogic}`);
        const rawEp = rawEndpointByKey.get(`${ep.nodeId}:${ep.id}`);
        if (rawEp) {
          const extraEpPairs = Object.entries(rawEp).filter(
            ([k, v]) =>
              !ARCH_ENDPOINT_HANDLED_KEYS.has(k) &&
              v !== undefined &&
              v !== null &&
              !(Array.isArray(v) && v.length === 0) &&
              !(
                typeof v === "object" &&
                !Array.isArray(v) &&
                Object.keys(v as object).length === 0
              ),
          );
          if (extraEpPairs.length > 0) {
            lines.push(
              `    Meta: ${extraEpPairs.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ")}`,
            );
          }
        }
      }
    }

    const nodeTestCases = testCasesByNodeId.get(node.nodeId) ?? [];
    if (nodeTestCases.length > 0) {
      lines.push("Test Cases:");
      for (const tc of nodeTestCases) {
        const statusStr =
          tc.expectedStatus !== undefined ? ` → HTTP ${tc.expectedStatus}` : "";
        lines.push(`  - ${tc.name}${statusStr}`);
      }
    }

    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Maps raw Convex endpoint records to MCP-friendly summaries,
 * filtered to only nodes within `nodeIds`.
 */
export function extractEndpointSummaries(
  rawEndpoints: CanvasElements["endpoints"],
  nodeIds: Set<NodeId>,
): EndpointSummary[] {
  return rawEndpoints
    .filter((ep) => nodeIds.has(ep.nodeId))
    .map((ep) => ({
      nodeId: ep.nodeId,
      id: ep.id,
      name: ep.name,
      type: ep.type,
      summary: ep.summary ?? "",
      businessLogic: ep.businessLogic ?? "",
      requiredRoles: ep.requiredRoles ?? [],
    }));
}

/**
 * Maps raw Convex test case records to MCP-friendly summaries,
 * filtered to only nodes within `nodeIds`.
 */
export function extractTestCaseSummaries(
  rawTestCases: CanvasElements["testCases"],
  nodeIds: Set<NodeId>,
): TestCaseSummary[] {
  const results: TestCaseSummary[] = [];

  for (const tc of rawTestCases) {
    const targetNodeId = tc.targetNodeId;
    if (targetNodeId !== undefined && nodeIds.has(targetNodeId)) {
      results.push({
        nodeId: targetNodeId,
        name: tc.name ?? "Unnamed",
        expectedStatus: tc.expectedStatus,
      });
    }
  }

  return results;
}
