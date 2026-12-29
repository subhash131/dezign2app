import { useCallback, useEffect, useRef } from "react";
import { useReactFlow } from "@xyflow/react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { isSchemaNodeType } from "@/lib/stores/backendCanvas/node/types";
import {
  type LayoutNode,
  type LayoutEdge,
  type PositionNodeChange,
  type HandleLayoutOptions,
  type UseAutoLayoutOptions,
  type UseArchitectureAutoLayoutOptions,
  type UseSchemaAutoLayoutOptions,
  type UseLangGraphAutoLayoutOptions,
  type LayoutNodeLike,
  type LayoutEdgeLike,
} from "./auto-layout/types";

import { performSchemaLayout } from "./auto-layout/schemaLayout";
import { performArchitectureLayout, getArchitectureFlowNodes } from "./auto-layout/architectureLayout";
import { performLangGraphLayout, getLangGraphFlowNodes } from "./auto-layout/langGraphLayout";
import { panToTargetNodes } from "./auto-layout/focusViewport";
import {
  computeWebAppCenterViewport,
  getArchitectureNodesFromStore,
  type ViewportSize,
  type CanvasViewportInsets,
  type WebAppCenteredViewport,
} from "./auto-layout/webAppViewport";

export { getLangGraphFlowNodes, getArchitectureFlowNodes, computeWebAppCenterViewport };

export type {
  LayoutNode,
  LayoutEdge,
  PositionNodeChange,
  HandleLayoutOptions,
  UseAutoLayoutOptions,
  UseArchitectureAutoLayoutOptions,
  UseSchemaAutoLayoutOptions,
  UseLangGraphAutoLayoutOptions,
  LayoutNodeLike,
  LayoutEdgeLike,
  ViewportSize,
  CanvasViewportInsets,
  WebAppCenteredViewport,
};

export interface AiAutoLayoutEventDetail {
  projectId?: string;
  addedNodeIds?: string[];
  manual?: boolean;
}

export interface UseAiAutoLayoutListenerOptions {
  projectId: string;
  view: "architecture" | "schema";
  handleLayout: (direction?: string, layoutOptions?: HandleLayoutOptions) => void;
}

/**
 * Listens for `canvas:ai-run-auto-layout` events and runs auto-layout ONLY when
 * nodes were added (or when manually triggered from the chat chip), panning the
 * viewport directly onto the newly added node(s).
 */
