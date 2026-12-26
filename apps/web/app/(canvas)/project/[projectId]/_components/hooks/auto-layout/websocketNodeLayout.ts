import type { LayoutNode, LayoutEdge } from "./types";
import { getNodeDimensions, getHandleYRatio } from "./nodeDimensions";
import { REFERENCE_NODE_TYPES } from "./hangingReferenceLayout";

export const WEBSOCKET_HOST_SERVICE_TYPES = new Set<string>([
  "service",
  "serverless",
  "worker",
  "microservice",
  "backend",
  "api",
]);

export interface WebSocketPartitionResult {
  hangingWebSocketNodes: LayoutNode[];
  hangingWebSocketNodeIdSet: Set<string>;
  hangingWebSocketEdges: LayoutEdge[];
  wsHostServiceByWsId: Map<string, string>;
}

/**
 * Partitions WebSocket nodes that should be positioned relative to a host service
 * (connected to a service, attached via `hostServiceNodeId`, or completely disconnected)
 * from standalone WebSocket nodes connected only to client/other WebSocket nodes.
 */
export function partitionWebSocketNodes(
  graphNodes: LayoutNode[],
  graphEdges: LayoutEdge[],
): WebSocketPartitionResult {
  const nodeById = new Map(graphNodes.map((n) => [n.id, n]));
  const hangingWebSocketNodeIdSet = new Set<string>();
  const wsHostServiceByWsId = new Map<string, string>();

  graphNodes.forEach((n) => {
    if (n.type !== "websocket") return;

    const edgesTouchingWs = graphEdges.filter(
      (e) => e.source === n.id || e.target === n.id,
    );

    // 1. Check direct edge to a host service node
    const serviceEdge = edgesTouchingWs.find((e) => {
      const otherId = e.source === n.id ? e.target : e.source;
      const otherNode = nodeById.get(otherId);
      return Boolean(otherNode && WEBSOCKET_HOST_SERVICE_TYPES.has(otherNode.type ?? ""));
    });

    if (serviceEdge) {
      const serviceId =
        serviceEdge.source === n.id ? serviceEdge.target : serviceEdge.source;
      hangingWebSocketNodeIdSet.add(n.id);
      wsHostServiceByWsId.set(n.id, serviceId);
      return;
    }

    // 2. Check attached hostServiceNodeId metadata when not standalone
    const data =
      n.data && typeof n.data === "object"
        ? (n.data as Record<string, unknown>)
        : undefined;
    const attachMode = data?.attachMode;
    const hostServiceNodeId =
      typeof data?.hostServiceNodeId === "string"
        ? data.hostServiceNodeId
        : undefined;

    if (attachMode !== "standalone" && hostServiceNodeId) {
      const hostNode = nodeById.get(hostServiceNodeId);
      if (hostNode && WEBSOCKET_HOST_SERVICE_TYPES.has(hostNode.type ?? "")) {
        hangingWebSocketNodeIdSet.add(n.id);
        wsHostServiceByWsId.set(n.id, hostServiceNodeId);
        return;
      }
    }

    // 3. Completely disconnected WebSocket node (no edges in graph)
    if (edgesTouchingWs.length === 0) {
      hangingWebSocketNodeIdSet.add(n.id);
    }
  });

  const hangingWebSocketNodes = graphNodes.filter((n) =>
    hangingWebSocketNodeIdSet.has(n.id),
  );
  const hangingWebSocketEdges = graphEdges.filter(
    (e) =>
      hangingWebSocketNodeIdSet.has(e.source) ||
      hangingWebSocketNodeIdSet.has(e.target),
  );

  return {
    hangingWebSocketNodes,
    hangingWebSocketNodeIdSet,
    hangingWebSocketEdges,
    wsHostServiceByWsId,
  };
}

export interface WebSocketLayoutParams {
  nodes: LayoutNode[];
  positionsMap: Map<string, { x: number; y: number }>;
  wsNodes: LayoutNode[];
  wsEdges: LayoutEdge[];
  wsHostServiceByWsId: Map<string, string>;
  isHorizontal?: boolean;
  storeEndpoints?: Array<{ id: string; nodeId: string }>;
  storeEvents?: Array<{ id: string; nodeId: string }>;
}

