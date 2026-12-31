"use client";

import React from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  DesignStyleConfig,
  PageStateObject,
  SectionComponentBinding,
  SeparatorOrientation,
  StudioBoxLayout,
  StudioFrameDisplay,
  StudioFrameLayout,
  StudioNode,
  StudioNodeLayoutPatch,
  convertStudioNodeComponentType,
  getLegoComponentSpec,
  isSectionContainerFrame,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/common/LocalInput";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Calendar as CalendarIcon,
  Group,
  Layers,
  Link2,
  Minus,
  Plus,
  Repeat,
  SeparatorHorizontal,
  SeparatorVertical,
  Sparkles,
  Ungroup,
  Wand2,
} from "lucide-react";
import type { AppRouterTreeEntry } from "../studioLayoutUtils";
import { StudioIconPicker } from "../StudioIconPicker";
import { InspectorPositionSizeSection } from "./InspectorPositionSizeSection";
import { InspectorFrameLayoutSection } from "./InspectorFrameLayoutSection";
import { InspectorAppearanceSection } from "./InspectorAppearanceSection";
import { InspectorCustomStylesSection } from "./InspectorCustomStylesSection";
import { InspectorComponentSwitcher } from "./InspectorComponentSwitcher";

interface InspectorStyleTabProps {
  selectedNode: StudioNode;
  isRootNode: boolean;
  isSidebarNode: boolean;
  effectiveBox: StudioBoxLayout;
  effectiveFrameLayout?: StudioFrameLayout;
  style: DesignStyleConfig;
  allStateObjects: PageStateObject[];
  appRouterEntries: AppRouterTreeEntry[];
  customComponents?: CustomStudioComponent[];
  onSwitchToDataTab: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onChangeComponentType?: (
    nodeId: string,
    componentType: ComponentBindingType,
    customComponent?: CustomStudioComponent,
  ) => void;
  onPatchLayout: (patch: StudioNodeLayoutPatch) => void;
  onPatchStyle: (patch: Partial<DesignStyleConfig>) => void;
  onWrapInFrame: (nodeId: string, display?: StudioFrameDisplay) => void;
  onUnwrapFrame: (frameId: string) => void;
  onOpenOverlayArtboard: (nodeId: string) => void;
  onSaveAsCustomComponent: (binding: SectionComponentBinding) => void;
}

const LINKABLE_COMPONENT_TYPES = new Set<string>([
  "button",
  "link",
  "badge",
  "card",
  "card-header",
  "card-content",
  "card-footer",
  "item",
  "item-group",
  "alert",
  "empty",
  "scroll-area",
  "aspect-ratio",
  "div",
  "container",
  "frame",
  "stack-v",
  "stack-h",
  "avatar",
  "image",
  "icon",
  "text",
  "sidebar-item",
]);

