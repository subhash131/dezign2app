import React, { useCallback, useMemo } from "react";
import type { NodeChange } from "@xyflow/react";
import { BackendNode, BackendEdge, Endpoint } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export const STEP_CARD_HEADER_OFFSET_Y = 44;
export const STEP_CARD_HEADER_OFFSET_X = -8;
export const STEP_CARD_EXPANDED_GAP_Y = 360;

export const SERVICE_STEP_NODE_TYPES = new Set<string>([
  "transformer_ref",
  "transformer",
  "db_ref",
  "redis-cache",
  "langgraph",
  "storage_operation_ref",
]);

/**
 * Maps a reference/step node type to its service-level stack group key so all
 * nodes of the same category connected to a service stack into one deck.
 */
export function getRefStackGroupKey(type?: string): string {
  if (type === "db_ref") return "db_ref";
  if (type === "redis-cache") return "redis-cache";
  if (type === "vector_db_ref") return "vector_db_ref";
  if (
    type === "storage_operation_ref" ||
    type === "storage_ref" ||
    type === "StorageOperationRefNode" ||
    type === "StorageBucketRefNode"
  )
    return "storage";
  if (
    type === "langgraph" ||
    type === "langgraph_agent" ||
    type === "langgraph_node"
  )
    return "langgraph";
  if (type === "websocket_ref") return "websocket_ref";
  return type ?? "default";
}

export interface ServiceStepHandItem {
  cardIndex: number;
  totalCards: number;
  isStacked: boolean;
}

export interface ServiceStepHandLayoutInfo {
  connectedServiceNode: BackendNode | null;
  targetEndpointId: string | null;
  siblingSteps: BackendNode[];
  cardIndex: number;
  totalCards: number;
  hasMultipleCards: boolean;
  isStacked: boolean;
  isStackExpanded: boolean;
  toggleStack: () => void;
  selectCard: (targetIndex: number) => void;
  moveCard: (direction: "up" | "down") => void;
  bringCardToFront: () => void;
}

const STEP_HANDLE_PREFIX_RE =
  /^(endpoint-in-|endpoint-out-|endpoint-left-out-|consumedEvents-in-|consumedEvents-out-|events-|event-in-|pageload-in-|action-in-|rtc-out-|rtc-in-|ws-listen-in-|ws-listen-out-|ws-client-listen-in-|ws-client-listen-out-|ws-emit-in-|ws-emit-out-|ws-client-emit-in-|ws-client-emit-out-)/;

/**
 * Sorts service step reference nodes in a stable, logical order:
 * 1. Custom stackOrder if present
 * 2. Execution order in endpoint.pipelineSteps (or listener.pipelineSteps) if matched
 * 3. Stable alphabetical by label
 */
export function sortServiceStepNodes(
  steps: BackendNode[],
  serviceNode?: BackendNode | null,
  endpointId?: string | null,
): BackendNode[] {
  const rawEndpoints = serviceNode?.data?.endpoints;
  const endpoint =
    endpointId && Array.isArray(rawEndpoints)
      ? rawEndpoints.find(
          (e): e is Endpoint =>
            Boolean(e && typeof e === "object" && "id" in e && e.id === endpointId),
        )
      : undefined;
  const rawListeners = [
    ...(Array.isArray(serviceNode?.data?.listeners) ? serviceNode.data.listeners : []),
    ...(Array.isArray(serviceNode?.data?.clientListeners) ? serviceNode.data.clientListeners : []),
    ...(Array.isArray(serviceNode?.data?.webSocketListeners) ? serviceNode.data.webSocketListeners : []),
  ];
  const matchedListener =
    !endpoint && endpointId
      ? rawListeners.find(
          (l) => Boolean(l && typeof l === "object" && "id" in l && l.id === endpointId),
        )
      : undefined;
  const pipelineSteps = endpoint?.pipelineSteps || matchedListener?.pipelineSteps || [];

  return [...steps].sort((a, b) => {
    const orderA = typeof a.data?.stackOrder === "number" ? a.data.stackOrder : undefined;
    const orderB = typeof b.data?.stackOrder === "number" ? b.data.stackOrder : undefined;

    if (orderA !== undefined && orderB !== undefined && orderA !== orderB) {
      return orderA - orderB;
    }
    if (orderA !== undefined && orderB === undefined) return -1;
    if (orderB !== undefined && orderA === undefined) return 1;

    // Compare by index in endpoint.pipelineSteps
    if (pipelineSteps.length > 0) {
      const idxA = pipelineSteps.findIndex(
        (ps) =>
          ps.dbRefNodeId === a.id ||
          ps.storageNodeId === a.id ||
          ps.transformerNodeId === a.id ||
          ps.tableNodeId === a.id ||
          ps.langGraphTargetNodeId === a.id ||
          ps.name === a.data?.label ||
          (a.type === "transformer_ref" && ps.transformerNodeId === a.data?.transformerRef),
      );
      const idxB = pipelineSteps.findIndex(
        (ps) =>
          ps.dbRefNodeId === b.id ||
          ps.storageNodeId === b.id ||
          ps.transformerNodeId === b.id ||
          ps.tableNodeId === b.id ||
          ps.langGraphTargetNodeId === b.id ||
          ps.name === b.data?.label ||
          (b.type === "transformer_ref" && ps.transformerNodeId === b.data?.transformerRef),
      );

      if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
        return idxA - idxB;
      }
      if (idxA !== -1 && idxB === -1) return -1;
      if (idxB !== -1 && idxA === -1) return 1;
    }

    const labelA = (a.data?.label || "").trim().toLowerCase();
    const labelB = (b.data?.label || "").trim().toLowerCase();
    return labelA.localeCompare(labelB);
  });
}

