import { BackendNode, BackendNodeData, BackendNodeType } from "@/types/canvas";
import { MessagingResourceType } from "@workspace/canvas/types";
import { isBackendNode } from "@workspace/canvas";

/**
 * Convert a raw Convex node snapshot into a BackendNode.
 *
 * The parameter type uses BackendNodeData for `data` (same type as BackendNode.data),
 * and isBackendNode() narrows the string type field — no casts required.
 */
export function convexNodeToBackendNode(n: {
  nodeId: string;
  type: string;
  position: { x: number; y: number };
  data?: BackendNodeData;
  fractionalIndex: string;
}): BackendNode {
  const type: BackendNodeType = isBackendNode(n.type) ? n.type : "service";
  const activePosition = n.data?.position ?? n.position;
  return {
    id: n.nodeId,
    type,
    position: activePosition,
    data: {
      label: n.data?.label ?? "",
      ...n.data,
      position: activePosition,
    },
    fractionalIndex: n.fractionalIndex,
    parentId: n.data?.parentId,
  };
}

// Helper: get the last fractional index from a sorted list
export function getLastIndex(items: { fractionalIndex?: string }[]): string | null {
  if (items.length === 0) return null;
  return items[items.length - 1]?.fractionalIndex ?? null;
}

export function getMessagingResourceType(
  node: BackendNode,
): MessagingResourceType | null {
  if (!node || !node.type) return null;
  switch (node.type) {
    case "kafka":
      return "topics";
    case "eventstream":
    case "redis-streams":
      return "streams";
    case "queue":
    case "sqs":
      return "queues";
    case "pubsub":
    case "redis-pubsub":
      return "channels";
    case "storage":
      return "buckets";
    default:
      return null;
  }
}

export function parseResourceHandle(handleId: string | null | undefined): {
  resourceType: MessagingResourceType;
  direction: "in" | "out";
  resourceId: string;
} | null {
  if (!handleId) return null;
  const parts = handleId.split(":");
  if (parts.length === 3) {
    const [resourceType, direction, resourceId] = parts;
    if (
      (resourceType === "topics" ||
        resourceType === "streams" ||
        resourceType === "queues" ||
        resourceType === "channels" ||
        resourceType === "caches" ||
        resourceType === "buckets") &&
      (direction === "in" || direction === "out")
    ) {
      return {
        resourceType: resourceType,
        direction: direction,
        resourceId: resourceId!,
      };
    }
  }
  return null;
}

const mergedPoolCache = new WeakMap<
  BackendNode[],
  WeakMap<BackendNode[], BackendNode[]>
>();

/**
 * Combines primary canvas `nodes` and read-only `schemaNodes` without duplicates,
 * caching by `(nodes, schemaNodes)` references for selector stability.
 */
export function mergeNodePools(
  nodes: BackendNode[],
  schemaNodes: BackendNode[],
): BackendNode[] {
  if (schemaNodes.length === 0) return nodes;
  if (nodes.length === 0) return schemaNodes;
  let innerCache = mergedPoolCache.get(nodes);
  if (innerCache) {
    const cached = innerCache.get(schemaNodes);
    if (cached) return cached;
  } else {
    innerCache = new WeakMap<BackendNode[], BackendNode[]>();
    mergedPoolCache.set(nodes, innerCache);
  }
  const seen = new Set(nodes.map((n) => n.id));
  const extra = schemaNodes.filter((n) => !seen.has(n.id));
  const result = extra.length > 0 ? [...nodes, ...extra] : nodes;
  innerCache.set(schemaNodes, result);
  return result;
}

/**
 * Finds a node by ID across primary `nodes` and `schemaNodes`.
 */
export function findNodeInPools(
  nodes: BackendNode[],
  schemaNodes: BackendNode[],
  nodeId: string | null | undefined,
): BackendNode | undefined {
  if (!nodeId) return undefined;
  return (
    nodes.find((n) => n.id === nodeId) ??
    schemaNodes.find((n) => n.id === nodeId)
  );
}
