"use client";

import React from "react";
import { Lock, Zap } from "lucide-react";
import type { MeasuredOverlayRect } from "./useStudioOverlayMeasurements";
import type {
  ActiveLiveBoxOverride,
  StudioDropTarget,
  StudioResizeDirection,
} from "./studioInteractions";
import type { NodeHeaderMappingChip } from "./studioDataMappingUtils";

export interface StudioEditorOverlayProps {
  selectedRects: MeasuredOverlayRect[];
  hoveredRects: MeasuredOverlayRect[];
  viewportBounds: { width: number; height: number } | null;
  selectedLabel?: string | null;
  selectedMeta?: string | null;
  selectedMappings?: NodeHeaderMappingChip[];
  selectedLocked?: boolean;
  selectedShowInteraction?: boolean;
  onClickInteraction?: (rect: MeasuredOverlayRect) => void;
  onOpenNodeMappings?: (nodeId: string) => void;
  canResize?: boolean;
  activeLiveBox?: ActiveLiveBoxOverride | null;
  dropTarget?: StudioDropTarget | null;
  hoveredLabel?: string | null;
  hoveredMappings?: NodeHeaderMappingChip[];
  hoverProminent?: boolean;
  hoverTone?: "violet" | "emerald";
  visible?: boolean;
  onStartResize?: (
    e: React.MouseEvent,
    rect: MeasuredOverlayRect,
    direction: StudioResizeDirection,
  ) => void;
  onResetSizeAxis?: (
    e: React.MouseEvent,
    rect: MeasuredOverlayRect,
    axis: "x" | "y",
  ) => void;
}

const OVERLAY_RESIZE_HANDLES: Array<{
  dir: StudioResizeDirection;
  title: string;
  hitClassName: string;
  visualClassName: string;
  axis?: "x" | "y";
}> = [
  {
    dir: "n",
    axis: "y",
    title: "Drag to resize height · Double-click to Fit",
    hitClassName:
      "-top-1.5 left-1/2 -translate-x-1/2 h-3 w-7 flex items-center justify-center cursor-ns-resize",
    visualClassName: "h-1 w-4 rounded-full bg-violet-500 shadow-sm",
  },
  {
    dir: "s",
    axis: "y",
    title: "Drag to resize height · Double-click to Fit",
    hitClassName:
      "-bottom-1.5 left-1/2 -translate-x-1/2 h-3 w-7 flex items-center justify-center cursor-ns-resize",
    visualClassName: "h-1 w-4 rounded-full bg-violet-500 shadow-sm",
  },
  {
    dir: "w",
    axis: "x",
    title: "Drag to resize width · Double-click to Fill",
    hitClassName:
      "top-1/2 -left-1.5 -translate-y-1/2 w-3 h-7 flex items-center justify-center cursor-ew-resize",
    visualClassName: "w-1 h-4 rounded-full bg-violet-500 shadow-sm",
  },
  {
    dir: "e",
    axis: "x",
    title: "Drag to resize width · Double-click to Fill",
    hitClassName:
      "top-1/2 -right-1.5 -translate-y-1/2 w-3 h-7 flex items-center justify-center cursor-ew-resize",
    visualClassName: "w-1 h-4 rounded-full bg-violet-500 shadow-sm",
  },
  {
    dir: "nw",
    title: "Drag corner to resize W×H",
    hitClassName:
      "-top-2 -left-2 w-4 h-4 flex items-center justify-center cursor-nwse-resize",
    visualClassName:
      "w-2.5 h-2.5 rounded-full bg-white border-2 border-violet-500 shadow-sm",
  },
  {
    dir: "ne",
    title: "Drag corner to resize W×H",
    hitClassName:
      "-top-2 -right-2 w-4 h-4 flex items-center justify-center cursor-nesw-resize",
    visualClassName:
      "w-2.5 h-2.5 rounded-full bg-white border-2 border-violet-500 shadow-sm",
  },
  {
    dir: "sw",
    title: "Drag corner to resize W×H",
    hitClassName:
      "-bottom-2 -left-2 w-4 h-4 flex items-center justify-center cursor-nesw-resize",
    visualClassName:
      "w-2.5 h-2.5 rounded-full bg-white border-2 border-violet-500 shadow-sm",
  },
  {
    dir: "se",
    title: "Drag corner to resize W×H",
    hitClassName:
      "-bottom-2 -right-2 w-4 h-4 flex items-center justify-center cursor-nwse-resize",
    visualClassName:
      "w-2.5 h-2.5 rounded-full bg-white border-2 border-violet-500 shadow-sm",
  },
];

