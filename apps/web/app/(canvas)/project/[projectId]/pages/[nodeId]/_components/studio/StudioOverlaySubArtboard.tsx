"use client";

import React from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioNode,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { X } from "lucide-react";
import { StudioNodeRenderer } from "./StudioNodeRenderer";
import { StudioDropTarget } from "./studioInteractions";

export interface StudioOverlaySubArtboardProps {
  overlayNode: StudioComponentNode;
  viewport: StudioBreakpoint;
  darkPreview: boolean;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  customComponents: CustomStudioComponent[];
  motionReplayKey: number;
  dropTarget: StudioDropTarget | null;
  onClose: () => void;
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null, artboardId?: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onInsertIntoFrame: (
    frameId: string,
    componentType: ComponentBindingType,
    index?: number,
    customComponentId?: string,
    initialLayoutPatch?: Partial<StudioBoxLayout>,
  ) => void;
  onOpenOverlay: (nodeId: string) => void;
  onDragStartNode: (nodeId: string) => void;
  onDragEndAny: () => void;
  onDragOverNode: (
    e: React.DragEvent,
    targetNode: StudioNode,
    artboardId: string,
    nodeEl: HTMLElement | null,
  ) => void;
  onDropNode: (
    e: React.DragEvent,
    targetNode: StudioNode,
    artboardId: string,
    nodeEl: HTMLElement | null,
  ) => void;
}

export function StudioOverlaySubArtboard({
  overlayNode,
  viewport,
  darkPreview,
  selectedNodeId,
  hoveredNodeId,
  customComponents,
  motionReplayKey,
  dropTarget,
  onClose,
  onSelectNode,
  onHoverNode,
  onUpdateNode,
  onOpenOverlay,
  onDragStartNode,
  onDragEndAny,
  onDragOverNode,
  onDropNode,
}: StudioOverlaySubArtboardProps) {
  const type = overlayNode.componentType;
  const overlayTitle =
    overlayNode.overlayConfig?.title ||
    overlayNode.label ||
    type;
  const overlayDescription = overlayNode.overlayConfig?.description || "";
  const overlaySlot = overlayNode.slots?.overlay;
  const hasSlotChildren = Boolean(overlaySlot && overlaySlot.children.length > 0);

  const themeSurface = darkPreview
    ? "dark bg-popover text-popover-foreground"
    : "bg-white text-zinc-900";

  const slotCanvas = overlaySlot ? (
    <div
      className={cn(
        "rounded-md border border-dashed border-border/70 p-2 min-h-[72px]",
        darkPreview ? "dark bg-background/30 text-foreground" : "bg-muted/20 text-zinc-900",
      )}
    >
      <StudioNodeRenderer
        node={overlaySlot}
        viewport={viewport}
        artboardId="overlay-sub-artboard"
        showInlineSelection={true}
        selectedNodeId={selectedNodeId}
        hoveredNodeId={hoveredNodeId}
        customComponents={customComponents}
        motionReplayKey={motionReplayKey}
        dropTarget={dropTarget}
        onSelectNode={onSelectNode}
        onHoverNode={onHoverNode}
        onUpdateNode={onUpdateNode}
        onOpenOverlay={onOpenOverlay}
        onDragStartNode={onDragStartNode}
        onDragEndAny={onDragEndAny}
        onDragOverNode={onDragOverNode}
        onDropNode={onDropNode}
      />
    </div>
  ) : null;

  const stopProp = (e: React.MouseEvent) => e.stopPropagation();

  if (type === "sheet") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/50 backdrop-blur-xs flex justify-end"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "h-full w-full max-w-sm border-l border-border p-5 shadow-2xl flex flex-col gap-4 relative",
            themeSurface,
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="text-sm font-semibold">{overlayTitle}</div>
              {overlayDescription && (
                <p className="text-xs text-muted-foreground">{overlayDescription}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">{slotCanvas}</div>
        </div>
      </div>
    );
  }

  if (type === "drawer") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/50 backdrop-blur-xs flex items-end justify-center"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-full max-w-lg rounded-t-2xl border-t border-x border-border px-5 pb-6 pt-3 shadow-2xl space-y-3 relative",
            themeSurface,
          )}
        >
          <div className="mx-auto h-1.5 w-12 rounded-full bg-muted" />
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="space-y-1 text-center">
            <div className="text-sm font-semibold">{overlayTitle}</div>
            {overlayDescription && (
              <p className="text-xs text-muted-foreground">{overlayDescription}</p>
            )}
          </div>
          {slotCanvas}
        </div>
      </div>
    );
  }

  if (type === "popover") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-6"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-80 rounded-lg p-3 text-xs shadow-xl ring-1 ring-foreground/10 border border-border space-y-2.5",
            themeSurface,
          )}
        >
          <div className="flex flex-col gap-0.5">
            <div className="text-sm font-medium leading-snug">{overlayTitle}</div>
            {overlayDescription && (
              <p className="text-xs text-muted-foreground">{overlayDescription}</p>
            )}
          </div>
          {slotCanvas}
        </div>
      </div>
    );
  }

  if (type === "dropdown-menu") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-6"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-64 rounded-lg p-1.5 text-xs shadow-xl ring-1 ring-foreground/10 border border-border space-y-1",
            themeSurface,
          )}
        >
          <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
            {overlayTitle}
          </div>
          <div className="h-px bg-border -mx-1.5 my-1" />
          {hasSlotChildren ? (
            slotCanvas
          ) : (
            <div className="space-y-1">
              <div className="px-2 py-1.5 rounded-sm text-xs hover:bg-accent">Profile</div>
              <div className="px-2 py-1.5 rounded-sm text-xs hover:bg-accent">Settings</div>
              <div className="h-px bg-border my-1" />
              <div className="px-2 py-1.5 rounded-sm text-xs text-destructive">Log out</div>
              {slotCanvas}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (type === "hover-card") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-6"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-80 rounded-xl p-3.5 text-xs shadow-xl ring-1 ring-foreground/10 border border-border space-y-2",
            themeSurface,
          )}
        >
          <div className="space-y-1">
            <div className="text-sm font-semibold">{overlayTitle}</div>
            {overlayDescription && (
              <p className="text-xs text-muted-foreground">{overlayDescription}</p>
            )}
          </div>
          {slotCanvas}
        </div>
      </div>
    );
  }

  if (type === "alert-dialog") {
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/50 backdrop-blur-xs flex items-center justify-center p-6"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-full max-w-md rounded-xl p-5 shadow-2xl ring-1 ring-foreground/10 border border-border space-y-4",
            themeSurface,
          )}
        >
          <div className="space-y-1.5">
            <div className="text-sm font-semibold">{overlayTitle}</div>
            <p className="text-xs text-muted-foreground">
              {overlayDescription ||
                "Are you sure you want to continue? This action cannot be undone."}
            </p>
          </div>
          {slotCanvas}
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" size="sm" onClick={onClose}>
              Continue
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Default: dialog
  return (
    <div
      className="absolute inset-0 z-[10050] bg-black/50 backdrop-blur-xs flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        onClick={stopProp}
        className={cn(
          "w-full max-w-md rounded-xl p-5 shadow-2xl ring-1 ring-foreground/10 border border-border space-y-4 relative",
          themeSurface,
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="text-sm font-semibold">{overlayTitle}</div>
            {overlayDescription && (
              <p className="text-xs text-muted-foreground">{overlayDescription}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {slotCanvas}
      </div>
    </div>
  );
}
