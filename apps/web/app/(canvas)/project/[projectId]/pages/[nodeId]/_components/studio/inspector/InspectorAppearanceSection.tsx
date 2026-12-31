"use client";

import React from "react";
import {
  supportsFrameLayout,
  type DesignStyleConfig,
  type StudioNode,
} from "@workspace/canvas";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Strikethrough,
  Underline,
} from "lucide-react";
import { InspectorSelect, NONE_SELECT_VALUE } from "./InspectorSelect";
import {
  InspectorPaddingInputs,
  formatSidesToCssPadding,
  parseCssPaddingToSides,
} from "./InspectorPaddingInputs";

interface InspectorAppearanceSectionProps {
  selectedNode: StudioNode;
  style: DesignStyleConfig;
  supportedVariants?: readonly string[];
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onPatchStyle: (patch: Partial<DesignStyleConfig>) => void;
}

const RADIUS_PRESETS = new Set(["none", "sm", "md", "lg", "xl", "full"]);

export function InspectorAppearanceSection({
  selectedNode,
  style,
  supportedVariants,
  onUpdateNode,
  onPatchStyle,
}: InspectorAppearanceSectionProps) {
  const rawRadius = style.borderRadius;
  const isCustomRadius = Boolean(rawRadius && !RADIUS_PRESETS.has(rawRadius));
  const hasFrameLayout = supportsFrameLayout(selectedNode);
  const isSeparator =
    selectedNode.nodeType === "component" &&
    selectedNode.componentType === "separator";

  const decorationButtons = [
    {
      key: "bold",
      label: "Bold",
      Icon: Bold,
      active: style.fontWeight === "bold",
      onToggle: () =>
        onPatchStyle({
          fontWeight: style.fontWeight === "bold" ? undefined : "bold",
        }),
    },
    {
      key: "italic",
      label: "Italic",
      Icon: Italic,
      active: style.fontStyle === "italic",
      onToggle: () =>
        onPatchStyle({
          fontStyle: style.fontStyle === "italic" ? undefined : "italic",
        }),
    },
    {
      key: "underline",
      label: "Underline",
      Icon: Underline,
      active: style.textDecoration === "underline",
      onToggle: () =>
        onPatchStyle({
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
        onPatchStyle({
          textDecoration:
            style.textDecoration === "line-through" ? undefined : "line-through",
        }),
    },
  ] as const;

  const textAlignButtons = [
    { value: "left", label: "Align Left", Icon: AlignLeft },
    { value: "center", label: "Align Center", Icon: AlignCenter },
    { value: "right", label: "Align Right", Icon: AlignRight },
  ] as const;

  return (
    <div className="space-y-3 pt-2 border-t border-border/50">
      <Label className="text-[11px] font-semibold">Appearance</Label>
      {supportedVariants &&
        supportedVariants.length > 1 &&
        selectedNode.nodeType === "component" && (
          <div className="space-y-1">
            <Label className="text-[11px]">Variant</Label>
            <InspectorSelect
              value={selectedNode.variant || "default"}
              onValueChange={(val) =>
                onUpdateNode(selectedNode.id, { variant: val })
              }
              options={supportedVariants.map((v) => ({ value: v, label: v }))}
            />
          </div>
        )}

      <div className={isSeparator ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}>
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Background</Label>
          <LocalInput
            value={style.background || ""}
            onChange={(e) => onPatchStyle({ background: e.target.value || undefined })}
            placeholder="e.g. #1e293b"
            className="h-7 text-xs font-mono"
          />
        </div>
        {!isSeparator && (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Text Color</Label>
            <LocalInput
              value={style.textColor || ""}
              onChange={(e) => onPatchStyle({ textColor: e.target.value || undefined })}
              placeholder="e.g. #f8fafc"
              className="h-7 text-xs font-mono"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Radius</Label>
          <InspectorSelect
            value={isCustomRadius ? "custom" : rawRadius || "md"}
            onValueChange={(val) => {
              if (val === "custom") {
                onPatchStyle({
                  borderRadius: isCustomRadius ? rawRadius : "8px",
                });
              } else {
                onPatchStyle({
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
            <LocalInput
              value={rawRadius || ""}
              onChange={(e) =>
                onPatchStyle({ borderRadius: e.target.value || undefined })
              }
              placeholder="e.g. 12, 12px, 50%"
              className="h-7 text-xs font-mono"
            />
          )}
        </div>
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Shadow</Label>
          <InspectorSelect
            value={style.shadow || "none"}
            onValueChange={(val) =>
              onPatchStyle({ shadow: val as DesignStyleConfig["shadow"] })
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

      {!isSeparator && !hasFrameLayout && (
        <InspectorPaddingInputs
          value={parseCssPaddingToSides(style.padding)}
          onChange={(nextSides) =>
            onPatchStyle({ padding: formatSidesToCssPadding(nextSides) })
          }
        />
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Border Width</Label>
          <InspectorSelect
            value={style.borderWidth || "0"}
            onValueChange={(val) =>
              onPatchStyle({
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
          <LocalInput
            value={style.borderColor || ""}
            onChange={(e) => onPatchStyle({ borderColor: e.target.value || undefined })}
            placeholder="var(--border)"
            className="h-7 text-xs font-mono"
          />
        </div>
      </div>

      {!isSeparator && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Font Size</Label>
            <InspectorSelect
              value={style.fontSize || "sm"}
              onValueChange={(val) =>
                onPatchStyle({ fontSize: val as DesignStyleConfig["fontSize"] })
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
                onPatchStyle({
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
      )}

      <div className={isSeparator ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}>
        {!isSeparator && (
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Decoration</Label>
            <div className="grid grid-cols-4 gap-1 bg-muted/40 p-0.5 rounded-md border">
              {decorationButtons.map(({ key, label, Icon, active, onToggle }) => (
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
        )}
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Opacity</Label>
          <LocalInput
            type="number"
            min={0}
            max={1}
            step={0.1}
            value={style.opacity ?? 1}
            onChange={(e) => onPatchStyle({ opacity: Number(e.target.value) })}
            className="h-7 text-xs font-mono"
          />
        </div>
      </div>

      {!isSeparator && (
        <div className="space-y-1">
          <Label className="text-[10px] text-muted-foreground">Text Align</Label>
          <div className="grid grid-cols-3 gap-1 bg-muted/40 p-0.5 rounded-md border">
            {textAlignButtons.map(({ value, label, Icon }) => {
              const active = style.textAlign === value;
              return (
                <button
                  key={value}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() =>
                    onPatchStyle({ textAlign: active ? undefined : value })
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
      )}
    </div>
  );
}
