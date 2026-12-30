import type { LangGraphCanvasNode, LangGraphCanvasEdge } from "@workspace/canvas";

export type GraphNodeErrorType =
  | "disconnected"
  | "unreachable_from_start"
  | "cannot_reach_end";

export interface GraphNodeError {
  nodeId: string;
  type: GraphNodeErrorType;
  message: string;
  missingIn: boolean;
  missingOut: boolean;
  severity: "error";
}

export interface ValidateGraphConnectivityOptions {
  nodes: LangGraphCanvasNode[];
  edges: LangGraphCanvasEdge[];
}

const RESOURCE_TARGET_HANDLES = new Set([
  "llm_in",
  "tool_in",
  "middleware_in",
  "memory_in",
  "state_in",
  "transformer_in",
  "types_in",
]);

const RESOURCE_SOURCE_HANDLES = new Set([
  "llm_out",
  "tool_out",
  "middleware_out",
  "memory_out",
  "state_out",
  "transformer_out",
  "types_out",
]);

function isStartNode(node: LangGraphCanvasNode): boolean {
  if (node.id === "START" || node.type === "start" || node.id.startsWith("start_")) {
    return true;
  }
  const data = node.data as { stepType?: string } | undefined;
  return data?.stepType === "start";
}

function isEndNode(node: LangGraphCanvasNode): boolean {
  if (node.id === "END" || node.type === "end" || node.id.startsWith("end_")) {
    return true;
  }
  const data = node.data as { stepType?: string } | undefined;
  return data?.stepType === "end";
}

function isExecutableAgentOrStepNode(node: LangGraphCanvasNode): boolean {
  if (isStartNode(node) || isEndNode(node)) return false;
  return (
    node.type === "langgraph_agent" ||
    node.type === "langgraph_node" ||
    node.type === "step"
  );
}

function getMasterTargetId(
  nodeId: string,
  nodeMap: Map<string, LangGraphCanvasNode>,
): string | null {
  const node = nodeMap.get(nodeId);
  if (!node) return null;
  if (
    node.type === "langgraph_agent_ref" ||
    node.type === "langgraph_node_ref"
  ) {
    const data = node.data as { agentRef?: string; nodeRef?: string } | undefined;
    return data?.agentRef || data?.nodeRef || null;
  }
  return null;
}

function bfs(startIds: Iterable<string>, adj: Map<string, string[]>): Set<string> {
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const id of startIds) {
    if (!visited.has(id)) {
      visited.add(id);
      queue.push(id);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adj.get(curr) || [];
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

/**
 * Validates that every executable agent/step node in the LangGraph canvas
 * forms a valid StateGraph:
 * - Connected to execution flow (not an orphan)
 * - Reachable from START
 * - Has a directed path to END
 */
export function validateGraphConnectivity({
  nodes,
  edges,
}: ValidateGraphConnectivityOptions): Map<string, GraphNodeError> {
  const errorMap = new Map<string, GraphNodeError>();
  if (!nodes || nodes.length === 0) {
    return errorMap;
  }

  const executableNodes = nodes.filter(isExecutableAgentOrStepNode);
  if (executableNodes.length === 0) {
    return errorMap;
  }

  const nodeMap = new Map<string, LangGraphCanvasNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
  }

  const flowEdges = (edges || []).filter(
    (e) =>
      e.type !== "langgraph-reference" &&
      !RESOURCE_TARGET_HANDLES.has(e.targetHandle ?? "") &&
      !RESOURCE_SOURCE_HANDLES.has(e.sourceHandle ?? ""),
  );

  const forwardAdj = new Map<string, string[]>();
  const reverseAdj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();

  const ensureNode = (id: string) => {
    if (!forwardAdj.has(id)) forwardAdj.set(id, []);
    if (!reverseAdj.has(id)) reverseAdj.set(id, []);
    if (!inDegree.has(id)) inDegree.set(id, 0);
    if (!outDegree.has(id)) outDegree.set(id, 0);
  };

  for (const n of nodes) {
    ensureNode(n.id);
  }
  ensureNode("START");
  ensureNode("END");

  const addDirectedEdge = (src: string, dst: string) => {
    ensureNode(src);
    ensureNode(dst);
    forwardAdj.get(src)!.push(dst);
    reverseAdj.get(dst)!.push(src);
    outDegree.set(src, (outDegree.get(src) ?? 0) + 1);
    inDegree.set(dst, (inDegree.get(dst) ?? 0) + 1);
  };

  for (const edge of flowEdges) {
    const masterTarget = getMasterTargetId(edge.target, nodeMap);
    if (masterTarget && nodeMap.has(masterTarget)) {
      addDirectedEdge(edge.source, masterTarget);
    } else {
      addDirectedEdge(edge.source, edge.target);
    }
  }

  const startIds = new Set<string>(["START"]);
  const endIds = new Set<string>(["END"]);
  for (const n of nodes) {
    if (isStartNode(n)) startIds.add(n.id);
    if (isEndNode(n)) endIds.add(n.id);
  }

  const reachableFromStart = bfs(startIds, forwardAdj);
  const canReachEnd = bfs(endIds, reverseAdj);

  for (const node of executableNodes) {
    const inDeg = inDegree.get(node.id) ?? 0;
    const outDeg = outDegree.get(node.id) ?? 0;
    const fromStart = reachableFromStart.has(node.id);
    const toEnd = canReachEnd.has(node.id);

    if (inDeg === 0 && outDeg === 0) {
      errorMap.set(node.id, {
        nodeId: node.id,
        type: "disconnected",
        message: "Disconnected node: Connect this node between START and END.",
        missingIn: true,
        missingOut: true,
        severity: "error",
      });
    } else if (!fromStart) {
      errorMap.set(node.id, {
        nodeId: node.id,
        type: "unreachable_from_start",
        message: "Unreachable from START: Add an incoming flow path from START.",
        missingIn: true,
        missingOut: !toEnd,
        severity: "error",
      });
    } else if (!toEnd) {
      errorMap.set(node.id, {
        nodeId: node.id,
        type: "cannot_reach_end",
        message: "Dead-end node: Connect an outgoing flow path to END.",
        missingIn: false,
        missingOut: true,
        severity: "error",
      });
    }
  }

  return errorMap;
}
