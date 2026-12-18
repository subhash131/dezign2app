"use client";

import React, { useState } from "react";
import {
  DesignStyleConfig,
  MotionPreset,
  PageSection,
  SectionComponentBinding,
  StackTier,
  StudioAlignItems,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioFrameDisplay,
  StudioFrameLayout,
  StudioFrameNode,
  StudioJustifyContent,
  StudioNode,
  StudioNodeLayoutPatch,
  StudioPositionMode,
  StudioSizingMode,
  VisibilityRule,
  findStudioNodeById,
  getLegoComponentSpec,
  groupStudioNodesInFrame,
  isSidebarStudioNode,
  resolveNodeEffectiveLayout,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Switch } from "@workspace/ui/components/switch";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import { Badge } from "@workspace/ui/components/badge";
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Bold,
  Box,
  Copy,
  Database,
  Group,
  Italic,
  Layers,
  LayoutTemplate,
  Link2,
  Lock,
  Minus,
  Palette,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Strikethrough,
  Trash2,
  Underline,
  Ungroup,
  Wand2,
  Zap,
} from "lucide-react";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import { StudioBindingInspector } from "./StudioBindingInspector";
import { StudioIconPicker } from "./StudioIconPicker";
import { cn } from "@workspace/ui/lib/utils";

const NONE_SELECT_VALUE = "__none__";

interface InspectorSelectOption {
  value: string;
  label: string;
}

