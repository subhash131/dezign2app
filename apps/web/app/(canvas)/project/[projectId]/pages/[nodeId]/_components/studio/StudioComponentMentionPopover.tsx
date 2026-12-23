"use client";

import React, { useEffect, useRef } from "react";
import {
  Box,
  Columns,
  Frame,
  LayoutGrid,
  LayoutTemplate,
  Rows,
} from "lucide-react";
import type { StudioMentionItem } from "./studioMentionUtils";

export interface StudioComponentMentionPopoverProps {
  items: StudioMentionItem[];
  filterQuery: string;
  activeIndex: number;
  onHoverIndex: (index: number) => void;
  onHoverNode?: (nodeId: string | null) => void;
  onSelectItem: (item: StudioMentionItem) => void;
}

function getStudioMentionIcon(item: StudioMentionItem) {
  if (item.kind === "children-slot") {
    return <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
  }
  if (item.kind === "frame") {
    if (item.display === "stack-h") {
      return <Columns className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    }
    if (item.display === "grid") {
      return <LayoutGrid className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    }
    if (item.display === "free") {
      return <Frame className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
    }
    return <Rows className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
  }
  return <Box className="w-3.5 h-3.5 text-muted-foreground shrink-0" />;
}

export function StudioComponentMentionPopover({
  items,
  filterQuery,
  activeIndex,
  onHoverIndex,
  onHoverNode,
  onSelectItem,
}: StudioComponentMentionPopoverProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(
      `[data-studio-mention-idx="${activeIndex}"]`,
    );
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, items.length]);

  return (
    <div
      role="listbox"
      aria-label="Mention Studio component"
      data-testid="studio-mention-popover"
      onMouseLeave={() => onHoverNode?.(null)}
      className="absolute bottom-full left-0 right-0 mb-1.5 z-50 rounded-xl border border-sidebar-border bg-popover text-popover-foreground shadow-lg overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-sidebar-border/70 bg-sidebar-accent/40 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-sidebar-foreground">
            Studio Components
          </span>
          <span className="px-1.5 py-0 rounded bg-sidebar border border-sidebar-border/70 text-[10px] text-muted-foreground tabular-nums">
            {items.length}
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground hidden sm:inline shrink-0">
          ↑↓ highlight · Enter select
        </span>
      </div>

      {/* Options */}
      <div ref={listRef} className="max-h-56 overflow-y-auto p-1 space-y-0.5">
        {items.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
            {filterQuery
              ? `No components match "@${filterQuery}"`
              : "No components on this page yet"}
          </div>
        ) : (
          items.map((item, idx) => {
            const isActive = idx === activeIndex;
            const parentPath = item.pathLabel.includes(" / ")
              ? item.pathLabel.slice(0, item.pathLabel.lastIndexOf(" / "))
              : "";
            return (
              <button
                key={item.nodeId}
                type="button"
                role="option"
                aria-selected={isActive}
                data-studio-mention-idx={idx}
                data-studio-mention-node-id={item.nodeId}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => {
                  onHoverIndex(idx);
                  onHoverNode?.(item.nodeId);
                }}
                onClick={() => onSelectItem(item)}
                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                  isActive
                    ? "bg-violet-500/15 text-sidebar-foreground ring-1 ring-inset ring-violet-500/40"
                    : "text-sidebar-foreground/90 hover:bg-violet-500/10"
                }`}
                style={{
                  paddingLeft: `${Math.min(item.depth, 4) * 10 + 8}px`,
                }}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {getStudioMentionIcon(item)}
                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium truncate">{item.label}</span>
                      <span className="px-1 py-0 rounded bg-sidebar/80 border border-sidebar-border/70 text-[9px] text-muted-foreground shrink-0 font-mono">
                        {item.typeLabel}
                      </span>
                    </div>
                    {parentPath && (
                      <span className="text-[10px] text-muted-foreground truncate">
                        {parentPath}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[10px] text-violet-400/90 font-mono shrink-0">
                  @{item.slug}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
