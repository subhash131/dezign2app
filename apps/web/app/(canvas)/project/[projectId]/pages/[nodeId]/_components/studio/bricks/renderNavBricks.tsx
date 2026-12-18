"use client";

import React from "react";
import { cn } from "@workspace/ui/lib/utils";
import { Badge } from "@workspace/ui/components/badge";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@workspace/ui/components/sidebar";
import {
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelTop,
} from "lucide-react";
import { resolveTopbarDisplayItems } from "../studioLayoutUtils";
import { StudioSidebarPreview, StudioSidebarPreviewContext } from "../StudioSidebarPreview";
import { resolveSidebarLucideIcon } from "../studioSidebarIcons";
import {
  resolvePreviewBinding,
  resolvePreviewBool,
} from "../studioBindingPreview";
import type { StudioBrickRenderContext } from "./brickRendererTypes";
import { InlineBrickText } from "./InlineBrickText";

class SafeSidebarMenuButton extends React.Component<
  {
    isActive?: boolean;
    tooltip?: string;
    onClick?: (e: React.MouseEvent) => void;
    children: React.ReactNode;
  },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          data-slot="sidebar-menu-button"
          data-active={this.props.isActive ? "true" : undefined}
          onClick={this.props.onClick}
          className="flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer"
        >
          {this.props.children}
        </div>
      );
    }
    return (
      <SidebarMenuButton
        isActive={this.props.isActive}
        tooltip={this.props.tooltip}
        onClick={this.props.onClick}
      >
        {this.props.children}
      </SidebarMenuButton>
    );
  }
}

