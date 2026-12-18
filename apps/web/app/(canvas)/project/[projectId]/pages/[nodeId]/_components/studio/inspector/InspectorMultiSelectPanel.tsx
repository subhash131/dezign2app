"use client";

import React from "react";
import type {
  StudioFrameDisplay,
  StudioNode,
  groupStudioNodesInFrame,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";

interface InspectorMultiSelectPanelProps {
  multiSelectedNodes: StudioNode[];
  selectedNodeIds: string[];
  multiGroupCheck: ReturnType<typeof groupStudioNodesInFrame> | null;
  onSelectNode?: (nodeId: string, options?: { toggle?: boolean }) => void;
  onGroupSelection?: (nodeIds: string[], display?: StudioFrameDisplay) => void;
  onDeleteSelection?: (nodeIds: string[]) => void;
  className?: string;
}

export function InspectorMultiSelectPanel({
  multiSelectedNodes,
  selectedNodeIds,
  multiGroupCheck,
  onSelectNode,
  onGroupSelection,
  onDeleteSelection,
  className,
}: InspectorMultiSelectPanelProps) {
  const canGroup = Boolean(multiGroupCheck?.ok);
  const reasonText =
    multiGroupCheck?.reason === "different-parents"
      ? "Cannot group elements from different containers (e.g. Header and Footer). Select siblings inside the same container."
      : multiGroupCheck?.reason === "locked"
        ? "Unlock all selected elements before grouping."
        : multiGroupCheck?.reason === "slot-frame"
          ? "Container slots cannot be grouped."
          : multiGroupCheck?.reason === "root-selected"
            ? "Root page container cannot be grouped."
            : null;

  return (
    <aside
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 p-3 flex flex-col gap-3 overflow-y-auto",
        className,
      )}
    >
      <div className="space-y-1">
        <div className="text-xs font-semibold text-foreground">
          {multiSelectedNodes.length} Elements Selected
        </div>
        <p className="text-[11px] text-muted-foreground">
          Shift+Click or Cmd/Ctrl+Click to add or remove elements.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={!canGroup}
          onClick={() => onGroupSelection?.(selectedNodeIds, "stack-v")}
          className="w-full justify-center text-xs"
        >
          Group in Stack V (Cmd/Ctrl+G)
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canGroup}
          onClick={() => onGroupSelection?.(selectedNodeIds, "stack-h")}
          className="w-full justify-center text-xs"
        >
          Group in Row Stack
        </Button>
        {reasonText && (
          <p className="text-[10px] text-amber-500/90 leading-snug bg-amber-500/10 border border-amber-500/20 rounded p-2">
            {reasonText}
          </p>
        )}
      </div>

      <div className="space-y-1 pt-2 border-t border-border/60">
        <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          Selection
        </div>
        <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
          {multiSelectedNodes.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectNode?.(n.id)}
              className="text-left px-2 py-1 rounded text-[11px] bg-accent/40 hover:bg-accent text-foreground truncate"
            >
              {n.label || n.name}
            </button>
          ))}
        </div>
      </div>

      {onDeleteSelection && (
        <div className="pt-2 border-t border-border/60 mt-auto">
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() => onDeleteSelection(selectedNodeIds)}
            className="w-full justify-center text-xs"
          >
            Delete Selected ({multiSelectedNodes.length})
          </Button>
        </div>
      )}
    </aside>
  );
}
