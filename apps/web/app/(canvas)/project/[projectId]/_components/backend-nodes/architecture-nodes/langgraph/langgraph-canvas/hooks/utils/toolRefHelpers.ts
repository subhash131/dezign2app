import { getToolRefIds } from "@workspace/canvas/constants";
import type { LangGraphCanvasNode, ToolNode } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_STEP,
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  STEP_TYPE_ROUTER,
} from "../../constants";

/**
 * Returns true if the target node is rendered by `LangGraphCanvasNode` and can
 * accept tool references via `HANDLE_TOOL_IN` (excludes router step nodes).
 */
export function isAgentToolTargetNode(
  node?: LangGraphCanvasNode | null,
): boolean {
  if (!node) return false;
  if (
    node.type === LANGGRAPH_CANVAS_NODE_NODE ||
    node.type === LANGGRAPH_CANVAS_NODE_AGENT
  ) {
    return true;
  }
  if (node.type === LANGGRAPH_CANVAS_NODE_STEP) {
    return node.data?.stepType !== STEP_TYPE_ROUTER;
  }
  return false;
}

/** Returns true when `node` is a master `LangGraphCanvasToolNode`. */
export function isMasterToolNode(
  node?: LangGraphCanvasNode | null,
): node is ToolNode {
  return node?.type === LANGGRAPH_CANVAS_NODE_TOOL;
}

/**
 * Returns true if another `ToolNode` on the canvas already uses `candidate` (case-insensitive).
 */
export function isDuplicateToolName(
  candidate: string,
  nodes: readonly LangGraphCanvasNode[],
  excludeNodeId?: string,
): boolean {
  const normalized = candidate.trim().toLowerCase();
  if (!normalized) return false;
  return nodes.some((n) => {
    if (n.type !== LANGGRAPH_CANVAS_NODE_TOOL || n.id === excludeNodeId) {
      return false;
    }
    const existing = (n.data?.name || n.data?.label || "").trim().toLowerCase();
    return existing === normalized;
  });
}

/**
 * Computes an appropriate display label for a `ToolRef` node as tools are added
 * or removed, while preserving custom user-defined labels.
 */
export function computeToolRefLabel(
  currentLabel: string | undefined,
  nextToolIds: readonly string[],
  nodes: readonly LangGraphCanvasNode[],
): string {
  const trimmed = (currentLabel || "").trim();
  const isAutoLabel =
    !trimmed || trimmed === "Tool Ref" || trimmed.endsWith(" (Ref)");

  if (!isAutoLabel) {
    return currentLabel || "Tool Ref";
  }

  if (nextToolIds.length === 1) {
    const firstId = nextToolIds[0];
    const master = nodes.find(
      (n): n is ToolNode =>
        n.id === firstId && n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
    const masterLabel =
      master?.data?.name || master?.data?.label || "Tool";
    return `${masterLabel} (Ref)`;
  }

  return "Tool Ref";
}

/**
 * Removes a deleted master `ToolNode` ID from every `LangGraphToolRefNode` in `nodes`.
 */
export function removeToolIdFromToolRefNodes(
  nodes: LangGraphCanvasNode[],
  masterToolId: string,
): LangGraphCanvasNode[] {
  let changed = false;
  const nextNodes = nodes.map((n) => {
    if (n.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) return n;
    const currentIds = getToolRefIds(n.data);
    if (!currentIds.includes(masterToolId)) return n;
    changed = true;
    const nextIds = currentIds.filter((tid) => tid !== masterToolId);
    const nextLabel = computeToolRefLabel(n.data.label, nextIds, nodes);
    return {
      ...n,
      data: {
        ...n.data,
        toolRefs: nextIds,
        toolRef: nextIds[0],
        label: nextLabel,
      },
    };
  });
  return changed ? nextNodes : nodes;
}
