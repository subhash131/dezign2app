"use client";

import React from "react";
import {
  ComponentElementBinding,
  CustomStudioComponent,
  DesignStyleConfig,
  MotionPreset,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  resolveBorderRadiusCss,
} from "@workspace/canvas";
import type { PopoverContent } from "@workspace/ui/components/popover";

const RADIUS_PX: Record<string, string> = {
  none: "0px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  full: "9999px",
};

export const LIGHT_PREVIEW_CSS_VARS = {
  "--background": "oklch(1 0 0)",
  "--foreground": "oklch(0.141 0.005 285.823)",
  "--card": "oklch(1 0 0)",
  "--card-foreground": "oklch(0.141 0.005 285.823)",
  "--popover": "oklch(1 0 0)",
  "--popover-foreground": "oklch(0.141 0.005 285.823)",
  "--primary": "oklch(0.21 0.006 285.885)",
  "--primary-foreground": "oklch(0.985 0 0)",
  "--secondary": "oklch(0.967 0.001 286.375)",
  "--secondary-foreground": "oklch(0.21 0.006 285.885)",
  "--muted": "oklch(0.967 0.001 286.375)",
  "--muted-foreground": "oklch(0.552 0.016 285.938)",
  "--accent": "oklch(0.967 0.001 286.375)",
  "--accent-foreground": "oklch(0.21 0.006 285.885)",
  "--border": "oklch(0.92 0.004 286.32)",
  "--input": "oklch(0.92 0.004 286.32)",
  "--ring": "oklch(0.705 0.015 286.067)",
} as React.CSSProperties;

// @workspace/ui resolves @types/react@19.1.9 (csstype@3.1.3) while apps/web uses
// @types/react@19.2.x (csstype@3.2.3), whose CSSProperties types differ slightly.
const lightPreviewPopoverTarget: NonNullable<
  React.ComponentProps<typeof PopoverContent>["style"]
> = {};
Object.assign(lightPreviewPopoverTarget, LIGHT_PREVIEW_CSS_VARS);
export const LIGHT_PREVIEW_POPOVER_STYLE: React.ComponentProps<typeof PopoverContent>["style"] =
  lightPreviewPopoverTarget;

export const StudioPreviewThemeContext = React.createContext<{
  darkPreview: boolean;
  themeStyle?: React.CSSProperties;
} | null>(null);

export interface StudioPreviewRuntimeContextValue {
  devicePreview: boolean;
  stateValues: Record<string, unknown>;
  loopScope?: Record<string, { item: unknown; index: number }>;
  getStateValue: (stateName: string, storeName?: string) => unknown;
  setStateValue: (
    stateName: string,
    valueOrUpdater: unknown | ((cur: unknown) => unknown),
    storeName?: string,
  ) => void;
  openOverlays: Record<string, boolean>;
  setOverlayOpen: (overlayNodeId: string, open: boolean) => void;
  triggerNodeEvent: (
    node: StudioComponentNode | StudioFrameNode,
    eventName: string,
    eventPayload?: {
      value?: unknown;
      checked?: boolean;
      row?: unknown;
      extra?: Record<string, unknown>;
    },
  ) => void;
  onNavigateRoute?: (href: string) => void;
}

export const StudioPreviewRuntimeContext =
  React.createContext<StudioPreviewRuntimeContextValue | null>(null);

export const StudioOverlayPortalContext = React.createContext<HTMLElement | null>(null);

export const StudioPopoverContext = React.createContext<boolean>(false);

export interface StudioTabsContextValue {
  inTabs: boolean;
  inTabsList?: boolean;
  orientation: "horizontal" | "vertical";
  activeValue: string;
  onSelectTab: (value: string) => void;
}

export const StudioTabsContext = React.createContext<StudioTabsContextValue | null>(null);

export interface StudioAccordionContextValue {
  inAccordion: boolean;
  inAccordionItem?: boolean;
  itemValue?: string;
  selectionMode: "single" | "multiple";
  onToggleItem: (value: string) => void;
}

