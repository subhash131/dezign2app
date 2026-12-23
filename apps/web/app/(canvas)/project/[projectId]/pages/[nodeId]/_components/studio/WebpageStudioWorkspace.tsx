"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import {
  ComponentBindingType,
  CustomStudioComponent,
  PageSection,
  PageStateObject,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
  ThemeDesignTokens,
  UIEventItem,
  areSectionsComponentBindingsEqual,
  buildDefaultStudioNode,
  countChildrenSlots,
  deleteStudioNode,
  duplicateStudioNode,
  ensureLayoutHasChildrenSlot,
  findParentFrame,
  findStudioNodeById,
  flattenStudioTreeToRecords,
  getWebPageTypeMismatches,
  groupStudioNodesInFrame,
  insertStudioNode,
  isSidebarStudioNode,
  moveStudioNode,
  pageRouteToUrl,
  parsePageRoute,
  projectStudioTreeToSectionBindings,
  reconcileSectionsWithStudioTree,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
} from "@workspace/canvas";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { compileWebPageNode, compileWebPageNodes } from "@/lib/compiler/compileWebPageNode";
import { compileUiPackage } from "@/lib/compiler/compileUiPackage";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { isElectron, getElectronAPI } from "@/lib/electron";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  ArrowUpDown,
  Box,
  Columns,
  Construction,
  Eye,
  EyeOff,
  Laptop,
  Lock,
  MonitorSmartphone,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Redo2,
  RotateCw,
  Rows,
  Save,
  SlidersHorizontal,
  Smartphone,
  Square,
  Sun,
  Tablet,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@workspace/ui/lib/utils";
import { StudioLeftPanel } from "./StudioLeftPanel";
import { StudioDesignStage } from "./StudioDesignStage";
import {
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
  DeviceScrollMode,
  DeviceZoomMode,
  STUDIO_DEVICE_PRESETS,
  getDevicePresetById,
} from "./DevicePreviewFrame";
import { StudioRightInspector } from "./StudioRightInspector";
import { StudioThemeSidebar } from "./StudioThemeSidebar";
import { CustomComponentDialog } from "./CustomComponentDialog";
import {
  StudioCatalogDataOption,
  resolveStudioDataAndFunctionCatalog,
} from "./studioCatalog";
import {
  StudioDocumentRecord,
  buildStudioDocsMap,
  isLayoutPageNode,
  listWebAppRouterEntries,
  mergeStudioDocumentsIntoNodes,
  resolveLayoutNodeForPage,
  resolveNextjsSegmentChain,
  resolveNodeStudioRoot,
  syncSidebarNodePositionForSide,
} from "./studioLayoutUtils";
import type { ActiveStudioDrag } from "./studioInteractions";

export const STUDIO_GENERATED_DIR = ".studio-generated";

const LEFT_SIDEBAR_DEFAULT_WIDTH = 256;
const LEFT_SIDEBAR_MIN_WIDTH = 192;
const LEFT_SIDEBAR_MAX_WIDTH = 480;
const RIGHT_SIDEBAR_DEFAULT_WIDTH = 288;
const RIGHT_SIDEBAR_MIN_WIDTH = 240;
const RIGHT_SIDEBAR_MAX_WIDTH = 520;
const MIN_CENTER_STAGE_WIDTH = 260;
const MAX_STUDIO_HISTORY = 100;

interface StudioHistoryEntry {
  root: StudioFrameNode;
  selectedNodeIds: string[];
}

interface StudioTargetHistory {
  past: StudioHistoryEntry[];
  future: StudioHistoryEntry[];
}

interface ResizableStudioSidebarProps {
  side: "left" | "right";
  collapsed: boolean;
  width: number;
  minWidth: number;
  maxWidth: number;
  defaultWidth: number;
  otherSidebarWidth: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onWidthChange: (nextWidth: number) => void;
  children: React.ReactNode;
}

/**
 * Resizable and collapsible sidebar container for the Studio workspace.
 * Keeps its child panel mounted while collapsed so internal tab/search state is preserved.
 */
function ResizableStudioSidebar({
  side,
  collapsed,
  width,
  minWidth,
  maxWidth,
  defaultWidth,
  otherSidebarWidth,
  containerRef,
  onWidthChange,
  children,
}: ResizableStudioSidebarProps) {
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const isResizing = dragWidth !== null;
  const activeWidth = dragWidth ?? width;
  const cleanupResizeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupResizeRef.current?.();
    };
  }, []);

  const clampWidth = useCallback(
    (rawWidth: number) => {
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      const effectiveMax =
        containerWidth > 0
          ? Math.min(
              maxWidth,
              Math.max(
                minWidth,
                containerWidth - otherSidebarWidth - MIN_CENTER_STAGE_WIDTH,
              ),
            )
          : maxWidth;
      return Math.round(Math.max(minWidth, Math.min(effectiveMax, rawWidth)));
    },
    [containerRef, maxWidth, minWidth, otherSidebarWidth],
  );

  const handleResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.button !== 0 || collapsed) return;
      e.preventDefault();
      cleanupResizeRef.current?.();

      const startX = e.clientX;
      const startWidth = width;
      let latestWidth = startWidth;
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      setDragWidth(startWidth);

      const onMove = (moveEvent: MouseEvent) => {
        const delta =
          side === "left"
            ? moveEvent.clientX - startX
            : startX - moveEvent.clientX;
        latestWidth = clampWidth(startWidth + delta);
        setDragWidth(latestWidth);
      };

      const cleanup = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKeyDown, true);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setDragWidth(null);
        cleanupResizeRef.current = null;
      };

      const onUp = () => {
        const committedWidth = latestWidth;
        cleanup();
        if (committedWidth !== startWidth) {
          onWidthChange(committedWidth);
        }
      };

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          cleanup();
        }
      };

      cleanupResizeRef.current = cleanup;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("keydown", onKeyDown, true);
    },
    [collapsed, width, side, onWidthChange, clampWidth],
  );

  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (collapsed) return;
      const step = e.shiftKey ? 48 : 16;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onWidthChange(clampWidth(width + (side === "left" ? -step : step)));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onWidthChange(clampWidth(width + (side === "left" ? step : -step)));
      } else if (e.key === "Home") {
        e.preventDefault();
        onWidthChange(minWidth);
      } else if (e.key === "End") {
        e.preventDefault();
        onWidthChange(clampWidth(maxWidth));
      }
    },
    [collapsed, width, side, minWidth, maxWidth, onWidthChange, clampWidth],
  );

  const panelNode = (
    <div
      data-testid={`studio-${side}-sidebar`}
      data-collapsed={collapsed ? "true" : "false"}
      aria-hidden={collapsed || undefined}
      style={{ width: collapsed ? "0px" : `${activeWidth}px` }}
      className={cn(
        "h-full shrink-0 overflow-hidden flex",
        side === "left" ? "justify-end" : "justify-start",
        !isResizing &&
          "transition-[width,opacity,visibility] duration-200 ease-out",
        collapsed
          ? "opacity-0 invisible pointer-events-none"
          : "opacity-100 visible",
      )}
    >
      <div
        style={{ width: `${activeWidth}px` }}
        className="h-full shrink-0 flex flex-col overflow-hidden"
      >
        {children}
      </div>
    </div>
  );

  const resizeHandle = (
    <div
      role="separator"
      tabIndex={collapsed ? -1 : 0}
      aria-hidden={collapsed || undefined}
      aria-orientation="vertical"
      aria-label={`Resize ${side} sidebar`}
      aria-valuenow={activeWidth}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      data-testid={`studio-${side}-resize-handle`}
      title={`Drag to resize ${side} sidebar (double-click to reset)`}
      onMouseDown={handleResizeMouseDown}
      onDoubleClick={() => {
        if (!collapsed) onWidthChange(clampWidth(defaultWidth));
      }}
      onKeyDown={handleResizeKeyDown}
      className={cn(
        "relative h-full shrink-0 bg-sidebar-border/80 hover:bg-primary/70 active:bg-primary cursor-col-resize flex items-center justify-center group select-none z-20 focus-visible:outline-none focus-visible:bg-primary",
        !isResizing && "transition-[width,opacity] duration-200 ease-out",
        collapsed
          ? "w-0 opacity-0 pointer-events-none overflow-hidden"
          : "w-1 opacity-100 after:absolute after:inset-y-0 after:-left-1 after:-right-1 after:content-['']",
        isResizing && "bg-primary",
      )}
    >
      <div
        className={cn(
          "w-0.5 h-8 rounded-full bg-muted-foreground/35 group-hover:bg-primary-foreground/80 transition-colors pointer-events-none",
          isResizing && "bg-primary-foreground",
        )}
      />
    </div>
  );

  return side === "left" ? (
    <>
      {panelNode}
      {resizeHandle}
    </>
  ) : (
    <>
      {resizeHandle}
      {panelNode}
    </>
  );
}

interface WebpageStudioWorkspaceProps {
  projectId: string;
  projectName: string;
  pageNode: BackendNode;
  webAppNode: BackendNode | null;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  outputDir: string;
  onFilesSynced?: () => void;
  externalStudioSyncVersion?: number;
  onActiveTargetChange?: (target: {
    nodeId: string;
    pageName: string;
    pageRoute: string;
  }) => void;
  onViewportChange?: (viewport: StudioBreakpoint) => void;
  highlightedNodeId?: string | null;
  selectedNodeIdOverride?: { nodeId: string; version: number } | null;
  onStudioTreeChange?: (info: { root: StudioFrameNode; targetNodeId: string }) => void;
}

