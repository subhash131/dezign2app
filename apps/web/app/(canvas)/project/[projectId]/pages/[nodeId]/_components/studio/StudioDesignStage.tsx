"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  StudioBreakpoint,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  findStudioNodeById,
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
import { StudioEditorOverlay } from "./StudioEditorOverlay";
import {
  HoveredOverlayTarget,
  useStudioOverlayMeasurements,
} from "./useStudioOverlayMeasurements";
import {
  NextjsSegmentItem,
  resolveNodeStudioRoot,
} from "./studioLayoutUtils";

export interface StudioDesignStageProps {
  activeTargetNode: BackendNode;
  segmentChain: NextjsSegmentItem[];
  studioRoot: StudioFrameNode;
  childPagesForLayout: BackendNode[];
  selectedNodeId: string | null;
  activeOverlayNodeId: string | null;
  viewport: StudioBreakpoint;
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
  showInlineSelection?: boolean;
  onReplayMotion?: () => void;
  onSelectTargetNode: (nodeId: string) => void;
  onSelectNode: (nodeId: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onInsertIntoFrame: (
    frameId: string,
    componentType: ComponentBindingType,
    index?: number,
    customComponentId?: string,
  ) => void;
  onMoveNode: (nodeId: string, targetFrameId: string, targetIndex?: number) => void;
  onOpenOverlay: (nodeId: string) => void;
  onCloseOverlay: () => void;
}

const CHILDREN_SLOT_NONE_VALUE = "__children_slot__";

const BREAKPOINT_WIDTH_PX: Record<StudioBreakpoint, number> = {
  desktop: 1280,
  tablet: 768,
  mobile: 390,
};

export function StudioDesignStage({
  activeTargetNode,
  segmentChain,
  studioRoot,
  childPagesForLayout,
  selectedNodeId,
  activeOverlayNodeId,
  viewport,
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
  showInlineSelection: showInlineSelectionProp,
  onReplayMotion,
  onSelectTargetNode,
  onSelectNode,
  onUpdateNode,
  onInsertIntoFrame,
  onMoveNode,
  onOpenOverlay,
  onCloseOverlay,
}: StudioDesignStageProps) {
  const [hoveredTarget, setHoveredTarget] = useState<HoveredOverlayTarget | null>(null);
  const [hoveredAncestorLayoutId, setHoveredAncestorLayoutId] = useState<string | null>(null);
  const [isolateActive, setIsolateActive] = useState(false);
  const [multiBreakpoint, setMultiBreakpoint] = useState(false);
  const [stageZoom, setStageZoom] = useState(1);
  const [previewChildPageId, setPreviewChildPageId] = useState<string>("");
  const [inlineSelectionToggle, setInlineSelectionToggle] = useState(false);

  const showInlineSelection = showInlineSelectionProp ?? inlineSelectionToggle;
  const hoveredNodeId = hoveredTarget?.nodeId ?? null;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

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

  const { selectedRects, hoveredRects, viewportBounds } =
    useStudioOverlayMeasurements({
      stageViewportRef: stageRef,
      artboardIds: activeArtboardIds,
      selectedNodeId,
      hoveredTarget,
      enabled: true,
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
      ],
    });

  const selectedStudioNode = useMemo(
    () => (selectedNodeId ? findStudioNodeById(studioRoot, selectedNodeId) : null),
    [studioRoot, selectedNodeId],
  );
  const hoveredStudioNode = useMemo(
    () => (hoveredNodeId ? findStudioNodeById(studioRoot, hoveredNodeId) : null),
    [studioRoot, hoveredNodeId],
  );

  const selectedOverlayInfo = useMemo(() => {
    if (!selectedStudioNode) return null;
    const effective = resolveNodeEffectiveLayout(selectedStudioNode, viewport);
    const kindLabel =
      selectedStudioNode.nodeType === "frame"
        ? effective.frameLayout?.display === "stack-h"
          ? "Stack H"
          : effective.frameLayout?.display === "grid"
            ? "Grid"
            : "Stack V"
        : selectedStudioNode.nodeType === "children-slot"
          ? "{children}"
          : selectedStudioNode.componentType;
    const wMode = effective.box.widthMode === "hug" ? "Fit" : effective.box.widthMode;
    const hMode = effective.box.heightMode === "hug" ? "Fit" : effective.box.heightMode;
    return {
      label: selectedStudioNode.label || selectedStudioNode.name,
      meta: `${kindLabel} (${wMode}×${hMode})`,
      locked: Boolean(selectedStudioNode.locked),
    };
  }, [selectedStudioNode, viewport]);