/**
 * Builds a map of stacked hand info for all service step nodes (langgraph, transformer_ref, db_ref, etc.)
 * connected to service or webPage nodes.
 */
export function buildServiceStepHandMap(
  nodes: BackendNode[],
  edges: BackendEdge[],
): Map<string, ServiceStepHandItem> {
  const nodeById = new Map<string, BackendNode>();
  const serviceNodes: BackendNode[] = [];
  for (const n of nodes) {
    nodeById.set(n.id, n);
    if (n.type === "service" || n.type === "webPage" || n.type === "websocket") {
      serviceNodes.push(n);
    }
  }
  const edgesByNodeId = new Map<string, BackendEdge[]>();
  for (const e of edges) {
    let sList = edgesByNodeId.get(e.source);
    if (!sList) edgesByNodeId.set(e.source, (sList = []));
    sList.push(e);
    if (e.target !== e.source) {
      let tList = edgesByNodeId.get(e.target);
      if (!tList) edgesByNodeId.set(e.target, (tList = []));
      tList.push(e);
    }
  }
  const stepHandMap = new Map<string, ServiceStepHandItem>();

  serviceNodes.forEach((serviceNode) => {
    const rawExpanded = serviceNode.data?.expandedStepStacks;
    const expandedStepStacks: string[] = Array.isArray(rawExpanded)
      ? rawExpanded.filter((item): item is string => typeof item === "string")
      : [];

    const nodeEdges = edgesByNodeId.get(serviceNode.id) || [];
    const stackGroups = new Map<string, BackendNode[]>();
    for (const e of nodeEdges) {
      const isSrc = e.source === serviceNode.id;
      const otherId = isSrc ? e.target : e.source;
      const otherNode = nodeById.get(otherId);
      if (!otherNode || !SERVICE_STEP_NODE_TYPES.has(otherNode.type || "")) continue;

      const stackKey = getRefStackGroupKey(otherNode.type);

      const existingGroup = stackGroups.get(stackKey);
      if (existingGroup) {
        if (!existingGroup.some((n) => n.id === otherNode.id)) {
          existingGroup.push(otherNode);
        }
      } else {
        stackGroups.set(stackKey, [otherNode]);
      }
    }

    stackGroups.forEach((stepNodes, stackKey) => {
      if (stepNodes.length > 1) {
        const isStacked = !expandedStepStacks.includes(stackKey);
        const sorted = sortServiceStepNodes(stepNodes, serviceNode, null);
        sorted.forEach((step, idx) => {
          stepHandMap.set(step.id, {
            cardIndex: idx,
            totalCards: sorted.length,
            isStacked,
          });
        });
      }
    });
  });

  return stepHandMap;
}

const SERVICE_TARGET_NODE_TYPES = new Set(["service", "webPage", "websocket"]);

/**
 * Brings a service-step card (`db_ref`, `transformer_ref`, `redis-cache`, `langgraph`, etc.)
 * to the front of its stack (if stacked) and selects it in the canvas store.
 */
