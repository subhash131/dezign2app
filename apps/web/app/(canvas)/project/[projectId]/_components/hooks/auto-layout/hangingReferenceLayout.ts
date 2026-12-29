import type { LayoutNode, LayoutEdge } from "./types";
import { getNodeDimensions, getHandleYRatio } from "./nodeDimensions";
import {
  getRefStackGroupKey,
  sortServiceStepNodes,
} from "../../backend-nodes/architecture-nodes/common/useServiceStepHandLayout";

export interface HangingReferenceLayoutParams {
  nodes: LayoutNode[];
  positionsMap: Map<string, { x: number; y: number }>;
  hangingRefEdges: LayoutEdge[];
  hangingRefNodes: LayoutNode[];
  isHorizontal?: boolean;
  storeEndpoints?: Array<{ id: string; nodeId: string }>;
  storeEvents?: Array<{ id: string; nodeId: string }>;
}

export const REFERENCE_NODE_TYPES = new Set<string>([
  "db_ref",
  "redis-cache",
  "vector_db_ref",
  "langgraph",
  "langgraph_agent",
  "langgraph_node",
  "storage_operation_ref",
  "storage_ref",
  "StorageOperationRefNode",
  "StorageBucketRefNode",
  "websocket_ref",
]);

const STEP_CARD_HEADER_OFFSET_Y = 44;
const STEP_CARD_HEADER_OFFSET_X = -8;

export interface HangingReferenceLayoutResult {
  stackedRefDeckGroups: string[][];
}

/**
 * Positions hanging reference nodes (Table Ref, Redis Cache Ref, Vector DB Ref, LangGraph Agent, Storage Bucket Ref)
 * in a dedicated column immediately preceding (to the left of) the service node they feed into.
 * When multiple reference cards attach to the same endpoint, they stack into a deck of cards by default.
 */