export function useAiAutoLayoutListener({
  projectId,
  view,
  handleLayout,
}: UseAiAutoLayoutListenerOptions): void {
  const handleLayoutRef = useRef(handleLayout);
  handleLayoutRef.current = handleLayout;

  useEffect(() => {
    let settleTimerId: ReturnType<typeof setTimeout> | null = null;
    let waitTimerId: ReturnType<typeof setTimeout> | null = null;
    let unsubscribeStore: (() => void) | null = null;

    const cleanupPending = () => {
      if (settleTimerId) {
        clearTimeout(settleTimerId);
        settleTimerId = null;
      }
      if (waitTimerId) {
        clearTimeout(waitTimerId);
        waitTimerId = null;
      }
      if (unsubscribeStore) {
        unsubscribeStore();
        unsubscribeStore = null;
      }
    };

    const onAiAutoLayout = (event: Event) => {
      const customEvent = event as CustomEvent<AiAutoLayoutEventDetail>;
      const detail = customEvent.detail;
      if (detail?.projectId && detail.projectId !== projectId) {
        return;
      }

      cleanupPending();

      if (detail?.manual) {
        settleTimerId = setTimeout(() => {
          handleLayoutRef.current("LR");
        }, 150);
        return;
      }

      const rawAddedIds = Array.isArray(detail?.addedNodeIds)
        ? detail.addedNodeIds.filter(
            (id): id is string => typeof id === "string" && id.trim().length > 0,
          )
        : [];

      // Automatic AI auto-layout runs strictly when new nodes were added
      if (rawAddedIds.length === 0) {
        return;
      }

      const addedIdSet = new Set(rawAddedIds);

      const getMatchingViewNodeIds = () => {
        const storeNodes = useBackendCanvasStore.getState().nodes;
        return storeNodes
          .filter((n) => {
            if (!addedIdSet.has(n.id)) return false;
            return view === "schema"
              ? isSchemaNodeType(n.type)
              : !isSchemaNodeType(n.type);
          })
          .map((n) => n.id);
      };

      const areAllAddedNodesInStore = () => {
        const storeNodeIds = new Set(
          useBackendCanvasStore.getState().nodes.map((n) => n.id),
        );
        return rawAddedIds.every((id) => storeNodeIds.has(id));
      };

      const runWithFocus = () => {
        cleanupPending();
        const viewAddedIds = getMatchingViewNodeIds();
        if (viewAddedIds.length === 0) {
          return;
        }
        settleTimerId = setTimeout(() => {
          handleLayoutRef.current("LR", { focusNodeIds: viewAddedIds });
        }, 150);
      };

      if (areAllAddedNodesInStore()) {
        runWithFocus();
        return;
      }

      unsubscribeStore = useBackendCanvasStore.subscribe(() => {
        if (areAllAddedNodesInStore()) {
          runWithFocus();
        }
      });

      // Fallback in case some added IDs belong to another view or take longer to sync
      waitTimerId = setTimeout(() => {
        runWithFocus();
      }, 2200);
    };

    window.addEventListener("canvas:ai-run-auto-layout", onAiAutoLayout);
    return () => {
      window.removeEventListener("canvas:ai-run-auto-layout", onAiAutoLayout);
      cleanupPending();
    };
  }, [projectId, view]);
}

/**
 * Merges live React Flow `measured` dimensions into store nodes so auto-layout
 * uses actual rendered node heights/widths (e.g. expanded db_ref operation lists)
 * even when the Zustand store does not persist `measured`.
 */
function mergeMeasuredDimensions(
  storeNodes: LayoutNode[],
  rfNodes: LayoutNodeLike[],
): LayoutNode[] {
  if (rfNodes.length === 0) return storeNodes;
  const measuredById = new Map<string, { width?: number; height?: number }>();
  rfNodes.forEach((rfNode) => {
    if (
      rfNode.measured &&
      typeof rfNode.measured.width === "number" &&
      typeof rfNode.measured.height === "number" &&
      rfNode.measured.width > 0 &&
      rfNode.measured.height > 0
    ) {
      measuredById.set(rfNode.id, rfNode.measured);
    }
  });
  if (measuredById.size === 0) return storeNodes;
  return storeNodes.map((node) => {
    const rfMeasured = measuredById.get(node.id);
    return rfMeasured ? { ...node, measured: rfMeasured } : node;
  });
}

/**
 * Dedicated Auto Layout Hook for Schema View (Database & Entity Tables)
 */
export function useSchemaAutoLayout(options?: UseSchemaAutoLayoutOptions) {
  const { fitView, getNodes } = useReactFlow();

  const handleLayout = useCallback(
    (direction: string = "LR", layoutOptions?: HandleLayoutOptions) => {
      const currentStore = useBackendCanvasStore.getState();
      const rawNodes: LayoutNode[] =
        options?.nodes ??
        currentStore.nodes.filter(
          (n) =>
            n.type === "entity" ||
            n.type === "database" ||
            n.type === "redis_instance" ||
            n.type === "redis_schema" ||
            n.type === "group",
        );
      const nodes = mergeMeasuredDimensions(rawNodes, getNodes());
      const edges: LayoutEdge[] =
        options?.edges && options.edges.length > 0
          ? options.edges
          : currentStore.edges.filter(
              (e) =>
                e.type === "foreign-key" ||
                e.type === "database-connection" ||
                e.type === "connection",
            );
      const onNodesChange = options?.onNodesChange ?? currentStore.onNodesChange;

      performSchemaLayout({
        nodes,
        edges,
        onNodesChange,
        fitView,
        direction,
        focusNodeIds: layoutOptions?.focusNodeIds,
      });
    },
    [options?.nodes, options?.edges, options?.onNodesChange, fitView, getNodes],
  );

  const panToNodes = useCallback(
    (
      nodeIds: string[],
      fitOptions?: { duration?: number; padding?: number; maxZoom?: number },
    ) => {
      const currentStore = useBackendCanvasStore.getState();
      const targetNodes: LayoutNodeLike[] =
        options?.nodes ??
        currentStore.nodes.filter(
          (n) =>
            n.type === "entity" ||
            n.type === "database" ||
            n.type === "redis_instance" ||
            n.type === "redis_schema" ||
            n.type === "group",
        );
      panToTargetNodes({ fitView, nodes: targetNodes, nodeIds, fitOptions });
    },
    [options?.nodes, fitView],
  );

  return { handleLayout, panToNodes };
}

