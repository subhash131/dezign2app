"use client";

import React, { useState } from "react";
import {
  ComponentBindingType,
  LEGO_COMPONENT_REGISTRY,
  SidebarGroupConfig,
  SidebarStaticItem,
  SidebarSubItem,
  StudioComponentNode,
  StudioNode,
  buildDefaultStudioNode,
  createDefaultSidebarSlots,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { Badge } from "@workspace/ui/components/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  ArrowDown,
  ArrowUp,
  Box,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import { STUDIO_SIDEBAR_ICON_NAMES } from "./studioSidebarIcons";
import { buildSidebarFakeDataPatch } from "./studioFakeData";

const SLOT_COMPONENT_QUICK_TYPES: Array<{ type: ComponentBindingType; label: string }> = [
  { type: "sidebar-group", label: "Sidebar Group" },
  { type: "sidebar-item", label: "Sidebar Item" },
  { type: "sidebar-trigger", label: "Sidebar Trigger" },
  { type: "button", label: "Button" },
  { type: "input", label: "Input" },
  { type: "text", label: "Text" },
  { type: "badge", label: "Badge" },
  { type: "avatar", label: "Avatar" },
  { type: "card", label: "Card" },
  { type: "separator", label: "Separator" },
  { type: "switch", label: "Switch" },
  { type: "select", label: "Select" },
  { type: "dropdown-menu", label: "Dropdown Menu" },
  { type: "collapsible", label: "Collapsible" },
  { type: "stack-v", label: "Stack (V)" },
  { type: "stack-h", label: "Stack (H)" },
  { type: "div", label: "Div" },
];

const EXTRA_SLOT_TYPES = Object.values(LEGO_COMPONENT_REGISTRY)
  .filter(
    (spec) =>
      spec.type !== "sidebar" &&
      spec.type !== "topbar" &&
      spec.type !== "custom" &&
      spec.type !== "children-slot" &&
      !SLOT_COMPONENT_QUICK_TYPES.some((q) => q.type === spec.type),
  )
  .map((spec) => ({ type: spec.type, label: spec.label }));

const ALL_ADDABLE_SLOT_COMPONENTS = [...SLOT_COMPONENT_QUICK_TYPES, ...EXTRA_SLOT_TYPES];

interface StudioSidebarInspectorProps {
  selectedNode: StudioComponentNode;
  appRouterEntries: AppRouterTreeEntry[];
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onSelectNode?: (nodeId: string) => void;
}

export function StudioSidebarInspector({
  selectedNode,
  appRouterEntries,
  onUpdateNode,
  onSelectNode,
}: StudioSidebarInspectorProps) {
  const pm = selectedNode.propMappings || {};
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [slotAddSelection, setSlotAddSelection] = useState<Record<string, ComponentBindingType>>({
    header: "button",
    content: "sidebar-group",
    footer: "avatar",
  });

  const patchPm = (patch: Record<string, unknown>, extraNodePatch?: Partial<StudioComponentNode>) => {
    onUpdateNode(selectedNode.id, {
      ...(extraNodePatch || {}),
      propMappings: {
        ...pm,
        ...patch,
      },
    });
  };

  const resolvedSlots = createDefaultSidebarSlots(selectedNode.id, selectedNode.slots);

  const hasSlotGroups = Boolean(
    resolvedSlots.content?.children.some(
      (c) => c.nodeType === "component" && c.componentType === "sidebar-group",
    ),
  );

  const groups: SidebarGroupConfig[] =
    pm.sidebarGroups && pm.sidebarGroups.length > 0
      ? pm.sidebarGroups
      : hasSlotGroups || (Array.isArray(pm.sidebarGroups) && pm.sidebarGroups.length === 0)
        ? []
        : [
            {
              id: "grp-main",
              label: "Navigation",
              mode: "static",
              items:
                pm.sidebarStaticItems && pm.sidebarStaticItems.length > 0
                  ? pm.sidebarStaticItems
                  : [
                      { id: "nav-1", name: "Dashboard", link: "/dashboard", icon: "LayoutDashboard" },
                      { id: "nav-2", name: "Settings", link: "/settings", icon: "Settings" },
                    ],
            },
          ];

  const handleConvertGroupsToNodes = () => {
    if (groups.length === 0) return;
    const contentSlot = resolvedSlots.content!;
    const convertedGroups: StudioComponentNode[] = groups.map((grp, gIdx) => {
      const grpNode = buildDefaultStudioNode({
        id: `node-${Date.now()}-grp-${gIdx}-${Math.random().toString(36).slice(2, 5)}`,
        name: grp.label || "Group",
        componentType: "sidebar-group",
      });
      if (grpNode.nodeType !== "component") {
        throw new Error("Expected sidebar-group component node");
      }
      const itemNodes: StudioComponentNode[] = (grp.items || []).map((it, iIdx) => {
        const itemNode = buildDefaultStudioNode({
          id: `node-${Date.now()}-item-${gIdx}-${iIdx}-${Math.random().toString(36).slice(2, 5)}`,
          name: it.name || "Menu Item",
          componentType: "sidebar-item",
        });
        if (itemNode.nodeType !== "component") {
          throw new Error("Expected sidebar-item component node");
        }
        return {
          ...itemNode,
          label: it.name || "Menu Item",
          propMappings: {
            sidebarItemIcon: it.icon || "FileText",
            sidebarItemLink: it.link || "#",
            sidebarItemBadge: it.badge || "",
            sidebarItemActive: Boolean(it.isActive),
          },
        };
      });
      return {
        ...grpNode,
        label: grp.label || "Group",
        propMappings: {
          ...(grpNode.propMappings || {}),
          sidebarGroupLabel: grp.label || "Group",
        },
        slots: grpNode.slots?.content
          ? {
              ...grpNode.slots,
              content: {
                ...grpNode.slots.content,
                children: itemNodes,
              },
            }
          : grpNode.slots,
      };
    });

    onUpdateNode(selectedNode.id, {
      propMappings: {
        ...pm,
        sidebarGroups: [],
      },
      slots: {
        ...resolvedSlots,
        content: {
          ...contentSlot,
          children: [...convertedGroups, ...contentSlot.children],
        },
      },
    });
    toast.success("Converted sidebar groups into selectable canvas nodes");
  };

  const showBrandHeader =
    pm.sidebarShowBrandHeader ?? !(resolvedSlots.header && resolvedSlots.header.children.length > 0);

  const handleConvertHeaderToNodes = () => {
    const headerSlot = resolvedSlots.header!;
    const titleVal = pm.sidebarTitle || selectedNode.label || "Workspace";
    const subtitleVal = pm.sidebarSubtitle || "App Router";
    const titleNode = buildDefaultStudioNode({
      id: `node-${Date.now()}-hdr-title-${Math.random().toString(36).slice(2, 5)}`,
      name: "Brand Title",
      componentType: "text",
    });
    if (titleNode.nodeType === "component") {
      titleNode.label = titleVal;
      titleNode.style = { fontSize: "sm", fontWeight: "semibold" };
      titleNode.bindings = { text: { kind: "static", value: titleVal } };
    }
    const subNode = buildDefaultStudioNode({
      id: `node-${Date.now()}-hdr-sub-${Math.random().toString(36).slice(2, 5)}`,
      name: "Brand Subtitle",
      componentType: "text",
    });
    if (subNode.nodeType === "component") {
      subNode.label = subtitleVal;
      subNode.variant = "muted";
      subNode.style = { fontSize: "xs" };
      subNode.bindings = { text: { kind: "static", value: subtitleVal } };
    }
    const triggerNode = buildDefaultStudioNode({
      id: `node-${Date.now()}-hdr-trig-${Math.random().toString(36).slice(2, 5)}`,
      name: "Sidebar Trigger",
      componentType: "sidebar-trigger",
    });
    const textStack = buildDefaultStudioNode({
      id: `node-${Date.now()}-hdr-txt-${Math.random().toString(36).slice(2, 5)}`,
      name: "Brand Text",
      componentType: "stack-v",
    });
    if (textStack.nodeType === "frame") {
      textStack.frameLayout.gap = 0;
      textStack.frameLayout.padding = { top: 0, right: 0, bottom: 0, left: 0 };
      textStack.children = subtitleVal ? [titleNode, subNode] : [titleNode];
    }
    const headerRow = buildDefaultStudioNode({
      id: `node-${Date.now()}-hdr-row-${Math.random().toString(36).slice(2, 5)}`,
      name: "Header Row",
      componentType: "stack-h",
    });
    if (headerRow.nodeType === "frame") {
      headerRow.frameLayout.gap = 6;
      headerRow.frameLayout.padding = { top: 2, right: 4, bottom: 2, left: 4 };
      headerRow.frameLayout.alignItems = "center";
      headerRow.frameLayout.justifyContent = "between";
      headerRow.children = [textStack, triggerNode];
    }

    onUpdateNode(selectedNode.id, {
      propMappings: {
        ...pm,
        sidebarShowBrandHeader: false,
      },
      slots: {
        ...resolvedSlots,
        header: {
          ...headerSlot,
          children: [headerRow, ...headerSlot.children],
        },
      },
    });
    toast.success("Converted sidebar header into selectable text & trigger nodes");
  };

  const setGroups = (nextGroups: SidebarGroupConfig[]) => {
    patchPm({ sidebarGroups: nextGroups });
  };

  const handlePopulateFakeData = () => {
    const patch = buildSidebarFakeDataPatch(selectedNode);
    onUpdateNode(selectedNode.id, patch);
    toast.success("Populated Sidebar with sample shadcn data & slot components");
  };

  const handleAddComponentToSlot = (
    slotKey: "header" | "content" | "footer",
    componentType: ComponentBindingType,
  ) => {
    const targetSlot = resolvedSlots[slotKey]!;
    const spec = LEGO_COMPONENT_REGISTRY[componentType];
    const baseName =
      componentType === "stack-v"
        ? "Stack"
        : componentType === "stack-h"
          ? "Row Stack"
          : componentType === "div"
            ? "Div"
            : spec?.label || componentType;

    const newChild = buildDefaultStudioNode({
      id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: baseName,
      componentType,
    });

    const nextSlots = {
      ...resolvedSlots,
      [slotKey]: {
        ...targetSlot,
        children: [...targetSlot.children, newChild],
      },
    };

    onUpdateNode(selectedNode.id, { slots: nextSlots });
    toast.success(`Added ${baseName} to Sidebar ${slotKey}`);
  };

  const handleRemoveComponentFromSlot = (
    slotKey: "header" | "content" | "footer",
    childId: string,
  ) => {
    const targetSlot = resolvedSlots[slotKey]!;
    const nextSlots = {
      ...resolvedSlots,
      [slotKey]: {
        ...targetSlot,
        children: targetSlot.children.filter((c) => c.id !== childId),
      },
    };
    onUpdateNode(selectedNode.id, { slots: nextSlots });
  };

  const currentVariant =
    pm.sidebarVariant ||
    (selectedNode.variant === "floating" || selectedNode.variant === "inset"
      ? selectedNode.variant
      : "sidebar");
  const currentSide = pm.sidebarSide || "left";
  const currentCollapsible = pm.sidebarCollapsible || "icon";

  const toggleGroupExpand = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const moveGroup = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= groups.length) return;
    const next = [...groups];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed!);
    setGroups(next);
  };

  return (
    <div className="space-y-4">
      {/* Populate Fake Data Action */}
      <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold">Shadcn Sidebar</div>
            <div className="text-[10px] text-muted-foreground">
              Manual groups, items &amp; nested component slots
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="default"
            onClick={handlePopulateFakeData}
            className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
          >
            <Wand2 className="w-3 h-3" />
            Populate Fake Data
          </Button>
        </div>
      </div>

      {/* Appearance & Layout Options */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Sidebar Props
          </div>
          {showBrandHeader && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleConvertHeaderToNodes}
              className="h-6 px-2 text-[10px]"
            >
              Convert Header to Nodes
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Brand Title</Label>
            <LocalInput
              value={pm.sidebarTitle ?? selectedNode.label ?? ""}
              onChange={(e) =>
                patchPm(
                  { sidebarTitle: e.target.value },
                  {
                    bindings: {
                      ...(selectedNode.bindings || {}),
                      sidebarTitle: { kind: "static", value: e.target.value },
                    },
                  },
                )
              }
              placeholder="Workspace"
              className="h-7 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Subtitle</Label>
            <LocalInput
              value={pm.sidebarSubtitle || ""}
              onChange={(e) =>
                patchPm(
                  { sidebarSubtitle: e.target.value },
                  {
                    bindings: {
                      ...(selectedNode.bindings || {}),
                      sidebarSubtitle: { kind: "static", value: e.target.value },
                    },
                  },
                )
              }
              placeholder="Enterprise"
              className="h-7 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Variant</Label>
          <div className="grid grid-cols-3 bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
            {(["sidebar", "floating", "inset"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() =>
                  patchPm(
                    { sidebarVariant: v },
                    {
                      variant: v,
                      bindings: {
                        ...(selectedNode.bindings || {}),
                        sidebarVariant: { kind: "static", value: v },
                      },
                    },
                  )
                }
                className={`py-1 rounded text-[10px] font-medium capitalize cursor-pointer transition-colors ${
                  currentVariant === v
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Side</Label>
            <div className="grid grid-cols-2 bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
              {(["left", "right"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() =>
                    patchPm(
                      { sidebarSide: s },
                      {
                        bindings: {
                          ...(selectedNode.bindings || {}),
                          sidebarSide: { kind: "static", value: s },
                        },
                      },
                    )
                  }
                  className={`py-1 rounded text-[10px] font-medium capitalize cursor-pointer transition-colors ${
                    currentSide === s
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Collapsible</Label>
            <Select
              value={currentCollapsible}
              onValueChange={(val) =>
                patchPm(
                  { sidebarCollapsible: val },
                  {
                    bindings: {
                      ...(selectedNode.bindings || {}),
                      sidebarCollapsible: { kind: "static", value: val },
                    },
                  },
                )
              }
            >
              <SelectTrigger className="h-7 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="icon" className="text-xs">Icon</SelectItem>
                <SelectItem value="offcanvas" className="text-xs">Offcanvas</SelectItem>
                <SelectItem value="none" className="text-xs">None</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5 pt-1">
          {(
            [
              { key: "sidebarShowSearch", label: "Show Search Input", fallback: false },
              { key: "sidebarShowTrigger", label: "Show Collapse Trigger", fallback: true },
              { key: "sidebarShowRail", label: "Show Hover Rail", fallback: true },
            ] as const
          ).map((toggle) => {
            const val = Boolean(pm[toggle.key] ?? toggle.fallback);
            return (
              <div
                key={toggle.key}
                className="flex items-center justify-between px-2 py-1 rounded border border-border/50 bg-background/40"
              >
                <span className="text-[11px]">{toggle.label}</span>
                <Switch
                  checked={val}
                  onCheckedChange={(checked) =>
                    patchPm(
                      { [toggle.key]: checked },
                      {
                        bindings: {
                          ...(selectedNode.bindings || {}),
                          [toggle.key]: { kind: "static", value: checked },
                        },
                      },
                    )
                  }
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Navigation Groups & Menu Items */}
      <div className="space-y-2 pt-2 border-t border-border/50">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Navigation Groups
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-[10px] gap-1"
            onClick={() =>
              setGroups([
                ...groups,
                {
                  id: `grp-${Date.now().toString(36)}`,
                  label: `Group ${groups.length + 1}`,
                  mode: "static",
                  items: [
                    {
                      id: `item-${Date.now().toString(36)}`,
                      name: "New Link",
                      link: "/",
                      icon: "Folder",
                    },
                  ],
                },
              ])
            }
          >
            <Plus className="w-3 h-3" />
            Add Group
          </Button>
        </div>

        <div className="space-y-2">
          {groups.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleConvertGroupsToNodes}
              className="w-full h-7 text-[11px] justify-center"
            >
              Convert Groups to Selectable Nodes
            </Button>
          )}
          {groups.map((grp, grpIdx) => {
            const isOpen = expandedGroups[grp.id] ?? true;
            const grpItems = grp.items || [];

            const updateGroup = (patch: Partial<SidebarGroupConfig>) => {
              const next = [...groups];
              next[grpIdx] = { ...grp, ...patch };
              setGroups(next);
            };

            return (
              <div
                key={grp.id}
                className="rounded-md border border-border/70 bg-background/40 overflow-hidden"
              >
                <div className="px-2 py-1.5 bg-muted/30 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => toggleGroupExpand(grp.id)}
                    className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
                    ) : (
                      <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
                    )}
                    <span className="text-[11px] font-semibold truncate">
                      {grp.label || "Group"}
                    </span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                      {grp.mode === "dynamic" ? "dyn" : grpItems.length}
                    </Badge>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={grpIdx === 0}
                      onClick={() => moveGroup(grpIdx, -1)}
                      className="p-0.5 rounded hover:bg-muted text-muted-foreground disabled:opacity-30 cursor-pointer"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={grpIdx === groups.length - 1}
                      onClick={() => moveGroup(grpIdx, 1)}
                      className="p-0.5 rounded hover:bg-muted text-muted-foreground disabled:opacity-30 cursor-pointer"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroups(groups.filter((_, i) => i !== grpIdx))}
                      className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                      title="Delete Group"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="p-2 space-y-2">
                    <div className="grid grid-cols-[1fr_84px] gap-1.5">
                      <LocalInput
                        value={grp.label || ""}
                        onChange={(e) => updateGroup({ label: e.target.value })}
                        placeholder="Group label"
                        className="h-6 text-[11px]"
                      />
                      <div className="grid grid-cols-2 rounded border border-border/70 bg-background p-0.5">
                        {(["static", "dynamic"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateGroup({ mode: m })}
                            className={`rounded text-[9px] font-medium capitalize cursor-pointer ${
                              (grp.mode || "static") === m
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground"
                            }`}
                          >
                            {m === "static" ? "Stat" : "Dyn"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {grp.mode === "dynamic" ? (
                      <LocalInput
                        value={grp.navBinding || ""}
                        onChange={(e) => updateGroup({ navBinding: e.target.value })}
                        placeholder="State/store array name (e.g. navItems)"
                        className="h-6 text-[10px] font-mono"
                      />
                    ) : (
                      <div className="space-y-1.5">
                        {grpItems.map((item, itemIdx) => {
                          const updateItem = (patch: Partial<SidebarStaticItem>) => {
                            const nextItems = [...grpItems];
                            nextItems[itemIdx] = { ...item, ...patch };
                            updateGroup({ items: nextItems });
                          };
                          const subItems: SidebarSubItem[] = item.subItems || [];

                          return (
                            <div
                              key={item.id || itemIdx}
                              className="rounded border border-border/50 bg-background/60 p-1.5 space-y-1.5"
                            >
                              <div className="grid grid-cols-[1fr_1fr_22px] gap-1 items-center">
                                <LocalInput
                                  value={item.name}
                                  onChange={(e) => updateItem({ name: e.target.value })}
                                  placeholder="Item name"
                                  className="h-6 text-[11px]"
                                />
                                <LocalInput
                                  list={`sidebar-routes-${selectedNode.id}`}
                                  value={item.link || ""}
                                  onChange={(e) => updateItem({ link: e.target.value })}
                                  placeholder="/route"
                                  className="h-6 text-[10px] font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateGroup({
                                      items: grpItems.filter((_, i) => i !== itemIdx),
                                    })
                                  }
                                  className="h-6 w-5 flex items-center justify-center rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                                  title="Delete Item"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>

                              <div className="grid grid-cols-[1fr_56px_auto] gap-1 items-center">
                                <Select
                                  value={item.icon || "Folder"}
                                  onValueChange={(iconVal) => updateItem({ icon: iconVal })}
                                >
                                  <SelectTrigger className="h-6 text-[10px] bg-background px-1.5">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {STUDIO_SIDEBAR_ICON_NAMES.map((ic) => (
                                      <SelectItem key={ic} value={ic} className="text-xs">
                                        {ic}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <LocalInput
                                  value={item.badge || ""}
                                  onChange={(e) =>
                                    updateItem({ badge: e.target.value || undefined })
                                  }
                                  placeholder="Badge"
                                  className="h-6 text-[10px] px-1.5"
                                />
                                <button
                                  type="button"
                                  onClick={() => updateItem({ isActive: !item.isActive })}
                                  className={`h-6 px-1.5 rounded border text-[9px] font-medium cursor-pointer ${
                                    item.isActive
                                      ? "bg-primary/15 border-primary/50 text-primary"
                                      : "border-border text-muted-foreground"
                                  }`}
                                  title="Mark as active item"
                                >
                                  Active
                                </button>
                              </div>

                              {/* Nested Sub-Items */}
                              {subItems.length > 0 && (
                                <div className="pl-2 border-l border-border/60 space-y-1">
                                  {subItems.map((sub, subIdx) => (
                                    <div
                                      key={sub.id || subIdx}
                                      className="grid grid-cols-[1fr_1fr_20px] gap-1 items-center"
                                    >
                                      <LocalInput
                                        value={sub.name}
                                        onChange={(e) => {
                                          const nextSub = [...subItems];
                                          nextSub[subIdx] = { ...sub, name: e.target.value };
                                          updateItem({ subItems: nextSub });
                                        }}
                                        placeholder="Sub label"
                                        className="h-5 text-[10px]"
                                      />
                                      <LocalInput
                                        value={sub.link || ""}
                                        onChange={(e) => {
                                          const nextSub = [...subItems];
                                          nextSub[subIdx] = { ...sub, link: e.target.value };
                                          updateItem({ subItems: nextSub });
                                        }}
                                        placeholder="/sub"
                                        className="h-5 text-[10px] font-mono"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItem({
                                            subItems: subItems.filter((_, i) => i !== subIdx),
                                          })
                                        }
                                        className="h-5 w-5 flex items-center justify-center rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer"
                                      >
                                        <Trash2 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  updateItem({
                                    subItems: [
                                      ...subItems,
                                      {
                                        id: `sub-${Date.now().toString(36)}`,
                                        name: `Sub ${subItems.length + 1}`,
                                        link: `${item.link || ""}/sub`,
                                      },
                                    ],
                                  })
                                }
                                className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-2.5 h-2.5" />
                                Add Sub-item
                              </button>
                            </div>
                          );
                        })}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full h-6 text-[10px] gap-1"
                          onClick={() =>
                            updateGroup({
                              items: [
                                ...grpItems,
                                {
                                  id: `item-${Date.now().toString(36)}`,
                                  name: `Item ${grpItems.length + 1}`,
                                  link: "/",
                                  icon: "Folder",
                                },
                              ],
                            })
                          }
                        >
                          <Plus className="w-3 h-3" />
                          Add Menu Item
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <datalist id={`sidebar-routes-${selectedNode.id}`}>
          {appRouterEntries
            .filter((e) => e.kind === "page")
            .map((e) => (
              <option key={e.node.id} value={e.routeUrl}>
                {e.label}
              </option>
            ))}
        </datalist>
      </div>

      {/* Manual Component Slots: Header / Content / Footer */}
      <div className="space-y-2.5 pt-2 border-t border-border/50">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Sidebar Slots (Manual Components)
          </div>
          <div className="text-[10px] text-muted-foreground">
            Add &amp; edit components inside Header, Content, or Footer
          </div>
        </div>

        {(
          [
            { key: "header" as const, title: "Sidebar Header" },
            { key: "content" as const, title: "Sidebar Content" },
            { key: "footer" as const, title: "Sidebar Footer" },
          ] as const
        ).map((slotDef) => {
          const slotFrame = resolvedSlots[slotDef.key]!;
          const selectedType = slotAddSelection[slotDef.key] || "button";

          return (
            <div
              key={slotDef.key}
              className="rounded-md border border-border/60 bg-background/40 p-2 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => onSelectNode?.(slotFrame.id)}
                  className="text-[11px] font-semibold flex items-center gap-1.5 hover:text-primary cursor-pointer"
                  title={`Select ${slotDef.title} frame`}
                >
                  <Box className="w-3 h-3 text-violet-400" />
                  <span>{slotDef.title}</span>
                </button>
                <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                  {slotFrame.children.length}
                </Badge>
              </div>

              {slotFrame.children.length > 0 && (
                <div className="space-y-1">
                  {slotFrame.children.map((child) => (
                    <div
                      key={child.id}
                      className="flex items-center justify-between gap-1 px-1.5 py-1 rounded border border-border/50 bg-background/70 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectNode?.(child.id)}
                        className="flex items-center gap-1.5 min-w-0 flex-1 text-left hover:text-primary cursor-pointer"
                      >
                        <span className="truncate font-medium">
                          {child.label || child.name}
                        </span>
                        <span className="text-[9px] font-mono text-muted-foreground shrink-0">
                          {child.nodeType === "frame"
                            ? child.frameLayout.display
                            : child.nodeType === "component"
                              ? child.componentType
                              : "slot"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleRemoveComponentFromSlot(slotDef.key, child.id)
                        }
                        className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive cursor-pointer shrink-0"
                        title="Remove component"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-[1fr_auto] gap-1 pt-0.5">
                <Select
                  value={selectedType}
                  onValueChange={(val) =>
                    setSlotAddSelection((prev) => ({
                      ...prev,
                      [slotDef.key]: val as ComponentBindingType,
                    }))
                  }
                >
                  <SelectTrigger className="h-6 text-[10px] bg-background px-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ALL_ADDABLE_SLOT_COMPONENTS.map((comp) => (
                      <SelectItem key={comp.type} value={comp.type} className="text-xs">
                        {comp.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px] gap-1"
                  onClick={() => handleAddComponentToSlot(slotDef.key, selectedType)}
                >
                  <Plus className="w-3 h-3" />
                  Add
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
