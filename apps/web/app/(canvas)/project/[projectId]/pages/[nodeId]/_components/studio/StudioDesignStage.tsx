"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
  ThemeDesignTokens,
  buildThemePreviewCssVars,
  findParentFrame,
  findStudioNodeById,
  isDescendantOf,
  isSidebarStudioNode,
  resolveNodeEffectiveLayout,
} from "@workspace/canvas";
import { BackendNode } from "@/types/canvas";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  ChevronRight,
  Columns3,
  Eye,
  Layers,
  LayoutTemplate,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import {
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
  DevicePreviewFrame,
  DeviceScrollMode,
  DeviceZoomMode,
  StudioDevicePreset,
  getDevicePresetById,
} from "./DevicePreviewFrame";
import { StudioNodeRenderer } from "./StudioNodeRenderer";
import { StudioOverlaySubArtboard } from "./StudioOverlaySubArtboard";
import { StudioPreviewThemeContext } from "./StudioBrickRenderer";
import {
  StudioOverlayPortalContext,
  StudioPreviewRuntimeContext,
  type StudioPreviewRuntimeContextValue,
} from "./bricks/brickRendererTypes";
import { StudioEditorOverlay } from "./StudioEditorOverlay";
import { getNodeMappingChips } from "./studioDataMappingUtils";
import {
  HoveredOverlayTarget,
  MeasuredOverlayRect,
  useStudioOverlayMeasurements,
} from "./useStudioOverlayMeasurements";
import {
  NextjsSegmentItem,
  resolveNodeStudioRoot,
} from "./studioLayoutUtils";
import {
  ActiveLiveBoxOverride,
  ActiveStudioDrag,
  RectBox,
  STUDIO_RESIZE_CURSOR_MAP,
  StudioDropTarget,
  StudioResizeDirection,
  StudioVirtualViewport,
  buildViewportLayoutPatch,
  computeDropIndicatorLine,
  computeInsertionIndexInFrame,
  measureElementUnscaledMetrics,
  parsePixelNumber,
  resolveBreakpointFromArtboardId,
  resolveEdgeEscapeSide,
} from "./studioInteractions";

export interface StudioDesignStageProps {
  activeTargetNode: BackendNode;
  segmentChain: NextjsSegmentItem[];
  studioRoot: StudioFrameNode;
  childPagesForLayout: BackendNode[];
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  externalHoveredNodeId?: string | null;
  externalHoverTone?: "violet" | "emerald";
  activeOverlayNodeId: string | null;
  viewport: StudioBreakpoint;
  darkPreview: boolean;
  themeTokens?: ThemeDesignTokens;
  motionReplayKey: number;
  customComponents: CustomStudioComponent[];
  devicePreview?: boolean;
  devicePreset?: StudioDevicePreset;
  deviceLandscape?: boolean;
  scrollMode?: DeviceScrollMode;
  showScrollbar?: boolean;
  deviceZoom?: DeviceZoomMode;
  stageZoom?: number;
  onStageZoomChange?: (zoom: number) => void;
  pageTitle?: string;
  pageUrl?: string;
  showInlineSelection?: boolean;
  previewStateValues?: Record<string, unknown>;
  previewRuntime?: StudioPreviewRuntimeContextValue | null;
  activeDrag?: ActiveStudioDrag | null;
  onActiveDragChange?: (drag: ActiveStudioDrag | null) => void;
  onReplayMotion?: () => void;
  onSelectTargetNode: (nodeId: string) => void;
  onSelectNode: (nodeId: string, options?: { toggle?: boolean }) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onInsertIntoFrame: (
    frameId: string,
    componentType: ComponentBindingType,
    index?: number,
    customComponentId?: string,
    initialLayoutPatch?: Partial<StudioBoxLayout>,
  ) => void;
  onMoveNode: (nodeId: string, targetFrameId: string, targetIndex?: number) => void;
  onOpenOverlay: (nodeId: string) => void;
  onCloseOverlay: () => void;
  onInspectNodeData?: (nodeId: string) => void;
  onNavigateRoute?: (href: string) => void;
}

const CHILDREN_SLOT_NONE_VALUE = "__children_slot__";

const BREAKPOINT_WIDTH_PX: Record<StudioBreakpoint, number> = {
  desktop: 1280,
  tablet: 768,
  mobile: 390,
};