function InspectorSelect({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  title,
  disabled,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly InspectorSelectOption[];
  placeholder?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger
        disabled={disabled}
        className={cn("w-full bg-background px-2 text-xs", className)}
        title={title}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value} className="text-xs">
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface StudioRightInspectorProps {
  selectedNode: StudioNode | null;
  selectedNodeIds?: string[];
  studioRoot?: StudioFrameNode;
  isRootNode: boolean;
  viewport: StudioBreakpoint;
  sections: PageSection[];
  appRouterEntries?: AppRouterTreeEntry[];
  onSelectNode?: (nodeId: string, options?: { toggle?: boolean }) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteSelection?: (nodeIds: string[]) => void;
  onDuplicateNode: (nodeId: string) => void;
  onWrapInFrame: (nodeId: string, display?: StudioFrameDisplay) => void;
  onGroupSelection?: (nodeIds: string[], display?: StudioFrameDisplay) => void;
  onUnwrapFrame: (frameId: string) => void;
  onOpenOverlayArtboard: (nodeId: string) => void;
  onSaveAsCustomComponent: (binding: SectionComponentBinding) => void;
  className?: string;
}

export function StudioRightInspector({
  selectedNode,
  selectedNodeIds = [],
  studioRoot,
  isRootNode,
  viewport,
  sections,
  appRouterEntries = [],
  onSelectNode,
  onUpdateNode,
  onDeleteNode,
  onDeleteSelection,
  onDuplicateNode,
  onWrapInFrame,
  onGroupSelection,
  onUnwrapFrame,
  onOpenOverlayArtboard,
  onSaveAsCustomComponent,
  className,
}: StudioRightInspectorProps) {
  const [tab, setTab] = useState<"style" | "data" | "motion">("style");

  const parentOwner = React.useMemo(() => {
    if (!studioRoot || !selectedNode || selectedNode.id === studioRoot.id) return null;
    const findDirectOwner = (cur: StudioNode): StudioNode | null => {
      if (cur.nodeType === "frame") {
        for (const child of cur.children) {
          if (child.id === selectedNode.id) return cur;
          const nested = findDirectOwner(child);
          if (nested) return nested;
        }
      } else if (cur.nodeType === "component" && cur.slots) {
        for (const slotFrame of Object.values(cur.slots)) {
          if (slotFrame.id === selectedNode.id) return cur;
          const nested = findDirectOwner(slotFrame);
          if (nested) return nested;
        }
      }
      return null;
    };
    return findDirectOwner(studioRoot);
  }, [studioRoot, selectedNode]);

  const multiSelectedNodes = React.useMemo(() => {
    if (!studioRoot || selectedNodeIds.length <= 1) return [];
    return selectedNodeIds
      .map((id) => findStudioNodeById(studioRoot, id))
      .filter((n): n is StudioNode => Boolean(n));
  }, [studioRoot, selectedNodeIds]);

  const multiGroupCheck = React.useMemo(() => {
    if (!studioRoot || selectedNodeIds.length <= 1) return null;
    return groupStudioNodesInFrame(studioRoot, selectedNodeIds, "stack-v");
  }, [studioRoot, selectedNodeIds]);

  if (multiSelectedNodes.length > 1) {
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

  if (!selectedNode) {
    return (
      <aside
        className={cn(
          "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 p-4 flex items-center justify-center text-xs text-muted-foreground text-center",
          className,
        )}
      >
        Select a Frame, Stack, or Component on the canvas to inspect its Framer layout &amp; Next.js props.
      </aside>
    );
  }

  const effective = resolveNodeEffectiveLayout(selectedNode, viewport);
  const style: DesignStyleConfig = selectedNode.style || {};
  const vis: VisibilityRule = selectedNode.visibilityRule || { mode: "always" };
  const motion: MotionPreset = selectedNode.motionPreset || {
    preset: "none",
    durationMs: 250,
  };
  const isBreakpointOverride = viewport !== "desktop";
  const hasOverrideOnViewport =
    viewport === "tablet"
      ? Boolean(selectedNode.responsive?.tablet && Object.keys(selectedNode.responsive.tablet).length > 0)
      : viewport === "mobile"
        ? Boolean(selectedNode.responsive?.mobile && Object.keys(selectedNode.responsive.mobile).length > 0)
        : false;

  const patchLayoutForViewport = (patch: StudioNodeLayoutPatch) => {
    if (viewport === "desktop") {
      const boxKeys: Array<keyof StudioBoxLayout> = [
        "position",
        "pins",
        "widthMode",
        "widthValue",
        "heightMode",
        "heightValue",
        "minWidth",
        "maxWidth",
        "minHeight",
        "maxHeight",
        "aspectRatio",
        "zIndex",
        "overflow",
      ];
      const boxPatch: Partial<StudioBoxLayout> = {};
      for (const k of boxKeys) {
        if (k in patch) {
          (boxPatch as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
        }
      }

      const frameKeys: Array<keyof StudioFrameLayout> = [
        "display",
        "gap",
        "wrap",
        "padding",
        "alignItems",
        "justifyContent",
        "gridColumns",
      ];
      const framePatch: Partial<StudioFrameLayout> = {};
      for (const k of frameKeys) {
        if (k in patch) {
          (framePatch as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
        }
      }

      const nextNodePatch: Partial<StudioNode> = {};
      if (Object.keys(boxPatch).length > 0) {
        nextNodePatch.layout = { ...selectedNode.layout, ...boxPatch };
      }
      if (selectedNode.nodeType === "frame" && Object.keys(framePatch).length > 0) {
        (nextNodePatch as Partial<StudioFrameNode>).frameLayout = {
          ...selectedNode.frameLayout,
          ...framePatch,
        };
      }
      if (patch.hidden !== undefined) {
        nextNodePatch.hidden = patch.hidden;
      }
      onUpdateNode(selectedNode.id, nextNodePatch);
      return;
    }

    onUpdateNode(selectedNode.id, {
      responsive: {
        ...selectedNode.responsive,
        [viewport]: {
          ...(selectedNode.responsive?.[viewport] || {}),
          ...patch,
        },
      },
    });
  };

  const resetViewportOverrides = () => {
    if (viewport === "desktop") return;
    onUpdateNode(selectedNode.id, {
      responsive: {
        ...selectedNode.responsive,
        [viewport]: undefined,
      },
    });
  };

  const patchStyle = (patch: Partial<DesignStyleConfig>) => {
    onUpdateNode(selectedNode.id, { style: { ...style, ...patch } });
  };

  const allStateObjects = sections.flatMap((s) => s.stateObjects || []);

  const spec =
    selectedNode.nodeType === "component"
      ? getLegoComponentSpec(selectedNode.componentType)
      : null;
  const isSidebarNode = isSidebarStudioNode(selectedNode);

  const currentPadding = effective.frameLayout?.padding || {
    top: 16,
    right: 16,
    bottom: 16,
    left: 16,
  };

  return (
    <aside
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 overflow-hidden select-none",
        className,
      )}
    >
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
              ? `frame (${effective.frameLayout?.display || "stack-v"})`
              : selectedNode.nodeType === "children-slot"
                ? "next.js {children} outlet"
                : selectedNode.componentType}
          </div>
        </div>
        {!isRootNode && (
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
              onClick={resetViewportOverrides}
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
        {(
          [
            { id: "style", label: "Style", icon: Palette },
            { id: "data", label: "Data", icon: Database },
            { id: "motion", label: "Motion", icon: Zap },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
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

      {/* Framer Top Alignment Strip */}
      {selectedNode.nodeType === "frame" &&
        effective.frameLayout &&
        effective.frameLayout.display !== "free" && (() => {
          const fl = effective.frameLayout;
          const currentAlign = fl.alignItems || "stretch";
          const currentJustify = fl.justifyContent || "start";
          const isVerticalStack = fl.display !== "stack-h" && fl.display !== "grid";

          const toggleAlign = (value: StudioAlignItems) =>
            patchLayoutForViewport({
              alignItems: currentAlign === value && value !== "stretch" ? "stretch" : value,
            });

          const toggleJustify = (value: StudioJustifyContent) =>
            patchLayoutForViewport({
              justifyContent: currentJustify === value && value !== "start" ? "start" : value,
            });

          const items = isVerticalStack
            ? [
                {
                  key: "v-start",
                  icon: AlignStartHorizontal,
                  title: "Align Top (Justify Start)",
                  active: currentJustify === "start",
                  action: () => toggleJustify("start"),
                },
                {
                  key: "v-center",
                  icon: AlignCenterHorizontal,
                  title: "Align Middle (Justify Center)",
                  active: currentJustify === "center",
                  action: () => toggleJustify("center"),
                },
                {
                  key: "v-end",
                  icon: AlignEndHorizontal,
                  title: "Align Bottom (Justify End)",
                  active: currentJustify === "end",
                  action: () => toggleJustify("end"),
                },
                {
                  key: "h-start",
                  icon: AlignStartVertical,
                  title: "Align Left (Align Start)",
                  active: currentAlign === "start",
                  action: () => toggleAlign("start"),
                },
                {
                  key: "h-center",
                  icon: AlignCenterVertical,
                  title: "Align Center (Align Center)",
                  active: currentAlign === "center",
                  action: () => toggleAlign("center"),
                },
                {
                  key: "h-end",
                  icon: AlignEndVertical,
                  title: "Align Right (Align End)",
                  active: currentAlign === "end",
                  action: () => toggleAlign("end"),
                },
                {
                  key: "between",
                  icon: AlignVerticalSpaceBetween,
                  title: "Space Between (Vertical)",
                  active: currentJustify === "between",
                  action: () => toggleJustify("between"),
                },
                {
                  key: "stretch",
                  icon: AlignHorizontalSpaceBetween,
                  title: "Stretch Horizontally",
                  active: currentAlign === "stretch",
                  action: () => toggleAlign("stretch"),
                },
              ]
            : [
                {
                  key: "v-start",
                  icon: AlignStartHorizontal,
                  title: "Align Top (Align Start)",
                  active: currentAlign === "start",
                  action: () => toggleAlign("start"),
                },
                {
                  key: "v-center",
                  icon: AlignCenterHorizontal,
                  title: "Align Middle (Align Center)",
                  active: currentAlign === "center",
                  action: () => toggleAlign("center"),
                },
                {
                  key: "v-end",
                  icon: AlignEndHorizontal,
                  title: "Align Bottom (Align End)",
                  active: currentAlign === "end",
                  action: () => toggleAlign("end"),
                },
                {
                  key: "h-start",
                  icon: AlignStartVertical,
                  title: "Align Left (Justify Start)",
                  active: currentJustify === "start",
                  action: () => toggleJustify("start"),
                },
                {
                  key: "h-center",
                  icon: AlignCenterVertical,
                  title: "Align Center (Justify Center)",
                  active: currentJustify === "center",
                  action: () => toggleJustify("center"),
                },
                {
                  key: "h-end",
                  icon: AlignEndVertical,
                  title: "Align Right (Justify End)",
                  active: currentJustify === "end",
                  action: () => toggleJustify("end"),
                },
                {
                  key: "between",
                  icon: AlignHorizontalSpaceBetween,
                  title: "Space Between (Horizontal)",
                  active: currentJustify === "between",
                  action: () => toggleJustify("between"),
                },
                {
                  key: "stretch",
                  icon: AlignVerticalSpaceBetween,
                  title: "Stretch Vertically",
                  active: currentAlign === "stretch",
                  action: () => toggleAlign("stretch"),
                },
              ];

          return (
            <div className="px-2.5 py-1.5 border-b border-sidebar-border grid grid-cols-8 gap-0.5 shrink-0">
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.action}
                    title={item.title}
                    aria-label={item.title}
                    aria-pressed={item.active}
                    className={cn(
                      "h-6 rounded flex items-center justify-center cursor-pointer transition-colors border",
                      item.active
                        ? "bg-background text-foreground shadow-xs border-border/60"
                        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/60",
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          );
        })()}

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3 pb-10">
        {tab === "style" && (
          <div className="space-y-4">
            {selectedNode.nodeType === "component" &&
              selectedNode.componentType === "sidebar" && (
                <button
                  type="button"
                  onClick={() => setTab("data")}
                  className="w-full px-2.5 py-2 rounded-md border border-primary/35 bg-primary/10 hover:bg-primary/15 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                      <Wand2 className="w-3 h-3 text-primary shrink-0" />
                      <span>Edit Sidebar &amp; Fake Data</span>
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      Configure groups, items, slots &amp; add components
                    </div>
                  </div>
                  <span className="text-[10px] font-medium text-primary shrink-0">
                    Open →
                  </span>
                </button>
              )}

            <div className="space-y-1">
              <Label className="text-[11px]">Name / Label</Label>
              <Input
                value={selectedNode.label || selectedNode.name}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    label: e.target.value,
                    name: e.target.value || selectedNode.name,
                  })
                }
                className="h-7 text-xs"
              />
            </div>

            {selectedNode.nodeType === "component" &&
              selectedNode.interactionKind === "overlay" && (
                <div className="space-y-1">
                  <Label className="text-[11px]">Trigger Label</Label>
                  <Input
                    value={selectedNode.overlayConfig?.triggerLabel ?? ""}
                    placeholder={selectedNode.label || selectedNode.name}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        overlayConfig: {
                          ...selectedNode.overlayConfig,
                          triggerLabel: e.target.value,
                        },
                      })
                    }
                    className="h-7 text-xs"
                  />
                </div>
              )}

            {/* Icon Picker & Sizing (for Icon bricks directly in Style tab) */}
            {selectedNode.nodeType === "component" &&
              selectedNode.componentType === "icon" && (() => {
                const iconBinding = selectedNode.bindings?.icon;
                const currentIcon =
                  iconBinding?.kind === "static"
                    ? String(iconBinding.value ?? "Sparkles")
                    : selectedNode.propMappings?.icon || "Sparkles";
                const sizeBinding = selectedNode.bindings?.iconSize;
                const currentSize =
                  sizeBinding?.kind === "static"
                    ? Number(sizeBinding.value ?? 20)
                    : selectedNode.propMappings?.iconSize ?? 20;
                const swBinding = selectedNode.bindings?.iconStrokeWidth;
                const currentStrokeWidth =
                  swBinding?.kind === "static"
                    ? Number(swBinding.value ?? 2)
                    : selectedNode.propMappings?.iconStrokeWidth ?? 2;

                return (
                  <div className="space-y-2 pt-2 border-t border-border/50">
                    <Label className="text-[11px] font-semibold flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-muted-foreground" />
                      Icon
                    </Label>
                    <StudioIconPicker
                      value={currentIcon}
                      onChange={(nextIcon) =>
                        onUpdateNode(selectedNode.id, {
                          bindings: {
                            ...selectedNode.bindings,
                            icon: { kind: "static", value: nextIcon || "Sparkles" },
                          },
                        })
                      }
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Size (px)</Label>
                        <Input
                          type="number"
                          min={8}
                          max={128}
                          value={currentSize}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              bindings: {
                                ...selectedNode.bindings,
                                iconSize: { kind: "static", value: Number(e.target.value) || 20 },
                              },
                            })
                          }
                          className="h-7 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Stroke</Label>
                        <Input
                          type="number"
                          min={0.5}
                          max={4}
                          step={0.25}
                          value={currentStrokeWidth}
                          onChange={(e) =>
                            onUpdateNode(selectedNode.id, {
                              bindings: {
                                ...selectedNode.bindings,
                                iconStrokeWidth: {
                                  kind: "static",
                                  value: Number(e.target.value) || 2,
                                },
                              },
                            })
                          }
                          className="h-7 text-xs font-mono"
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* Framer Link Section (Next.js <Link>) */}
            {!(
              selectedNode.nodeType === "component" &&
              selectedNode.interactionKind === "overlay"
            ) && (
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold flex items-center gap-1">
                    <Link2 className="w-3 h-3 text-muted-foreground" />
                    Link
                  </Label>
                  {selectedNode.linkTo && (
                    <button
                      type="button"
                      onClick={() => onUpdateNode(selectedNode.id, { linkTo: undefined })}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Clear Link"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <Input
                  list={`studio-routes-${selectedNode.id}`}
                  value={selectedNode.linkTo || ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, { linkTo: e.target.value || undefined })
                  }
                  placeholder="Page or URL... (e.g. /dashboard)"
                  className="h-7 text-xs font-mono"
                />
                <datalist id={`studio-routes-${selectedNode.id}`}>
                  {appRouterEntries
                    .filter((e) => e.kind === "page")
                    .map((e) => (
                      <option key={e.node.id} value={e.routeUrl}>
                        {e.label}
                      </option>
                    ))}
                </datalist>
              </div>
            )}

            {/* Position & Z-Index */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[11px] font-semibold">Position</Label>
                {isSidebarNode && (
                  <span
                    data-testid="sidebar-position-frozen-badge"
                    className="inline-flex items-center gap-1 text-[9px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded"
                    title="Sidebar position is managed automatically by Shadcn Sidebar"
                  >
                    <Lock className="w-2.5 h-2.5" />
                    Frozen
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <InspectorSelect
                  disabled={isSidebarNode}
                  value={effective.box.position}
                  onValueChange={(val) => {
                    if (isSidebarNode) return;
                    patchLayoutForViewport({
                      position: val as StudioPositionMode,
                    });
                  }}
                  title={isSidebarNode ? "Sidebar position is frozen" : undefined}
                  options={[
                    { value: "relative", label: "Relative (Flow)" },
                    { value: "absolute", label: "Absolute" },
                    { value: "sticky", label: "Sticky" },
                    { value: "fixed", label: "Fixed" },
                  ]}
                />
                <Input
                  type="number"
                  value={effective.box.zIndex ?? 0}
                  onChange={(e) =>
                    patchLayoutForViewport({
                      zIndex: Number(e.target.value) || 0,
                    })
                  }
                  placeholder="Z-Index"
                  className="h-7 text-xs font-mono"
                />
              </div>

              {(effective.box.position === "absolute" ||
                effective.box.position === "sticky" ||
                effective.box.position === "fixed") && (
                  <div className="grid grid-cols-4 gap-1">
                    {(["top", "right", "bottom", "left"] as const).map((pinKey) => (
                      <div key={pinKey} className="space-y-0.5">
                        <Label className="text-[9px] text-muted-foreground uppercase">
                          {pinKey[0]}
                        </Label>
                        <Input
                          disabled={isSidebarNode}
                          value={effective.box.pins?.[pinKey] || ""}
                          onChange={(e) => {
                            if (isSidebarNode) return;
                            patchLayoutForViewport({
                              pins: {
                                ...(effective.box.pins || {}),
                                [pinKey]: e.target.value || undefined,
                              },
                            });
                          }}
                          placeholder="0px"
                          className="h-6 text-[10px] font-mono px-1.5"
                        />
                      </div>
                    ))}
                  </div>
                )}
            </div>

            {/* Size (Width / Height Modes: Fill / Fit / Fixed / Relative / Viewport) */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Size</Label>
              <div className="space-y-1.5">
                <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Width</span>
                  <Input
                    disabled={
                      effective.box.widthMode !== "fixed" &&
                      effective.box.widthMode !== "relative" &&
                      effective.box.widthMode !== "viewport"
                    }
                    value={
                      effective.box.widthMode === "fixed" ||
                        effective.box.widthMode === "relative" ||
                        effective.box.widthMode === "viewport"
                        ? effective.box.widthValue || ""
                        : effective.box.widthMode === "fill"
                          ? "1fr"
                          : "Fit"
                    }
                    placeholder={
                      effective.box.widthMode === "viewport"
                        ? "100vw"
                        : effective.box.widthMode === "relative"
                          ? "50%"
                          : "320px"
                    }
                    onChange={(e) =>
                      patchLayoutForViewport({ widthValue: e.target.value })
                    }
                    className="h-7 text-xs font-mono"
                  />
                  <InspectorSelect
                    value={effective.box.widthMode}
                    onValueChange={(val) => {
                      const mode = val as StudioSizingMode;
                      patchLayoutForViewport({
                        widthMode: mode,
                        widthValue:
                          mode === "fixed"
                            ? effective.box.widthValue || "320px"
                            : mode === "relative"
                              ? effective.box.widthValue || "50%"
                              : mode === "viewport"
                                ? effective.box.widthValue && /vw/i.test(effective.box.widthValue)
                                  ? effective.box.widthValue
                                  : "100vw"
                                : undefined,
                      });
                    }}
                    className="px-1.5 text-[11px]"
                    options={[
                      { value: "fill", label: "Fill" },
                      { value: "hug", label: "Fit" },
                      { value: "fixed", label: "Fixed" },
                      { value: "relative", label: "Rel %" },
                      { value: "viewport", label: "Viewport" },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Height</span>
                  <Input
                    disabled={
                      effective.box.heightMode !== "fixed" &&
                      effective.box.heightMode !== "relative" &&
                      effective.box.heightMode !== "viewport"
                    }
                    value={
                      effective.box.heightMode === "fixed" ||
                        effective.box.heightMode === "relative" ||
                        effective.box.heightMode === "viewport"
                        ? effective.box.heightValue || ""
                        : effective.box.heightMode === "fill"
                          ? "1fr"
                          : "Fit"
                    }
                    placeholder={
                      effective.box.heightMode === "viewport"
                        ? "100vh"
                        : effective.box.heightMode === "relative"
                          ? "50%"
                          : "200px"
                    }
                    onChange={(e) =>
                      patchLayoutForViewport({ heightValue: e.target.value })
                    }
                    className="h-7 text-xs font-mono"
                  />
                  <InspectorSelect
                    value={effective.box.heightMode}
                    onValueChange={(val) => {
                      const mode = val as StudioSizingMode;
                      patchLayoutForViewport({
                        heightMode: mode,
                        heightValue:
                          mode === "fixed"
                            ? effective.box.heightValue || "200px"
                            : mode === "relative"
                              ? effective.box.heightValue || "50%"
                              : mode === "viewport"
                                ? effective.box.heightValue && /vh/i.test(effective.box.heightValue)
                                  ? effective.box.heightValue
                                  : "100vh"
                                : undefined,
                      });
                    }}
                    className="px-1.5 text-[11px]"
                    options={[
                      { value: "hug", label: "Fit" },
                      { value: "fill", label: "Fill" },
                      { value: "fixed", label: "Fixed" },
                      { value: "relative", label: "Rel %" },
                      { value: "viewport", label: "Viewport" },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-[54px_1fr] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Overflow</span>
                  <InspectorSelect
                    value={effective.box.overflow || "visible"}
                    onValueChange={(val) =>
                      patchLayoutForViewport({
                        overflow: val as StudioBoxLayout["overflow"],
                      })
                    }
                    className="px-1.5 text-[11px]"
                    title="Overflow"
                    options={[
                      { value: "visible", label: "Visible" },
                      { value: "hidden", label: "Hidden" },
                      { value: "auto", label: "Scroll" },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <div className="space-y-0.5">
                    <Label className="text-[9px] text-muted-foreground">Min W</Label>
                    <Input
                      value={effective.box.minWidth || ""}
                      onChange={(e) =>
                        patchLayoutForViewport({ minWidth: e.target.value || undefined })
                      }
                      placeholder="None"
                      className="h-6 text-[11px] font-mono px-1.5"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[9px] text-muted-foreground">Max W</Label>
                    <Input
                      value={effective.box.maxWidth || ""}
                      onChange={(e) =>
                        patchLayoutForViewport({ maxWidth: e.target.value || undefined })
                      }
                      placeholder="None"
                      className="h-6 text-[11px] font-mono px-1.5"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[9px] text-muted-foreground">Min H</Label>
                    <Input
                      value={effective.box.minHeight || ""}
                      onChange={(e) =>
                        patchLayoutForViewport({ minHeight: e.target.value || undefined })
                      }
                      placeholder="None"
                      className="h-6 text-[11px] font-mono px-1.5"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <Label className="text-[9px] text-muted-foreground">Max H</Label>
                    <Input
                      value={effective.box.maxHeight || ""}
                      onChange={(e) =>
                        patchLayoutForViewport({ maxHeight: e.target.value || undefined })
                      }
                      placeholder="None"
                      className="h-6 text-[11px] font-mono px-1.5"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Framer Repeat (.map array binding) */}
            {!isRootNode && selectedNode.nodeType !== "children-slot" && (
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold flex items-center gap-1">
                    <Repeat className="w-3 h-3 text-muted-foreground" />
                    Repeat (.map)
                  </Label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateNode(selectedNode.id, {
                        repeat: selectedNode.repeat?.enabled
                          ? undefined
                          : { enabled: true, arrayStateName: allStateObjects[0]?.name || "items", itemAlias: "item" },
                      })
                    }
                    className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                    title={selectedNode.repeat?.enabled ? "Remove Repeat" : "Add Array Repeat"}
                  >
                    {selectedNode.repeat?.enabled ? (
                      <Minus className="w-3 h-3" />
                    ) : (
                      <Plus className="w-3 h-3" />
                    )}
                  </button>
                </div>
                {selectedNode.repeat?.enabled && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      value={selectedNode.repeat.arrayStateName || ""}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          repeat: {
                            ...selectedNode.repeat!,
                            arrayStateName: e.target.value,
                          },
                        })
                      }
                      placeholder="items"
                      className="h-7 text-xs font-mono"
                    />
                    <Input
                      value={selectedNode.repeat.itemAlias || "item"}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          repeat: {
                            ...selectedNode.repeat!,
                            itemAlias: e.target.value,
                          },
                        })
                      }
                      placeholder="item"
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Frame Auto-Layout (Stack / Grid) */}
            {selectedNode.nodeType === "frame" && effective.frameLayout && (
              <div className="space-y-2.5 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold">Layout</Label>
                  <Badge variant="outline" className="text-[9px] font-mono">
                    {effective.frameLayout.display}
                  </Badge>
                </div>

                {/* Framer Type: Stack | Grid | Free */}
                <div className="grid grid-cols-[54px_1fr] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Type</span>
                  <div className="grid grid-cols-3 bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
                    {(
                      [
                        { id: "stack", label: "Stack" },
                        { id: "grid", label: "Grid" },
                        { id: "free", label: "Free" },
                      ] as const
                    ).map((t) => {
                      const isStack =
                        effective.frameLayout?.display === "stack-h" ||
                        effective.frameLayout?.display === "stack-v";
                      const active =
                        (t.id === "stack" && isStack) ||
                        effective.frameLayout?.display === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            patchLayoutForViewport({
                              display: t.id === "stack" ? "stack-v" : t.id,
                            })
                          }
                          className={cn(
                            "py-1 rounded text-[10px] font-medium cursor-pointer transition-colors",
                            active
                              ? "bg-muted text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Framer Direction: ↔ | ↕ */}
                {(effective.frameLayout.display === "stack-h" ||
                  effective.frameLayout.display === "stack-v") && (
                    <div className="grid grid-cols-[54px_1fr] items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">Direction</span>
                      <div className="grid grid-cols-2 bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
                        <button
                          type="button"
                          onClick={() => patchLayoutForViewport({ display: "stack-h" })}
                          title="Horizontal Row"
                          className={cn(
                            "py-1 rounded flex items-center justify-center cursor-pointer transition-colors",
                            effective.frameLayout.display === "stack-h"
                              ? "bg-muted text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => patchLayoutForViewport({ display: "stack-v" })}
                          title="Vertical Column"
                          className={cn(
                            "py-1 rounded flex items-center justify-center cursor-pointer transition-colors",
                            effective.frameLayout.display === "stack-v"
                              ? "bg-muted text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <ArrowUpDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                {effective.frameLayout.display !== "free" && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Gap (px)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={120}
                          value={effective.frameLayout.gap ?? 4}
                          onChange={(e) =>
                            patchLayoutForViewport({ gap: Number(e.target.value) || 0 })
                          }
                          className="h-7 text-xs font-mono"
                        />
                      </div>
                      {effective.frameLayout.display === "grid" ? (
                        <div className="space-y-1">
                          <Label className="text-[10px] text-muted-foreground">
                            Columns
                          </Label>
                          <Input
                            type="number"
                            min={1}
                            max={12}
                            value={effective.frameLayout.gridColumns ?? 2}
                            onChange={(e) =>
                              patchLayoutForViewport({
                                gridColumns: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                            className="h-7 text-xs font-mono"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <Label className="text-[10px] text-muted-foreground">Wrap</Label>
                          <div className="h-7 flex items-center">
                            <Switch
                              checked={Boolean(effective.frameLayout.wrap)}
                              onCheckedChange={(v) => patchLayoutForViewport({ wrap: v })}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Align</Label>
                        <InspectorSelect
                          value={effective.frameLayout.alignItems || "stretch"}
                          onValueChange={(val) =>
                            patchLayoutForViewport({
                              alignItems: val as StudioAlignItems,
                            })
                          }
                          className="px-1.5"
                          options={[
                            { value: "stretch", label: "Stretch" },
                            { value: "start", label: "Start" },
                            { value: "center", label: "Center" },
                            { value: "end", label: "End" },
                          ]}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Distribute</Label>
                        <InspectorSelect
                          value={effective.frameLayout.justifyContent || "start"}
                          onValueChange={(val) =>
                            patchLayoutForViewport({
                              justifyContent: val as StudioJustifyContent,
                            })
                          }
                          className="px-1.5"
                          options={[
                            { value: "start", label: "Start" },
                            { value: "center", label: "Center" },
                            { value: "end", label: "End" },
                            { value: "between", label: "Space Between" },
                            { value: "around", label: "Space Around" },
                          ]}
                        />
                      </div>
                    </div>
                  </>
                )}

                {/* 4-Side Padding */}
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    Padding (T / R / B / L px)
                  </Label>
                  <div className="grid grid-cols-4 gap-1">
                    {(["top", "right", "bottom", "left"] as const).map((side) => (
                      <Input
                        key={side}
                        type="number"
                        min={0}
                        value={currentPadding[side]}
                        onChange={(e) =>
                          patchLayoutForViewport({
                            padding: {
                              ...currentPadding,
                              [side]: Math.max(0, Number(e.target.value) || 0),
                            },
                          })
                        }
                        className="h-6 text-[10px] font-mono px-1.5"
                      />
                    ))}
                  </div>
                </div>

                {/* Next.js Tag & Render Mode */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">HTML Tag</Label>
                    <InspectorSelect
                      value={selectedNode.htmlTag || "div"}
                      onValueChange={(val) =>
                        onUpdateNode(selectedNode.id, {
                          htmlTag: val as StudioFrameNode["htmlTag"],
                        })
                      }
                      className="px-1.5"
                      options={[
                        { value: "div", label: "div" },
                        { value: "section", label: "section" },
                        { value: "header", label: "header" },
                        { value: "main", label: "main" },
                        { value: "aside", label: "aside" },
                        { value: "nav", label: "nav" },
                        { value: "footer", label: "footer" },
                      ]}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Next.js Boundary</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full h-7 text-xs"
                      onClick={() =>
                        onUpdateNode(selectedNode.id, {
                          renderMode:
                            selectedNode.renderMode === "client" ? "server" : "client",
                        })
                      }
                    >
                      {selectedNode.renderMode === "client" ? "Client" : "Server"}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Appearance / Design Tokens */}
            <div className="space-y-3 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Appearance</Label>
              {spec && spec.supportedVariants.length > 1 && selectedNode.nodeType === "component" && (
                <div className="space-y-1">
                  <Label className="text-[11px]">Variant</Label>
                  <InspectorSelect
                    value={selectedNode.variant || "default"}
                    onValueChange={(val) =>
                      onUpdateNode(selectedNode.id, { variant: val })
                    }
                    options={spec.supportedVariants.map((v) => ({
                      value: v,
                      label: v,
                    }))}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Background</Label>
                  <Input
                    value={style.background || ""}
                    onChange={(e) => patchStyle({ background: e.target.value || undefined })}
                    placeholder="e.g. #1e293b"
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Text Color</Label>
                  <Input
                    value={style.textColor || ""}
                    onChange={(e) => patchStyle({ textColor: e.target.value || undefined })}
                    placeholder="e.g. #f8fafc"
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Radius</Label>
                  {(() => {
                    const PRESETS = new Set(["none", "sm", "md", "lg", "xl", "full"]);
                    const rawRadius = style.borderRadius;
                    const isCustomRadius = Boolean(rawRadius && !PRESETS.has(rawRadius));
                    return (
                      <>
                        <InspectorSelect
                          value={isCustomRadius ? "custom" : rawRadius || "md"}
                          onValueChange={(val) => {
                            if (val === "custom") {
                              patchStyle({
                                borderRadius: isCustomRadius ? rawRadius : "8px",
                              });
                            } else {
                              patchStyle({
                                borderRadius: val as DesignStyleConfig["borderRadius"],
                              });
                            }
                          }}
                          options={[
                            { value: "none", label: "None" },
                            { value: "sm", label: "SM" },
                            { value: "md", label: "MD" },
                            { value: "lg", label: "LG" },
                            { value: "xl", label: "XL" },
                            { value: "full", label: "Full" },
                            { value: "custom", label: "Custom" },
                          ]}
                        />
                        {isCustomRadius && (
                          <Input
                            value={rawRadius || ""}
                            onChange={(e) =>
                              patchStyle({ borderRadius: e.target.value || undefined })
                            }
                            placeholder="e.g. 12, 12px, 50%"
                            className="h-7 text-xs font-mono"
                          />
                        )}
                      </>
                    );
                  })()}
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Shadow</Label>
                  <InspectorSelect
                    value={style.shadow || "none"}
                    onValueChange={(val) =>
                      patchStyle({ shadow: val as DesignStyleConfig["shadow"] })
                    }
                    options={[
                      { value: "none", label: "None" },
                      { value: "sm", label: "SM" },
                      { value: "md", label: "MD" },
                      { value: "lg", label: "LG" },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Border Width</Label>
                  <InspectorSelect
                    value={style.borderWidth || "0"}
                    onValueChange={(val) =>
                      patchStyle({
                        borderWidth: val as DesignStyleConfig["borderWidth"],
                      })
                    }
                    options={[
                      { value: "0", label: "0px" },
                      { value: "1", label: "1px" },
                      { value: "2", label: "2px" },
                      { value: "4", label: "4px" },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Border Color</Label>
                  <Input
                    value={style.borderColor || ""}
                    onChange={(e) => patchStyle({ borderColor: e.target.value || undefined })}
                    placeholder="var(--border)"
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Font Size</Label>
                  <InspectorSelect
                    value={style.fontSize || "sm"}
                    onValueChange={(val) =>
                      patchStyle({ fontSize: val as DesignStyleConfig["fontSize"] })
                    }
                    options={[
                      { value: "xs", label: "XS" },
                      { value: "sm", label: "SM" },
                      { value: "base", label: "Base" },
                      { value: "lg", label: "LG" },
                      { value: "xl", label: "XL" },
                      { value: "2xl", label: "2XL" },
                      { value: "3xl", label: "3XL" },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Font Weight</Label>
                  <InspectorSelect
                    value={style.fontWeight || NONE_SELECT_VALUE}
                    onValueChange={(val) =>
                      patchStyle({
                        fontWeight:
                          val === NONE_SELECT_VALUE
                            ? undefined
                            : (val as DesignStyleConfig["fontWeight"]),
                      })
                    }
                    options={[
                      { value: NONE_SELECT_VALUE, label: "Default" },
                      { value: "normal", label: "Normal" },
                      { value: "medium", label: "Medium" },
                      { value: "semibold", label: "Semibold" },
                      { value: "bold", label: "Bold" },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Decoration</Label>
                  <div className="grid grid-cols-4 gap-1 bg-muted/40 p-0.5 rounded-md border">
                    {(
                      [
                        {
                          key: "bold",
                          label: "Bold",
                          Icon: Bold,
                          active: style.fontWeight === "bold",
                          onToggle: () =>
                            patchStyle({
                              fontWeight: style.fontWeight === "bold" ? undefined : "bold",
                            }),
                        },
                        {
                          key: "italic",
                          label: "Italic",
                          Icon: Italic,
                          active: style.fontStyle === "italic",
                          onToggle: () =>
                            patchStyle({
                              fontStyle: style.fontStyle === "italic" ? undefined : "italic",
                            }),
                        },
                        {
                          key: "underline",
                          label: "Underline",
                          Icon: Underline,
                          active: style.textDecoration === "underline",
                          onToggle: () =>
                            patchStyle({
                              textDecoration:
                                style.textDecoration === "underline" ? undefined : "underline",
                            }),
                        },
                        {
                          key: "line-through",
                          label: "Strikethrough",
                          Icon: Strikethrough,
                          active: style.textDecoration === "line-through",
                          onToggle: () =>
                            patchStyle({
                              textDecoration:
                                style.textDecoration === "line-through"
                                  ? undefined
                                  : "line-through",
                            }),
                        },
                      ] as const
                    ).map(({ key, label, Icon, active, onToggle }) => (
                      <button
                        key={key}
                        type="button"
                        title={label}
                        aria-label={label}
                        aria-pressed={active}
                        onClick={onToggle}
                        className={`h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                          active
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Opacity</Label>
                  <Input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    value={style.opacity ?? 1}
                    onChange={(e) => patchStyle({ opacity: Number(e.target.value) })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Text Align</Label>
                <div className="grid grid-cols-3 gap-1 bg-muted/40 p-0.5 rounded-md border">
                  {(
                    [
                      { value: "left", label: "Align Left", Icon: AlignLeft },
                      { value: "center", label: "Align Center", Icon: AlignCenter },
                      { value: "right", label: "Align Right", Icon: AlignRight },
                    ] as const
                  ).map(({ value, label, Icon }) => {
                    const active = style.textAlign === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        title={label}
                        aria-label={label}
                        onClick={() =>
                          patchStyle({ textAlign: active ? undefined : value })
                        }
                        className={`h-6 rounded flex items-center justify-center transition-colors cursor-pointer ${
                          active
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Quick Frame / Overlay / Custom Actions */}
            {!isRootNode && (
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] gap-1"
                    onClick={() => onWrapInFrame(selectedNode.id, "stack-v")}
                    title="Wrap selection in Stack (Ctrl+G)"
                  >
                    <Group className="w-3 h-3" />
                    Wrap Stack
                  </Button>
                  {selectedNode.nodeType === "frame" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-[11px] gap-1"
                      onClick={() => onUnwrapFrame(selectedNode.id)}
                      title="Ungroup Frame (Ctrl+Shift+G)"
                    >
                      <Ungroup className="w-3 h-3" />
                      Ungroup
                    </Button>
                  )}
                </div>

                {selectedNode.nodeType === "component" &&
                  selectedNode.interactionKind === "overlay" && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full h-7 text-xs gap-1.5"
                      onClick={() => onOpenOverlayArtboard(selectedNode.id)}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Edit Overlay Sub-Artboard
                    </Button>
                  )}

                {selectedNode.nodeType === "component" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full h-7 text-xs gap-1.5"
                    onClick={() =>
                      onSaveAsCustomComponent({
                        id: selectedNode.id,
                        name: selectedNode.name,
                        label: selectedNode.label,
                        componentType: selectedNode.componentType,
                        variant: selectedNode.variant,
                        style: selectedNode.style,
                      })
                    }
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    Save as Custom Component
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {tab === "data" && (
          <div className="space-y-3">
            {selectedNode.nodeType === "children-slot" && (
              <div className="space-y-2">
                <Label className="text-[11px] font-semibold">
                  Next.js {"{children}"} Outlet
                </Label>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">
                    Suspense Fallback Text (optional)
                  </Label>
                  <Input
                    value={selectedNode.suspenseFallback || ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        suspenseFallback: e.target.value || undefined,
                      })
                    }
                    placeholder="e.g. Loading page..."
                    className="h-7 text-xs"
                  />
                </div>
              </div>
            )}

            {selectedNode.nodeType === "component" && (
              <StudioBindingInspector
                selectedNode={selectedNode}
                studioRoot={studioRoot}
                sections={sections}
                appRouterEntries={appRouterEntries}
                onUpdateNode={onUpdateNode}
                onSelectNode={onSelectNode}
              />
            )}

            {/* Conditional Visibility */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Conditional Visibility</Label>
              <InspectorSelect
                value={vis.mode}
                onValueChange={(val) =>
                  onUpdateNode(selectedNode.id, {
                    visibilityRule: {
                      ...vis,
                      mode: val as VisibilityRule["mode"],
                    },
                  })
                }
                options={[
                  { value: "always", label: "Always Visible" },
                  { value: "state_truthy", label: "When State is Truthy" },
                  { value: "state_falsy", label: "When State is Falsy" },
                  { value: "equals", label: "When State Equals" },
                  { value: "expression", label: "Custom Expression" },
                ]}
              />

              {(vis.mode === "state_truthy" ||
                vis.mode === "state_falsy" ||
                vis.mode === "equals") && (
                  <Input
                    value={vis.stateName || ""}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        visibilityRule: { ...vis, stateName: e.target.value },
                      })
                    }
                    placeholder="State variable name"
                    className="h-7 text-xs font-mono"
                  />
                )}

              {vis.mode === "equals" && (
                <Input
                  value={vis.compareValue || ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      visibilityRule: { ...vis, compareValue: e.target.value },
                    })
                  }
                  placeholder="Expected value"
                  className="h-7 text-xs"
                />
              )}

              {vis.mode === "expression" && (
                <Input
                  value={vis.expression || ""}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, {
                      visibilityRule: { ...vis, expression: e.target.value },
                    })
                  }
                  placeholder="e.g. count > 0"
                  className="h-7 text-xs font-mono"
                />
              )}
            </div>

            {/* Z-Tier */}
            <div className="space-y-1 pt-2 border-t border-border/50">
              <Label className="text-[11px]">Stack Tier</Label>
              <InspectorSelect
                value={selectedNode.stackTier || "flow"}
                onValueChange={(val) =>
                  onUpdateNode(selectedNode.id, {
                    stackTier: val as StackTier,
                  })
                }
                options={[
                  { value: "flow", label: "Flow (z-0)" },
                  { value: "elevated", label: "Elevated (z-10)" },
                  { value: "sticky", label: "Sticky (z-30)" },
                  { value: "overlay", label: "Overlay (z-50)" },
                ]}
              />
            </div>
          </div>
        )}

        {tab === "motion" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px]">Framer Motion Preset</Label>
              <InspectorSelect
                value={motion.preset}
                onValueChange={(val) =>
                  onUpdateNode(selectedNode.id, {
                    motionPreset: {
                      ...motion,
                      preset: val as MotionPreset["preset"],
                    },
                  })
                }
                options={[
                  { value: "none", label: "None (Static)" },
                  { value: "fade", label: "Fade In" },
                  { value: "slide-up", label: "Slide Up" },
                  { value: "slide-down", label: "Slide Down" },
                  { value: "slide-left", label: "Slide Left" },
                  { value: "slide-right", label: "Slide Right" },
                  { value: "scale", label: "Scale Pop" },
                  { value: "hover-lift", label: "Hover Lift" },
                  { value: "spring", label: "Spring" },
                ]}
              />
            </div>

            {motion.preset !== "none" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Duration (ms)</Label>
                    <Input
                      type="number"
                      min={50}
                      max={3000}
                      step={50}
                      value={motion.durationMs ?? 250}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          motionPreset: {
                            ...motion,
                            durationMs: Number(e.target.value) || 250,
                          },
                        })
                      }
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Delay (ms)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={2000}
                      step={50}
                      value={motion.delayMs ?? 0}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          motionPreset: {
                            ...motion,
                            delayMs: Number(e.target.value) || 0,
                          },
                        })
                      }
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <Label className="text-xs">AnimatePresence Exit</Label>
                  <Switch
                    checked={Boolean(motion.animatePresence)}
                    onCheckedChange={(v) =>
                      onUpdateNode(selectedNode.id, {
                        motionPreset: { ...motion, animatePresence: v },
                      })
                    }
                  />
                </div>
              </>
            )}
          </div>
        )}
        </div>
      </ScrollArea>
    </aside>
  );
}
