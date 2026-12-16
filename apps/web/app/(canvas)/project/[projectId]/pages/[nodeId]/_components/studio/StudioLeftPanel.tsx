"use client";

import React, { useState } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  LEGO_COMPONENT_REGISTRY,
  LEGO_PALETTE_CATEGORIES,
  PageSection,
  SectionComponentBinding,
  resolveStackTierZIndex,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Eye,
  EyeOff,
  Layers,
  LayoutTemplate,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Unlock,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

interface StudioLeftPanelProps {
  sections: PageSection[];
  selectedSectionId: string | null;
  selectedBindingId: string | null;
  customComponents: CustomStudioComponent[];
  layoutNodeLabel?: string | null;
  onJumpToLayout?: () => void;
  onSelectSection: (sectionId: string) => void;
  onSelectBinding: (sectionId: string, bindingId: string) => void;
  onAddSection: () => void;
  onInsertBrick: (
    sectionId: string,
    componentType: ComponentBindingType,
    customComponent?: CustomStudioComponent,
  ) => void;
  onToggleStudioHidden: (sectionId: string, bindingId: string) => void;
  onToggleLocked: (sectionId: string, bindingId: string) => void;
  onAdjustZOrder: (sectionId: string, bindingId: string, delta: number) => void;
  onDeleteBinding: (sectionId: string, bindingId: string) => void;
  onOpenOverlayArtboard: (sectionId: string, bindingId: string) => void;
  onOpenCreateCustomComponent: () => void;
}

