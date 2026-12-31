"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  LEGO_COMPONENT_REGISTRY,
  LEGO_PALETTE_CATEGORIES,
  LegoComponentSpec,
  SectionTypeMismatch,
  StudioFrameNode,
  StudioNode,
  findStudioNodeById,
  formatVisibilityRuleBadge,
  isDescendantOf,
  isSectionContainerFrame,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  AlertCircle,
  Blocks,
  Box,
  ChevronDown,
  ChevronRight,
  Columns,
  Eye,
  EyeOff,
  FileCode2,
  FolderTree,
  Layers,
  LayoutTemplate,
  Lock,
  Plus,
  Rows,
  Search,
  Square,
  Type,
  Sparkles,
  Trash2,
  Unlock,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import type { ActiveStudioDrag } from "./studioInteractions";

interface StudioLeftPanelProps {
  studioRoot: StudioFrameNode;
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  activeTargetNodeId: string;
  isLayoutTarget: boolean;
  appRouterEntries: AppRouterTreeEntry[];
  customComponents: CustomStudioComponent[];
  layoutNodeLabel?: string | null;
  typeMismatches?: SectionTypeMismatch[];
  activeDrag?: ActiveStudioDrag | null;
  onActiveDragChange?: (drag: ActiveStudioDrag | null) => void;
  onSelectTargetNode: (nodeId: string) => void;
  onSelectNode: (nodeId: string, options?: { toggle?: boolean }) => void;
  onInsertComponent: (
    componentType: ComponentBindingType,
    customComponent?: CustomStudioComponent,
  ) => void;
  onInsertIntoFrame?: (
    frameId: string,
    componentType: ComponentBindingType,
    index?: number,
    customComponentId?: string,
  ) => void;
  onMoveNode: (nodeId: string, targetFrameId: string, targetIndex?: number) => void;
  onToggleNodeHidden: (nodeId: string) => void;
  onToggleNodeLocked: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenOverlayArtboard: (nodeId: string) => void;
  onOpenCreateCustomComponent: () => void;
  onAddStackSection: () => void;
  className?: string;
}

