"use client";

import React from "react";
import type { StudioComponentNode } from "@workspace/canvas";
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
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@workspace/ui/components/menubar";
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
import { resolvePreviewBinding, resolvePreviewBool } from "../studioBindingPreview";
import { StudioLucideIcon } from "../studioIcons";
import {
  LIGHT_PREVIEW_POPOVER_STYLE,
  StudioBrickRenderContext,
  StudioOverlayKindContext,
  StudioPopoverContext,
  StudioAccordionContext,
  StudioCollapsibleContext,
  StudioMenubarContext,
  StudioTabsContext,
} from "./brickRendererTypes";

function useOverlayKind() {
  return React.useContext(StudioOverlayKindContext);
}

function LegacyTabsAutoUpgrader({
  studioNode,
  onUpdateNode,
}: {
  studioNode: NonNullable<StudioBrickRenderContext["studioNode"]>;
  onUpdateNode: NonNullable<StudioBrickRenderContext["onUpdateNode"]>;
}) {
  const upgradedRef = React.useRef(false);
  React.useEffect(() => {
    if (upgradedRef.current) return;
    upgradedRef.current = true;
    const items = studioNode.expandableConfig?.items || [
      { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
      { id: "tab-2", label: "Details", content: "Details content", elements: [] },
    ];
    const id = studioNode.id;
    const triggers: StudioComponentNode[] = items.map((item, idx) => ({
      id: `${id}-trigger-${idx + 1}`,
      nodeType: "component",
      name: item.label || `Tab ${idx + 1}`,
      label: item.label || `Tab ${idx + 1}`,
      componentType: "tabs-trigger",
      variant: "default",
      propMappings: { value: item.id },
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    }));
    const contents: StudioComponentNode[] = items.map((item, idx) => {
      const legacySlot = studioNode.slots?.[item.id];
      return {
        id: `${id}-content-${idx + 1}`,
        nodeType: "component",
        name: `${item.label || `Tab ${idx + 1}`} Content`,
        label: item.content || `${item.label || `Tab ${idx + 1}`} content`,
        componentType: "tabs-content",
        variant: "default",
        propMappings: { value: item.id },
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        slots: {
          content: {
            id: `${id}-content-${idx + 1}-slot`,
            nodeType: "frame",
            name: `Tab: ${item.label || item.id}`,
            label: `Tab: ${item.label || item.id}`,
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            frameLayout: { display: "stack-v", gap: 4 },
            children: legacySlot?.children ? [...legacySlot.children] : [],
          },
        },
      };
    });
    onUpdateNode(id, {
      slots: {
        list: {
          id: `${id}-slot-list`,
          nodeType: "frame",
          name: "Tabs List",
          label: "Tabs List",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-h", gap: 4 },
          children: [
            {
              id: `${id}-list`,
              nodeType: "component",
              name: "Tabs List",
              label: "Tabs List",
              componentType: "tabs-list",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: {
                  id: `${id}-list-slot-content`,
                  nodeType: "frame",
                  name: "Tabs Triggers",
                  label: "Tabs Triggers",
                  layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                  frameLayout: { display: "stack-h", gap: 2 },
                  children: triggers,
                },
              },
            },
          ],
        },
        content: {
          id: `${id}-slot-content`,
          nodeType: "frame",
          name: "Tabs Content",
          label: "Tabs Content",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 8 },
          children: contents,
        },
      },
    });
  }, [studioNode, onUpdateNode]);
  return null;
}

function LegacyAccordionAutoUpgrader({
  studioNode,
  onUpdateNode,
}: {
  studioNode: NonNullable<StudioBrickRenderContext["studioNode"]>;
  onUpdateNode: NonNullable<StudioBrickRenderContext["onUpdateNode"]>;
}) {
  const upgradedRef = React.useRef(false);
  React.useEffect(() => {
    if (upgradedRef.current) return;
    upgradedRef.current = true;
    const items = studioNode.expandableConfig?.items || [
      { id: "acc-1", label: "Section 1", content: "Expandable body 1", elements: [] },
      { id: "acc-2", label: "Section 2", content: "Expandable body 2", elements: [] },
    ];
    const id = studioNode.id;
    const itemNodes = items.map((item, idx) => {
      const existingSlot = studioNode.slots?.[item.id];
      const val = item.id || `acc-${idx + 1}`;
      return {
        id: `${id}-item-${idx + 1}`,
        nodeType: "component" as const,
        name: item.label || `Section ${idx + 1}`,
        label: item.label || `Section ${idx + 1}`,
        componentType: "accordion-item" as const,
        variant: "default",
        propMappings: { value: val },
        layout: { position: "relative" as const, widthMode: "fill" as const, heightMode: "hug" as const },
        interactionKind: "flow" as const,
        stackTier: "flow" as const,
        slots: {
          content: {
            id: `${id}-item-${idx + 1}-slot`,
            nodeType: "frame" as const,
            name: item.label || `Section ${idx + 1}`,
            label: item.label || `Section ${idx + 1}`,
            layout: { position: "relative" as const, widthMode: "fill" as const, heightMode: "hug" as const },
            frameLayout: { display: "stack-v" as const, gap: 0 },
            children: [
              {
                id: `${id}-trigger-${idx + 1}`,
                nodeType: "component" as const,
                name: item.label || `Section ${idx + 1}`,
                label: item.label || `Section ${idx + 1}`,
                componentType: "accordion-trigger" as const,
                variant: "default",
                layout: { position: "relative" as const, widthMode: "fill" as const, heightMode: "hug" as const },
                interactionKind: "flow" as const,
                stackTier: "flow" as const,
              },
              {
                id: `${id}-content-${idx + 1}`,
                nodeType: "component" as const,
                name: `${item.label || `Section ${idx + 1}`} Content`,
                label: item.content || `Expandable body ${idx + 1}`,
                componentType: "accordion-content" as const,
                variant: "default",
                layout: { position: "relative" as const, widthMode: "fill" as const, heightMode: "hug" as const },
                interactionKind: "flow" as const,
                stackTier: "flow" as const,
                slots: {
                  content: {
                    id: existingSlot?.id || `${id}-content-${idx + 1}-slot`,
                    nodeType: "frame" as const,
                    name: `${item.label || `Section ${idx + 1}`} Body`,
                    label: `${item.label || `Section ${idx + 1}`} Body`,
                    layout: { position: "relative" as const, widthMode: "fill" as const, heightMode: "hug" as const },
                    frameLayout: { display: "stack-v" as const, gap: 8 },
                    children: existingSlot?.children || [],
                  },
                },
              },
            ],
          },
        },
      };
    });
    onUpdateNode(id, {
      slots: {
        content: {
          id: `${id}-slot-content`,
          nodeType: "frame",
          name: "Accordion Items",
          label: "Accordion Items",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 0 },
          children: itemNodes,
        },
      },
    });
  }, [studioNode, onUpdateNode]);
  return null;
}