export const StudioAccordionContext = React.createContext<StudioAccordionContextValue | null>(null);

export interface StudioSelectContextValue {
  inSelect: boolean;
  inSelectTrigger?: boolean;
  inSelectContent?: boolean;
  inSelectGroup?: boolean;
  open: boolean;
  value: string;
  onToggleOpen: () => void;
  onSelectValue: (value: string) => void;
}

export const StudioSelectContext = React.createContext<StudioSelectContextValue | null>(null);

export interface StudioRadioGroupContextValue {
  inRadioGroup: boolean;
  value: string;
  onSelectValue: (value: string) => void;
}

export const StudioRadioGroupContext = React.createContext<StudioRadioGroupContextValue | null>(null);

export interface StudioComboboxContextValue {
  inCombobox: boolean;
  inComboboxContent?: boolean;
  inComboboxList?: boolean;
  inComboboxGroup?: boolean;
  open: boolean;
  value: string;
  query: string;
  multiple: boolean;
  selectedValues: string[];
  onToggleOpen: () => void;
  onSetOpen: (open: boolean) => void;
  onSetQuery: (query: string) => void;
  onSelectValue: (value: string, label?: string) => void;
  onClearValue: () => void;
}

export const StudioComboboxContext = React.createContext<StudioComboboxContextValue | null>(null);

export interface StudioOtpContextValue {
  inOtp: boolean;
  value: string;
  activeIndex: number;
}

export const StudioOtpContext = React.createContext<StudioOtpContextValue | null>(null);

export interface StudioCollapsibleContextValue {
  inCollapsible: boolean;
  open: boolean;
  onToggle: () => void;
}

export const StudioCollapsibleContext = React.createContext<StudioCollapsibleContextValue | null>(null);

export interface StudioMenubarContextValue {
  inMenubar: boolean;
  inMenu?: boolean;
  menuValue?: string;
  isMenuOpen?: boolean;
  openMenuValue: string | null;
  onToggleMenu: (value: string) => void;
  inSub?: boolean;
  isSubOpen?: boolean;
  onToggleSub?: () => void;
}

export const StudioMenubarContext = React.createContext<StudioMenubarContextValue | null>(null);

export type StudioOverlayKind = "dialog" | "alert-dialog" | "sheet" | "drawer" | "popover" | "hover-card" | "dropdown-menu";

export const StudioOverlayKindContext = React.createContext<{
  kind: StudioOverlayKind;
  inPortal: boolean;
} | null>(null);

const FONT_SIZE_CSS: Record<string, string> = {
  xs: "12px",
  sm: "14px",
  base: "16px",
  lg: "18px",
  xl: "20px",
  "2xl": "24px",
  "3xl": "30px",
};

const SHADOW_CSS: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  md: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
  lg: "0 10px 15px -3px rgb(0 0 0 / 0.12)",
};

/** Converts Studio DesignStyleConfig tokens into inline React CSS properties. */
export function styleConfigToReactStyle(style?: DesignStyleConfig): React.CSSProperties {
  if (!style) return {};
  const css: React.CSSProperties = {};
  if (style.background) css.backgroundColor = style.background;
  if (style.textColor) css.color = style.textColor;
  if (style.borderColor || style.borderWidth) {
    css.border = `${style.borderWidth || "1"}px solid ${style.borderColor || "hsl(var(--border))"}`;
  }
  const resolvedRadius = resolveBorderRadiusCss(style.borderRadius, RADIUS_PX);
  if (resolvedRadius) {
    css.borderRadius = resolvedRadius;
  }
  if (style.shadow && SHADOW_CSS[style.shadow]) {
    css.boxShadow = SHADOW_CSS[style.shadow];
  }
  if (style.padding) {
    css.padding = /^\d+$/.test(style.padding.trim()) ? `${Number(style.padding) * 4}px` : style.padding;
  }
  if (style.fontSize && FONT_SIZE_CSS[style.fontSize]) {
    css.fontSize = FONT_SIZE_CSS[style.fontSize];
  }
  if (style.fontWeight) {
    css.fontWeight = style.fontWeight;
  }
  if (style.fontStyle) {
    css.fontStyle = style.fontStyle;
  }
  if (style.textDecoration) {
    css.textDecoration = style.textDecoration;
  }
  if (style.textAlign) {
    css.textAlign = style.textAlign;
  }
  if (style.opacity !== undefined) {
    css.opacity = style.opacity;
  }
  return css;
}