export function StudioLeftPanel({
  studioRoot,
  selectedNodeId,
  selectedNodeIds,
  activeTargetNodeId,
  isLayoutTarget,
  appRouterEntries,
  customComponents,
  layoutNodeLabel,
  typeMismatches = [],
  activeDrag,
  onActiveDragChange,
  onSelectTargetNode,
  onSelectNode,
  onInsertComponent,
  onInsertIntoFrame,
  onMoveNode,
  onToggleNodeHidden,
  onToggleNodeLocked,
  onDeleteNode,
  onOpenOverlayArtboard,
  onOpenCreateCustomComponent,
  onAddStackSection,
  className,
}: StudioLeftPanelProps) {
  const [activeTab, setActiveTab] = useState<"router" | "layers" | "insert">("layers");
  const [search, setSearch] = useState("");
  const [layerSearch, setLayerSearch] = useState("");
  const [collapsedFrames, setCollapsedFrames] = useState<Set<string>>(new Set());
  const [collapsedToolGroups, setCollapsedToolGroups] = useState<Set<string>>(new Set());
  const [layerDropTarget, setLayerDropTarget] = useState<{
    nodeId: string;
    position: "before" | "inside" | "after";
  } | null>(null);
  const layersContainerRef = useRef<HTMLDivElement>(null);
  const studioRootRef = useRef(studioRoot);
  studioRootRef.current = studioRoot;

  useEffect(() => {
    if (activeTab !== "layers" || !selectedNodeId) return;

    const findAncestorIds = (node: StudioNode, targetId: string): string[] | null => {
      if (node.id === targetId) return [];
      if (node.nodeType === "frame") {
        for (const child of node.children) {
          const path = findAncestorIds(child, targetId);
          if (path) return [node.id, ...path];
        }
      } else if (node.nodeType === "component" && node.slots) {
        for (const slotFrame of Object.values(node.slots)) {
          const path = findAncestorIds(slotFrame, targetId);
          if (path) return [node.id, ...path];
        }
      }
      return null;
    };

    const ancestorIds = findAncestorIds(studioRootRef.current, selectedNodeId);
    if (ancestorIds && ancestorIds.length > 0) {
      setCollapsedFrames((prev) => {
        const hasCollapsedAncestor = ancestorIds.some((id) => prev.has(id));
        if (!hasCollapsedAncestor) return prev;
        const next = new Set(prev);
        for (const id of ancestorIds) {
          next.delete(id);
        }
        return next;
      });
    }

    const rafId = requestAnimationFrame(() => {
      const viewport = layersContainerRef.current?.querySelector<HTMLElement>(
        '[data-slot="scroll-area-viewport"]',
      );
      if (!viewport) return;

      const viewportRect = viewport.getBoundingClientRect();
      if (viewportRect.height === 0) return;

      const layerEl = viewport.querySelector<HTMLElement>(
        `[data-layer-node-id="${CSS.escape(selectedNodeId)}"]`,
      );
      if (!layerEl) return;

      const layerRect = layerEl.getBoundingClientRect();
      const isOutOfView =
        layerRect.top < viewportRect.top || layerRect.bottom > viewportRect.bottom;

      if (isOutOfView) {
        layerEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [activeTab, selectedNodeId]);

  const toggleToolGroup = (groupId: string) => {
    setCollapsedToolGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const query = search.trim().toLowerCase();
  const allSpecs = Object.values(LEGO_COMPONENT_REGISTRY).filter(
    (s) =>
      s.type !== "custom" &&
      s.type !== "frame" &&
      s.type !== "div" &&
      s.type !== "stack-v" &&
      s.type !== "stack-h" &&
      s.type !== "children-slot",
  );

  const toggleCollapse = (frameId: string) => {
    setCollapsedFrames((prev) => {
      const next = new Set(prev);
      if (next.has(frameId)) next.delete(frameId);
      else next.add(frameId);
      return next;
    });
  };

  const resolveLayerDropPosition = (
    e: React.DragEvent<HTMLDivElement>,
    isFrame: boolean,
    isRoot: boolean,
    hasParentFrame: boolean,
  ): "before" | "inside" | "after" => {
    if (isRoot || !hasParentFrame) return "inside";
    const rect = e.currentTarget.getBoundingClientRect();
    const relY =
      rect.height > 0 && Number.isFinite(e.clientY)
        ? (e.clientY - rect.top) / rect.height
        : 0.5;
    if (isFrame) {
      if (relY < 0.25) return "before";
      if (relY > 0.75) return "after";
      return "inside";
    }
    return relY < 0.5 ? "before" : "after";
  };

  const renderLayerNode = (
    node: StudioNode,
    depth: number,
    isRoot: boolean,
    parentFrameId?: string,
    indexInParent?: number,
  ) => {
    const isFrame = node.nodeType === "frame";
    const isSectionFrame = isSectionContainerFrame(node);
    const hasSlots =
      node.nodeType === "component" &&
      Boolean(node.slots && Object.keys(node.slots).length > 0);
    const isChildrenSlot = node.nodeType === "children-slot";
    const isSelected = selectedNodeIds
      ? selectedNodeIds.includes(node.id)
      : selectedNodeId === node.id;
    const isCollapsed = collapsedFrames.has(node.id);
    const isHidden = Boolean(node.hidden || node.visibilityRule?.studioHidden);
    const nodeErrors = typeMismatches.filter(
      (m) =>
        m.studioNodeId === node.id ||
        m.itemId === node.id ||
        (!m.itemId &&
          node.nodeType === "component" &&
          m.itemName === (node.name || node.componentType)),
    );
    const hasError = nodeErrors.length > 0;
    const isOverlay =
      node.nodeType === "component" && node.interactionKind === "overlay";
    const dropPos =
      layerDropTarget?.nodeId === node.id ? layerDropTarget.position : null;

    const layerQuery = layerSearch.trim().toLowerCase();
    const matchesSelf =
      !layerQuery ||
      (node.label || node.name).toLowerCase().includes(layerQuery) ||
      (node.nodeType === "component" && node.componentType.toLowerCase().includes(layerQuery));

    const NodeIcon =
      node.nodeType === "frame"
        ? node.frameLayout.display === "stack-h"
          ? Columns
          : Rows
        : node.nodeType === "children-slot"
          ? LayoutTemplate
          : node.componentType === "text"
            ? Type
            : Box;

    return (
      <div key={node.id}>
        {matchesSelf && (
          <div
            data-layer-node-id={node.id}
            draggable={!isRoot && !node.locked}
            onDragStart={(e) => {
              if (isRoot || node.locked) {
                e.preventDefault();
                return;
              }
              e.stopPropagation();
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("application/x-studio-node", node.id);
              onActiveDragChange?.({ kind: "existing-node", nodeId: node.id });
            }}
            onDragEnd={() => {
              setLayerDropTarget(null);
              onActiveDragChange?.(null);
            }}
            onDragOver={(e) => {
              const types = Array.from(e.dataTransfer?.types || []);
              const hasNode = types.includes("application/x-studio-node");
              const hasBrick = types.includes("application/x-lego-brick");
              if (!activeDrag && !hasNode && !hasBrick) return;
              if (!isFrame && !parentFrameId) return;

              if (activeDrag?.kind === "existing-node") {
                const dragged = findStudioNodeById(studioRoot, activeDrag.nodeId);
                if (dragged && (dragged.id === node.id || isDescendantOf(dragged, node.id))) {
                  return;
                }
              }

              const pos = resolveLayerDropPosition(e, isFrame, isRoot, Boolean(parentFrameId));
              if (pos !== "inside" && !parentFrameId) return;

              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) {
                e.dataTransfer.dropEffect = hasBrick || activeDrag?.kind === "new-brick" ? "copy" : "move";
              }
              setLayerDropTarget({ nodeId: node.id, position: pos });
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setLayerDropTarget((prev) => (prev?.nodeId === node.id ? null : prev));
              }
            }}
            onDrop={(e) => {
              const pos =
                layerDropTarget?.nodeId === node.id
                  ? layerDropTarget.position
                  : resolveLayerDropPosition(e, isFrame, isRoot, Boolean(parentFrameId));
              setLayerDropTarget(null);
              onActiveDragChange?.(null);

              const targetFrameId =
                pos === "inside" ? (isFrame ? node.id : parentFrameId) : parentFrameId;
              if (!targetFrameId) return;

              const targetIndex =
                pos === "inside"
                  ? undefined
                  : pos === "before"
                    ? indexInParent
                    : indexInParent !== undefined
                      ? indexInParent + 1
                      : undefined;

              const insertStr = e.dataTransfer?.getData("application/x-lego-brick");
              if (insertStr && onInsertIntoFrame) {
                e.preventDefault();
                e.stopPropagation();
                try {
                  const parsed = JSON.parse(insertStr) as {
                    componentType: ComponentBindingType;
                    customComponentId?: string;
                  };
                  onInsertIntoFrame(
                    targetFrameId,
                    parsed.componentType,
                    targetIndex,
                    parsed.customComponentId,
                  );
                } catch {
                  // ignore invalid payload
                }
                return;
              }

              const movedId =
                e.dataTransfer?.getData("application/x-studio-node") ||
                (activeDrag?.kind === "existing-node" ? activeDrag.nodeId : "");
              if (movedId && movedId !== targetFrameId) {
                e.preventDefault();
                e.stopPropagation();
                onMoveNode(movedId, targetFrameId, targetIndex);
              }
            }}
            onClick={(e) => {
              if (e.shiftKey || e.metaKey || e.ctrlKey) {
                onSelectNode(node.id, { toggle: true });
              } else {
                onSelectNode(node.id);
              }
            }}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className={cn(
              "group pr-1.5 py-1 rounded-md text-[11px] flex items-center justify-between gap-1 cursor-pointer transition-colors border",
              isSelected
                ? "bg-violet-600 border-violet-500 text-white"
                : hasError
                  ? "bg-destructive/10 border-destructive/35 text-foreground hover:bg-destructive/15"
                  : isChildrenSlot
                    ? "bg-indigo-500/10 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/20"
                    : "border-transparent hover:bg-accent/50 text-foreground/90",
              isHidden && "opacity-55",
              dropPos === "inside" && "ring-1 ring-emerald-500 bg-emerald-500/15",
              dropPos === "before" && "border-t-2 border-t-violet-500 rounded-t-none",
              dropPos === "after" && "border-b-2 border-b-violet-500 rounded-b-none",
            )}
          >
            <div className="min-w-0 flex items-center gap-1.5">
              {isFrame || hasSlots ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleCollapse(node.id);
                  }}
                  className={cn(
                    "p-0.5 rounded shrink-0 cursor-pointer",
                    isSelected ? "hover:bg-white/20 text-white" : "hover:bg-muted text-muted-foreground",
                  )}
                >
                  {isCollapsed ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <NodeIcon
                className={cn(
                  "w-3 h-3 shrink-0",
                  isSelected
                    ? "text-white"
                    : isChildrenSlot
                      ? "text-indigo-400"
                      : isFrame
                        ? "text-violet-400"
                        : "text-muted-foreground",
                )}
              />

              <span className="truncate font-medium">
                {node.label || node.name}
              </span>
              {hasError && (
                <span
                  title={nodeErrors.map((e) => e.message).join("\n")}
                  className={cn(
                    "shrink-0 flex items-center",
                    isSelected ? "text-red-200" : "text-destructive",
                  )}
                >
                  <AlertCircle className="w-3 h-3" />
                </span>
              )}
              {isRoot && (
                <span
                  className={cn(
                    "text-[9px] font-mono px-1 rounded shrink-0",
                    isSelected ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                  )}
                >
                  Primary
                </span>
              )}
              {isSectionFrame && (
                <span
                  className={cn(
                    "text-[9px] font-mono px-1 rounded shrink-0",
                    isSelected
                      ? "bg-white/20 text-white"
                      : "bg-indigo-500/15 text-indigo-400",
                  )}
                  title="Managed by WebPageNode section (editable, cannot be deleted)"
                >
                  Section
                </span>
              )}
              {!isRoot && node.repeat?.enabled && (
                <span className="text-[9px] font-mono px-1 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                  map
                </span>
              )}
              {!isRoot &&
                node.visibilityRule &&
                node.visibilityRule.mode !== "always" && (
                  <span
                    title={formatVisibilityRuleBadge(node.visibilityRule) || "Conditional"}
                    className="text-[9px] font-mono px-1 rounded bg-sky-500/20 text-sky-300 shrink-0"
                  >
                    if
                  </span>
                )}
            </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {isOverlay && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenOverlayArtboard(node.id);
                }}
                className="p-0.5 rounded hover:bg-primary/20 text-primary cursor-pointer"
                title="Edit Overlay Sub-Artboard"
              >
                <Layers className="w-3 h-3" />
              </button>
            )}
            {!isRoot && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleNodeHidden(node.id);
                  }}
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground cursor-pointer"
                  title={isHidden ? "Show" : "Hide"}
                >
                  {isHidden ? (
                    <EyeOff className="w-3 h-3 text-amber-500" />
                  ) : (
                    <Eye className="w-3 h-3 opacity-0 group-hover:opacity-100" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleNodeLocked(node.id);
                  }}
                  className="p-0.5 rounded hover:bg-muted text-muted-foreground cursor-pointer"
                  title={node.locked ? "Unlock" : "Lock"}
                >
                  {node.locked ? (
                    <Lock className="w-3 h-3 text-amber-500" />
                  ) : (
                    <Unlock className="w-3 h-3 opacity-0 group-hover:opacity-100" />
                  )}
                </button>
                {!isSectionFrame && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteNode(node.id);
                    }}
                    className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </>
            )}
          </div>
          </div>
        )}

        {isFrame && !isCollapsed && (
          <div className="space-y-0.5 mt-0.5">
            {node.children.map((child, idx) =>
              renderLayerNode(child, depth + 1, false, node.id, idx),
            )}
          </div>
        )}

        {node.nodeType === "component" &&
          node.slots &&
          Object.keys(node.slots).length > 0 &&
          !isCollapsed && (
            <div className="space-y-0.5 mt-0.5">
              {Object.entries(node.slots).map(([slotKey, slotFrame]) => (
                <div key={slotKey}>
                  {renderLayerNode(slotFrame, depth + 1, false, undefined, undefined)}
                </div>
              ))}
            </div>
          )}
      </div>
    );
  };

  const rootLayouts = appRouterEntries.filter((e) => e.kind === "root-layout");
  const segmentLayouts = appRouterEntries.filter((e) => e.kind === "layout");
  const routePages = appRouterEntries.filter((e) => e.kind === "page");

  return (
    <aside
      className={cn(
        "w-64 h-full shrink-0 border-r border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 overflow-hidden select-none",
        className,
      )}
    >
      {/* Framer-style 3-Tab Switcher: Pages | Layers | Assets */}
      <div className="p-2 border-b border-sidebar-border grid grid-cols-3 gap-1 shrink-0">
        {(
          [
            { id: "router", label: "Pages", icon: FolderTree },
            { id: "layers", label: "Layers", icon: Layers },
            { id: "insert", label: "Assets", icon: Blocks },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={cn(
                "flex items-center justify-center gap-1 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                activeTab === t.id
                  ? "bg-background text-foreground shadow-xs border border-border/60"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === "insert" && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="p-2 border-b border-sidebar-border/60 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search frames & components..."
                className="h-7 pl-7 text-xs bg-background/70"
              />
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2 pb-10 space-y-4">
              {/* Framer Auto-Layout & Next.js Primitives */}
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Frames &amp; Next.js
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    {
                      type: "stack-v" as ComponentBindingType,
                      label: "Stack (V)",
                      icon: Rows,
                      desc: "Vertical flex stack",
                    },
                    {
                      type: "stack-h" as ComponentBindingType,
                      label: "Stack (H)",
                      icon: Columns,
                      desc: "Horizontal flex row",
                    },
                    {
                      type: "frame" as ComponentBindingType,
                      label: "Frame",
                      icon: Box,
                      desc: "Nestable container frame",
                    },
                    {
                      type: "div" as ComponentBindingType,
                      label: "Div",
                      icon: Square,
                      desc: "Plain HTML <div> container",
                    },
                    {
                      type: "link" as ComponentBindingType,
                      label: "Next Link",
                      icon: FileCode2,
                      desc: "Next.js <Link> navigation",
                    },
                    ...(isLayoutTarget
                      ? [
                          {
                            type: "children-slot" as ComponentBindingType,
                            label: "{children}",
                            icon: LayoutTemplate,
                            desc: "Next.js App Router outlet",
                          },
                        ]
                      : []),
                  ]
                    .filter(
                      (item) =>
                        !query ||
                        item.label.toLowerCase().includes(query) ||
                        item.type.toLowerCase().includes(query),
                    )
                    .map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.type}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "copy";
                            e.dataTransfer.setData(
                              "application/x-lego-brick",
                              JSON.stringify({ componentType: item.type }),
                            );
                            onActiveDragChange?.({
                              kind: "new-brick",
                              componentType: item.type,
                            });
                          }}
                          onDragEnd={() => onActiveDragChange?.(null)}
                          onClick={() => onInsertComponent(item.type)}
                          title={item.desc}
                          className="p-2 rounded-md border border-primary/25 bg-primary/5 hover:bg-primary/10 transition-colors cursor-grab active:cursor-grabbing flex items-center gap-1.5"
                        >
                          <Icon className="w-3.5 h-3.5 text-primary shrink-0" />
                          <span className="text-[11px] font-medium truncate">
                            {item.label}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Custom Components */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Custom Components
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCreateCustomComponent}
                    className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    New
                  </button>
                </div>

                {customComponents.length === 0 ? (
                  <button
                    type="button"
                    onClick={onOpenCreateCustomComponent}
                    className="w-full px-2.5 py-2 rounded-md border border-dashed border-border text-[11px] text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors text-left flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>Create reusable TSX / prefab</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5">
                    {customComponents
                      .filter(
                        (c) =>
                          !query ||
                          c.name.toLowerCase().includes(query) ||
                          (c.description || "").toLowerCase().includes(query),
                      )
                      .map((comp) => (
                        <div
                          key={comp.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "copy";
                            e.dataTransfer.setData(
                              "application/x-lego-brick",
                              JSON.stringify({
                                componentType: "custom",
                                customComponentId: comp.id,
                              }),
                            );
                            onActiveDragChange?.({
                              kind: "new-brick",
                              componentType: "custom",
                              customComponentId: comp.id,
                            });
                          }}
                          onDragEnd={() => onActiveDragChange?.(null)}
                          onClick={() => onInsertComponent("custom", comp)}
                          className="px-2.5 py-1.5 rounded-md border border-primary/25 bg-primary/5 hover:bg-primary/10 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between"
                        >
                          <div className="text-xs font-medium truncate flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-primary shrink-0" />
                            {comp.name}
                          </div>
                          <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                            {comp.mode}
                          </Badge>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Shadcn UI Categories */}
              {LEGO_PALETTE_CATEGORIES.map((cat) => {
                const categorySpecs = allSpecs.filter((spec) => spec.category === cat.id);
                const groupMemberCounts = new Map<string, number>();
                for (const spec of categorySpecs) {
                  if (spec.toolGroup) {
                    groupMemberCounts.set(
                      spec.toolGroup.id,
                      (groupMemberCounts.get(spec.toolGroup.id) ?? 0) + 1,
                    );
                  }
                }

                const items = categorySpecs.filter(
                  (spec) =>
                    !query ||
                    spec.label.toLowerCase().includes(query) ||
                    spec.type.toLowerCase().includes(query) ||
                    (spec.toolGroup?.label.toLowerCase().includes(query) ?? false),
                );
                if (items.length === 0) return null;

                const standaloneItems: LegoComponentSpec[] = [];
                const groupedBuckets = new Map<
                  string,
                  { id: string; label: string; items: LegoComponentSpec[] }
                >();

                for (const spec of items) {
                  if (
                    spec.toolGroup &&
                    (groupMemberCounts.get(spec.toolGroup.id) ?? 0) >= 2
                  ) {
                    let bucket = groupedBuckets.get(spec.toolGroup.id);
                    if (!bucket) {
                      bucket = {
                        id: spec.toolGroup.id,
                        label: spec.toolGroup.label,
                        items: [],
                      };
                      groupedBuckets.set(spec.toolGroup.id, bucket);
                    }
                    bucket.items.push(spec);
                  } else {
                    standaloneItems.push(spec);
                  }
                }

                const renderPaletteBrick = (spec: LegoComponentSpec) => (
                  <div
                    key={spec.type}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "copy";
                      e.dataTransfer.setData(
                        "application/x-lego-brick",
                        JSON.stringify({ componentType: spec.type }),
                      );
                      onActiveDragChange?.({
                        kind: "new-brick",
                        componentType: spec.type,
                      });
                    }}
                    onDragEnd={() => onActiveDragChange?.(null)}
                    onClick={() => onInsertComponent(spec.type)}
                    className="p-2 rounded-md border border-border/70 bg-background/70 hover:bg-accent/60 hover:border-primary/40 transition-all cursor-grab active:cursor-grabbing flex flex-col gap-1"
                    title={spec.description}
                  >
                    <span className="text-[11px] font-medium truncate">
                      {spec.label}
                    </span>
                  </div>
                );

                return (
                  <div key={cat.id} className="space-y-1.5">
                    <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {cat.label}
                    </div>
                    {standaloneItems.length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5">
                        {standaloneItems.map(renderPaletteBrick)}
                      </div>
                    )}
                    {Array.from(groupedBuckets.values()).map((grp) => {
                      const isGroupCollapsed =
                        !query && collapsedToolGroups.has(grp.id);
                      return (
                        <div
                          key={grp.id}
                          data-tool-group={grp.id}
                          className="rounded-md border border-border/60 bg-background/40 p-1.5 space-y-1.5"
                        >
                          <button
                            type="button"
                            onClick={() => toggleToolGroup(grp.id)}
                            aria-expanded={!isGroupCollapsed}
                            className="w-full flex items-center justify-between px-1 py-0.5 rounded text-[11px] font-semibold text-foreground/90 hover:bg-accent/50 transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              {isGroupCollapsed ? (
                                <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />
                              ) : (
                                <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
                              )}
                              <span className="truncate">{grp.label}</span>
                            </span>
                            <span className="text-[9px] font-mono px-1 rounded bg-muted text-muted-foreground shrink-0">
                              {grp.items.length}
                            </span>
                          </button>
                          {!isGroupCollapsed && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {grp.items.map(renderPaletteBrick)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      )}

      {activeTab === "layers" && (
        <div
          ref={layersContainerRef}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="p-2 border-b border-sidebar-border/60 space-y-1.5 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
              <Input
                value={layerSearch}
                onChange={(e) => setLayerSearch(e.target.value)}
                placeholder="Search layers..."
                className="h-7 pl-7 text-xs bg-background/70"
              />
            </div>
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Layer Tree
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={onAddStackSection}
              >
                <Plus className="w-3 h-3 mr-1" />
                Stack
              </Button>
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2 pb-10 space-y-2">
              {layoutNodeLabel && !isLayoutTarget && (
                <div className="px-2 py-1.5 rounded-md border border-indigo-500/30 bg-indigo-500/5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="text-[11px] font-medium truncate">
                      {layoutNodeLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("router")}
                    className="text-[10px] text-indigo-400 hover:underline shrink-0 cursor-pointer"
                  >
                    Switch
                  </button>
                </div>
              )}

              {renderLayerNode(studioRoot, 0, true)}
            </div>
          </ScrollArea>
        </div>
      )}

      {activeTab === "router" && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-2.5 py-2 border-b border-sidebar-border/60 shrink-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Next.js App Router (app/)
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              Click any Layout or Page to edit in-place
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-2 pb-10 space-y-3">
              {rootLayouts.length > 0 && (
                <div className="space-y-1">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Root Layout
                  </div>
                  {rootLayouts.map((entry) => (
                    <button
                      key={entry.node.id}
                      type="button"
                      onClick={() => onSelectTargetNode(entry.node.id)}
                      className={cn(
                        "w-full px-2 py-1.5 rounded-md border text-left text-[11px] flex items-center justify-between gap-1.5 cursor-pointer transition-colors",
                        activeTargetNodeId === entry.node.id
                          ? "bg-indigo-500/15 border-indigo-500/50 text-foreground"
                          : "border-border/50 bg-background/50 hover:bg-accent/50",
                      )}
                    >
                      <span className="flex items-center gap-1.5 truncate font-mono">
                        <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        {entry.appFilePath}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {segmentLayouts.length > 0 && (
                <div className="space-y-1">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Route Group Layouts
                  </div>
                  {segmentLayouts.map((entry) => (
                    <button
                      key={entry.node.id}
                      type="button"
                      onClick={() => onSelectTargetNode(entry.node.id)}
                      className={cn(
                        "w-full px-2 py-1.5 rounded-md border text-left text-[11px] flex items-center justify-between gap-1.5 cursor-pointer transition-colors",
                        activeTargetNodeId === entry.node.id
                          ? "bg-indigo-500/15 border-indigo-500/50 text-foreground"
                          : "border-border/50 bg-background/50 hover:bg-accent/50",
                      )}
                    >
                      <span className="flex items-center gap-1.5 truncate font-mono">
                        <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        {entry.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Route Pages
                </div>
                {routePages.map((entry) => (
                  <button
                    key={entry.node.id}
                    type="button"
                    onClick={() => onSelectTargetNode(entry.node.id)}
                    className={cn(
                      "w-full px-2 py-1.5 rounded-md border text-left text-[11px] flex items-center justify-between gap-1.5 cursor-pointer transition-colors",
                      activeTargetNodeId === entry.node.id
                        ? "bg-primary/15 border-primary/50 text-foreground"
                        : "border-border/50 bg-background/50 hover:bg-accent/50",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{entry.label}</div>
                      <div className="text-[9px] font-mono text-muted-foreground truncate">
                        {entry.appFilePath}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </ScrollArea>
        </div>
      )}
    </aside>
  );
}
