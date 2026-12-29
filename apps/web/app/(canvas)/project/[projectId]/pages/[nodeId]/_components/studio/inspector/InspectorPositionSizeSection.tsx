"use client";

import React from "react";
import {
  getDefaultUnitForSizingMode,
  normalizeCssLength,
  type StudioBoxLayout,
  type StudioNodeLayoutPatch,
  type StudioPositionMode,
  type StudioSizingMode,
} from "@workspace/canvas";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Lock } from "lucide-react";
import { InspectorSelect, type InspectorSelectOption } from "./InspectorSelect";

interface InspectorPositionSizeSectionProps {
  box: StudioBoxLayout;
  isSidebarNode: boolean;
  onPatchLayout: (patch: StudioNodeLayoutPatch) => void;
}

const WIDTH_MODE_OPTIONS: readonly InspectorSelectOption[] = [
  { value: "fill", label: "Fill" },
  { value: "hug", label: "Fit" },
  { value: "fixed", label: "Fixed" },
  { value: "relative", label: "Rel %" },
  { value: "viewport", label: "Viewport" },
];

const HEIGHT_MODE_OPTIONS: readonly InspectorSelectOption[] = [
  { value: "hug", label: "Fit" },
  { value: "fill", label: "Fill" },
  { value: "fixed", label: "Fixed" },
  { value: "relative", label: "Rel %" },
  { value: "viewport", label: "Viewport" },
];

const POSITION_OPTIONS: readonly InspectorSelectOption[] = [
  { value: "relative", label: "Relative (Flow)" },
  { value: "absolute", label: "Absolute" },
  { value: "sticky", label: "Sticky" },
  { value: "fixed", label: "Fixed" },
];

const OVERFLOW_OPTIONS: readonly InspectorSelectOption[] = [
  { value: "visible", label: "Visible" },
  { value: "hidden", label: "Hidden" },
  { value: "auto", label: "Scroll" },
];

interface CssLengthInputProps
  extends Omit<React.ComponentProps<typeof LocalInput>, "onChange" | "value"> {
  value: string;
  defaultUnit?: string;
  onChangeRaw: (next: string) => void;
  onCommitNormalized: (normalized: string | undefined) => void;
}

