"use client";

import React from "react";
import {
  isSectionContainerFrame,
  type StudioBreakpoint,
  type StudioFrameLayout,
  type StudioNode,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import {
  ArrowLeft,
  Box,
  Copy,
  Database,
  LayoutTemplate,
  Palette,
  RotateCcw,
  Trash2,
  Zap,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

export type InspectorTab = "style" | "data" | "motion";

interface InspectorHeaderProps {
  selectedNode: StudioNode;
  parentOwner: StudioNode | null;
  isRootNode: boolean;
  viewport: StudioBreakpoint;
  effectiveFrameLayout?: StudioFrameLayout;
  hasOverrideOnViewport: boolean;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onSelectNode?: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onResetViewportOverrides: () => void;
}

const INSPECTOR_TABS = [
  { id: "style", label: "Style", icon: Palette },
  { id: "data", label: "Data", icon: Database },
  { id: "motion", label: "Motion", icon: Zap },
] as const;

export function InspectorHeader({
  selectedNode,
  parentOwner,
  isRootNode,
  viewport,
  effectiveFrameLayout,
  hasOverrideOnViewport,
  tab,
  onTabChange,
  onSelectNode,
  onDuplicateNode,
  onDeleteNode,
  onResetViewportOverrides,
}: InspectorHeaderProps) {
  const isBreakpointOverride = viewport !== "desktop";
  const isSectionFrame = isSectionContainerFrame(selectedNode);

  return (
    <>
      {parentOwner && onSelectNode && (
        <div className="px-2.5 py-1 border-b border-sidebar-border/70 bg-muted/25 shrink-0">
          <button
            type="button"
            onClick={() => onSelectNode(parentOwner.id)}
            className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer truncate max-w-full"
          >
            <ArrowLeft className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">Back to {parentOwner.label || parentOwner.name}</span>
          </button>
        </div>
      )}

      {/* Node Header */}
      <div className="p-2.5 border-b border-sidebar-border flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate flex items-center gap-1.5">
            {selectedNode.nodeType === "children-slot" ? (
              <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            ) : (
              <Box className="w-3.5 h-3.5 text-primary shrink-0" />
            )}
            <span className="truncate">{selectedNode.label || selectedNode.name}</span>
          </div>
          <div className="text-[10px] text-muted-foreground font-mono">
            {selectedNode.nodeType === "frame"
              ? `frame (${effectiveFrameLayout?.display || "stack-v"})`
              : selectedNode.nodeType === "children-slot"
                ? "next.js {children} outlet"
                : selectedNode.componentType}
          </div>
        </div>
        {!isRootNode && !isSectionFrame && (
          <div className="flex items-center gap-0.5 shrink-0">
            {selectedNode.nodeType !== "children-slot" &&
              !(selectedNode.nodeType === "frame" && Boolean(selectedNode.slotKey)) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground"
                  onClick={() => onDuplicateNode(selectedNode.id)}
                  title="Duplicate (Ctrl+D)"
                >
                  <Copy className="w-3.5 h-3.5" />
                </Button>
              )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
              onClick={() => onDeleteNode(selectedNode.id)}
              title="Delete"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </div>

      {/* Breakpoint Indicator Bar */}
      {isBreakpointOverride && (
        <div className="px-2.5 py-1 border-b border-sidebar-border bg-primary/10 flex items-center justify-between text-[10px] shrink-0">
          <span className="font-medium text-primary uppercase tracking-wider">
            {viewport} override
          </span>
          {hasOverrideOnViewport && (
            <button
              type="button"
              onClick={onResetViewportOverrides}
              className="flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          )}
        </div>
      )}

      {/* 3 Inspector Tabs */}
      <div className="p-1.5 border-b border-sidebar-border grid grid-cols-3 gap-1 shrink-0">
        {INSPECTOR_TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={cn(
                "flex flex-col items-center justify-center py-1 rounded text-[10px] font-medium transition-colors cursor-pointer",
                tab === t.id
                  ? "bg-background text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="w-3 h-3 mb-0.5" />
              {t.label}
            </button>
          );
        })}
      </div>
    </>
  );
}
