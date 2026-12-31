"use client";

import React from "react";
import { motion } from "framer-motion";
import {
  ComponentElementBinding,
  CustomStudioComponent,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
} from "@workspace/canvas";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import { Switch } from "@workspace/ui/components/switch";
import { cn } from "@workspace/ui/lib/utils";
import { resolvePreviewBinding } from "./studioBindingPreview";
import { StudioLucideIcon } from "./studioIcons";
import {
  LIGHT_PREVIEW_CSS_VARS,
  LIGHT_PREVIEW_POPOVER_STYLE,
  StudioBrickRenderContext,
  StudioOverlayKindContext,
  StudioOverlayPortalContext,
  StudioPopoverContext,
  StudioPreviewRuntimeContext,
  StudioPreviewThemeContext,
  StudioAccordionContext,
  StudioCollapsibleContext,
  StudioMenubarContext,
  StudioComboboxContext,
  StudioOtpContext,
  StudioRadioGroupContext,
  StudioSelectContext,
  StudioTabsContext,
  resolveMotionAnimation,
  styleConfigToReactStyle,
} from "./bricks/brickRendererTypes";
import { renderFormBrick } from "./bricks/renderFormBricks";
import { renderOverlayBrick } from "./bricks/renderOverlayBricks";
import { renderNavBrick } from "./bricks/renderNavBricks";
import { renderDisplayBrick } from "./bricks/renderDisplayBricks";

export {
  LIGHT_PREVIEW_CSS_VARS,
  LIGHT_PREVIEW_POPOVER_STYLE,
  StudioOverlayKindContext,
  StudioPreviewThemeContext,
  resolveMotionAnimation,
  styleConfigToReactStyle,
};

export interface StudioBrickRendererProps {
  binding: SectionComponentBinding;
  studioNode?: StudioComponentNode;
  effectiveBoxLayout?: StudioBoxLayout;
  customComponents?: CustomStudioComponent[];
  motionReplayKey?: number;
  fillSidebarWidth?: boolean;
  disableSidebarWidthTransition?: boolean;
  styleAppliedByParent?: boolean;
  customClassHandledByParent?: boolean;
  inlineStyleOverride?: React.CSSProperties;
  readOnly?: boolean;
  devicePreview?: boolean;
  renderSlotFrame?: (slotFrame: StudioFrameNode, slotKey: string) => React.ReactNode;
  onOpenOverlay?: (bindingId: string) => void;
  onNavigateRoute?: (href: string) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<StudioNode>) => void;
}

/**
 * Renders a single Studio component brick by delegating to modular category
 * renderers (form, overlay, nav, and display bricks) and wrapping with motion
 * and style tokens.
 */
