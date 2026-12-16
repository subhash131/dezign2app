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
  getLegoComponentSpec,
  resolveNodeEffectiveLayout,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import { Badge } from "@workspace/ui/components/badge";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  ArrowLeftRight,
  ArrowUpDown,
  Box,
  Copy,
  Database,
  Group,
  Layers,
  LayoutTemplate,
  Link2,
  Minus,
  Palette,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Trash2,
  Ungroup,
  Zap,
} from "lucide-react";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import { cn } from "@workspace/ui/lib/utils";

interface StudioRightInspectorProps {
  selectedNode: StudioNode | null;
  isRootNode: boolean;
  viewport: StudioBreakpoint;
  sections: PageSection[];
  appRouterEntries?: AppRouterTreeEntry[];
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDuplicateNode: (nodeId: string) => void;
  onWrapInFrame: (nodeId: string, display?: StudioFrameDisplay) => void;
  onUnwrapFrame: (frameId: string) => void;
  onOpenOverlayArtboard: (nodeId: string) => void;
  onSaveAsCustomComponent: (binding: SectionComponentBinding) => void;
}

export function StudioRightInspector({
  selectedNode,
  isRootNode,
  viewport,
  sections,
  appRouterEntries = [],
  onUpdateNode,
  onDeleteNode,
  onDuplicateNode,
  onWrapInFrame,
  onUnwrapFrame,
  onOpenOverlayArtboard,
  onSaveAsCustomComponent,
}: StudioRightInspectorProps) {
  const [tab, setTab] = useState<"layout" | "style" | "data" | "motion">("layout");

  if (!selectedNode) {
    return (
      <aside className="w-72 shrink-0 border-l border-sidebar-border bg-sidebar/90 p-4 flex items-center justify-center text-xs text-muted-foreground text-center">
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

  const allStates = sections.flatMap((s) => s.states || []);
  const allStateObjects = sections.flatMap((s) => s.stateObjects || []);
  const allActions = sections.flatMap((s) => s.actions || []);

  const spec =
    selectedNode.nodeType === "component"
      ? getLegoComponentSpec(selectedNode.componentType)
      : null;

  const currentPadding = effective.frameLayout?.padding || {
    top: 16,
    right: 16,
    bottom: 16,
    left: 16,
  };

  return (
    <aside className="w-72 shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 select-none">
      {/* Node Header */}
      <div className="p-2.5 border-b border-sidebar-border flex items-center justify-between gap-2">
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
            {selectedNode.nodeType !== "children-slot" && (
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
        <div className="px-2.5 py-1 border-b border-sidebar-border bg-primary/10 flex items-center justify-between text-[10px]">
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

      {/* 4 Inspector Tabs */}
      <div className="p-1.5 border-b border-sidebar-border grid grid-cols-4 gap-1">
        {(
          [
            { id: "layout", label: "Style", icon: Box },
            { id: "style", label: "Tokens", icon: Palette },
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
      {selectedNode.nodeType === "frame" && effective.frameLayout && (
        <div className="px-2.5 py-1.5 border-b border-sidebar-border grid grid-cols-8 gap-0.5">
          {[
            { icon: AlignStartHorizontal, title: "Align Start", action: () => patchLayoutForViewport({ alignItems: "start" }) },
            { icon: AlignCenterHorizontal, title: "Align Center", action: () => patchLayoutForViewport({ alignItems: "center" }) },
            { icon: AlignEndHorizontal, title: "Align End", action: () => patchLayoutForViewport({ alignItems: "end" }) },
            { icon: AlignStartVertical, title: "Justify Start", action: () => patchLayoutForViewport({ justifyContent: "start" }) },
            { icon: AlignCenterVertical, title: "Justify Center", action: () => patchLayoutForViewport({ justifyContent: "center" }) },
            { icon: AlignEndVertical, title: "Justify End", action: () => patchLayoutForViewport({ justifyContent: "end" }) },
            { icon: AlignHorizontalSpaceBetween, title: "Space Between", action: () => patchLayoutForViewport({ justifyContent: "between" }) },
            { icon: AlignVerticalSpaceBetween, title: "Stretch", action: () => patchLayoutForViewport({ alignItems: "stretch" }) },
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={idx}
                type="button"
                onClick={item.action}
                title={item.title}
                className="h-6 rounded hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      )}

      <ScrollArea className="flex-1 p-3">
        {tab === "layout" && (
          <div className="space-y-4">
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

            {/* Framer Link Section (Next.js <Link>) */}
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

            {/* Position & Z-Index */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Position</Label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={effective.box.position}
                  onChange={(e) =>
                    patchLayoutForViewport({
                      position: e.target.value as StudioPositionMode,
                    })
                  }
                  className="h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="relative">Relative (Flow)</option>
                  <option value="absolute">Absolute</option>
                  <option value="sticky">Sticky</option>
                  <option value="fixed">Fixed</option>
                </select>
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
                        value={effective.box.pins?.[pinKey] || ""}
                        onChange={(e) =>
                          patchLayoutForViewport({
                            pins: {
                              ...(effective.box.pins || {}),
                              [pinKey]: e.target.value || undefined,
                            },
                          })
                        }
                        placeholder="0px"
                        className="h-6 text-[10px] font-mono px-1.5"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Size (Width / Height Modes: Fill / Fit / Fixed / Relative) */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Size</Label>
              <div className="space-y-1.5">
                <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Width</span>
                  <Input
                    disabled={
                      effective.box.widthMode !== "fixed" &&
                      effective.box.widthMode !== "relative"
                    }
                    value={
                      effective.box.widthMode === "fixed" ||
                      effective.box.widthMode === "relative"
                        ? effective.box.widthValue || ""
                        : effective.box.widthMode === "fill"
                          ? "1fr"
                          : "Fit"
                    }
                    onChange={(e) =>
                      patchLayoutForViewport({ widthValue: e.target.value })
                    }
                    className="h-7 text-xs font-mono"
                  />
                  <select
                    value={effective.box.widthMode}
                    onChange={(e) => {
                      const mode = e.target.value as StudioSizingMode;
                      patchLayoutForViewport({
                        widthMode: mode,
                        widthValue:
                          mode === "fixed"
                            ? effective.box.widthValue || "320px"
                            : mode === "relative"
                              ? effective.box.widthValue || "50%"
                              : undefined,
                      });
                    }}
                    className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
                  >
                    <option value="fill">Fill</option>
                    <option value="hug">Fit</option>
                    <option value="fixed">Fixed</option>
                    <option value="relative">Rel %</option>
                  </select>
                </div>

                <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Height</span>
                  <Input
                    disabled={
                      effective.box.heightMode !== "fixed" &&
                      effective.box.heightMode !== "relative"
                    }
                    value={
                      effective.box.heightMode === "fixed" ||
                      effective.box.heightMode === "relative"
                        ? effective.box.heightValue || ""
                        : effective.box.heightMode === "fill"
                          ? "1fr"
                          : "Fit"
                    }
                    onChange={(e) =>
                      patchLayoutForViewport({ heightValue: e.target.value })
                    }
                    className="h-7 text-xs font-mono"
                  />
                  <select
                    value={effective.box.heightMode}
                    onChange={(e) => {
                      const mode = e.target.value as StudioSizingMode;
                      patchLayoutForViewport({
                        heightMode: mode,
                        heightValue:
                          mode === "fixed"
                            ? effective.box.heightValue || "200px"
                            : mode === "relative"
                              ? effective.box.heightValue || "50%"
                              : undefined,
                      });
                    }}
                    className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
                  >
                    <option value="hug">Fit</option>
                    <option value="fill">Fill</option>
                    <option value="fixed">Fixed</option>
                    <option value="relative">Rel %</option>
                  </select>
                </div>

                <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Max W</span>
                  <Input
                    value={effective.box.maxWidth || ""}
                    onChange={(e) =>
                      patchLayoutForViewport({ maxWidth: e.target.value || undefined })
                    }
                    placeholder="None"
                    className="h-7 text-xs font-mono"
                  />
                  <select
                    value={effective.box.overflow || "visible"}
                    onChange={(e) =>
                      patchLayoutForViewport({
                        overflow: e.target.value as StudioBoxLayout["overflow"],
                      })
                    }
                    className="h-7 rounded-md border bg-background px-1 text-[10px]"
                    title="Overflow"
                  >
                    <option value="visible">Visible</option>
                    <option value="hidden">Hidden</option>
                    <option value="auto">Scroll</option>
                  </select>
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
                          value={effective.frameLayout.gap ?? 12}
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
                        <select
                          value={effective.frameLayout.alignItems || "stretch"}
                          onChange={(e) =>
                            patchLayoutForViewport({
                              alignItems: e.target.value as StudioAlignItems,
                            })
                          }
                          className="w-full h-7 rounded-md border bg-background px-1.5 text-xs"
                        >
                          <option value="stretch">Stretch</option>
                          <option value="start">Start</option>
                          <option value="center">Center</option>
                          <option value="end">End</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Distribute</Label>
                        <select
                          value={effective.frameLayout.justifyContent || "start"}
                          onChange={(e) =>
                            patchLayoutForViewport({
                              justifyContent: e.target.value as StudioJustifyContent,
                            })
                          }
                          className="w-full h-7 rounded-md border bg-background px-1.5 text-xs"
                        >
                          <option value="start">Start</option>
                          <option value="center">Center</option>
                          <option value="end">End</option>
                          <option value="between">Space Between</option>
                          <option value="around">Space Around</option>
                        </select>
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
                    <select
                      value={selectedNode.htmlTag || "div"}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          htmlTag: e.target.value as StudioFrameNode["htmlTag"],
                        })
                      }
                      className="w-full h-7 rounded-md border bg-background px-1.5 text-xs"
                    >
                      <option value="div">div</option>
                      <option value="section">section</option>
                      <option value="header">header</option>
                      <option value="main">main</option>
                      <option value="aside">aside</option>
                      <option value="nav">nav</option>
                      <option value="footer">footer</option>
                    </select>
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

        {tab === "style" && (
          <div className="space-y-3">
            {spec && spec.supportedVariants.length > 1 && selectedNode.nodeType === "component" && (
              <div className="space-y-1">
                <Label className="text-[11px]">Variant</Label>
                <select
                  value={selectedNode.variant || "default"}
                  onChange={(e) =>
                    onUpdateNode(selectedNode.id, { variant: e.target.value })
                  }
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                >
                  {spec.supportedVariants.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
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
                <select
                  value={style.borderRadius || "md"}
                  onChange={(e) =>
                    patchStyle({
                      borderRadius: e.target.value as DesignStyleConfig["borderRadius"],
                    })
                  }
                  className="w-full h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="none">None</option>
                  <option value="sm">SM</option>
                  <option value="md">MD</option>
                  <option value="lg">LG</option>
                  <option value="xl">XL</option>
                  <option value="full">Full</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Shadow</Label>
                <select
                  value={style.shadow || "none"}
                  onChange={(e) =>
                    patchStyle({ shadow: e.target.value as DesignStyleConfig["shadow"] })
                  }
                  className="w-full h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="none">None</option>
                  <option value="sm">SM</option>
                  <option value="md">MD</option>
                  <option value="lg">LG</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Border Width</Label>
                <select
                  value={style.borderWidth || "0"}
                  onChange={(e) =>
                    patchStyle({
                      borderWidth: e.target.value as DesignStyleConfig["borderWidth"],
                    })
                  }
                  className="w-full h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="0">0px</option>
                  <option value="1">1px</option>
                  <option value="2">2px</option>
                  <option value="4">4px</option>
                </select>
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
                <select
                  value={style.fontSize || "sm"}
                  onChange={(e) =>
                    patchStyle({ fontSize: e.target.value as DesignStyleConfig["fontSize"] })
                  }
                  className="w-full h-7 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="xs">XS</option>
                  <option value="sm">SM</option>
                  <option value="base">Base</option>
                  <option value="lg">LG</option>
                  <option value="xl">XL</option>
                  <option value="2xl">2XL</option>
                  <option value="3xl">3XL</option>
                </select>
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
              <>
                {selectedNode.componentType === "link" && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">Next.js Link Href</Label>
                    <Input
                      value={selectedNode.href || "/"}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { href: e.target.value })
                      }
                      placeholder="/dashboard"
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                )}

                {selectedNode.componentType === "image" && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <Label className="text-[11px]">Image URL</Label>
                      <Input
                        value={selectedNode.src || ""}
                        onChange={(e) =>
                          onUpdateNode(selectedNode.id, { src: e.target.value })
                        }
                        placeholder="/hero.png"
                        className="h-7 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px]">Alt Text</Label>
                      <Input
                        value={selectedNode.alt || ""}
                        onChange={(e) =>
                          onUpdateNode(selectedNode.id, { alt: e.target.value })
                        }
                        className="h-7 text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <Label className="text-[11px]">Bound State Variable</Label>
                  <select
                    value={selectedNode.valueStateName || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matchedObj = allStateObjects.find((s) => s.name === val);
                      onUpdateNode(selectedNode.id, {
                        valueStateName: val || undefined,
                        valueStateId: matchedObj?.id,
                        valueStoreName: matchedObj?.storeName,
                        valueSourceType: matchedObj?.storeName ? "store" : "local",
                      });
                    }}
                    className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="">None</option>
                    {allStates.map((st) => (
                      <option key={st.id} value={st.name}>
                        {st.name} (local)
                      </option>
                    ))}
                    {allStateObjects.map((st) => (
                      <option key={st.id} value={st.name}>
                        {st.name} ({st.storeName || "store"})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px]">Trigger Action</Label>
                  <select
                    value={selectedNode.actionId || ""}
                    onChange={(e) => {
                      const act = allActions.find((a) => a.id === e.target.value);
                      onUpdateNode(selectedNode.id, {
                        actionId: act?.id,
                        actionName: act?.name,
                      });
                    }}
                    className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                  >
                    <option value="">None</option>
                    {allActions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name || a.event}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Conditional Visibility */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Conditional Visibility</Label>
              <select
                value={vis.mode}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    visibilityRule: {
                      ...vis,
                      mode: e.target.value as VisibilityRule["mode"],
                    },
                  })
                }
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="always">Always Visible</option>
                <option value="state_truthy">When State is Truthy</option>
                <option value="state_falsy">When State is Falsy</option>
                <option value="equals">When State Equals</option>
                <option value="expression">Custom Expression</option>
              </select>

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
              <select
                value={selectedNode.stackTier || "flow"}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    stackTier: e.target.value as StackTier,
                  })
                }
                className="w-full h-7 rounded-md border bg-background px-2 text-xs"
              >
                <option value="flow">Flow (z-0)</option>
                <option value="elevated">Elevated (z-10)</option>
                <option value="sticky">Sticky (z-30)</option>
                <option value="overlay">Overlay (z-50)</option>
              </select>
            </div>
          </div>
        )}

        {tab === "motion" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px]">Framer Motion Preset</Label>
              <select
                value={motion.preset}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, {
                    motionPreset: {
                      ...motion,
                      preset: e.target.value as MotionPreset["preset"],
                    },
                  })
                }
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="none">None (Static)</option>
                <option value="fade">Fade In</option>
                <option value="slide-up">Slide Up</option>
                <option value="slide-down">Slide Down</option>
                <option value="slide-left">Slide Left</option>
                <option value="slide-right">Slide Right</option>
                <option value="scale">Scale Pop</option>
                <option value="hover-lift">Hover Lift</option>
                <option value="spring">Spring</option>
              </select>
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
      </ScrollArea>
    </aside>
  );
}