export interface PanToWebAppOptions {
  duration?: number;
  viewportSize?: ViewportSize;
  insets?: CanvasViewportInsets;
  minZoom?: number;
  maxZoom?: number;
  nodes?: LayoutNodeLike[];
}

/**
 * Dedicated Auto Layout Hook for Canvas Graph View (Services, Microservices, Gateways, Queues, etc.)
 */
export function useArchitectureAutoLayout(options?: UseArchitectureAutoLayoutOptions) {
  const { fitView, setViewport, getNodes } = useReactFlow();

  const handleLayout = useCallback(
    (direction: string = "LR", layoutOptions?: HandleLayoutOptions) => {
      const currentStore = useBackendCanvasStore.getState();
      const rawNodes: LayoutNode[] =
        options?.nodes ??
        currentStore.nodes.filter(
          (n) =>
            n.type !== "group" &&
            n.type !== "entity" &&
            n.type !== "database" &&
            n.type !== "redis_instance" &&
            n.type !== "redis_schema",
        );
      const nodes = mergeMeasuredDimensions(rawNodes, getNodes());
      const edges: LayoutEdge[] =
        options?.edges ??
        currentStore.edges.filter(
          (e) =>
            e.type !== "database-connection" &&
            e.type !== "foreign-key" &&
            e.type !== "transformer-reference" &&
            e.type !== "storage-reference" &&
            e.type !== "reference",
        );
      const onNodesChange = options?.onNodesChange ?? currentStore.onNodesChange;

      const storeEndpoints = currentStore.endpoints;
      const storeEvents = [...currentStore.events];
      currentStore.endpoints.forEach((ep) => {
        ep.publishedEvents?.forEach((pev) => {
          storeEvents.push({ ...pev, nodeId: ep.nodeId, variant: "publish" as const });
        });
      });

      performArchitectureLayout({
        nodes,
        edges,
        onNodesChange,
        fitView,
        direction,
        storeEndpoints,
        storeEvents,
        focusNodeIds: layoutOptions?.focusNodeIds,
      });
    },
    [options?.nodes, options?.edges, options?.onNodesChange, fitView, getNodes],
  );

  const panToNodes = useCallback(
    (
      nodeIds: string[],
      fitOptions?: { duration?: number; padding?: number; maxZoom?: number },
    ) => {
      const currentStore = useBackendCanvasStore.getState();
      const targetNodes: LayoutNodeLike[] =
        options?.nodes ??
        currentStore.nodes.filter(
          (n) =>
            n.type !== "group" &&
            n.type !== "entity" &&
            n.type !== "database" &&
            n.type !== "redis_instance" &&
            n.type !== "redis_schema",
        );
      panToTargetNodes({ fitView, nodes: targetNodes, nodeIds, fitOptions });
    },
    [options?.nodes, fitView],
  );

  const panToFlow = useCallback(
    (fitOptions?: { duration?: number; padding?: number; maxZoom?: number }) => {
      const currentStore = useBackendCanvasStore.getState();
      const rawNodes: LayoutNode[] =
        options?.nodes ??
        currentStore.nodes.filter(
          (n) =>
            n.type !== "group" &&
            n.type !== "entity" &&
            n.type !== "database" &&
            n.type !== "redis_instance" &&
            n.type !== "redis_schema",
        );
      const nodes = mergeMeasuredDimensions(rawNodes, getNodes());
      const edges: LayoutEdge[] =
        options?.edges ??
        currentStore.edges.filter(
          (e) =>
            e.type !== "database-connection" &&
            e.type !== "foreign-key" &&
            e.type !== "transformer-reference" &&
            e.type !== "storage-reference" &&
            e.type !== "reference",
        );
      const flowNodes = getArchitectureFlowNodes(nodes, edges);
      const targetNodes = flowNodes.length > 0 ? flowNodes : nodes;
      fitView({
        nodes: targetNodes.map((n) => ({ id: n.id })),
        duration: fitOptions?.duration ?? 300,
        padding: fitOptions?.padding ?? 0.2,
        maxZoom: fitOptions?.maxZoom ?? 0.85,
      });
    },
    [options?.nodes, options?.edges, fitView],
  );

  const panToWebApp = useCallback(
    (panOptions?: PanToWebAppOptions): boolean => {
      const currentStore = useBackendCanvasStore.getState();
      const rfNodes = getNodes();
      const candidateNodes: LayoutNodeLike[] =
        panOptions?.nodes ??
        (rfNodes.length > 0
          ? rfNodes
          : options?.nodes ?? getArchitectureNodesFromStore(currentStore.nodes));

      const candidateEdges: LayoutEdge[] =
        options?.edges ??
        currentStore.edges.filter(
          (e) =>
            e.type !== "database-connection" &&
            e.type !== "foreign-key" &&
            e.type !== "transformer-reference" &&
            e.type !== "storage-reference" &&
            e.type !== "reference",
        );

      const viewportSize: ViewportSize =
        panOptions?.viewportSize ??
        (typeof window !== "undefined"
          ? { width: window.innerWidth, height: window.innerHeight }
          : { width: 1440, height: 900 });

      const targetViewport = computeWebAppCenterViewport({
        nodes: candidateNodes,
        edges: candidateEdges,
        viewportSize,
        insets: panOptions?.insets,
        minZoom: panOptions?.minZoom,
        maxZoom: panOptions?.maxZoom,
      });

      if (!targetViewport) {
        panToFlow({ duration: panOptions?.duration });
        return false;
      }

      setViewport(
        {
          x: targetViewport.x,
          y: targetViewport.y,
          zoom: targetViewport.zoom,
        },
        { duration: panOptions?.duration ?? 300 },
      );
      return true;
    },
    [options?.nodes, options?.edges, getNodes, setViewport, panToFlow],
  );

  return { handleLayout, panToFlow, panToWebApp, panToNodes };
}

