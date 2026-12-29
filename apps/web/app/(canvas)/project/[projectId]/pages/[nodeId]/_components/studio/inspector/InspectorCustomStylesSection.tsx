"use client";

import React from "react";
import type {
  ComponentExtraPropBinding,
  DesignStyleConfig,
  StudioNode,
} from "@workspace/canvas";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Code2, X } from "lucide-react";

interface InspectorCustomStylesSectionProps {
  selectedNode: StudioNode;
  style: DesignStyleConfig;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onPatchStyle: (patch: Partial<DesignStyleConfig>) => void;
  onSwitchToDataTab: () => void;
}

interface StyleChip {
  key: keyof DesignStyleConfig;
  label: string;
  value: string;
}

function splitClassTokens(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function collectActiveStyleChips(style: DesignStyleConfig): StyleChip[] {
  const chips: StyleChip[] = [];
  if (style.background) {
    chips.push({ key: "background", label: "bg", value: style.background });
  }
  if (style.textColor) {
    chips.push({ key: "textColor", label: "color", value: style.textColor });
  }
  if (style.padding) {
    chips.push({ key: "padding", label: "p", value: style.padding });
  }
  if (style.borderWidth && style.borderWidth !== "0") {
    chips.push({ key: "borderWidth", label: "border-w", value: `${style.borderWidth}px` });
  }
  if (style.borderColor) {
    chips.push({ key: "borderColor", label: "border", value: style.borderColor });
  }
  if (style.borderRadius) {
    chips.push({ key: "borderRadius", label: "radius", value: style.borderRadius });
  }
  if (style.shadow && style.shadow !== "none") {
    chips.push({ key: "shadow", label: "shadow", value: style.shadow });
  }
  if (style.fontSize) {
    chips.push({ key: "fontSize", label: "text", value: style.fontSize });
  }
  if (style.fontWeight) {
    chips.push({ key: "fontWeight", label: "weight", value: style.fontWeight });
  }
  if (style.fontStyle && style.fontStyle !== "normal") {
    chips.push({ key: "fontStyle", label: "style", value: style.fontStyle });
  }
  if (style.textDecoration && style.textDecoration !== "none") {
    chips.push({ key: "textDecoration", label: "decoration", value: style.textDecoration });
  }
  if (style.textAlign) {
    chips.push({ key: "textAlign", label: "align", value: style.textAlign });
  }
  if (style.opacity !== undefined && style.opacity !== 1) {
    chips.push({ key: "opacity", label: "opacity", value: String(style.opacity) });
  }
  if (style.containerLayout) {
    chips.push({
      key: "containerLayout",
      label: "container",
      value: style.containerLayout.mode,
    });
  }
  return chips;
}

export function InspectorCustomStylesSection({
  selectedNode,
  style,
  onUpdateNode,
  onPatchStyle,
  onSwitchToDataTab,
}: InspectorCustomStylesSectionProps) {
  const customClassRaw = style.customClassName || "";
  const customClassTokens = splitClassTokens(customClassRaw);

  const extraClassProp: ComponentExtraPropBinding | undefined =
    selectedNode.nodeType === "component"
      ? selectedNode.propMappings?.extraProps?.className
      : undefined;

  const extraInlineTokens =
    extraClassProp?.mode === "inline" ? splitClassTokens(extraClassProp.value) : [];

  const isDynamicExtraClass = Boolean(
    extraClassProp && extraClassProp.mode !== "inline" && extraClassProp.value.trim(),
  );

  const styleChips = collectActiveStyleChips(style);
  const totalClassCount =
    customClassTokens.length + extraInlineTokens.length + (isDynamicExtraClass ? 1 : 0);

  const removeCustomClassToken = (idxToRemove: number) => {
    const next = customClassTokens.filter((_, idx) => idx !== idxToRemove).join(" ");
    onPatchStyle({ customClassName: next || undefined });
  };

  const removeExtraClassToken = (idxToRemove: number) => {
    if (selectedNode.nodeType !== "component" || !extraClassProp) return;
    const nextVal = extraInlineTokens.filter((_, idx) => idx !== idxToRemove).join(" ");
    const nextExtra = { ...(selectedNode.propMappings?.extraProps || {}) };
    if (nextVal) {
      nextExtra.className = { ...extraClassProp, value: nextVal };
    } else {
      delete nextExtra.className;
    }
    onUpdateNode(selectedNode.id, {
      propMappings: {
        ...(selectedNode.propMappings || {}),
        extraProps: nextExtra,
      },
    });
  };

  const clearAllCustomStyles = () => {
    const patch: Partial<DesignStyleConfig> = {};
    for (const chip of styleChips) {
      patch[chip.key] = undefined;
    }
    onPatchStyle(patch);
  };

  return (
    <div
      data-testid="inspector-custom-styles-section"
      className="space-y-2 pt-2 border-t border-border/50"
    >
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[11px] font-semibold flex items-center gap-1">
          <Code2 className="w-3 h-3 text-muted-foreground" />
          Class Names
          {totalClassCount > 0 && (
            <span className="ml-0.5 rounded bg-muted px-1 py-0 text-[9px] font-mono text-muted-foreground">
              {totalClassCount}
            </span>
          )}
        </Label>
        {customClassRaw && (
          <button
            type="button"
            onClick={() => onPatchStyle({ customClassName: undefined })}
            className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      <LocalInput
        aria-label="Custom class names"
        value={customClassRaw}
        onChange={(e) =>
          onPatchStyle({ customClassName: e.target.value || undefined })
        }
        placeholder="e.g. bg-card border rounded-lg"
        className="h-7 text-xs font-mono"
      />

      {(customClassTokens.length > 0 || extraInlineTokens.length > 0 || isDynamicExtraClass) && (
        <div className="flex flex-wrap gap-1" data-testid="inspector-class-chips">
          {customClassTokens.map((token, idx) => (
            <span
              key={`custom-${token}-${idx}`}
              className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[10px] font-mono text-foreground max-w-full"
              title={token}
            >
              <span className="truncate max-w-[180px]">{token}</span>
              <button
                type="button"
                aria-label={`Remove class ${token}`}
                onClick={() => removeCustomClassToken(idx)}
                className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {extraInlineTokens.map((token, idx) => (
            <span
              key={`extra-${token}-${idx}`}
              className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-mono text-foreground max-w-full"
              title={`${token} (from extraProps.className)`}
            >
              <span className="text-[8px] uppercase tracking-wide text-primary/80 shrink-0">
                prop
              </span>
              <span className="truncate max-w-[150px]">{token}</span>
              <button
                type="button"
                aria-label={`Remove prop class ${token}`}
                onClick={() => removeExtraClassToken(idx)}
                className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}

          {isDynamicExtraClass && extraClassProp && (
            <button
              type="button"
              onClick={onSwitchToDataTab}
              title={`Edit dynamic className (${extraClassProp.mode}) in Data tab`}
              className="inline-flex items-center gap-1 rounded border border-primary/35 bg-primary/10 hover:bg-primary/15 px-1.5 py-0.5 text-[10px] font-mono text-foreground cursor-pointer max-w-full"
            >
              <span className="text-[8px] uppercase tracking-wide text-primary shrink-0">
                {extraClassProp.mode === "store_var" ? "var" : "expr"}
              </span>
              <span className="truncate max-w-[170px]">{extraClassProp.value}</span>
            </button>
          )}
        </div>
      )}

      {styleChips.length > 0 && (
        <div className="space-y-1.5 pt-1" data-testid="inspector-custom-styles-chips">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-medium text-muted-foreground">
              Custom Styles ({styleChips.length})
            </span>
            {styleChips.length > 1 && (
              <button
                type="button"
                onClick={clearAllCustomStyles}
                className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {styleChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 rounded border border-border/60 bg-background/70 px-1.5 py-0.5 text-[10px] font-mono max-w-full"
                title={`${chip.key}: ${chip.value}`}
              >
                <span className="text-muted-foreground shrink-0">{chip.label}:</span>
                <span className="text-foreground truncate max-w-[120px]">{chip.value}</span>
                <button
                  type="button"
                  aria-label={`Remove style ${chip.key}`}
                  onClick={() => onPatchStyle({ [chip.key]: undefined })}
                  className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