function InteractiveComposableAccordion({
  defaultValue,
  selectionMode,
  collapsible,
  children,
}: {
  defaultValue?: string;
  selectionMode: "single" | "multiple";
  collapsible: boolean;
  children: React.ReactNode;
}) {
  const [openValues, setOpenValues] = React.useState<string[]>(
    defaultValue ? [defaultValue] : [],
  );
  React.useEffect(() => {
    setOpenValues((prev) => (prev.length > 0 ? prev : defaultValue ? [defaultValue] : []));
  }, [defaultValue]);

  const onToggleItem = React.useCallback(
    (value: string) => {
      setOpenValues((prev) => {
        const isOpen = prev.includes(value);
        if (selectionMode === "multiple") {
          return isOpen ? prev.filter((v) => v !== value) : [...prev, value];
        }
        if (isOpen) {
          return collapsible ? [] : prev;
        }
        return [value];
      });
    },
    [selectionMode, collapsible],
  );

  return (
    <StudioAccordionContext.Provider
      value={{
        inAccordion: true,
        selectionMode,
        onToggleItem,
      }}
    >
      {selectionMode === "multiple" ? (
        <Accordion
          type="multiple"
          value={openValues}
          onValueChange={setOpenValues}
          className="w-full h-full bg-card px-2 overflow-visible"
        >
          {children}
        </Accordion>
      ) : (
        <Accordion
          type="single"
          collapsible={collapsible}
          value={openValues[0] ?? ""}
          onValueChange={(v) => setOpenValues(v ? [v] : [])}
          className="w-full h-full bg-card px-2 overflow-visible"
        >
          {children}
        </Accordion>
      )}
    </StudioAccordionContext.Provider>
  );
}

function LegacyCollapsibleAutoUpgrader({
  studioNode,
  onUpdateNode,
}: {
  studioNode: NonNullable<StudioBrickRenderContext["studioNode"]>;
  onUpdateNode: NonNullable<StudioBrickRenderContext["onUpdateNode"]>;
}) {
  const upgradedRef = React.useRef(false);
  React.useEffect(() => {
    if (upgradedRef.current) return;
    upgradedRef.current = true;
    const id = studioNode.id;
    const existingSlot = studioNode.slots?.content;
    const triggerLabel =
      studioNode.label && studioNode.label !== "Collapsible"
        ? studioNode.label
        : studioNode.name && studioNode.name !== "Collapsible"
          ? studioNode.name
          : "Toggle details";
    onUpdateNode(id, {
      propMappings: {
        ...studioNode.propMappings,
        defaultOpen: studioNode.propMappings?.defaultOpen ?? true,
      },
      slots: {
        content: {
          id: `${id}-slot-content`,
          nodeType: "frame",
          name: "Collapsible Parts",
          label: "Collapsible Parts",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 4 },
          children: [
            {
              id: `${id}-trigger`,
              nodeType: "component",
              name: "Collapsible Trigger",
              label: triggerLabel,
              componentType: "collapsible-trigger",
              variant: "default",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            {
              id: `${id}-content`,
              nodeType: "component",
              name: "Collapsible Content",
              label: "Collapsible content",
              componentType: "collapsible-content",
              variant: "default",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
              slots: {
                content: {
                  id: existingSlot?.id || `${id}-content-slot`,
                  nodeType: "frame",
                  name: "Collapsible Body",
                  label: "Collapsible Body",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  frameLayout: { display: "stack-v", gap: 8 },
                  children: existingSlot?.children || [],
                },
              },
            },
          ],
        },
      },
    });
  }, [studioNode, onUpdateNode]);
  return null;
}