  const renderComposedBreakpoint = (bp: StudioBreakpoint, artboardId: string) => {
    const renderChainAt = (idx: number): React.ReactNode => {
      const seg = segmentChain[idx];
      if (!seg) return null;

      // Active target node (editable)
      if (seg.node?.id === activeTargetNode.id || idx === activeTargetIndexInChain) {
        return (
          <StudioNodeRenderer
            key={`${artboardId}-active-${studioRoot.id}`}
            node={studioRoot}
            viewport={bp}
            artboardId={artboardId}
            isRoot
            readOnly={false}
            devicePreview={devicePreview}
            showInlineSelection={showInlineSelection}
            selectedNodeId={selectedNodeId}
            hoveredNodeId={hoveredNodeId}
            customComponents={customComponents}
            motionReplayKey={motionReplayKey}
            renderChildrenSlot={
              previewChildRoot
                ? () => (
                    <div className="relative w-full h-full">
                      {!devicePreview && (
                        <div className="px-2.5 py-1 bg-indigo-500/15 border-b border-indigo-500/30 text-[10px] font-mono text-indigo-300 flex items-center justify-between">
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
                            className="text-indigo-200 hover:underline cursor-pointer"
                          >
                            Edit Page
                          </button>
                        </div>
                      )}
                      <StudioNodeRenderer
                        node={previewChildRoot}
                        viewport={bp}
                        artboardId={`${artboardId}-child`}
                        isRoot
                        readOnly
                        devicePreview={devicePreview}
                        showInlineSelection={false}
                        selectedNodeId={null}
                        hoveredNodeId={null}
                        customComponents={customComponents}
                        motionReplayKey={motionReplayKey}
                        onSelectNode={() => {}}
                        onHoverNode={() => {}}
                        onDoubleClickReadOnlyNode={() => {
                          if (previewChildPageNode) {
                            onSelectTargetNode(previewChildPageNode.id);
                          }
                        }}
                        onUpdateNode={() => {}}
                        onInsertIntoFrame={() => {}}
                        onMoveNode={() => {}}
                      />
                    </div>
                  )
                : undefined
            }
            onSelectNode={onSelectNode}
            onHoverNode={(nodeId, abId) => {
              setHoveredTarget(nodeId ? { nodeId, artboardId: abId } : null);
              if (nodeId) {
                setHoveredAncestorLayoutId(null);
              }
            }}
            onUpdateNode={onUpdateNode}
            onInsertIntoFrame={onInsertIntoFrame}
            onMoveNode={onMoveNode}
            onOpenOverlay={onOpenOverlay}
          />
        );
      }

      // Ancestor Layout node
      if (!seg.node) {
        return renderChainAt(idx + 1);
      }

      const ancestorNode = seg.node;
      const ancestorRoot = resolveNodeStudioRoot(ancestorNode);
      const isAncestorHovered = hoveredAncestorLayoutId === ancestorNode.id;
      return (
        <div
          key={`${artboardId}-ancestor-${ancestorNode.id}`}
          data-testid={`ancestor-layout-${ancestorNode.id}`}
          onMouseOver={(e) => {
            e.stopPropagation();
            setHoveredAncestorLayoutId(ancestorNode.id);
          }}
          onMouseLeave={() =>
            setHoveredAncestorLayoutId((prev) =>
              prev === ancestorNode.id ? null : prev,
            )
          }
          className={cn(
            "relative w-full transition-shadow",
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
            artboardId={`${artboardId}-ancestor-${ancestorNode.id}`}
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
                {renderChainAt(idx + 1)}
              </div>
            )}
            onSelectNode={() => {}}
            onHoverNode={() => {}}
            onDoubleClickReadOnlyNode={() => onSelectTargetNode(ancestorNode.id)}
            onUpdateNode={() => {}}
            onInsertIntoFrame={() => {}}
            onMoveNode={() => {}}
          />
        </div>
      );
    };

    const startIdx = isolateActive ? activeTargetIndexInChain : 0;
    return renderChainAt(startIdx);
  };

  const overlayNodeRaw = activeOverlayNodeId
    ? findStudioNodeById(studioRoot, activeOverlayNodeId)
    : null;
  const overlayNode: StudioComponentNode | null =
    overlayNodeRaw?.nodeType === "component" ? overlayNodeRaw : null;