/**
 * Dedicated Auto Layout Hook for LangGraph Studio View
 */
export function useLangGraphAutoLayout<
  TNode extends LayoutNodeLike = LayoutNodeLike,
  TEdge extends LayoutEdgeLike = LayoutEdgeLike,
>(options?: UseLangGraphAutoLayoutOptions<TNode, TEdge>) {
  const { fitView } = useReactFlow();

  const nodes: TNode[] = options?.nodes ?? [];
  const edges: TEdge[] = options?.edges ?? [];
  const onNodesChange = options?.onNodesChange;

  const panToFlow = useCallback(
    (fitOptions?: { duration?: number; padding?: number; maxZoom?: number }) => {
      const flowNodes = getLangGraphFlowNodes(nodes, edges);
      const targetNodes = flowNodes.length > 0 ? flowNodes : nodes;
      fitView({
        nodes: targetNodes.map((n) => ({ id: n.id })),
        duration: fitOptions?.duration ?? 300,
        padding: fitOptions?.padding ?? 0.2,
        maxZoom: fitOptions?.maxZoom ?? 0.85,
      });
    },
    [nodes, edges, fitView],
  );

  const panToNodes = useCallback(
    (
      nodeIds: string[],
      fitOptions?: { duration?: number; padding?: number; maxZoom?: number },
    ) => {
      panToTargetNodes({ fitView, nodes, nodeIds, fitOptions });
    },
    [nodes, fitView],
  );

  const handleLayout = useCallback(
    (direction: string = "LR", layoutOptions?: HandleLayoutOptions) => {
      performLangGraphLayout({
        nodes,
        edges,
        onNodesChange,
        fitView,
        direction,
        focusNodeIds: layoutOptions?.focusNodeIds,
      });
    },
    [nodes, edges, onNodesChange, fitView],
  );

  return { handleLayout, panToFlow, panToNodes };
}