/**
 * Viewport-aligned Editor Overlay rendered as a sibling of the scrollable stage
 * container. Draws screen-space hover/selection outlines, drag-and-drop insertion
 * indicators, and crisp zoom-independent resize handles.
 */
export function StudioEditorOverlay({
  selectedRects,
  hoveredRects,
  viewportBounds,
  selectedLabel,
  selectedMeta,
  selectedMappings = [],
  selectedLocked = false,
  selectedShowInteraction = false,
  onClickInteraction,
  onOpenNodeMappings,
  canResize = false,
  activeLiveBox = null,
  dropTarget = null,
  hoveredLabel,
  hoveredMappings = [],
  hoverProminent = false,
  hoverTone = "violet",
  visible = true,
  onStartResize,
  onResetSizeAxis,
}: StudioEditorOverlayProps) {
  const [expandedMappingsNodeId, setExpandedMappingsNodeId] = React.useState<string | null>(null);
  const selectedKey = selectedRects[0]?.nodeId ?? null;
  React.useEffect(() => {
    setExpandedMappingsNodeId(null);
  }, [selectedKey]);

  if (!visible) return null;

  const renderMappingChips = (
    chips: NodeHeaderMappingChip[],
    options: { interactive: boolean; nodeId: string; tone?: "violet" | "emerald" },
  ) => {
    if (chips.length === 0) return null;
    const visibleChips = chips.slice(0, 2);
    const hiddenChips = chips.slice(2);
    const isExpanded = options.interactive && expandedMappingsNodeId === options.nodeId;
    const chipToneClass =
      options.tone === "emerald"
        ? "bg-emerald-950/50 border-emerald-300/40 text-emerald-50"
        : "bg-black/25 border-white/25 text-white/95";

    return (
      <span className="inline-flex items-center gap-1 ml-0.5 relative">
        {visibleChips.map((chip) => (
          <span
            key={chip.key}
            className={`px-1 py-0 rounded border text-[8px] font-mono leading-tight ${chipToneClass}`}
          >
            {chip.propName}→{chip.targetName}
          </span>
        ))}
        {hiddenChips.length > 0 && (
          options.interactive ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedMappingsNodeId((prev) =>
                  prev === options.nodeId ? null : options.nodeId,
                );
              }}
              title={hiddenChips.map((c) => `${c.propName} → ${c.targetName}`).join("\n")}
              className="pointer-events-auto px-1 py-0 rounded border border-white/35 bg-white/15 hover:bg-white/25 text-[8px] font-mono leading-tight cursor-pointer transition-colors"
            >
              +{hiddenChips.length} more
            </button>
          ) : (
            <span
              className={`px-1 py-0 rounded border text-[8px] font-mono leading-tight ${chipToneClass}`}
            >
              +{hiddenChips.length} more
            </span>
          )
        )}
        {isExpanded && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute top-full left-0 mt-1 z-[10040] min-w-[170px] rounded-md border border-border bg-popover text-popover-foreground p-1.5 shadow-lg space-y-1 text-[10px]"
          >
            <div className="text-[9px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
              Mappings ({chips.length})
            </div>
            {chips.map((c) => (
              <div
                key={c.key}
                className="flex items-center justify-between gap-2 px-1 py-0.5 rounded bg-muted/50 font-mono"
              >
                <span className="text-muted-foreground">{c.propName}</span>
                <span className="text-foreground truncate">→ {c.targetName}</span>
              </div>
            ))}
            {onOpenNodeMappings && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedMappingsNodeId(null);
                  onOpenNodeMappings(options.nodeId);
                }}
                className="w-full text-left px-1 py-0.5 rounded text-[9px] font-sans font-medium text-violet-500 hover:bg-violet-500/10 cursor-pointer"
              >
                Open Inspector Data →
              </button>
            )}
          </div>
        )}
      </span>
    );
  };

  const containerStyle: React.CSSProperties | undefined = viewportBounds
    ? {
        width: `${viewportBounds.width}px`,
        height: `${viewportBounds.height}px`,
      }
    : undefined;

  return (
    <div
      data-testid="studio-editor-overlay"
      aria-hidden="true"
      style={containerStyle}
      className={
        viewportBounds
          ? "pointer-events-none absolute top-0 left-0 overflow-hidden z-[10020] select-none"
          : "pointer-events-none absolute inset-0 overflow-hidden z-[10020] select-none"
      }
    >
      {/* Active Drag-and-Drop Frame Highlight */}
      {dropTarget?.highlightFrame && dropTarget.frameRect && (
        <div
          data-testid="overlay-drop-frame"
          style={{
            transform: `translate3d(${dropTarget.frameRect.x}px, ${dropTarget.frameRect.y}px, 0)`,
            width: `${dropTarget.frameRect.width}px`,
            height: `${dropTarget.frameRect.height}px`,
          }}
          className="absolute top-0 left-0 border-2 border-dashed border-emerald-400 bg-emerald-500/10 rounded-md"
        />
      )}

      {/* Active Drag-and-Drop Insertion Line */}
      {dropTarget?.indicatorLine && (
        <div
          data-testid="overlay-drop-indicator"
          style={{
            transform: `translate3d(${dropTarget.indicatorLine.x}px, ${dropTarget.indicatorLine.y}px, 0)`,
            width: `${dropTarget.indicatorLine.width}px`,
            height: `${dropTarget.indicatorLine.height}px`,
          }}
          className="absolute top-0 left-0 rounded-full bg-violet-500 shadow-[0_0_8px_rgba(139,92,246,0.75)]"
        >
          <div
            className={
              dropTarget.indicatorLine.orientation === "horizontal"
                ? "absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-violet-400 border border-white"
                : "absolute left-1/2 -top-1 -translate-x-1/2 w-2 h-2 rounded-full bg-violet-400 border border-white"
            }
          />
          <div
            className={
              dropTarget.indicatorLine.orientation === "horizontal"
                ? "absolute -right-1 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-violet-400 border border-white"
                : "absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 rounded-full bg-violet-400 border border-white"
            }
          />
        </div>
      )}

      {/* Hover Outlines */}
      {hoveredRects.map((rect) => (
        <div
          key={`hover-${rect.key}`}
          data-testid={`overlay-hover-${rect.artboardId}-${rect.nodeId}`}
          style={{
            transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
          className={
            hoverProminent
              ? hoverTone === "emerald"
                ? "absolute top-0 left-0 border-2 border-emerald-500 bg-emerald-500/15 shadow-[0_0_0_1px_rgba(16,185,129,0.45),0_0_16px_rgba(16,185,129,0.35)] transition-[transform,width,height] duration-75"
                : "absolute top-0 left-0 border-2 border-violet-500 bg-violet-500/10 shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_0_14px_rgba(139,92,246,0.3)] transition-[transform,width,height] duration-75"
              : "absolute top-0 left-0 border border-violet-400/80 bg-violet-500/5"
          }
        >
          {hoveredLabel && rect.width >= 36 && (
            <div
              className={
                hoverProminent
                  ? hoverTone === "emerald"
                    ? "absolute left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-mono whitespace-nowrap shadow-sm"
                    : "absolute left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-mono whitespace-nowrap shadow-sm"
                  : "absolute left-0 flex items-center gap-1 px-1 py-0.5 rounded bg-violet-500/90 text-white text-[9px] font-mono whitespace-nowrap shadow-sm"
              }
              style={{
                top: rect.y < 20 ? 2 : -18,
              }}
            >
              <span>{hoveredLabel}</span>
              {renderMappingChips(hoveredMappings, {
                interactive: false,
                nodeId: rect.nodeId,
                tone: hoverProminent ? hoverTone : "violet",
              })}
            </div>
          )}
        </div>
      ))}

      {/* Selection Outlines & Resize Handles */}
      {selectedRects.map((rect, idx) => {
        const placePillInside = rect.y < 24;
        const showHandles =
          canResize &&
          !selectedLocked &&
          Boolean(onStartResize) &&
          rect.width >= 12 &&
          rect.height >= 12;
        const isLiveTarget =
          activeLiveBox &&
          activeLiveBox.nodeId === rect.nodeId &&
          activeLiveBox.artboardId === rect.artboardId;

        const liveHudText = isLiveTarget
          ? activeLiveBox.mode === "resize"
            ? `${activeLiveBox.width ?? Math.round(rect.width)} × ${activeLiveBox.height ?? Math.round(rect.height)}`
            : `X:${activeLiveBox.left ?? 0} Y:${activeLiveBox.top ?? 0}`
          : null;

        return (
          <div
            key={`select-${rect.key}`}
            data-testid={`overlay-selection-${rect.artboardId}-${rect.nodeId}`}
            style={{
              transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }}
            className="absolute top-0 left-0 border-2 border-violet-500 shadow-[0_0_0_1px_rgba(139,92,246,0.2)]"
          >
            {(selectedLabel || selectedMeta) && idx === 0 && !liveHudText && (
              <div
                className="absolute left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-mono shadow-sm whitespace-nowrap"
                style={{
                  top: placePillInside ? 2 : -20,
                }}
              >
                <span>
                  {selectedLabel}
                  {selectedMeta ? ` · ${selectedMeta}` : ""}
                </span>
                {renderMappingChips(selectedMappings, {
                  interactive: true,
                  nodeId: rect.nodeId,
                  tone: "violet",
                })}
                {selectedLocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
              </div>
            )}

            {liveHudText && (
              <div
                data-testid="studio-live-hud"
                className="absolute left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[10px] font-mono font-semibold shadow-md whitespace-nowrap"
                style={{
                  top: rect.y < 24 ? rect.height + 6 : -22,
                }}
              >
                {liveHudText}
              </div>
            )}

            {selectedShowInteraction && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClickInteraction?.(rect);
                }}
                title="Interaction / Link / Motion"
                className="pointer-events-auto absolute -top-2.5 right-2 z-[10035] w-5 h-5 rounded-full bg-background border border-violet-500 text-violet-400 shadow flex items-center justify-center hover:bg-violet-600 hover:text-white transition-colors cursor-pointer"
              >
                <Zap className="w-2.5 h-2.5" />
              </button>
            )}

            {showHandles &&
              OVERLAY_RESIZE_HANDLES.map((handle) => {
                // Hide edge mid-handles on tiny elements so corners stay clickable
                if (
                  (handle.dir === "n" || handle.dir === "s") &&
                  rect.width < 28
                ) {
                  return null;
                }
                if (
                  (handle.dir === "e" || handle.dir === "w") &&
                  rect.height < 28
                ) {
                  return null;
                }
                return (
                  <div
                    key={handle.dir}
                    data-resize-handle={handle.dir}
                    data-resize-artboard={rect.artboardId}
                    title={handle.title}
                    onMouseDown={(e) => onStartResize?.(e, rect, handle.dir)}
                    onDoubleClick={(e) => {
                      if (handle.axis && onResetSizeAxis) {
                        onResetSizeAxis(e, rect, handle.axis);
                      }
                    }}
                    className={`pointer-events-auto absolute z-[10030] ${handle.hitClassName}`}
                  >
                    <div className={handle.visualClassName} />
                  </div>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}