export function bringServiceStepCardToFront(
  nodeId: string,
  { selectAllExclusive = true }: { selectAllExclusive?: boolean } = {},
): boolean {
  const store = useBackendCanvasStore.getState();
  const { nodes, edges, updateNode, onNodesChange } = store;
  const currentNode = nodes.find((n) => n.id === nodeId);
  if (!currentNode || !SERVICE_STEP_NODE_TYPES.has(currentNode.type || "")) {
    return false;
  }

  const serviceEdge = edges.find((e) => {
    if (e.source === nodeId) {
      const target = nodes.find((n) => n.id === e.target);
      return Boolean(target && SERVICE_TARGET_NODE_TYPES.has(target.type || ""));
    }
    if (e.target === nodeId) {
      const source = nodes.find((n) => n.id === e.source);
      return Boolean(source && SERVICE_TARGET_NODE_TYPES.has(source.type || ""));
    }
    return false;
  });

  if (serviceEdge) {
    const serviceId =
      serviceEdge.source === nodeId ? serviceEdge.target : serviceEdge.source;
    const connectedServiceNode = nodes.find((n) => n.id === serviceId);
    const stackKey = getRefStackGroupKey(currentNode.type);
    const expandedList = Array.isArray(connectedServiceNode?.data?.expandedStepStacks)
      ? connectedServiceNode.data.expandedStepStacks
      : [];
    const isStackExpanded = expandedList.includes(stackKey);

    if (connectedServiceNode && !isStackExpanded) {
      const connectedEdges = edges.filter((e) => {
        const isSrc = e.source === connectedServiceNode.id;
        const isTgt = e.target === connectedServiceNode.id;
        if (!isSrc && !isTgt) return false;
        const otherId = isSrc ? e.target : e.source;
        const otherNode = nodes.find((n) => n.id === otherId);
        if (!otherNode || !SERVICE_STEP_NODE_TYPES.has(otherNode.type || "")) return false;
        return getRefStackGroupKey(otherNode.type) === stackKey;
      });
      const stepIds = new Set(
        connectedEdges.map((e) =>
          e.source === connectedServiceNode.id ? e.target : e.source,
        ),
      );
      const siblingSteps = sortServiceStepNodes(
        nodes.filter((n) => SERVICE_STEP_NODE_TYPES.has(n.type || "") && stepIds.has(n.id)),
        connectedServiceNode,
        null,
      );

      if (siblingSteps.length > 1) {
        const currentIndex = siblingSteps.findIndex((s) => s.id === nodeId);
        if (currentIndex !== -1 && currentIndex !== siblingSteps.length - 1) {
          const nextSteps = siblingSteps.filter((s) => s.id !== nodeId);
          const thisCard = siblingSteps[currentIndex];
          if (thisCard) {
            nextSteps.push(thisCard);
            const baseX = siblingSteps[0]?.position?.x ?? 0;
            const baseY = siblingSteps[0]?.position?.y ?? 0;

            nextSteps.forEach((step, idx) => {
              updateNode(step.id, {
                position: {
                  x: baseX + idx * STEP_CARD_HEADER_OFFSET_X,
                  y: baseY + idx * STEP_CARD_HEADER_OFFSET_Y,
                },
                data: {
                  ...step.data,
                  stackOrder: idx,
                },
              });
            });
          }
        }
      }
    }
  }

  const targetNodes = selectAllExclusive
    ? nodes
    : nodes.filter((n) => SERVICE_STEP_NODE_TYPES.has(n.type || ""));
  const selectChanges: NodeChange[] = targetNodes.map((n) => ({
    type: "select",
    id: n.id,
    selected: n.id === nodeId,
  }));
  onNodesChange(selectChanges);
  return true;
}

/**
 * Hook for service step reference nodes (db_ref, transformer_ref, redis-cache, langgraph)
 * to manage their hand-of-cards stack status on the left of their service node.
 */
