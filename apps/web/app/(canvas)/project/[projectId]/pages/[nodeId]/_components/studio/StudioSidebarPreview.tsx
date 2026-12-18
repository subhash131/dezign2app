"use client";

import React, { createContext, useState } from "react";
import {
  SectionComponentBinding,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
} from "@workspace/canvas";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarSeparator,
} from "@workspace/ui/components/sidebar";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  Search,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { resolveSidebarDisplayGroups } from "./studioLayoutUtils";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
} from "./studioBindingPreview";
import { resolveSidebarLucideIcon } from "./studioSidebarIcons";

export const StudioSidebarPreviewContext = createContext<{
  collapsed: boolean;
  toggle: () => void;
  side: "left" | "right";
} | null>(null);

interface StudioSidebarPreviewProps {
  binding: SectionComponentBinding;
  studioNode?: StudioComponentNode;
  fillContainerWidth?: boolean;
  disableWidthTransition?: boolean;
  readOnly?: boolean;
  devicePreview?: boolean;
  renderSlotFrame?: (slotFrame: StudioFrameNode, slotKey: string) => React.ReactNode;
  onNavigateRoute?: (href: string) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<StudioNode>) => void;
}

export function StudioSidebarPreview({
  binding,
  studioNode,
  fillContainerWidth,
  disableWidthTransition = false,
  readOnly = false,
  devicePreview = false,
  renderSlotFrame,
  onNavigateRoute,
  onUpdateNode,
}: StudioSidebarPreviewProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [draftGroupLabel, setDraftGroupLabel] = useState("");
  const canEditGroupLabel = Boolean(!readOnly && !devicePreview && onUpdateNode && studioNode);

  const source: StudioComponentNode | SectionComponentBinding = studioNode ?? binding;
  const pm = source.propMappings || {};
  const labelText = binding.label || binding.name || "Sidebar";

  const title = resolvePreviewBinding(
    source,
    "sidebarTitle",
    pm.sidebarTitle || labelText || "Workspace",
  ).text;
  const subtitle = resolvePreviewBinding(
    source,
    "sidebarSubtitle",
    pm.sidebarSubtitle || "",
  ).text;

  const rawVariant = resolvePreviewBinding(
    source,
    "sidebarVariant",
    pm.sidebarVariant || (binding.variant === "floating" || binding.variant === "inset" ? binding.variant : "sidebar"),
  ).text;
  const variant: "sidebar" | "floating" | "inset" =
    rawVariant === "floating" || rawVariant === "inset" ? rawVariant : "sidebar";

  const rawSide = resolvePreviewBinding(
    source,
    "sidebarSide",
    pm.sidebarSide || "left",
  ).text;
  const side: "left" | "right" = rawSide === "right" ? "right" : "left";

  const rawCollapsible = resolvePreviewBinding(
    source,
    "sidebarCollapsible",
    pm.sidebarCollapsible || "icon",
  ).text;
  const collapsible: "icon" | "offcanvas" | "none" =
    rawCollapsible === "offcanvas" || rawCollapsible === "none" ? rawCollapsible : "icon";

  const showSearch = resolvePreviewBool(
    source,
    "sidebarShowSearch",
    pm.sidebarShowSearch ?? false,
  );
  const showTrigger = resolvePreviewBool(
    source,
    "sidebarShowTrigger",
    pm.sidebarShowTrigger ?? true,
  );
  const showRail = resolvePreviewBool(
    source,
    "sidebarShowRail",
    pm.sidebarShowRail ?? true,
  );

  const slots = studioNode?.slots;
  const hasSlotGroups = Boolean(
    slots?.content?.children.some(
      (c) => c.nodeType === "component" && c.componentType === "sidebar-group",
    ),
  );
  const groups = resolveSidebarDisplayGroups(binding, hasSlotGroups);
  const isInteractiveEdit = !readOnly && !devicePreview;

  const hasHeaderSlot = Boolean(
    slots?.header &&
      renderSlotFrame &&
      (slots.header.children.length > 0 || isInteractiveEdit),
  );
  const hasContentSlot = Boolean(
    slots?.content &&
      renderSlotFrame &&
      (slots.content.children.length > 0 || isInteractiveEdit),
  );
  const hasFooterSlot = Boolean(
    slots?.footer &&
      renderSlotFrame &&
      (slots.footer.children.length > 0 || isInteractiveEdit),
  );
  const showBrandHeader =
    pm.sidebarShowBrandHeader ?? !(slots?.header && slots.header.children.length > 0);

  const isIconCollapsed = collapsible === "icon" && collapsed;
  const isOffcanvasCollapsed = collapsible === "offcanvas" && collapsed;
  const stretchExpandedWidth =
    !isIconCollapsed &&
    (fillContainerWidth ??
      Boolean(studioNode && studioNode.layout?.widthMode !== "hug"));

  const providerStyle = {
    "--sidebar-width": isIconCollapsed
      ? "3.25rem"
      : stretchExpandedWidth
        ? "100%"
        : "15.5rem",
    "--sidebar-width-icon": "3.25rem",
  } as React.ComponentProps<typeof SidebarProvider>["style"];

  if (isOffcanvasCollapsed) {
    return (
      <SidebarProvider
        className={cn(
          "min-h-0 h-full w-auto",
          side === "right" && "justify-end",
        )}
        style={providerStyle}
      >
        <div className="h-full p-2 flex items-start">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed(false);
            }}
            className="h-7 px-2 text-xs gap-1.5"
            title="Open Sidebar"
          >
            {side === "right" ? (
              <PanelRightOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            )}
            <span>Sidebar</span>
          </Button>
        </div>
      </SidebarProvider>
    );
  }

  return (
    <SidebarProvider
      className={cn(
        "min-h-0 h-full relative",
        stretchExpandedWidth ? "w-full" : "w-auto",
        side === "right" && "justify-end",
        variant === "inset" && "bg-sidebar/40 p-1.5",
      )}
      style={providerStyle}
    >
      <div
        data-state={isIconCollapsed ? "collapsed" : "expanded"}
        data-collapsible={isIconCollapsed ? "icon" : ""}
        data-variant={variant}
        data-side={side}
        className={cn(
          "group relative h-full flex",
          stretchExpandedWidth && "w-full min-w-0",
          side === "right" && "ml-auto",
        )}
      >
        <StudioSidebarPreviewContext.Provider
          value={{
            collapsed,
            toggle: () => setCollapsed((prev) => !prev),
            side,
          }}
        >
        <Sidebar
          collapsible="none"
          variant={variant}
          side={side}
          className={cn(
            "relative h-full",
            !disableWidthTransition && "transition-[width] duration-200 ease-linear",
            isIconCollapsed
              ? "w-13"
              : stretchExpandedWidth
                ? "flex-1 min-w-0 w-full"
                : "w-62",
            variant === "floating"
              ? "rounded-xl border border-sidebar-border shadow-md m-1.5 h-[calc(100%-0.75rem)]"
              : variant === "inset"
                ? "rounded-lg border border-sidebar-border/70 bg-sidebar"
                : side === "right"
                  ? "border-l border-sidebar-border"
                  : "border-r border-sidebar-border",
          )}
        >
          <SidebarHeader className="gap-2">
            {showBrandHeader && (
              <SidebarMenu>
                <SidebarMenuItem>
                  <div className="flex items-center justify-between gap-1.5 px-1 py-0.5">
                    <SidebarMenuButton
                      size="lg"
                      tooltip={title}
                      className={cn(
                        "flex-1 min-w-0",
                        isIconCollapsed && "justify-center px-0",
                      )}
                    >
                      <div className="flex aspect-square size-7 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground shrink-0">
                        {side === "right" ? (
                          <PanelRight className="size-3.5" />
                        ) : (
                          <PanelLeft className="size-3.5" />
                        )}
                      </div>
                      {!isIconCollapsed && (
                        <div className="grid flex-1 text-left text-xs leading-tight min-w-0">
                          <span className="truncate font-semibold">{title}</span>
                          {subtitle && (
                            <span className="truncate text-[10px] text-sidebar-foreground/70">
                              {subtitle}
                            </span>
                          )}
                        </div>
                      )}
                    </SidebarMenuButton>

                    {showTrigger && collapsible !== "none" && !isIconCollapsed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollapsed(true);
                        }}
                        title="Collapse Sidebar"
                        className="h-6 w-6 rounded-md hover:bg-sidebar-accent hover:text-sidebar-accent-foreground text-sidebar-foreground/70 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        {side === "right" ? (
                          <PanelRightClose className="w-3.5 h-3.5" />
                        ) : (
                          <PanelLeftClose className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {showTrigger && collapsible !== "none" && isIconCollapsed && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCollapsed(false);
                        }}
                        title="Expand Sidebar"
                        className="h-6 w-6 rounded-md hover:bg-sidebar-accent hover:text-sidebar-accent-foreground text-sidebar-foreground/70 flex items-center justify-center cursor-pointer"
                      >
                        {side === "right" ? (
                          <PanelRightOpen className="w-3.5 h-3.5" />
                        ) : (
                          <PanelLeftOpen className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </SidebarMenuItem>
              </SidebarMenu>
            )}

            {!showBrandHeader && showTrigger && collapsible !== "none" && isIconCollapsed && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCollapsed(false);
                  }}
                  title="Expand Sidebar"
                  className="h-6 w-6 rounded-md hover:bg-sidebar-accent hover:text-sidebar-accent-foreground text-sidebar-foreground/70 flex items-center justify-center cursor-pointer"
                >
                  {side === "right" ? (
                    <PanelRightOpen className="w-3.5 h-3.5" />
                  ) : (
                    <PanelLeftOpen className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}

            {showSearch && !isIconCollapsed && (
              <div className="relative px-1">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2 pointer-events-none" />
                <SidebarInput
                  readOnly={!devicePreview}
                  value={devicePreview ? searchQuery : ""}
                  onChange={devicePreview ? (e) => setSearchQuery(e.target.value) : undefined}
                  placeholder="Search..."
                  className={cn("h-7 pl-7 text-xs", !devicePreview && "pointer-events-none")}
                />
              </div>
            )}

            {hasHeaderSlot && !isIconCollapsed && (
              <div className="px-0.5 pt-0.5">
                {renderSlotFrame!(slots!.header!, "header")}
              </div>
            )}
          </SidebarHeader>

          {(showBrandHeader || showSearch || hasHeaderSlot) && <SidebarSeparator />}

          <SidebarContent>
            {groups.map((grp, grpIdx) => {
              const normalizedQuery = devicePreview ? searchQuery.trim().toLowerCase() : "";
              const visibleItems = normalizedQuery
                ? grp.items.filter((item) =>
                    item.name.toLowerCase().includes(normalizedQuery),
                  )
                : grp.items;
              return (
              <SidebarGroup key={grp.id}>
                {!isIconCollapsed && (
                  <SidebarGroupLabel
                    className={cn(
                      "justify-between gap-1",
                      !devicePreview && "pointer-events-auto",
                    )}
                  >
                    {editingGroupId === grp.id && canEditGroupLabel && studioNode && onUpdateNode ? (() => {
                      const commitGroupLabel = () => {
                        setEditingGroupId(null);
                        onUpdateNode(studioNode.id, {
                          propMappings: {
                            ...pm,
                            sidebarGroups: groups.map((g) =>
                              g.id === grp.id ? { ...g, label: draftGroupLabel } : g,
                            ),
                          },
                        });
                      };
                      return (
                        <input
                          autoFocus
                          value={draftGroupLabel}
                          onChange={(e) => setDraftGroupLabel(e.target.value)}
                          onBlur={commitGroupLabel}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") {
                              commitGroupLabel();
                            } else if (e.key === "Escape") {
                              setEditingGroupId(null);
                              setDraftGroupLabel(grp.label);
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="w-full min-w-[40px] px-1 py-0.5 rounded border border-primary bg-background text-foreground text-xs outline-none"
                        />
                      );
                    })() : (
                      <span
                        className={cn("truncate", canEditGroupLabel && "cursor-text")}
                        onDoubleClick={
                          canEditGroupLabel
                            ? (e) => {
                                e.stopPropagation();
                                setDraftGroupLabel(grp.label);
                                setEditingGroupId(grp.id);
                              }
                            : undefined
                        }
                        title={canEditGroupLabel ? "Double-click to edit" : undefined}
                      >
                        {grp.label}
                      </span>
                    )}
                    {!devicePreview && grp.mode === "dynamic" && (
                      <span className="text-[9px] font-mono text-sky-400">
                        {grp.bindingName ? `{${grp.bindingName}}` : "dynamic"}
                      </span>
                    )}
                  </SidebarGroupLabel>
                )}

                <SidebarGroupContent>
                  <SidebarMenu className={isIconCollapsed ? "items-center" : undefined}>
                    {visibleItems.length > 0 ? (
                      visibleItems.map((item, idx) => {
                        const ItemIcon = resolveSidebarLucideIcon(
                          item.icon,
                          grpIdx * 3 + idx,
                        );
                        const isAction =
                          item.itemType === "action" ||
                          Boolean(item.actionId || item.actionName);
                        const hasSubItems =
                          !isIconCollapsed &&
                          Array.isArray(item.subItems) &&
                          item.subItems.length > 0;

                        return (
                          <SidebarMenuItem key={item.id || idx}>
                            <SidebarMenuButton
                              isActive={Boolean(item.isActive)}
                              tooltip={item.name}
                              onClick={
                                devicePreview && item.link && onNavigateRoute
                                  ? () => onNavigateRoute(item.link!)
                                  : undefined
                              }
                              className={cn(
                                isIconCollapsed && "justify-center px-2",
                              )}
                            >
                              <ItemIcon className="size-4 shrink-0" />
                              {!isIconCollapsed && (
                                <span className="truncate">{item.name}</span>
                              )}
                            </SidebarMenuButton>

                            {!isIconCollapsed && item.badge && (
                              <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>
                            )}
                            {!isIconCollapsed && !devicePreview && !item.badge && isAction && (
                              <SidebarMenuBadge className="text-[9px] font-mono text-amber-400">
                                action
                              </SidebarMenuBadge>
                            )}

                            {hasSubItems && (
                              <SidebarMenuSub>
                                {item.subItems!.map((sub, subIdx) => (
                                  <SidebarMenuSubItem key={sub.id || subIdx}>
                                    <SidebarMenuSubButton
                                      asChild
                                      onClick={
                                        devicePreview && sub.link && onNavigateRoute
                                          ? () => onNavigateRoute(sub.link!)
                                          : undefined
                                      }
                                    >
                                      <span className="cursor-pointer truncate">
                                        {sub.name}
                                      </span>
                                    </SidebarMenuSubButton>
                                  </SidebarMenuSubItem>
                                ))}
                              </SidebarMenuSub>
                            )}
                          </SidebarMenuItem>
                        );
                      })
                    ) : grp.mode === "dynamic" ? (
                      !isIconCollapsed && (
                        <div className="px-2 py-1.5 mx-1 rounded border border-dashed border-sidebar-border text-[10px] text-sidebar-foreground/70 flex items-center justify-between">
                          <span>Dynamic items</span>
                          {!devicePreview && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                              {grp.bindingName || "store"}
                            </Badge>
                          )}
                        </div>
                      )
                    ) : (
                      !isIconCollapsed && (
                        <div className="px-2 py-1 text-[10px] text-sidebar-foreground/60">
                          No items
                        </div>
                      )
                    )}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
              );
            })}

            {hasContentSlot && !isIconCollapsed && (
              <SidebarGroup>
                <SidebarGroupContent>
                  {renderSlotFrame!(slots!.content!, "content")}
                </SidebarGroupContent>
              </SidebarGroup>
            )}
          </SidebarContent>

          {hasFooterSlot && !isIconCollapsed && (
            <>
              <SidebarSeparator />
              <SidebarFooter>
                {renderSlotFrame!(slots!.footer!, "footer")}
              </SidebarFooter>
            </>
          )}
        </Sidebar>
        </StudioSidebarPreviewContext.Provider>

        {showRail && collapsible !== "none" && (
          <button
            type="button"
            aria-label="Toggle Sidebar Rail"
            title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed((prev) => !prev);
            }}
            className={cn(
              "absolute inset-y-0 z-20 w-2 cursor-ew-resize transition-colors hover:bg-sidebar-ring/30",
              side === "right" ? "left-0" : "right-0",
            )}
          />
        )}
      </div>
    </SidebarProvider>
  );
}
