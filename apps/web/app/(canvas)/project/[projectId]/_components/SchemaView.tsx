import React, { useEffect, useRef, useCallback, useMemo } from "react";
import {
  ReactFlow,
  MiniMap,
  Panel,
  Connection,
  useReactFlow,
} from "@xyflow/react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { nodeTypes } from "./backend-nodes/Nodes";
import { canvasEdgeTypes } from "./backend-nodes/CustomEdges";
import { ForeignKeyEdgeMarkers } from "./backend-nodes/ForeignKeyEdge";
import {
  isValidConnection,
} from "@workspace/canvas";
import { useCanvasHandlers } from "./hooks/useCanvasHandlers";
import { useSchemaAutoLayout, useAiAutoLayoutListener } from "./hooks/useAutoLayout";
import { useAutoLayoutShortcut } from "./hooks/useAutoLayoutShortcut";
import { useCanvasKeyboardZoom } from "./hooks/useCanvasKeyboardZoom";
import { CanvasControls } from "./ArchitectureView/CanvasControls";
import { useSmoothWheelZoom } from "./ArchitectureView/useSmoothWheelZoom";
import { useSmoothPan } from "./ArchitectureView/useSmoothPan";
import { LayoutTemplate, AlertTriangle } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { useSidebarStore, getEffectiveConfigSidebarWidth } from "@/lib/stores/sidebarStore";
import { useDbSyncStore } from "@/lib/stores/dbSyncStore";

const SCHEMA_FIT_VIEW_OPTIONS = { padding: 0.35, maxZoom: 0.65 };

const isSchemaNode = (n: BackendNode) =>
  n.type === "entity" ||
  n.type === "database" ||
  n.type === "redis_instance" ||
  n.type === "redis_schema" ||
  n.type === "group";

const isSchemaEdge = (e: BackendEdge) =>
  e.type === "foreign-key" ||
  e.type === "database-connection" ||
  e.type === "connection";

function areSameElementsByRef<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// canvasEdgeTypes is imported from CustomEdges

interface SchemaViewProps {
  projectId: string;
}