const BREAKPOINT_VIEWPORT_SIZE: Record<StudioBreakpoint, StudioVirtualViewport> = {
  desktop: { width: 1280, height: 720 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
};

function escapeAttr(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&");
}

function toRectBox(domRect: DOMRect): RectBox {
  return {
    left: domRect.left,
    top: domRect.top,
    right: domRect.right,
    bottom: domRect.bottom,
    width: domRect.width,
    height: domRect.height,
  };
}

export function StudioDesignStage({
  activeTargetNode,
  segmentChain,
  studioRoot,
  childPagesForLayout,
  selectedNodeId,
  selectedNodeIds,
  externalHoveredNodeId = null,
  externalHoverTone = "violet",
  activeOverlayNodeId,
  viewport,
  darkPreview,
  themeTokens,
  motionReplayKey,
  customComponents,
  devicePreview = false,
  devicePreset,
  deviceLandscape = false,
  scrollMode = "scrollable",
  showScrollbar = true,
  deviceZoom = "fit",
  stageZoom: stageZoomProp,
  onStageZoomChange,
  pageTitle = "Page",
  pageUrl = "http://localhost:3000/",
  showInlineSelection: showInlineSelectionProp,
  previewStateValues,
  previewRuntime = null,
  activeDrag: activeDragProp,
  onActiveDragChange,
  onReplayMotion,
  onSelectTargetNode,
  onSelectNode,
  onUpdateNode,
  onInsertIntoFrame,
  onMoveNode,
  onOpenOverlay,
  onCloseOverlay,
  onInspectNodeData,
  onNavigateRoute,
}: StudioDesignStageProps) {
  const [hoveredTarget, setHoveredTarget] = useState<HoveredOverlayTarget | null>(null);
  const [hoveredAncestorLayoutId, setHoveredAncestorLayoutId] = useState<string | null>(null);
  const [isolateActive, setIsolateActive] = useState(false);
  const [multiBreakpoint, setMultiBreakpoint] = useState(false);
  const [localStageZoom, setLocalStageZoom] = useState(1);
  const stageZoom = stageZoomProp !== undefined ? stageZoomProp : localStageZoom;
  const setStageZoom = useCallback(
    (next: number | ((prev: number) => number)) => {
      if (onStageZoomChange) {
        const resolved = typeof next === "function" ? next(stageZoom) : next;
        onStageZoomChange(resolved);
      } else {
        setLocalStageZoom(next);
      }
    },
    [onStageZoomChange, stageZoom],
  );
  const [previewChildPageId, setPreviewChildPageId] = useState<string>("");
  const [inlineSelectionToggle, setInlineSelectionToggle] = useState(false);
  const [stageOverlayPortalEl, setStageOverlayPortalEl] = useState<HTMLDivElement | null>(null);

  const [localActiveDrag, setLocalActiveDrag] = useState<ActiveStudioDrag | null>(null);
  const activeDrag = activeDragProp !== undefined ? activeDragProp : localActiveDrag;
  const setActiveDrag = useCallback(
    (next: ActiveStudioDrag | null) => {
      if (onActiveDragChange) {
        onActiveDragChange(next);
      } else {
        setLocalActiveDrag(next);
      }
    },
    [onActiveDragChange],
  );
  const activeDragRef = useRef<ActiveStudioDrag | null>(activeDrag);
  activeDragRef.current = activeDrag;

  const [dropTarget, setDropTarget] = useState<StudioDropTarget | null>(null);
  const dropTargetRef = useRef<StudioDropTarget | null>(null);
  const updateDropTarget = useCallback((next: StudioDropTarget | null) => {
    dropTargetRef.current = next;
    setDropTarget((prev) => {
      if (
        prev === null &&
        next === null
      ) {
        return prev;
      }
      if (
        prev &&
        next &&
        prev.frameId === next.frameId &&
        prev.index === next.index &&
        prev.artboardId === next.artboardId &&
        prev.highlightFrame === next.highlightFrame &&
        prev.indicatorLine?.x === next.indicatorLine?.x &&
        prev.indicatorLine?.y === next.indicatorLine?.y &&
        prev.indicatorLine?.width === next.indicatorLine?.width &&
        prev.indicatorLine?.height === next.indicatorLine?.height
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const [activeLiveBox, setActiveLiveBox] = useState<ActiveLiveBoxOverride | null>(null);
  const suppressNextClickRef = useRef(false);
  const interactionCleanupRef = useRef<(() => void) | null>(null);

  const showInlineSelection = devicePreview
    ? false
    : (showInlineSelectionProp ?? inlineSelectionToggle);
  const effectiveHoveredTarget: HoveredOverlayTarget | null = useMemo(() => {
    if (devicePreview) return null;
    if (externalHoveredNodeId) {
      return { nodeId: externalHoveredNodeId };
    }
    return hoveredTarget;
  }, [devicePreview, externalHoveredNodeId, hoveredTarget]);
  const hoveredNodeId = effectiveHoveredTarget?.nodeId ?? null;

  useEffect(() => {
    if (devicePreview) {
      setHoveredTarget(null);
      setHoveredAncestorLayoutId(null);
      updateDropTarget(null);
      setActiveLiveBox(null);
    }
  }, [devicePreview, updateDropTarget]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [scaledContentEl, setScaledContentEl] = useState<HTMLDivElement | null>(null);
  const [scaledContentSize, setScaledContentSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateSize = () =>
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!scaledContentEl || typeof ResizeObserver === "undefined") {
      setScaledContentSize({ width: 0, height: 0 });
      return;
    }
    const update = () => {
      setScaledContentSize({
        width: scaledContentEl.offsetWidth,
        height: scaledContentEl.offsetHeight,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(scaledContentEl);
    return () => observer.disconnect();
  }, [scaledContentEl]);

  useEffect(() => {
    return () => {
      interactionCleanupRef.current?.();
    };
  }, []);

  const clearDragAndDrop = useCallback(() => {
    updateDropTarget(null);
    setActiveDrag(null);
  }, [updateDropTarget, setActiveDrag]);

  useEffect(() => {
    const handleGlobalDragEnd = () => {
      clearDragAndDrop();
    };
    window.addEventListener("dragend", handleGlobalDragEnd);
    window.addEventListener("drop", handleGlobalDragEnd);
    return () => {
      window.removeEventListener("dragend", handleGlobalDragEnd);
      window.removeEventListener("drop", handleGlobalDragEnd);
    };
  }, [clearDragAndDrop]);

  const resolvedPreset =
    devicePreset ?? getDevicePresetById(DEFAULT_DEVICE_PRESET_BY_VIEWPORT[viewport]);

  const previewChildPageNode = useMemo(
    () => childPagesForLayout.find((p) => p.id === previewChildPageId) ?? null,
    [childPagesForLayout, previewChildPageId],
  );
  const previewChildRoot = useMemo(
    () => (previewChildPageNode ? resolveNodeStudioRoot(previewChildPageNode) : null),
    [previewChildPageNode],
  );

  const activeTargetIndexInChain = useMemo(() => {
    const idx = segmentChain.findIndex((s) => s.node?.id === activeTargetNode.id);
    return idx >= 0 ? idx : segmentChain.length - 1;
  }, [segmentChain, activeTargetNode.id]);

  const activeArtboardIds = useMemo(() => {
    if (devicePreview) return ["device"];
    if (multiBreakpoint) return ["multi-desktop", "multi-tablet", "multi-mobile"];
    return [`single-${viewport}`];
  }, [devicePreview, multiBreakpoint, viewport]);

  const effectiveSelectedIds = useMemo(
    () =>
      selectedNodeIds && selectedNodeIds.length > 0
        ? selectedNodeIds
        : selectedNodeId
          ? [selectedNodeId]
          : [],
    [selectedNodeIds, selectedNodeId],
  );
  const isMultiSelected = effectiveSelectedIds.length > 1;

  const { selectedRects, hoveredRects, viewportBounds, recompute } =
    useStudioOverlayMeasurements({
      stageViewportRef: stageRef,
      artboardIds: activeArtboardIds,
      selectedNodeId,
      selectedNodeIds: effectiveSelectedIds,
      hoveredTarget: effectiveHoveredTarget,
      allowHoverOnSelected: Boolean(externalHoveredNodeId && externalHoverTone === "emerald"),
      enabled: !devicePreview,
      layoutDeps: [
        studioRoot,
        viewport,
        stageZoom,
        devicePreview,
        devicePreset?.id,
        deviceLandscape,
        scrollMode,
        multiBreakpoint,
        isolateActive,
        previewChildPageId,
        activeTargetNode.id,
        activeLiveBox,
      ],
    });

  useEffect(() => {
    if (activeLiveBox) {
      recompute();
    }
  }, [activeLiveBox, recompute]);

  useEffect(() => {
    if (!externalHoveredNodeId || devicePreview) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const targetEl = stageEl.querySelector(
      `[data-node-id="${escapeAttr(externalHoveredNodeId)}"]`,
    ) as HTMLElement | null;
    if (targetEl && typeof targetEl.scrollIntoView === "function") {
      targetEl.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "smooth",
      });
    }
  }, [externalHoveredNodeId, devicePreview]);

  const selectedStudioNode = useMemo(
    () => (selectedNodeId ? findStudioNodeById(studioRoot, selectedNodeId) : null),
    [studioRoot, selectedNodeId],
  );
  const hoveredStudioNode = useMemo(
    () => (hoveredNodeId ? findStudioNodeById(studioRoot, hoveredNodeId) : null),
    [studioRoot, hoveredNodeId],
  );
  const selectedMappingChips = useMemo(
    () =>
      !isMultiSelected && selectedStudioNode
        ? getNodeMappingChips(selectedStudioNode)
        : [],
    [isMultiSelected, selectedStudioNode],
  );
  const hoveredMappingChips = useMemo(
    () => (hoveredStudioNode ? getNodeMappingChips(hoveredStudioNode) : []),
    [hoveredStudioNode],
  );

  const selectedOverlayInfo = useMemo(() => {
    if (isMultiSelected) {
      return {
        label: `${effectiveSelectedIds.length} selected`,
        meta: "Cmd/Ctrl+G to Group",
        locked: false,
        showInteraction: false,
      };
    }
    if (!selectedStudioNode) return null;
    const effective = resolveNodeEffectiveLayout(selectedStudioNode, viewport);
    const kindLabel =
      selectedStudioNode.nodeType === "frame"
        ? effective.frameLayout?.display === "stack-h"
          ? "Stack H"
          : effective.frameLayout?.display === "grid"
            ? "Grid"
            : effective.frameLayout?.display === "free"
              ? "Free"
              : "Stack V"
        : selectedStudioNode.nodeType === "children-slot"
          ? "{children}"
          : selectedStudioNode.componentType;
    const wMode =
      effective.box.widthMode === "hug"
        ? "Fit"
        : effective.box.widthMode === "viewport"
          ? effective.box.widthValue || "100vw"
          : effective.box.widthMode;
    const hMode =
      effective.box.heightMode === "hug"
        ? "Fit"
        : effective.box.heightMode === "viewport"
          ? effective.box.heightValue || "100vh"
          : effective.box.heightMode;
    return {
      label: selectedStudioNode.label || selectedStudioNode.name,
      meta: `${kindLabel} (${wMode}×${hMode})`,
      locked: Boolean(selectedStudioNode.locked),
      showInteraction:
        selectedStudioNode.id !== studioRoot.id &&
        (selectedStudioNode.nodeType === "component" || Boolean(selectedStudioNode.linkTo)),
    };
  }, [isMultiSelected, effectiveSelectedIds.length, selectedStudioNode, studioRoot.id, viewport]);

  const queryArtboardNodeElement = useCallback(
    (artboardId: string, nodeId: string): HTMLElement | null => {
      const stageEl = stageRef.current;
      if (!stageEl) return null;
      return stageEl.querySelector(
        `[data-artboard-id="${escapeAttr(artboardId)}"][data-node-id="${escapeAttr(nodeId)}"]`,
      ) as HTMLElement | null;
    },
    [],
  );

  const scheduleSuppressClickReset = useCallback(() => {
    suppressNextClickRef.current = true;
    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 0);
  }, []);

  const handleStartResize = useCallback(
    (
      e: React.MouseEvent,
      rect: MeasuredOverlayRect,
      direction: StudioResizeDirection,
    ) => {
      if (devicePreview) return;
      const targetNode = findStudioNodeById(studioRoot, rect.nodeId);
      if (!targetNode || targetNode.id === studioRoot.id || targetNode.locked) {
        return;
      }

      const el = queryArtboardNodeElement(rect.artboardId, rect.nodeId);
      if (!el) return;

      e.stopPropagation();
      e.preventDefault();
      interactionCleanupRef.current?.();

      const bp = resolveBreakpointFromArtboardId(rect.artboardId, viewport);
      const effective = resolveNodeEffectiveLayout(targetNode, bp);
      const metrics = measureElementUnscaledMetrics(el, stageZoom);
      const isPinned =
        (effective.box.position === "absolute" ||
          effective.box.position === "fixed") &&
        !isSidebarStudioNode(targetNode);

      const startX = e.clientX;
      const startY = e.clientY;
      const startW = metrics.width;
      const startH = metrics.height;
      const startLeft = isPinned
        ? (parsePixelNumber(effective.box.pins?.left) ?? el.offsetLeft ?? 0)
        : 0;
      const startTop = isPinned
        ? (parsePixelNumber(effective.box.pins?.top) ?? el.offsetTop ?? 0)
        : 0;

      let nextW: number | undefined;
      let nextH: number | undefined;
      let nextLeft: number | undefined;
      let nextTop: number | undefined;

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = STUDIO_RESIZE_CURSOR_MAP[direction];
      document.body.style.userSelect = "none";

      const onMove = (mv: MouseEvent) => {
        const dx = (mv.clientX - startX) / metrics.scaleX;
        const dy = (mv.clientY - startY) / metrics.scaleY;

        if (direction.includes("e")) {
          nextW = Math.max(24, Math.round(startW + dx));
        } else if (direction.includes("w")) {
          nextW = Math.max(24, Math.round(startW - dx));
          if (isPinned) {
            nextLeft = Math.round(startLeft + (startW - nextW));
          }
        }

        if (direction.includes("s")) {
          nextH = Math.max(24, Math.round(startH + dy));
        } else if (direction.includes("n")) {
          nextH = Math.max(24, Math.round(startH - dy));
          if (isPinned) {
            nextTop = Math.round(startTop + (startH - nextH));
          }
        }

        setActiveLiveBox({
          nodeId: rect.nodeId,
          artboardId: rect.artboardId,
          mode: "resize",
          width: nextW,
          height: nextH,
          left: nextLeft,
          top: nextTop,
        });
      };

      const cleanup = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKey, true);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setActiveLiveBox(null);
        interactionCleanupRef.current = null;
      };

      const onUp = () => {
        const committedW = nextW;
        const committedH = nextH;
        const committedLeft = nextLeft;
        const committedTop = nextTop;
        cleanup();
        scheduleSuppressClickReset();

        const patch: StudioNodeLayoutPatch = {};
        if (committedW !== undefined) {
          patch.widthMode = "fixed";
          patch.widthValue = `${committedW}px`;
          const minW = parsePixelNumber(effective.box.minWidth);
          if (minW !== null && committedW < minW) patch.minWidth = undefined;
          const maxW = parsePixelNumber(effective.box.maxWidth);
          if (maxW !== null && committedW > maxW) patch.maxWidth = undefined;
        }
        if (committedH !== undefined) {
          patch.heightMode = "fixed";
          patch.heightValue = `${committedH}px`;
          const minH = parsePixelNumber(effective.box.minHeight);
          if (minH !== null && committedH < minH) patch.minHeight = undefined;
          const maxH = parsePixelNumber(effective.box.maxHeight);
          if (maxH !== null && committedH > maxH) patch.maxHeight = undefined;
        }
        if (isPinned && (committedLeft !== undefined || committedTop !== undefined)) {
          patch.pins = {
            ...(effective.box.pins || {}),
            ...(committedLeft !== undefined
              ? { left: `${committedLeft}px`, right: undefined }
              : {}),
            ...(committedTop !== undefined
              ? { top: `${committedTop}px`, bottom: undefined }
              : {}),
          };
        }

        if (Object.keys(patch).length > 0) {
          onUpdateNode(rect.nodeId, buildViewportLayoutPatch(targetNode, bp, patch));
        }
      };

      const onKey = (ke: KeyboardEvent) => {
        if (ke.key === "Escape") {
          ke.preventDefault();
          ke.stopPropagation();
          cleanup();
        }
      };

      interactionCleanupRef.current = cleanup;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("keydown", onKey, true);
    },
    [
      devicePreview,
      studioRoot,
      queryArtboardNodeElement,
      viewport,
      stageZoom,
      scheduleSuppressClickReset,
      onUpdateNode,
    ],
  );

  const handleResetSizeAxis = useCallback(
    (e: React.MouseEvent, rect: MeasuredOverlayRect, axis: "x" | "y") => {
      if (devicePreview) return;
      const targetNode = findStudioNodeById(studioRoot, rect.nodeId);
      if (!targetNode || targetNode.id === studioRoot.id || targetNode.locked) {
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      const bp = resolveBreakpointFromArtboardId(rect.artboardId, viewport);
      const patch: StudioNodeLayoutPatch = isSidebarStudioNode(targetNode)
        ? axis === "x"
          ? { widthMode: "hug", widthValue: undefined }
          : { heightMode: "fill", heightValue: undefined }
        : axis === "x"
          ? { widthMode: "fill", widthValue: undefined }
          : { heightMode: "hug", heightValue: undefined };
      onUpdateNode(rect.nodeId, buildViewportLayoutPatch(targetNode, bp, patch));
    },
    [devicePreview, studioRoot, viewport, onUpdateNode],
  );

  const handleStartFreeDrag = useCallback(
    (
      e: React.MouseEvent,
      node: StudioNode,
      artboardId: string,
      nodeEl: HTMLElement,
    ) => {
      if (
        devicePreview ||
        node.id === studioRoot.id ||
        node.locked ||
        isSidebarStudioNode(node)
      ) {
        return;
      }
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.closest(
          'button, input, textarea, select, [data-resize-handle], [contenteditable="true"]',
        )
      ) {
        return;
      }

      e.stopPropagation();
      interactionCleanupRef.current?.();

      const bp = resolveBreakpointFromArtboardId(artboardId, viewport);
      const effective = resolveNodeEffectiveLayout(node, bp);
      const metrics = measureElementUnscaledMetrics(nodeEl, stageZoom);
      const startX = e.clientX;
      const startY = e.clientY;
      const startLeft =
        parsePixelNumber(effective.box.pins?.left) ?? nodeEl.offsetLeft ?? 0;
      const startTop =
        parsePixelNumber(effective.box.pins?.top) ?? nodeEl.offsetTop ?? 0;

      let dragging = false;
      let nextLeft = startLeft;
      let nextTop = startTop;

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;

      const onMove = (mv: MouseEvent) => {
        const rawDist = Math.hypot(mv.clientX - startX, mv.clientY - startY);
        if (!dragging && rawDist <= 3) return;
        if (!dragging) {
          dragging = true;
          document.body.style.cursor = "move";
          document.body.style.userSelect = "none";
          onSelectNode(node.id);
        }
        const dx = (mv.clientX - startX) / metrics.scaleX;
        const dy = (mv.clientY - startY) / metrics.scaleY;
        nextLeft = Math.round(startLeft + dx);
        nextTop = Math.round(startTop + dy);
        setActiveLiveBox({
          nodeId: node.id,
          artboardId,
          mode: "move",
          left: nextLeft,
          top: nextTop,
        });
      };

      const cleanup = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("keydown", onKey, true);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setActiveLiveBox(null);
        interactionCleanupRef.current = null;
      };

      const onUp = () => {
        const didDrag = dragging;
        const committedLeft = nextLeft;
        const committedTop = nextTop;
        cleanup();
        if (!didDrag) return;
        scheduleSuppressClickReset();

        const patch: StudioNodeLayoutPatch = {
          position: effective.box.position === "relative" ? "absolute" : effective.box.position,
          pins: {
            ...(effective.box.pins || {}),
            left: `${committedLeft}px`,
            top: `${committedTop}px`,
            right: undefined,
            bottom: undefined,
          },
        };
        onUpdateNode(node.id, buildViewportLayoutPatch(node, bp, patch));
      };

      const onKey = (ke: KeyboardEvent) => {
        if (ke.key === "Escape") {
          ke.preventDefault();
          ke.stopPropagation();
          cleanup();
        }
      };

      interactionCleanupRef.current = cleanup;
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("keydown", onKey, true);
    },
    [
      devicePreview,
      studioRoot.id,
      viewport,
      stageZoom,
      onSelectNode,
      scheduleSuppressClickReset,
      onUpdateNode,
    ],
  );

  const measureFrameChildRects = useCallback(
    (frameNode: StudioFrameNode, artboardId: string, bp: StudioBreakpoint): RectBox[] => {
      const rects: RectBox[] = [];
      for (const child of frameNode.children) {
        const childEff = resolveNodeEffectiveLayout(child, bp);
        if (childEff.hidden || child.visibilityRule?.studioHidden) continue;
        const childEl = queryArtboardNodeElement(artboardId, child.id);
        if (childEl) {
          rects.push(toRectBox(childEl.getBoundingClientRect()));
        }
      }
      return rects;
    },
    [queryArtboardNodeElement],
  );

  const buildDropTargetInFrame = useCallback(
    (
      frameNode: StudioFrameNode,
      frameEl: HTMLElement | null,
      artboardId: string,
      bp: StudioBreakpoint,
      clientX: number,
      clientY: number,
      explicitIndex?: number,
    ): StudioDropTarget | null => {
      const currentDrag = activeDragRef.current;
      const draggedNode =
        currentDrag?.kind === "existing-node"
          ? findStudioNodeById(studioRoot, currentDrag.nodeId)
          : null;

      if (draggedNode && isDescendantOf(draggedNode, frameNode.id)) {
        return null;
      }

      const effective = resolveNodeEffectiveLayout(frameNode, bp);
      const display = effective.frameLayout?.display || "stack-v";
      const wrap = Boolean(effective.frameLayout?.wrap);
      const stageRect = stageRef.current?.getBoundingClientRect() ?? null;
      const frameDomRect = frameEl?.getBoundingClientRect() ?? null;
      const frameRectBox =
        frameDomRect && stageRect && frameDomRect.width > 0 && frameDomRect.height > 0
          ? {
            x: frameDomRect.left - stageRect.left,
            y: frameDomRect.top - stageRect.top,
            width: frameDomRect.width,
            height: frameDomRect.height,
          }
          : null;

      if (display === "free") {
        let freePosition: { left: number; top: number } | undefined;
        if (frameEl && frameDomRect && frameDomRect.width > 0) {
          const metrics = measureElementUnscaledMetrics(frameEl, stageZoom);
          freePosition = {
            left: Math.max(0, Math.round((clientX - frameDomRect.left) / metrics.scaleX)),
            top: Math.max(0, Math.round((clientY - frameDomRect.top) / metrics.scaleY)),
          };
        }
        return {
          frameId: frameNode.id,
          index: frameNode.children.length,
          artboardId,
          highlightFrame: true,
          frameRect: frameRectBox,
          indicatorLine: null,
          freePosition,
        };
      }

      if (frameNode.children.length === 0) {
        return {
          frameId: frameNode.id,
          index: 0,
          artboardId,
          highlightFrame: true,
          frameRect: frameRectBox,
          indicatorLine: null,
        };
      }

      const childRects = measureFrameChildRects(frameNode, artboardId, bp);
      const index =
        explicitIndex !== undefined
          ? explicitIndex
          : computeInsertionIndexInFrame({
            clientX,
            clientY,
            display,
            wrap,
            childRects,
          });

      if (draggedNode) {
        const parentInfo = findParentFrame(studioRoot, draggedNode.id);
        if (
          parentInfo &&
          parentInfo.parent.id === frameNode.id &&
          (index === parentInfo.index || index === parentInfo.index + 1)
        ) {
          return null;
        }
      }

      const indicatorLine =
        frameDomRect && stageRect && frameDomRect.width > 0 && childRects.length > 0
          ? computeDropIndicatorLine({
            frameRect: toRectBox(frameDomRect),
            viewportRect: stageRect,
            childRects,
            index,
            display,
          })
          : null;

      return {
        frameId: frameNode.id,
        index,
        artboardId,
        highlightFrame: false,
        frameRect: null,
        indicatorLine,
      };
    },
    [studioRoot, stageZoom, measureFrameChildRects],
  );

  const resolveDropTargetFromEvent = useCallback(
    (
      e: React.DragEvent,
      targetNode: StudioNode,
      artboardId: string,
      nodeEl: HTMLElement | null,
    ): StudioDropTarget | null => {
      const bp = resolveBreakpointFromArtboardId(artboardId, viewport);
      const currentDrag = activeDragRef.current;
      const draggedNode =
        currentDrag?.kind === "existing-node"
          ? findStudioNodeById(studioRoot, currentDrag.nodeId)
          : null;

      if (targetNode.nodeType === "frame") {
        // Allow edge-escaping nested frames so users can drop before/after a child Stack
        if (targetNode.id !== studioRoot.id && nodeEl) {
          const parentInfo = findParentFrame(studioRoot, targetNode.id);
          if (parentInfo) {
            const parentEff = resolveNodeEffectiveLayout(parentInfo.parent, bp);
            const parentDisplay = parentEff.frameLayout?.display || "stack-v";
            const domRect = nodeEl.getBoundingClientRect();
            if (domRect.width > 0 && domRect.height > 0) {
              const edgeSide = resolveEdgeEscapeSide({
                clientX: e.clientX,
                clientY: e.clientY,
                frameRect: toRectBox(domRect),
                parentDisplay,
              });
              if (edgeSide) {
                const parentEl = queryArtboardNodeElement(artboardId, parentInfo.parent.id);
                const explicitIdx =
                  edgeSide === "before" ? parentInfo.index : parentInfo.index + 1;
                const parentTarget = buildDropTargetInFrame(
                  parentInfo.parent,
                  parentEl,
                  artboardId,
                  bp,
                  e.clientX,
                  e.clientY,
                  explicitIdx,
                );
                if (parentTarget) return parentTarget;
              }
            }
          }
        }

        return buildDropTargetInFrame(
          targetNode,
          nodeEl,
          artboardId,
          bp,
          e.clientX,
          e.clientY,
        );
      }

      // Leaf component or children-slot: drop before/after in parent frame,
      // except slot-bearing Sidebar / SidebarGroup containers which accept drops into their content slot.
      if (draggedNode && draggedNode.id === targetNode.id) {
        return null;
      }

      const draggedType =
        currentDrag?.kind === "new-brick"
          ? currentDrag.componentType
          : draggedNode?.nodeType === "component"
            ? draggedNode.componentType
            : undefined;

      if (
        targetNode.nodeType === "component" &&
        (targetNode.componentType === "sidebar" ||
          targetNode.componentType === "sidebar-group" ||
          targetNode.componentType === "popover-content" ||
          targetNode.componentType === "popover-header" ||
          targetNode.componentType === "overlay-header" ||
          targetNode.componentType === "card-header" ||
          targetNode.componentType === "card-action" ||
          targetNode.componentType === "card-content" ||
          targetNode.componentType === "card-footer" ||
          targetNode.componentType === "accordion-content" ||
          targetNode.componentType === "accordion-item" ||
          targetNode.componentType === "collapsible-content" ||
          targetNode.componentType === "select-trigger" ||
          targetNode.componentType === "select-content" ||
          targetNode.componentType === "select-group" ||
          targetNode.componentType === "radio-group" ||
          targetNode.componentType === "combobox-content" ||
          targetNode.componentType === "combobox-list" ||
          targetNode.componentType === "combobox-group" ||
          targetNode.componentType === "input-group" ||
          targetNode.componentType === "input-group-addon" ||
          targetNode.componentType === "input-otp" ||
          targetNode.componentType === "input-otp-group" ||
          targetNode.componentType === "item-group" ||
          targetNode.componentType === "item" ||
          targetNode.componentType === "item-media" ||
          targetNode.componentType === "item-content" ||
          targetNode.componentType === "item-actions" ||
          targetNode.componentType === "item-header" ||
          targetNode.componentType === "item-footer" ||
          targetNode.componentType === "alert" ||
          targetNode.componentType === "alert-action" ||
          targetNode.componentType === "attachment-group" ||
          targetNode.componentType === "attachment" ||
          targetNode.componentType === "attachment-media" ||
          targetNode.componentType === "attachment-content" ||
          targetNode.componentType === "attachment-actions") &&
        targetNode.slots?.content &&
        draggedType !== "sidebar" &&
        draggedType !== "topbar" &&
        !(targetNode.componentType === "sidebar-group" && draggedType === "sidebar-group") &&
        !(targetNode.componentType === "popover-content" && draggedType === "popover-content") &&
        !(targetNode.componentType === "popover-header" && draggedType === "popover-header") &&
        !(targetNode.componentType === "overlay-header" && draggedType === "overlay-header") &&
        !(targetNode.componentType === "card-header" && draggedType === "card-header") &&
        !(targetNode.componentType === "card-action" && draggedType === "card-action") &&
        !(targetNode.componentType === "card-content" && draggedType === "card-content") &&
        !(targetNode.componentType === "card-footer" && draggedType === "card-footer") &&
        !(targetNode.componentType === "accordion-content" && draggedType === "accordion-content") &&
        !(targetNode.componentType === "accordion-item" && draggedType === "accordion-item") &&
        !(targetNode.componentType === "collapsible-content" && draggedType === "collapsible-content") &&
        !(targetNode.componentType === "select-trigger" && draggedType === "select-trigger") &&
        !(targetNode.componentType === "select-content" && draggedType === "select-content") &&
        !(targetNode.componentType === "select-group" && draggedType === "select-group") &&
        !(targetNode.componentType === "radio-group" && draggedType === "radio-group") &&
        !(targetNode.componentType === "combobox-content" && draggedType === "combobox-content") &&
        !(targetNode.componentType === "combobox-list" && draggedType === "combobox-list") &&
        !(targetNode.componentType === "combobox-group" && draggedType === "combobox-group") &&
        !(targetNode.componentType === "input-group" && draggedType === "input-group") &&
        !(targetNode.componentType === "input-group-addon" && draggedType === "input-group-addon") &&
        !(targetNode.componentType === "input-otp" && draggedType === "input-otp") &&
        !(targetNode.componentType === "input-otp-group" && draggedType === "input-otp-group") &&
        !(targetNode.componentType === "item-group" && draggedType === "item-group") &&
        !(targetNode.componentType === "item" && draggedType === "item") &&
        !(targetNode.componentType === "item-media" && draggedType === "item-media") &&
        !(targetNode.componentType === "item-content" && draggedType === "item-content") &&
        !(targetNode.componentType === "item-actions" && draggedType === "item-actions") &&
        !(targetNode.componentType === "item-header" && draggedType === "item-header") &&
        !(targetNode.componentType === "item-footer" && draggedType === "item-footer") &&
        !(targetNode.componentType === "alert" && draggedType === "alert") &&
        !(targetNode.componentType === "alert-action" && draggedType === "alert-action") &&
        !(targetNode.componentType === "attachment-group" && draggedType === "attachment-group") &&
        !(targetNode.componentType === "attachment" && draggedType === "attachment") &&
        !(targetNode.componentType === "attachment-media" && draggedType === "attachment-media") &&
        !(targetNode.componentType === "attachment-content" && draggedType === "attachment-content") &&
        !(targetNode.componentType === "attachment-actions" && draggedType === "attachment-actions")
      ) {
        const rect = nodeEl?.getBoundingClientRect();
        const inEdgeBand =
          (targetNode.componentType === "sidebar-group" ||
            targetNode.componentType === "popover-content" ||
            targetNode.componentType === "popover-header" ||
            targetNode.componentType === "overlay-header" ||
            targetNode.componentType === "card-header" ||
            targetNode.componentType === "card-action" ||
            targetNode.componentType === "card-content" ||
            targetNode.componentType === "card-footer" ||
            targetNode.componentType === "accordion-content" ||
            targetNode.componentType === "accordion-item" ||
            targetNode.componentType === "collapsible-content" ||
            targetNode.componentType === "select-trigger" ||
            targetNode.componentType === "select-content" ||
            targetNode.componentType === "select-group" ||
            targetNode.componentType === "radio-group" ||
            targetNode.componentType === "combobox-content" ||
            targetNode.componentType === "combobox-list" ||
            targetNode.componentType === "combobox-group" ||
            targetNode.componentType === "input-group" ||
            targetNode.componentType === "input-group-addon" ||
            targetNode.componentType === "input-otp" ||
            targetNode.componentType === "input-otp-group" ||
            targetNode.componentType === "item-group" ||
            targetNode.componentType === "item" ||
            targetNode.componentType === "item-media" ||
            targetNode.componentType === "item-content" ||
            targetNode.componentType === "item-actions" ||
            targetNode.componentType === "item-header" ||
            targetNode.componentType === "item-footer" ||
            targetNode.componentType === "alert" ||
            targetNode.componentType === "alert-action" ||
            targetNode.componentType === "attachment-group" ||
            targetNode.componentType === "attachment" ||
            targetNode.componentType === "attachment-media" ||
            targetNode.componentType === "attachment-content" ||
            targetNode.componentType === "attachment-actions") &&
          rect &&
          rect.height > 0 &&
          (e.clientY - rect.top < Math.min(8, rect.height * 0.2) ||
            rect.bottom - e.clientY < Math.min(8, rect.height * 0.2));
        if (!inEdgeBand) {
          const contentSlot = targetNode.slots.content;
          const slotEl = queryArtboardNodeElement(artboardId, contentSlot.id);
          const slotTarget = buildDropTargetInFrame(
            contentSlot,
            slotEl,
            artboardId,
            bp,
            e.clientX,
            e.clientY,
          );
          if (slotTarget) return slotTarget;
        }
      }

      const parentInfo = findParentFrame(studioRoot, targetNode.id);
      if (!parentInfo) return null;

      const parentEl = queryArtboardNodeElement(artboardId, parentInfo.parent.id);
      const parentEff = resolveNodeEffectiveLayout(parentInfo.parent, bp);
      const parentDisplay = parentEff.frameLayout?.display || "stack-v";

      if (parentDisplay === "free") {
        return buildDropTargetInFrame(
          parentInfo.parent,
          parentEl,
          artboardId,
          bp,
          e.clientX,
          e.clientY,
        );
      }

      let explicitIdx = parentInfo.index;
      if (nodeEl) {
        const rect = nodeEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const isHorizontal = parentDisplay === "stack-h" || parentDisplay === "grid";
          const after = isHorizontal
            ? e.clientX > rect.left + rect.width / 2
            : e.clientY > rect.top + rect.height / 2;
          explicitIdx = after ? parentInfo.index + 1 : parentInfo.index;
        }
      }

      return buildDropTargetInFrame(
        parentInfo.parent,
        parentEl,
        artboardId,
        bp,
        e.clientX,
        e.clientY,
        explicitIdx,
      );
    },
    [
      viewport,
      studioRoot,
      queryArtboardNodeElement,
      buildDropTargetInFrame,
    ],
  );

  const handleDragOverNode = useCallback(
    (
      e: React.DragEvent,
      targetNode: StudioNode,
      artboardId: string,
      nodeEl: HTMLElement | null,
    ) => {
      const types = Array.from(e.dataTransfer?.types || []);
      const hasBrick = types.includes("application/x-lego-brick");
      const hasNode = types.includes("application/x-studio-node");
      if (!activeDragRef.current && !hasBrick && !hasNode) return;

      e.preventDefault();
      e.stopPropagation();

      if (e.dataTransfer) {
        e.dataTransfer.dropEffect =
          activeDragRef.current?.kind === "new-brick" || hasBrick ? "copy" : "move";
      }

      const resolved = resolveDropTargetFromEvent(e, targetNode, artboardId, nodeEl);
      updateDropTarget(resolved);
    },
    [resolveDropTargetFromEvent, updateDropTarget],
  );

  const handleDropNode = useCallback(
    (
      e: React.DragEvent,
      targetNode: StudioNode,
      artboardId: string,
      nodeEl: HTMLElement | null,
    ) => {
      const insertStr = e.dataTransfer?.getData("application/x-lego-brick") || "";
      const moveStr = e.dataTransfer?.getData("application/x-studio-node") || "";
      const currentDrag = activeDragRef.current;

      if (!insertStr && !moveStr && !currentDrag) return;

      e.preventDefault();
      e.stopPropagation();

      const resolved =
        resolveDropTargetFromEvent(e, targetNode, artboardId, nodeEl) ??
        dropTargetRef.current;

      clearDragAndDrop();

      let targetFrameId: string | null = resolved?.frameId ?? null;
      let targetIndex: number | undefined = resolved?.index;

      if (!targetFrameId) {
        if (targetNode.nodeType === "frame") {
          targetFrameId = targetNode.id;
        } else {
          const parentInfo = findParentFrame(studioRoot, targetNode.id);
          if (parentInfo) {
            targetFrameId = parentInfo.parent.id;
            targetIndex = parentInfo.index;
          }
        }
      }

      if (!targetFrameId) return;

      if (insertStr) {
        try {
          const parsed = JSON.parse(insertStr) as {
            componentType: ComponentBindingType;
            customComponentId?: string;
          };
          const initialLayout: Partial<StudioBoxLayout> | undefined =
            resolved?.freePosition
              ? {
                position: "absolute",
                pins: {
                  left: `${resolved.freePosition.left}px`,
                  top: `${resolved.freePosition.top}px`,
                },
              }
              : undefined;
          onInsertIntoFrame(
            targetFrameId,
            parsed.componentType,
            targetIndex,
            parsed.customComponentId,
            initialLayout,
          );
          return;
        } catch {
          // ignore invalid payload
        }
      }

      const moveNodeId =
        moveStr || (currentDrag?.kind === "existing-node" ? currentDrag.nodeId : "");
      if (moveNodeId && moveNodeId !== targetFrameId) {
        onMoveNode(moveNodeId, targetFrameId, targetIndex);
      }
    },
    [
      resolveDropTargetFromEvent,
      clearDragAndDrop,
      studioRoot,
      onInsertIntoFrame,
      onMoveNode,
    ],
  );

  const resolveArtboardViewport = useCallback(
    (bp: StudioBreakpoint): StudioVirtualViewport => {
      if (devicePreview) {
        const isLandscape = resolvedPreset.rotatable && deviceLandscape;
        return {
          width: isLandscape ? resolvedPreset.height : resolvedPreset.width,
          height: isLandscape ? resolvedPreset.width : resolvedPreset.height,
        };
      }
      if (bp === "desktop" && !multiBreakpoint) {
        const desktopWidth =
          stageSize.width > 0
            ? Math.min(BREAKPOINT_WIDTH_PX.desktop, Math.max(320, stageSize.width - 48))
            : BREAKPOINT_WIDTH_PX.desktop;
        return {
          width: desktopWidth,
          height: BREAKPOINT_VIEWPORT_SIZE.desktop.height,
        };
      }
      return BREAKPOINT_VIEWPORT_SIZE[bp];
    },
    [devicePreview, resolvedPreset, deviceLandscape, multiBreakpoint, stageSize.width],
  );

  const resolveOuterArtboardMinHeight = useCallback(
    (bp: StudioBreakpoint): string | undefined => {
      const startIdx = isolateActive ? activeTargetIndexInChain : 0;
      const outerNode =
        startIdx < activeTargetIndexInChain && segmentChain[startIdx]?.node
          ? resolveNodeStudioRoot(segmentChain[startIdx]!.node!)
          : studioRoot;
      const outerEff = resolveNodeEffectiveLayout(outerNode, bp);
      if (
        outerEff.box.heightMode === "fill" ||
        outerEff.box.heightMode === "hug"
      ) {
        return `${resolveArtboardViewport(bp).height}px`;
      }
      return undefined;
    },
    [
      isolateActive,
      activeTargetIndexInChain,
      segmentChain,
      studioRoot,
      resolveArtboardViewport,
    ],
  );

  const renderComposedBreakpoint = (bp: StudioBreakpoint, artboardId: string) => {
    const virtualViewport = resolveArtboardViewport(bp);
    const renderChainAt = (idx: number, isOutermost: boolean): React.ReactNode => {
      const seg = segmentChain[idx];
      if (!seg) return null;

      // Active target node (editable)
      if (seg.node?.id === activeTargetNode.id || idx === activeTargetIndexInChain) {
        return (
          <StudioNodeRenderer
            key={`${artboardId}-active-${studioRoot.id}`}
            node={studioRoot}
            viewport={bp}
            virtualViewport={virtualViewport}
            artboardId={artboardId}
            parentDisplay="stack-v"
            isRoot
            readOnly={false}
            devicePreview={devicePreview}
            showInlineSelection={showInlineSelection}
            selectedNodeId={selectedNodeId}
            selectedNodeIds={effectiveSelectedIds}
            hoveredNodeId={hoveredNodeId}
            customComponents={customComponents}
            motionReplayKey={motionReplayKey}
            activeLiveBox={activeLiveBox}
            dropTarget={dropTarget}
            previewStateValues={previewStateValues}
            renderChildrenSlot={
              previewChildRoot
                ? () => (
                  <div className="relative w-full flex-1 flex flex-col min-h-0">
                    {!devicePreview && (
                      <div className="absolute top-0 inset-x-0 z-20 pointer-events-none px-2.5 py-1 bg-indigo-500/15 border-b border-indigo-500/30 backdrop-blur-[2px] text-[10px] font-mono text-indigo-300 flex items-center justify-between">
                        <span>
                          {"{children}"} → {previewChildPageNode?.data?.label || "Page"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (previewChildPageNode) {
                              onSelectTargetNode(previewChildPageNode.id);
                            }
                          }}
                          className="pointer-events-auto text-indigo-200 hover:underline cursor-pointer"
                        >
                          Edit Page
                        </button>
                      </div>
                    )}
                    <StudioNodeRenderer
                      node={previewChildRoot}
                      viewport={bp}
                      virtualViewport={virtualViewport}
                      artboardId={`${artboardId}-child`}
                      parentDisplay="stack-v"
                      isRoot
                      readOnly
                      devicePreview={devicePreview}
                      showInlineSelection={false}
                      selectedNodeId={null}
                      hoveredNodeId={null}
                      customComponents={customComponents}
                      motionReplayKey={motionReplayKey}
                      onSelectNode={() => { }}
                      onHoverNode={() => { }}
                      onDoubleClickReadOnlyNode={() => {
                        if (!devicePreview && previewChildPageNode) {
                          onSelectTargetNode(previewChildPageNode.id);
                        }
                      }}
                      onUpdateNode={() => { }}
                      onNavigateRoute={onNavigateRoute}
                    />
                  </div>
                )
                : undefined
            }
            onSelectNode={onSelectNode}
            onHoverNode={(nodeId, abId) => {
              if (devicePreview) return;
              setHoveredTarget(nodeId ? { nodeId, artboardId: abId } : null);
              if (nodeId) {
                setHoveredAncestorLayoutId(null);
              }
            }}
            onUpdateNode={onUpdateNode}
            onOpenOverlay={onOpenOverlay}
            onDragStartNode={(nodeId) =>
              setActiveDrag({ kind: "existing-node", nodeId })
            }
            onDragEndAny={clearDragAndDrop}
            onDragOverNode={handleDragOverNode}
            onDropNode={handleDropNode}
            onStartFreeDrag={handleStartFreeDrag}
            onNavigateRoute={onNavigateRoute}
          />
        );
      }

      // Ancestor Layout node
      if (!seg.node) {
        return renderChainAt(idx + 1, isOutermost);
      }

      const ancestorNode = seg.node;
      const ancestorRoot = resolveNodeStudioRoot(ancestorNode);
      const isAncestorHovered = !devicePreview && hoveredAncestorLayoutId === ancestorNode.id;
      return (
        <div
          key={`${artboardId}-ancestor-${ancestorNode.id}`}
          data-testid={`ancestor-layout-${ancestorNode.id}`}
          onMouseOver={(e) => {
            if (devicePreview) return;
            e.stopPropagation();
            setHoveredAncestorLayoutId(ancestorNode.id);
          }}
          onMouseLeave={() =>
            setHoveredAncestorLayoutId((prev) =>
              prev === ancestorNode.id ? null : prev,
            )
          }
          className={cn(
            "relative w-full flex-1 flex flex-col min-h-0 transition-shadow",
            !devicePreview && isAncestorHovered && "ring-1 ring-inset ring-indigo-500/60",
          )}
        >
          {!devicePreview && isAncestorHovered && (
            <div
              data-testid={`ancestor-layout-header-${ancestorNode.id}`}
              className="absolute -top-7 left-0 z-[10010] pb-1.5 pointer-events-auto"
            >
              <div className="px-2 py-0.5 rounded bg-indigo-600/95 border border-indigo-400/50 shadow-md flex items-center gap-2.5 text-[10px] text-white whitespace-nowrap">
                <span className="font-mono flex items-center gap-1">
                  <LayoutTemplate className="w-3 h-3 text-indigo-100" />
                  {seg.label}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTargetNode(ancestorNode.id);
                  }}
                  className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 font-medium text-white cursor-pointer transition-colors"
                >
                  Edit Layout
                </button>
              </div>
            </div>
          )}
          <StudioNodeRenderer
            node={ancestorRoot}
            viewport={bp}
            virtualViewport={virtualViewport}
            artboardId={`${artboardId}-ancestor-${ancestorNode.id}`}
            parentDisplay={isOutermost ? "stack-v" : undefined}
            isRoot
            readOnly
            devicePreview={devicePreview}
            showInlineSelection={false}
            selectedNodeId={null}
            hoveredNodeId={null}
            customComponents={customComponents}
            motionReplayKey={motionReplayKey}
            renderChildrenSlot={() => (
              <div
                className="contents"
                onMouseOver={(e) => {
                  e.stopPropagation();
                  setHoveredAncestorLayoutId(null);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                }}
              >
                {renderChainAt(idx + 1, false)}
              </div>
            )}
            onSelectNode={() => { }}
            onHoverNode={() => { }}
            onDoubleClickReadOnlyNode={() => {
              if (!devicePreview) onSelectTargetNode(ancestorNode.id);
            }}
            onUpdateNode={() => { }}
            onNavigateRoute={onNavigateRoute}
          />
        </div>
      );
    };

    const startIdx = isolateActive ? activeTargetIndexInChain : 0;
    return renderChainAt(startIdx, true);
  };

  const overlayNodeRaw = activeOverlayNodeId
    ? findStudioNodeById(studioRoot, activeOverlayNodeId)
    : null;
  const overlayNode: StudioComponentNode | null =
    overlayNodeRaw?.nodeType === "component" ? overlayNodeRaw : null;

  const canResizeSelected =
    !devicePreview &&
    !isMultiSelected &&
    Boolean(selectedStudioNode) &&
    selectedStudioNode?.id !== studioRoot.id &&
    !selectedStudioNode?.locked;

  const themeStyle = useMemo(
    () => buildThemePreviewCssVars(themeTokens, darkPreview) as React.CSSProperties,
    [themeTokens, darkPreview],
  );

  return (
    <StudioPreviewThemeContext.Provider value={{ darkPreview, themeStyle }}>
      <StudioPreviewRuntimeContext.Provider value={previewRuntime}>
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-[#111113]">
        {/* Next.js App Router Segment Breadcrumb + Stage Controls */}
        <div className="px-3 py-1.5 border-b border-white/10 bg-[#18181b] flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mr-1">
              app/
            </span>
            {segmentChain.map((seg, idx) => {
              const isActive = seg.node?.id === activeTargetNode.id;
              const clickable = Boolean(seg.node);
              return (
                <React.Fragment key={seg.id}>
                  {idx > 0 && (
                    <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" />
                  )}
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => seg.node && onSelectTargetNode(seg.node.id)}
                    className={cn(
                      "px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap transition-colors",
                      isActive
                        ? "bg-violet-600/25 text-violet-300 border border-violet-500/50 font-semibold"
                        : clickable
                          ? "text-zinc-400 hover:text-zinc-100 hover:bg-white/5 cursor-pointer"
                          : "text-zinc-600 cursor-default",
                    )}
                    title={seg.appFilePath}
                  >
                    {seg.label}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {childPagesForLayout.length > 0 && (
              <div className="flex items-center gap-1">
                <Eye className="w-3 h-3 text-indigo-400" />
                <Select
                  value={previewChildPageId || CHILDREN_SLOT_NONE_VALUE}
                  onValueChange={(val) =>
                    setPreviewChildPageId(val === CHILDREN_SLOT_NONE_VALUE ? "" : val)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="max-w-[140px] bg-background px-1.5 text-[10px]"
                    title="Preview a child page inside this layout's {children} slot"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={CHILDREN_SLOT_NONE_VALUE} className="text-xs">
                      {"{children}"} slot
                    </SelectItem>
                    {childPagesForLayout.map((cp) => (
                      <SelectItem key={cp.id} value={cp.id} className="text-xs">
                        {String(cp.data?.label || cp.id)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {!devicePreview && showInlineSelectionProp === undefined && (
              <Button
                type="button"
                variant={inlineSelectionToggle ? "secondary" : "ghost"}
                size="sm"
                className="h-6 px-2 text-[10px]"
                onClick={() => setInlineSelectionToggle((v) => !v)}
                title="Toggle legacy inline selection outlines for overlay comparison"
              >
                Inline Rings
              </Button>
            )}

            <Button
              type="button"
              variant={isolateActive ? "secondary" : "ghost"}
              size="sm"
              className="h-6 px-2 text-[10px] gap-1"
              onClick={() => setIsolateActive((v) => !v)}
              title="Toggle between composed App Router layouts and isolated segment"
            >
              <Layers className="w-3 h-3" />
              <span>{isolateActive ? "Isolated" : "Composed"}</span>
            </Button>

            {!devicePreview && (
              <>
                <Button
                  type="button"
                  variant={multiBreakpoint ? "secondary" : "ghost"}
                  size="sm"
                  className="h-6 px-2 text-[10px] gap-1"
                  onClick={() => setMultiBreakpoint((v) => !v)}
                  title="View Desktop, Tablet, and Mobile artboards side-by-side"
                >
                  <Columns3 className="w-3 h-3" />
                  <span>All Breakpoints</span>
                </Button>

                <div className="flex items-center gap-0.5 bg-background/70 border border-border rounded px-1">
                  <button
                    type="button"
                    onClick={() => setStageZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(2)))}
                    className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageZoom(1)}
                    className="px-1 text-[10px] font-mono text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Reset Zoom"
                  >
                    {Math.round(stageZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))}
                    className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Stage Viewport + Viewport-Aligned Editor Overlay */}
        <StudioOverlayPortalContext.Provider value={stageOverlayPortalEl}>
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <div
              ref={stageRef}
              data-testid="studio-stage-viewport"
              onClickCapture={(e) => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  e.stopPropagation();
                }
              }}
              onClick={() => {
                if (!devicePreview) {
                  onSelectNode(studioRoot.id);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  updateDropTarget(null);
                }
              }}
              className="flex-1 min-h-0 overflow-auto hide-scrollbar relative p-6 flex flex-col bg-[#8c8a89]"
            >
              {devicePreview ? (
                <div data-studio-artboard="device" className="shrink-0 m-auto">
                  <DevicePreviewFrame
                    viewport={viewport}
                    preset={resolvedPreset}
                    landscape={deviceLandscape}
                    scrollMode={scrollMode}
                    showScrollbar={showScrollbar}
                    zoom={deviceZoom}
                    stageSize={stageSize}
                    darkPreview={darkPreview}
                    themeStyle={themeStyle}
                    pageTitle={pageTitle}
                    pageUrl={pageUrl}
                    onReplayMotion={onReplayMotion}
                  >
                    <div
                      className="w-full grow flex flex-col relative"
                      style={
                        resolveOuterArtboardMinHeight(viewport)
                          ? { minHeight: resolveOuterArtboardMinHeight(viewport) }
                          : undefined
                      }
                    >
                      {renderComposedBreakpoint(viewport, "device")}
                    </div>
                  </DevicePreviewFrame>
                </div>
              ) : multiBreakpoint ? (
                <div
                  className="shrink-0 m-auto"
                  style={
                    scaledContentSize.width > 0 && scaledContentSize.height > 0
                      ? {
                          width: Math.round(scaledContentSize.width * stageZoom),
                          height: Math.round(scaledContentSize.height * stageZoom),
                        }
                      : undefined
                  }
                >
                  <div
                    ref={setScaledContentEl}
                    className="flex items-start gap-8 w-max origin-top-left transition-transform"
                    style={{ transform: `scale(${stageZoom})` }}
                  >
                    {(["desktop", "tablet", "mobile"] as const).map((bp) => {
                      const abId = `multi-${bp}`;
                      const abMinHeight = resolveOuterArtboardMinHeight(bp);
                      return (
                        <div key={bp} data-studio-artboard={abId} className="flex flex-col gap-1.5 shrink-0">
                          <div className="flex items-center justify-between px-0.5 text-[11px] font-mono">
                            <span className="text-violet-700 font-semibold capitalize">
                              {bp}
                            </span>
                            <span className="text-zinc-700">{BREAKPOINT_WIDTH_PX[bp]}px</span>
                          </div>
                          <div
                            className={cn(
                              "border border-black/15 shadow-2xl overflow-visible flex flex-col",
                              darkPreview
                                ? "dark bg-background text-foreground"
                                : "bg-background text-foreground",
                            )}
                            style={{
                              ...themeStyle,
                              width: `${BREAKPOINT_WIDTH_PX[bp]}px`,
                              ...(abMinHeight ? { minHeight: abMinHeight } : {}),
                            }}
                          >
                            {renderComposedBreakpoint(bp, abId)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div
                  className="shrink-0 m-auto"
                  style={
                    scaledContentSize.width > 0 && scaledContentSize.height > 0
                      ? {
                          width: Math.round(scaledContentSize.width * stageZoom),
                          height: Math.round(scaledContentSize.height * stageZoom),
                        }
                      : undefined
                  }
                >
                  <div
                    ref={setScaledContentEl}
                    data-studio-artboard={`single-${viewport}`}
                    className="origin-top-left transition-transform flex flex-col gap-1.5"
                    style={{
                      transform: `scale(${stageZoom})`,
                      width:
                        viewport === "desktop"
                          ? stageSize.width > 0
                            ? `${Math.min(Math.max(320, stageSize.width - 48), 1280)}px`
                            : "1280px"
                          : `${BREAKPOINT_WIDTH_PX[viewport]}px`,
                    }}
                  >
                  <div
                    className={cn(
                      "w-full border border-black/15 shadow-2xl overflow-visible flex flex-col relative",
                      darkPreview
                        ? "dark bg-background text-foreground"
                        : "bg-background text-foreground",
                    )}
                    style={{
                      ...themeStyle,
                      ...(resolveOuterArtboardMinHeight(viewport)
                        ? { minHeight: resolveOuterArtboardMinHeight(viewport) }
                        : {}),
                    }}
                  >
                    {renderComposedBreakpoint(viewport, `single-${viewport}`)}

                    {/* Artboard-scoped portal for interactive overlays (Drawer / Sheet) */}
                    <div
                      ref={setStageOverlayPortalEl}
                      data-testid="studio-stage-overlay-portal"
                      className={cn(
                        "pointer-events-none absolute inset-0 z-50 overflow-hidden",
                        darkPreview ? "dark" : undefined,
                      )}
                      style={themeStyle}
                    />

                    {/* Overlay Sub-Artboard Modal scoped to the single-breakpoint artboard */}
                    {overlayNode && (
                      <StudioOverlaySubArtboard
                        overlayNode={overlayNode}
                        viewport={viewport}
                        darkPreview={darkPreview}
                        anchorContainerRef={stageRef}
                        selectedNodeId={selectedNodeId}
                        hoveredNodeId={hoveredTarget?.nodeId ?? null}
                        customComponents={customComponents}
                        motionReplayKey={motionReplayKey}
                        dropTarget={dropTarget}
                        onClose={onCloseOverlay}
                        onSelectNode={onSelectNode}
                        onHoverNode={(nodeId, abId) =>
                          setHoveredTarget(
                            nodeId ? { nodeId, artboardId: abId || "overlay-sub-artboard" } : null,
                          )
                        }
                        onUpdateNode={onUpdateNode}
                        onInsertIntoFrame={onInsertIntoFrame}
                        onOpenOverlay={onOpenOverlay}
                        onDragStartNode={(nodeId) => setActiveDrag({ kind: "existing-node", nodeId })}
                        onDragEndAny={clearDragAndDrop}
                        onDragOverNode={handleDragOverNode}
                        onDropNode={handleDropNode}
                      />
                    )}
                  </div>
                  </div>
                </div>
              )}
            </div>

            {/* Viewport-Aligned Editor Overlay with Resize Handles & Drop Indicators */}
            <StudioEditorOverlay
              selectedRects={selectedRects}
              hoveredRects={hoveredRects}
              viewportBounds={viewportBounds}
              selectedLabel={selectedOverlayInfo?.label}
              selectedMeta={selectedOverlayInfo?.meta}
              selectedMappings={selectedMappingChips}
              selectedLocked={selectedOverlayInfo?.locked}
              selectedShowInteraction={!showInlineSelection && Boolean(selectedOverlayInfo?.showInteraction)}
              onClickInteraction={(rect) => {
                const target = findStudioNodeById(studioRoot, rect.nodeId);
                if (target?.nodeType === "component" && target.interactionKind === "overlay") {
                  onOpenOverlay(target.id);
                } else if (target) {
                  onInspectNodeData?.(target.id);
                }
              }}
              onOpenNodeMappings={(nId) => onInspectNodeData?.(nId)}
              canResize={canResizeSelected}
              activeLiveBox={activeLiveBox}
              dropTarget={dropTarget}
              hoveredLabel={hoveredStudioNode ? hoveredStudioNode.label || hoveredStudioNode.name : null}
              hoveredMappings={hoveredMappingChips}
              hoverProminent={Boolean(externalHoveredNodeId)}
              hoverTone={externalHoveredNodeId ? externalHoverTone : "violet"}
              visible={!overlayNode && !devicePreview}
              onStartResize={handleStartResize}
              onResetSizeAxis={handleResetSizeAxis}
            />

            {/* Overlay Sub-Artboard Modal (multi-breakpoint / fallback) */}
            {overlayNode && (devicePreview || multiBreakpoint) && (
              <StudioOverlaySubArtboard
                overlayNode={overlayNode}
                viewport={viewport}
                darkPreview={darkPreview}
                anchorContainerRef={stageRef}
                selectedNodeId={selectedNodeId}
                hoveredNodeId={hoveredTarget?.nodeId ?? null}
                customComponents={customComponents}
                motionReplayKey={motionReplayKey}
                dropTarget={dropTarget}
                onClose={onCloseOverlay}
                onSelectNode={onSelectNode}
                onHoverNode={(nodeId, abId) =>
                  setHoveredTarget(
                    nodeId ? { nodeId, artboardId: abId || "overlay-sub-artboard" } : null,
                  )
                }
                onUpdateNode={onUpdateNode}
                onInsertIntoFrame={onInsertIntoFrame}
                onOpenOverlay={onOpenOverlay}
                onDragStartNode={(nodeId) => setActiveDrag({ kind: "existing-node", nodeId })}
                onDragEndAny={clearDragAndDrop}
                onDragOverNode={handleDragOverNode}
                onDropNode={handleDropNode}
              />
            )}

            {!devicePreview && multiBreakpoint && (
              <div
                ref={setStageOverlayPortalEl}
                data-testid="studio-stage-overlay-portal"
                className={cn(
                  "pointer-events-none absolute inset-0 z-50 overflow-hidden",
                  darkPreview ? "dark" : undefined,
                )}
                style={themeStyle}
              />
            )}
          </div>
        </StudioOverlayPortalContext.Provider>
      </div>
      </StudioPreviewRuntimeContext.Provider>
    </StudioPreviewThemeContext.Provider>
  );
}
