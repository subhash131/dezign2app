"use client";

import React from "react";
import type {
  StudioAlignItems,
  StudioFrameLayout,
  StudioFrameNode,
  StudioJustifyContent,
  StudioNode,
  StudioNodeLayoutPatch,
} from "@workspace/canvas";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { ArrowLeftRight, ArrowUpDown } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { InspectorSelect } from "./InspectorSelect";

interface InspectorFrameLayoutSectionProps {
  selectedNode: StudioFrameNode;
  frameLayout: StudioFrameLayout;
  onPatchLayout: (patch: StudioNodeLayoutPatch) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
}

const DEFAULT_PADDING = { top: 16, right: 16, bottom: 16, left: 16 };

export function InspectorFrameLayoutSection({
  selectedNode,
  frameLayout,
  onPatchLayout,
  onUpdateNode,
}: InspectorFrameLayoutSectionProps) {
  const currentPadding = frameLayout.padding || DEFAULT_PADDING;
  const isStack = frameLayout.display === "stack-h" || frameLayout.display === "stack-v";

  return (
    <div className="space-y-2.5 pt-2 border-t border-border/50">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] font-semibold">Layout</Label>
        <Badge variant="outline" className="text-[9px] font-mono">
          {frameLayout.display}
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
            const active =
              (t.id === "stack" && isStack) || frameLayout.display === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  onPatchLayout({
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
      {isStack && (
        <div className="grid grid-cols-[54px_1fr] items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">Direction</span>
          <div className="grid grid-cols-2 bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => onPatchLayout({ display: "stack-h" })}
              title="Horizontal Row"
              className={cn(
                "py-1 rounded flex items-center justify-center cursor-pointer transition-colors",
                frameLayout.display === "stack-h"
                  ? "bg-muted text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onPatchLayout({ display: "stack-v" })}
              title="Vertical Column"
              className={cn(
                "py-1 rounded flex items-center justify-center cursor-pointer transition-colors",
                frameLayout.display === "stack-v"
                  ? "bg-muted text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {frameLayout.display !== "free" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Gap (px)</Label>
              <Input
                type="number"
                min={0}
                max={120}
                value={frameLayout.gap ?? 4}
                onChange={(e) =>
                  onPatchLayout({ gap: Number(e.target.value) || 0 })
                }
                className="h-7 text-xs font-mono"
              />
            </div>
            {frameLayout.display === "grid" ? (
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">
                  Columns
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={frameLayout.gridColumns ?? 2}
                  onChange={(e) =>
                    onPatchLayout({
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
                    checked={Boolean(frameLayout.wrap)}
                    onCheckedChange={(v) => onPatchLayout({ wrap: v })}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Align</Label>
              <InspectorSelect
                value={frameLayout.alignItems || "stretch"}
                onValueChange={(val) =>
                  onPatchLayout({ alignItems: val as StudioAlignItems })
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
                value={frameLayout.justifyContent || "start"}
                onValueChange={(val) =>
                  onPatchLayout({ justifyContent: val as StudioJustifyContent })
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
                onPatchLayout({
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
                renderMode: selectedNode.renderMode === "client" ? "server" : "client",
              })
            }
          >
            {selectedNode.renderMode === "client" ? "Client" : "Server"}
          </Button>
        </div>
      </div>
    </div>
  );
}
