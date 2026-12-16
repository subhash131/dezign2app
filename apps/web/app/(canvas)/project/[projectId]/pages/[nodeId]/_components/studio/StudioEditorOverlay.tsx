"use client";

import React from "react";
import { Lock } from "lucide-react";
import type { MeasuredOverlayRect } from "./useStudioOverlayMeasurements";

export interface StudioEditorOverlayProps {
  selectedRects: MeasuredOverlayRect[];
  hoveredRects: MeasuredOverlayRect[];
  viewportBounds: { width: number; height: number } | null;
  selectedLabel?: string | null;
  selectedMeta?: string | null;
  selectedLocked?: boolean;
  hoveredLabel?: string | null;
  visible?: boolean;
}

/**
 * Viewport-aligned read-only Editor Overlay rendered as a sibling of the scrollable
 * stage container. Draws screen-space hover and selection outlines independent of
 * artboard zoom and nested overflow:hidden containers.
 */
export function StudioEditorOverlay({
  selectedRects,
  hoveredRects,
  viewportBounds,
  selectedLabel,
  selectedMeta,
  selectedLocked = false,
  hoveredLabel,
  visible = true,
}: StudioEditorOverlayProps) {
  if (!visible) return null;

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
          className="absolute top-0 left-0 border border-violet-400/80 bg-violet-500/5"
        >
          {hoveredLabel && rect.width >= 36 && (
            <div
              className="absolute left-0 px-1 py-0.5 rounded bg-violet-500/90 text-white text-[9px] font-mono whitespace-nowrap shadow-sm"
              style={{
                top: rect.y < 20 ? 2 : -18,
              }}
            >
              {hoveredLabel}
            </div>
          )}
        </div>
      ))}

      {/* Selection Outlines */}
      {selectedRects.map((rect, idx) => {
        const placePillInside = rect.y < 24;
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
            {(selectedLabel || selectedMeta) && idx === 0 && (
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
                {selectedLocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
