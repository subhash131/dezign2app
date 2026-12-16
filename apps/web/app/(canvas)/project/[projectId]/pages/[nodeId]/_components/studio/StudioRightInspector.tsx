"use client";

import React, { useState } from "react";
import {
  ComponentElementBinding,
  DesignStyleConfig,
  GridPlacement,
  MotionPreset,
  PageSection,
  SectionComponentBinding,
  SectionGridConfig,
  StackTier,
  VisibilityRule,
  clampGridPlacement,
  getLegoComponentSpec,
  resolveSectionGridConfig,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import { Badge } from "@workspace/ui/components/badge";
import {
  Database,
  Grid,
  Layers,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

interface StudioRightInspectorProps {
  section: PageSection | null;
  binding: SectionComponentBinding | null;
  onUpdateSection: (sectionId: string, patch: Partial<PageSection>) => void;
  onUpdateBinding: (
    sectionId: string,
    bindingId: string,
    patch: Partial<SectionComponentBinding>,
  ) => void;
  onDeleteBinding: (sectionId: string, bindingId: string) => void;
  onOpenOverlayArtboard: (sectionId: string, bindingId: string) => void;
  onSaveAsCustomComponent: (binding: SectionComponentBinding) => void;
}

export function StudioRightInspector({
  section,
  binding,
  onUpdateSection,
  onUpdateBinding,
  onDeleteBinding,
  onOpenOverlayArtboard,
  onSaveAsCustomComponent,
}: StudioRightInspectorProps) {
  const [tab, setTab] = useState<"layout" | "style" | "data" | "motion">("layout");

  if (!section) {
    return (
      <aside className="w-72 shrink-0 border-l border-sidebar-border bg-sidebar/90 p-4 flex items-center justify-center text-xs text-muted-foreground">
        Select a section or Lego brick to inspect.
      </aside>
    );
  }

  // Section-level Grid Inspector when no brick is selected
  if (!binding) {
    const gridCfg = resolveSectionGridConfig(section.gridConfig);
    const updateGridCfg = (patch: Partial<SectionGridConfig>) => {
      onUpdateSection(section.id, {
        gridConfig: { ...gridCfg, ...patch },
        separateUiAndCode: true,
      });
    };

    return (
      <aside className="w-72 shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 select-none">
        <div className="p-3 border-b border-sidebar-border flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Grid className="w-3.5 h-3.5 text-primary" />
            <span className="text-xs font-semibold">Section Lego Board</span>
          </div>
          <Badge variant="outline" className="text-[10px] font-mono">
            {section.renderMode || "server"}
          </Badge>
        </div>

        <ScrollArea className="flex-1 p-3">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Section Name</Label>
              <Input
                value={section.name}
                onChange={(e) => onUpdateSection(section.id, { name: e.target.value })}
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px]">Columns</Label>
                <select
                  value={gridCfg.columns}
                  onChange={(e) => updateGridCfg({ columns: Number(e.target.value) as 12 | 24 })}
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value={12}>12 Columns</option>
                  <option value={24}>24 Columns</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Row Unit (px)</Label>
                <Input
                  type="number"
                  min={24}
                  max={120}
                  value={gridCfg.rowUnitPx}
                  onChange={(e) => updateGridCfg({ rowUnitPx: Number(e.target.value) || 48 })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px]">Gap (px)</Label>
                <Input
                  type="number"
                  min={0}
                  max={48}
                  value={gridCfg.gapPx}
                  onChange={(e) => updateGridCfg({ gapPx: Number(e.target.value) || 0 })}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">Min Rows</Label>
                <Input
                  type="number"
                  min={2}
                  max={60}
                  value={gridCfg.minRows}
                  onChange={(e) => updateGridCfg({ minRows: Number(e.target.value) || 6 })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px]">Max Width</Label>
              <select
                value={gridCfg.maxWidth}
                onChange={(e) =>
                  updateGridCfg({ maxWidth: e.target.value as SectionGridConfig["maxWidth"] })
                }
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="full">Full Width (100%)</option>
                <option value="7xl">Container 7XL</option>
                <option value="5xl">Container 5XL</option>
                <option value="3xl">Narrow 3XL</option>
                <option value="md">Compact MD</option>
              </select>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-xs font-medium">Allow Brick Overlap</div>
                <div className="text-[10px] text-muted-foreground">
                  Stack bricks using Z-layers
                </div>
              </div>
              <Switch
                checked={gridCfg.allowOverlap}
                onCheckedChange={(v) => updateGridCfg({ allowOverlap: v })}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <div className="text-xs font-medium">Next.js Render Mode</div>
                <div className="text-[10px] text-muted-foreground">
                  Server vs Client boundary
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() =>
                  onUpdateSection(section.id, {
                    renderMode: section.renderMode === "client" ? "server" : "client",
                  })
                }
              >
                {section.renderMode === "client" ? "Client" : "Server"}
              </Button>
            </div>
          </div>
        </ScrollArea>
      </aside>
    );
  }

  // Brick Inspector
  const gridCfg = resolveSectionGridConfig(section.gridConfig);
  const spec = getLegoComponentSpec(binding.componentType);
  const g: GridPlacement = binding.grid || {
    colStart: 1,
    colSpan: spec.defaultGrid.colSpan,
    rowStart: 1,
    rowSpan: spec.defaultGrid.rowSpan,
  };
  const style: DesignStyleConfig = binding.style || {};
  const vis: VisibilityRule = binding.visibilityRule || { mode: "always" };
  const motion: MotionPreset = binding.motionPreset || { preset: "none", durationMs: 250 };

  const patchGrid = (patch: Partial<GridPlacement>) => {
    const next = clampGridPlacement({ ...g, ...patch }, gridCfg.columns);
    onUpdateBinding(section.id, binding.id, { grid: next });
  };

  const patchStyle = (patch: Partial<DesignStyleConfig>) => {
    onUpdateBinding(section.id, binding.id, { style: { ...style, ...patch } });
  };

  return (
    <aside className="w-72 shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 select-none">
      {/* Header */}
      <div className="p-2.5 border-b border-sidebar-border flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold truncate">
            {binding.label || binding.name || binding.componentType}
          </div>
          <div className="text-[10px] text-muted-foreground font-mono">
            {binding.componentType} · ({g.colStart},{g.rowStart}) · {g.colSpan}x{g.rowSpan}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
          onClick={() => onDeleteBinding(section.id, binding.id)}
          title="Delete Brick"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* 4 Inspector Tabs */}
      <div className="p-1.5 border-b border-sidebar-border grid grid-cols-4 gap-1">
        {(
          [
            { id: "layout", label: "Grid", icon: Grid },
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

      <ScrollArea className="flex-1 p-3">
        {tab === "layout" && (
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-[11px]">Display Label</Label>
              <Input
                value={binding.label || ""}
                onChange={(e) =>
                  onUpdateBinding(section.id, binding.id, {
                    label: e.target.value,
                    name: e.target.value || binding.name,
                  })
                }
                className="h-8 text-xs"
              />
            </div>

            {/* Exact Lego Coordinates */}
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold">Locked Lego Coordinates</Label>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Col Start</Label>
                  <Input
                    type="number"
                    min={1}
                    max={gridCfg.columns}
                    value={g.colStart}
                    onChange={(e) => patchGrid({ colStart: Number(e.target.value) || 1 })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Col Span</Label>
                  <Input
                    type="number"
                    min={1}
                    max={gridCfg.columns}
                    value={g.colSpan}
                    onChange={(e) => patchGrid({ colSpan: Number(e.target.value) || 1 })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Row Start</Label>
                  <Input
                    type="number"
                    min={1}
                    value={g.rowStart}
                    onChange={(e) => patchGrid({ rowStart: Number(e.target.value) || 1 })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Row Span</Label>
                  <Input
                    type="number"
                    min={1}
                    value={g.rowSpan}
                    onChange={(e) => patchGrid({ rowSpan: Number(e.target.value) || 1 })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Quick Lego Size Presets */}
            {spec.sizePresets.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-[11px]">Lego Size Presets</Label>
                <div className="flex flex-wrap gap-1">
                  {spec.sizePresets.map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      onClick={() =>
                        patchGrid({ colSpan: preset.colSpan, rowSpan: preset.rowSpan })
                      }
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Z-Index Stacking Tier */}
            <div className="space-y-2 pt-1 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Z-Index Layer Tier</Label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={binding.stackTier || "flow"}
                  onChange={(e) =>
                    onUpdateBinding(section.id, binding.id, {
                      stackTier: e.target.value as StackTier,
                    })
                  }
                  className="h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="flow">Flow (z-0)</option>
                  <option value="elevated">Elevated (z-10..29)</option>
                  <option value="sticky">Sticky (z-30..39)</option>
                  <option value="overlay">Overlay (z-50)</option>
                </select>
                <Input
                  type="number"
                  min={0}
                  max={19}
                  value={binding.zOrder ?? 0}
                  onChange={(e) =>
                    onUpdateBinding(section.id, binding.id, {
                      zOrder: Number(e.target.value) || 0,
                    })
                  }
                  placeholder="Order"
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            {/* Overlay Sub-Artboard shortcut */}
            {binding.interactionKind === "overlay" && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full h-8 text-xs gap-1.5"
                onClick={() => onOpenOverlayArtboard(section.id, binding.id)}
              >
                <Layers className="w-3.5 h-3.5" />
                Edit Overlay Sub-Artboard
              </Button>
            )}

            {/* Save as Custom Component */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full h-8 text-xs gap-1.5"
              onClick={() => onSaveAsCustomComponent(binding)}
            >
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              Save as Custom Brick
            </Button>
          </div>
        )}

        {tab === "style" && (
          <div className="space-y-3">
            {spec.supportedVariants.length > 1 && (
              <div className="space-y-1">
                <Label className="text-[11px]">Shadcn Variant</Label>
                <select
                  value={binding.variant || "default"}
                  onChange={(e) =>
                    onUpdateBinding(section.id, binding.id, { variant: e.target.value })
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
                <Label className="text-[10px] text-muted-foreground">Padding (px/unit)</Label>
                <Input
                  value={style.padding || ""}
                  onChange={(e) => patchStyle({ padding: e.target.value || undefined })}
                  placeholder="e.g. 12px"
                  className="h-7 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        )}

        {tab === "data" && (
          <div className="space-y-3">
            {/* Value State Binding */}
            <div className="space-y-1">
              <Label className="text-[11px]">Bound State Variable</Label>
              <select
                value={binding.valueStateName || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  const matchedObj = (section.stateObjects || []).find((s) => s.name === val);
                  onUpdateBinding(section.id, binding.id, {
                    valueStateName: val || undefined,
                    valueStateId: matchedObj?.id,
                    valueStoreName: matchedObj?.storeName,
                    valueSourceType: matchedObj?.storeName ? "store" : "local",
                  });
                }}
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">None</option>
                {(section.states || []).map((st) => (
                  <option key={st.id} value={st.name}>
                    {st.name} (local)
                  </option>
                ))}
                {(section.stateObjects || []).map((st) => (
                  <option key={st.id} value={st.name}>
                    {st.name} ({st.storeName || "store"})
                  </option>
                ))}
              </select>
            </div>

            {/* Action Trigger Binding */}
            <div className="space-y-1">
              <Label className="text-[11px]">Trigger Action</Label>
              <select
                value={binding.actionId || ""}
                onChange={(e) => {
                  const act = (section.actions || []).find((a) => a.id === e.target.value);
                  onUpdateBinding(section.id, binding.id, {
                    actionId: act?.id,
                    actionName: act?.name,
                  });
                }}
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="">None</option>
                {(section.actions || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name || a.event}
                  </option>
                ))}
              </select>
            </div>

            {/* Conditional / Hidden Visibility Rule */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Conditional Visibility</Label>
              <select
                value={vis.mode}
                onChange={(e) =>
                  onUpdateBinding(section.id, binding.id, {
                    visibilityRule: {
                      ...vis,
                      mode: e.target.value as VisibilityRule["mode"],
                    },
                    interactionKind:
                      e.target.value !== "always"
                        ? "conditional"
                        : spec.defaultInteractionKind,
                  })
                }
                className="w-full h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="always">Always Visible</option>
                <option value="state_truthy">When State is Truthy</option>
                <option value="state_falsy">When State is Falsy (Hidden)</option>
                <option value="equals">When State Equals</option>
                <option value="expression">Custom JS Expression</option>
              </select>

              {(vis.mode === "state_truthy" ||
                vis.mode === "state_falsy" ||
                vis.mode === "equals") && (
                <Input
                  value={vis.stateName || ""}
                  onChange={(e) =>
                    onUpdateBinding(section.id, binding.id, {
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
                    onUpdateBinding(section.id, binding.id, {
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
                    onUpdateBinding(section.id, binding.id, {
                      visibilityRule: { ...vis, expression: e.target.value },
                    })
                  }
                  placeholder="e.g. count > 0 && isReady"
                  className="h-7 text-xs font-mono"
                />
              )}
            </div>

            {/* Child Elements for Containers (Card / Form / Container) */}
            {spec.isContainer && binding.interactionKind !== "overlay" && (
              <div className="space-y-2 pt-2 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold">Child Elements</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px]"
                    onClick={() => {
                      const nextEl: ComponentElementBinding = {
                        id: `el-${Date.now()}`,
                        name: "Field",
                        elementType: "input",
                        label: "New Input",
                      };
                      onUpdateBinding(section.id, binding.id, {
                        elements: [...(binding.elements || []), nextEl],
                      });
                    }}
                  >
                    <Plus className="w-3 h-3 mr-1" />
                    Add
                  </Button>
                </div>
                {(binding.elements || []).map((el) => (
                  <div
                    key={el.id}
                    className="flex items-center gap-1.5 p-1.5 rounded border bg-background/60"
                  >
                    <select
                      value={el.elementType}
                      onChange={(e) => {
                        const updated = (binding.elements || []).map((item) =>
                          item.id === el.id
                            ? { ...item, elementType: e.target.value }
                            : item,
                        );
                        onUpdateBinding(section.id, binding.id, { elements: updated });
                      }}
                      className="h-6 rounded border bg-background text-[10px] px-1"
                    >
                      <option value="input">Input</option>
                      <option value="button">Button</option>
                      <option value="switch">Switch</option>
                      <option value="badge">Badge</option>
                      <option value="text">Text</option>
                    </select>
                    <Input
                      value={el.label || el.name}
                      onChange={(e) => {
                        const updated = (binding.elements || []).map((item) =>
                          item.id === el.id
                            ? { ...item, label: e.target.value, name: e.target.value }
                            : item,
                        );
                        onUpdateBinding(section.id, binding.id, { elements: updated });
                      }}
                      className="h-6 text-[10px] flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateBinding(section.id, binding.id, {
                          elements: (binding.elements || []).filter((item) => item.id !== el.id),
                        });
                      }}
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "motion" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px]">Framer Motion Preset</Label>
              <select
                value={motion.preset}
                onChange={(e) =>
                  onUpdateBinding(section.id, binding.id, {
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
                        onUpdateBinding(section.id, binding.id, {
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
                        onUpdateBinding(section.id, binding.id, {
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
                      onUpdateBinding(section.id, binding.id, {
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
