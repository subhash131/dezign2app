"use client";

import React from "react";
import type {
  PageSection,
  StackTier,
  StudioFrameNode,
  StudioNode,
  VisibilityRule,
} from "@workspace/canvas";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import type { AppRouterTreeEntry } from "../studioLayoutUtils";
import { StudioBindingInspector } from "../StudioBindingInspector";
import { InspectorSelect } from "./InspectorSelect";

interface InspectorDataTabProps {
  selectedNode: StudioNode;
  studioRoot?: StudioFrameNode;
  sections: PageSection[];
  appRouterEntries: AppRouterTreeEntry[];
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onSelectNode?: (nodeId: string, options?: { toggle?: boolean }) => void;
}

export function InspectorDataTab({
  selectedNode,
  studioRoot,
  sections,
  appRouterEntries,
  onUpdateNode,
  onSelectNode,
}: InspectorDataTabProps) {
  const vis: VisibilityRule = selectedNode.visibilityRule || { mode: "always" };

  return (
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
  );
}