  return (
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

          {showInlineSelectionProp === undefined && (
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

      {/* Stage Viewport + Viewport-Aligned Read-Only Editor Overlay */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        <div
          ref={stageRef}
          data-testid="studio-stage-viewport"
          onClick={() => onSelectNode(studioRoot.id)}
          className="flex-1 min-h-0 overflow-auto relative p-6 flex flex-col items-center"
        >
          {devicePreview ? (
            <div data-studio-artboard="device" className="shrink-0">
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
                <div className="flex-1 flex flex-col min-h-full">
                  {renderComposedBreakpoint(viewport, "device")}
                </div>
              </DevicePreviewFrame>
            </div>
          ) : multiBreakpoint ? (
            <div
              className="flex items-start gap-8 origin-top-left transition-transform"
              style={{ transform: `scale(${stageZoom})` }}
            >
              {(["desktop", "tablet", "mobile"] as const).map((bp) => {
                const abId = `multi-${bp}`;
                return (
                  <div key={bp} data-studio-artboard={abId} className="flex flex-col gap-1.5 shrink-0">
                    <div className="flex items-center justify-between px-0.5 text-[11px] font-mono">
                      <span className="text-violet-400 font-semibold capitalize">
                        {bp}
                      </span>
                      <span className="text-zinc-500">{BREAKPOINT_WIDTH_PX[bp]}px</span>
                    </div>
                    <div
                      className={cn(
                        "rounded-xl border border-white/10 shadow-2xl overflow-visible flex flex-col min-h-[680px]",
                        darkPreview ? "dark bg-background text-foreground" : "bg-white text-zinc-900",
                      )}
                      style={{ width: `${BREAKPOINT_WIDTH_PX[bp]}px` }}
                    >
                      {renderComposedBreakpoint(bp, abId)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              data-studio-artboard={`single-${viewport}`}
              className="origin-top transition-transform flex flex-col gap-1.5"
              style={{
                transform: `scale(${stageZoom})`,
                width: viewport === "desktop" ? "100%" : `${BREAKPOINT_WIDTH_PX[viewport]}px`,
                maxWidth:
                  viewport === "desktop" ? "1280px" : `${BREAKPOINT_WIDTH_PX[viewport]}px`,
              }}
            >
              <div
                className={cn(
                  "w-full rounded-xl border border-white/10 shadow-2xl overflow-visible flex flex-col min-h-[680px] relative",
                  darkPreview ? "dark bg-background text-foreground" : "bg-white text-zinc-900",
                )}
              >
                {renderComposedBreakpoint(viewport, `single-${viewport}`)}
              </div>
            </div>
          )}
        </div>

        {/* Viewport-Aligned Read-Only Editor Overlay */}
        <StudioEditorOverlay
          selectedRects={selectedRects}
          hoveredRects={hoveredRects}
          viewportBounds={viewportBounds}
          selectedLabel={selectedOverlayInfo?.label}
          selectedMeta={selectedOverlayInfo?.meta}
          selectedLocked={selectedOverlayInfo?.locked}
          hoveredLabel={hoveredStudioNode ? hoveredStudioNode.label || hoveredStudioNode.name : null}
          visible={!overlayNode}
        />

        {/* Overlay Sub-Artboard Modal */}
        {overlayNode && (
          <div
            className="absolute inset-0 z-[10050] bg-black/60 backdrop-blur-xs flex items-center justify-center p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-lg rounded-xl border border-border bg-background text-foreground shadow-2xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b flex items-center justify-between bg-muted/40">
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    Overlay Sub-Artboard
                    <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                      {overlayNode.componentType}
                    </Badge>
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Trigger stays in Stack flow; content compiles to Radix Portal
                  </div>
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onCloseOverlay}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <div className="p-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Trigger Label</Label>
                    <Input
                      value={overlayNode.overlayConfig?.triggerLabel || ""}
                      onChange={(e) =>
                        onUpdateNode(overlayNode.id, {
                          overlayConfig: {
                            ...overlayNode.overlayConfig,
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
                      value={overlayNode.overlayConfig?.title || ""}
                      onChange={(e) =>
                        onUpdateNode(overlayNode.id, {
                          overlayConfig: {
                            ...overlayNode.overlayConfig,
                            title: e.target.value,
                          },
                        })
                      }
                      className="h-7 text-xs"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Overlay Description</Label>
                  <Input
                    value={overlayNode.overlayConfig?.description || ""}
                    onChange={(e) =>
                      onUpdateNode(overlayNode.id, {
                        overlayConfig: {
                          ...overlayNode.overlayConfig,
                          description: e.target.value,
                        },
                      })
                    }
                    className="h-7 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