/**
 * Positions WebSocket nodes:
 * - When connected/attached to a ServiceNode, places them in a column immediately to the LEFT
 *   of the ServiceNode (since server-side WebSocket handles sit on the right border of WebSocketNode
 *   and connect to the left border of ServiceNode), avoiding any already-placed hanging nodes.
 * - When disconnected, places them cleanly outside existing nodes without stacking on ServiceNode.
 */
export function layoutWebSocketNodes({
  nodes,
  positionsMap,
  wsNodes,
  wsEdges,
  wsHostServiceByWsId,
  isHorizontal = true,
  storeEndpoints = [],
  storeEvents = [],
}: WebSocketLayoutParams): void {
  if (wsNodes.length === 0) return;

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

  const resolveServiceHandleRatio = (
    serviceNode: LayoutNode,
    handle?: string | null,
  ): number => {
    if (!handle) return 0.75;

    if (
      handle.startsWith("endpoint-out-") ||
      handle.startsWith("endpoint-in-")
    ) {
      const epId = handle.replace(/^endpoint-(out|in)-/, "");
      const r = endpointYRatio.get(epId);
      if (r !== undefined) return r;
    }

    if (
      handle.startsWith("publishedEvents-out-") ||
      handle.startsWith("consumedEvents-in-") ||
      handle.startsWith("events-")
    ) {
      const evId = handle.replace(
        /^(publishedEvents-out-|consumedEvents-in-|events-)/,
        "",
      );
      const r = eventYRatio.get(evId);
      if (r !== undefined) return r;
    }

    if (handle.startsWith("ws-listen-in-")) {
      const listenerId = handle.slice("ws-listen-in-".length);
      const data =
        serviceNode.data && typeof serviceNode.data === "object"
          ? (serviceNode.data as Record<string, unknown>)
          : undefined;
      const listeners = Array.isArray(data?.webSocketListeners)
        ? data.webSocketListeners
        : [];
      const idx = listeners.findIndex(
        (l) => l && typeof l === "object" && (l as { id?: string }).id === listenerId,
      );
      if (idx !== -1 && listeners.length > 0) {
        return 0.72 + 0.2 * ((idx + 0.5) / listeners.length);
      }
      return 0.8;
    }

    return getHandleYRatio(serviceNode, handle);
  };

  const wsByService = new Map<string, LayoutNode[]>();
  const unattachedWs: LayoutNode[] = [];

  wsNodes.forEach((wsNode) => {
    const serviceId = wsHostServiceByWsId.get(wsNode.id);
    if (!serviceId) {
      unattachedWs.push(wsNode);
      return;
    }
    if (!wsByService.has(serviceId)) {
      wsByService.set(serviceId, []);
    }
    wsByService.get(serviceId)!.push(wsNode);
  });

  wsByService.forEach((serviceWsNodes, serviceId) => {
    const serviceNode = nodes.find((n) => n.id === serviceId);
    const servicePos = positionsMap.get(serviceId);
    if (!serviceNode || !servicePos) {
      unattachedWs.push(...serviceWsNodes);
      return;
    }

    const { width: serviceW, height: serviceH } = getNodeDimensions(serviceNode);

    if (isHorizontal) {
      const gapX = 80;
      const minVerticalGap = 30;
      const maxWsW = Math.max(
        ...serviceWsNodes.map((w) => getNodeDimensions(w).width),
      );
      // Place WebSocket nodes in a column behind (to the left of) any reference/DB operation nodes
      // already positioned immediately to the left of this service.
      let anchorLeftX = servicePos.x;
      positionsMap.forEach((pos, existingId) => {
        if (existingId === serviceId) return;
        const existingNode = nodes.find((n) => n.id === existingId);
        if (!existingNode || !REFERENCE_NODE_TYPES.has(existingNode.type ?? "")) {
          return;
        }
        const dim = getNodeDimensions(existingNode);
        const existingRight = pos.x + dim.width;
        if (
          existingRight <= servicePos.x &&
          servicePos.x - existingRight <= 300 &&
          pos.x < anchorLeftX
        ) {
          anchorLeftX = pos.x;
        }
      });
      const targetX = anchorLeftX - maxWsW - gapX;

      const items = serviceWsNodes
        .map((wsNode) => {
          const { width, height } = getNodeDimensions(wsNode);
          const connectedEdges = wsEdges.filter(
            (e) =>
              (e.source === wsNode.id && e.target === serviceId) ||
              (e.target === wsNode.id && e.source === serviceId),
          );

          let idealCenterY = servicePos.y + serviceH * 0.75;
          if (connectedEdges.length > 0) {
            const sumY = connectedEdges.reduce((sum, e) => {
              const serviceHandle =
                e.source === serviceId ? e.sourceHandle : e.targetHandle;
              const ratio = resolveServiceHandleRatio(serviceNode, serviceHandle);
              return sum + servicePos.y + ratio * serviceH;
            }, 0);
            idealCenterY = sumY / connectedEdges.length;
          }

          return {
            node: wsNode,
            width,
            height,
            y: idealCenterY - height / 2,
          };
        })
        .sort((a, b) => a.y - b.y);

      // Avoid overlapping other nodes already placed in this left-of-service horizontal band
      const occupiedSpans: Array<{ top: number; bottom: number }> = [];
      positionsMap.forEach((pos, existingId) => {
        if (existingId === serviceId) return;
        const existingNode = nodes.find((n) => n.id === existingId);
        if (!existingNode) return;
        const dim = getNodeDimensions(existingNode);
        const overlapsX =
          pos.x < targetX + maxWsW + 20 && pos.x + dim.width + 20 > targetX;
        if (overlapsX) {
          occupiedSpans.push({ top: pos.y, bottom: pos.y + dim.height });
        }
      });
      occupiedSpans.sort((a, b) => a.top - b.top);

      items.forEach((item) => {
        let nextY = item.y;
        let adjusted = true;
        let safety = 0;
        while (adjusted && safety < 20) {
          adjusted = false;
          safety++;
          for (const span of occupiedSpans) {
            if (
              nextY < span.bottom + minVerticalGap &&
              nextY + item.height + minVerticalGap > span.top
            ) {
              nextY = span.bottom + minVerticalGap;
              adjusted = true;
            }
          }
        }
        positionsMap.set(item.node.id, { x: targetX, y: nextY });
        occupiedSpans.push({ top: nextY, bottom: nextY + item.height });
        occupiedSpans.sort((a, b) => a.top - b.top);
      });
    } else {
      const gapY = 60;
      const minHorizontalGap = 30;
      const targetY = servicePos.y + serviceH + gapY;
      const items = serviceWsNodes.map((wsNode) => {
        const { width, height } = getNodeDimensions(wsNode);
        return { node: wsNode, width, height };
      });
      const totalW =
        items.reduce((s, it) => s + it.width, 0) +
        (items.length - 1) * minHorizontalGap;
      let startX = servicePos.x + serviceW / 2 - totalW / 2;
      items.forEach((item) => {
        positionsMap.set(item.node.id, { x: startX, y: targetY });
        startX += item.width + minHorizontalGap;
      });
    }
  });

  if (unattachedWs.length > 0) {
    let maxRight = -Infinity;
    let maxBottom = -Infinity;
    let minTop = Infinity;

    positionsMap.forEach((pos, nodeId) => {
      const positionedNode = nodes.find((n) => n.id === nodeId);
      const dim = positionedNode
        ? getNodeDimensions(positionedNode)
        : { width: 340, height: 220 };
      if (pos.x + dim.width > maxRight) maxRight = pos.x + dim.width;
      if (pos.y + dim.height > maxBottom) maxBottom = pos.y + dim.height;
      if (pos.y < minTop) minTop = pos.y;
    });

    const gap = 80;
    const itemGap = 30;

    if (isHorizontal) {
      const startX = maxRight !== -Infinity ? maxRight + gap : 80;
      let curY = minTop !== Infinity ? minTop : 80;

      unattachedWs.forEach((node) => {
        if (!positionsMap.has(node.id)) {
          const { height } = getNodeDimensions(node);
          positionsMap.set(node.id, { x: startX, y: curY });
          curY += height + itemGap;
        }
      });
    } else {
      const startY = maxBottom !== -Infinity ? maxBottom + gap : 80;
      let curX = 80;

      unattachedWs.forEach((node) => {
        if (!positionsMap.has(node.id)) {
          const { width } = getNodeDimensions(node);
          positionsMap.set(node.id, { x: curX, y: startY });
          curX += width + itemGap;
        }
      });
    }
  }
}
