import { getMiddlewareRefIds } from "@workspace/canvas/constants";
import type { LangGraphCanvasNode, MiddlewareNode } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
} from "../../constants";
import { isAgentToolTargetNode } from "./toolRefHelpers";

/**
 * Returns true if the target node is rendered by `LangGraphCanvasNode` and can
 * accept middleware references via `HANDLE_MIDDLEWARE_IN` (excludes router step nodes).
 */
export function isAgentMiddlewareTargetNode(
  node?: LangGraphCanvasNode | null,
): boolean {
  return isAgentToolTargetNode(node);
}

/** Returns true when `node` is a master `LangGraphCanvasMiddlewareNode`. */
export function isMasterMiddlewareNode(
  node?: LangGraphCanvasNode | null,
): node is MiddlewareNode {
  return node?.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE;
}

/**
 * Computes an appropriate display label for a `MiddlewareRef` node as middlewares are added
 * or removed, while preserving custom user-defined labels.
 */
export function computeMiddlewareRefLabel(
  currentLabel: string | undefined,
  nextMiddlewareIds: readonly string[],
  nodes: readonly LangGraphCanvasNode[],
): string {
  const trimmed = (currentLabel || "").trim();
  const isAutoLabel =
    !trimmed || trimmed === "Middleware Ref" || trimmed.endsWith(" (Ref)");

  if (!isAutoLabel) {
    return currentLabel || "Middleware Ref";
  }

  if (nextMiddlewareIds.length === 1) {
    const firstId = nextMiddlewareIds[0];
    const master = nodes.find(
      (n): n is MiddlewareNode =>
        n.id === firstId && n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
    const masterLabel =
      master?.data?.name || master?.data?.label || "Middleware";
    return `${masterLabel} (Ref)`;
  }

  return "Middleware Ref";
}

/**
 * Generates a unique middleware name on the canvas (case-insensitive),
 * appending `_2`, `_3`, ... when `candidate` already exists on another `MiddlewareNode`.
 */
export function ensureUniqueMiddlewareName(
  candidate: string,
  nodes: readonly LangGraphCanvasNode[],
  excludeNodeId?: string,
): string {
  const base = candidate.trim() || "middleware";
  const existingNames = new Set(
    nodes
      .filter(
        (n): n is MiddlewareNode =>
          n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE && n.id !== excludeNodeId,
      )
      .map((n) => (n.data?.name || n.data?.label || "").trim().toLowerCase())
      .filter(Boolean),
  );

  if (!existingNames.has(base.toLowerCase())) {
    return base;
  }

  const stem = base.replace(/_\d+$/, "") || base;
  let counter = 2;
  while (existingNames.has(`${stem}_${counter}`.toLowerCase())) {
    counter++;
  }
  return `${stem}_${counter}`;
}

/**
 * Removes a deleted master `MiddlewareNode` ID from every `LangGraphMiddlewareRefNode` in `nodes`.
 */
export function removeMiddlewareIdFromMiddlewareRefNodes(
  nodes: LangGraphCanvasNode[],
  masterMwId: string,
): LangGraphCanvasNode[] {
  let changed = false;
  const nextNodes = nodes.map((n) => {
    if (n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) return n;
    const currentIds = getMiddlewareRefIds(n.data);
    if (!currentIds.includes(masterMwId)) return n;
    changed = true;
    const nextIds = currentIds.filter((mid) => mid !== masterMwId);
    const nextLabel = computeMiddlewareRefLabel(n.data.label, nextIds, nodes);
    return {
      ...n,
      data: {
        ...n.data,
        middlewareRefs: nextIds,
        middlewareRef: nextIds[0],
        label: nextLabel,
      },
    };
  });
  return changed ? nextNodes : nodes;
}