function InteractiveComposableCollapsible({
  defaultOpen,
  children,
}: {
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  React.useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen]);

  const onToggle = React.useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  return (
    <StudioCollapsibleContext.Provider value={{ inCollapsible: true, open, onToggle }}>
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        className="w-full rounded-md border bg-card p-2"
      >
        {children}
      </Collapsible>
    </StudioCollapsibleContext.Provider>
  );
}

function InteractiveComposableTabs({
  defaultValue,
  orientation,
  children,
}: {
  defaultValue: string;
  orientation: "horizontal" | "vertical";
  children: React.ReactNode;
}) {
  const [activeValue, setActiveValue] = React.useState(defaultValue);
  React.useEffect(() => {
    setActiveValue((prev) => prev || defaultValue);
  }, [defaultValue]);
  return (
    <StudioTabsContext.Provider
      value={{
        inTabs: true,
        orientation,
        activeValue,
        onSelectTab: setActiveValue,
      }}
    >
      <Tabs
        value={activeValue}
        onValueChange={setActiveValue}
        orientation={orientation}
        className={cn(
          "w-full h-full flex p-2 rounded-md border bg-card gap-2",
          orientation === "vertical" ? "flex-row items-start" : "flex-col",
        )}
      >
        {children}
      </Tabs>
    </StudioTabsContext.Provider>
  );
}

function InteractiveStudioMenubar({ children }: { children: React.ReactNode }) {
  const [openMenuValue, setOpenMenuValue] = React.useState<string | null>(null);
  const onToggleMenu = React.useCallback((value: string) => {
    setOpenMenuValue((prev) => (prev === value ? null : value));
  }, []);

  return (
    <StudioMenubarContext.Provider
      value={{
        inMenubar: true,
        openMenuValue,
        onToggleMenu,
      }}
    >
      <div
        data-slot="menubar"
        className="bg-background h-9 rounded-md border p-1 flex items-center gap-1 w-fit"
      >
        {children}
      </div>
    </StudioMenubarContext.Provider>
  );
}

function InteractiveStudioMenubarMenu({
  menuValue,
  trigger,
  content,
  parentCtx,
}: {
  menuValue: string;
  trigger: React.ReactNode;
  content: React.ReactNode;
  parentCtx: StudioBrickRenderContext["menubarContext"];
}) {
  const [standaloneOpen, setStandaloneOpen] = React.useState(false);
  const inMenubar = Boolean(parentCtx?.inMenubar);
  const isMenuOpen = inMenubar ? parentCtx?.openMenuValue === menuValue : standaloneOpen;

  const menuCtx = React.useMemo(
    () => ({
      inMenubar,
      inMenu: true,
      menuValue,
      isMenuOpen,
      openMenuValue: inMenubar ? (parentCtx?.openMenuValue ?? null) : isMenuOpen ? menuValue : null,
      onToggleMenu: inMenubar
        ? parentCtx!.onToggleMenu
        : () => setStandaloneOpen((prev) => !prev),
    }),
    [inMenubar, isMenuOpen, menuValue, parentCtx],
  );

  return (
    <StudioMenubarContext.Provider value={menuCtx}>
      <div data-slot="menubar-menu" className="relative flex items-center">
        {trigger}
        {isMenuOpen && content && (
          <div className="absolute left-0 top-full z-50 mt-1">{content}</div>
        )}
      </div>
    </StudioMenubarContext.Provider>
  );
}

function InteractiveStudioMenubarSub({
  trigger,
  content,
  parentCtx,
}: {
  trigger: React.ReactNode;
  content: React.ReactNode;
  parentCtx: StudioBrickRenderContext["menubarContext"];
}) {
  const [subOpen, setSubOpen] = React.useState(false);
  const onToggleSub = React.useCallback(() => {
    setSubOpen((prev) => !prev);
  }, []);

  const subCtx = React.useMemo(
    () => ({
      inMenubar: parentCtx?.inMenubar ?? false,
      inMenu: parentCtx?.inMenu,
      menuValue: parentCtx?.menuValue,
      isMenuOpen: parentCtx?.isMenuOpen,
      openMenuValue: parentCtx?.openMenuValue ?? null,
      onToggleMenu: parentCtx?.onToggleMenu ?? (() => {}),
      inSub: true,
      isSubOpen: subOpen,
      onToggleSub,
    }),
    [onToggleSub, parentCtx, subOpen],
  );

  return (
    <StudioMenubarContext.Provider value={subCtx}>
      <div data-slot="menubar-sub" className="relative">
        {trigger}
        {subOpen && content && (
          <div className="absolute left-full top-0 z-50 ml-1">{content}</div>
        )}
      </div>
    </StudioMenubarContext.Provider>
  );
}

/**
 * Renders disclosure and overlay Studio bricks (Tabs, Accordion, Collapsible,
 * Tooltip, Dialog, AlertDialog, Sheet, Drawer, Popover, HoverCard, DropdownMenu).
 */