export function StudioBrickRenderer({
  binding,
  studioNode,
  effectiveBoxLayout,
  customComponents = [],
  motionReplayKey = 0,
  fillSidebarWidth,
  disableSidebarWidthTransition = false,
  styleAppliedByParent = false,
  customClassHandledByParent = false,
  inlineStyleOverride,
  readOnly = false,
  devicePreview = false,
  renderSlotFrame,
  onNavigateRoute,
  onUpdateNode,
}: StudioBrickRendererProps) {
  const inPopoverContext = React.useContext(StudioPopoverContext);
  const tabsContext = React.useContext(StudioTabsContext);
  const accordionContext = React.useContext(StudioAccordionContext);
  const collapsibleContext = React.useContext(StudioCollapsibleContext);
  const menubarContext = React.useContext(StudioMenubarContext);
  const selectContext = React.useContext(StudioSelectContext);
  const radioGroupContext = React.useContext(StudioRadioGroupContext);
  const comboboxContext = React.useContext(StudioComboboxContext);
  const otpContext = React.useContext(StudioOtpContext);
  const overlayCtx = React.useContext(StudioOverlayKindContext);
  const overlayKind = overlayCtx?.kind;
  const overlayInPortal = overlayCtx?.inPortal;
  const previewTheme = React.useContext(StudioPreviewThemeContext);
  const previewRuntime = React.useContext(StudioPreviewRuntimeContext);
  const activeRuntime = devicePreview ? previewRuntime : null;
  const overlayPortalContainer = React.useContext(StudioOverlayPortalContext);
  const source: StudioComponentNode | SectionComponentBinding = studioNode ?? binding;
  const labelPrev = resolvePreviewBinding(
    source,
    "label",
    binding.label || binding.name || binding.componentType,
    activeRuntime,
  );
  const labelText = labelPrev.text;
  const isButtonComponent = binding.componentType === "button";
  const inlineStyle =
    binding.componentType === "separator" ? undefined : styleConfigToReactStyle(binding.style);
  const wrapperStyle = styleAppliedByParent || isButtonComponent ? undefined : inlineStyle;
  const mergedButtonStyle = isButtonComponent
    ? { ...(inlineStyle ?? {}), ...(inlineStyleOverride ?? {}) }
    : undefined;
  const buttonInlineStyle =
    mergedButtonStyle && Object.keys(mergedButtonStyle).length > 0
      ? mergedButtonStyle
      : undefined;
  const hasMotion = Boolean(binding.motionPreset && binding.motionPreset.preset !== "none");
  const motionProps = hasMotion ? resolveMotionAnimation(binding.motionPreset) : {};
  const buttonJustifyClass =
    binding.style?.textAlign === "left"
      ? "justify-start"
      : binding.style?.textAlign === "right"
        ? "justify-end"
        : binding.style?.textAlign === "center"
          ? "justify-center"
          : "";
  const slots = studioNode?.slots;
  const collection = studioNode?.collectionConfig;

  const defaultOptions = collection?.options || [
    { id: "opt-1", label: "Option 1", value: "option-1" },
    { id: "opt-2", label: "Option 2", value: "option-2" },
  ];

  const renderInnerElement = (el: ComponentElementBinding) => {
    const elLabel = el.label || el.name || el.elementType;
    const elIconName = el.propMappings?.icon?.trim();
    const elIconPos = el.propMappings?.iconPosition;
    switch (el.elementType) {
      case "button":
        return (
          <Button
            key={el.id}
            type="button"
            size="sm"
            variant={(el.variant as "default" | "secondary" | "outline" | "destructive" | "ghost") || "default"}
            className={cn("gap-1.5", !devicePreview && "pointer-events-none")}
          >
            {elIconName && elIconPos !== "right" && <StudioLucideIcon name={elIconName} className="size-3.5 shrink-0" />}
            {elLabel}
            {elIconName && elIconPos === "right" && <StudioLucideIcon name={elIconName} className="size-3.5 shrink-0" />}
          </Button>
        );
      case "input":
        return (
          <Input
            key={el.id}
            placeholder={el.placeholder || elLabel}
            readOnly={!devicePreview}
            className={cn("h-8 text-xs", !devicePreview && "pointer-events-none")}
          />
        );
      case "badge":
        return (
          <Badge key={el.id} variant={(el.variant as "default" | "secondary" | "outline" | "destructive") || "secondary"} className="gap-1">
            {elIconName && elIconPos !== "right" && <StudioLucideIcon name={elIconName} className="size-3 shrink-0" />}
            {elLabel}
            {elIconName && elIconPos === "right" && <StudioLucideIcon name={elIconName} className="size-3 shrink-0" />}
          </Badge>
        );
      case "switch":
        return (
          <label key={el.id} className="flex items-center gap-2 text-xs cursor-pointer">
            <Switch
              checked={devicePreview ? undefined : false}
              defaultChecked={devicePreview ? false : undefined}
              className={cn(!devicePreview && "pointer-events-none")}
            />
            <span>{elLabel}</span>
          </label>
        );
      default:
        return (
          <div key={el.id} className="text-xs text-muted-foreground px-2 py-1 rounded border border-border/50 bg-background/50">
            {elLabel}
          </div>
        );
    }
  };

  const renderSlotOrFallback = (slotKey: string, fallbackNode: React.ReactNode) => {
    const slotFrame = slots?.[slotKey];
    if (slotFrame && renderSlotFrame) {
      return renderSlotFrame(slotFrame, slotKey);
    }
    return fallbackNode;
  };

  const ctx: StudioBrickRenderContext = {
    binding,
    studioNode,
    effectiveBoxLayout,
    source,
    labelText,
    buttonInlineStyle,
    devicePreview,
    readOnly,
    buttonJustifyClass,
    slots,
    collection,
    defaultOptions,
    customComponents,
    fillSidebarWidth,
    disableSidebarWidthTransition,
    previewTheme,
    previewRuntime: activeRuntime,
    inPopoverContext,
    tabsContext,
    accordionContext,
    collapsibleContext,
    menubarContext,
    selectContext,
    radioGroupContext,
    comboboxContext,
    otpContext,
    overlayKind,
    overlayInPortal,
    overlayPortalContainer,
    renderSlotOrFallback,
    renderInnerElement,
    renderSlotFrame,
    onNavigateRoute,
    onUpdateNode,
  };

  const body =
    renderFormBrick(ctx) ??
    renderOverlayBrick(ctx) ??
    renderNavBrick(ctx) ??
    renderDisplayBrick(ctx);

  const extraProps = binding.propMappings?.extraProps || {};
  const dynamicExtraClass =
    activeRuntime && extraProps.className?.mode === "store_var" && extraProps.className.value
      ? String(
          activeRuntime.getStateValue(
            extraProps.className.value,
            extraProps.className.storeName,
          ) ?? "",
        )
      : "";
  const extraClassName = [
    customClassHandledByParent ? "" : binding.style?.customClassName,
    extraProps.className?.mode === "inline" ? extraProps.className.value : "",
    dynamicExtraClass,
  ]
    .map((s) => (s || "").trim())
    .filter(Boolean)
    .join(" ");

  if (hasMotion) {
    return (
      <motion.div
        key={`${binding.id}-${motionReplayKey}`}
        data-studio-brick-root="true"
        className={cn("w-full h-full min-w-0 min-h-0 overflow-visible", extraClassName)}
        style={wrapperStyle}
        {...motionProps}
      >
        {body}
      </motion.div>
    );
  }

  const useContentsWrapper = !wrapperStyle && !extraClassName;

  return (
    <div
      data-studio-brick-root="true"
      className={cn(
        useContentsWrapper
          ? "contents"
          : "w-full h-full min-w-0 min-h-0 overflow-visible",
        extraClassName,
      )}
      style={wrapperStyle}
    >
      {body}
    </div>
  );
}