/**
 * Unified Auto Layout Hook with automatic view strategy dispatching
 */
export function useAutoLayout(options?: UseAutoLayoutOptions) {
  const { fitView, getNodes } = useReactFlow();

  const handleLayout = useCallback(
    (direction: string = "LR", layoutOptions?: HandleLayoutOptions) => {
      const currentStore = useBackendCanvasStore.getState();
      const rawNodes: LayoutNode[] = options?.nodes ?? currentStore.nodes;
      const nodes = mergeMeasuredDimensions(rawNodes, getNodes());
      const edges: LayoutEdge[] = options?.edges ?? currentStore.edges;
      const onNodesChange = options?.onNodesChange ?? currentStore.onNodesChange;

      const nonHeadNodes = nodes.filter(
        (n) =>
          n.type !== "api_endpoint" &&
          n.type !== "event_item" &&
          n.type !== "types",
      );

      const isSchemaView =
        options?.layoutType === "schema" ||
        currentStore.canvasView === "schema" ||
        (nonHeadNodes.length > 0 &&
          nonHeadNodes.every(
            (n) =>
              n.type === "entity" ||
              n.type === "database" ||
              n.type === "redis_instance" ||
              n.type === "redis_schema" ||
              n.type === "group",
          ));

      const isLangArchitectureView =
        options?.layoutType === "langgraph" ||
        nonHeadNodes.some(
          (n) =>
            n.type === "step" ||
            n.type === "langgraph_agent" ||
            n.type === "langgraph_node" ||
            n.type === "start" ||
            n.id === "START" ||
            n.id === "STATE_GLOBAL" ||
            n.id === "CHECKPOINTER" ||
            n.type === "state_global" ||
            n.type === "langgraph_memory",
        );

      if (isSchemaView) {
        performSchemaLayout({
          nodes,
          edges,
          onNodesChange,
          fitView,
          direction,
          focusNodeIds: layoutOptions?.focusNodeIds,
        });
      } else if (isLangArchitectureView) {
        performLangGraphLayout({
          nodes,
          edges,
          onNodesChange,
          fitView,
          direction,
          focusNodeIds: layoutOptions?.focusNodeIds,
        });
      } else {
        const storeEndpoints = currentStore.endpoints;
        const storeEvents = [...currentStore.events];
        currentStore.endpoints.forEach((ep) => {
          ep.publishedEvents?.forEach((pev) => {
            storeEvents.push({ ...pev, nodeId: ep.nodeId, variant: "publish" as const });
          });
        });

        performArchitectureLayout({
          nodes,
          edges,
          onNodesChange,
          fitView,
          direction,
          storeEndpoints,
          storeEvents,
          focusNodeIds: layoutOptions?.focusNodeIds,
        });
      }
    },
    [options?.nodes, options?.edges, options?.onNodesChange, options?.layoutType, fitView, getNodes],
  );

  const panToNodes = useCallback(
    (
      nodeIds: string[],
      fitOptions?: { duration?: number; padding?: number; maxZoom?: number },
    ) => {
      const currentStore = useBackendCanvasStore.getState();
      const targetNodes: LayoutNodeLike[] = options?.nodes ?? currentStore.nodes;
      panToTargetNodes({ fitView, nodes: targetNodes, nodeIds, fitOptions });
    },
    [options?.nodes, fitView],
  );

  return { handleLayout, panToNodes };
}