export function StudioLeftPanel({
  sections,
  selectedSectionId,
  selectedBindingId,
  customComponents,
  layoutNodeLabel,
  onJumpToLayout,
  onSelectSection,
  onSelectBinding,
  onAddSection,
  onInsertBrick,
  onToggleStudioHidden,
  onToggleLocked,
  onAdjustZOrder,
  onDeleteBinding,
  onOpenOverlayArtboard,
  onOpenCreateCustomComponent,
}: StudioLeftPanelProps) {
  const [activeTab, setActiveTab] = useState<"palette" | "layers">("palette");
  const [search, setSearch] = useState("");

  const targetSectionId = selectedSectionId || sections[0]?.id || "";
  const query = search.trim().toLowerCase();

  const allSpecs = Object.values(LEGO_COMPONENT_REGISTRY).filter((s) => s.type !== "custom");

  return (
    <aside className="w-64 shrink-0 border-r border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 select-none">
      {/* Switcher Tabs */}
      <div className="p-2 border-b border-sidebar-border flex gap-1">
        <button
          type="button"
          onClick={() => setActiveTab("palette")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer",
            activeTab === "palette"
              ? "bg-background text-foreground shadow-xs border border-border/60"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Blocks className="w-3.5 h-3.5" />
          <span>Lego Bricks</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("layers")}
          className={cn(
            "flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer",
            activeTab === "layers"
              ? "bg-background text-foreground shadow-xs border border-border/60"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Layers</span>
        </button>
      </div>

      {activeTab === "palette" ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2 border-b border-sidebar-border/60">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search shadcn bricks..."
                className="h-7 pl-7 text-xs bg-background/70"
              />
            </div>
          </div>

          <ScrollArea className="flex-1">
            <div className="p-2 space-y-4">
              {/* Custom Components Section */}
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
                    <span>Create reusable TSX / prefab brick</span>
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
                            e.dataTransfer.setData(
                              "application/x-lego-brick",
                              JSON.stringify({
                                componentType: "custom",
                                customComponentId: comp.id,
                              }),
                            );
                          }}
                          onClick={() => targetSectionId && onInsertBrick(targetSectionId, "custom", comp)}
                          className="px-2.5 py-1.5 rounded-md border border-primary/25 bg-primary/5 hover:bg-primary/10 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between"
                          title="Click or drag onto grid"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-primary shrink-0" />
                              {comp.name}
                            </div>
                          </div>
                          <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono shrink-0">
                            {comp.defaultGrid.colSpan}x{comp.defaultGrid.rowSpan}
                          </Badge>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Shadcn Lego Categories */}
              {LEGO_PALETTE_CATEGORIES.map((cat) => {
                const items = allSpecs.filter(
                  (spec) =>
                    spec.category === cat.id &&
                    (!query ||
                      spec.label.toLowerCase().includes(query) ||
                      spec.type.toLowerCase().includes(query)),
                );
                if (items.length === 0) return null;

                return (
                  <div key={cat.id} className="space-y-1.5">
                    <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {cat.label}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {items.map((spec) => (
                        <div
                          key={spec.type}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(
                              "application/x-lego-brick",
                              JSON.stringify({ componentType: spec.type }),
                            );
                          }}
                          onClick={() => targetSectionId && onInsertBrick(targetSectionId, spec.type)}
                          className="p-2 rounded-md border border-border/70 bg-background/70 hover:bg-accent/60 hover:border-primary/40 transition-all cursor-grab active:cursor-grabbing flex flex-col gap-1"
                          title={`${spec.description} — Drag to grid or click to place`}
                        >
                          <span className="text-[11px] font-medium truncate">{spec.label}</span>
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-mono text-muted-foreground">
                              {spec.defaultGrid.colSpan}x{spec.defaultGrid.rowSpan}
                            </span>
                            {spec.defaultInteractionKind !== "flow" && (
                              <span className="text-[8px] px-1 rounded bg-primary/10 text-primary uppercase">
                                {spec.defaultInteractionKind === "overlay"
                                  ? "modal"
                                  : spec.defaultInteractionKind === "expandable"
                                    ? "exp"
                                    : "if"}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      ) : (
        /* Layers & Z-Index Tree */
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-2.5 py-2 border-b border-sidebar-border/60 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Z-Layers &amp; Sections
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[11px]"
              onClick={onAddSection}
            >
              <Plus className="w-3 h-3 mr-1" />
              Section
            </Button>
          </div>

          <ScrollArea className="flex-1">
            <div className="p-2 space-y-3">
              {/* Connected Layout Shell Layer */}
              {layoutNodeLabel && (
                <div className="p-2 rounded-md border border-indigo-500/30 bg-indigo-500/5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <LayoutTemplate className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="text-[11px] font-medium truncate">{layoutNodeLabel}</span>
                  </div>
                  {onJumpToLayout && (
                    <button
                      type="button"
                      onClick={onJumpToLayout}
                      className="text-[10px] text-indigo-400 hover:underline shrink-0 cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>
              )}

              {sections.map((sec) => {
                const isSecSelected = selectedSectionId === sec.id && !selectedBindingId;
                // Sort layers highest visual Z-index first (Figma convention: top of list = front)
                const sortedLayers: SectionComponentBinding[] = [
                  ...(sec.componentBindings || []),
                ].sort((a, b) => {
                  const za = resolveStackTierZIndex(a.stackTier, a.zOrder);
                  const zb = resolveStackTierZIndex(b.stackTier, b.zOrder);
                  if (zb !== za) return zb - za;
                  return (a.grid?.rowStart ?? 1) - (b.grid?.rowStart ?? 1);
                });

                return (
                  <div key={sec.id} className="space-y-1">
                    <div
                      onClick={() => onSelectSection(sec.id)}
                      className={cn(
                        "px-2 py-1.5 rounded-md text-xs font-semibold flex items-center justify-between cursor-pointer border transition-colors",
                        isSecSelected
                          ? "bg-primary/10 border-primary/40 text-foreground"
                          : "bg-muted/40 border-transparent hover:bg-muted text-foreground/90",
                      )}
                    >
                      <span className="truncate">{sec.name}</span>
                      <Badge variant="outline" className="text-[9px] px-1 py-0 font-mono">
                        {sec.renderMode || "server"}
                      </Badge>
                    </div>

                    <div className="pl-2 space-y-1">
                      {sortedLayers.length === 0 ? (
                        <div className="text-[10px] text-muted-foreground/70 italic px-2 py-1">
                          Empty Lego board
                        </div>
                      ) : (
                        sortedLayers.map((b) => {
                          const zIdx = resolveStackTierZIndex(b.stackTier, b.zOrder);
                          const isSelected = selectedBindingId === b.id;
                          const isStudioHidden = Boolean(b.visibilityRule?.studioHidden);
                          const isConditional =
                            Boolean(b.visibilityRule && b.visibilityRule.mode !== "always");
                          const hasMotion = Boolean(b.motionPreset && b.motionPreset.preset !== "none");
                          const isOverlay = b.interactionKind === "overlay";

                          return (
                            <div
                              key={b.id}
                              onClick={() => onSelectBinding(sec.id, b.id)}
                              className={cn(
                                "group px-2 py-1.5 rounded-md border text-[11px] flex items-center justify-between gap-1 cursor-pointer transition-colors",
                                isSelected
                                  ? "bg-primary/15 border-primary/50 text-foreground"
                                  : "bg-background/50 border-border/50 hover:bg-accent/50",
                                isStudioHidden && "opacity-55",
                              )}
                            >
                              <div className="min-w-0 flex items-center gap-1.5">
                                <span className="truncate font-medium">
                                  {b.label || b.name || b.componentType}
                                </span>
                                {zIdx > 0 && (
                                  <span className="text-[9px] font-mono px-1 rounded bg-amber-500/15 text-amber-500 shrink-0">
                                    z{zIdx}
                                  </span>
                                )}
                                {isConditional && (
                                  <span className="text-[9px] font-mono px-1 rounded bg-purple-500/15 text-purple-400 shrink-0">
                                    if
                                  </span>
                                )}
                                {hasMotion && (
                                  <span className="text-[9px] font-mono px-1 rounded bg-cyan-500/15 text-cyan-400 shrink-0">
                                    fx
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {isOverlay && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenOverlayArtboard(sec.id, b.id);
                                    }}
                                    className="p-0.5 rounded hover:bg-primary/20 text-primary cursor-pointer"
                                    title="Edit Overlay Sub-Artboard"
                                  >
                                    <Layers className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAdjustZOrder(sec.id, b.id, 1);
                                  }}
                                  className="p-0.5 rounded hover:bg-muted text-muted-foreground opacity-0 group-hover:opacity-100 cursor-pointer"
                                  title="Bring Forward"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAdjustZOrder(sec.id, b.id, -1);
                                  }}
                                  className="p-0.5 rounded hover:bg-muted text-muted-foreground opacity-0 group-hover:opacity-100 cursor-pointer"
                                  title="Send Backward"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleStudioHidden(sec.id, b.id);
                                  }}
                                  className="p-0.5 rounded hover:bg-muted text-muted-foreground cursor-pointer"
                                  title={isStudioHidden ? "Show in Studio" : "Hide in Studio preview"}
                                >
                                  {isStudioHidden ? (
                                    <EyeOff className="w-3 h-3 text-amber-500" />
                                  ) : (
                                    <Eye className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleLocked(sec.id, b.id);
                                  }}
                                  className="p-0.5 rounded hover:bg-muted text-muted-foreground cursor-pointer"
                                  title={b.locked ? "Unlock" : "Lock"}
                                >
                                  {b.locked ? (
                                    <Lock className="w-3 h-3 text-amber-500" />
                                  ) : (
                                    <Unlock className="w-3 h-3 opacity-0 group-hover:opacity-100" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteBinding(sec.id, b.id);
                                  }}
                                  className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 cursor-pointer"
                                  title="Delete Brick"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      )}
    </aside>
  );
}