export function StudioSidebarTriggerBrick({ label }: { label?: string }) {
  const ctx = React.useContext(StudioSidebarPreviewContext);
  const side = ctx?.side ?? "left";
  const collapsed = ctx?.collapsed ?? false;

  return (
    <button
      type="button"
      onClick={(e) => {
        if (ctx) {
          e.stopPropagation();
          ctx.toggle();
        }
      }}
      title={label || (collapsed ? "Expand Sidebar" : "Collapse Sidebar")}
      aria-label={label || "Toggle Sidebar"}
      className="h-7 w-7 rounded-md border border-sidebar-border/60 bg-background/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground text-sidebar-foreground/80 flex items-center justify-center shrink-0 cursor-pointer"
    >
      {ctx ? (
        side === "right" ? (
          collapsed ? <PanelRightOpen className="w-3.5 h-3.5" /> : <PanelRightClose className="w-3.5 h-3.5" />
        ) : collapsed ? (
          <PanelLeftOpen className="w-3.5 h-3.5" />
        ) : (
          <PanelLeftClose className="w-3.5 h-3.5" />
        )
      ) : (
        <PanelLeft className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

/**
 * Renders navigation and application shell Studio bricks (`topbar`, `sidebar`,
 * `sidebar-group`, `sidebar-item`, `sidebar-trigger`).
 */
export function renderNavBrick(ctx: StudioBrickRenderContext): React.ReactNode | undefined {
  const {
    binding,
    studioNode,
    source,
    labelText,
    devicePreview,
    readOnly,
    slots,
    fillSidebarWidth,
    disableSidebarWidthTransition,
    renderSlotOrFallback,
    renderSlotFrame,
    onNavigateRoute,
  } = ctx;

  switch (binding.componentType) {
    case "topbar": {
      const pm = binding.propMappings || {};
      const title = resolvePreviewBinding(source, "topbarTitle", pm.topbarTitle || labelText || "App Header").text;
      const navItems = resolveTopbarDisplayItems(binding);
      const showAuth = resolvePreviewBool(source, "showAuthButtons", pm.showAuthButtons ?? true);
      const signInText = pm.signInText || "Sign In";
      const registerText = pm.registerText || "Register";
      return (
        <div className="w-full h-full rounded-md border bg-card px-3 py-2 flex items-center justify-between gap-3 overflow-hidden">
          <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
            <PanelTop className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <InlineBrickText
              ctx={ctx}
              propKey="topbarTitle"
              target="propMapping"
              value={title}
              className="truncate"
            />
            {!devicePreview && pm.topbarNavMode === "dynamic" && (
              <Badge variant="outline" className="text-[9px] px-1 py-0">
                Dynamic
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3 overflow-x-auto min-w-0">
            {navItems.map((item, idx) =>
              devicePreview ? (
                <button
                  key={item.id || idx}
                  type="button"
                  onClick={() => item.link && onNavigateRoute?.(item.link)}
                  className="text-[11px] text-muted-foreground hover:text-foreground font-medium whitespace-nowrap cursor-pointer transition-colors"
                >
                  {item.name}
                </button>
              ) : (
                <span
                  key={item.id || idx}
                  className="text-[11px] text-muted-foreground font-medium whitespace-nowrap"
                >
                  {item.name}
                </span>
              ),
            )}
          </div>
          {showAuth && (
            <div className="flex items-center gap-1.5 shrink-0">
              {devicePreview ? (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigateRoute?.("/login")}
                    className="px-2 py-0.5 rounded border text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition-colors"
                  >
                    {signInText}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateRoute?.("/register")}
                    className="px-2 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-medium hover:opacity-90 cursor-pointer transition-opacity"
                  >
                    {registerText}
                  </button>
                </>
              ) : (
                <>
                  <span className="px-2 py-0.5 rounded border text-[10px] text-muted-foreground">
                    {signInText}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-medium">
                    {registerText}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      );
    }
    case "sidebar": {
      return (
        <StudioSidebarPreview
          binding={binding}
          studioNode={studioNode}
          fillContainerWidth={fillSidebarWidth}
          disableWidthTransition={disableSidebarWidthTransition}
          readOnly={readOnly}
          devicePreview={devicePreview}
          renderSlotFrame={renderSlotFrame}
          onNavigateRoute={onNavigateRoute}
          onUpdateNode={ctx.onUpdateNode}
        />
      );
    }
    case "sidebar-group": {
      const pm = source.propMappings || {};
      const groupLabel = resolvePreviewBinding(
        source,
        "sidebarGroupLabel",
        pm.sidebarGroupLabel || labelText || "Group",
      ).text;
      const hasHeaderSlot = Boolean(slots?.header);
      const showHeaderSlot = Boolean(slots?.header && slots.header.children.length > 0);
      return (
        <SidebarGroup className="p-1">
          {hasHeaderSlot ? (
            showHeaderSlot ? (
              <SidebarGroupLabel
                className={cn(
                  "justify-between gap-1 px-1.5 h-6 text-[11px]",
                  !devicePreview && "pointer-events-auto",
                )}
              >
                {renderSlotOrFallback("header", null)}
              </SidebarGroupLabel>
            ) : null
          ) : (
            groupLabel && (
              <SidebarGroupLabel
                className={cn(
                  "justify-between gap-1 px-1.5 h-6 text-[11px]",
                  !devicePreview && "pointer-events-auto",
                )}
              >
                <InlineBrickText
                  ctx={ctx}
                  propKey="sidebarGroupLabel"
                  target="propMapping"
                  value={groupLabel}
                  className="truncate"
                />
              </SidebarGroupLabel>
            )
          )}
          <SidebarGroupContent>
            {slots?.content ? (
              renderSlotOrFallback("content", null)
            ) : devicePreview ? null : (
              <div className="px-2 py-1.5 rounded border border-dashed border-sidebar-border text-[10px] text-sidebar-foreground/60 text-center">
                Drop items, text, or inputs here
              </div>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      );
    }
    case "sidebar-item": {
      const pm = source.propMappings || {};
      const itemLabel = resolvePreviewBinding(
        source,
        "label",
        labelText || "Menu Item",
      ).text;
      const itemBadge = resolvePreviewBinding(
        source,
        "sidebarItemBadge",
        pm.sidebarItemBadge || "",
      ).text;
      const itemActive = resolvePreviewBool(
        source,
        "sidebarItemActive",
        pm.sidebarItemActive ?? false,
      );
      const ItemIcon = resolveSidebarLucideIcon(pm.sidebarItemIcon, 0);
      const linkTo = studioNode?.linkTo;
      return (
        <SidebarMenu>
          <SidebarMenuItem>
            <SafeSidebarMenuButton
              isActive={itemActive}
              tooltip={itemLabel}
              onClick={
                devicePreview && linkTo && onNavigateRoute
                  ? () => onNavigateRoute(linkTo)
                  : undefined
              }
            >
              <ItemIcon className="size-4 shrink-0" />
              <span className="truncate">{itemLabel}</span>
            </SafeSidebarMenuButton>
            {itemBadge && <SidebarMenuBadge>{itemBadge}</SidebarMenuBadge>}
          </SidebarMenuItem>
        </SidebarMenu>
      );
    }
    case "sidebar-trigger": {
      return <StudioSidebarTriggerBrick label={labelText} />;
    }
    default:
      return undefined;
  }
}
