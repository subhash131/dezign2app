"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ComponentBindingType,
  ComponentElementBinding,
  CustomStudioComponent,
  GridPlacement,
  PageSection,
  SectionComponentBinding,
  canPlaceAt,
  clampGridPlacement,
  computeBoardRowCount,
  getLegoComponentSpec,
  resolveSectionGridConfig,
  resolveStackTierZIndex,
} from "@workspace/canvas";
import { BackendNode } from "@/types/canvas";
import { StudioBrickRenderer } from "./StudioBrickRenderer";
import {
  RESIZE_CURSOR_MAP,
  ResizeDirection,
  ResizePreviewCalculation,
  areGridsEqual,
  computeResizePreview,
} from "./studioResize";
import {
  extractLayoutShell,
  isLayoutPageNode,
  resolveSidebarDisplayGroups,
  resolveTopbarDisplayItems,
} from "./studioLayoutUtils";
import {
  DevicePreviewFrame,
  DeviceScrollMode,
  DeviceZoomMode,
  StudioDevicePreset,
  getDevicePresetById,
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
} from "./DevicePreviewFrame";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  LayoutTemplate,
  Lock,
  PanelLeft,
  PanelTop,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

export type StudioViewport = "desktop" | "tablet" | "mobile";

interface StudioCanvasBoardProps {
  pageNode: BackendNode;
  layoutNode: BackendNode | null;
  sections: PageSection[];
  selectedSectionId: string | null;
  selectedBindingId: string | null;
  activeOverlay: { sectionId: string; bindingId: string } | null;
  viewport: StudioViewport;
  showGrid: boolean;
  darkPreview: boolean;
  motionReplayKey: number;
  customComponents: CustomStudioComponent[];
  devicePreview?: boolean;
  devicePreset?: StudioDevicePreset;
  deviceLandscape?: boolean;
  scrollMode?: DeviceScrollMode;
  showScrollbar?: boolean;
  deviceZoom?: DeviceZoomMode;
  pageTitle?: string;
  pageUrl?: string;
  onReplayMotion?: () => void;
  onSelectSection: (sectionId: string) => void;
  onSelectBinding: (sectionId: string, bindingId: string) => void;
  onDropNewBrick: (
    sectionId: string,
    componentType: ComponentBindingType,
    placement: Partial<GridPlacement>,
    customComponentId?: string,
  ) => void;
  onMoveResizeBrick: (
    sectionId: string,
    bindingId: string,
    nextGrid: GridPlacement,
  ) => void;
  onUpdateBinding: (
    sectionId: string,
    bindingId: string,
    patch: Partial<SectionComponentBinding>,
  ) => void;
  onOpenOverlay: (sectionId: string, bindingId: string) => void;
  onCloseOverlay: () => void;
  onJumpToLayout?: () => void;
}

const VIEWPORT_WIDTH_MAP: Record<StudioViewport, string> = {
  desktop: "100%",
  tablet: "768px",
  mobile: "390px",
};

interface ActiveResizePreview extends ResizePreviewCalculation {
  sectionId: string;
  bindingId: string;
  direction: ResizeDirection;
  startGrid: GridPlacement;
}

const RESIZE_HANDLES: Array<{
  dir: ResizeDirection;
  title: string;
  className: string;
}> = [
  {
    dir: "n",
    title: "Resize top edge",
    className: "-top-1.5 left-1/2 -translate-x-1/2 h-2.5 w-6 cursor-ns-resize",
  },
  {
    dir: "s",
    title: "Resize bottom edge",
    className: "-bottom-1.5 left-1/2 -translate-x-1/2 h-2.5 w-6 cursor-ns-resize",
  },
  {
    dir: "w",
    title: "Resize left edge",
    className: "top-1/2 -left-1.5 -translate-y-1/2 w-2.5 h-6 cursor-ew-resize",
  },
  {
    dir: "e",
    title: "Resize right edge",
    className: "top-1/2 -right-1.5 -translate-y-1/2 w-2.5 h-6 cursor-ew-resize",
  },
  {
    dir: "nw",
    title: "Resize top-left corner",
    className: "-top-1.5 -left-1.5 w-3 h-3 cursor-nwse-resize",
  },
  {
    dir: "ne",
    title: "Resize top-right corner",
    className: "-top-1.5 -right-1.5 w-3 h-3 cursor-nesw-resize",
  },
  {
    dir: "sw",
    title: "Resize bottom-left corner",
    className: "-bottom-1.5 -left-1.5 w-3 h-3 cursor-nesw-resize",
  },
  {
    dir: "se",
    title: "Resize bottom-right corner",
    className: "-bottom-1.5 -right-1.5 w-3 h-3 cursor-nwse-resize",
  },
];