export function WebpageStudioWorkspace({
  projectId,
  projectName,
  pageNode,
  webAppNode,
  allNodes,
  allEdges,
  outputDir,
  onFilesSynced,
  externalStudioSyncVersion,
  onActiveTargetChange,
  onViewportChange,
  highlightedNodeId = null,
  selectedNodeIdOverride = null,
  onStudioTreeChange,
}: WebpageStudioWorkspaceProps) {
  // Dedicated webpage_studio_documents + webpage_studio_nodes tables (never mutates canvas_backend_nodes)
  const dbStudioDocs = useQuery(api.canvas.getStudioDocumentsByProject, {
    projectId: projectId as Id<"projects">,
  });
  const dbStudioNodes = useQuery(api.canvas.getStudioNodesByProject, {
    projectId: projectId as Id<"projects">,
  });
  const upsertStudioDocument = useMutation(api.canvas.upsertStudioDocument);
  const syncPageStudioNodes = useMutation(api.canvas.syncPageStudioNodes);
  const patchNodeData = useMutation(api.canvas.patchNodeData);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);

  const [localStudioDocs, setLocalStudioDocs] = useState<
    Record<string, StudioDocumentRecord>
  >({});

  const studioDocsMap = useMemo(() => {
    const merged = buildStudioDocsMap(dbStudioDocs, dbStudioNodes);
    for (const [nodeId, localDoc] of Object.entries(localStudioDocs)) {
      const dbDoc = merged[nodeId];
      if (!dbDoc || (localDoc.updatedAt ?? 0) >= (dbDoc.updatedAt ?? 0)) {
        merged[nodeId] = localDoc;
      }
    }
    return merged;
  }, [dbStudioDocs, dbStudioNodes, localStudioDocs]);

  const studioDocsMapRef = useRef<Record<string, StudioDocumentRecord>>({});
  studioDocsMapRef.current = studioDocsMap;

  const effectiveAllNodes = useMemo(
    () => mergeStudioDocumentsIntoNodes(allNodes, studioDocsMap),
    [allNodes, studioDocsMap],
  );
  const effectiveWebAppNode = useMemo(() => {
    if (webAppNode) {
      return effectiveAllNodes.find((n) => n.id === webAppNode.id) || webAppNode;
    }
    const webApps = effectiveAllNodes.filter((n) => n.type === "webApp");
    if (webApps.length === 1) return webApps[0]!;
    return null;
  }, [webAppNode, effectiveAllNodes]);
  const effectiveEntryPageNode = useMemo(
    () => effectiveAllNodes.find((n) => n.id === pageNode.id) || pageNode,
    [effectiveAllNodes, pageNode],
  );

  // Active Next.js App Router target node (can switch in-place between Layouts and Pages)
  const [activeTargetNodeId, setActiveTargetNodeId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const match = window.location.pathname.match(/\/pages\/([^/]+)/);
        if (match?.[1]) {
          const urlNodeId = decodeURIComponent(match[1]);
          if (allNodes.some((n) => n.id === urlNodeId)) {
            return urlNodeId;
          }
        }
      } catch {
        // Ignore malformed URL segments
      }
    }
    return pageNode.id;
  });

  const prevPageNodeIdRef = useRef(pageNode.id);
  useEffect(() => {
    if (prevPageNodeIdRef.current !== pageNode.id) {
      prevPageNodeIdRef.current = pageNode.id;
      setActiveTargetNodeId(pageNode.id);
    }
  }, [pageNode.id]);

  // Keep the browser URL in sync with the active in-place target page/layout
  // without triggering a Next.js route navigation or component remount.
  useEffect(() => {
    if (typeof window === "undefined" || !activeTargetNodeId) return;
    const targetPath = `/project/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(activeTargetNodeId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(
        window.history.state,
        "",
        `${targetPath}${window.location.search}${window.location.hash}`,
      );
    }
  }, [projectId, activeTargetNodeId]);

  const activeTargetNode = useMemo(
    () =>
      effectiveAllNodes.find((n) => n.id === activeTargetNodeId) ||
      effectiveEntryPageNode,
    [effectiveAllNodes, activeTargetNodeId, effectiveEntryPageNode],
  );
  const isLayoutTarget = isLayoutPageNode(activeTargetNode);

  const studioRoot: StudioFrameNode = useMemo(
    () => resolveNodeStudioRoot(activeTargetNode),
    [activeTargetNode],
  );

  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([studioRoot.id]);
  const selectedNodeIdsRef = useRef<string[]>(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;
  const studioRootRef = useRef<StudioFrameNode>(studioRoot);
  const prevStudioRootFromMemoRef = useRef<StudioFrameNode>(studioRoot);
  if (prevStudioRootFromMemoRef.current !== studioRoot) {
    prevStudioRootFromMemoRef.current = studioRoot;
    studioRootRef.current = studioRoot;
  }
  const [historyByTarget, setHistoryByTarget] = useState<
    Record<string, StudioTargetHistory>
  >({});
  const historyByTargetRef = useRef<Record<string, StudioTargetHistory>>({});
  const selectedNodeId = selectedNodeIds[selectedNodeIds.length - 1] ?? studioRoot.id;
  const setSelectedNodeId = useCallback((nodeId: string | null) => {
    setSelectedNodeIds(nodeId ? [nodeId] : [studioRoot.id]);
  }, [studioRoot.id]);
  const handleSelectNode = useCallback(
    (nodeId: string, options?: { toggle?: boolean }) => {
      if (!options?.toggle) {
        setSelectedNodeIds([nodeId]);
        return;
      }
      if (nodeId === studioRoot.id) return;
      setSelectedNodeIds((prev) => {
        const withoutRoot = prev.filter((id) => id !== studioRoot.id);
        if (withoutRoot.includes(nodeId)) {
          const next = withoutRoot.filter((id) => id !== nodeId);
          return next.length > 0 ? next : [studioRoot.id];
        }
        return [...withoutRoot, nodeId];
      });
    },
    [studioRoot.id],
  );
  const [activeOverlayNodeId, setActiveOverlayNodeId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<StudioBreakpoint>("desktop");
  const [devicePreview, setDevicePreview] = useState(false);
  const [devicePresetByViewport, setDevicePresetByViewport] = useState<
    Record<StudioBreakpoint, string>
  >(DEFAULT_DEVICE_PRESET_BY_VIEWPORT);
  const [deviceLandscape, setDeviceLandscape] = useState(false);
  const [scrollMode, setScrollMode] = useState<DeviceScrollMode>("scrollable");
  const [showScrollbar, setShowScrollbar] = useState(true);
  const [deviceZoom, setDeviceZoom] = useState<DeviceZoomMode>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`studio_device_zoom_${projectId}`);
        if (saved === "fit") return "fit";
        if (saved === "1" || saved === "0.75" || saved === "0.5") {
          return Number(saved) as DeviceZoomMode;
        }
      } catch {
        // Ignore storage errors
      }
    }
    return "fit";
  });
  const [stageZoom, setStageZoom] = useState<number>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = sessionStorage.getItem(`studio_stage_zoom_${projectId}`);
        if (saved !== null) {
          const parsed = Number(saved);
          if (Number.isFinite(parsed) && parsed >= 0.4 && parsed <= 1.5) {
            return parsed;
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    return 1;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(`studio_device_zoom_${projectId}`, String(deviceZoom));
    } catch {
      // Ignore storage errors
    }
  }, [projectId, deviceZoom]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(`studio_stage_zoom_${projectId}`, String(stageZoom));
    } catch {
      // Ignore storage errors
    }
  }, [projectId, stageZoom]);
  const [darkPreview, setDarkPreview] = useState(
    () => webAppNode?.data?.themeTokens?.darkModeDefault ?? true,
  );
  const hasManualDarkPreviewRef = useRef(false);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [activeDrag, setActiveDrag] = useState<ActiveStudioDrag | null>(null);
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);
  const [rightSidebarMode, setRightSidebarMode] = useState<"inspector" | "theme">("inspector");
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(LEFT_SIDEBAR_DEFAULT_WIDTH);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(RIGHT_SIDEBAR_DEFAULT_WIDTH);
  const [previewStateValues, setPreviewStateValues] = useState<Record<string, unknown>>({});
  const workspaceBodyRef = useRef<HTMLDivElement | null>(null);
  const appliedUrlSelectionRef = useRef<string | null>(null);
  const lastProjectedSignatureByTargetRef = useRef<Record<string, string>>({});
  const prevObservedSectionsSigByTargetRef = useRef<Record<string, string>>({});
  const reconciledSectionsTsByTargetRef = useRef<Record<string, number>>({});
  const patchSectionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
      }
    };
  }, []);

  // Keep selection valid when switching between Layouts and Pages (and support ?selected=<nodeId> deep links)
  useEffect(() => {
    if (typeof window !== "undefined" && appliedUrlSelectionRef.current !== activeTargetNode.id) {
      const selectedParam = new URLSearchParams(window.location.search).get("selected");
      appliedUrlSelectionRef.current = activeTargetNode.id;
      if (selectedParam && findStudioNodeById(studioRoot, selectedParam)) {
        setSelectedNodeIds([selectedParam]);
        setActiveOverlayNodeId(null);
        return;
      }
    }
    setSelectedNodeIds([studioRoot.id]);
    setActiveOverlayNodeId(null);
  }, [activeTargetNode.id, studioRoot.id]);

  const activeDevicePreset = useMemo(
    () => getDevicePresetById(devicePresetByViewport[viewport]),
    [devicePresetByViewport, viewport],
  );

  const rawPageLabel =
    typeof activeTargetNode.data?.label === "string" ? activeTargetNode.data.label : "";
  const pageRoute = pageRouteToUrl(rawPageLabel);
  const pageTitle = parsePageRoute(rawPageLabel) || rawPageLabel || "Page";
  const appPort = webAppNode?.data?.port || "3000";
  const pageUrl = `http://localhost:${appPort}${pageRoute}`;

  useEffect(() => {
    onActiveTargetChange?.({
      nodeId: activeTargetNode.id,
      pageName: pageTitle,
      pageRoute,
    });
  }, [activeTargetNode.id, pageTitle, pageRoute, onActiveTargetChange]);

  useEffect(() => {
    onViewportChange?.(viewport);
  }, [viewport, onViewportChange]);

  useEffect(() => {
    onStudioTreeChange?.({ root: studioRoot, targetNodeId: activeTargetNode.id });
  }, [studioRoot, activeTargetNode.id, onStudioTreeChange]);

  const prevSelectedOverrideVersionRef = useRef(selectedNodeIdOverride?.version ?? 0);
  useEffect(() => {
    if (!selectedNodeIdOverride) return;
    if (selectedNodeIdOverride.version === prevSelectedOverrideVersionRef.current) return;
    prevSelectedOverrideVersionRef.current = selectedNodeIdOverride.version;
    if (findStudioNodeById(studioRootRef.current, selectedNodeIdOverride.nodeId)) {
      setSelectedNodeIds([selectedNodeIdOverride.nodeId]);
    }
  }, [selectedNodeIdOverride]);

  const prevExternalSyncVersionRef = useRef(externalStudioSyncVersion ?? 0);
  useEffect(() => {
    const version = externalStudioSyncVersion ?? 0;
    if (version !== prevExternalSyncVersionRef.current) {
      prevExternalSyncVersionRef.current = version;
      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
        patchSectionsTimerRef.current = null;
      }
      lastProjectedSignatureByTargetRef.current = {};
      reconciledSectionsTsByTargetRef.current = {};
      setLocalStudioDocs({});
    }
  }, [externalStudioSyncVersion]);

  const prevAiEditingRef = useRef<boolean>(Boolean(activeTargetNode.data?.aiEditing));
  useEffect(() => {
    const isEditing = Boolean(activeTargetNode.data?.aiEditing);
    if (prevAiEditingRef.current && !isEditing) {
      setLocalStudioDocs((prev) => {
        if (!prev[activeTargetNode.id] && (!effectiveWebAppNode?.id || !prev[effectiveWebAppNode.id])) {
          return prev;
        }
        const next = { ...prev };
        delete next[activeTargetNode.id];
        if (effectiveWebAppNode?.id) {
          delete next[effectiveWebAppNode.id];
        }
        return next;
      });
    }
    prevAiEditingRef.current = isEditing;
  }, [activeTargetNode.data?.aiEditing, activeTargetNode.id, effectiveWebAppNode?.id]);

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSourceBinding, setCustomSourceBinding] =
    useState<SectionComponentBinding | null>(null);

  const customComponents: CustomStudioComponent[] =
    effectiveWebAppNode?.data?.customComponents || [];
  const themeTokens: ThemeDesignTokens = useMemo(
    () => effectiveWebAppNode?.data?.themeTokens || {},
    [effectiveWebAppNode?.data?.themeTokens],
  );

  useEffect(() => {
    if (
      !hasManualDarkPreviewRef.current &&
      themeTokens.darkModeDefault !== undefined
    ) {
      setDarkPreview(themeTokens.darkModeDefault);
    }
  }, [themeTokens.darkModeDefault]);

  const appRouterEntries = useMemo(
    () => listWebAppRouterEntries(effectiveWebAppNode, effectiveAllNodes, allEdges),
    [effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const segmentChain = useMemo(
    () =>
      resolveNextjsSegmentChain(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const directLayoutNode = useMemo(
    () =>
      resolveLayoutNodeForPage(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const childPagesForLayout = useMemo(() => {
    if (!isLayoutTarget) return [];
    return appRouterEntries
      .filter((entry) => entry.kind === "page")
      .map((entry) => entry.node)
      .filter((candidate) => {
        const chain = resolveNextjsSegmentChain(
          candidate,
          effectiveWebAppNode,
          effectiveAllNodes,
          allEdges,
        );
        return chain.some((seg) => seg.node?.id === activeTargetNode.id);
      });
  }, [
    isLayoutTarget,
    appRouterEntries,
    effectiveWebAppNode,
    effectiveAllNodes,
    allEdges,
    activeTargetNode.id,
  ]);

  const activeSections: PageSection[] = useMemo(
    () => (Array.isArray(activeTargetNode.data?.sections) ? activeTargetNode.data.sections : []),
    [activeTargetNode.data?.sections],
  );

  const studioCatalog = useMemo(
    () =>
      resolveStudioDataAndFunctionCatalog({
        pageNode: activeTargetNode,
        webAppNode: effectiveWebAppNode,
        allNodes: effectiveAllNodes,
        allEdges,
        sections: activeSections,
        studioRoot,
        appRouterEntries,
      }),
    [
      activeTargetNode,
      effectiveWebAppNode,
      effectiveAllNodes,
      allEdges,
      activeSections,
      studioRoot,
      appRouterEntries,
    ],
  );

  const pageTypeMismatches = useMemo(
    () => getWebPageTypeMismatches(activeSections, effectiveAllNodes),
    [activeSections, effectiveAllNodes],
  );

  const projectAndPersistSections = useCallback(
    (nextRoot: StudioFrameNode, baseSections: PageSection[]) => {
      const projectedSections = projectStudioTreeToSectionBindings(
        nextRoot,
        baseSections,
        { isLayout: isLayoutTarget },
      );
      if (areSectionsComponentBindingsEqual(baseSections, projectedSections)) {
        return;
      }

      const targetId = activeTargetNode.id;
      const sig = JSON.stringify(
        projectedSections.map((s) => ({
          id: s.id,
          name: s.name,
          renderMode: s.renderMode,
          cb: s.componentBindings || [],
          actions: (s.actions || []).map((a) => ({ id: a.id, name: a.name })),
        })),
      );
      lastProjectedSignatureByTargetRef.current[targetId] = sig;

      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: projectedSections,
          },
        });
      }

      if (patchSectionsTimerRef.current) {
        clearTimeout(patchSectionsTimerRef.current);
      }
      patchSectionsTimerRef.current = setTimeout(() => {
        patchSectionsTimerRef.current = null;
        void patchNodeData({
          projectId: projectId as Id<"projects">,
          nodeId: targetId,
          patch: { sections: projectedSections },
        }).catch(() => {});
      }, 250);
    },
    [activeTargetNode.id, isLayoutTarget, patchNodeData, projectId],
  );

  const persistStudioRoot = useCallback(
    (
      nextRoot: StudioFrameNode,
      options?: { recordHistory?: boolean; skipSectionProjection?: boolean },
    ) => {
      const normalizedRoot = isLayoutTarget
        ? ensureLayoutHasChildrenSlot(nextRoot)
        : nextRoot;
      const prevRoot = studioRootRef.current;

      if (options?.recordHistory !== false && normalizedRoot !== prevRoot) {
        const targetId = activeTargetNode.id;
        const existing = historyByTargetRef.current[targetId] ?? {
          past: [],
          future: [],
        };
        const nextPast = [
          ...existing.past,
          { root: prevRoot, selectedNodeIds: selectedNodeIdsRef.current },
        ].slice(-MAX_STUDIO_HISTORY);
        const nextHistoryMap: Record<string, StudioTargetHistory> = {
          ...historyByTargetRef.current,
          [targetId]: {
            past: nextPast,
            future: [],
          },
        };
        historyByTargetRef.current = nextHistoryMap;
        setHistoryByTarget(nextHistoryMap);
      }

      studioRootRef.current = normalizedRoot;
      const prevUpdatedAt = studioDocsMapRef.current[activeTargetNode.id]?.updatedAt ?? 0;
      const now = Math.max(Date.now(), prevUpdatedAt + 1);
      const layoutScope = activeTargetNode.data?.layoutScope;

      setLocalStudioDocs((prev) => ({
        ...prev,
        [activeTargetNode.id]: {
          ...(prev[activeTargetNode.id] || {}),
          nodeId: activeTargetNode.id,
          docType: "page",
          studioSchemaVersion: 2,
          studioRoot: normalizedRoot,
          ...(layoutScope ? { layoutScope } : {}),
          updatedAt: now,
        },
      }));

      const flatRecords = flattenStudioTreeToRecords(activeTargetNode.id, normalizedRoot);

      void syncPageStudioNodes({
        projectId: projectId as Id<"projects">,
        pageNodeId: activeTargetNode.id,
        rootNodeId: normalizedRoot.id,
        docType: "page",
        studioSchemaVersion: 2,
        ...(layoutScope ? { layoutScope } : {}),
        nodes: flatRecords,
      }).catch(() => {});

      if (!options?.skipSectionProjection) {
        projectAndPersistSections(normalizedRoot, activeSections);
      }
    },
    [
      isLayoutTarget,
      activeTargetNode.id,
      activeTargetNode.data?.layoutScope,
      activeSections,
      projectAndPersistSections,
      projectId,
      syncPageStudioNodes,
    ],
  );

  // Reconcile edits made on WebPageNode (`sections`, `actions`, `componentBindings`) into existing Studio tree
  useEffect(() => {
    const targetId = activeTargetNode.id;
    // Never overwrite Studio tree from sections while an AI Studio edit is in flight
    if (activeTargetNode.data?.aiEditing) {
      return;
    }

    const incomingSig = JSON.stringify(
      activeSections.map((s) => ({
        id: s.id,
        name: s.name,
        renderMode: s.renderMode,
        cb: s.componentBindings || [],
        actions: (s.actions || []).map((a) => ({ id: a.id, name: a.name })),
      })),
    );
    const prevObservedSig = prevObservedSectionsSigByTargetRef.current[targetId];
    prevObservedSectionsSigByTargetRef.current[targetId] = incomingSig;

    const studioDoc = studioDocsMap[targetId];
    if (!studioDoc?.studioRoot) return;

    // Skip when the sections change was caused by our own Studio -> WebPageNode projection
    if (lastProjectedSignatureByTargetRef.current[targetId] === incomingSig) {
      return;
    }

    const sectionsUpdatedAt =
      typeof activeTargetNode.data?.metadata?.sectionsUpdatedAt === "number"
        ? (activeTargetNode.data.metadata.sectionsUpdatedAt as number)
        : 0;
    const sectionsProjectedFromStudioAt =
      typeof activeTargetNode.data?.metadata?.sectionsProjectedFromStudioAt === "number"
        ? (activeTargetNode.data.metadata.sectionsProjectedFromStudioAt as number)
        : 0;
    const isFromStudioProjection =
      sectionsUpdatedAt > 0 && sectionsProjectedFromStudioAt === sectionsUpdatedAt;

    const hasPendingGraphTimestamp =
      !isFromStudioProjection &&
      sectionsUpdatedAt > (studioDoc.updatedAt ?? 0) &&
      reconciledSectionsTsByTargetRef.current[targetId] !== sectionsUpdatedAt;
    const hasExternalSectionsChange =
      prevObservedSig !== undefined && prevObservedSig !== incomingSig;

    if (!hasExternalSectionsChange && !hasPendingGraphTimestamp) {
      return;
    }

    // If the current Studio tree already projects identically to activeSections,
    // this update came from Studio -> WebPage projection; do not re-persist Studio.
    if (
      !hasPendingGraphTimestamp &&
      areSectionsComponentBindingsEqual(
        activeSections,
        projectStudioTreeToSectionBindings(studioRoot, activeSections, {
          isLayout: isLayoutTarget,
        }),
      )
    ) {
      return;
    }

    if (hasPendingGraphTimestamp) {
      reconciledSectionsTsByTargetRef.current[targetId] = sectionsUpdatedAt;
    }

    const pruneRemovedBindings = hasPendingGraphTimestamp;
    const reconciled = reconcileSectionsWithStudioTree(studioRoot, activeSections, {
      isLayout: isLayoutTarget,
      pruneRemovedBindings,
    });
    if (
      reconciled !== studioRoot &&
      JSON.stringify(reconciled) !== JSON.stringify(studioRoot)
    ) {
      persistStudioRoot(reconciled, {
        recordHistory: false,
        skipSectionProjection: !pruneRemovedBindings,
      });
    } else if (
      !areSectionsComponentBindingsEqual(
        activeSections,
        projectStudioTreeToSectionBindings(studioRoot, activeSections, {
          isLayout: isLayoutTarget,
        }),
      )
    ) {
      projectAndPersistSections(studioRoot, activeSections);
    }
  }, [
    activeTargetNode.id,
    activeTargetNode.data?.aiEditing,
    activeTargetNode.data?.metadata?.sectionsUpdatedAt,
    activeTargetNode.data?.metadata?.sectionsProjectedFromStudioAt,
    activeSections,
    studioDocsMap,
    studioRoot,
    isLayoutTarget,
    persistStudioRoot,
    projectAndPersistSections,
  ]);

  const resolveTargetSectionIdForSelection = useCallback((): string | null => {
    if (selectedNodeId) {
      const findEnclosingSectionId = (frame: StudioFrameNode, curSecId?: string): string | null => {
        const nextSecId = frame.sectionId || curSecId;
        if (frame.id === selectedNodeId) return nextSecId || null;
        for (const child of frame.children) {
          if (child.id === selectedNodeId) return nextSecId || null;
          if (child.nodeType === "frame") {
            const found = findEnclosingSectionId(child, nextSecId);
            if (found) return found;
          } else if (child.nodeType === "component" && child.slots) {
            for (const slot of Object.values(child.slots)) {
              const found = findEnclosingSectionId(slot, nextSecId);
              if (found) return found;
            }
          }
        }
        return null;
      };
      const matched = findEnclosingSectionId(studioRoot);
      if (matched) return matched;
    }
    return (
      (isLayoutTarget
        ? activeSections.find((s) => !s.name?.toLowerCase().includes("children"))
        : activeSections[0])?.id || null
    );
  }, [selectedNodeId, studioRoot, isLayoutTarget, activeSections]);

  const handleEnsureStateSubscribed = useCallback(
    (opt: StudioCatalogDataOption) => {
      if (opt.alreadySubscribed) return;
      const targetId = activeTargetNode.id;
      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      const baseSections: PageSection[] = Array.isArray(storeNode?.data?.sections)
        ? storeNode!.data.sections
        : activeSections;

      const targetSecId = resolveTargetSectionIdForSelection();
      const ensuredSections: PageSection[] =
        baseSections.length > 0
          ? baseSections
          : [
              {
                id: `sec-${Date.now()}`,
                name: "Main",
                renderMode: "client",
                loadStrategy: "eager",
                actions: [],
                stateObjects: [],
                componentBindings: [],
              },
            ];
      const chosenSecId = targetSecId || ensuredSections[0]!.id;

      const isHook = Boolean(opt.hookNodeId && opt.hookId);
      const newObj: PageStateObject = isHook
        ? {
            id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: opt.stateName,
            type: opt.fieldType || "string",
            defaultValue: opt.defaultValue as PageStateObject["defaultValue"],
            sourceType: "hook",
            hookNodeId: opt.hookNodeId,
            hookId: opt.hookId,
            hookName: opt.hookName,
            hookScope: opt.hookScope,
            hookType: opt.hookType,
            renderConfig: { enabled: false, component: "badge" },
          }
        : {
            id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: opt.stateName,
            type: opt.fieldType || "string",
            defaultValue: opt.defaultValue as PageStateObject["defaultValue"],
            sourceType: "store",
            storeId: opt.storeId,
            storeName: opt.storeName,
            fieldId: opt.fieldId,
            renderConfig: { enabled: false, component: "badge" },
          };

      const nextSections = ensuredSections.map((sec) => {
        if (sec.id !== chosenSecId) return sec;
        const existingObjs = sec.stateObjects || [];
        if (existingObjs.some((s) => s.name === opt.stateName && s.storeName === opt.storeName)) {
          return sec;
        }
        const nextHookRefs =
          isHook && opt.hookNodeId && opt.hookId
            ? [
                ...(sec.hookRefs || []),
                ...((sec.hookRefs || []).some(
                  (r) => r.hookNodeId === opt.hookNodeId && r.hookId === opt.hookId,
                )
                  ? []
                  : [
                      {
                        hookNodeId: opt.hookNodeId,
                        hookId: opt.hookId,
                        hookName: opt.hookName,
                        hookType: opt.hookType,
                        hookScope: opt.hookScope,
                      },
                    ]),
              ]
            : sec.hookRefs;
        return {
          ...sec,
          stateObjects: [...existingObjs, newObj],
          ...(nextHookRefs ? { hookRefs: nextHookRefs } : {}),
        };
      });

      const nextMeta = {
        ...(storeNode?.data?.metadata || activeTargetNode.data?.metadata || {}),
        sectionsUpdatedAt: Date.now(),
      };
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: nextSections,
            metadata: nextMeta,
          },
        });
      }
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: targetId,
        patch: { sections: nextSections, metadata: nextMeta },
      }).catch(() => {});
    },
    [
      activeTargetNode.id,
      activeTargetNode.data?.metadata,
      activeSections,
      resolveTargetSectionIdForSelection,
      patchNodeData,
      projectId,
    ],
  );

  const handleCreateSectionAction = useCallback(
    (name: string, event: string): UIEventItem | null => {
      const targetId = activeTargetNode.id;
      const storeState = useBackendCanvasStore.getState();
      const storeNode = storeState.nodes.find((n) => n.id === targetId);
      const baseSections: PageSection[] = Array.isArray(storeNode?.data?.sections)
        ? storeNode!.data.sections
        : activeSections;
      const ensuredSections: PageSection[] =
        baseSections.length > 0
          ? baseSections
          : [
              {
                id: `sec-${Date.now()}`,
                name: "Main",
                renderMode: "client",
                loadStrategy: "eager",
                actions: [],
                componentBindings: [],
              },
            ];
      const chosenSecId = resolveTargetSectionIdForSelection() || ensuredSections[0]!.id;
      const newAction: UIEventItem = {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: name || "handleAction",
        event: event || "click",
      };
      const nextSections = ensuredSections.map((sec) =>
        sec.id === chosenSecId
          ? { ...sec, actions: [...(sec.actions || []), newAction] }
          : sec,
      );
      const nextMeta = {
        ...(storeNode?.data?.metadata || activeTargetNode.data?.metadata || {}),
        sectionsUpdatedAt: Date.now(),
      };
      if (storeNode) {
        storeState.updateNode(targetId, {
          data: {
            ...storeNode.data,
            sections: nextSections,
            metadata: nextMeta,
          },
        });
      }
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: targetId,
        patch: { sections: nextSections, metadata: nextMeta },
      }).catch(() => {});
      return newAction;
    },
    [
      activeTargetNode.id,
      activeTargetNode.data?.metadata,
      activeSections,
      resolveTargetSectionIdForSelection,
      patchNodeData,
      projectId,
    ],
  );

  const restoreSelectionForRoot = useCallback(
    (root: StudioFrameNode, candidateIds: string[]) => {
      const validIds = candidateIds.filter(
        (id) => id === root.id || Boolean(findStudioNodeById(root, id)),
      );
      setSelectedNodeIds(validIds.length > 0 ? validIds : [root.id]);
      if (
        activeOverlayNodeId &&
        !findStudioNodeById(root, activeOverlayNodeId)
      ) {
        setActiveOverlayNodeId(null);
      }
    },
    [activeOverlayNodeId],
  );

  const currentTargetHistory = historyByTarget[activeTargetNode.id];
  const canUndo = (currentTargetHistory?.past.length ?? 0) > 0;
  const canRedo = (currentTargetHistory?.future.length ?? 0) > 0;

  const handleUndo = useCallback(() => {
    const targetId = activeTargetNode.id;
    const current = historyByTargetRef.current[targetId];
    if (!current || current.past.length === 0) return;

    const previousEntry = current.past[current.past.length - 1]!;
    const nextPast = current.past.slice(0, -1);
    const redoEntry: StudioHistoryEntry = {
      root: studioRootRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
    };
    const nextHistoryMap: Record<string, StudioTargetHistory> = {
      ...historyByTargetRef.current,
      [targetId]: {
        past: nextPast,
        future: [redoEntry, ...current.future].slice(0, MAX_STUDIO_HISTORY),
      },
    };
    historyByTargetRef.current = nextHistoryMap;
    setHistoryByTarget(nextHistoryMap);

    persistStudioRoot(previousEntry.root, { recordHistory: false });
    restoreSelectionForRoot(previousEntry.root, previousEntry.selectedNodeIds);
  }, [activeTargetNode.id, persistStudioRoot, restoreSelectionForRoot]);

  const handleRedo = useCallback(() => {
    const targetId = activeTargetNode.id;
    const current = historyByTargetRef.current[targetId];
    if (!current || current.future.length === 0) return;

    const nextEntry = current.future[0]!;
    const nextFuture = current.future.slice(1);
    const undoEntry: StudioHistoryEntry = {
      root: studioRootRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
    };
    const nextHistoryMap: Record<string, StudioTargetHistory> = {
      ...historyByTargetRef.current,
      [targetId]: {
        past: [...current.past, undoEntry].slice(-MAX_STUDIO_HISTORY),
        future: nextFuture,
      },
    };
    historyByTargetRef.current = nextHistoryMap;
    setHistoryByTarget(nextHistoryMap);

    persistStudioRoot(nextEntry.root, { recordHistory: false });
    restoreSelectionForRoot(nextEntry.root, nextEntry.selectedNodeIds);
  }, [activeTargetNode.id, persistStudioRoot, restoreSelectionForRoot]);

  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<StudioNode>) => {
      let next = updateStudioNodeById(studioRoot, nodeId, (node) => {
        const merged = {
          ...node,
          ...patch,
        } as StudioNode;
        return isSidebarStudioNode(merged) ? sanitizeSidebarStudioNode(merged) : merged;
      });

      const nextSidebarSide =
        "propMappings" in patch &&
        patch.propMappings &&
        "sidebarSide" in patch.propMappings
          ? patch.propMappings.sidebarSide
          : undefined;
      if (nextSidebarSide === "left" || nextSidebarSide === "right") {
        next = syncSidebarNodePositionForSide(next, nodeId, nextSidebarSide, viewport);
      }

      persistStudioRoot(next);
    },
    [studioRoot, viewport, persistStudioRoot],
  );

  const handleInsertIntoFrame = useCallback(
    (
      frameId: string,
      componentType: ComponentBindingType,
      index?: number,
      customComponentId?: string,
      initialLayoutPatch?: Partial<StudioBoxLayout>,
    ) => {
      const customComp = customComponentId
        ? customComponents.find((c) => c.id === customComponentId)
        : undefined;
      const baseName = customComp
        ? customComp.name
        : componentType === "stack-v"
          ? "Stack"
          : componentType === "stack-h"
            ? "Row Stack"
            : componentType === "div"
              ? "Div"
              : componentType === "children-slot"
                ? "{children}"
                : `${componentType.charAt(0).toUpperCase() + componentType.slice(1)}`;
      const baseNode = buildDefaultStudioNode({
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: baseName,
        componentType,
        customComponentId,
      });
      const newNode: StudioNode =
        initialLayoutPatch && componentType !== "sidebar"
          ? {
              ...baseNode,
              layout: {
                ...baseNode.layout,
                ...initialLayoutPatch,
              },
            }
          : baseNode;

      const next = insertStudioNode(studioRoot, frameId, newNode, index);
      persistStudioRoot(next);
      setSelectedNodeId(newNode.id);
    },
    [studioRoot, customComponents, persistStudioRoot],
  );

  const handleInsertFromPalette = useCallback(
    (componentType: ComponentBindingType, customComp?: CustomStudioComponent) => {
      let targetFrameId = studioRoot.id;
      let targetIndex: number | undefined;

      const activeOverlayNode = activeOverlayNodeId
        ? findStudioNodeById(studioRoot, activeOverlayNodeId)
        : undefined;
      const activeOverlaySlot =
        activeOverlayNode?.nodeType === "component"
          ? activeOverlayNode.slots?.overlay
          : undefined;

      if (selectedNodeId) {
        const selected = findStudioNodeById(studioRoot, selectedNodeId);
        if (selected?.nodeType === "frame") {
          targetFrameId = selected.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "tabs" &&
          selected.slots &&
          (componentType === "tabs-trigger" ||
            componentType === "tabs-list" ||
            componentType === "tabs-content")
        ) {
          if (componentType === "tabs-trigger") {
            const listNode = selected.slots.list?.children.find(
              (c) => c.nodeType === "component" && c.componentType === "tabs-list",
            );
            const triggerTarget =
              listNode && listNode.nodeType === "component"
                ? listNode.slots?.content
                : selected.slots.list;
            if (triggerTarget) {
              targetFrameId = triggerTarget.id;
            }
          } else if (componentType === "tabs-list" && selected.slots.list) {
            targetFrameId = selected.slots.list.id;
          } else if (componentType === "tabs-content" && selected.slots.content) {
            targetFrameId = selected.slots.content.id;
          }
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "accordion" &&
          selected.slots?.content &&
          componentType === "accordion-item"
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "accordion-item" &&
          selected.slots?.content &&
          (componentType === "accordion-trigger" || componentType === "accordion-content")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "collapsible" &&
          selected.slots?.content &&
          (componentType === "collapsible-trigger" || componentType === "collapsible-content")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "collapsible" &&
          selected.slots?.content &&
          componentType !== "sidebar" &&
          componentType !== "topbar"
        ) {
          const contentChild = selected.slots.content.children.find(
            (c) => c.nodeType === "component" && c.componentType === "collapsible-content",
          );
          targetFrameId =
            contentChild && contentChild.nodeType === "component" && contentChild.slots?.content
              ? contentChild.slots.content.id
              : selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "select" &&
          selected.slots
        ) {
          if (componentType === "select-trigger" && selected.slots.trigger) {
            targetFrameId = selected.slots.trigger.id;
          } else if (componentType === "select-content" && selected.slots.content) {
            targetFrameId = selected.slots.content.id;
          } else if (
            componentType === "select-group" ||
            componentType === "select-label" ||
            componentType === "select-item" ||
            componentType === "select-separator"
          ) {
            const contentNode = selected.slots.content?.children.find(
              (c) => c.nodeType === "component" && c.componentType === "select-content",
            );
            const contentTarget =
              contentNode && contentNode.nodeType === "component"
                ? contentNode.slots?.content
                : selected.slots.content;
            if (contentTarget) {
              targetFrameId = contentTarget.id;
            }
          }
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "radio-group" &&
          selected.slots?.content &&
          componentType === "radio-group-item"
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "combobox" &&
          selected.slots
        ) {
          if (componentType === "combobox-input" && selected.slots.input) {
            targetFrameId = selected.slots.input.id;
          } else if (componentType === "combobox-content" && selected.slots.content) {
            targetFrameId = selected.slots.content.id;
          } else if (componentType === "combobox-empty") {
            const contentNode = selected.slots.content?.children.find(
              (c) => c.nodeType === "component" && c.componentType === "combobox-content",
            );
            const contentTarget =
              contentNode && contentNode.nodeType === "component"
                ? contentNode.slots?.content
                : selected.slots.content;
            if (contentTarget) targetFrameId = contentTarget.id;
          } else if (
            componentType === "combobox-list" ||
            componentType === "combobox-group" ||
            componentType === "combobox-label" ||
            componentType === "combobox-item" ||
            componentType === "combobox-separator"
          ) {
            const contentNode = selected.slots.content?.children.find(
              (c) => c.nodeType === "component" && c.componentType === "combobox-content",
            );
            const listNode =
              contentNode && contentNode.nodeType === "component"
                ? contentNode.slots?.content?.children.find(
                    (c) => c.nodeType === "component" && c.componentType === "combobox-list",
                  )
                : undefined;
            const listTarget =
              componentType === "combobox-list"
                ? contentNode && contentNode.nodeType === "component"
                  ? contentNode.slots?.content
                  : selected.slots.content
                : listNode && listNode.nodeType === "component"
                  ? listNode.slots?.content
                  : contentNode && contentNode.nodeType === "component"
                    ? contentNode.slots?.content
                    : selected.slots.content;
            if (listTarget) targetFrameId = listTarget.id;
          }
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "input-group" &&
          selected.slots?.content
        ) {
          if (
            componentType === "input-group-input" ||
            componentType === "input-group-textarea" ||
            componentType === "input-group-addon"
          ) {
            targetFrameId = selected.slots.content.id;
          } else if (
            componentType === "input-group-button" ||
            componentType === "input-group-text"
          ) {
            const addonNode = selected.slots.content.children.find(
              (c) => c.nodeType === "component" && c.componentType === "input-group-addon",
            );
            const addonTarget =
              addonNode && addonNode.nodeType === "component"
                ? addonNode.slots?.content
                : selected.slots.content;
            if (addonTarget) targetFrameId = addonTarget.id;
          }
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "input-otp" &&
          selected.slots?.content
        ) {
          if (
            componentType === "input-otp-group" ||
            componentType === "input-otp-separator"
          ) {
            targetFrameId = selected.slots.content.id;
          } else if (componentType === "input-otp-slot") {
            const grpNode = selected.slots.content.children.find(
              (c) => c.nodeType === "component" && c.componentType === "input-otp-group",
            );
            const grpTarget =
              grpNode && grpNode.nodeType === "component"
                ? grpNode.slots?.content
                : selected.slots.content;
            if (grpTarget) targetFrameId = grpTarget.id;
          }
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "item-group" &&
          selected.slots?.content &&
          (componentType === "item" || componentType === "item-separator")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "item" &&
          selected.slots?.content &&
          (componentType === "item-media" ||
            componentType === "item-content" ||
            componentType === "item-actions" ||
            componentType === "item-header" ||
            componentType === "item-footer")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "item-content" &&
          selected.slots?.content &&
          (componentType === "item-title" || componentType === "item-description")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "alert" &&
          selected.slots?.content &&
          (componentType === "alert-title" ||
            componentType === "alert-description" ||
            componentType === "alert-action")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "attachment-group" &&
          selected.slots?.content &&
          componentType === "attachment"
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "attachment" &&
          selected.slots?.content &&
          (componentType === "attachment-media" ||
            componentType === "attachment-content" ||
            componentType === "attachment-actions" ||
            componentType === "attachment-trigger")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "attachment-content" &&
          selected.slots?.content &&
          (componentType === "attachment-title" || componentType === "attachment-description")
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.componentType === "attachment-actions" &&
          selected.slots?.content &&
          componentType === "attachment-action"
        ) {
          targetFrameId = selected.slots.content.id;
        } else if (
          selected?.nodeType === "component" &&
          selected.slots &&
          (selected.interactionKind === "overlay" ||
            selected.componentType === "sidebar" ||
            selected.componentType === "sidebar-group" ||
            selected.componentType === "card" ||
            selected.componentType === "scroll-area" ||
            selected.componentType === "tabs-list" ||
            selected.componentType === "accordion-content" ||
            selected.componentType === "collapsible-content" ||
            selected.componentType === "select-trigger" ||
            selected.componentType === "select-content" ||
            selected.componentType === "select-group" ||
            selected.componentType === "radio-group" ||
            selected.componentType === "combobox-content" ||
            selected.componentType === "combobox-list" ||
            selected.componentType === "combobox-group" ||
            selected.componentType === "input-group" ||
            selected.componentType === "input-group-addon" ||
            selected.componentType === "input-otp" ||
            selected.componentType === "input-otp-group" ||
            selected.componentType === "item-group" ||
            selected.componentType === "item" ||
            selected.componentType === "item-media" ||
            selected.componentType === "item-content" ||
            selected.componentType === "item-actions" ||
            selected.componentType === "item-header" ||
            selected.componentType === "item-footer" ||
            selected.componentType === "alert" ||
            selected.componentType === "alert-action" ||
            selected.componentType === "attachment-group" ||
            selected.componentType === "attachment" ||
            selected.componentType === "attachment-media" ||
            selected.componentType === "attachment-content" ||
            selected.componentType === "attachment-actions") &&
          componentType !== "sidebar" &&
          componentType !== "topbar"
        ) {
          const preferredSlot =
            selected.slots.overlay ||
            selected.slots.content ||
            selected.slots.header ||
            selected.slots.footer ||
            Object.values(selected.slots)[0];
          if (preferredSlot) {
            targetFrameId = preferredSlot.id;
          }
        } else if (selected) {
          const parentInfo = findParentFrame(studioRoot, selected.id);
          if (parentInfo) {
            targetFrameId = parentInfo.parent.id;
            targetIndex = parentInfo.index + 1;
          }
        }
      } else if (activeOverlaySlot) {
        targetFrameId = activeOverlaySlot.id;
      }

      handleInsertIntoFrame(
        targetFrameId,
        componentType,
        targetIndex,
        customComp?.id,
      );
    },
    [studioRoot, selectedNodeId, activeOverlayNodeId, handleInsertIntoFrame],
  );

  const handleMoveNode = useCallback(
    (nodeId: string, targetFrameId: string, targetIndex?: number) => {
      let next = moveStudioNode(studioRoot, nodeId, targetFrameId, targetIndex);
      if (next !== studioRoot) {
        const movedNode = findStudioNodeById(next, nodeId);
        const parentInfo = findParentFrame(next, nodeId);
        if (
          movedNode &&
          movedNode.nodeType === "component" &&
          movedNode.componentType === "sidebar" &&
          parentInfo &&
          parentInfo.parent.children.length > 1
        ) {
          const parentDisplay = resolveNodeEffectiveLayout(
            parentInfo.parent,
            viewport,
          ).frameLayout?.display;
          if (parentDisplay === "stack-h") {
            const inferredSide =
              parentInfo.index === parentInfo.parent.children.length - 1
                ? "right"
                : parentInfo.index === 0
                  ? "left"
                  : null;
            if (inferredSide) {
              next = updateStudioNodeById(next, nodeId, (n) =>
                n.nodeType === "component"
                  ? {
                      ...n,
                      propMappings: {
                        ...(n.propMappings || {}),
                        sidebarSide: inferredSide,
                      },
                      bindings: {
                        ...(n.bindings || {}),
                        sidebarSide: { kind: "static", value: inferredSide },
                      },
                    }
                  : n,
              );
            }
          }
        }
        persistStudioRoot(next);
        setSelectedNodeId(nodeId);
      }
    },
    [studioRoot, viewport, persistStudioRoot],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (nodeId === studioRoot.id) return;
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      if (target.locked) {
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }
      if (isLayoutTarget) {
        const totalSlots = countChildrenSlots(studioRoot);
        const targetSlots = countChildrenSlots(target);
        if (totalSlots > 0 && targetSlots >= totalSlots) {
          toast.info("A Next.js Layout must keep its {children} slot.");
          return;
        }
      }

      const next = deleteStudioNode(studioRoot, nodeId, {
        protectChildrenSlot: isLayoutTarget,
      });
      if (next !== studioRoot) {
        persistStudioRoot(next);
        if (selectedNodeId === nodeId) setSelectedNodeId(studioRoot.id);
        if (activeOverlayNodeId === nodeId) setActiveOverlayNodeId(null);
      }
    },
    [
      studioRoot,
      isLayoutTarget,
      selectedNodeId,
      activeOverlayNodeId,
      persistStudioRoot,
    ],
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      const { root: next, duplicatedId } = duplicateStudioNode(studioRoot, nodeId);
      if (duplicatedId) {
        persistStudioRoot(next);
        setSelectedNodeId(duplicatedId);
      }
    },
    [studioRoot, persistStudioRoot],
  );

  const handleWrapInFrame = useCallback(
    (nodeId: string, display: StudioFrameDisplay = "stack-v") => {
      const { root: next, frameId } = wrapStudioNodeInFrame(studioRoot, nodeId, display);
      if (frameId) {
        persistStudioRoot(next);
        setSelectedNodeId(frameId);
      }
    },
    [studioRoot, persistStudioRoot, setSelectedNodeId],
  );

  const handleGroupSelection = useCallback(
    (nodeIds?: string[], display: StudioFrameDisplay = "stack-v") => {
      const targetIds = nodeIds ?? selectedNodeIds;
      const res = groupStudioNodesInFrame(studioRoot, targetIds, display);
      if (res.ok && res.frameId) {
        persistStudioRoot(res.root);
        setSelectedNodeIds([res.frameId]);
        return;
      }
      if (res.reason === "different-parents") {
        toast.info(
          "Cannot group elements from different containers (e.g. Header and Footer). Select siblings in the same container.",
        );
      } else if (res.reason === "locked") {
        toast.info("Unlock selected elements before grouping.");
      } else if (res.reason === "slot-frame") {
        toast.info("Container slots cannot be grouped.");
      } else if (res.reason === "root-selected") {
        toast.info("Cannot group the root page container.");
      }
    },
    [studioRoot, selectedNodeIds, persistStudioRoot],
  );

  const handleDeleteSelection = useCallback(
    (nodeIds: string[]) => {
      const targets = nodeIds
        .filter((id) => id !== studioRoot.id)
        .map((id) => findStudioNodeById(studioRoot, id))
        .filter((n): n is StudioNode => Boolean(n));
      if (targets.length === 0) return;

      if (targets.some((n) => n.locked)) {
        toast.info("One or more selected components are locked. Unlock them to delete.");
        return;
      }
      if (targets.some((n) => n.nodeType === "frame" && !findParentFrame(studioRoot, n.id))) {
        toast.info("Container slots cannot be deleted.");
        return;
      }

      let next = studioRoot;
      for (const t of targets) {
        next = deleteStudioNode(next, t.id, { protectChildrenSlot: isLayoutTarget });
      }
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeIds([studioRoot.id]);
        if (activeOverlayNodeId && nodeIds.includes(activeOverlayNodeId)) {
          setActiveOverlayNodeId(null);
        }
      }
    },
    [studioRoot, isLayoutTarget, activeOverlayNodeId, persistStudioRoot],
  );

  const handleUnwrapFrame = useCallback(
    (frameId: string) => {
      const next = unwrapStudioFrame(studioRoot, frameId);
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeId(studioRoot.id);
      }
    },
    [studioRoot, persistStudioRoot],
  );

  const handleToggleNodeHidden = useCallback(
    (nodeId: string) => {
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      handleUpdateNode(nodeId, { hidden: !target.hidden });
    },
    [studioRoot, handleUpdateNode],
  );

  const handleToggleNodeLocked = useCallback(
    (nodeId: string) => {
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      handleUpdateNode(nodeId, { locked: !target.locked });
    },
    [studioRoot, handleUpdateNode],
  );

  const handleSaveCustomComponent = useCallback(
    (component: CustomStudioComponent) => {
      if (!effectiveWebAppNode) {
        toast.error("Connect this page to a WebApp node to save reusable custom components.");
        return;
      }
      const nextCustom = [...customComponents, component];
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          customComponents: nextCustom,
          updatedAt: now,
        },
      }));
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        customComponents: nextCustom,
      }).catch(() => {});
      toast.success(`Saved custom component "${component.name}"`);
    },
    [effectiveWebAppNode, customComponents, studioDocsMap, upsertStudioDocument, projectId],
  );

  const handleUpdateThemeTokens = useCallback(
    (patch: Partial<ThemeDesignTokens>) => {
      if (!effectiveWebAppNode) return;
      const nextTokens = { ...themeTokens, ...patch };
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          themeTokens: nextTokens,
          updatedAt: now,
        },
      }));
      const storeState = useBackendCanvasStore.getState();
      const rawWebAppNode = storeState.nodes.find(
        (n) => n.id === effectiveWebAppNode.id,
      );
      if (rawWebAppNode) {
        // Strip Studio-document-only overlay fields so canvas_backend_nodes
        // matches Convex's webApp validator (studioSchemaVersion lives in webpage_studio_documents).
        const cleanWebAppData: BackendNode["data"] = {
          ...(rawWebAppNode.data || { label: effectiveWebAppNode.data?.label || "Web App" }),
        };
        const cleanRecord = cleanWebAppData as Record<string, unknown>;
        delete cleanRecord.studioSchemaVersion;
        delete cleanRecord.studioRoot;
        delete cleanRecord.studioEnabled;
        delete cleanRecord.separateUiAndCode;
        delete cleanRecord.layoutScope;
        storeState.updateNode(rawWebAppNode.id, {
          data: {
            ...cleanWebAppData,
            themeTokens: nextTokens,
          },
        });
      }
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        themeTokens: nextTokens,
      }).catch(() => {});
    },
    [effectiveWebAppNode, themeTokens, studioDocsMap, upsertStudioDocument, projectId],
  );

  // Compile Next.js App Router layouts + page into apps/<appSlug>/ and packages/ui/
  const handleCompileAndSyncToDisk = useCallback(async () => {
    setIsSyncing(true);
    try {
      const updatedActiveNode: BackendNode = {
        ...activeTargetNode,
        data: {
          ...activeTargetNode.data,
          studioEnabled: true,
          studioSchemaVersion: 2,
          separateUiAndCode: true,
          studioRoot,
        },
      };

      const appSlug =
        effectiveWebAppNode?.data?.appSlug ||
        (effectiveWebAppNode?.data?.label
          ? effectiveWebAppNode.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
          : "web-app");

      const updatedAllNodes = effectiveAllNodes.map((n) =>
        n.id === activeTargetNode.id ? updatedActiveNode : n,
      );
      const routerWebPages = appRouterEntries.map((e) =>
        e.node.id === activeTargetNode.id ? updatedActiveNode : e.node,
      );

      const compiled =
        routerWebPages.length > 0
          ? compileWebPageNodes(
              routerWebPages,
              endpoints,
              events,
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
            )
          : compileWebPageNode(
              updatedActiveNode,
              endpoints,
              events,
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
            );

      const uiPkg = compileUiPackage(themeTokens);
      const normalizeRelPath = (relPath: string) =>
        relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const filesToWrite = [
        ...compiled.files.map((f) => ({
          filename: `apps/${appSlug}/${normalizeRelPath(f.filename)}`,
          content: f.content,
        })),
        ...uiPkg.files.map((f) => ({
          filename: `packages/ui/${normalizeRelPath(f.filename)}`,
          content: f.content,
        })),
      ];

      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.writeProject) {
          await electronApi.fs.writeProject(outputDir, filesToWrite, { cleanStale: false });
          onFilesSynced?.();
          toast.success(
            `Generated ${filesToWrite.length} Next.js App Router & UI files into apps/${appSlug}/`,
          );
          return;
        }
      }

      toast.success(
        `Compiled ${filesToWrite.length} files (target: apps/${appSlug}/)`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Compile sync failed:", err);
      toast.error("Failed to compile Studio design");
    } finally {
      setIsSyncing(false);
    }
  }, [
    activeTargetNode,
    studioRoot,
    effectiveWebAppNode,
    effectiveAllNodes,
    endpoints,
    events,
    allEdges,
    appRouterEntries,
    projectName,
    themeTokens,
    outputDir,
    onFilesSynced,
  ]);

  const handleRemoveGeneratedFiles = useCallback(async () => {
    setIsRemoving(true);
    try {
      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.deleteFiles) {
          const result = await electronApi.fs.deleteFiles(outputDir, [
            STUDIO_GENERATED_DIR,
          ]);
          if (!result.success) {
            toast.error(
              result.errors?.[0] || "Failed to remove generated Studio files",
            );
            return;
          }
          onFilesSynced?.();
          if (result.deletedCount > 0) {
            toast.success(
              `Removed generated Studio files from ${STUDIO_GENERATED_DIR}/`,
            );
          } else {
            toast.info(
              `No generated Studio files found in ${STUDIO_GENERATED_DIR}/`,
            );
          }
          return;
        }
        toast.error("File deletion is unavailable in this desktop build.");
        return;
      }

      toast.info(
        `Generated files are written to ${STUDIO_GENERATED_DIR}/ when synced to a local workspace.`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Remove generated files failed:", err);
      toast.error("Failed to remove generated Studio files");
    } finally {
      setIsRemoving(false);
    }
  }, [outputDir, onFilesSynced]);

  const selectedNode = useMemo(
    () =>
      (selectedNodeId ? findStudioNodeById(studioRoot, selectedNodeId) : studioRoot) ??
      studioRoot,
    [studioRoot, selectedNodeId],
  );

  const handleNavigateRoute = useCallback(
    (href: string) => {
      const normalized = href.trim();
      if (!normalized || normalized === "#") return;
      const trimmed =
        normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
      const match = appRouterEntries.find(
        (entry) =>
          entry.kind === "page" &&
          (entry.routeUrl === normalized ||
            entry.routeUrl === trimmed ||
            entry.label === normalized),
      );
      if (match) {
        setActiveTargetNodeId(match.node.id);
      }
    },
    [appRouterEntries],
  );

  // Keyboard shortcuts: Undo/Redo, Delete, Wrap (Ctrl/Cmd+G), Ungroup (Ctrl/Cmd+Shift+G), Duplicate (Ctrl/Cmd+D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        devicePreview ||
        customModalOpen ||
        activeOverlayNodeId
      ) {
        return;
      }

      const target = e.target;
      if (target instanceof HTMLElement) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(
            target.closest(
              '[contenteditable="true"], .monaco-editor, [role="textbox"], [role="listbox"], [role="option"]',
            ),
          )
        ) {
          return;
        }
      }

      const mod = e.metaKey || e.ctrlKey;

      if (mod && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          if (selectedNodeIds.length === 1 && selectedNode?.nodeType === "frame" && selectedNode.id !== studioRoot.id) {
            handleUnwrapFrame(selectedNode.id);
          }
          return;
        }
        if (selectedNodeIds.length > 1) {
          handleGroupSelection(selectedNodeIds, "stack-v");
          return;
        }
        if (!selectedNode || selectedNode.id === studioRoot.id) return;
        handleWrapInFrame(selectedNode.id, "stack-v");
        return;
      }

      if (mod && e.key.toLowerCase() === "d") {
        if (!selectedNode || selectedNode.id === studioRoot.id) return;
        e.preventDefault();
        handleDuplicateNode(selectedNode.id);
        return;
      }

      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (mod || e.altKey) return;
      if (selectedNodeIds.length > 1) {
        e.preventDefault();
        handleDeleteSelection(selectedNodeIds);
        return;
      }
      if (!selectedNode || selectedNode.id === studioRoot.id) return;

      if (selectedNode.locked) {
        e.preventDefault();
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }

      e.preventDefault();
      handleDeleteNode(selectedNode.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedNode,
    selectedNodeIds,
    studioRoot.id,
    devicePreview,
    customModalOpen,
    activeOverlayNodeId,
    handleDeleteNode,
    handleDeleteSelection,
    handleDuplicateNode,
    handleGroupSelection,
    handleWrapInFrame,
    handleUnwrapFrame,
    handleUndo,
    handleRedo,
  ]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-background">
      {/* Work in Progress Banner */}
      <div
        role="status"
        aria-label="Work in progress"
        className="px-3 py-1.5 border-b border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2 text-[11px] shrink-0 select-none"
      >
        <Construction className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className="font-semibold uppercase tracking-wide text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 shrink-0">
          Work in Progress
        </span>
        <span className="truncate">
          Webpage Studio (Next.js App Router + Auto-Layout) — edits sync to your app pages when compiled.
        </span>
      </div>

      {/* Studio Sub-Toolbar */}
      <div className="h-10 px-3 border-b border-sidebar-border bg-sidebar/70 flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={leftSidebarCollapsed ? "ghost" : "secondary"}
            size="sm"
            className="h-7 w-7 p-0 shrink-0"
            onClick={() => setLeftSidebarCollapsed((c) => !c)}
            aria-label={leftSidebarCollapsed ? "Expand left sidebar" : "Collapse left sidebar"}
            aria-expanded={!leftSidebarCollapsed}
            title={leftSidebarCollapsed ? "Expand left sidebar" : "Collapse left sidebar"}
          >
            {leftSidebarCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </Button>

          {/* Undo / Redo */}
          <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0 shrink-0"
              disabled={!canUndo}
              onClick={handleUndo}
              aria-label="Undo"
              title="Undo (Ctrl/Cmd+Z)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 w-6 p-0 shrink-0"
              disabled={!canRedo}
              onClick={handleRedo}
              aria-label="Redo"
              title="Redo (Ctrl/Cmd+Shift+Z)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </Button>
          </div>

          {/* Viewport Switcher */}
          <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
            {(
              [
                { id: "desktop", icon: Laptop, label: "Desktop" },
                { id: "tablet", icon: Tablet, label: "Tablet" },
                { id: "mobile", icon: Smartphone, label: "Mobile" },
              ] as const
            ).map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${viewport === vp.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{vp.label}</span>
                </button>
              );
            })}
          </div>

          {/* Framer Quick-Insert Tools (Frame, Div, Stack H, Stack V, Text) */}
          <div className="hidden md:flex items-center bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
            {(
              [
                { type: "frame" as ComponentBindingType, icon: Box, title: "Insert Frame" },
                { type: "div" as ComponentBindingType, icon: Square, title: "Insert Div" },
                { type: "stack-h" as ComponentBindingType, icon: Columns, title: "Insert Horizontal Stack" },
                { type: "stack-v" as ComponentBindingType, icon: Rows, title: "Insert Vertical Stack" },
                { type: "text" as ComponentBindingType, icon: Type, title: "Insert Text" },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.type}
                  type="button"
                  onClick={() => handleInsertFromPalette(tool.type)}
                  title={tool.title}
                  className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition-colors"
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>

          {/* Device Preview Mode Toggle */}
          <Button
            type="button"
            variant={devicePreview ? "default" : "outline"}
            size="sm"
            className="h-7 px-2.5 text-[11px] gap-1.5"
            onClick={() =>
              setDevicePreview((prev) => {
                const next = !prev;
                if (next) {
                  setActiveOverlayNodeId(null);
                  setActiveDrag(null);
                }
                return next;
              })
            }
            title="Preview inside device & browser frame with viewport clipping"
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span>Device Preview</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={() => {
              hasManualDarkPreviewRef.current = true;
              setDarkPreview((d) => !d);
            }}
          >
            {darkPreview ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{darkPreview ? "Dark" : "Light"}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={() => setMotionReplayKey((k) => k + 1)}
            title="Replay Framer Motion entrance animations"
          >
            <Play className="w-3 h-3" />
            <span>Motion</span>
          </Button>

          {effectiveWebAppNode && (
            <Button
              type="button"
              variant={
                rightSidebarMode === "theme" && !rightSidebarCollapsed
                  ? "secondary"
                  : "ghost"
              }
              size="sm"
              className="h-7 px-2 text-[11px] gap-1"
              onClick={() => {
                if (rightSidebarMode === "theme" && !rightSidebarCollapsed) {
                  setRightSidebarMode("inspector");
                } else {
                  setRightSidebarMode("theme");
                  setRightSidebarCollapsed(false);
                }
              }}
              title="Open App Theme Config Sidebar"
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Theme</span>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSyncing || isRemoving}
            onClick={handleRemoveGeneratedFiles}
            title={`Remove generated Studio files from ${STUDIO_GENERATED_DIR}/`}
            className="h-7 px-2.5 text-[11px] gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isRemoving ? "Removing..." : "Remove Generated Files"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSyncing || isRemoving}
            onClick={handleCompileAndSyncToDisk}
            title="Generate Studio code & UI files into apps/ and packages/ui/"
            className="h-7 px-3 text-[11px] gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSyncing ? "Compiling..." : "Generate Code & UI Files"}</span>
          </Button>
          <Button
            type="button"
            variant={rightSidebarCollapsed ? "ghost" : "secondary"}
            size="sm"
            className="h-7 w-7 p-0 shrink-0"
            onClick={() => setRightSidebarCollapsed((c) => !c)}
            aria-label={rightSidebarCollapsed ? "Expand right sidebar" : "Collapse right sidebar"}
            aria-expanded={!rightSidebarCollapsed}
            title={rightSidebarCollapsed ? "Expand right sidebar" : "Collapse right sidebar"}
          >
            {rightSidebarCollapsed ? (
              <PanelRightOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelRightClose className="w-3.5 h-3.5" />
            )}
          </Button>
        </div>
      </div>

      {/* Contextual Device & Scrollable Preview Options Bar */}
      {devicePreview && (
        <div className="px-3 py-1.5 border-b border-sidebar-border bg-muted/35 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={activeDevicePreset.id}
              onValueChange={(nextId) => {
                const chosen = getDevicePresetById(nextId);
                setViewport(chosen.viewport);
                setDevicePresetByViewport((prev) => ({
                  ...prev,
                  [chosen.viewport]: chosen.id,
                }));
                if (!chosen.rotatable) {
                  setDeviceLandscape(false);
                }
              }}
            >
              <SelectTrigger size="sm" className="h-7 text-[11px] min-w-[175px] bg-background/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["desktop", "tablet", "mobile"] as const).map((vpGroup) => (
                  <SelectGroup key={vpGroup}>
                    <SelectLabel className="text-[10px] uppercase tracking-wider">
                      {vpGroup}
                    </SelectLabel>
                    {STUDIO_DEVICE_PRESETS.filter((p) => p.viewport === vpGroup).map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>

            {activeDevicePreset.rotatable && (
              <Button
                type="button"
                variant={deviceLandscape ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[11px] gap-1"
                onClick={() => setDeviceLandscape((l) => !l)}
                title="Rotate device orientation (Portrait / Landscape)"
              >
                <RotateCw className="w-3 h-3" />
                <span>{deviceLandscape ? "Landscape" : "Portrait"}</span>
              </Button>
            )}

            <div className="h-4 w-px bg-border" />

            <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setScrollMode("scrollable")}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${scrollMode === "scrollable"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>Scrollable</span>
              </button>
              <button
                type="button"
                onClick={() => setScrollMode("fixed")}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${scrollMode === "fixed"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                <Lock className="w-3 h-3" />
                <span>Fold Only</span>
              </button>
            </div>

            {scrollMode === "scrollable" && (
              <Button
                type="button"
                variant={showScrollbar ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[11px] gap-1"
                onClick={() => setShowScrollbar((s) => !s)}
              >
                {showScrollbar ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>Scrollbar</span>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1 bg-background/70 border border-border rounded-md p-0.5">
            {(
              [
                { value: "fit", label: "Fit" },
                { value: 0.5, label: "50%" },
                { value: 0.75, label: "75%" },
                { value: 1, label: "100%" },
              ] as const
            ).map((z) => (
              <button
                key={String(z.value)}
                type="button"
                onClick={() => setDeviceZoom(z.value)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${deviceZoom === z.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3-Pane Framer-Style Studio Workspace */}
      <div ref={workspaceBodyRef} className="flex-1 min-h-0 flex overflow-hidden">
        <ResizableStudioSidebar
          side="left"
          collapsed={leftSidebarCollapsed}
          width={leftSidebarWidth}
          minWidth={LEFT_SIDEBAR_MIN_WIDTH}
          maxWidth={LEFT_SIDEBAR_MAX_WIDTH}
          defaultWidth={LEFT_SIDEBAR_DEFAULT_WIDTH}
          otherSidebarWidth={rightSidebarCollapsed ? 0 : rightSidebarWidth}
          containerRef={workspaceBodyRef}
          onWidthChange={setLeftSidebarWidth}
        >
          <StudioLeftPanel
            className="w-full"
            studioRoot={studioRoot}
            selectedNodeId={selectedNodeId}
            selectedNodeIds={selectedNodeIds}
            activeTargetNodeId={activeTargetNode.id}
            isLayoutTarget={isLayoutTarget}
            appRouterEntries={appRouterEntries}
            customComponents={customComponents}
            layoutNodeLabel={
              directLayoutNode ? `Layout: ${directLayoutNode.data?.label || "layout"}` : null
            }
            activeDrag={activeDrag}
            onActiveDragChange={setActiveDrag}
            onSelectTargetNode={(targetId) => setActiveTargetNodeId(targetId)}
            onSelectNode={handleSelectNode}
            onInsertComponent={handleInsertFromPalette}
            onInsertIntoFrame={handleInsertIntoFrame}
            onMoveNode={handleMoveNode}
            onToggleNodeHidden={handleToggleNodeHidden}
            onToggleNodeLocked={handleToggleNodeLocked}
            onDeleteNode={handleDeleteNode}
            onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
            onOpenCreateCustomComponent={() => {
              setCustomSourceBinding(null);
              setCustomModalOpen(true);
            }}
            onAddStackSection={() => handleInsertIntoFrame(studioRoot.id, "stack-v")}
          />
        </ResizableStudioSidebar>

        <StudioDesignStage
          activeTargetNode={activeTargetNode}
          segmentChain={segmentChain}
          studioRoot={studioRoot}
          childPagesForLayout={childPagesForLayout}
          selectedNodeId={selectedNodeId}
          selectedNodeIds={selectedNodeIds}
          externalHoveredNodeId={highlightedNodeId}
          activeOverlayNodeId={activeOverlayNodeId}
          viewport={viewport}
          darkPreview={darkPreview}
          themeTokens={themeTokens}
          motionReplayKey={motionReplayKey}
          customComponents={customComponents}
          devicePreview={devicePreview}
          devicePreset={activeDevicePreset}
          deviceLandscape={deviceLandscape}
          scrollMode={scrollMode}
          showScrollbar={showScrollbar}
          deviceZoom={deviceZoom}
          stageZoom={stageZoom}
          onStageZoomChange={setStageZoom}
          pageTitle={pageTitle}
          pageUrl={pageUrl}
          previewStateValues={previewStateValues}
          activeDrag={activeDrag}
          onActiveDragChange={setActiveDrag}
          onReplayMotion={() => setMotionReplayKey((k) => k + 1)}
          onSelectTargetNode={(targetId) => setActiveTargetNodeId(targetId)}
          onSelectNode={handleSelectNode}
          onUpdateNode={handleUpdateNode}
          onInsertIntoFrame={handleInsertIntoFrame}
          onMoveNode={handleMoveNode}
          onOpenOverlay={(nId) => setActiveOverlayNodeId(nId)}
          onCloseOverlay={() => setActiveOverlayNodeId(null)}
          onNavigateRoute={handleNavigateRoute}
        />

        <ResizableStudioSidebar
          side="right"
          collapsed={rightSidebarCollapsed}
          width={rightSidebarWidth}
          minWidth={RIGHT_SIDEBAR_MIN_WIDTH}
          maxWidth={RIGHT_SIDEBAR_MAX_WIDTH}
          defaultWidth={RIGHT_SIDEBAR_DEFAULT_WIDTH}
          otherSidebarWidth={leftSidebarCollapsed ? 0 : leftSidebarWidth}
          containerRef={workspaceBodyRef}
          onWidthChange={setRightSidebarWidth}
        >
          <div className="w-full h-full flex flex-col overflow-hidden">
            {effectiveWebAppNode && (
              <div className="px-2 py-1.5 border-b border-sidebar-border bg-sidebar/95 flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setRightSidebarMode("inspector")}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
                    rightSidebarMode === "inspector"
                      ? "bg-background text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Inspector</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightSidebarMode("theme")}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1.5 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
                    rightSidebarMode === "theme"
                      ? "bg-background text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Palette className="w-3 h-3" />
                  <span>App Theme</span>
                </button>
              </div>
            )}

            {rightSidebarMode === "theme" && effectiveWebAppNode ? (
              <StudioThemeSidebar
                className="w-full flex-1 min-h-0"
                appName={effectiveWebAppNode.data?.label || "Web App"}
                appSlug={
                  effectiveWebAppNode.data?.appSlug ||
                  (effectiveWebAppNode.data?.label
                    ? effectiveWebAppNode.data.label
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "-")
                    : "web-app")
                }
                themeTokens={themeTokens}
                previewDark={darkPreview}
                onPreviewDarkChange={(nextDark) => {
                  hasManualDarkPreviewRef.current = true;
                  setDarkPreview(nextDark);
                }}
                onUpdateThemeTokens={handleUpdateThemeTokens}
              />
            ) : (
              <StudioRightInspector
                className="w-full flex-1 min-h-0"
                selectedNode={selectedNode}
                selectedNodeIds={selectedNodeIds}
                studioRoot={studioRoot}
                isRootNode={selectedNode?.id === studioRoot.id}
                viewport={viewport}
                sections={activeSections}
                appRouterEntries={appRouterEntries}
                catalog={studioCatalog}
                typeMismatches={pageTypeMismatches}
                previewStateValues={previewStateValues}
                onChangePreviewStateValue={(stateName, val) =>
                  setPreviewStateValues((prev) => {
                    const next = { ...prev };
                    if (val === undefined) delete next[stateName];
                    else next[stateName] = val;
                    return next;
                  })
                }
                onEnsureStateSubscribed={handleEnsureStateSubscribed}
                onCreateSectionAction={handleCreateSectionAction}
                onSelectNode={handleSelectNode}
                onUpdateNode={handleUpdateNode}
                onDeleteNode={handleDeleteNode}
                onDeleteSelection={handleDeleteSelection}
                onDuplicateNode={handleDuplicateNode}
                onWrapInFrame={handleWrapInFrame}
                onGroupSelection={handleGroupSelection}
                onUnwrapFrame={handleUnwrapFrame}
                onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
                onSaveAsCustomComponent={(b) => {
                  setCustomSourceBinding(b);
                  setCustomModalOpen(true);
                }}
              />
            )}
          </div>
        </ResizableStudioSidebar>
      </div>

      <CustomComponentDialog
        open={customModalOpen}
        onOpenChange={setCustomModalOpen}
        sourceBinding={customSourceBinding}
        onSave={handleSaveCustomComponent}
      />
    </div>
  );
}
