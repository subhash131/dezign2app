"use client";

import React from "react";
import { Button } from "@workspace/ui/components/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@workspace/ui/components/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@workspace/ui/components/sheet";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { ChevronDown } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { resolvePreviewBinding } from "../studioBindingPreview";
import {
  LIGHT_PREVIEW_POPOVER_STYLE,
  StudioBrickRenderContext,
  StudioOverlayKindContext,
  StudioPopoverContext,
} from "./brickRendererTypes";

function useOverlayKind() {
  return React.useContext(StudioOverlayKindContext);
}

/**
 * Renders disclosure and overlay Studio bricks (Tabs, Accordion, Collapsible,
 * Tooltip, Dialog, AlertDialog, Sheet, Drawer, Popover, HoverCard, DropdownMenu).
 */
export function renderOverlayBrick(ctx: StudioBrickRenderContext): React.ReactNode | undefined {
  const {
    binding,
    source,
    labelText,
    devicePreview,
    buttonJustifyClass,
    slots,
    previewTheme,
    inPopoverContext,
    overlayPortalContainer,
    renderSlotOrFallback,
    renderInnerElement,
  } = ctx;

  switch (binding.componentType) {
    case "tabs": {
      const items = binding.expandableConfig?.items || [
        { id: "tab-1", label: "Overview", content: "Overview panel" },
        { id: "tab-2", label: "Details", content: "Details panel" },
      ];
      const defaultTab = binding.expandableConfig?.defaultActiveTabId || items[0]?.id || "tab-1";
      return (
        <Tabs defaultValue={defaultTab} className="w-full h-full flex flex-col p-2 rounded-md border bg-card">
          <TabsList className="w-fit shrink-0">
            {items.map((t) => (
              <TabsTrigger key={t.id} value={t.id} className="text-xs">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {items.map((t) => (
            <TabsContent
              key={t.id}
              value={t.id}
              className="flex-1 rounded border border-dashed p-2 text-xs text-muted-foreground overflow-visible"
            >
              {slots?.[t.id] ? (
                renderSlotOrFallback(t.id, t.content || `${t.label} tab content`)
              ) : t.elements && t.elements.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {t.elements.map((el) => renderInnerElement(el))}
                </div>
              ) : (
                t.content || `${t.label} tab content`
              )}
            </TabsContent>
          ))}
        </Tabs>
      );
    }
    case "accordion": {
      const items = binding.expandableConfig?.items || [
        { id: "acc-1", label: "Section 1", content: "Expandable content 1" },
        { id: "acc-2", label: "Section 2", content: "Expandable content 2" },
      ];
      return (
        <Accordion type="single" collapsible defaultValue={items[0]?.id} className="w-full h-full bg-card px-2 overflow-visible">
          {items.map((item) => (
            <AccordionItem key={item.id} value={item.id}>
              <AccordionTrigger className="text-xs py-2">{item.label}</AccordionTrigger>
              <AccordionContent className="text-xs text-muted-foreground">
                {slots?.[item.id]
                  ? renderSlotOrFallback(item.id, item.content || "Accordion body")
                  : item.content || "Accordion body"}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      );
    }
    case "collapsible":
      return (
        <Collapsible defaultOpen className="w-full rounded-md border bg-card p-2">
          <CollapsibleTrigger className="w-full flex items-center justify-between text-xs font-medium py-1">
            <span>{labelText}</span>
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            {renderSlotOrFallback(
              "content",
              <div className="text-xs text-muted-foreground border border-dashed rounded p-2">
                Collapsible Content Slot
              </div>,
            )}
          </CollapsibleContent>
        </Collapsible>
      );
    case "tooltip": {
      const trig = resolvePreviewBinding(source, "triggerLabel", labelText).text;
      const tip = resolvePreviewBinding(source, "description", "Tooltip text").text;
      const triggerButton = (
        <Button
          type="button"
          variant={(binding.variant as "outline" | "default" | "ghost") || "outline"}
          size="sm"
          className={cn(!devicePreview && "pointer-events-none")}
        >
          {trig}
        </Button>
      );
      if (!devicePreview) {
        return <div className="inline-flex items-center gap-1.5">{triggerButton}</div>;
      }
      return (
        <Tooltip>
          <TooltipTrigger asChild>{triggerButton}</TooltipTrigger>
          <TooltipContent>{tip}</TooltipContent>
        </Tooltip>
      );
    }
    case "dialog":
    case "alert-dialog":
    case "sheet":
    case "drawer":
    case "popover":
    case "hover-card":
    case "dropdown-menu": {
      const trig = resolvePreviewBinding(source, "triggerLabel", labelText).text;
      const overlayTitle =
        source.overlayConfig?.title || binding.label || binding.name || binding.componentType;
      const overlayDescription = source.overlayConfig?.description;
      const hasOverlayChildren = Boolean(slots?.overlay?.children.length);
      const triggerBtn = (
        <Button
          type="button"
          variant={
            (binding.variant as
              | "default"
              | "outline"
              | "secondary"
              | "destructive"
              | "ghost") || "outline"
          }
          size="sm"
          className={cn(
            "w-full h-full text-xs",
            buttonJustifyClass,
            !devicePreview && "pointer-events-none",
          )}
          onClick={devicePreview ? (e) => e.stopPropagation() : undefined}
        >
          <span className="truncate">{trig}</span>
        </Button>
      );

      if (!devicePreview) {
        return <div className="w-full h-full flex items-center gap-1.5">{triggerBtn}</div>;
      }

      const overlayBody = hasOverlayChildren ? (
        renderSlotOrFallback("overlay", null)
      ) : (
        <div className="text-xs text-muted-foreground">
          {overlayDescription ||
            (binding.componentType === "popover"
              ? "Description text here."
              : "Configure this overlay in the Studio sub-artboard.")}
        </div>
      );

      if (binding.componentType === "popover") {
        const overlayChildren = slots?.overlay?.children || [];
        const hasCustomPopoverContent = overlayChildren.some(
          (c) => c.nodeType === "component" && c.componentType === "popover-content",
        );
        const hasCustomPopoverHeader = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "popover-header" ||
              c.componentType === "popover-title" ||
              c.componentType === "popover-description"),
        );

        return (
          <Popover>
            <PopoverTrigger asChild>{triggerBtn}</PopoverTrigger>
            <PopoverContent
              className={cn(
                previewTheme?.darkPreview
                  ? "dark bg-popover text-popover-foreground"
                  : previewTheme
                    ? "bg-white text-zinc-900"
                    : undefined,
              )}
              style={
                previewTheme && !previewTheme.darkPreview
                  ? LIGHT_PREVIEW_POPOVER_STYLE
                  : undefined
              }
            >
              <StudioPopoverContext.Provider value={true}>
                {hasCustomPopoverContent ? (
                  renderSlotOrFallback("overlay", null)
                ) : (
                  <>
                    {!hasCustomPopoverHeader && (overlayTitle || overlayDescription) && (
                      <PopoverHeader>
                        {overlayTitle && <PopoverTitle>{overlayTitle}</PopoverTitle>}
                        {overlayDescription && (
                          <PopoverDescription>{overlayDescription}</PopoverDescription>
                        )}
                      </PopoverHeader>
                    )}
                    {hasOverlayChildren
                      ? renderSlotOrFallback("overlay", null)
                      : !overlayTitle && !overlayDescription
                        ? overlayBody
                        : null}
                  </>
                )}
              </StudioPopoverContext.Provider>
            </PopoverContent>
          </Popover>
        );
      }

      if (binding.componentType === "dropdown-menu") {
        const dropdownThemeClass = previewTheme?.darkPreview
          ? "dark bg-popover text-popover-foreground"
          : previewTheme
            ? "bg-white text-zinc-900"
            : undefined;
        const dropdownThemeStyle =
          previewTheme && !previewTheme.darkPreview ? LIGHT_PREVIEW_POPOVER_STYLE : undefined;
        const overlayChildren = slots?.overlay?.children || [];
        const canMapAsMenuItems =
          hasOverlayChildren &&
          overlayChildren.every(
            (c) =>
              c.nodeType === "component" &&
              (c.componentType === "text" ||
                c.componentType === "separator" ||
                c.componentType === "button"),
          );

        const renderMappedMenuNodes = () => {
          const sections: React.ReactNode[] = [];
          let currentGroup: React.ReactNode[] = [];
          let groupIdx = 0;

          const flushGroup = () => {
            if (currentGroup.length > 0) {
              sections.push(
                <DropdownMenuGroup key={`grp-${groupIdx++}`}>{currentGroup}</DropdownMenuGroup>,
              );
              currentGroup = [];
            }
          };

          for (const child of overlayChildren) {
            if (child.nodeType !== "component") continue;
            if (child.componentType === "separator") {
              flushGroup();
              sections.push(<DropdownMenuSeparator key={child.id} />);
              continue;
            }
            const childLabel = resolvePreviewBinding(
              child,
              "label",
              child.label || child.name || child.componentType,
            ).text;
            if (child.componentType === "text") {
              currentGroup.push(<DropdownMenuLabel key={child.id}>{childLabel}</DropdownMenuLabel>);
              continue;
            }
            if (child.componentType === "button") {
              const isDestructive = child.variant === "destructive";
              const isDisabled = Boolean(child.propMappings?.disabled);
              currentGroup.push(
                <DropdownMenuItem
                  key={child.id}
                  variant={isDestructive ? "destructive" : "default"}
                  disabled={isDisabled}
                >
                  {childLabel}
                </DropdownMenuItem>,
              );
            }
          }
          flushGroup();
          return sections;
        };

        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>{triggerBtn}</DropdownMenuTrigger>
            <DropdownMenuContent
              className={cn("w-44", dropdownThemeClass)}
              style={dropdownThemeStyle}
            >
              {hasOverlayChildren ? (
                canMapAsMenuItems ? (
                  renderMappedMenuNodes()
                ) : (
                  <div className="p-1">{renderSlotOrFallback("overlay", null)}</div>
                )
              ) : ctx.collection?.options && ctx.collection.options.length > 0 ? (
                <DropdownMenuGroup>
                  {overlayTitle && <DropdownMenuLabel>{overlayTitle}</DropdownMenuLabel>}
                  {ctx.collection.options.map((opt) => {
                    const isDestructive =
                      opt.value?.toLowerCase() === "delete" ||
                      opt.label.toLowerCase() === "delete";
                    return (
                      <React.Fragment key={opt.id}>
                        {isDestructive && <DropdownMenuSeparator />}
                        <DropdownMenuItem variant={isDestructive ? "destructive" : "default"}>
                          {opt.label}
                        </DropdownMenuItem>
                      </React.Fragment>
                    );
                  })}
                </DropdownMenuGroup>
              ) : (
                <>
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>{overlayTitle || "My Account"}</DropdownMenuLabel>
                    <DropdownMenuItem>Profile</DropdownMenuItem>
                    <DropdownMenuItem>Billing</DropdownMenuItem>
                    <DropdownMenuItem>Settings</DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem>GitHub</DropdownMenuItem>
                  <DropdownMenuItem>Support</DropdownMenuItem>
                  <DropdownMenuItem disabled>API</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      }

      if (binding.componentType === "hover-card") {
        return (
          <HoverCard>
            <HoverCardTrigger asChild>{triggerBtn}</HoverCardTrigger>
            <HoverCardContent className="space-y-1.5">
              {hasOverlayChildren ? (
                renderSlotOrFallback("overlay", null)
              ) : (
                <>
                  {overlayTitle && <div className="text-sm font-medium">{overlayTitle}</div>}
                  {overlayBody}
                </>
              )}
            </HoverCardContent>
          </HoverCard>
        );
      }

      if (binding.componentType === "alert-dialog") {
        const overlayChildren = slots?.overlay?.children || [];
        const hasOverlayHeaderOrTitle = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
        );
        const alertSize = source.overlayConfig?.size === "sm" ? "sm" : "default";
        return (
          <AlertDialog>
            <AlertDialogTrigger asChild>{triggerBtn}</AlertDialogTrigger>
            <AlertDialogContent
              size={alertSize}
              className={cn(
                previewTheme?.darkPreview
                  ? "dark bg-background text-foreground"
                  : previewTheme
                    ? "bg-white text-zinc-900"
                    : undefined,
              )}
              style={
                previewTheme && !previewTheme.darkPreview
                  ? LIGHT_PREVIEW_POPOVER_STYLE
                  : undefined
              }
            >
              {hasOverlayChildren ? (
                <StudioOverlayKindContext.Provider value={{ kind: "alert-dialog", inPortal: true }}>
                  {!hasOverlayHeaderOrTitle && (
                    <AlertDialogTitle className="sr-only">{overlayTitle}</AlertDialogTitle>
                  )}
                  {renderSlotOrFallback("overlay", null)}
                </StudioOverlayKindContext.Provider>
              ) : (
                <>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{overlayTitle || "Are you absolutely sure?"}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {overlayDescription ||
                        "This action cannot be undone. This will permanently delete your account and remove your data from our servers."}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction>Continue</AlertDialogAction>
                  </AlertDialogFooter>
                </>
              )}
            </AlertDialogContent>
          </AlertDialog>
        );
      }

      if (binding.componentType === "sheet") {
        const overlayChildren = slots?.overlay?.children || [];
        const hasOverlayHeaderOrTitle = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
        );
        return (
          <Sheet>
            <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
            <SheetContent portalContainer={overlayPortalContainer}>
              {hasOverlayChildren ? (
                <StudioOverlayKindContext.Provider value={{ kind: "sheet", inPortal: true }}>
                  {!hasOverlayHeaderOrTitle && (
                    <SheetTitle className="sr-only">{overlayTitle}</SheetTitle>
                  )}
                  <div className="p-4">{renderSlotOrFallback("overlay", null)}</div>
                </StudioOverlayKindContext.Provider>
              ) : (
                <>
                  <SheetHeader>
                    <SheetTitle>{overlayTitle}</SheetTitle>
                    {overlayDescription && (
                      <SheetDescription>{overlayDescription}</SheetDescription>
                    )}
                  </SheetHeader>
                  <div className="px-4 pb-4">{overlayBody}</div>
                </>
              )}
            </SheetContent>
          </Sheet>
        );
      }

      if (binding.componentType === "drawer") {
        const overlayChildren = slots?.overlay?.children || [];
        const hasOverlayHeaderOrTitle = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
        );
        return (
          <Sheet>
            <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
            <SheetContent
              side="bottom"
              className="rounded-t-xl"
              portalContainer={overlayPortalContainer}
            >
              <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-muted" />
              {hasOverlayChildren ? (
                <StudioOverlayKindContext.Provider value={{ kind: "drawer", inPortal: true }}>
                  {!hasOverlayHeaderOrTitle && (
                    <SheetTitle className="sr-only">{overlayTitle}</SheetTitle>
                  )}
                  <div className="px-4 pb-6 pt-2">{renderSlotOrFallback("overlay", null)}</div>
                </StudioOverlayKindContext.Provider>
              ) : (
                <>
                  <SheetHeader>
                    <SheetTitle>{overlayTitle}</SheetTitle>
                    {overlayDescription && (
                      <SheetDescription>{overlayDescription}</SheetDescription>
                    )}
                  </SheetHeader>
                  <div className="px-4 pb-6">{overlayBody}</div>
                </>
              )}
            </SheetContent>
          </Sheet>
        );
      }

      const dialogOverlayChildren = slots?.overlay?.children || [];
      const hasDialogHeaderOrTitle = dialogOverlayChildren.some(
        (c) =>
          c.nodeType === "component" &&
          (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
      );
      return (
        <Dialog>
          <DialogTrigger asChild>{triggerBtn}</DialogTrigger>
          <DialogContent>
            {hasOverlayChildren ? (
              <StudioOverlayKindContext.Provider value={{ kind: "dialog", inPortal: true }}>
                {!hasDialogHeaderOrTitle && (
                  <DialogTitle className="sr-only">{overlayTitle}</DialogTitle>
                )}
                {renderSlotOrFallback("overlay", null)}
              </StudioOverlayKindContext.Provider>
            ) : (
              <>
                <DialogHeader>
                  <DialogTitle>{overlayTitle}</DialogTitle>
                  {overlayDescription && (
                    <DialogDescription>{overlayDescription}</DialogDescription>
                  )}
                </DialogHeader>
                {overlayBody}
              </>
            )}
          </DialogContent>
        </Dialog>
      );
    }
    case "popover-trigger": {
      const trigBtn = (
        <Button
          type="button"
          variant={
            (binding.variant as
              | "default"
              | "outline"
              | "secondary"
              | "destructive"
              | "ghost") || "outline"
          }
          size="sm"
          data-slot="popover-trigger"
          className={cn(
            "w-full h-full text-xs",
            buttonJustifyClass,
            !devicePreview && "pointer-events-none",
          )}
          onClick={devicePreview ? (e) => e.stopPropagation() : undefined}
        >
          <span className="truncate">{labelText || "Open Popover"}</span>
        </Button>
      );
      return inPopoverContext && devicePreview ? (
        <PopoverTrigger asChild>{trigBtn}</PopoverTrigger>
      ) : (
        trigBtn
      );
    }
    case "popover-content": {
      const body = slots?.content ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="text-xs text-muted-foreground border border-dashed rounded p-2 text-center">
          Drop Popover Header, Title, Description, or content here
        </div>
      );
      if (inPopoverContext) {
        return <div className="flex flex-col gap-4">{body}</div>;
      }
      return (
        <div
          data-slot="popover-content"
          className="bg-popover text-popover-foreground ring-foreground/10 flex flex-col gap-4 rounded-lg p-2.5 text-xs shadow-md ring-1 w-full"
        >
          {body}
        </div>
      );
    }
    case "popover-header": {
      const hasHeaderChildren = Boolean(slots?.content?.children.length);
      const hdrTitle = resolvePreviewBinding(source, "title", "").text;
      const hdrDesc = resolvePreviewBinding(source, "description", "").text;
      return (
        <PopoverHeader className="p-1">
          {hasHeaderChildren ? (
            renderSlotOrFallback("content", null)
          ) : (
            <>
              <PopoverTitle>{hdrTitle || labelText || "Title"}</PopoverTitle>
              {hdrDesc && <PopoverDescription>{hdrDesc}</PopoverDescription>}
            </>
          )}
        </PopoverHeader>
      );
    }
    case "popover-title": {
      const titleText = resolvePreviewBinding(source, "text", labelText || "Title").text;
      return <PopoverTitle>{titleText}</PopoverTitle>;
    }
    case "popover-description": {
      const descText = resolvePreviewBinding(
        source,
        "text",
        labelText || "Description text here.",
      ).text;
      return <PopoverDescription>{descText}</PopoverDescription>;
    }
    case "overlay-header": {
      const hasHeaderChildren = Boolean(slots?.content?.children.length);
      const hdrTitle = resolvePreviewBinding(source, "title", "").text;
      const hdrDesc = resolvePreviewBinding(source, "description", "").text;
      const contentNode = hasHeaderChildren ? (
        renderSlotOrFallback("content", null)
      ) : (
        <>
          <div className="text-sm font-semibold leading-none">{hdrTitle || labelText || "Title"}</div>
          {hdrDesc && <div className="text-xs text-muted-foreground">{hdrDesc}</div>}
        </>
      );
      if (ctx.inPopoverContext) {
        return <PopoverHeader>{contentNode}</PopoverHeader>;
      }
      return (
        <div
          data-slot="overlay-header"
          className="flex flex-col gap-1.5 text-left p-1"
        >
          {contentNode}
        </div>
      );
    }
    case "overlay-title": {
      const titleText = resolvePreviewBinding(source, "text", labelText || "Title").text;
      return <OverlayTitleRenderer titleText={titleText} />;
    }
    case "overlay-description": {
      const descText = resolvePreviewBinding(
        source,
        "text",
        labelText || "Description text here.",
      ).text;
      return <OverlayDescriptionRenderer descText={descText} />;
    }
    default:
      return undefined;
  }
}

function OverlayTitleRenderer({ titleText }: { titleText: string }) {
  const overlayCtx = useOverlayKind();
  if (overlayCtx?.inPortal) {
    if (overlayCtx.kind === "alert-dialog") {
      return <AlertDialogTitle>{titleText}</AlertDialogTitle>;
    }
    if (overlayCtx.kind === "sheet" || overlayCtx.kind === "drawer") {
      return <SheetTitle>{titleText}</SheetTitle>;
    }
    if (overlayCtx.kind === "dialog") {
      return <DialogTitle>{titleText}</DialogTitle>;
    }
  }
  return (
    <h2 data-slot="overlay-title" className="text-sm font-semibold leading-none tracking-tight">
      {titleText}
    </h2>
  );
}

function OverlayDescriptionRenderer({ descText }: { descText: string }) {
  const overlayCtx = useOverlayKind();
  if (overlayCtx?.inPortal) {
    if (overlayCtx.kind === "alert-dialog") {
      return <AlertDialogDescription>{descText}</AlertDialogDescription>;
    }
    if (overlayCtx.kind === "sheet" || overlayCtx.kind === "drawer") {
      return <SheetDescription>{descText}</SheetDescription>;
    }
    if (overlayCtx.kind === "dialog") {
      return <DialogDescription>{descText}</DialogDescription>;
    }
  }
  return (
    <p data-slot="overlay-description" className="text-xs text-muted-foreground">
      {descText}
    </p>
  );
}
