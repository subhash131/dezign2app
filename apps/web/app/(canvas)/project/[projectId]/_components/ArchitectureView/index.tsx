import React, { useState, useEffect, useRef } from "react";
import {
  ReactFlow,
  MiniMap,
  Connection,
  Edge,
  useReactFlow,
  useNodesInitialized,
  Node,
} from "@xyflow/react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useSidebarStore, getEffectiveConfigSidebarWidth } from "@/lib/stores/sidebarStore";
import { nodeTypes } from "../backend-nodes/Nodes";
import { canvasEdgeTypes } from "../backend-nodes/CustomEdges";
import { isValidConnection, PageSection, type BackendEdge } from "@workspace/canvas";
import { useCanvasHandlers } from "../hooks/useCanvasHandlers";
import {
  useArchitectureAutoLayout,
  useAiAutoLayoutListener,
  getArchitectureFlowNodes,
} from "../hooks/useAutoLayout";
import { useAutoLayoutShortcut } from "../hooks/useAutoLayoutShortcut";
import { useCanvasKeyboardZoom } from "../hooks/useCanvasKeyboardZoom";
import { TopToolbarPanel } from "./TopToolbarPanel";
import { TestCaseDialogs } from "./TestCaseDialogs";
import { CanvasControls } from "./CanvasControls";
import { useSmoothWheelZoom } from "./useSmoothWheelZoom";
import { useSmoothPan } from "./useSmoothPan";
import { buildPageHandMap, buildStateStoreHandMap, resolveGraphEdgeZIndex } from "./stackLayering";
import {
  buildServiceStepHandMap,
  bringServiceStepCardToFront,
  SERVICE_STEP_NODE_TYPES,
} from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common";
import { healDirectTransformerEdges, resolveWebPageActionInboundHandle } from "@/lib/stores/backendCanvas/edge/handlers/transformerConnect";
import { healOrphanedWebPageEdges } from "@/lib/stores/backendCanvas/edge/handlers/healOrphanedWebPageEdges";

// canvasEdgeTypes is imported from CustomEdges

export interface ArchitectureViewProps {
  projectId: string;
  projectName?: string;
}