export function layoutHangingReferenceNodes({
  nodes,
  positionsMap,
  hangingRefEdges,
  hangingRefNodes,
  isHorizontal = true,
  storeEndpoints = [],
  storeEvents = [],
}: HangingReferenceLayoutParams): HangingReferenceLayoutResult {
  const stackedRefDeckGroups: string[][] = [];
  if (hangingRefNodes.length === 0) return { stackedRefDeckGroups };

  // Build lookup maps for endpoint & event handle ratios
  const endpointYRatio = new Map<string, number>();
  const epsByNode = new Map<string, string[]>();
  storeEndpoints.forEach((ep) => {
    if (!epsByNode.has(ep.nodeId)) epsByNode.set(ep.nodeId, []);
    epsByNode.get(ep.nodeId)!.push(ep.id);
  });
  epsByNode.forEach((epIds) => {
    epIds.forEach((epId, idx) => {
      endpointYRatio.set(epId, (idx + 0.5) / epIds.length);
    });
  });

  const eventYRatio = new Map<string, number>();
  const evsByNode = new Map<string, string[]>();
  storeEvents.forEach((ev) => {
    if (!evsByNode.has(ev.nodeId)) evsByNode.set(ev.nodeId, []);
    evsByNode.get(ev.nodeId)!.push(ev.id);
  });
  evsByNode.forEach((evIds) => {
    evIds.forEach((evId, idx) => {
      eventYRatio.set(evId, (idx + 0.5) / evIds.length);
    });
  });

  const resolveServiceSourceHandleRatio = (
    serviceNode: LayoutNode,
    sourceHandle?: string | null,
  ): number => {
    if (!sourceHandle) return 0.5;

    if (
      sourceHandle.startsWith("endpoint-out-") ||
      sourceHandle.startsWith("endpoint-in-")
    ) {
      const epId = sourceHandle.replace(/^endpoint-(out|in)-/, "");
      const r = endpointYRatio.get(epId);
      if (r !== undefined) return r;
    }

    if (
      sourceHandle.startsWith("publishedEvents-out-") ||
      sourceHandle.startsWith("consumedEvents-in-") ||
      sourceHandle.startsWith("events-")
    ) {
      const evId = sourceHandle.replace(
        /^(publishedEvents-out-|consumedEvents-in-|events-)/,
        "",
      );
      const r = eventYRatio.get(evId);
      if (r !== undefined) return r;
    }

    return getHandleYRatio(serviceNode, sourceHandle);
  };

  // Group hanging reference nodes by their connected service node ID
  const refsByService = new Map<string, LayoutNode[]>();
  const unattachedRefs: LayoutNode[] = [];

  hangingRefNodes.forEach((refNode) => {
    const targetServiceId =
      refNode.data &&
      typeof refNode.data === "object" &&
      "targetServiceId" in refNode.data &&
      typeof refNode.data.targetServiceId === "string"
        ? refNode.data.targetServiceId
        : undefined;
    const targetServiceEdge =
      targetServiceId &&
      hangingRefEdges.find(
        (e) =>
          (e.target === refNode.id && e.source === targetServiceId) ||
          (e.source === refNode.id && e.target === targetServiceId),
      );
    const edge =
      targetServiceEdge ||
      hangingRefEdges.find((e) => {
        const otherId = e.target === refNode.id ? e.source : e.target;
        const otherNode = nodes.find((n) => n.id === otherId);
        return (
          otherNode &&
          (otherNode.type === "service" ||
            otherNode.type === "microservice" ||
            otherNode.type === "backend" ||
            otherNode.type === "api")
        );
      }) ||
      hangingRefEdges.find((e) => {
        const otherId = e.target === refNode.id ? e.source : e.target;
        const otherNode = nodes.find((n) => n.id === otherId);
        return (
          otherNode &&
          otherNode.type !== "webPage" &&
          otherNode.type !== "webApp" &&
          otherNode.type !== "storage" &&
          otherNode.type !== "database" &&
          otherNode.type !== "redis_instance" &&
          otherNode.type !== "entity"
        );
      }) ||
      hangingRefEdges.find(
        (e) => e.target === refNode.id || e.source === refNode.id,
      );
    if (!edge) {
      unattachedRefs.push(refNode);
      return;
    }
    const sourceServiceId =
      edge.target === refNode.id ? edge.source : edge.target;
    if (!refsByService.has(sourceServiceId)) {
      refsByService.set(sourceServiceId, []);
    }
    refsByService.get(sourceServiceId)!.push(refNode);
  });

  refsByService.forEach((refs, serviceId) => {
    const serviceNode = nodes.find((n) => n.id === serviceId);
    const servicePos = positionsMap.get(serviceId);
    if (!serviceNode || !servicePos) {
      unattachedRefs.push(...refs);
      return;
    }

    const { width: serviceW, height: serviceH } = getNodeDimensions(serviceNode);

    if (isHorizontal) {
      // LR Layout: Reference nodes sit in a column to the LEFT of the service node (ingress side)
      const gapX = 80;
      const minVerticalGap = 40;

      const maxRefW = Math.max(
        ...refs.map((r) => getNodeDimensions(r).width),
      );

      const targetX = servicePos.x - maxRefW - gapX;

      interface RefItem {
        node: LayoutNode;
        width: number;
        height: number;
        sourceHandleY: number;
        idealY: number;
        y: number;
        endpointKey: string;
      }

      const items: RefItem[] = refs.map((refNode) => {
        const { width, height } = getNodeDimensions(refNode);
        const edge = hangingRefEdges.find(
          (e) =>
            (e.target === refNode.id && e.source === serviceId) ||
            (e.source === refNode.id && e.target === serviceId),
        );
        const serviceHandle =
          edge?.target === refNode.id ? edge?.sourceHandle : edge?.targetHandle;
        const handleRatio = resolveServiceSourceHandleRatio(
          serviceNode,
          serviceHandle,
        );
        const sourceHandleY = servicePos.y + handleRatio * serviceH;
        const idealY = sourceHandleY - height / 2;

        const endpointKey = serviceHandle
          ? serviceHandle.replace(
              /^(endpoint-in-|endpoint-out-|consumedEvents-in-|consumedEvents-out-)/,
              "",
            )
          : "default";

        return {
          node: refNode,
          width,
          height,
          sourceHandleY,
          idealY,
          y: idealY,
          endpointKey,
        };
      });

      // Sort primarily by source handle Y so edges don't cross.
      items.sort((a, b) => {
        const diffHandleY = a.sourceHandleY - b.sourceHandleY;
        if (Math.abs(diffHandleY) > 5) {
          return diffHandleY;
        }

        const typePriority = (type?: string) => {
          if (type === "db_ref") return 1;
          if (type === "redis-cache") return 2;
          if (type === "vector_db_ref") return 3;
          if (
            type === "storage_operation_ref" ||
            type === "storage_ref" ||
            type === "StorageOperationRefNode" ||
            type === "StorageBucketRefNode"
          )
            return 4;
          if (
            type === "langgraph" ||
            type === "langgraph_agent" ||
            type === "langgraph_node"
          )
            return 5;
          if (type === "websocket_ref") return 6;
          return 7;
        };

        const pA = typePriority(a.node.type);
        const pB = typePriority(b.node.type);
        if (pA !== pB) return pA - pB;

        return a.idealY - b.idealY;
      });

      // Group items at the service level by reference type category so layout matches
      // the card deck UI (z-index, 1/N badge, expand/collapse) in useServiceStepHandLayout.
      const expandedStacks: string[] = Array.isArray(serviceNode.data?.expandedStepStacks)
        ? (serviceNode.data.expandedStepStacks as string[])
        : [];

      const serviceTypeGroups = new Map<string, RefItem[]>();
      items.forEach((item) => {
        const groupKey = getRefStackGroupKey(item.node.type);
        if (!serviceTypeGroups.has(groupKey)) {
          serviceTypeGroups.set(groupKey, []);
        }
        serviceTypeGroups.get(groupKey)!.push(item);
      });

      // Represent each service-level type group as a layout block
      interface GroupBlock {
        key: string;
        items: RefItem[];
        isStacked: boolean;
        baseY: number;
        height: number;
      }

      const groupBlocks: GroupBlock[] = [];
      serviceTypeGroups.forEach((groupItems, key) => {
        const isStacked = groupItems.length > 1 && !expandedStacks.includes(key);
        const orderedItems = isStacked
          ? (() => {
              const sortedNodes = sortServiceStepNodes(
                groupItems.map((it) => it.node) as Parameters<typeof sortServiceStepNodes>[0],
                serviceNode as Parameters<typeof sortServiceStepNodes>[1],
                groupItems[0]?.endpointKey,
              );
              const itemById = new Map(groupItems.map((it) => [it.node.id, it]));
              return sortedNodes
                .map((n) => itemById.get(n.id))
                .filter((it): it is RefItem => Boolean(it));
            })()
          : groupItems;
        const leadItem = orderedItems[0]!;
        const minIdealY = Math.min(...orderedItems.map((it) => it.idealY));
        const totalHeight = isStacked
          ? Math.max(
              ...orderedItems.map(
                (it, idx) => idx * STEP_CARD_HEADER_OFFSET_Y + it.height,
              ),
            )
          : orderedItems.reduce((acc, it) => acc + it.height + minVerticalGap, 0) - minVerticalGap;

        groupBlocks.push({
          key,
          items: orderedItems,
          isStacked,
          baseY: isStacked ? minIdealY : leadItem.idealY,
          height: totalHeight,
        });
      });

      // Sort blocks by baseY
      groupBlocks.sort((a, b) => a.baseY - b.baseY);

      // Relax vertical collisions between different group blocks
      if (groupBlocks.length > 1) {
        for (let i = 1; i < groupBlocks.length; i++) {
          const prev = groupBlocks[i - 1]!;
          const curr = groupBlocks[i]!;
          const minAllowedY = prev.baseY + prev.height + minVerticalGap;
          if (curr.baseY < minAllowedY) {
            curr.baseY = minAllowedY;
          }
        }
      }

      // Assign positions for each group block
      groupBlocks.forEach((block) => {
        if (block.isStacked) {
          if (block.items.length > 1) {
            stackedRefDeckGroups.push(block.items.map((it) => it.node.id));
          }
          // Deck of cards: peeking header offsets
          block.items.forEach((item, idx) => {
            positionsMap.set(item.node.id, {
              x: targetX + idx * STEP_CARD_HEADER_OFFSET_X,
              y: block.baseY + idx * STEP_CARD_HEADER_OFFSET_Y,
            });
          });
        } else {
          // Fanned out vertically
          let currY = block.baseY;
          block.items.forEach((item) => {
            positionsMap.set(item.node.id, {
              x: targetX,
              y: currY,
            });
            currY += item.height + minVerticalGap;
          });
        }
      });
    } else {
      // TB Layout: Reference nodes sit in a row below the service node
      const gapY = 60;
      const minHorizontalGap = 20;

      const targetY = servicePos.y + serviceH + gapY;

      const items = refs.map((rNode) => {
        const { width, height } = getNodeDimensions(rNode);
        return {
          node: rNode,
          width,
          height,
          x: servicePos.x + serviceW / 2 - width / 2,
        };
      });

      items.sort((a, b) => {
        const typePriority = (type?: string) => {
          if (type === "db_ref") return 1;
          if (type === "redis-cache") return 2;
          if (type === "vector_db_ref") return 3;
          if (
            type === "langgraph" ||
            type === "langgraph_agent" ||
            type === "langgraph_node"
          )
            return 4;
          return 5;
        };
        return typePriority(a.node.type) - typePriority(b.node.type);
      });

      const totalW =
        items.reduce((s, it) => s + it.width, 0) +
        (items.length - 1) * minHorizontalGap;
      let startX = servicePos.x + serviceW / 2 - totalW / 2;

      items.forEach((item) => {
        positionsMap.set(item.node.id, {
          x: startX,
          y: targetY,
        });
        startX += item.width + minHorizontalGap;
      });
    }
  });

  // If there are unattached reference nodes, place them cleanly outside existing nodes
  if (unattachedRefs.length > 0) {
    let maxRight = -Infinity;
    let maxBottom = -Infinity;
    let minTop = Infinity;

    positionsMap.forEach((pos, nodeId) => {
      const positionedNode = nodes.find((n) => n.id === nodeId);
      const dim = positionedNode
        ? getNodeDimensions(positionedNode)
        : { width: 280, height: 160 };
      if (pos.x + dim.width > maxRight) maxRight = pos.x + dim.width;
      if (pos.y + dim.height > maxBottom) maxBottom = pos.y + dim.height;
      if (pos.y < minTop) minTop = pos.y;
    });

    const gap = 80;
    const itemGap = 30;

    if (isHorizontal) {
      const startX = maxRight !== -Infinity ? maxRight + gap : 80;
      let curY = minTop !== Infinity ? minTop : 80;

      unattachedRefs.forEach((node) => {
        if (!positionsMap.has(node.id)) {
          const { height } = getNodeDimensions(node);
          positionsMap.set(node.id, {
            x: startX,
            y: curY,
          });
          curY += height + itemGap;
        }
      });
    } else {
      const startY = maxBottom !== -Infinity ? maxBottom + gap : 80;
      let curX = 80;

      unattachedRefs.forEach((node) => {
        if (!positionsMap.has(node.id)) {
          const { width } = getNodeDimensions(node);
          positionsMap.set(node.id, {
            x: curX,
            y: startY,
          });
          curX += width + itemGap;
        }
      });
    }
  }

  return { stackedRefDeckGroups };
}