export function StudioCanvasBoard({
  pageNode,
  layoutNode,
  sections,
  selectedSectionId,
  selectedBindingId,
  activeOverlay,
  viewport,
  showGrid,
  darkPreview,
  motionReplayKey,
  customComponents,
  devicePreview = false,
  devicePreset,
  deviceLandscape = false,
  scrollMode = "scrollable",
  showScrollbar = true,
  deviceZoom = "fit",
  pageTitle = "Page",
  pageUrl = "http://localhost:3000/",
  onReplayMotion,
  onSelectSection,
  onSelectBinding,
  onDropNewBrick,
  onMoveResizeBrick,
  onUpdateBinding,
  onOpenOverlay,
  onCloseOverlay,
  onJumpToLayout,
}: StudioCanvasBoardProps) {
  const isLayoutPage = isLayoutPageNode(pageNode);
  const [dragGhost, setDragGhost] = useState<{
    sectionId: string;
    grid: GridPlacement;
    valid: boolean;
  } | null>(null);
  const [draggingExisting, setDraggingExisting] = useState<{
    sectionId: string;
    bindingId: string;
    colSpan: number;
    rowSpan: number;
  } | null>(null);
  const [resizePreview, setResizePreview] = useState<ActiveResizePreview | null>(null);
  const boardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const brickRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const suppressNextClickRef = useRef(false);
  const onMoveResizeBrickRef = useRef(onMoveResizeBrick);
  onMoveResizeBrickRef.current = onMoveResizeBrick;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateSize = () => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const resolvedPreset =
    devicePreset ?? getDevicePresetById(DEFAULT_DEVICE_PRESET_BY_VIEWPORT[viewport]);
  const activeViewportWidth = devicePreview
    ? resolvedPreset.rotatable && deviceLandscape
      ? resolvedPreset.height
      : resolvedPreset.width
    : viewport === "mobile"
      ? 390
      : viewport === "tablet"
        ? 768
        : 1280;
  const isCompactMobile = devicePreview ? activeViewportWidth < 640 : viewport === "mobile";

  // Resolve layout shell topbar, sidebar, and extra layout bricks from connected layoutNode
  const {
    topbar: layoutTopbar,
    sidebar: layoutSidebar,
    extraSections: extraLayoutSections,
  } = extractLayoutShell(layoutNode);
  const layoutTopbarItems = layoutTopbar ? resolveTopbarDisplayItems(layoutTopbar) : [];
  const layoutSidebarGroups = layoutSidebar ? resolveSidebarDisplayGroups(layoutSidebar) : [];
  const layoutSidebarSide = layoutSidebar?.propMappings?.sidebarSide === "right" ? "right" : "left";

  const computeGridCoordsFromPointer = (
    sectionId: string,
    clientX: number,
    clientY: number,
    colSpan: number,
    rowSpan: number,
    columns: number,
    rowUnitPx: number,
    gapPx: number,
    paddingX: number,
    paddingY: number,
  ): GridPlacement => {
    const el = boardRefs.current.get(sectionId);
    if (!el) return { colStart: 1, colSpan, rowStart: 1, rowSpan };
    const rect = el.getBoundingClientRect();
    const innerWidth = Math.max(1, rect.width - paddingX * 2);
    const colWidth = (innerWidth - gapPx * (columns - 1)) / columns;
    const relX = Math.max(0, clientX - rect.left - paddingX);
    const relY = Math.max(0, clientY - rect.top - paddingY);

    const rawCol = Math.floor(relX / (colWidth + gapPx)) + 1;
    const rawRow = Math.floor(relY / (rowUnitPx + gapPx)) + 1;

    return clampGridPlacement(
      {
        colStart: rawCol,
        colSpan,
        rowStart: Math.max(1, rawRow),
        rowSpan,
      },
      columns,
    );
  };

  const handleStartResize = (
    e: React.MouseEvent,
    section: PageSection,
    binding: SectionComponentBinding,
    direction: ResizeDirection,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (binding.locked) return;
    const boardEl = boardRefs.current.get(section.id);
    const brickEl = brickRefs.current.get(binding.id);
    if (!boardEl || !brickEl) return;

    resizeCleanupRef.current?.();

    const cfg = resolveSectionGridConfig(section.gridConfig);
    const startGrid = binding.grid || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 };
    const boardRect = boardEl.getBoundingClientRect();
    const brickRect = brickEl.getBoundingClientRect();
    const startRect = {
      left: brickRect.left - boardRect.left,
      top: brickRect.top - boardRect.top,
      width: brickRect.width,
      height: brickRect.height,
    };
    const startPointerX = e.clientX - boardRect.left;
    const startPointerY = e.clientY - boardRect.top;

    let latestPreview: ActiveResizePreview = {
      sectionId: section.id,
      bindingId: binding.id,
      direction,
      startGrid,
      snappedGrid: startGrid,
      valid: true,
      liveLeft: startRect.left,
      liveTop: startRect.top,
      liveWidth: startRect.width,
      liveHeight: startRect.height,
    };
    setResizePreview(latestPreview);

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = RESIZE_CURSOR_MAP[direction];
    document.body.style.userSelect = "none";

    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onCancel);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      if (resizeCleanupRef.current === cleanup) {
        resizeCleanupRef.current = null;
      }
      setResizePreview(null);
    };

    const onMouseMove = (moveEvt: MouseEvent) => {
      const currentBoardRect = boardEl.getBoundingClientRect();
      const dx = moveEvt.clientX - currentBoardRect.left - startPointerX;
      const dy = moveEvt.clientY - currentBoardRect.top - startPointerY;
      const calc = computeResizePreview({
        direction,
        startGrid,
        startRect,
        dx,
        dy,
        metrics: {
          columns: cfg.columns,
          rowUnitPx: cfg.rowUnitPx,
          gapPx: cfg.gapPx,
          paddingX: cfg.paddingX,
          paddingY: cfg.paddingY,
          boardWidth: currentBoardRect.width,
          allowOverlap: cfg.allowOverlap,
        },
        bindings: section.componentBindings || [],
        bindingId: binding.id,
      });
      latestPreview = {
        sectionId: section.id,
        bindingId: binding.id,
        direction,
        startGrid,
        ...calc,
      };
      setResizePreview(latestPreview);
    };

    const onMouseUp = () => {
      const committed = latestPreview;
      cleanup();
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
      if (committed.valid && !areGridsEqual(committed.snappedGrid, startGrid)) {
        onMoveResizeBrickRef.current(section.id, binding.id, committed.snappedGrid);
      }
    };

    const onCancel = () => {
      cleanup();
    };

    const onKeyDown = (keyEvt: KeyboardEvent) => {
      if (keyEvt.key === "Escape") {
        keyEvt.preventDefault();
        keyEvt.stopPropagation();
        cleanup();
      }
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onCancel);
  };

  // Overlay Sub-Artboard Target
  const overlaySection = activeOverlay
    ? sections.find((s) => s.id === activeOverlay.sectionId) || null
    : null;
  const overlayBinding = overlaySection && activeOverlay
    ? (overlaySection.componentBindings || []).find((b) => b.id === activeOverlay.bindingId) || null
    : null;

  const artboardBody = (
    <>
      {/* Connected Zone Layout Shell Topbar (Locked Chrome) */}
      {!isLayoutPage && layoutNode && layoutTopbar && (
        <div
          data-testid="layout-shell-topbar"
          className="px-4 py-2.5 border-b border-border/60 bg-muted/30 flex items-center justify-between gap-3 opacity-90 select-none shrink-0"
        >
          <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
            <PanelTop className="w-4 h-4 text-indigo-400" />
            <span>{layoutTopbar.propMappings?.topbarTitle || "App Header"}</span>
            {layoutTopbar.propMappings?.topbarNavMode === "dynamic" && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 text-sky-400 border-sky-500/30">
                Dynamic
              </Badge>
            )}
            {!devicePreview && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0">
                Layout Shell
              </Badge>
            )}
          </div>

          {/* Configured Topbar Navigation Links */}
          {!isCompactMobile && layoutTopbarItems.length > 0 && (
            <nav className="flex items-center gap-3 overflow-x-auto min-w-0">
              {layoutTopbarItems.map((item, idx) => (
                <span
                  key={item.id || idx}
                  className="text-[11px] font-medium text-muted-foreground whitespace-nowrap"
                >
                  {item.name}
                </span>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2 shrink-0">
            {(layoutTopbar.propMappings?.showAuthButtons ?? true) && !isCompactMobile && (
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded border border-border/60 text-[10px] text-muted-foreground">
                  {layoutTopbar.propMappings?.signInText || "Sign In"}
                </span>
                <span className="px-2 py-0.5 rounded bg-primary/90 text-primary-foreground text-[10px] font-medium">
                  {layoutTopbar.propMappings?.registerText || "Register"}
                </span>
              </div>
            )}
            {!devicePreview && onJumpToLayout && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 text-[10px]"
                onClick={onJumpToLayout}
              >
                Edit Layout
              </Button>
            )}
          </div>
        </div>
      )}

      <div
        className={cn(
          "flex flex-1 min-h-0",
          layoutSidebarSide === "right" && "flex-row-reverse",
        )}
      >
        {/* Connected Zone Layout Shell Sidebar (Locked Chrome) */}
        {!isLayoutPage && layoutNode && layoutSidebar && !isCompactMobile && (
          <div
            data-testid="layout-shell-sidebar"
            className={cn(
              "w-52 shrink-0 border-border/60 bg-muted/20 p-3 flex flex-col justify-between gap-3 opacity-90 select-none",
              layoutSidebarSide === "right" ? "border-l" : "border-r",
            )}
          >
            <div className="space-y-3 min-h-0 overflow-auto">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <PanelLeft className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">
                  {layoutSidebar.propMappings?.sidebarTitle || "Navigation"}
                </span>
              </div>
              <div className="space-y-2.5">
                {layoutSidebarGroups.map((grp) => (
                  <div key={grp.id} className="space-y-1">
                    <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <span className="truncate">{grp.label}</span>
                      {grp.mode === "dynamic" && (
                        <span className="text-[9px] font-mono text-sky-400">
                          {grp.bindingName ? `{${grp.bindingName}}` : "dynamic"}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {grp.items.length > 0 ? (
                        grp.items.map((item, idx) => {
                          const isAction =
                            item.itemType === "action" ||
                            Boolean(item.actionId || item.actionName);
                          return (
                            <div
                              key={item.id || idx}
                              className="px-2 py-1 rounded text-[11px] text-muted-foreground bg-background/40 flex items-center justify-between gap-1.5"
                            >
                              <span className="truncate">{item.name}</span>
                              {isAction && (
                                <span className="text-[9px] font-mono text-amber-400 shrink-0">
                                  action
                                </span>
                              )}
                            </div>
                          );
                        })
                      ) : grp.mode === "dynamic" ? (
                        <div className="px-2 py-1 rounded border border-dashed border-border/60 text-[10px] text-muted-foreground">
                          Dynamic ({grp.bindingName || "store"})
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {!devicePreview && onJumpToLayout && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] w-full shrink-0"
                onClick={onJumpToLayout}
              >
                Edit Layout
              </Button>
            )}
          </div>
        )}

        {/* Main {children} Page Content Sections */}
        <div
          className={cn(
            "flex-1 min-w-0 flex flex-col",
            !devicePreview && "divide-y divide-border/50",
          )}
        >
          {/* Additional Components Configured on Layout (Locked Chrome) */}
          {!isLayoutPage &&
            layoutNode &&
            extraLayoutSections.map((lSec) => {
              const lCfg = resolveSectionGridConfig(lSec.gridConfig);
              const lBindings = lSec.componentBindings || [];
              const lRows = Math.max(1, computeBoardRowCount(lBindings, 1));
              return (
                <div
                  key={`layout-sec-${lSec.id}`}
                  data-testid={`layout-extra-section-${lSec.id}`}
                  className="relative bg-muted/15 opacity-90 select-none"
                >
                  {!devicePreview && (
                    <div className="px-3 py-1 bg-muted/30 border-b border-border/40 flex items-center justify-between text-[10px]">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[9px] px-1.5 py-0 text-indigo-400 border-indigo-500/30">
                          Layout
                        </Badge>
                        <span className="font-semibold text-muted-foreground uppercase tracking-wider">
                          {lSec.name}
                        </span>
                      </div>
                      {onJumpToLayout && (
                        <button
                          type="button"
                          onClick={onJumpToLayout}
                          className="text-[10px] text-primary hover:underline cursor-pointer"
                        >
                          Edit Layout
                        </button>
                      )}
                    </div>
                  )}
                  <div
                    className="grid pointer-events-none"
                    style={{
                      gridTemplateColumns: isCompactMobile
                        ? "repeat(1, minmax(0, 1fr))"
                        : `repeat(${lCfg.columns}, minmax(0, 1fr))`,
                      gridAutoRows: isCompactMobile ? "auto" : `${lCfg.rowUnitPx}px`,
                      gap: `${lCfg.gapPx}px`,
                      padding: `${lCfg.paddingY}px ${lCfg.paddingX}px`,
                      minHeight: isCompactMobile
                        ? undefined
                        : `${lRows * (lCfg.rowUnitPx + lCfg.gapPx)}px`,
                    }}
                  >
                    {lBindings.map((lb) => {
                      const lg = lb.grid || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 };
                      return (
                        <div
                          key={lb.id}
                          className="min-w-0 min-h-0 rounded-md"
                          style={{
                            gridColumn: isCompactMobile
                              ? "1 / -1"
                              : `${lg.colStart} / span ${lg.colSpan}`,
                            gridRow: isCompactMobile ? "auto" : `${lg.rowStart} / span ${lg.rowSpan}`,
                          }}
                        >
                          <StudioBrickRenderer
                            binding={lb}
                            customComponents={customComponents}
                            motionReplayKey={motionReplayKey}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          {sections.map((sec) => {
            const isChildrenPlaceholder =
              isLayoutPage && sec.name.toLowerCase().includes("children");
            const cfg = resolveSectionGridConfig(sec.gridConfig);
            const bindings = sec.componentBindings || [];
            const activeResizeRowEnd =
              resizePreview && resizePreview.sectionId === sec.id
                ? resizePreview.snappedGrid.rowStart + resizePreview.snappedGrid.rowSpan - 1
                : 0;
            const rowCount = devicePreview
              ? Math.max(1, computeBoardRowCount(bindings, 1))
              : Math.max(
                  cfg.minRows,
                  computeBoardRowCount(bindings, cfg.minRows) + 2,
                  activeResizeRowEnd > 0 ? activeResizeRowEnd + 2 : 0,
                );
            const isMobileView = isCompactMobile;
            const isSecSelected = !devicePreview && selectedSectionId === sec.id;

            if (isChildrenPlaceholder) {
              return (
                <div
                  key={sec.id}
                  className="p-6 m-4 rounded-xl border-2 border-dashed border-indigo-500/40 bg-indigo-500/5 flex flex-col items-center justify-center text-center min-h-[260px]"
                >
                  <LayoutTemplate className="w-7 h-7 text-indigo-400 mb-2" />
                  <div className="text-sm font-semibold text-indigo-400">
                    Next.js {"{children}"} Slot
                  </div>
                  <p className="text-xs text-muted-foreground max-w-md mt-1">
                    Child pages connected to this route group render inside this frame.
                  </p>
                </div>
              );
            }

            return (
              <div
                key={sec.id}
                onClick={(e) => {
                  if (suppressNextClickRef.current) {
                    e.stopPropagation();
                    return;
                  }
                  onSelectSection(sec.id);
                }}
                className={cn(
                  "relative transition-colors",
                  isSecSelected && !selectedBindingId && "ring-2 ring-inset ring-primary/40",
                )}
              >
                {/* Section Pill Label (Editor only) */}
                {!devicePreview && (
                  <div className="px-3 py-1 bg-muted/30 border-b border-border/40 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-muted-foreground uppercase tracking-wider">
                      {sec.name}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {cfg.columns}-col Lego Grid · {cfg.rowUnitPx}px tracks
                    </span>
                  </div>
                )}

                {/* Interactive Lego Grid Board */}
                <div
                  ref={(el) => {
                    if (el) boardRefs.current.set(sec.id, el);
                    else boardRefs.current.delete(sec.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (isMobileView || devicePreview) return;

                      let colSpan = 4;
                      let rowSpan = 2;
                      let ignoreId: string | undefined;

                      if (draggingExisting && draggingExisting.sectionId === sec.id) {
                        colSpan = draggingExisting.colSpan;
                        rowSpan = draggingExisting.rowSpan;
                        ignoreId = draggingExisting.bindingId;
                      } else {
                        const raw = e.dataTransfer.types.includes("application/x-lego-brick");
                        if (!raw) return;
                      }

                      const candidate = computeGridCoordsFromPointer(
                        sec.id,
                        e.clientX,
                        e.clientY,
                        colSpan,
                        rowSpan,
                        cfg.columns,
                        cfg.rowUnitPx,
                        cfg.gapPx,
                        cfg.paddingX,
                        cfg.paddingY,
                      );
                      const valid = canPlaceAt(
                        bindings,
                        candidate,
                        ignoreId,
                        cfg.columns,
                        cfg.allowOverlap,
                      );
                      setDragGhost({ sectionId: sec.id, grid: candidate, valid });
                    }}
                    onDragLeave={() => {
                      setDragGhost((prev) => (prev?.sectionId === sec.id ? null : prev));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragGhost(null);
                      if (isMobileView || devicePreview) return;

                      if (draggingExisting && draggingExisting.sectionId === sec.id) {
                        const candidate = computeGridCoordsFromPointer(
                          sec.id,
                          e.clientX,
                          e.clientY,
                          draggingExisting.colSpan,
                          draggingExisting.rowSpan,
                          cfg.columns,
                          cfg.rowUnitPx,
                          cfg.gapPx,
                          cfg.paddingX,
                          cfg.paddingY,
                        );
                        if (
                          canPlaceAt(
                            bindings,
                            candidate,
                            draggingExisting.bindingId,
                            cfg.columns,
                            cfg.allowOverlap,
                          )
                        ) {
                          onMoveResizeBrick(sec.id, draggingExisting.bindingId, candidate);
                        }
                        setDraggingExisting(null);
                        return;
                      }

                      const payloadStr = e.dataTransfer.getData("application/x-lego-brick");
                      if (!payloadStr) return;
                      try {
                        const payload = JSON.parse(payloadStr) as {
                          componentType: ComponentBindingType;
                          customComponentId?: string;
                        };
                        const customSpec = payload.customComponentId
                          ? customComponents.find((c) => c.id === payload.customComponentId)
                          : undefined;
                        const spec = getLegoComponentSpec(payload.componentType);
                        const cSpan = customSpec?.defaultGrid.colSpan ?? spec.defaultGrid.colSpan;
                        const rSpan = customSpec?.defaultGrid.rowSpan ?? spec.defaultGrid.rowSpan;
                        const candidate = computeGridCoordsFromPointer(
                          sec.id,
                          e.clientX,
                          e.clientY,
                          cSpan,
                          rSpan,
                          cfg.columns,
                          cfg.rowUnitPx,
                          cfg.gapPx,
                          cfg.paddingX,
                          cfg.paddingY,
                        );
                        onDropNewBrick(sec.id, payload.componentType, candidate, payload.customComponentId);
                      } catch {
                        // ignore invalid drop payload
                      }
                    }}
                    className="relative grid"
                    style={{
                      gridTemplateColumns: isMobileView
                        ? "repeat(1, minmax(0, 1fr))"
                        : `repeat(${cfg.columns}, minmax(0, 1fr))`,
                      gridAutoRows: isMobileView ? "auto" : `${cfg.rowUnitPx}px`,
                      gap: `${cfg.gapPx}px`,
                      padding: `${cfg.paddingY}px ${cfg.paddingX}px`,
                      minHeight: isMobileView
                        ? devicePreview
                          ? undefined
                          : "240px"
                        : `${rowCount * (cfg.rowUnitPx + cfg.gapPx)}px`,
                      backgroundColor: cfg.background || undefined,
                    }}
                  >
                    {/* Visual Grid Guides (background overlay) */}
                    {showGrid && !isMobileView && !devicePreview && (
                      <div
                        className="pointer-events-none absolute inset-0 grid"
                        style={{
                          gridTemplateColumns: `repeat(${cfg.columns}, minmax(0, 1fr))`,
                          gridAutoRows: `${cfg.rowUnitPx}px`,
                          gap: `${cfg.gapPx}px`,
                          padding: `${cfg.paddingY}px ${cfg.paddingX}px`,
                        }}
                      >
                        {Array.from({ length: cfg.columns * rowCount }).map((_, idx) => (
                          <div
                            key={idx}
                            className="rounded border border-dashed border-border/25 bg-muted/10"
                          />
                        ))}
                      </div>
                    )}

                    {/* Ghost Snap Highlight */}
                    {dragGhost && dragGhost.sectionId === sec.id && !isMobileView && (
                      <div
                        className={cn(
                          "pointer-events-none rounded-md border-2 transition-all z-40",
                          dragGhost.valid
                            ? "border-emerald-500 bg-emerald-500/15"
                            : "border-destructive bg-destructive/15",
                        )}
                        style={{
                          gridColumn: `${dragGhost.grid.colStart} / span ${dragGhost.grid.colSpan}`,
                          gridRow: `${dragGhost.grid.rowStart} / span ${dragGhost.grid.rowSpan}`,
                        }}
                      />
                    )}

                    {/* Live Resize Origin Placeholder & Snap Target Ghost */}
                    {resizePreview && resizePreview.sectionId === sec.id && !isMobileView && (
                      <>
                        <div
                          data-testid="resize-origin-placeholder"
                          className="pointer-events-none rounded-md border border-dashed border-muted-foreground/40 bg-muted/15"
                          style={{
                            gridColumn: `${resizePreview.startGrid.colStart} / span ${resizePreview.startGrid.colSpan}`,
                            gridRow: `${resizePreview.startGrid.rowStart} / span ${resizePreview.startGrid.rowSpan}`,
                          }}
                        />
                        <div
                          data-testid="resize-snap-ghost"
                          className={cn(
                            "pointer-events-none rounded-md border-2 z-40 transition-all duration-75",
                            resizePreview.valid
                              ? "border-emerald-500 bg-emerald-500/15"
                              : "border-destructive bg-destructive/15",
                          )}
                          style={{
                            gridColumn: `${resizePreview.snappedGrid.colStart} / span ${resizePreview.snappedGrid.colSpan}`,
                            gridRow: `${resizePreview.snappedGrid.rowStart} / span ${resizePreview.snappedGrid.rowSpan}`,
                          }}
                        />
                      </>
                    )}

                    {/* Placed Lego Bricks */}
                    {bindings.map((b) => {
                      if (b.visibilityRule?.studioHidden) return null;
                      const g = b.grid || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 };
                      const zIdx = resolveStackTierZIndex(b.stackTier, b.zOrder);
                      const isSelected = selectedBindingId === b.id;
                      const isResizingThis =
                        resizePreview?.sectionId === sec.id && resizePreview.bindingId === b.id;

                      return (
                        <div
                          key={b.id}
                          ref={(el) => {
                            if (el) brickRefs.current.set(b.id, el);
                            else brickRefs.current.delete(b.id);
                          }}
                          data-brick-id={b.id}
                          draggable={!resizePreview && !b.locked && !isMobileView && !devicePreview}
                          onDragStart={(e) => {
                            if (resizePreview || b.locked || isMobileView || devicePreview) {
                              e.preventDefault();
                              return;
                            }
                            e.stopPropagation();
                            setDraggingExisting({
                              sectionId: sec.id,
                              bindingId: b.id,
                              colSpan: g.colSpan,
                              rowSpan: g.rowSpan,
                            });
                          }}
                          onDragEnd={() => {
                            setDraggingExisting(null);
                            setDragGhost(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (suppressNextClickRef.current) return;
                            onSelectBinding(sec.id, b.id);
                          }}
                          onDoubleClick={(e) => {
                            if (b.interactionKind === "overlay") {
                              e.stopPropagation();
                              onOpenOverlay(sec.id, b.id);
                            }
                          }}
                          className={cn(
                            "group relative min-w-0 min-h-0 rounded-md",
                            isResizingThis ? "transition-none" : "transition-shadow",
                            !resizePreview &&
                              !b.locked &&
                              !isMobileView &&
                              !devicePreview &&
                              "cursor-grab active:cursor-grabbing",
                            isResizingThis
                              ? resizePreview.valid
                                ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-background shadow-xl"
                                : "ring-2 ring-destructive ring-offset-1 ring-offset-background shadow-xl"
                              : isSelected && !devicePreview
                                ? "ring-2 ring-primary ring-offset-1 ring-offset-background"
                                : isSelected && devicePreview
                                  ? "ring-1 ring-primary/70"
                                  : "hover:ring-1 hover:ring-primary/50",
                          )}
                          style={
                            isResizingThis
                              ? {
                                  position: "absolute",
                                  left: `${resizePreview.liveLeft}px`,
                                  top: `${resizePreview.liveTop}px`,
                                  width: `${resizePreview.liveWidth}px`,
                                  height: `${resizePreview.liveHeight}px`,
                                  zIndex: 55,
                                }
                              : {
                                  gridColumn: isMobileView
                                    ? "1 / -1"
                                    : `${g.colStart} / span ${g.colSpan}`,
                                  gridRow: isMobileView
                                    ? "auto"
                                    : `${g.rowStart} / span ${g.rowSpan}`,
                                  zIndex: isSelected ? Math.max(zIdx, 35) : zIdx > 0 ? zIdx : 1,
                                }
                          }
                        >
                          {/* Selection / Live Resize Coordinate Pill */}
                          {isResizingThis ? (
                            <div
                              data-testid="live-resize-hud"
                              className={cn(
                                "absolute -top-6 left-0 z-50 flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono shadow-sm pointer-events-none whitespace-nowrap",
                                resizePreview.valid
                                  ? "bg-emerald-600 text-white"
                                  : "bg-destructive text-destructive-foreground",
                              )}
                            >
                              <span>
                                ({resizePreview.snappedGrid.colStart},
                                {resizePreview.snappedGrid.rowStart}) ·{" "}
                                {resizePreview.snappedGrid.colSpan}×
                                {resizePreview.snappedGrid.rowSpan} ·{" "}
                                {Math.round(resizePreview.liveWidth)}×
                                {Math.round(resizePreview.liveHeight)}px
                              </span>
                              {!resizePreview.valid && (
                                <span className="font-semibold">· Overlap</span>
                              )}
                              <span className="opacity-85">· Esc cancel</span>
                            </div>
                          ) : (
                            isSelected &&
                            !devicePreview && (
                              <div className="absolute -top-6 left-0 z-50 flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[9px] font-mono shadow-sm pointer-events-none">
                                <span>
                                  ({g.colStart},{g.rowStart}) · {g.colSpan}x{g.rowSpan}
                                </span>
                                {b.locked && <Lock className="w-2.5 h-2.5" />}
                              </div>
                            )
                          )}

                          <StudioBrickRenderer
                            binding={b}
                            customComponents={customComponents}
                            motionReplayKey={motionReplayKey}
                            onOpenOverlay={(id) => onOpenOverlay(sec.id, id)}
                          />

                          {/* Lego Resize Handles (8-way edges & corners) */}
                          {(isSelected || isResizingThis) &&
                            !b.locked &&
                            !isMobileView &&
                            !devicePreview &&
                            RESIZE_HANDLES.map((handle) => {
                              const isActiveHandle =
                                isResizingThis && resizePreview.direction === handle.dir;
                              return (
                                <div
                                  key={handle.dir}
                                  data-resize-handle={handle.dir}
                                  onMouseDown={(e) => handleStartResize(e, sec, b, handle.dir)}
                                  className={cn(
                                    "absolute rounded-full border border-background z-50 shadow transition-transform",
                                    handle.className,
                                    isActiveHandle
                                      ? resizePreview.valid
                                        ? "bg-emerald-500 scale-110"
                                        : "bg-destructive scale-110"
                                      : "bg-primary hover:scale-110",
                                  )}
                                  title={handle.title}
                                />
                              );
                            })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Overlay Sub-Artboard Modal (for Dialog / Sheet / Popover / DropdownMenu) */}
        {overlaySection && overlayBinding && (
          <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-6">
            <div className="w-full max-w-lg rounded-xl border border-border bg-background text-foreground shadow-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b flex items-center justify-between bg-muted/40">
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    Overlay Sub-Artboard
                    <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                      {overlayBinding.componentType}
                    </Badge>
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Trigger stays in main Lego grid; content compiles to Radix Portal
                  </div>
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onCloseOverlay}>
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="p-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Trigger Button Text</Label>
                    <LocalInput
                      value={overlayBinding.overlayConfig?.triggerLabel || ""}
                      onChange={(e) =>
                        onUpdateBinding(overlaySection.id, overlayBinding.id, {
                          overlayConfig: {
                            ...overlayBinding.overlayConfig,
                            triggerLabel: e.target.value,
                          },
                        })
                      }
                      className="h-7 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Overlay Title</Label>
                    <LocalInput
                      value={overlayBinding.overlayConfig?.title || ""}
                      onChange={(e) =>
                        onUpdateBinding(overlaySection.id, overlayBinding.id, {
                          overlayConfig: {
                            ...overlayBinding.overlayConfig,
                            title: e.target.value,
                          },
                        })
                      }
                      className="h-7 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <Label className="text-[11px] font-semibold">Overlay Inner Elements</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2 text-[10px]"
                      onClick={() => {
                        const existing = overlayBinding.elements || [];
                        const nextEl: ComponentElementBinding = {
                          id: `ov-el-${Date.now()}`,
                          name: `Field${existing.length + 1}`,
                          elementType: "input",
                          label: `Input ${existing.length + 1}`,
                          grid: {
                            colStart: 1,
                            colSpan: 12,
                            rowStart: existing.length + 1,
                            rowSpan: 1,
                          },
                        };
                        onUpdateBinding(overlaySection.id, overlayBinding.id, {
                          elements: [...existing, nextEl],
                        });
                      }}
                    >
                      <Plus className="w-3 h-3 mr-1" />
                      Add Element
                    </Button>
                  </div>

                  <div className="space-y-1.5 max-h-52 overflow-auto">
                    {(overlayBinding.elements || []).map((el) => (
                      <div
                        key={el.id}
                        className="flex items-center gap-2 p-2 rounded border bg-muted/20"
                      >
                        <Select
                          value={el.elementType}
                          onValueChange={(value) => {
                            const updated = (overlayBinding.elements || []).map((item) =>
                              item.id === el.id
                                ? { ...item, elementType: value }
                                : item,
                            );
                            onUpdateBinding(overlaySection.id, overlayBinding.id, {
                              elements: updated,
                            });
                          }}
                        >
                          <SelectTrigger className="bg-background px-2 text-xs min-w-[84px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="input">Input</SelectItem>
                            <SelectItem value="button">Button</SelectItem>
                            <SelectItem value="text">Text</SelectItem>
                            <SelectItem value="switch">Switch</SelectItem>
                          </SelectContent>
                        </Select>
                        <LocalInput
                          value={el.label || el.name}
                          onChange={(e) => {
                            const updated = (overlayBinding.elements || []).map((item) =>
                              item.id === el.id
                                ? { ...item, label: e.target.value, name: e.target.value }
                                : item,
                            );
                            onUpdateBinding(overlaySection.id, overlayBinding.id, {
                              elements: updated,
                            });
                          }}
                          className="h-7 text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateBinding(overlaySection.id, overlayBinding.id, {
                              elements: (overlayBinding.elements || []).filter(
                                (item) => item.id !== el.id,
                              ),
                            });
                          }}
                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    {(overlayBinding.elements || []).length === 0 && (
                      <div className="text-xs text-muted-foreground text-center py-4 border border-dashed rounded">
                        No inner elements yet. Click &quot;Add Element&quot; to design this overlay.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
    </>
  );

  return (
    <div
      ref={stageRef}
      className="flex-1 min-w-0 h-full overflow-auto bg-muted/40 relative flex flex-col items-center p-6"
    >
      {devicePreview ? (
        <DevicePreviewFrame
          viewport={viewport}
          preset={resolvedPreset}
          landscape={deviceLandscape}
          scrollMode={scrollMode}
          showScrollbar={showScrollbar}
          zoom={deviceZoom}
          stageSize={stageSize}
          darkPreview={darkPreview}
          pageTitle={pageTitle}
          pageUrl={pageUrl}
          onReplayMotion={onReplayMotion}
        >
          {artboardBody}
        </DevicePreviewFrame>
      ) : (
        <div
          className={cn(
            "rounded-xl border border-border shadow-xl transition-all duration-200 flex flex-col min-h-[680px] overflow-hidden relative",
            darkPreview ? "dark bg-background text-foreground" : "bg-white text-zinc-900",
          )}
          style={{
            width: VIEWPORT_WIDTH_MAP[viewport],
            maxWidth: viewport === "desktop" ? "1280px" : VIEWPORT_WIDTH_MAP[viewport],
          }}
        >
          {artboardBody}
        </div>
      )}
    </div>
  );
}
