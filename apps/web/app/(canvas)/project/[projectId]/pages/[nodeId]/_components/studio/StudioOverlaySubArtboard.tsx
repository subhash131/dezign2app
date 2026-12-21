"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioNode,
  ensureOverlaySlots,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
} from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import { X } from "lucide-react";
import {
  LIGHT_PREVIEW_CSS_VARS,
  LIGHT_PREVIEW_POPOVER_STYLE,
  StudioOverlayKindContext,
  StudioPreviewThemeContext,
} from "./StudioBrickRenderer";
import { StudioNodeRenderer } from "./StudioNodeRenderer";
import { StudioDropTarget } from "./studioInteractions";

function findVisibleTriggerElement(
  container: HTMLElement | null | undefined,
  nodeId: string,
): HTMLElement | null {
  if (!container) return null;
  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(nodeId)
      : nodeId.replace(/["\\]/g, "\\$&");
  const candidates = container.querySelectorAll<HTMLElement>(
    `[data-node-id="${escaped}"]`,
  );
  for (const el of candidates) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return candidates[0] ?? null;
}

export interface StudioOverlaySubArtboardProps {
  overlayNode: StudioComponentNode;
  viewport: StudioBreakpoint;
  darkPreview: boolean;
  anchorContainerRef?: React.RefObject<HTMLElement | null>;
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
  anchorContainerRef,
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
  const previewTheme = React.useContext(StudioPreviewThemeContext);
  const resolvedCssVars =
    previewTheme?.themeStyle ?? (!darkPreview ? LIGHT_PREVIEW_CSS_VARS : undefined);
  const resolvedPopoverStyle =
    (previewTheme?.themeStyle as typeof LIGHT_PREVIEW_POPOVER_STYLE | undefined) ??
    (!darkPreview ? LIGHT_PREVIEW_POPOVER_STYLE : undefined);

  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const virtualTriggerRef = useRef<HTMLElement | null>(null);
  const [hasAnchoredTrigger, setHasAnchoredTrigger] = useState(false);

  // Auto-upgrade unseeded empty overlays on open so legacy/cached nodes immediately get editable Header & Body children.
  useEffect(() => {
    if (
      (!overlaySlot || overlaySlot.children.length === 0) &&
      !overlayNode.propMappings?._overlayDefaultsSeeded
    ) {
      const upgraded = ensureOverlaySlots(overlayNode);
      if (upgraded !== overlayNode) {
        onUpdateNode(overlayNode.id, {
          slots: upgraded.slots,
          propMappings: upgraded.propMappings,
        });
      }
    }
  }, [overlayNode, overlaySlot, onUpdateNode]);

  useEffect(() => {
    if (type !== "popover" && type !== "dropdown-menu") return;
    const triggerEl = findVisibleTriggerElement(
      anchorContainerRef?.current,
      overlayNode.id,
    );
    virtualTriggerRef.current = triggerEl;
    setHasAnchoredTrigger(Boolean(triggerEl));
  }, [type, anchorContainerRef, overlayNode.id]);

  const themeSurface = darkPreview
    ? "dark bg-popover text-popover-foreground"
    : "bg-white text-zinc-900";

  const renderSlotNode = () =>
    overlaySlot ? (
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
    ) : null;

  const slotCanvas = overlaySlot ? (
    <div
      className={cn(
        "rounded-md border border-dashed border-border/70 p-2 min-h-[72px]",
        darkPreview ? "dark bg-background/30 text-foreground" : "bg-muted/20 text-zinc-900",
      )}
    >
      {renderSlotNode()}
    </div>
  ) : null;

  const stopProp = (e: React.MouseEvent) => e.stopPropagation();
  const handleClose = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onClose();
  };

  if (type === "sheet") {
    return (
      <div
        className="absolute inset-0 z-[10050] rounded-xl overflow-hidden bg-black/50 backdrop-blur-xs flex justify-end"
        onClick={handleClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "h-full w-full max-w-sm border-l border-border p-5 shadow-2xl flex flex-col gap-4 relative",
            themeSurface,
          )}
        >
          {hasSlotChildren ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer z-10"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="flex-1 overflow-y-auto pt-4">{renderSlotNode()}</div>
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </div>
    );
  }

  if (type === "drawer") {
    return (
      <div
        className="absolute inset-0 z-[10050] rounded-xl overflow-hidden bg-black/50 backdrop-blur-xs flex items-end justify-center"
        onClick={handleClose}
      >
        <div
          onClick={stopProp}
          className={cn(
            "w-full rounded-t-2xl border-t border-border px-5 pb-6 pt-3 shadow-2xl space-y-3 relative max-h-[85%] overflow-y-auto",
            themeSurface,
          )}
        >
          <div className="mx-auto h-1.5 w-12 rounded-full bg-muted" />
          <button
            type="button"
            onClick={handleClose}
            className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer z-10"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
          {hasSlotChildren ? (
            <div className="pt-2">{renderSlotNode()}</div>
          ) : (
            <>
              <div className="space-y-1 text-center">
                <div className="text-sm font-semibold">{overlayTitle}</div>
                {overlayDescription && (
                  <p className="text-xs text-muted-foreground">{overlayDescription}</p>
                )}
              </div>
              {slotCanvas}
            </>
          )}
        </div>
      </div>
    );
  }

  if (type === "popover") {
    const hasCustomPopoverContent = Boolean(
      overlaySlot?.children.some(
        (c) => c.nodeType === "component" && c.componentType === "popover-content",
      ),
    );
    const hasCustomPopoverHeader = Boolean(
      overlaySlot?.children.some(
        (c) =>
          c.nodeType === "component" &&
          (c.componentType === "popover-header" ||
            c.componentType === "popover-title" ||
            c.componentType === "popover-description"),
      ),
    );
    const displayDescription =
      overlayDescription === "Configure this overlay in the Studio sub-artboard."
        ? "Description text here."
        : overlayDescription;

    return (
      <div className="absolute inset-0 z-[10050]" onClick={onClose}>
        {/* Backdrop sits on its own layer so backdrop-filter does not offset fixed Popper positioning */}
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" />
        <div
          ref={setPortalContainer}
          className={cn(darkPreview ? "dark" : "")}
          style={resolvedCssVars}
        />
        <Popover open={true} modal={false}>
          {hasAnchoredTrigger ? (
            <PopoverAnchor virtualRef={virtualTriggerRef} />
          ) : (
            <PopoverAnchor className="pointer-events-none absolute left-1/2 top-1/2 size-0" />
          )}
          <PopoverContent
            container={portalContainer ?? undefined}
            side={hasAnchoredTrigger ? "bottom" : "bottom"}
            align={hasAnchoredTrigger ? "start" : "center"}
            sideOffset={8}
            collisionBoundary={anchorContainerRef?.current ?? undefined}
            collisionPadding={12}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onFocusOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => {
              e.preventDefault();
              onClose();
            }}
            onClick={stopProp}
            className={cn("z-[10051]", themeSurface)}
            style={resolvedPopoverStyle}
          >
            {!hasCustomPopoverContent &&
              !hasCustomPopoverHeader &&
              (overlayTitle || displayDescription) && (
                <PopoverHeader>
                  {overlayTitle && <PopoverTitle>{overlayTitle}</PopoverTitle>}
                  {displayDescription && (
                    <PopoverDescription>{displayDescription}</PopoverDescription>
                  )}
                </PopoverHeader>
              )}
            {overlaySlot && (
              <div className={cn(darkPreview ? "dark text-foreground" : "text-zinc-900")}>
                {renderSlotNode()}
              </div>
            )}
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  if (type === "dropdown-menu") {
    return (
      <div className="absolute inset-0 z-[10050]" onClick={onClose}>
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" />
        <div
          ref={setPortalContainer}
          className={cn(darkPreview ? "dark" : "")}
          style={resolvedCssVars}
        />
        <Popover open={true} modal={false}>
          {hasAnchoredTrigger ? (
            <PopoverAnchor virtualRef={virtualTriggerRef} />
          ) : (
            <PopoverAnchor className="pointer-events-none absolute left-1/2 top-1/2 size-0" />
          )}
          <PopoverContent
            container={portalContainer ?? undefined}
            side="bottom"
            align={hasAnchoredTrigger ? "start" : "center"}
            sideOffset={8}
            collisionBoundary={anchorContainerRef?.current ?? undefined}
            collisionPadding={12}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onFocusOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => {
              e.preventDefault();
              onClose();
            }}
            onClick={stopProp}
            className={cn(
              "z-[10051] w-44 min-w-36 rounded-lg p-1 text-xs shadow-md ring-1 ring-foreground/10 gap-0",
              themeSurface,
            )}
            style={resolvedPopoverStyle}
          >
            <StudioOverlayKindContext.Provider value={{ kind: "dropdown-menu", inPortal: false }}>
              {hasSlotChildren ? (
                <div className={cn(darkPreview ? "dark text-foreground" : "text-zinc-900")}>
                  {renderSlotNode()}
                </div>
              ) : (
                <>
                  <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                    {overlayTitle || "My Account"}
                  </div>
                  <div className="space-y-0.5">
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs hover:bg-accent">
                      Profile
                    </div>
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs hover:bg-accent">
                      Billing
                    </div>
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs hover:bg-accent">
                      Settings
                    </div>
                    <div className="bg-border/50 -mx-1 my-1 h-px" />
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs hover:bg-accent">
                      GitHub
                    </div>
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs hover:bg-accent">
                      Support
                    </div>
                    <div className="min-h-7 flex items-center rounded-md px-2 py-1 text-xs opacity-50 pointer-events-none">
                      API
                    </div>
                    {slotCanvas}
                  </div>
                </>
              )}
            </StudioOverlayKindContext.Provider>
          </PopoverContent>
        </Popover>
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
          style={resolvedCssVars}
          className={cn(
            "w-80 rounded-xl p-3.5 text-xs shadow-xl ring-1 ring-foreground/10 border border-border space-y-2",
            themeSurface,
          )}
        >
          {hasSlotChildren ? (
            renderSlotNode()
          ) : (
            <>
              <div className="space-y-1">
                <div className="text-sm font-semibold">{overlayTitle}</div>
                {overlayDescription && (
                  <p className="text-xs text-muted-foreground">{overlayDescription}</p>
                )}
              </div>
              {slotCanvas}
            </>
          )}
        </div>
      </div>
    );
  }

  if (type === "alert-dialog") {
    const isSmall = overlayNode.overlayConfig?.size === "sm";
    return (
      <div
        className="absolute inset-0 z-[10050] bg-black/80 backdrop-blur-xs flex items-center justify-center p-6"
        onClick={onClose}
      >
        <div
          onClick={stopProp}
          style={resolvedCssVars}
          className={cn(
            "w-full rounded-xl p-4 shadow-2xl ring-1 ring-foreground/10 grid gap-3",
            isSmall ? "max-w-64" : "max-w-xs sm:max-w-sm",
            themeSurface,
          )}
        >
          <StudioOverlayKindContext.Provider value={{ kind: "alert-dialog", inPortal: false }}>
            {hasSlotChildren ? (
              <div className={cn(darkPreview ? "dark text-foreground" : "text-zinc-900")}>
                {renderSlotNode()}
              </div>
            ) : (
              <>
                <div className="grid gap-1 text-center sm:text-left">
                  <div className="text-sm font-medium">
                    {overlayTitle || "Are you absolutely sure?"}
                  </div>
                  <p className="text-xs/relaxed text-muted-foreground text-balance md:text-pretty">
                    {overlayDescription ||
                      "This action cannot be undone. This will permanently delete your account and remove your data from our servers."}
                  </p>
                </div>
                {slotCanvas}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="outline" size="sm" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button type="button" variant="default" size="sm" onClick={onClose}>
                    Continue
                  </Button>
                </div>
              </>
            )}
          </StudioOverlayKindContext.Provider>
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
        style={resolvedCssVars}
        className={cn(
          "w-full max-w-md rounded-xl p-5 shadow-2xl ring-1 ring-foreground/10 border border-border space-y-4 relative",
          themeSurface,
        )}
      >
        {hasSlotChildren ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="absolute top-3 right-3 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer z-10"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="pt-2">{renderSlotNode()}</div>
          </>
        ) : (
          <>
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
          </>
        )}
      </div>
    </div>
  );
}