export function InspectorStyleTab({
  selectedNode,
  isRootNode,
  isSidebarNode,
  effectiveBox,
  effectiveFrameLayout,
  style,
  allStateObjects,
  appRouterEntries,
  customComponents = [],
  onSwitchToDataTab,
  onUpdateNode,
  onChangeComponentType,
  onPatchLayout,
  onPatchStyle,
  onWrapInFrame,
  onUnwrapFrame,
  onOpenOverlayArtboard,
  onSaveAsCustomComponent,
}: InspectorStyleTabProps) {
  const spec =
    selectedNode.nodeType === "component"
      ? getLegoComponentSpec(selectedNode.componentType)
      : null;

  const isOverlayComponent =
    selectedNode.nodeType === "component" &&
    selectedNode.interactionKind === "overlay";

  const canSwitchComponent =
    !isRootNode &&
    selectedNode.nodeType !== "children-slot" &&
    !isSectionContainerFrame(selectedNode) &&
    !(
      selectedNode.nodeType === "frame" &&
      (Boolean(selectedNode.slotKey) || selectedNode.id.includes("-slot-"))
    );

  return (
    <div className="space-y-4">
      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "sidebar" && (
          <button
            type="button"
            onClick={onSwitchToDataTab}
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
        <LocalInput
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

      {canSwitchComponent && (
        <InspectorComponentSwitcher
          selectedNode={selectedNode}
          customComponents={customComponents}
          onSelectComponent={(targetType, customComp) => {
            if (onChangeComponentType) {
              onChangeComponentType(selectedNode.id, targetType, customComp);
              return;
            }
            const converted = convertStudioNodeComponentType(
              selectedNode,
              targetType,
              {
                customComponentId: customComp?.id,
                customComponentName: customComp?.name,
              },
            );
            onUpdateNode(selectedNode.id, converted as Partial<StudioNode>);
          }}
        />
      )}

      <InspectorCustomStylesSection
        selectedNode={selectedNode}
        style={style}
        onUpdateNode={onUpdateNode}
        onPatchStyle={onPatchStyle}
        onSwitchToDataTab={onSwitchToDataTab}
      />

      {isOverlayComponent && (
        <div className="space-y-1">
          <Label className="text-[11px]">Trigger Label</Label>
          <LocalInput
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

      {selectedNode.nodeType === "component" &&
        (selectedNode.componentType === "input" ||
          selectedNode.componentType === "textarea") && (() => {
          const phBinding = selectedNode.bindings?.placeholder;
          const currentPlaceholder =
            phBinding?.kind === "static"
              ? String(phBinding.value ?? "")
              : selectedNode.propMappings?.placeholder ?? selectedNode.placeholder ?? "";
          return (
            <div className="space-y-1">
              <Label className="text-[11px]">Placeholder</Label>
              <LocalInput
                value={currentPlaceholder}
                placeholder={`Enter ${selectedNode.label || selectedNode.name}...`}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateNode(selectedNode.id, {
                    placeholder: val,
                    propMappings: {
                      ...(selectedNode.propMappings || {}),
                      placeholder: val,
                    },
                    bindings: {
                      ...(selectedNode.bindings || {}),
                      placeholder: { kind: "static", value: val },
                    },
                  });
                }}
                className="h-7 text-xs"
              />
            </div>
          );
        })()}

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
                  <LocalInput
                    type="number"
                    min={8}
                    max={128}
                    value={currentSize}
                    onChange={(e) =>
                      onUpdateNode(selectedNode.id, {
                        bindings: {
                          ...selectedNode.bindings,
                          iconSize: {
                            kind: "static",
                            value: Number(e.target.value) || 20,
                          },
                        },
                      })
                    }
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Stroke</Label>
                  <LocalInput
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

      {/* Separator Configuration (for Separator bricks directly in Style tab) */}
      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "separator" && (() => {
          const orientBinding = selectedNode.bindings?.orientation;
          const currentOrientation: SeparatorOrientation =
            orientBinding?.kind === "static"
              ? orientBinding.value === "vertical"
                ? "vertical"
                : "horizontal"
              : selectedNode.propMappings?.orientation === "vertical"
                ? "vertical"
                : "horizontal";

          const decBinding = selectedNode.bindings?.decorative;
          const currentDecorative: boolean =
            decBinding?.kind === "static" && typeof decBinding.value === "boolean"
              ? decBinding.value
              : selectedNode.propMappings?.decorative ?? true;

          const setOrientation = (next: SeparatorOrientation) => {
            onUpdateNode(selectedNode.id, {
              bindings: {
                ...selectedNode.bindings,
                orientation: { kind: "static", value: next },
              },
              propMappings: {
                ...selectedNode.propMappings,
                orientation: next,
              },
              layout: {
                ...selectedNode.layout,
                widthMode: next === "vertical" ? "hug" : "fill",
                heightMode: next === "vertical" ? "fill" : "hug",
              },
            });
          };

          const setDecorative = (next: boolean) => {
            onUpdateNode(selectedNode.id, {
              bindings: {
                ...selectedNode.bindings,
                decorative: { kind: "static", value: next },
              },
              propMappings: {
                ...selectedNode.propMappings,
                decorative: next,
              },
            });
          };

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold flex items-center gap-1">
                {currentOrientation === "vertical" ? (
                  <SeparatorVertical className="w-3 h-3 text-muted-foreground" />
                ) : (
                  <SeparatorHorizontal className="w-3 h-3 text-muted-foreground" />
                )}
                Separator
              </Label>

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Orientation</Label>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-muted/50 p-0.5 border border-border/50">
                  <button
                    type="button"
                    onClick={() => setOrientation("horizontal")}
                    className={`h-6 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      currentOrientation === "horizontal"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <SeparatorHorizontal className="w-3 h-3" />
                    Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation("vertical")}
                    className={`h-6 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      currentOrientation === "vertical"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <SeparatorVertical className="w-3 h-3" />
                    Vertical
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="min-w-0">
                  <Label className="text-[11px] font-medium">Decorative</Label>
                  <p className="text-[10px] text-muted-foreground leading-tight">
                    Purely visual (hidden from screen readers)
                  </p>
                </div>
                <Switch
                  checked={currentDecorative}
                  onCheckedChange={setDecorative}
                />
              </div>
            </div>
          );
        })()}

      {/* Calendar & Date Picker Configuration (directly in Style tab) */}
      {selectedNode.nodeType === "component" &&
        (selectedNode.componentType === "calendar" ||
          selectedNode.componentType === "date-picker") && (() => {
          const isDatePicker = selectedNode.componentType === "date-picker";
          const dpVariantBinding = selectedNode.bindings?.datePickerVariant;
          const rawDpVariant =
            dpVariantBinding?.kind === "static"
              ? String(dpVariantBinding.value ?? "button")
              : selectedNode.propMappings?.datePickerVariant ?? "button";
          const currentDpVariant: "button" | "input" =
            rawDpVariant === "input" ? "input" : "button";

          const dpFormatBinding = selectedNode.bindings?.dateFormat;
          const rawDpFormat =
            dpFormatBinding?.kind === "static"
              ? String(dpFormatBinding.value ?? "PPP")
              : selectedNode.propMappings?.dateFormat ?? "PPP";
          const currentDpFormat: "PPP" | "PP" | "P" | "yyyy-MM-dd" =
            rawDpFormat === "PP" || rawDpFormat === "P" || rawDpFormat === "yyyy-MM-dd"
              ? rawDpFormat
              : "PPP";

          const modeBinding = selectedNode.bindings?.calendarMode;
          const rawMode =
            modeBinding?.kind === "static"
              ? String(modeBinding.value ?? "single")
              : selectedNode.propMappings?.calendarMode ?? "single";
          const currentMode: "single" | "range" | "multiple" =
            rawMode === "range" || rawMode === "multiple" ? rawMode : "single";

          const captionBinding = selectedNode.bindings?.captionLayout;
          const rawCaption =
            captionBinding?.kind === "static"
              ? String(captionBinding.value ?? "label")
              : selectedNode.propMappings?.captionLayout ?? "label";
          const currentCaption: "label" | "dropdown" | "dropdown-months" | "dropdown-years" =
            rawCaption === "dropdown" ||
            rawCaption === "dropdown-months" ||
            rawCaption === "dropdown-years"
              ? rawCaption
              : "label";

          const btnVarBinding = selectedNode.bindings?.buttonVariant;
          const rawBtnVar =
            btnVarBinding?.kind === "static"
              ? String(btnVarBinding.value ?? "ghost")
              : selectedNode.propMappings?.buttonVariant ?? "ghost";
          const currentBtnVar: "ghost" | "outline" | "default" | "secondary" =
            rawBtnVar === "outline" || rawBtnVar === "default" || rawBtnVar === "secondary"
              ? rawBtnVar
              : "ghost";

          const weekBinding = selectedNode.bindings?.showWeekNumber;
          const currentShowWeekNumber: boolean =
            weekBinding?.kind === "static" && typeof weekBinding.value === "boolean"
              ? weekBinding.value
              : selectedNode.propMappings?.showWeekNumber ?? false;

          const outsideBinding = selectedNode.bindings?.showOutsideDays;
          const currentShowOutsideDays: boolean =
            outsideBinding?.kind === "static" && typeof outsideBinding.value === "boolean"
              ? outsideBinding.value
              : selectedNode.propMappings?.showOutsideDays ?? true;

          const updateCalendarProp = (
            key:
              | "datePickerVariant"
              | "dateFormat"
              | "calendarMode"
              | "captionLayout"
              | "buttonVariant"
              | "showWeekNumber"
              | "showOutsideDays",
            value: string | boolean,
          ) => {
            const nextPropMappings = { ...(selectedNode.propMappings || {}) };
            if (key === "datePickerVariant" && (value === "button" || value === "input")) {
              nextPropMappings.datePickerVariant = value;
            } else if (
              key === "dateFormat" &&
              (value === "PPP" || value === "PP" || value === "P" || value === "yyyy-MM-dd")
            ) {
              nextPropMappings.dateFormat = value;
            } else if (key === "calendarMode" && (value === "single" || value === "range" || value === "multiple")) {
              nextPropMappings.calendarMode = value;
            } else if (
              key === "captionLayout" &&
              (value === "label" || value === "dropdown" || value === "dropdown-months" || value === "dropdown-years")
            ) {
              nextPropMappings.captionLayout = value;
            } else if (
              key === "buttonVariant" &&
              (value === "ghost" || value === "outline" || value === "default" || value === "secondary")
            ) {
              nextPropMappings.buttonVariant = value;
            } else if (key === "showWeekNumber" && typeof value === "boolean") {
              nextPropMappings.showWeekNumber = value;
            } else if (key === "showOutsideDays" && typeof value === "boolean") {
              nextPropMappings.showOutsideDays = value;
            }
            onUpdateNode(selectedNode.id, {
              bindings: {
                ...selectedNode.bindings,
                [key]: { kind: "static", value },
              },
              propMappings: nextPropMappings,
            });
          };

          const modes: Array<{ value: "single" | "range" | "multiple"; label: string }> = [
            { value: "single", label: "Single" },
            { value: "range", label: "Range" },
            { value: "multiple", label: "Multiple" },
          ];

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold flex items-center gap-1">
                <CalendarIcon className="w-3 h-3 text-muted-foreground" />
                {isDatePicker ? "Date Picker" : "Calendar"}
              </Label>

              {isDatePicker && (
                <>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Trigger Style</Label>
                    <div className="grid grid-cols-2 gap-1 rounded-md bg-muted/50 p-0.5 border border-border/50">
                      <button
                        type="button"
                        onClick={() => updateCalendarProp("datePickerVariant", "button")}
                        className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          currentDpVariant === "button"
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Button
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCalendarProp("datePickerVariant", "input")}
                        className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          currentDpVariant === "input"
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Input
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Date Format</Label>
                    <select
                      value={currentDpFormat}
                      onChange={(e) => updateCalendarProp("dateFormat", e.target.value)}
                      className="w-full h-7 rounded-md border border-border/60 bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                    >
                      <option value="PPP">PPP (Dec 18, 2026)</option>
                      <option value="PP">PP (Dec 18, 2026)</option>
                      <option value="P">P (12/18/2026)</option>
                      <option value="yyyy-MM-dd">ISO (2026-12-18)</option>
                    </select>
                  </div>
                </>
              )}

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Selection Mode</Label>
                <div className="grid grid-cols-3 gap-1 rounded-md bg-muted/50 p-0.5 border border-border/50">
                  {modes.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => updateCalendarProp("calendarMode", m.value)}
                      className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        currentMode === m.value
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Caption Layout</Label>
                <select
                  value={currentCaption}
                  onChange={(e) => updateCalendarProp("captionLayout", e.target.value)}
                  className="w-full h-7 rounded-md border border-border/60 bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                >
                  <option value="label">Label</option>
                  <option value="dropdown">Dropdown (Month &amp; Year)</option>
                  <option value="dropdown-months">Dropdown (Months)</option>
                  <option value="dropdown-years">Dropdown (Years)</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Nav Button Variant</Label>
                <select
                  value={currentBtnVar}
                  onChange={(e) => updateCalendarProp("buttonVariant", e.target.value)}
                  className="w-full h-7 rounded-md border border-border/60 bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                >
                  <option value="ghost">Ghost</option>
                  <option value="outline">Outline</option>
                  <option value="default">Default</option>
                  <option value="secondary">Secondary</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <Label className="text-[11px] font-medium">Show Week Numbers</Label>
                <Switch
                  checked={currentShowWeekNumber}
                  onCheckedChange={(checked) => updateCalendarProp("showWeekNumber", checked)}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <Label className="text-[11px] font-medium">Show Outside Days</Label>
                <Switch
                  checked={currentShowOutsideDays}
                  onCheckedChange={(checked) => updateCalendarProp("showOutsideDays", checked)}
                />
              </div>
            </div>
          );
        })()}

      {/* Resizable Configuration (directly in Style tab) */}
      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "resizable-panel-group" && (() => {
          const orientBinding = selectedNode.bindings?.orientation;
          const currentOrientation: "horizontal" | "vertical" =
            orientBinding?.kind === "static"
              ? orientBinding.value === "vertical"
                ? "vertical"
                : "horizontal"
              : selectedNode.propMappings?.orientation === "vertical"
                ? "vertical"
                : "horizontal";

          const setOrientation = (next: "horizontal" | "vertical") => {
            const contentSlot = selectedNode.slots?.content;
            onUpdateNode(selectedNode.id, {
              bindings: {
                ...selectedNode.bindings,
                orientation: { kind: "static", value: next },
              },
              propMappings: {
                ...selectedNode.propMappings,
                orientation: next,
              },
              ...(contentSlot
                ? {
                    slots: {
                      ...selectedNode.slots,
                      content: {
                        ...contentSlot,
                        frameLayout: {
                          ...contentSlot.frameLayout,
                          display: next === "vertical" ? "stack-v" : "stack-h",
                        },
                      },
                    },
                  }
                : {}),
            });
          };

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Resizable Panel Group</Label>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Orientation</Label>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-muted/50 p-0.5 border border-border/50">
                  <button
                    type="button"
                    onClick={() => setOrientation("horizontal")}
                    className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      currentOrientation === "horizontal"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation("vertical")}
                    className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      currentOrientation === "vertical"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Vertical
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "resizable-panel" && (() => {
          const defaultSize = selectedNode.propMappings?.defaultSize;
          const minSize = selectedNode.propMappings?.minSize;
          const maxSize = selectedNode.propMappings?.maxSize;

          const updateSizeProp = (key: "defaultSize" | "minSize" | "maxSize", raw: string) => {
            const parsed = raw.trim() === "" ? undefined : Number(raw);
            const nextVal = parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
            onUpdateNode(selectedNode.id, {
              propMappings: {
                ...selectedNode.propMappings,
                [key]: nextVal,
              },
            });
          };

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Resizable Panel</Label>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Default %</Label>
                  <LocalInput
                    type="number"
                    min={1}
                    max={100}
                    value={defaultSize ?? ""}
                    placeholder="50"
                    onChange={(e) => updateSizeProp("defaultSize", e.target.value)}
                    className="h-7 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Min %</Label>
                  <LocalInput
                    type="number"
                    min={0}
                    max={100}
                    value={minSize ?? ""}
                    placeholder="Auto"
                    onChange={(e) => updateSizeProp("minSize", e.target.value)}
                    className="h-7 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Max %</Label>
                  <LocalInput
                    type="number"
                    min={1}
                    max={100}
                    value={maxSize ?? ""}
                    placeholder="100"
                    onChange={(e) => updateSizeProp("maxSize", e.target.value)}
                    className="h-7 text-xs"
                  />
                </div>
              </div>
            </div>
          );
        })()}

      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "resizable-handle" && (() => {
          const withHandleBinding = selectedNode.bindings?.withHandle;
          const currentWithHandle =
            withHandleBinding?.kind === "static" && typeof withHandleBinding.value === "boolean"
              ? withHandleBinding.value
              : selectedNode.propMappings?.withHandle ?? false;

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Resizable Handle</Label>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <Label className="text-[11px] font-medium">Show Handle</Label>
                <Switch
                  checked={currentWithHandle}
                  onCheckedChange={(checked) =>
                    onUpdateNode(selectedNode.id, {
                      bindings: {
                        ...selectedNode.bindings,
                        withHandle: { kind: "static", value: checked },
                      },
                      propMappings: {
                        ...selectedNode.propMappings,
                        withHandle: checked,
                      },
                    })
                  }
                />
              </div>
            </div>
          );
        })()}

      {/* Sheet Configuration (directly in Style tab) */}
      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "sheet" && (() => {
          const sideBinding = selectedNode.bindings?.sheetSide;
          const rawSide =
            sideBinding?.kind === "static"
              ? String(sideBinding.value ?? "right")
              : selectedNode.propMappings?.sheetSide ?? selectedNode.overlayConfig?.side ?? "right";
          const currentSide: "top" | "right" | "bottom" | "left" =
            rawSide === "top" || rawSide === "bottom" || rawSide === "left" ? rawSide : "right";

          const closeBinding = selectedNode.bindings?.showCloseButton;
          const currentShowCloseButton =
            closeBinding?.kind === "static" && typeof closeBinding.value === "boolean"
              ? closeBinding.value
              : selectedNode.propMappings?.showCloseButton ?? true;

          const sides: Array<{ value: "top" | "right" | "bottom" | "left"; label: string }> = [
            { value: "left", label: "Left" },
            { value: "right", label: "Right" },
            { value: "top", label: "Top" },
            { value: "bottom", label: "Bottom" },
          ];

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Sheet</Label>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Side</Label>
                <div className="grid grid-cols-4 gap-1 rounded-md bg-muted/50 p-0.5 border border-border/50">
                  {sides.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      onClick={() =>
                        onUpdateNode(selectedNode.id, {
                          bindings: {
                            ...selectedNode.bindings,
                            sheetSide: { kind: "static", value: s.value },
                          },
                          propMappings: {
                            ...selectedNode.propMappings,
                            sheetSide: s.value,
                          },
                          overlayConfig: {
                            ...selectedNode.overlayConfig,
                            side: s.value,
                          },
                        })
                      }
                      className={`h-6 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        currentSide === s.value
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <Label className="text-[11px] font-medium">Show Close Button</Label>
                <Switch
                  checked={currentShowCloseButton}
                  onCheckedChange={(checked) =>
                    onUpdateNode(selectedNode.id, {
                      bindings: {
                        ...selectedNode.bindings,
                        showCloseButton: { kind: "static", value: checked },
                      },
                      propMappings: {
                        ...selectedNode.propMappings,
                        showCloseButton: checked,
                      },
                    })
                  }
                />
              </div>
            </div>
          );
        })()}

      {/* Table Configuration (directly in Style tab) */}
      {selectedNode.nodeType === "component" &&
        selectedNode.componentType === "table" && (() => {
          const existingCols = selectedNode.collectionConfig?.columns || [
            { id: "col-name", header: "Name", accessorPath: "name", cellKind: "text" as const },
            { id: "col-status", header: "Status", accessorPath: "status", cellKind: "badge" as const },
            { id: "col-updated", header: "Updated", accessorPath: "updatedAt", cellKind: "text" as const },
          ];
          const colCount = existingCols.length;
          const previewRows = selectedNode.propMappings?.tablePreviewRows ?? 2;

          const setColumnCount = (nextCountRaw: number) => {
            const nextCount = Math.max(1, Math.min(12, Math.floor(nextCountRaw)));
            const nextCols = [...existingCols];
            while (nextCols.length < nextCount) {
              const idx = nextCols.length + 1;
              nextCols.push({
                id: `col-${idx}`,
                header: `Column ${idx}`,
                accessorPath: `col${idx}`,
                cellKind: "text",
              });
            }
            if (nextCols.length > nextCount) {
              nextCols.length = nextCount;
            }
            onUpdateNode(selectedNode.id, {
              collectionConfig: {
                ...(selectedNode.collectionConfig || {}),
                columns: nextCols,
              },
            });
          };

          const setPreviewRows = (nextRowsRaw: number) => {
            const nextRows = Math.max(1, Math.min(20, Math.floor(nextRowsRaw)));
            onUpdateNode(selectedNode.id, {
              propMappings: {
                ...(selectedNode.propMappings || {}),
                tablePreviewRows: nextRows,
              },
            });
          };

          return (
            <div className="space-y-2.5 pt-2 border-t border-border/50">
              <Label className="text-[11px] font-semibold">Table</Label>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Columns</Label>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setColumnCount(colCount - 1)}
                      disabled={colCount <= 1}
                      aria-label="Decrease columns"
                      className="h-7 w-7 shrink-0"
                    >
                      <Minus className="w-3 h-3" />
                    </Button>
                    <LocalInput
                      type="number"
                      min={1}
                      max={12}
                      value={colCount}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 1) setColumnCount(n);
                      }}
                      className="h-7 text-xs text-center"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setColumnCount(colCount + 1)}
                      disabled={colCount >= 12}
                      aria-label="Increase columns"
                      className="h-7 w-7 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Preview Rows</Label>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setPreviewRows(previewRows - 1)}
                      disabled={previewRows <= 1}
                      aria-label="Decrease preview rows"
                      className="h-7 w-7 shrink-0"
                    >
                      <Minus className="w-3 h-3" />
                    </Button>
                    <LocalInput
                      type="number"
                      min={1}
                      max={20}
                      value={previewRows}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 1) setPreviewRows(n);
                      }}
                      className="h-7 text-xs text-center"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setPreviewRows(previewRows + 1)}
                      disabled={previewRows >= 20}
                      aria-label="Increase preview rows"
                      className="h-7 w-7 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Framer Link Section (Next.js <Link>) */}
      {!isOverlayComponent &&
        ((selectedNode.nodeType === "frame" && !isRootNode) ||
          (selectedNode.nodeType === "component" &&
            LINKABLE_COMPONENT_TYPES.has(selectedNode.componentType))) && (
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
          <LocalInput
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

      <InspectorPositionSizeSection
        box={effectiveBox}
        isSidebarNode={isSidebarNode}
        onPatchLayout={onPatchLayout}
      />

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
                    : {
                        enabled: true,
                        arrayStateName: allStateObjects[0]?.name || "items",
                        itemAlias: "item",
                      },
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
              <LocalInput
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
              <LocalInput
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
      {effectiveFrameLayout && (
        <InspectorFrameLayoutSection
          selectedNode={selectedNode}
          frameLayout={effectiveFrameLayout}
          onPatchLayout={onPatchLayout}
          onUpdateNode={onUpdateNode}
        />
      )}

      {/* Appearance / Design Tokens */}
      <InspectorAppearanceSection
        selectedNode={selectedNode}
        style={style}
        supportedVariants={spec?.supportedVariants}
        onUpdateNode={onUpdateNode}
        onPatchStyle={onPatchStyle}
      />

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
            {selectedNode.nodeType === "frame" && !isSectionContainerFrame(selectedNode) && (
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

          {isOverlayComponent && (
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
  );
}