export function renderOverlayBrick(ctx: StudioBrickRenderContext): React.ReactNode | undefined {
  const {
    binding,
    studioNode,
    source,
    labelText,
    devicePreview,
    buttonJustifyClass,
    slots,
    previewTheme,
    inPopoverContext,
    tabsContext,
    accordionContext,
    collapsibleContext,
    overlayPortalContainer,
    renderSlotOrFallback,
    renderInnerElement,
  } = ctx;

  switch (binding.componentType) {
    case "tabs": {
      const orientationRaw = resolvePreviewBinding(
        source,
        "orientation",
        binding.propMappings?.orientation || "horizontal",
      ).text;
      const orientation: "horizontal" | "vertical" =
        orientationRaw === "vertical" ? "vertical" : "horizontal";
      const hasComposableList = Boolean(slots?.list?.children.length);
      const hasComposableContent = Boolean(
        slots?.content?.children.some(
          (c) => c.nodeType === "component" && c.componentType === "tabs-content",
        ),
      );

      if (hasComposableList || hasComposableContent) {
        const firstTrigger = (() => {
          const listNode = slots?.list?.children.find(
            (c) => c.nodeType === "component" && c.componentType === "tabs-list",
          );
          if (listNode && listNode.nodeType === "component") {
            const trig = listNode.slots?.content?.children.find(
              (c) => c.nodeType === "component" && c.componentType === "tabs-trigger",
            );
            if (trig && trig.nodeType === "component") {
              return trig.propMappings?.value || trig.id;
            }
          }
          return undefined;
        })();
        const firstContent = (() => {
          const panel = slots?.content?.children.find(
            (c) => c.nodeType === "component" && c.componentType === "tabs-content",
          );
          if (panel && panel.nodeType === "component") {
            return panel.propMappings?.value || panel.id;
          }
          return undefined;
        })();
        const defaultTab =
          resolvePreviewBinding(source, "defaultValue", "").text.trim() ||
          binding.expandableConfig?.defaultActiveTabId ||
          firstTrigger ||
          firstContent ||
          "tab-1";

        return (
          <InteractiveComposableTabs defaultValue={defaultTab} orientation={orientation}>
            {slots?.list ? renderSlotOrFallback("list", null) : null}
            {slots?.content ? renderSlotOrFallback("content", null) : null}
          </InteractiveComposableTabs>
        );
      }

      const items = binding.expandableConfig?.items || [
        { id: "tab-1", label: "Overview", content: "Overview panel" },
        { id: "tab-2", label: "Details", content: "Details panel" },
      ];
      const defaultTab = binding.expandableConfig?.defaultActiveTabId || items[0]?.id || "tab-1";
      return (
        <>
          {!devicePreview && !ctx.readOnly && ctx.studioNode && ctx.onUpdateNode && (
            <LegacyTabsAutoUpgrader studioNode={ctx.studioNode} onUpdateNode={ctx.onUpdateNode} />
          )}
          <Tabs
            defaultValue={defaultTab}
            orientation={orientation}
            className={cn(
              "w-full h-full flex p-2 rounded-md border bg-card gap-2",
              orientation === "vertical" ? "flex-row items-start" : "flex-col",
            )}
          >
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
        </>
      );
    }
    case "tabs-list": {
      const listVariantRaw = resolvePreviewBinding(
        source,
        "variant",
        binding.propMappings?.variant || binding.variant || "default",
      ).text;
      const listVariant = listVariantRaw === "line" ? "line" : "default";
      const listContextValue = tabsContext?.inTabs
        ? { ...tabsContext, inTabsList: true }
        : {
            inTabs: true,
            inTabsList: true,
            orientation: "horizontal" as const,
            activeValue: "tab-1",
            onSelectTab: () => {},
          };
      const listBody = (
        <TabsList
          variant={listVariant}
          className={cn(
            "w-fit shrink-0",
            tabsContext?.orientation === "vertical" && "flex-col h-fit",
          )}
        >
          <StudioTabsContext.Provider value={listContextValue}>
            {slots?.content ? (
              renderSlotOrFallback(
                "content",
                <span className="px-2 text-[10px] text-muted-foreground">Drop Tabs Trigger</span>,
              )
            ) : (
              <span className="px-2 text-[10px] text-muted-foreground">Drop Tabs Trigger</span>
            )}
          </StudioTabsContext.Provider>
        </TabsList>
      );
      if (tabsContext?.inTabs) {
        return listBody;
      }
      return <Tabs defaultValue="tab-1">{listBody}</Tabs>;
    }
    case "tabs-trigger": {
      const triggerVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || binding.id).text ||
        binding.id;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const iconName = resolvePreviewBinding(source, "icon", "").text.trim();
      const triggerNode = (
        <div
          className="inline-flex"
          onClick={
            !devicePreview
              ? () => tabsContext?.onSelectTab(triggerVal)
              : undefined
          }
        >
          <TabsTrigger
            value={triggerVal}
            disabled={isDisabled}
            onClick={
              devicePreview
                ? () => {
                    if (!isDisabled) {
                      tabsContext?.onSelectTab(triggerVal);
                    }
                  }
                : undefined
            }
            className={cn("text-xs", !devicePreview && "pointer-events-none")}
          >
            {iconName && <StudioLucideIcon name={iconName} className="size-3.5 shrink-0" />}
            <span className="truncate">{labelText || "Tab"}</span>
          </TabsTrigger>
        </div>
      );
      if (tabsContext?.inTabs && tabsContext?.inTabsList) {
        return triggerNode;
      }
      if (tabsContext?.inTabs) {
        return <TabsList>{triggerNode}</TabsList>;
      }
      return (
        <Tabs defaultValue={triggerVal}>
          <TabsList>{triggerNode}</TabsList>
        </Tabs>
      );
    }
    case "tabs-content": {
      const contentVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || "tab-1").text ||
        "tab-1";
      const hasChildren = Boolean(slots?.content?.children.length);
      const fallbackText = resolvePreviewBinding(
        source,
        "label",
        labelText || `${contentVal} tab content`,
      ).text;
      const inner = hasChildren ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="text-xs text-muted-foreground">{fallbackText}</div>
      );
      if (tabsContext?.inTabs) {
        return (
          <TabsContent
            value={contentVal}
            className="flex-1 rounded border border-dashed p-2 text-xs text-muted-foreground overflow-visible"
          >
            {inner}
          </TabsContent>
        );
      }
      return (
        <div
          data-slot="tabs-content"
          className="w-full rounded border border-dashed p-2 text-xs text-muted-foreground"
        >
          {inner}
        </div>
      );
    }
    case "accordion": {
      const hasComposableItems = Boolean(
        slots?.content?.children.some(
          (c) => c.nodeType === "component" && c.componentType === "accordion-item",
        ),
      );
      const selectionModeRaw = resolvePreviewBinding(
        source,
        "selectionMode",
        binding.propMappings?.selectionMode || "single",
      ).text;
      const selectionMode: "single" | "multiple" =
        selectionModeRaw === "multiple" ? "multiple" : "single";
      const isCollapsible = resolvePreviewBool(
        source,
        "collapsible",
        binding.propMappings?.collapsible !== false,
      );

      if (hasComposableItems) {
        const firstItemNode = slots?.content?.children.find(
          (c) => c.nodeType === "component" && c.componentType === "accordion-item",
        );
        const firstItemValue =
          firstItemNode && firstItemNode.nodeType === "component"
            ? firstItemNode.propMappings?.value || firstItemNode.id
            : "acc-1";
        const defaultVal =
          resolvePreviewBinding(source, "defaultValue", "").text.trim() || firstItemValue;
        return (
          <InteractiveComposableAccordion
            defaultValue={defaultVal}
            selectionMode={selectionMode}
            collapsible={isCollapsible}
          >
            {renderSlotOrFallback("content", null)}
          </InteractiveComposableAccordion>
        );
      }

      const items = binding.expandableConfig?.items || [
        { id: "acc-1", label: "Section 1", content: "Expandable content 1" },
        { id: "acc-2", label: "Section 2", content: "Expandable content 2" },
      ];
      return (
        <>
          {!devicePreview && !ctx.readOnly && ctx.studioNode && ctx.onUpdateNode && (
            <LegacyAccordionAutoUpgrader
              studioNode={ctx.studioNode}
              onUpdateNode={ctx.onUpdateNode}
            />
          )}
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
        </>
      );
    }
    case "accordion-item": {
      const itemVal =
        resolvePreviewBinding(source, "value", binding.propMappings?.value || binding.id).text ||
        binding.id;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        Boolean(binding.propMappings?.disabled),
      );
      const itemCtxValue = accordionContext?.inAccordion
        ? { ...accordionContext, inAccordionItem: true, itemValue: itemVal }
        : {
            inAccordion: true,
            inAccordionItem: true,
            itemValue: itemVal,
            selectionMode: "single" as const,
            onToggleItem: () => {},
          };
      const itemEl = (
        <AccordionItem value={itemVal} disabled={isDisabled}>
          <StudioAccordionContext.Provider value={itemCtxValue}>
            {slots?.content ? (
              renderSlotOrFallback("content", null)
            ) : (
              <div className="p-2 text-[10px] text-muted-foreground">
                Drop Accordion Trigger &amp; Content
              </div>
            )}
          </StudioAccordionContext.Provider>
        </AccordionItem>
      );
      if (accordionContext?.inAccordion) {
        return itemEl;
      }
      return (
        <Accordion type="single" collapsible defaultValue={itemVal} className="w-full bg-card px-2">
          {itemEl}
        </Accordion>
      );
    }
    case "accordion-trigger": {
      const triggerEl = (
        <div
          className="w-full"
          onClick={
            !devicePreview && accordionContext?.itemValue
              ? () => accordionContext.onToggleItem(accordionContext.itemValue!)
              : undefined
          }
        >
          <AccordionTrigger
            className={cn("text-xs py-2", !devicePreview && "pointer-events-none")}
          >
            {labelText || "Section Title"}
          </AccordionTrigger>
        </div>
      );
      if (accordionContext?.inAccordion && accordionContext?.inAccordionItem) {
        return triggerEl;
      }
      if (accordionContext?.inAccordion) {
        return <AccordionItem value={binding.id}>{triggerEl}</AccordionItem>;
      }
      return (
        <Accordion type="single" collapsible className="w-full bg-card px-2">
          <AccordionItem value={binding.id}>{triggerEl}</AccordionItem>
        </Accordion>
      );
    }
    case "accordion-content": {
      const hasChildren = Boolean(slots?.content?.children.length);
      const fallbackText = resolvePreviewBinding(
        source,
        "label",
        labelText || "Accordion body",
      ).text;
      const inner = hasChildren ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="text-xs text-muted-foreground">{fallbackText}</div>
      );
      if (accordionContext?.inAccordion && accordionContext?.inAccordionItem) {
        return (
          <AccordionContent className="text-xs text-muted-foreground overflow-visible">
            {inner}
          </AccordionContent>
        );
      }
      return (
        <div
          data-slot="accordion-content"
          className="w-full rounded border border-dashed p-2 text-xs text-muted-foreground"
        >
          {inner}
        </div>
      );
    }
    case "collapsible": {
      const hasComposableParts = Boolean(
        slots?.content?.children.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "collapsible-trigger" ||
              c.componentType === "collapsible-content"),
        ),
      );
      const defaultOpen = resolvePreviewBool(
        source,
        "defaultOpen",
        binding.propMappings?.defaultOpen !== false,
      );
      if (hasComposableParts) {
        return (
          <InteractiveComposableCollapsible defaultOpen={defaultOpen}>
            {renderSlotOrFallback("content", null)}
          </InteractiveComposableCollapsible>
        );
      }
      return (
        <>
          {!devicePreview && !ctx.readOnly && ctx.studioNode && ctx.onUpdateNode && (
            <LegacyCollapsibleAutoUpgrader
              studioNode={ctx.studioNode}
              onUpdateNode={ctx.onUpdateNode}
            />
          )}
          <Collapsible defaultOpen={defaultOpen} className="w-full rounded-md border bg-card p-2">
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
        </>
      );
    }
    case "collapsible-trigger": {
      const triggerEl = (
        <div
          className="w-full"
          onClick={
            !devicePreview && collapsibleContext?.inCollapsible
              ? () => collapsibleContext.onToggle()
              : undefined
          }
        >
          <CollapsibleTrigger
            className={cn(
              "w-full flex items-center justify-between text-xs font-medium py-1",
              !devicePreview && "pointer-events-none",
            )}
          >
            <span>{labelText || "Toggle details"}</span>
            <ChevronDown
              className={cn(
                "w-3.5 h-3.5 text-muted-foreground transition-transform duration-200",
                collapsibleContext?.open && "rotate-180",
              )}
            />
          </CollapsibleTrigger>
        </div>
      );
      if (collapsibleContext?.inCollapsible) {
        return triggerEl;
      }
      return (
        <Collapsible defaultOpen className="w-full rounded-md border bg-card px-2 py-1">
          {triggerEl}
        </Collapsible>
      );
    }
    case "collapsible-content": {
      const hasChildren = Boolean(slots?.content?.children.length);
      const fallbackText = resolvePreviewBinding(
        source,
        "label",
        labelText || "Collapsible content",
      ).text;
      const inner = hasChildren ? (
        renderSlotOrFallback("content", null)
      ) : (
        <div className="text-xs text-muted-foreground border border-dashed rounded p-2">
          {fallbackText}
        </div>
      );
      if (collapsibleContext?.inCollapsible) {
        return (
          <CollapsibleContent className="pt-2 overflow-visible">
            {inner}
          </CollapsibleContent>
        );
      }
      return (
        <div
          data-slot="collapsible-content"
          className="w-full rounded border border-dashed p-2 text-xs text-muted-foreground"
        >
          {inner}
        </div>
      );
    }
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
          {binding.componentType === "dropdown-menu" && (
            <ChevronDown className="size-3.5 shrink-0 opacity-60" />
          )}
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
                (previewTheme?.themeStyle as
                  | typeof LIGHT_PREVIEW_POPOVER_STYLE
                  | undefined) ??
                (previewTheme && !previewTheme.darkPreview
                  ? LIGHT_PREVIEW_POPOVER_STYLE
                  : undefined)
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
          (previewTheme?.themeStyle as
            | typeof LIGHT_PREVIEW_POPOVER_STYLE
            | undefined) ??
          (previewTheme && !previewTheme.darkPreview
            ? LIGHT_PREVIEW_POPOVER_STYLE
            : undefined);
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

      const openOverlayBinding = studioNode?.bindings?.open;
      const runtimeOverlayOpen =
        devicePreview && ctx.previewRuntime
          ? openOverlayBinding?.kind === "state" && openOverlayBinding.stateName
            ? Boolean(
                ctx.previewRuntime.getStateValue(
                  openOverlayBinding.stateName,
                  openOverlayBinding.storeName,
                ),
              )
            : binding.id in ctx.previewRuntime.openOverlays
              ? Boolean(ctx.previewRuntime.openOverlays[binding.id])
              : undefined
          : undefined;
      const handleRuntimeOpenChange =
        devicePreview && ctx.previewRuntime
          ? (nextOpen: boolean) => {
              if (openOverlayBinding?.kind === "state" && openOverlayBinding.stateName) {
                ctx.previewRuntime!.setStateValue(
                  openOverlayBinding.stateName,
                  nextOpen,
                  openOverlayBinding.storeName,
                );
              } else if (binding.id in ctx.previewRuntime!.openOverlays || nextOpen) {
                ctx.previewRuntime!.setOverlayOpen(binding.id, nextOpen);
              }
            }
          : undefined;

      if (binding.componentType === "alert-dialog") {
        const overlayChildren = slots?.overlay?.children || [];
        const hasOverlayHeaderOrTitle = overlayChildren.some(
          (c) =>
            c.nodeType === "component" &&
            (c.componentType === "overlay-header" || c.componentType === "overlay-title"),
        );
        const alertSize = source.overlayConfig?.size === "sm" ? "sm" : "default";
        return (
          <AlertDialog open={runtimeOverlayOpen} onOpenChange={handleRuntimeOpenChange}>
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
                (previewTheme?.themeStyle as
                  | typeof LIGHT_PREVIEW_POPOVER_STYLE
                  | undefined) ??
                (previewTheme && !previewTheme.darkPreview
                  ? LIGHT_PREVIEW_POPOVER_STYLE
                  : undefined)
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
        const rawSide = resolvePreviewBinding(
          source,
          "sheetSide",
          studioNode?.propMappings?.sheetSide ?? source.overlayConfig?.side ?? "right",
        ).text;
        const sheetSide: "top" | "right" | "bottom" | "left" =
          rawSide === "top" || rawSide === "bottom" || rawSide === "left" ? rawSide : "right";
        const showCloseButton = resolvePreviewBool(
          source,
          "showCloseButton",
          studioNode?.propMappings?.showCloseButton ?? true,
        );
        return (
          <Sheet open={runtimeOverlayOpen} onOpenChange={handleRuntimeOpenChange}>
            <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
            <SheetContent side={sheetSide} showCloseButton={showCloseButton}>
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
          <Sheet open={runtimeOverlayOpen} onOpenChange={handleRuntimeOpenChange}>
            <SheetTrigger asChild>{triggerBtn}</SheetTrigger>
            <SheetContent
              side="bottom"
              className="rounded-t-xl"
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
        <Dialog open={runtimeOverlayOpen} onOpenChange={handleRuntimeOpenChange}>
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
    case "menubar": {
      const content = renderSlotOrFallback(
        "content",
        <span className="px-2 text-xs text-muted-foreground">Empty Menubar</span>,
      );
      if (!devicePreview) {
        return <InteractiveStudioMenubar>{content}</InteractiveStudioMenubar>;
      }
      return <Menubar>{content}</Menubar>;
    }
    case "menubar-menu": {
      const trig = renderSlotOrFallback(
        "trigger",
        <span className="px-2 py-1 text-xs font-medium">{labelText || "File"}</span>,
      );
      const content = renderSlotOrFallback("content", null);
      const val =
        resolvePreviewBinding(
          source,
          "value",
          studioNode?.propMappings?.value ?? labelText.toLowerCase(),
        ).text || binding.id;
      if (!devicePreview) {
        return (
          <InteractiveStudioMenubarMenu
            menuValue={val}
            trigger={trig}
            content={content}
            parentCtx={ctx.menubarContext}
          />
        );
      }
      return (
        <MenubarMenu value={val || undefined}>
          {trig}
          {content}
        </MenubarMenu>
      );
    }
    case "menubar-trigger": {
      const text = resolvePreviewBinding(source, "label", labelText || "File").text;
      if (!devicePreview) {
        const isMenuOpen = Boolean(ctx.menubarContext?.inMenu && ctx.menubarContext?.isMenuOpen);
        return (
          <span
            data-slot="menubar-trigger"
            data-state={isMenuOpen ? "open" : "closed"}
            onClick={
              ctx.menubarContext?.inMenu && ctx.menubarContext.menuValue
                ? () => ctx.menubarContext?.onToggleMenu(ctx.menubarContext.menuValue!)
                : undefined
            }
            className={cn(
              "rounded-sm px-2 py-1 text-xs font-medium flex items-center select-none cursor-pointer",
              isMenuOpen && "bg-accent text-accent-foreground",
            )}
          >
            {text}
          </span>
        );
      }
      return <MenubarTrigger>{text}</MenubarTrigger>;
    }
    case "menubar-content": {
      const body = renderSlotOrFallback("content", null);
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-content"
            className="bg-popover text-popover-foreground min-w-44 rounded-md border p-1 shadow-md"
          >
            {body}
          </div>
        );
      }
      return <MenubarContent>{body}</MenubarContent>;
    }
    case "menubar-group": {
      const body = renderSlotOrFallback("content", null);
      if (!devicePreview) {
        return <div data-slot="menubar-group">{body}</div>;
      }
      return <MenubarGroup>{body}</MenubarGroup>;
    }
    case "menubar-label": {
      const text = resolvePreviewBinding(source, "label", labelText || "Label").text;
      const inset = resolvePreviewBool(source, "inset", studioNode?.propMappings?.inset ?? false);
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-label"
            className={cn("px-2 py-1 text-xs font-medium", inset && "pl-7")}
          >
            {text}
          </div>
        );
      }
      return <MenubarLabel inset={inset}>{text}</MenubarLabel>;
    }
    case "menubar-item": {
      const text = resolvePreviewBinding(source, "label", labelText || "Item").text;
      const shortcut = resolvePreviewBinding(
        source,
        "shortcut",
        studioNode?.propMappings?.shortcut ?? "",
      ).text;
      const inset = resolvePreviewBool(source, "inset", studioNode?.propMappings?.inset ?? false);
      const isDestructive = binding.variant === "destructive";
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-item"
            className={cn(
              "flex items-center gap-2 rounded-sm px-2 py-1.5 text-xs select-none",
              inset && "pl-7",
              isDestructive && "text-destructive",
              isDisabled && "opacity-50",
            )}
          >
            <span>{text}</span>
            {shortcut && (
              <span className="ml-auto text-xs tracking-widest text-muted-foreground">
                {shortcut}
              </span>
            )}
          </div>
        );
      }
      return (
        <MenubarItem
          inset={inset}
          variant={isDestructive ? "destructive" : "default"}
          disabled={isDisabled}
        >
          {text}
          {shortcut && <MenubarShortcut>{shortcut}</MenubarShortcut>}
        </MenubarItem>
      );
    }
    case "menubar-checkbox-item": {
      const text = resolvePreviewBinding(source, "label", labelText || "Option").text;
      const checked = resolvePreviewBool(
        source,
        "checked",
        studioNode?.propMappings?.defaultChecked ?? false,
      );
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-checkbox-item"
            className="flex items-center gap-2 rounded-sm py-1.5 pl-7 pr-2 text-xs select-none"
          >
            <span>{text}</span>
          </div>
        );
      }
      return (
        <MenubarCheckboxItem checked={checked} disabled={isDisabled}>
          {text}
        </MenubarCheckboxItem>
      );
    }
    case "menubar-radio-group": {
      const body = renderSlotOrFallback("content", null);
      const val = resolvePreviewBinding(source, "value", "").text;
      if (!devicePreview) {
        return <div data-slot="menubar-radio-group">{body}</div>;
      }
      return <MenubarRadioGroup value={val || undefined}>{body}</MenubarRadioGroup>;
    }
    case "menubar-radio-item": {
      const text = resolvePreviewBinding(source, "label", labelText || "Option").text;
      const val = resolvePreviewBinding(
        source,
        "value",
        studioNode?.propMappings?.value ?? (labelText || "option"),
      ).text;
      const isDisabled = resolvePreviewBool(
        source,
        "disabled",
        studioNode?.propMappings?.disabled ?? false,
      );
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-radio-item"
            className="flex items-center gap-2 rounded-sm py-1.5 pl-7 pr-2 text-xs select-none"
          >
            <span>{text}</span>
          </div>
        );
      }
      return (
        <MenubarRadioItem value={val} disabled={isDisabled}>
          {text}
        </MenubarRadioItem>
      );
    }
    case "menubar-separator": {
      if (!devicePreview) {
        return <div data-slot="menubar-separator" className="-mx-1 my-1 h-px bg-border" />;
      }
      return <MenubarSeparator />;
    }
    case "menubar-shortcut": {
      const text = resolvePreviewBinding(source, "label", labelText || "⌘T").text;
      if (!devicePreview) {
        return (
          <span
            data-slot="menubar-shortcut"
            className="ml-auto text-xs tracking-widest text-muted-foreground"
          >
            {text}
          </span>
        );
      }
      return <MenubarShortcut>{text}</MenubarShortcut>;
    }
    case "menubar-sub": {
      const trig = renderSlotOrFallback("trigger", null);
      const content = renderSlotOrFallback("content", null);
      if (!devicePreview) {
        return (
          <InteractiveStudioMenubarSub
            trigger={trig}
            content={content}
            parentCtx={ctx.menubarContext}
          />
        );
      }
      return (
        <MenubarSub>
          {trig}
          {content}
        </MenubarSub>
      );
    }
    case "menubar-sub-trigger": {
      const text = resolvePreviewBinding(source, "label", labelText || "Share").text;
      const inset = resolvePreviewBool(source, "inset", studioNode?.propMappings?.inset ?? false);
      if (!devicePreview) {
        const isSubOpen = Boolean(ctx.menubarContext?.inSub && ctx.menubarContext?.isSubOpen);
        return (
          <div
            data-slot="menubar-sub-trigger"
            data-state={isSubOpen ? "open" : "closed"}
            onClick={
              ctx.menubarContext?.inSub ? () => ctx.menubarContext?.onToggleSub?.() : undefined
            }
            className={cn(
              "flex items-center rounded-sm px-2 py-1.5 text-xs select-none cursor-pointer",
              inset && "pl-7",
              isSubOpen && "bg-accent text-accent-foreground",
            )}
          >
            {text}
          </div>
        );
      }
      return <MenubarSubTrigger inset={inset}>{text}</MenubarSubTrigger>;
    }
    case "menubar-sub-content": {
      const body = renderSlotOrFallback("content", null);
      if (!devicePreview) {
        return (
          <div
            data-slot="menubar-sub-content"
            className="bg-popover text-popover-foreground min-w-36 rounded-md border p-1 shadow-md"
          >
            {body}
          </div>
        );
      }
      return <MenubarSubContent>{body}</MenubarSubContent>;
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