export function ArchitectureView({ projectId, projectName }: ArchitectureViewProps) {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const onEdgesChange = useBackendCanvasStore((s) => s.onEdgesChange);
  const onConnect = useBackendCanvasStore((s) => s.onConnect);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);
  const focusNodeRequest = useBackendCanvasStore((s) => s.focusNodeRequest);
  const highlightedNodeId = useBackendCanvasStore((s) => s.highlightedNodeId);
  const highlightedHandle = useBackendCanvasStore((s) => s.highlightedHandle);
  const clearFocusNodeRequest = useBackendCanvasStore(
    (s) => s.clearFocusNodeRequest,
  );
  const clearHighlightedNode = useBackendCanvasStore(
    (s) => s.clearHighlightedNode,
  );

  // Run legacy edge self-healing once on initial load (not on every drag or node movement)
  const hasRunInitialHealRef = useRef(false);
  useEffect(() => {
    if (hasRunInitialHealRef.current || nodes.length === 0) return;
    hasRunInitialHealRef.current = true;
    const hasDirectEdge = edges.some((e) => {
      if (e.type === "transformer-reference" || e.type === "reference") return false;
      const src = nodes.find((n) => n.id === e.source);
      const tgt = nodes.find((n) => n.id === e.target);
      if (!src || !tgt) return false;
      return (
        (src.type === "transformer" && src.data?.scope !== "local" && (tgt.type === "webPage" || tgt.type === "service")) ||
        (tgt.type === "transformer" && tgt.data?.scope !== "local" && (src.type === "webPage" || src.type === "service")) ||
        (src.type === "webPage" && tgt.type === "transformer_ref") ||
        (src.type === "transformer_ref" && tgt.type === "webPage" && e.sourceHandle === "transformer-in")
      );
    });

    const hasInvalidLocalTransformerRef = nodes.some((n) => {
      if (n.type !== "transformer_ref") return false;
      const master = nodes.find(
        (m) =>
          m.id === n.data?.transformerRef ||
          (m.type === "transformer" &&
            (m.data?.functionName === n.data?.transformerRef || m.data?.label === n.data?.transformerRef)),
      );
      return master?.type === "transformer" && master.data?.scope === "local";
    });

    const hasUnconnectedTransformerRef = nodes.some((n) => {
      if (n.type !== "transformer_ref") return false;
      const hasOutgoing = edges.some(
        (e) =>
          e.source === n.id &&
          e.sourceHandle === "transformer-out" &&
          (e.type === "connection" || !e.type),
      );
      const hasIncomingRef = edges.some(
        (e) =>
          e.target === n.id &&
          (e.type === "transformer-reference" || e.type === "reference"),
      );
      return !hasOutgoing || !hasIncomingRef;
    });

    if (hasDirectEdge || hasUnconnectedTransformerRef || hasInvalidLocalTransformerRef) {
      const store = useBackendCanvasStore.getState();
      const healed = healDirectTransformerEdges({
        nodes: store.nodes,
        edges: store.edges,
        pendingEdgeRemovals: store.pendingEdgeRemovals,
        pendingEdgeUpserts: store.pendingEdgeUpserts,
        pendingNodeUpserts: store.pendingNodeUpserts,
        pendingNodeRemovals: store.pendingNodeRemovals,
      });
      if (healed.changed) {
        useBackendCanvasStore.setState({
          nodes: healed.nodes,
          edges: healed.edges,
          pendingEdgeRemovals: healed.pendingEdgeRemovals,
          pendingEdgeUpserts: healed.pendingEdgeUpserts,
          pendingNodeUpserts: healed.pendingNodeUpserts,
          pendingNodeRemovals: healed.pendingNodeRemovals,
        });
      }
    }
  }, [nodes.length, edges.length]);

  const simulationStatus = useSimulationStore((s) => s.status);
  const activeNodeIds = useSimulationStore((s) => s.activeNodeIds);
  const activeEdgeIds = useSimulationStore((s) => s.activeEdgeIds);
  const currentNodeId = useSimulationStore((s) => s.currentNodeId);
  const simulationTrace = useSimulationStore((s) => s.trace);
  const simulationActiveIndex = useSimulationStore((s) => s.activeIndex);
  const selectedCaseId = useSimulationStore((state) => state.selectedCaseId);
  const testCases = useSimulationStore((state) => state.testCases);
  const selectTestCase = useSimulationStore((state) => state.selectTestCase);

  const aiPanelOpen = useSidebarStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const terminalOpen = useSidebarStore((s) => s.terminalOpen);
  const terminalHeight = useSidebarStore((s) => s.terminalHeight);
  const paletteOpen = useSidebarStore((s) => s.paletteOpen);
  const paletteWidth = useSidebarStore((s) => s.paletteWidth);
  const configSidebarWidth = useSidebarStore((s) => s.configSidebarWidth);
  const configSidebarOpen = useSidebarStore((s) => s.configSidebarOpen);
  const isConfigOpen = Boolean(activeConfigItem) || configSidebarOpen;
  const effectiveConfigWidth = getEffectiveConfigSidebarWidth(configSidebarWidth);

  const [caseNameDialog, setCaseNameDialog] = useState<{
    mode: "create" | "rename";
    value: string;
  } | null>(null);
  const [deleteCaseOpen, setDeleteCaseOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const {
    handleNodesChange,
    handleNodeDragStart,
    handleSelectionDragStart,
    handleMoveEnd,
  } = useCanvasHandlers(projectId, "architecture");
  const { fitView, setViewport, zoomIn, viewportInitialized } = useReactFlow();
  const nodesInitialized = useNodesInitialized();

  useSmoothWheelZoom({
    containerRef,
    minZoom: 0.01,
    maxZoom: 3,
    onMoveEnd: handleMoveEnd,
  });

  useSmoothPan({
    containerRef,
    onMoveEnd: handleMoveEnd,
  });

  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);

  const graphNodes = React.useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.type !== "group" &&
          n.type !== "entity" &&
          n.type !== "database" &&
          n.type !== "redis_instance" &&
          n.type !== "redis_schema",
      ),
    [nodes],
  );

  const graphNodeIds = React.useMemo(
    () => new Set(graphNodes.map((n) => n.id)),
    [graphNodes],
  );
  const validEndpointKeys = React.useMemo(() => {
    const keys = new Set(endpoints.map((ep) => `${ep.nodeId}::${ep.id}`));
    nodes.forEach((n) => {
      const nodeEndpoints = Array.isArray(n.data?.endpoints) ? n.data.endpoints : [];
      nodeEndpoints.forEach((ep) => {
        if (ep && typeof ep === "object" && "id" in ep && typeof ep.id === "string") {
          keys.add(`${n.id}::${ep.id}`);
        }
      });
      const routeGroups = Array.isArray(n.data?.routeGroups) ? n.data.routeGroups : [];
      routeGroups.forEach((rg) => {
        if (rg && typeof rg === "object" && "endpoints" in rg && Array.isArray(rg.endpoints)) {
          rg.endpoints.forEach((ep) => {
            if (ep && typeof ep === "object" && "id" in ep && typeof ep.id === "string") {
              keys.add(`${n.id}::${ep.id}`);
            }
          });
        }
      });
    });
    return keys;
  }, [endpoints, nodes]);

  const validEventKeys = React.useMemo(() => {
    const keys = new Set(events.map((ev) => `${ev.nodeId}::${ev.id}`));
    endpoints.forEach((ep) => {
      ep.publishedEvents?.forEach((pev) => {
        if (pev?.id) keys.add(`${ep.nodeId}::${pev.id}`);
      });
    });
    nodes.forEach((n) => {
      const published = Array.isArray(n.data?.publishedEvents) ? n.data.publishedEvents : [];
      published.forEach((pev) => {
        if (pev && typeof pev === "object" && "id" in pev && typeof pev.id === "string") {
          keys.add(`${n.id}::${pev.id}`);
        }
      });
      const consumed = Array.isArray(n.data?.consumedEvents) ? n.data.consumedEvents : [];
      consumed.forEach((cev) => {
        if (cev && typeof cev === "object" && "id" in cev && typeof cev.id === "string") {
          keys.add(`${n.id}::${cev.id}`);
        }
      });
      const nodeEndpoints = Array.isArray(n.data?.endpoints) ? n.data.endpoints : [];
      nodeEndpoints.forEach((ep) => {
        if (ep && typeof ep === "object" && "publishedEvents" in ep && Array.isArray(ep.publishedEvents)) {
          ep.publishedEvents.forEach((pev) => {
            if (pev && typeof pev === "object" && "id" in pev && typeof pev.id === "string") {
              keys.add(`${n.id}::${pev.id}`);
            }
          });
        }
      });
    });
    return keys;
  }, [events, endpoints, nodes]);

  const webPageNodeIdsSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const n of nodes) {
      if (n.type === "webPage") set.add(n.id);
    }
    return set;
  }, [nodes]);

  const validWebPageActionKeys = React.useMemo(() => {
    const keys = new Set<string>();
    nodes.forEach((n) => {
      if (n.type === "webPage") {
        const sections: PageSection[] = Array.isArray(n.data?.sections) ? n.data.sections : [];
        sections.forEach((s) => {
          (s.actions || []).forEach((act) => {
            if (act?.id) keys.add(`${n.id}::${act.id}`);
          });
        });
        (n.data?.events || []).forEach((act: { id?: string }) => {
          if (act?.id) keys.add(`${n.id}::${act.id}`);
        });
        (n.data?.websocketListeners || []).forEach((wl: { id?: string }) => {
          if (wl?.id) keys.add(`${n.id}::${wl.id}`);
        });
        (n.data?.webrtcListeners || []).forEach((rl: { id?: string }) => {
          if (rl?.id) keys.add(`${n.id}::${rl.id}`);
        });
      }
    });
    return keys;
  }, [nodes]);

  const validWebPageRealtimeKeys = React.useMemo(() => {
    const keys = new Set<string>();
    nodes.forEach((n) => {
      if (n.type === "webPage") {
        const conns = Array.isArray(n.data?.realtimeConnections) ? n.data.realtimeConnections : [];
        conns.forEach((c: { id?: string }) => {
          if (c?.id) keys.add(`${n.id}::${c.id}`);
        });
      }
    });
    return keys;
  }, [nodes]);

  const validHookKeys = React.useMemo(() => {
    const keys = new Set<string>();
    nodes.forEach((n) => {
      if (n.type === "hook" && Array.isArray(n.data?.reactHooks)) {
        n.data.reactHooks.forEach((h: { id?: string }) => {
          if (h?.id) keys.add(`${n.id}::${h.id}`);
        });
      }
    });
    return keys;
  }, [nodes]);

  const validWebPageWsListenerKeys = React.useMemo(() => {
    const keys = new Set<string>();
    nodes.forEach((n) => {
      if (n.type === "webPage") {
        const wsListeners = Array.isArray(n.data?.websocketListeners) ? n.data.websocketListeners : [];
        wsListeners.forEach((wl: { id?: string }) => {
          if (wl?.id) keys.add(`${n.id}::${wl.id}`);
        });
      }
    });
    return keys;
  }, [nodes]);

  // Auto-heal orphaned edges connected to WebPage nodes whose handles were removed
  // Keyed by structural signature so 1px node drags never re-run orphan healing.
  const wpHealSignature = React.useMemo(() => {
    if (nodes.length === 0) return "";
    return `${edges.length}|${Array.from(validWebPageActionKeys).join(",")}|${Array.from(validWebPageRealtimeKeys).join(",")}|${Array.from(validWebPageWsListenerKeys).join(",")}`;
  }, [nodes.length, edges.length, validWebPageActionKeys, validWebPageRealtimeKeys, validWebPageWsListenerKeys]);

  const lastWpHealSigRef = React.useRef<string>("");
  useEffect(() => {
    if (nodes.length === 0 || !wpHealSignature) return;
    if (wpHealSignature === lastWpHealSigRef.current) return;
    lastWpHealSigRef.current = wpHealSignature;
    const store = useBackendCanvasStore.getState();
    const orphanedWp = healOrphanedWebPageEdges({
      nodes: store.nodes,
      edges: store.edges,
      pendingEdgeRemovals: store.pendingEdgeRemovals,
      pendingEdgeUpserts: store.pendingEdgeUpserts,
      pendingNodeUpserts: store.pendingNodeUpserts,
    });
    if (orphanedWp.changed) {
      useBackendCanvasStore.setState({
        nodes: orphanedWp.nodes,
        edges: orphanedWp.edges,
        pendingEdgeRemovals: orphanedWp.pendingEdgeRemovals,
        pendingEdgeUpserts: orphanedWp.pendingEdgeUpserts,
        pendingNodeUpserts: orphanedWp.pendingNodeUpserts,
      });
    }
  }, [edges, wpHealSignature, nodes.length]);

  const graphEdges = React.useMemo(() => {
    const seenIds = new Set<string>();
    return edges.filter((e) => {
      if (!e.id || seenIds.has(e.id)) {
        return false;
      }
      seenIds.add(e.id);
      if (e.type === "database-connection" || e.type === "foreign-key") {
        return false;
      }
      if (!graphNodeIds.has(e.source) || !graphNodeIds.has(e.target)) {
        return false;
      }

      if (
        e.sourceHandle?.startsWith("endpoint-out-") ||
        e.sourceHandle?.startsWith("endpoint-left-out-") ||
        e.sourceHandle?.startsWith("endpoint-in-")
      ) {
        const epId = e.sourceHandle.replace(/^endpoint-(?:left-)?(?:out|in)-/, "");
        if (!validEndpointKeys.has(`${e.source}::${epId}`)) return false;
      }
      if (
        e.targetHandle?.startsWith("endpoint-in-") ||
        e.targetHandle?.startsWith("endpoint-out-") ||
        e.targetHandle?.startsWith("endpoint-left-out-")
      ) {
        const epId = e.targetHandle.replace(/^endpoint-(?:left-)?(?:in|out)-/, "");
        if (!validEndpointKeys.has(`${e.target}::${epId}`)) return false;
      }

      if (e.sourceHandle?.startsWith("publishedEvents-out-") || e.sourceHandle?.startsWith("consumedEvents-out-")) {
        const evId = e.sourceHandle.replace(/^(publishedEvents|consumedEvents)-out-/, "");
        if (!validEventKeys.has(`${e.source}::${evId}`)) return false;
      }
      if (e.targetHandle?.startsWith("consumedEvents-in-") || e.targetHandle?.startsWith("publishedEvents-in-")) {
        const evId = e.targetHandle.replace(/^(consumedEvents|publishedEvents)-in-/, "");
        if (!validEventKeys.has(`${e.target}::${evId}`)) return false;
      }

      if (
        e.targetHandle &&
        /^(?:event-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|sse-in-|websocket-in-|webrtc-in-|webrtc-client-listen-in-)/.test(
          e.targetHandle,
        )
      ) {
        const actId = e.targetHandle.replace(
          /^(?:event-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|sse-in-|websocket-in-|webrtc-in-|webrtc-client-listen-in-)/,
          "",
        );
        if (webPageNodeIdsSet.has(e.target) && !validWebPageActionKeys.has(`${e.target}::${actId}`)) {
          return false;
        }
      }

      if (e.targetHandle?.startsWith("ws-client-listen-in-")) {
        const wlId = e.targetHandle.replace(/^ws-client-listen-in-/, "");
        if (webPageNodeIdsSet.has(e.target) && !validWebPageWsListenerKeys.has(`${e.target}::${wlId}`)) {
          return false;
        }
      }

      if (e.sourceHandle?.startsWith("events-")) {
        const actId = e.sourceHandle.replace(/^events-/, "");
        if (webPageNodeIdsSet.has(e.source) && !validWebPageActionKeys.has(`${e.source}::${actId}`)) {
          return false;
        }
      }

      if (
        e.targetHandle &&
        (e.targetHandle.startsWith("rtc-in-") || e.targetHandle.startsWith("rtc-right-in-"))
      ) {
        const rtcId = e.targetHandle.replace(/^(?:rtc-in-|rtc-right-in-)/, "");
        if (webPageNodeIdsSet.has(e.target) && !validWebPageRealtimeKeys.has(`${e.target}::${rtcId}`)) {
          return false;
        }
      }

      if (e.sourceHandle?.startsWith("rtc-out-")) {
        const rtcId = e.sourceHandle.replace(/^rtc-out-/, "");
        if (webPageNodeIdsSet.has(e.source) && !validWebPageRealtimeKeys.has(`${e.source}::${rtcId}`)) {
          return false;
        }
      }

      if (e.sourceHandle?.startsWith("ws-client-listen-out-")) {
        const wlId = e.sourceHandle.replace(/^ws-client-listen-out-/, "");
        if (webPageNodeIdsSet.has(e.source) && !validWebPageWsListenerKeys.has(`${e.source}::${wlId}`)) {
          return false;
        }
      }

      if (e.sourceHandle?.startsWith("hook-out-")) {
        const hookId = e.sourceHandle.slice("hook-out-".length);
        if (!validHookKeys.has(`${e.source}::${hookId}`)) {
          return false;
        }
      }
      if (e.targetHandle?.startsWith("hook-in-")) {
        const hookId = e.targetHandle.slice("hook-in-".length);
        if (!validHookKeys.has(`${e.target}::${hookId}`)) {
          return false;
        }
      }

      return true;
    });
  }, [edges, graphNodeIds, validEndpointKeys, validEventKeys, validWebPageActionKeys, validWebPageRealtimeKeys, validWebPageWsListenerKeys, validHookKeys, webPageNodeIdsSet]);

  const selectedCanvasNodeIdSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const n of nodes) {
      if (n.selected) set.add(n.id);
    }
    return set;
  }, [nodes]);

  const selectedNodeIdSet = React.useMemo(() => {
    const set = new Set<string>(selectedCanvasNodeIdSet);
    const actId = activeConfigItem?.nodeId || activeConfigItem?.id;
    if (actId) set.add(actId);
    return set;
  }, [selectedCanvasNodeIdSet, activeConfigItem]);

  const activeUpstreamSourceIds = React.useMemo(() => {
    const actId = activeConfigItem?.nodeId || activeConfigItem?.id;
    if (!actId) return new Set<string>();
    const sources = new Set<string>();
    for (const e of edges) {
      if (e.source === actId) {
        sources.add(e.target);
      }
    }
    return sources;
  }, [edges, activeConfigItem]);

  const { pageHandMap, stepHandMap, stateStoreHandMap, combinedHandMap } = React.useMemo(() => {
    const pHandMap = buildPageHandMap(graphNodes, graphEdges);
    const sHandMap = buildServiceStepHandMap(graphNodes, graphEdges);
    const stHandMap = buildStateStoreHandMap(graphNodes, graphEdges);
    const combined = new Map(pHandMap);
    sHandMap.forEach((val, key) => {
      if (!combined.has(key)) combined.set(key, val);
    });
    stHandMap.forEach((val, key) => {
      if (!combined.has(key)) combined.set(key, val);
    });
    return {
      pageHandMap: pHandMap,
      stepHandMap: sHandMap,
      stateStoreHandMap: stHandMap,
      combinedHandMap: combined,
    };
  }, [graphNodes, graphEdges]);

  const visualGraphEdges = React.useMemo(() => {
    const hasRun = simulationStatus !== "idle";
    const visitedTrace = hasRun ? simulationTrace.slice(0, simulationActiveIndex + 1) : [];
    const visitedEdgeSet = hasRun
      ? new Set([
          ...activeEdgeIds,
          ...visitedTrace.filter((t) => t.edgeId).map((t) => t.edgeId!),
        ])
      : null;

    return graphEdges.map((e) => {
      const edge = e as BackendEdge & {
        selected?: boolean;
        className?: string;
        style?: React.CSSProperties;
      };

      const isRefEdge =
        edge.type === "transformer-reference" ||
        edge.type === "reference" ||
        edge.type === "storage-reference" ||
        edge.type === "page-reference" ||
        edge.type === "type-reference" ||
        edge.type === "hook-reference";

      const isExtension = edge.type === "type-reference" && Boolean(edge.data?.isExtensionEdge);

      let isVisible = true;
      if (isRefEdge && !isExtension) {
        const isConnectedSelected =
          selectedNodeIdSet.has(edge.source) ||
          selectedNodeIdSet.has(edge.target) ||
          activeUpstreamSourceIds.has(edge.source) ||
          Boolean(edge.selected);
        isVisible = isConnectedSelected;
      }

      const isSimulationInactive = Boolean(
        hasRun && visitedEdgeSet && !visitedEdgeSet.has(edge.id),
      );

      const isInactiveOrInvisible = !isVisible || isSimulationInactive;

      const zIndex = resolveGraphEdgeZIndex({
        edge,
        handMap: combinedHandMap,
        webPageNodeIdsSet,
        selectedCanvasNodeIdSet,
      });

      if (isInactiveOrInvisible) {
        return {
          ...edge,
          zIndex,
          hidden: !isVisible,
          selectable: false,
          focusable: false,
          interactionWidth: 0,
          className: `${edge.className || ""} pointer-events-none`.trim(),
          style: {
            ...edge.style,
            pointerEvents: "none" as const,
            opacity: !isVisible ? 0 : 0.08,
          },
        };
      }

      if (isRefEdge && !isExtension) {
        return {
          ...edge,
          zIndex,
          hidden: false,
          selectable: false,
          interactionWidth: 0,
          className: `${edge.className || ""} pointer-events-none`.trim(),
          style: {
            ...edge.style,
            pointerEvents: "none" as const,
          },
        };
      }

      if (zIndex !== edge.zIndex) {
        return {
          ...edge,
          zIndex,
        };
      }

      return edge;
    });
  }, [
    graphEdges,
    combinedHandMap,
    webPageNodeIdsSet,
    selectedCanvasNodeIdSet,
    selectedNodeIdSet,
    activeUpstreamSourceIds,
    simulationStatus,
    simulationTrace,
    simulationActiveIndex,
    activeEdgeIds,
  ]);

  const { handleLayout, panToWebApp } = useArchitectureAutoLayout({
    nodes: graphNodes,
    edges: graphEdges,
  });

  const panToWebAppRef = useRef(panToWebApp);
  panToWebAppRef.current = panToWebApp;

  useAiAutoLayoutListener({
    projectId,
    view: "architecture",
    handleLayout,
  });

  useAutoLayoutShortcut(
    React.useCallback(() => handleLayout("LR"), [handleLayout]),
  );

  const flowNodesToFit = React.useMemo(() => {
    const flowNodes = getArchitectureFlowNodes(graphNodes, graphEdges);
    if (flowNodes.length > 0) {
      return flowNodes.map((n) => ({ id: n.id }));
    }
    const nonTypesNodes = graphNodes.filter((n) => n.type !== "types");
    const fallback = nonTypesNodes.length > 0 ? nonTypesNodes : graphNodes;
    return fallback.map((n) => ({ id: n.id }));
  }, [graphNodes, graphEdges]);

  const hasFitted = useRef(false);
  const lastProjectIdRef = useRef(projectId);
  if (lastProjectIdRef.current !== projectId) {
    lastProjectIdRef.current = projectId;
    hasFitted.current = false;
  }

  useEffect(() => {
    if (!viewportInitialized || graphNodes.length === 0 || hasFitted.current) {
      return;
    }
    if (useBackendCanvasStore.getState().focusNodeRequest?.targetView === "architecture") {
      return;
    }

    const hasWebAppNode = graphNodes.some((n) => n.type === "webApp");

    const getViewportMetrics = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      const viewportSize =
        rect && rect.width > 0 && rect.height > 0
          ? { width: rect.width, height: rect.height }
          : typeof window !== "undefined"
            ? { width: window.innerWidth, height: window.innerHeight }
            : { width: 1440, height: 900 };

      const sb = useSidebarStore.getState();
      const cs = useBackendCanvasStore.getState();
      const configOpen = Boolean(cs.activeConfigItem) || sb.configSidebarOpen;
      const leftInset = configOpen
        ? getEffectiveConfigSidebarWidth(sb.configSidebarWidth)
        : sb.paletteOpen
          ? sb.paletteWidth
          : 0;

      return {
        viewportSize,
        insets: {
          left: leftInset,
          right: sb.aiPanelOpen ? sb.aiPanelWidth : 0,
          top: 56 + sb.topBannerHeight,
          bottom: sb.terminalOpen ? sb.terminalHeight : 0,
        },
      };
    };

    if (hasWebAppNode) {
      const metrics = getViewportMetrics();
      panToWebAppRef.current({
        duration: 0,
        viewportSize: metrics.viewportSize,
        insets: metrics.insets,
      });

      const timer = setTimeout(() => {
        const settledMetrics = getViewportMetrics();
        panToWebAppRef.current({
          duration: nodesInitialized ? 0 : 150,
          viewportSize: settledMetrics.viewportSize,
          insets: settledMetrics.insets,
        });
        hasFitted.current = true;
      }, 120);
      return () => clearTimeout(timer);
    }

    const savedViewport = localStorage.getItem(`canvas_viewport_${projectId}_architecture`);
    if (savedViewport) {
      try {
        const parsed = JSON.parse(savedViewport);
        setViewport(parsed);
        const timer = setTimeout(() => {
          setViewport(parsed);
          hasFitted.current = true;
        }, 50);
        return () => clearTimeout(timer);
      } catch {
        // fallback to fitView
      }
    }
    // Immediate attempt
    fitView({
      nodes: flowNodesToFit.length > 0 ? flowNodesToFit : undefined,
      duration: 0,
      padding: 0.35,
      maxZoom: 0.65,
    });
    // Second attempt after custom node DOM components have finished layout and measurement
    const timer = setTimeout(() => {
      fitView({
        nodes: flowNodesToFit.length > 0 ? flowNodesToFit : undefined,
        duration: 200,
        padding: 0.35,
        maxZoom: 0.65,
      });
      hasFitted.current = true;
    }, 120);
    return () => clearTimeout(timer);
  }, [
    viewportInitialized,
    nodesInitialized,
    graphNodes,
    flowNodesToFit,
    fitView,
    setViewport,
    projectId,
  ]);



  useEffect(() => {
    if (!focusNodeRequest || focusNodeRequest.targetView !== "architecture") return;
    if (!graphNodeIds.has(focusNodeRequest.nodeId)) return;

    const targetId = focusNodeRequest.nodeId;
    const focusTimer = setTimeout(() => {
      fitView({
        nodes: [{ id: targetId }],
        duration: 380,
        padding: 0.75,
        maxZoom: 1.15,
      });
      clearFocusNodeRequest();
    }, 60);

    const highlightTimer = setTimeout(() => {
      if (useBackendCanvasStore.getState().highlightedNodeId === targetId) {
        clearHighlightedNode();
      }
    }, 2200);

    return () => {
      clearTimeout(focusTimer);
      clearTimeout(highlightTimer);
    };
  }, [
    focusNodeRequest,
    graphNodeIds,
    fitView,
    clearFocusNodeRequest,
    clearHighlightedNode,
  ]);

  const [lastActiveNodeId, setLastActiveNodeId] = useState<string | null>(null);
  const edgeSelectedNodeIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeConfigItem) {
      const targetId = activeConfigItem.nodeId || activeConfigItem.id;
      if (targetId) {
        setLastActiveNodeId(targetId);
        return;
      }
    }
    const activeNode = graphNodes.find((n) => n.selected || n.dragging);
    if (activeNode) {
      setLastActiveNodeId(activeNode.id);
    }
  }, [graphNodes, activeConfigItem]);

  const sortedGraphNodes = React.useMemo(() => {
    const nodesWithZ = graphNodes.map((node) => {
      const isSelected = Boolean(node.selected);
      const isDragging = Boolean(node.dragging);
      const isActiveConfig = Boolean(
        activeConfigItem &&
          (activeConfigItem.nodeId === node.id || activeConfigItem.id === node.id),
      );
      const isLastActive = node.id === lastActiveNodeId;
      const isActive = isSelected || isDragging || isLastActive;

      const hand = pageHandMap.get(node.id) || stepHandMap.get(node.id) || stateStoreHandMap.get(node.id);
      let z = node.type === "webAppGroup" ? -1 : 1;

      if (hand?.isStacked) {
        const isFrontCard = hand.cardIndex === hand.totalCards - 1;
        if (isActiveConfig) {
          z = 1001;
        } else if (isActive && isFrontCard) {
          z = 1000;
        } else {
          z = 10 + hand.cardIndex;
        }
      } else {
        if (isActiveConfig) {
          z = 1001;
        } else if (isActive) {
          z = 1000;
        }
      }

      return node.zIndex === z ? node : { ...node, zIndex: z };
    });

    return nodesWithZ.sort((a, b) => {
      if (a.type === "webAppGroup") return -1;
      if (b.type === "webAppGroup") return 1;
      const zA = a.zIndex ?? 0;
      const zB = b.zIndex ?? 0;
      if (zA !== zB) {
        return zA - zB;
      }
      const aIsActiveConfig = Boolean(
        activeConfigItem && (activeConfigItem.nodeId === a.id || activeConfigItem.id === a.id),
      );
      const bIsActiveConfig = Boolean(
        activeConfigItem && (activeConfigItem.nodeId === b.id || activeConfigItem.id === b.id),
      );
      if (aIsActiveConfig && !bIsActiveConfig) return 1;
      if (!aIsActiveConfig && bIsActiveConfig) return -1;

      // Tie-breaker for stacked cards within the same zone hand, store hand, or service step hand:
      const aHand = pageHandMap.get(a.id) || stepHandMap.get(a.id) || stateStoreHandMap.get(a.id);
      const bHand = pageHandMap.get(b.id) || stepHandMap.get(b.id) || stateStoreHandMap.get(b.id);
      if (aHand?.isStacked && bHand?.isStacked) {
        return aHand.cardIndex - bHand.cardIndex;
      }

      return 0;
    });
  }, [graphNodes, pageHandMap, stepHandMap, stateStoreHandMap, activeConfigItem, lastActiveNodeId]);

  const visualGraphNodes = React.useMemo(() => {
    const hasRun = simulationStatus !== "idle";
    if (!hasRun) {
      if (!highlightedNodeId) return sortedGraphNodes;
      return sortedGraphNodes.map((node) =>
        node.id === highlightedNodeId
          ? {
              ...node,
              style: {
                ...node.style,
                zIndex: (node.zIndex ?? 0) + 10,
                transition: "filter 220ms ease",
                filter: "drop-shadow(0 0 14px hsl(var(--primary)))",
              },
            }
          : node,
      );
    }

    const activeNodeSet = new Set(activeNodeIds);
    const activeEndpointIds = new Set(
      simulationTrace
        .slice(0, simulationActiveIndex + 1)
        .filter((t) => t.kind === "endpoint")
        .map((t) => t.id),
    );
    const currentEndpointId =
      simulationTrace[simulationActiveIndex]?.kind === "endpoint"
        ? simulationTrace[simulationActiveIndex]?.id
        : null;

    return sortedGraphNodes.map((node) => {
      let isVisited = activeNodeSet.has(node.id);
      let isCurrent = currentNodeId === node.id;

      if (
        node.type === "db_ref" ||
        node.type === "vector_db_ref" ||
        node.type === "redis-cache" ||
        node.type === "email"
      ) {
        const connectedToActive = edges.some((edge) => {
          if (
            edge.target === node.id &&
            activeNodeSet.has(edge.source)
          ) {
            if (edge.sourceHandle?.startsWith("endpoint-out-")) {
              const endpointId = edge.sourceHandle.replace("endpoint-out-", "");
              return activeEndpointIds.has(endpointId);
            }
            return true;
          }
          if (
            edge.source === node.id &&
            activeNodeSet.has(edge.target)
          ) {
            return true;
          }
          return false;
        });
        if (connectedToActive) isVisited = true;

        const connectedToCurrent = edges.some((edge) => {
          if (
            edge.target === node.id &&
            currentNodeId === edge.source
          ) {
            if (edge.sourceHandle?.startsWith("endpoint-out-")) {
              const endpointId = edge.sourceHandle.replace("endpoint-out-", "");
              return currentEndpointId === endpointId;
            }
            return true;
          }
          if (
            edge.source === node.id &&
            currentNodeId === edge.target
          ) {
            return true;
          }
          return false;
        });
        if (connectedToCurrent) isCurrent = true;
      }

      return {
        ...node,
        style: {
          ...node.style,
          zIndex: node.zIndex,
          opacity: !isVisited ? 0.14 : 1,
          transition: "opacity 180ms ease, filter 180ms ease",
          filter:
            isCurrent || node.id === highlightedNodeId
              ? "drop-shadow(0 0 12px hsl(var(--primary)))"
              : undefined,
        },
      };
    });
  }, [
    sortedGraphNodes,
    simulationStatus,
    activeNodeIds,
    currentNodeId,
    highlightedNodeId,
    simulationTrace,
    simulationActiveIndex,
    edges,
  ]);

  const selectedCaseEntry = testCases.find(
    (testCase) => testCase.id === selectedCaseId,
  );

  React.useEffect(() => {
    if (!selectedCaseEntry && testCases[0]) {
      selectTestCase(testCases[0].id);
    }
  }, [testCases.length, selectedCaseId, selectedCaseEntry, selectTestCase]);

  const handleIsValidConnection = React.useCallback(
    (connection: Connection) => {
      const currentNodes = useBackendCanvasStore.getState().nodes;
      const src = currentNodes.find((n) => n.id === connection.source);
      const tgt = currentNodes.find((n) => n.id === connection.target);
      if (!src || !tgt) return false;
      return isValidConnection(
        src.type,
        connection.sourceHandle,
        tgt.type,
        connection.targetHandle,
      ).valid;
    },
    [],
  );

  // Keyboard shortcuts for smooth zoom
  useCanvasKeyboardZoom({
    fitViewNodes: flowNodesToFit,
    padding: 0.35,
    maxZoom: 0.65,
  });

  return (
    <div ref={containerRef} className="w-full h-full bg-muted/20">
      <ReactFlow
        nodes={visualGraphNodes}
        edges={visualGraphEdges}
        elevateEdgesOnSelect={false}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_event: React.MouseEvent, node: Node) => {
          edgeSelectedNodeIdRef.current = null;
          setLastActiveNodeId(node.id);
        }}
        onEdgeClick={(_event: React.MouseEvent, edge: Edge) => {
          const store = useBackendCanvasStore.getState();
          const srcNode = store.nodes.find((n) => n.id === edge.source);
          const tgtNode = store.nodes.find((n) => n.id === edge.target);

          const targetNode =
            (srcNode && SERVICE_STEP_NODE_TYPES.has(srcNode.type || "") && srcNode) ||
            (tgtNode && SERVICE_STEP_NODE_TYPES.has(tgtNode.type || "") && tgtNode) ||
            (srcNode && (pageHandMap.has(srcNode.id) || stateStoreHandMap.has(srcNode.id)) && srcNode) ||
            (tgtNode && (pageHandMap.has(tgtNode.id) || stateStoreHandMap.has(tgtNode.id)) && tgtNode) ||
            srcNode ||
            tgtNode;

          if (!targetNode) return;

          edgeSelectedNodeIdRef.current = targetNode.id;
          setLastActiveNodeId(targetNode.id);

          if (!bringServiceStepCardToFront(targetNode.id)) {
            store.onNodesChange(
              store.nodes.map((n) => ({
                type: "select" as const,
                id: n.id,
                selected: n.id === targetNode.id,
              })),
            );
          }
        }}
        onPaneClick={() => {
          edgeSelectedNodeIdRef.current = null;
        }}
        onNodeDragStart={(_event: React.MouseEvent, node: Node) => {
          edgeSelectedNodeIdRef.current = null;
          handleNodeDragStart();
          if (node?.id) {
            setLastActiveNodeId(node.id);
          }
        }}
        onSelectionDragStart={(_event: React.MouseEvent, selectionNodes: Node[]) => {
          edgeSelectedNodeIdRef.current = null;
          handleSelectionDragStart();
          if (selectionNodes && selectionNodes[0]?.id) {
            setLastActiveNodeId(selectionNodes[0].id);
          }
        }}
        deleteKeyCode={["Delete"]}
        onBeforeDelete={async ({
          nodes: delNodes,
          edges: delEdges,
        }: {
          nodes: Node[];
          edges: Edge[];
        }) => {
          const activeEl = typeof document !== "undefined" ? document.activeElement : null;
          if (
            activeEl instanceof HTMLElement &&
            (activeEl.tagName === "INPUT" ||
              activeEl.tagName === "TEXTAREA" ||
              activeEl.tagName === "SELECT" ||
              activeEl.isContentEditable ||
              Boolean(
                activeEl.closest(
                  "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [data-inspector], .inspector-sidebar, .nodrag"
                )
              ))
          ) {
            return false;
          }
          if (
            edgeSelectedNodeIdRef.current &&
            delEdges.length > 0 &&
            delNodes.every((n) => n.id === edgeSelectedNodeIdRef.current)
          ) {
            edgeSelectedNodeIdRef.current = null;
            return { nodes: [], edges: delEdges };
          }
          return true;
        }}
        onConnect={onConnect}
        isValidConnection={handleIsValidConnection}
        nodeTypes={nodeTypes}
        edgeTypes={canvasEdgeTypes}
        onMoveEnd={handleMoveEnd}
        attributionPosition="bottom-right"
        minZoom={0.01}
        maxZoom={3}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        onDoubleClick={(event: React.MouseEvent) => {
          if (
            event.target instanceof HTMLElement &&
            event.target.classList.contains("react-flow__pane")
          ) {
            zoomIn({ duration: 300 });
          }
        }}
      >
        {highlightedHandle && (
          <style>{`
            .react-flow__node[data-id="${CSS.escape(highlightedHandle.nodeId)}"] .react-flow__handle[data-handleid="${CSS.escape(highlightedHandle.handleId)}"] {
              transform: scale(1.65) !important;
              box-shadow: 0 0 0 3px hsl(var(--primary) / 0.35), 0 0 12px hsl(var(--primary)) !important;
              background-color: hsl(var(--primary)) !important;
              border-color: hsl(var(--primary-foreground)) !important;
              z-index: 50 !important;
              transition: transform 150ms ease, box-shadow 150ms ease !important;
            }
          `}</style>
        )}
        <CanvasControls
          minZoom={0.01}
          maxZoom={3}
          flowNodesToFit={flowNodesToFit}
          style={{
            bottom: terminalOpen ? `${terminalHeight + 14}px` : "16px",
            left: isConfigOpen
              ? `${effectiveConfigWidth + 14}px`
              : paletteOpen
                ? `${paletteWidth + 14}px`
                : "16px",
            transition: "all 0.2s cubic-bezier(0.16,1,0.3,1)",
          }}
        />
        <MiniMap
          position="bottom-right"
          style={{
            bottom: terminalOpen ? `${terminalHeight + 14}px` : "16px",
            right: aiPanelOpen ? `${aiPanelWidth + 16}px` : "16px",
            transition: "all 0.2s cubic-bezier(0.16,1,0.3,1)",
          }}
        />
        <TopToolbarPanel
          onLayout={handleLayout}
          projectId={projectId}
          projectName={projectName}
        />
      </ReactFlow>

      <TestCaseDialogs
        projectId={projectId}
        caseNameDialog={caseNameDialog}
        setCaseNameDialog={setCaseNameDialog}
        deleteCaseOpen={deleteCaseOpen}
        setDeleteCaseOpen={setDeleteCaseOpen}
      />
    </div>
  );
}