/** Resolves a Studio MotionPreset into Framer Motion animation props. */
export function resolveMotionAnimation(motionPreset?: MotionPreset) {
  if (!motionPreset || motionPreset.preset === "none") return {};
  const duration = (motionPreset.durationMs ?? 250) / 1000;
  const delay = (motionPreset.delayMs ?? 0) / 1000;
  const transition = { duration, delay };

  switch (motionPreset.preset) {
    case "fade":
      return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition };
    case "slide-up":
      return { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition };
    case "slide-down":
      return { initial: { opacity: 0, y: -16 }, animate: { opacity: 1, y: 0 }, transition };
    case "slide-left":
      return { initial: { opacity: 0, x: 16 }, animate: { opacity: 1, x: 0 }, transition };
    case "slide-right":
      return { initial: { opacity: 0, x: -16 }, animate: { opacity: 1, x: 0 }, transition };
    case "scale":
      return { initial: { opacity: 0, scale: 0.94 }, animate: { opacity: 1, scale: 1 }, transition };
    case "hover-lift":
      return { whileHover: { y: -4, scale: motionPreset.hoverScale ?? 1.02 }, transition };
    case "spring":
      return {
        initial: { opacity: 0, scale: 0.95 },
        animate: { opacity: 1, scale: 1 },
        transition: { type: "spring" as const, stiffness: 260, damping: 20, delay },
      };
    default:
      return {};
  }
}

export interface BrickCollectionOption {
  id: string;
  label: string;
  value: string;
  href?: string;
}

export interface StudioBrickRenderContext {
  binding: SectionComponentBinding;
  studioNode?: StudioComponentNode;
  effectiveBoxLayout?: StudioBoxLayout;
  source: StudioComponentNode | SectionComponentBinding;
  labelText: string;
  buttonInlineStyle?: React.CSSProperties;
  devicePreview: boolean;
  readOnly: boolean;
  buttonJustifyClass: string;
  slots?: StudioComponentNode["slots"];
  collection?: StudioComponentNode["collectionConfig"];
  defaultOptions: BrickCollectionOption[];
  customComponents: CustomStudioComponent[];
  fillSidebarWidth?: boolean;
  disableSidebarWidthTransition: boolean;
  previewTheme: { darkPreview: boolean; themeStyle?: React.CSSProperties } | null;
  previewRuntime: StudioPreviewRuntimeContextValue | null;
  inPopoverContext: boolean;
  tabsContext: StudioTabsContextValue | null;
  accordionContext: StudioAccordionContextValue | null;
  selectContext: StudioSelectContextValue | null;
  radioGroupContext: StudioRadioGroupContextValue | null;
  comboboxContext: StudioComboboxContextValue | null;
  otpContext: StudioOtpContextValue | null;
  collapsibleContext: StudioCollapsibleContextValue | null;
  menubarContext: StudioMenubarContextValue | null;
  overlayKind?: StudioOverlayKind;
  overlayInPortal?: boolean;
  overlayPortalContainer: HTMLElement | null;
  renderSlotOrFallback: (slotKey: string, fallbackNode: React.ReactNode) => React.ReactNode;
  renderInnerElement: (el: ComponentElementBinding) => React.ReactNode;
  renderSlotFrame?: (slotFrame: StudioFrameNode, slotKey: string) => React.ReactNode;
  onNavigateRoute?: (href: string) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<StudioNode>) => void;
}