function CssLengthInput({
  value,
  defaultUnit = "px",
  onChangeRaw,
  onCommitNormalized,
  onBlur,
  onKeyDown,
  ...props
}: CssLengthInputProps) {
  const commit = (raw: string) => {
    const normalized = normalizeCssLength(raw, defaultUnit);
    if (normalized !== (raw || undefined)) {
      onCommitNormalized(normalized);
    }
  };

  return (
    <LocalInput
      {...props}
      value={value}
      onChange={(e) => onChangeRaw(e.target.value)}
      onBlur={(e) => {
        if (!props.disabled) {
          commit(e.currentTarget.value);
        }
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !props.disabled) {
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
}

interface AxisSizingRowProps {
  label: string;
  axis: "width" | "height";
  mode: StudioSizingMode;
  value: string | undefined;
  defaultFixed: string;
  defaultViewport: string;
  viewportUnitRegex: RegExp;
  options: readonly InspectorSelectOption[];
  onChangeValue: (nextValue: string | undefined) => void;
  onChangeMode: (nextMode: StudioSizingMode, nextValue: string | undefined) => void;
}

function AxisSizingRow({
  label,
  axis,
  mode,
  value,
  defaultFixed,
  defaultViewport,
  viewportUnitRegex,
  options,
  onChangeValue,
  onChangeMode,
}: AxisSizingRowProps) {
  const isEditable = mode === "fixed" || mode === "relative" || mode === "viewport";
  const displayValue = isEditable ? value || "" : mode === "fill" ? "1fr" : "Fit";
  const placeholder =
    mode === "viewport" ? defaultViewport : mode === "relative" ? "50%" : defaultFixed;
  const defaultUnit = getDefaultUnitForSizingMode(mode, axis);

  return (
    <div className="grid grid-cols-[54px_1fr_78px] items-center gap-1.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <CssLengthInput
        disabled={!isEditable}
        value={displayValue}
        defaultUnit={defaultUnit}
        placeholder={placeholder}
        onChangeRaw={(next) => onChangeValue(next)}
        onCommitNormalized={(normalized) => onChangeValue(normalized)}
        className="h-7 text-xs font-mono"
      />
      <InspectorSelect
        value={mode}
        onValueChange={(val) => {
          const nextMode = val as StudioSizingMode;
          const nextValue =
            nextMode === "fixed"
              ? value || defaultFixed
              : nextMode === "relative"
                ? value || "50%"
                : nextMode === "viewport"
                  ? value && viewportUnitRegex.test(value)
                    ? value
                    : defaultViewport
                  : undefined;
          onChangeMode(nextMode, nextValue);
        }}
        className="px-1.5 text-[11px]"
        options={options}
      />
    </div>
  );
}

export function InspectorPositionSizeSection({
  box,
  isSidebarNode,
  onPatchLayout,
}: InspectorPositionSizeSectionProps) {
  const showPins =
    box.position === "absolute" ||
    box.position === "sticky" ||
    box.position === "fixed";

  return (
    <>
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
            value={box.position}
            onValueChange={(val) => {
              if (isSidebarNode) return;
              onPatchLayout({ position: val as StudioPositionMode });
            }}
            title={isSidebarNode ? "Sidebar position is frozen" : undefined}
            options={POSITION_OPTIONS}
          />
          <LocalInput
            type="number"
            value={box.zIndex ?? 0}
            onChange={(e) =>
              onPatchLayout({ zIndex: Number(e.target.value) || 0 })
            }
            placeholder="Z-Index"
            className="h-7 text-xs font-mono"
          />
        </div>

        {showPins && (
          <div className="grid grid-cols-4 gap-1">
            {(["top", "right", "bottom", "left"] as const).map((pinKey) => (
              <div key={pinKey} className="space-y-0.5">
                <Label className="text-[9px] text-muted-foreground uppercase">
                  {pinKey[0]}
                </Label>
                <CssLengthInput
                  disabled={isSidebarNode}
                  value={box.pins?.[pinKey] || ""}
                  onChangeRaw={(next) => {
                    if (isSidebarNode) return;
                    onPatchLayout({
                      pins: {
                        ...(box.pins || {}),
                        [pinKey]: next || undefined,
                      },
                    });
                  }}
                  onCommitNormalized={(normalized) => {
                    if (isSidebarNode) return;
                    onPatchLayout({
                      pins: {
                        ...(box.pins || {}),
                        [pinKey]: normalized,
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
          <AxisSizingRow
            label="Width"
            axis="width"
            mode={box.widthMode}
            value={box.widthValue}
            defaultFixed="320px"
            defaultViewport="100vw"
            viewportUnitRegex={/vw/i}
            options={WIDTH_MODE_OPTIONS}
            onChangeValue={(widthValue) => onPatchLayout({ widthValue })}
            onChangeMode={(widthMode, widthValue) =>
              onPatchLayout({ widthMode, widthValue })
            }
          />

          <AxisSizingRow
            label="Height"
            axis="height"
            mode={box.heightMode}
            value={box.heightValue}
            defaultFixed="200px"
            defaultViewport="100vh"
            viewportUnitRegex={/vh/i}
            options={HEIGHT_MODE_OPTIONS}
            onChangeValue={(heightValue) => onPatchLayout({ heightValue })}
            onChangeMode={(heightMode, heightValue) =>
              onPatchLayout({ heightMode, heightValue })
            }
          />

          <div className="grid grid-cols-[54px_1fr] items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Overflow</span>
            <InspectorSelect
              value={box.overflow || "visible"}
              onValueChange={(val) =>
                onPatchLayout({ overflow: val as StudioBoxLayout["overflow"] })
              }
              className="px-1.5 text-[11px]"
              title="Overflow"
              options={OVERFLOW_OPTIONS}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            {(
              [
                { key: "minWidth", label: "Min W" },
                { key: "maxWidth", label: "Max W" },
                { key: "minHeight", label: "Min H" },
                { key: "maxHeight", label: "Max H" },
              ] as const
            ).map(({ key, label }) => (
              <div key={key} className="space-y-0.5">
                <Label className="text-[9px] text-muted-foreground">{label}</Label>
                <CssLengthInput
                  value={box[key] || ""}
                  onChangeRaw={(next) =>
                    onPatchLayout({ [key]: next || undefined })
                  }
                  onCommitNormalized={(normalized) =>
                    onPatchLayout({ [key]: normalized })
                  }
                  placeholder="None"
                  className="h-6 text-[11px] font-mono px-1.5"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