export function useServiceStepHandLayout(
  nodeId: string,
  nodes: BackendNode[],
  edges: BackendEdge[],
  updateNode: (id: string, changes: Partial<BackendNode>) => void,
): ServiceStepHandLayoutInfo {
  // Find edge connecting this node to a service, webPage, or websocket node
  const serviceEdge = useMemo(() => {
    return edges.find((e) => {
      if (e.source === nodeId) {
        const target = nodes.find((n) => n.id === e.target);
        return target?.type === "service" || target?.type === "webPage" || target?.type === "websocket";
      }
      if (e.target === nodeId) {
        const source = nodes.find((n) => n.id === e.source);
        return source?.type === "service" || source?.type === "webPage" || source?.type === "websocket";
      }
      return false;
    });
  }, [edges, nodes, nodeId]);

  const connectedServiceNode = useMemo(() => {
    if (!serviceEdge) return null;
    const sId = serviceEdge.source === nodeId ? serviceEdge.target : serviceEdge.source;
    return nodes.find((n) => n.id === sId && (n.type === "service" || n.type === "webPage" || n.type === "websocket")) || null;
  }, [serviceEdge, nodes, nodeId]);

  const targetEndpointId = useMemo(() => {
    if (!serviceEdge || !connectedServiceNode) return null;
    const serviceHandle =
      serviceEdge.source === connectedServiceNode.id
        ? serviceEdge.sourceHandle
        : serviceEdge.targetHandle;
    if (!serviceHandle) return null;
    return serviceHandle.replace(STEP_HANDLE_PREFIX_RE, "");
  }, [serviceEdge, connectedServiceNode]);

  const currentNode = useMemo(
    () => nodes.find((n) => n.id === nodeId) || null,
    [nodes, nodeId],
  );

  const stackKey = useMemo(
    () => getRefStackGroupKey(currentNode?.type),
    [currentNode?.type],
  );

  // Find all sibling step nodes connected to the same service node & type category
  const siblingSteps = useMemo(() => {
    if (!connectedServiceNode) return [];
    const connectedEdges = edges.filter((e) => {
      const isSrc = e.source === connectedServiceNode.id;
      const isTgt = e.target === connectedServiceNode.id;
      if (!isSrc && !isTgt) return false;
      const otherId = isSrc ? e.target : e.source;
      const otherNode = nodes.find((n) => n.id === otherId);
      if (!otherNode || !SERVICE_STEP_NODE_TYPES.has(otherNode.type || "")) return false;
      return getRefStackGroupKey(otherNode.type) === stackKey;
    });

    const stepIds = new Set(
      connectedEdges.map((e) =>
        e.source === connectedServiceNode.id ? e.target : e.source,
      ),
    );
    const stepNodes = nodes.filter(
      (n) => SERVICE_STEP_NODE_TYPES.has(n.type || "") && stepIds.has(n.id),
    );

    return sortServiceStepNodes(stepNodes, connectedServiceNode, null);
  }, [connectedServiceNode, stackKey, edges, nodes]);

  const cardIndex = useMemo(() => {
    const idx = siblingSteps.findIndex((s) => s.id === nodeId);
    return idx >= 0 ? idx : 0;
  }, [siblingSteps, nodeId]);

  const totalCards = siblingSteps.length;
  const hasMultipleCards = totalCards > 1;

  const isStackExpanded = useMemo(() => {
    if (!connectedServiceNode) return false;
    const expandedList = Array.isArray(connectedServiceNode.data?.expandedStepStacks)
      ? connectedServiceNode.data.expandedStepStacks
      : [];
    return expandedList.includes(stackKey);
  }, [connectedServiceNode, stackKey]);

  const isStacked = hasMultipleCards && !isStackExpanded;

  // Auto-pack / re-align cards if offsets drift
  React.useEffect(() => {
    if (
      cardIndex !== 0 ||
      !hasMultipleCards ||
      isStackExpanded ||
      !connectedServiceNode
    )
      return;

    const firstCard = siblingSteps[0];
    const secondCard = siblingSteps[1];
    if (!firstCard?.position || !secondCard?.position) return;

    const deltaY = secondCard.position.y - firstCard.position.y;
    const deltaX = secondCard.position.x - firstCard.position.x;
    const needsAlignment =
      Math.abs(deltaY - STEP_CARD_HEADER_OFFSET_Y) > 5 ||
      Math.abs(deltaX - STEP_CARD_HEADER_OFFSET_X) > 2;

    if (needsAlignment) {
      const baseX = Math.max(...siblingSteps.map((s) => s.position?.x ?? firstCard.position.x));
      const baseY = Math.min(...siblingSteps.map((s) => s.position?.y ?? firstCard.position.y));
      siblingSteps.forEach((step, idx) => {
        updateNode(step.id, {
          position: {
            x: baseX + idx * STEP_CARD_HEADER_OFFSET_X,
            y: baseY + idx * STEP_CARD_HEADER_OFFSET_Y,
          },
        });
      });
    }
  }, [
    cardIndex,
    hasMultipleCards,
    isStackExpanded,
    connectedServiceNode,
    siblingSteps,
    updateNode,
  ]);

  const selectCard = useCallback(
    (targetIndex: number) => {
      if (targetIndex < 0 || targetIndex >= siblingSteps.length) return;
      const targetNode = siblingSteps[targetIndex];
      if (!targetNode) return;

      const store = useBackendCanvasStore.getState();
      const selectChanges: NodeChange[] = nodes
        .filter((n) => SERVICE_STEP_NODE_TYPES.has(n.type || ""))
        .map((n) => ({
          type: "select",
          id: n.id,
          selected: n.id === targetNode.id,
        }));
      store.onNodesChange(selectChanges);
    },
    [siblingSteps, nodes],
  );

  const moveCard = useCallback(
    (direction: "up" | "down") => {
      if (siblingSteps.length <= 1) return;
      const currentIndex = siblingSteps.findIndex((s) => s.id === nodeId);
      if (currentIndex === -1) return;

      const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
      if (targetIndex < 0 || targetIndex >= siblingSteps.length) return;

      const nextSteps = [...siblingSteps];
      const currentCard = nextSteps[currentIndex];
      const targetCard = nextSteps[targetIndex];
      if (!currentCard || !targetCard) return;

      nextSteps[currentIndex] = targetCard;
      nextSteps[targetIndex] = currentCard;

      const baseX = siblingSteps[0]?.position?.x ?? 0;
      const baseY = siblingSteps[0]?.position?.y ?? 0;

      nextSteps.forEach((step, idx) => {
        updateNode(step.id, {
          position: {
            x: baseX + idx * STEP_CARD_HEADER_OFFSET_X,
            y: baseY + idx * STEP_CARD_HEADER_OFFSET_Y,
          },
          data: {
            ...step.data,
            stackOrder: idx,
          },
        });
      });

      const store = useBackendCanvasStore.getState();
      const selectChanges: NodeChange[] = nodes
        .filter((n) => SERVICE_STEP_NODE_TYPES.has(n.type || ""))
        .map((n) => ({
          type: "select",
          id: n.id,
          selected: n.id === nodeId,
        }));
      store.onNodesChange(selectChanges);
    },
    [siblingSteps, nodeId, updateNode, nodes],
  );

  const bringCardToFront = useCallback(() => {
    bringServiceStepCardToFront(nodeId, { selectAllExclusive: false });
  }, [nodeId]);

  const toggleStack = useCallback(() => {
    if (!connectedServiceNode) return;
    const currentExpanded = Array.isArray(connectedServiceNode.data?.expandedStepStacks)
      ? connectedServiceNode.data.expandedStepStacks
      : [];
    const isNowExpanded = currentExpanded.includes(stackKey);
    const nextExpanded = isNowExpanded
      ? currentExpanded.filter((k: string) => k !== stackKey)
      : [...currentExpanded, stackKey];

    updateNode(connectedServiceNode.id, {
      data: {
        ...connectedServiceNode.data,
        expandedStepStacks: nextExpanded,
      },
    });

    const baseX = siblingSteps[0]?.position?.x ?? 0;
    const baseY = siblingSteps[0]?.position?.y ?? 0;

    if (!isNowExpanded) {
      // Fan out steps vertically
      siblingSteps.forEach((step, idx) => {
        updateNode(step.id, {
          position: {
            x: baseX,
            y: baseY + idx * STEP_CARD_EXPANDED_GAP_Y,
          },
        });
      });
    } else {
      // Collapse back to deck
      siblingSteps.forEach((step, idx) => {
        updateNode(step.id, {
          position: {
            x: baseX + idx * STEP_CARD_HEADER_OFFSET_X,
            y: baseY + idx * STEP_CARD_HEADER_OFFSET_Y,
          },
        });
      });
    }
  }, [connectedServiceNode, stackKey, siblingSteps, updateNode]);

  return {
    connectedServiceNode,
    targetEndpointId,
    siblingSteps,
    cardIndex,
    totalCards,
    hasMultipleCards,
    isStacked,
    isStackExpanded,
    toggleStack,
    selectCard,
    moveCard,
    bringCardToFront,
  };
}