export function SchemaView({ projectId }: SchemaViewProps) {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const onEdgesChange = useBackendCanvasStore((s) => s.onEdgesChange);
  const onConnect = useBackendCanvasStore((s) => s.onConnect);
  const topBannerHeight = useSidebarStore((s) => s.topBannerHeight);

  const containerRef = useRef<HTMLDivElement>(null);
  const {
    handleNodesChange,
    handleNodeDragStart,
    handleSelectionDragStart,
    handleMoveEnd,
  } = useCanvasHandlers(projectId, "schema");
  const { fitView, setViewport, zoomIn } = useReactFlow();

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

  useCanvasKeyboardZoom({
    padding: 0.35,
    maxZoom: 0.65,
  });

  const { handleLayout } = useSchemaAutoLayout();
  useAiAutoLayoutListener({
    projectId,
    view: "schema",
    handleLayout,
  });
  useAutoLayoutShortcut(useCallback(() => handleLayout("LR"), [handleLayout]));
  const aiPanelOpen = useSidebarStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const terminalOpen = useSidebarStore((s) => s.terminalOpen);
  const terminalHeight = useSidebarStore((s) => s.terminalHeight);
  const paletteOpen = useSidebarStore((s) => s.paletteOpen);
  const paletteWidth = useSidebarStore((s) => s.paletteWidth);
  const configSidebarWidth = useSidebarStore((s) => s.configSidebarWidth);
  const configSidebarOpen = useSidebarStore((s) => s.configSidebarOpen);
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);
  const focusNodeRequest = useBackendCanvasStore((s) => s.focusNodeRequest);
  const highlightedNodeId = useBackendCanvasStore((s) => s.highlightedNodeId);
  const clearFocusNodeRequest = useBackendCanvasStore(
    (s) => s.clearFocusNodeRequest,
  );
  const clearHighlightedNode = useBackendCanvasStore(
    (s) => s.clearHighlightedNode,
  );
  const isConfigOpen = Boolean(activeConfigItem) || configSidebarOpen;
  const effectiveConfigWidth = getEffectiveConfigSidebarWidth(configSidebarWidth);
  const nodeTransformCacheRef = useRef(new WeakMap<BackendNode, BackendNode>());
  const prevRawSchemaNodesRef = useRef<BackendNode[]>([]);
  const prevSchemaNodesRef = useRef<BackendNode[]>([]);

  const schemaNodes = useMemo(() => {
    const filtered = nodes.filter(isSchemaNode);
    if (areSameElementsByRef(filtered, prevRawSchemaNodesRef.current)) {
      return prevSchemaNodesRef.current;
    }
    prevRawSchemaNodesRef.current = filtered;

    const cache = nodeTransformCacheRef.current;
    const mapped = filtered
      .map((n) => {
        const cached = cache.get(n);
        if (cached) return cached;

        let transformed: BackendNode;
        if (n.type === "group") {
          const styleW = typeof n.style?.width === "number" ? n.style.width : undefined;
          const styleH = typeof n.style?.height === "number" ? n.style.height : undefined;
          const w = typeof n.width === "number" && n.width > 0 ? n.width : (styleW ?? 450);
          const h = typeof n.height === "number" && n.height > 0 ? n.height : (styleH ?? 280);

          transformed = {
            ...n,
            parentId: undefined,
            zIndex: -1,
            width: w,
            height: h,
            style: {
              ...n.style,
              width: w,
              height: h,
              zIndex: -1,
            },
          };
        } else {
          transformed = {
            ...n,
            parentId: undefined,
            zIndex: 1,
            style: {
              ...n.style,
              zIndex: 1,
            },
          };
        }
        cache.set(n, transformed);
        return transformed;
      })
      .sort((a, b) => {
        if (a.type === "group" && b.type !== "group") return -1;
        if (a.type !== "group" && b.type === "group") return 1;
        return 0;
      });

    prevSchemaNodesRef.current = mapped;
    return mapped;
  }, [nodes]);

  const schemaNodeIds = useMemo(
    () => new Set(schemaNodes.map((n) => n.id)),
    [schemaNodes],
  );

  const prevSchemaEdgesRef = useRef<BackendEdge[]>([]);
  const schemaEdges = useMemo(() => {
    const filtered = edges.filter(
      (e) =>
        isSchemaEdge(e) &&
        schemaNodeIds.has(e.source) &&
        schemaNodeIds.has(e.target),
    );
    if (areSameElementsByRef(filtered, prevSchemaEdgesRef.current)) {
      return prevSchemaEdgesRef.current;
    }
    prevSchemaEdgesRef.current = filtered;
    return filtered;
  }, [edges, schemaNodeIds]);

  const duplicateDbNames = React.useMemo(() => {
    const counts = new Map<string, number>();
    const storageNodes = schemaNodes.filter(
      (n) => n.type === "database" || n.type === "redis_instance",
    );
    storageNodes.forEach((n) => {
      const name = (n.data?.label || "").trim().toLowerCase();
      if (name) {
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([name]) => name);
  }, [schemaNodes]);

  const hasFitted = useRef(false);
  const lastProjectIdRef = useRef(projectId);
  if (lastProjectIdRef.current !== projectId) {
    lastProjectIdRef.current = projectId;
    hasFitted.current = false;
  }
  useEffect(() => {
    if (schemaNodes.length > 0 && !hasFitted.current) {
      hasFitted.current = true;
      if (useBackendCanvasStore.getState().focusNodeRequest?.targetView === "schema") {
        return;
      }
      const savedViewport = localStorage.getItem(`canvas_viewport_${projectId}_schema`);
      if (savedViewport) {
        try {
          const parsed = JSON.parse(savedViewport);
          setViewport(parsed);
          return;
        } catch {
          // fallback to fitView
        }
      }
      fitView({ padding: 0.35, maxZoom: 0.65, duration: 0 });
      const timer = setTimeout(() => {
        fitView({ padding: 0.35, maxZoom: 0.65, duration: 200 });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [schemaNodes.length, fitView, setViewport, projectId]);

  useEffect(() => {
    if (!focusNodeRequest || focusNodeRequest.targetView !== "schema") return;
    if (!schemaNodeIds.has(focusNodeRequest.nodeId)) return;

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
    schemaNodeIds,
    fitView,
    clearFocusNodeRequest,
    clearHighlightedNode,
  ]);

  const visualSchemaNodes = useMemo(() => {
    if (!highlightedNodeId) return schemaNodes;
    return schemaNodes.map((n) =>
      n.id === highlightedNodeId
        ? {
            ...n,
            style: {
              ...n.style,
              zIndex: 20,
              transition: "filter 220ms ease",
              filter: "drop-shadow(0 0 14px hsl(var(--primary)))",
            },
          }
        : n,
    );
  }, [schemaNodes, highlightedNodeId]);

  // Cancel any active in-flight database validations when unmounting SchemaView
  useEffect(() => {
    return () => {
      useDbSyncStore.getState().cancelAllValidations();
    };
  }, []);


  const handleBeforeDelete = useCallback(async () => {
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
    return true;
  }, []);

  const handleIsValidConnection = useCallback((connection: Connection) => {
    const currentNodes = useBackendCanvasStore.getState().nodes;
    const src = currentNodes.find((n) => n.id === connection.source);
    const tgt = currentNodes.find((n) => n.id === connection.target);
    if (!src || !tgt) return false;

    if (src.type === "redis_instance" && tgt.type !== "redis_schema" && tgt.data?.dbType !== "redis") {
      return false;
    }
    if (src.type === "database" && (tgt.type === "redis_schema" || tgt.data?.dbType === "redis")) {
      return false;
    }
    if (tgt.type === "redis_schema" && src.type !== "redis_instance" && src.data?.dbEngine !== "redis") {
      return false;
    }

    return isValidConnection(
      src.type,
      connection.sourceHandle,
      tgt.type,
      connection.targetHandle,
    ).valid;
  }, []);

  const handleDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.classList.contains("react-flow__pane")
      ) {
        zoomIn({ duration: 300 });
      }
    },
    [zoomIn],
  );

  const controlsStyle = useMemo(
    () => ({
      bottom: terminalOpen ? `${terminalHeight + 14}px` : "16px",
      left: isConfigOpen
        ? `${effectiveConfigWidth + 14}px`
        : paletteOpen
          ? `${paletteWidth + 14}px`
          : "16px",
      transition: "all 0.2s cubic-bezier(0.16,1,0.3,1)",
    }),
    [terminalOpen, terminalHeight, isConfigOpen, effectiveConfigWidth, paletteOpen, paletteWidth],
  );

  const miniMapStyle = useMemo(
    () => ({
      bottom: terminalOpen ? `${terminalHeight + 14}px` : "16px",
      right: aiPanelOpen ? `${aiPanelWidth + 16}px` : "16px",
      transition: "all 0.2s cubic-bezier(0.16,1,0.3,1)",
    }),
    [terminalOpen, terminalHeight, aiPanelOpen, aiPanelWidth],
  );

  return (
    <div ref={containerRef} className="w-full h-full bg-muted/20">
      <ForeignKeyEdgeMarkers />
      <ReactFlow
        nodes={visualSchemaNodes}
        edges={schemaEdges}
        fitView
        fitViewOptions={SCHEMA_FIT_VIEW_OPTIONS}
        elevateEdgesOnSelect={true}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={handleNodeDragStart}
        onSelectionDragStart={handleSelectionDragStart}
        deleteKeyCode={["Delete"]}
        onBeforeDelete={handleBeforeDelete}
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
        onDoubleClick={handleDoubleClick}
      >
        <CanvasControls
          minZoom={0.01}
          maxZoom={3}
          style={controlsStyle}
        />
        <MiniMap
          position="bottom-right"
          style={miniMapStyle}
        />

        {/* Floating Top-Left Auto Layout Panel */}
        <Panel
          position="top-left"
          className="pointer-events-auto select-none transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] z-10"
          style={{
            top: `${68 + topBannerHeight}px`,
            left: paletteOpen ? `${paletteWidth + 16}px` : "124px",
          }}
        >
          <div className="flex items-center gap-1 p-1 rounded-xl bg-sidebar/95 backdrop-blur-md border border-sidebar-border shadow-lg">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2.5 text-xs text-sidebar-foreground hover:bg-sidebar-accent gap-1.5"
              onClick={() => handleLayout("LR")}
              title="Auto-arrange schema tables in left-to-right flow (Shift + A)"
            >
              <LayoutTemplate className="w-3.5 h-3.5 text-primary" />
              <span>Auto layout</span>
              <kbd className="hidden sm:inline-flex items-center text-[10px] font-mono font-medium text-muted-foreground/80 bg-sidebar-accent/80 border border-sidebar-border px-1 py-0.5 rounded leading-none ml-0.5">
                ⇧A
              </kbd>
            </Button>
          </div>
        </Panel>

        {/* Floating Duplicate Database Name Warning Banner */}
        {duplicateDbNames.length > 0 && (
          <Panel
            position="top-center"
            className="pointer-events-auto select-none transition-all duration-300 z-20"
            style={{ top: `${68 + topBannerHeight}px` }}
          >
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-destructive/15 text-destructive border border-destructive/30 backdrop-blur-md shadow-lg text-xs font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0 text-destructive" />
              <span>
                Duplicate database name{duplicateDbNames.length > 1 ? "s" : ""} detected:{" "}
                <strong>{duplicateDbNames.map((n) => `"${n}"`).join(", ")}</strong>. Each database and Redis instance must have a unique name.
              </span>
            </div>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
