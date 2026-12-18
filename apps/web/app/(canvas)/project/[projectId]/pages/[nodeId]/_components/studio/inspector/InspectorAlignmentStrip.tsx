"use client";

import React from "react";
import type {
  StudioAlignItems,
  StudioFrameLayout,
  StudioJustifyContent,
  StudioNodeLayoutPatch,
} from "@workspace/canvas";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
} from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";

interface InspectorAlignmentStripProps {
  frameLayout: StudioFrameLayout;
  onPatchLayout: (patch: StudioNodeLayoutPatch) => void;
}

export function InspectorAlignmentStrip({
  frameLayout,
  onPatchLayout,
}: InspectorAlignmentStripProps) {
  if (frameLayout.display === "free") return null;

  const currentAlign = frameLayout.alignItems || "stretch";
  const currentJustify = frameLayout.justifyContent || "start";
  const isVerticalStack = frameLayout.display !== "stack-h" && frameLayout.display !== "grid";

  const toggleAlign = (value: StudioAlignItems) =>
    onPatchLayout({
      alignItems: currentAlign === value && value !== "stretch" ? "stretch" : value,
    });

  const toggleJustify = (value: StudioJustifyContent) =>
    onPatchLayout({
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
}
