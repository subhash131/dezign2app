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
  DevicePreviewFrame,
  DeviceScrollMode,
  DeviceZoomMode,
  StudioDevicePreset,
  getDevicePresetById,
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
} from "./DevicePreviewFrame";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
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
  const isLayoutPage = Boolean(pageNode.data?.isLayout);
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
  const boardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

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

  // Resolve layout shell topbar / sidebar from connected layoutNode
  const layoutSections: PageSection[] = layoutNode?.data?.sections || [];
  const layoutTopbar = layoutSections
    .flatMap((s) => s.componentBindings || [])
    .find((cb) => cb.componentType === "topbar");
  const layoutSidebar = layoutSections
    .flatMap((s) => s.componentBindings || [])
    .find((cb) => cb.componentType === "sidebar");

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
    axis: "x" | "y" | "xy",
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (binding.locked) return;
    const boardEl = boardRefs.current.get(section.id);
    if (!boardEl) return;

    const cfg = resolveSectionGridConfig(section.gridConfig);
    const startGrid = binding.grid || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 };
    const startX = e.clientX;
    const startY = e.clientY;
    const rect = boardEl.getBoundingClientRect();
    const innerWidth = Math.max(1, rect.width - cfg.paddingX * 2);
    const colStep = (innerWidth - cfg.gapPx * (cfg.columns - 1)) / cfg.columns + cfg.gapPx;
    const rowStep = cfg.rowUnitPx + cfg.gapPx;

    const onMouseMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      const deltaCols = axis === "x" || axis === "xy" ? Math.round(dx / colStep) : 0;
      const deltaRows = axis === "y" || axis === "xy" ? Math.round(dy / rowStep) : 0;

      const candidate = clampGridPlacement(
        {
          ...startGrid,
          colSpan: Math.max(1, Math.min(cfg.columns - startGrid.colStart + 1, startGrid.colSpan + deltaCols)),
          rowSpan: Math.max(1, startGrid.rowSpan + deltaRows),
        },
        cfg.columns,
      );

      if (
        canPlaceAt(
          section.componentBindings || [],
          candidate,
          binding.id,
          cfg.columns,
          cfg.allowOverlap,
        )
      ) {
        onMoveResizeBrick(section.id, binding.id, candidate);
      }
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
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
        <div className="px-4 py-2.5 border-b border-border/60 bg-muted/30 flex items-center justify-between opacity-85 select-none shrink-0">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <PanelTop className="w-4 h-4 text-indigo-400" />
            <span>{layoutTopbar.propMappings?.topbarTitle || "App Header"}</span>
            {!devicePreview && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0">
                Layout Shell
              </Badge>
            )}
          </div>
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
      )}

      <div className="flex flex-1 min-h-0">
        {/* Connected Zone Layout Shell Sidebar (Locked Chrome) */}
        {!isLayoutPage && layoutNode && layoutSidebar && !isCompactMobile && (
          <div className="w-48 shrink-0 border-r border-border/60 bg-muted/20 p-3 flex flex-col justify-between opacity-85 select-none">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <PanelLeft className="w-3.5 h-3.5 text-indigo-400" />
                <span className="truncate">
                  {layoutSidebar.propMappings?.sidebarTitle || "Navigation"}
                </span>
              </div>
              <div className="space-y-1 pt-2">
                {(layoutSidebar.propMappings?.sidebarStaticItems || []).slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="px-2 py-1 rounded text-[11px] text-muted-foreground bg-background/40 truncate"
                  >
                    {item.name}
                  </div>
                ))}
              </div>
            </div>
            {!devicePreview && onJumpToLayout && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 text-[10px] w-full"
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
          {sections.map((sec) => {
            const isChildrenPlaceholder =
              isLayoutPage && sec.name.toLowerCase().includes("children");
            const cfg = resolveSectionGridConfig(sec.gridConfig);
            const bindings = sec.componentBindings || [];
            const rowCount = devicePreview
              ? Math.max(1, computeBoardRowCount(bindings, 1))
              : Math.max(cfg.minRows, computeBoardRowCount(bindings, cfg.minRows) + 2);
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
                onClick={() => onSelectSection(sec.id)}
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

                    {/* Placed Lego Bricks */}
                    {bindings.map((b) => {
                      if (b.visibilityRule?.studioHidden) return null;
                      const g = b.grid || { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 };
                      const zIdx = resolveStackTierZIndex(b.stackTier, b.zOrder);
                      const isSelected = selectedBindingId === b.id;

                      return (
                        <div
                          key={b.id}
                          draggable={!b.locked && !isMobileView && !devicePreview}
                          onDragStart={(e) => {
                            if (b.locked || isMobileView || devicePreview) {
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
                            onSelectBinding(sec.id, b.id);
                          }}
                          onDoubleClick={(e) => {
                            if (b.interactionKind === "overlay") {
                              e.stopPropagation();
                              onOpenOverlay(sec.id, b.id);
                            }
                          }}
                          className={cn(
                            "group relative rounded-md transition-shadow",
                            !b.locked && !isMobileView && !devicePreview && "cursor-grab active:cursor-grabbing",
                            isSelected && !devicePreview
                              ? "ring-2 ring-primary ring-offset-1 ring-offset-background"
                              : isSelected && devicePreview
                                ? "ring-1 ring-primary/70"
                                : "hover:ring-1 hover:ring-primary/50",
                          )}
                          style={{
                            gridColumn: isMobileView
                              ? "1 / -1"
                              : `${g.colStart} / span ${g.colSpan}`,
                            gridRow: isMobileView
                              ? "auto"
                              : `${g.rowStart} / span ${g.rowSpan}`,
                            zIndex: isSelected ? Math.max(zIdx, 35) : zIdx > 0 ? zIdx : 1,
                          }}
                        >
                          {/* Selection Coordinate Pill */}
                          {isSelected && !devicePreview && (
                            <div className="absolute -top-5 left-0 z-50 flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[9px] font-mono shadow-sm pointer-events-none">
                              <span>
                                ({g.colStart},{g.rowStart}) · {g.colSpan}x{g.rowSpan}
                              </span>
                              {b.locked && <Lock className="w-2.5 h-2.5" />}
                            </div>
                          )}

                          <StudioBrickRenderer
                            binding={b}
                            customComponents={customComponents}
                            motionReplayKey={motionReplayKey}
                            onOpenOverlay={(id) => onOpenOverlay(sec.id, id)}
                          />

                          {/* Lego Resize Handles (Right, Bottom, Bottom-Right) */}
                          {isSelected && !b.locked && !isMobileView && !devicePreview && (
                            <>
                              <div
                                onMouseDown={(e) => handleStartResize(e, sec, b, "x")}
                                className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2.5 h-6 rounded-full bg-primary border border-background cursor-ew-resize z-50 shadow"
                                title="Resize columns"
                              />
                              <div
                                onMouseDown={(e) => handleStartResize(e, sec, b, "y")}
                                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2.5 w-6 rounded-full bg-primary border border-background cursor-ns-resize z-50 shadow"
                                title="Resize rows"
                              />
                              <div
                                onMouseDown={(e) => handleStartResize(e, sec, b, "xy")}
                                className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-primary border-2 border-background cursor-nwse-resize z-50 shadow"
                                title="Resize width & height"
                              />
                            </>
                          )}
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
                    <Input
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
                    <Input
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
                        <select
                          value={el.elementType}
                          onChange={(e) => {
                            const updated = (overlayBinding.elements || []).map((item) =>
                              item.id === el.id
                                ? { ...item, elementType: e.target.value }
                                : item,
                            );
                            onUpdateBinding(overlaySection.id, overlayBinding.id, {
                              elements: updated,
                            });
                          }}
                          className="h-7 rounded border bg-background px-1.5 text-xs"
                        >
                          <option value="input">Input</option>
                          <option value="button">Button</option>
                          <option value="text">Text</option>
                          <option value="switch">Switch</option>
                        </select>
                        <Input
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
