"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@workspace/ui/lib/utils";
import { MIN_CENTER_STAGE_WIDTH } from "./constants";

export interface ResizableStudioSidebarProps {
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
export function ResizableStudioSidebar({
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
