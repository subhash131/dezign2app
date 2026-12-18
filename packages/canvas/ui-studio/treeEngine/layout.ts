import type { ComponentBindingType } from "../../types/simulation";
import type {
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioFrameLayout,
  StudioNode,
  StudioNodeLayoutPatch,
  StudioSizingMode,
} from "../../types/studio";

export const DEFAULT_BOX_LAYOUT: StudioBoxLayout = {
  position: "relative",
  widthMode: "fill",
  heightMode: "hug",
  overflow: "visible",
};

export const DEFAULT_FRAME_LAYOUT: StudioFrameLayout = {
  display: "stack-v",
  gap: 4,
  wrap: false,
  padding: { top: 4, right: 4, bottom: 4, left: 4 },
  alignItems: "stretch",
  justifyContent: "start",
};

export function isSidebarStudioNode(
  node: StudioNode | null | undefined,
): node is StudioComponentNode {
  return Boolean(
    node && node.nodeType === "component" && node.componentType === "sidebar",
  );
}

export function applyFrozenSidebarPosition(
  layout?: Partial<StudioBoxLayout>,
): StudioBoxLayout {
  return {
    ...(layout || {}),
    position: "sticky",
    pins: { top: "0px" },
    widthMode: layout?.widthMode || "hug",
    heightMode: layout?.heightMode || "fill",
    minHeight:
      layout?.heightMode === undefined ? layout?.minHeight ?? "420px" : layout?.minHeight,
    overflow: layout?.overflow ?? "visible",
    zIndex: layout?.zIndex ?? 20,
  };
}

export function stripSidebarFrozenPositionFromPatch(
  patch: StudioNodeLayoutPatch | undefined,
): StudioNodeLayoutPatch | undefined {
  if (!patch) return undefined;
  const next: StudioNodeLayoutPatch = { ...patch };
  delete next.position;
  delete next.pins;
  return Object.keys(next).length > 0 ? next : undefined;
}

export function sanitizeSidebarStudioNode(
  node: StudioComponentNode,
): StudioComponentNode {
  if (!isSidebarStudioNode(node)) return node;
  const frozenLayout = applyFrozenSidebarPosition(node.layout);
  const layoutChanged =
    node.layout.position !== frozenLayout.position ||
    node.layout.pins?.top !== frozenLayout.pins?.top ||
    node.layout.pins?.right !== undefined ||
    node.layout.pins?.bottom !== undefined ||
    node.layout.pins?.left !== undefined;

  const cleanTablet = stripSidebarFrozenPositionFromPatch(node.responsive?.tablet);
  const cleanMobile = stripSidebarFrozenPositionFromPatch(node.responsive?.mobile);
  const hasResponsive = Boolean(cleanTablet || cleanMobile);
  const nextResponsive = hasResponsive
    ? {
      ...(cleanTablet ? { tablet: cleanTablet } : {}),
      ...(cleanMobile ? { mobile: cleanMobile } : {}),
    }
    : undefined;

  const tabletChanged =
    JSON.stringify(node.responsive?.tablet ?? null) !==
    JSON.stringify(cleanTablet ?? null);
  const mobileChanged =
    JSON.stringify(node.responsive?.mobile ?? null) !==
    JSON.stringify(cleanMobile ?? null);
  const responsiveChanged =
    tabletChanged || mobileChanged || (!hasResponsive && node.responsive !== undefined);

  if (!layoutChanged && !responsiveChanged) {
    return node;
  }

  return {
    ...node,
    layout: frozenLayout,
    responsive: nextResponsive,
  };
}

export interface EffectiveNodeLayout {
  box: StudioBoxLayout;
  frameLayout?: StudioFrameLayout;
  hidden: boolean;
  fontSize?: string;
  textAlign?: string;
}

/**
 * Resolves effective layout properties for a node at a given breakpoint.
 * Cascades Desktop -> Tablet -> Mobile so canvas rendering matches compiled CSS media queries.
 */
export function resolveNodeEffectiveLayout(
  node: StudioNode,
  breakpoint: StudioBreakpoint = "desktop",
): EffectiveNodeLayout {
  let patch: StudioNodeLayoutPatch = {};
  if (breakpoint === "tablet") {
    patch = { ...(node.responsive?.tablet || {}) };
  } else if (breakpoint === "mobile") {
    patch = {
      ...(node.responsive?.tablet || {}),
      ...(node.responsive?.mobile || {}),
    };
  }

  const rawBox: StudioBoxLayout = {
    ...node.layout,
    ...(patch.position !== undefined ? { position: patch.position } : {}),
    ...(patch.pins !== undefined ? { pins: patch.pins } : {}),
    ...(patch.widthMode !== undefined ? { widthMode: patch.widthMode } : {}),
    ...(patch.widthValue !== undefined ? { widthValue: patch.widthValue } : {}),
    ...(patch.heightMode !== undefined ? { heightMode: patch.heightMode } : {}),
    ...(patch.heightValue !== undefined ? { heightValue: patch.heightValue } : {}),
    ...(patch.minWidth !== undefined ? { minWidth: patch.minWidth } : {}),
    ...(patch.maxWidth !== undefined ? { maxWidth: patch.maxWidth } : {}),
    ...(patch.minHeight !== undefined ? { minHeight: patch.minHeight } : {}),
    ...(patch.maxHeight !== undefined ? { maxHeight: patch.maxHeight } : {}),
    ...(patch.overflow !== undefined ? { overflow: patch.overflow } : {}),
    ...(patch.zIndex !== undefined ? { zIndex: patch.zIndex } : {}),
  };
  const box: StudioBoxLayout = isSidebarStudioNode(node)
    ? applyFrozenSidebarPosition(rawBox)
    : rawBox;

  let frameLayout: StudioFrameLayout | undefined =
    node.nodeType === "frame" ? { ...node.frameLayout } : undefined;
  if (frameLayout) {
    if (patch.display !== undefined) frameLayout.display = patch.display;
    if (patch.gap !== undefined) frameLayout.gap = patch.gap;
    if (patch.wrap !== undefined) frameLayout.wrap = patch.wrap;
    if (patch.padding !== undefined) frameLayout.padding = patch.padding;
    if (patch.alignItems !== undefined) frameLayout.alignItems = patch.alignItems;
    if (patch.justifyContent !== undefined) frameLayout.justifyContent = patch.justifyContent;
    if (patch.gridColumns !== undefined) frameLayout.gridColumns = patch.gridColumns;
  }

  const hidden = patch.hidden !== undefined ? patch.hidden : Boolean(node.hidden);

  return {
    box,
    frameLayout,
    hidden,
    fontSize: patch.fontSize ?? node.style?.fontSize,
    textAlign: patch.textAlign ?? node.style?.textAlign,
  };
}

export function getDefaultBoxForComponentType(
  componentType: ComponentBindingType,
): StudioBoxLayout {
  switch (componentType) {
    case "topbar":
      return { position: "sticky", pins: { top: "0px" }, widthMode: "fill", heightMode: "hug", zIndex: 30 };
    case "sidebar":
      return applyFrozenSidebarPosition({
        widthMode: "hug",
        heightMode: "fill",
        minHeight: "420px",
        overflow: "visible",
        zIndex: 20,
      });
    case "button":
    case "button-group":
    case "badge":
    case "avatar":
    case "switch":
    case "checkbox":
    case "toggle":
    case "toggle-group":
    case "spinner":
    case "kbd":
    case "icon":
    case "link":
    case "dialog":
    case "alert-dialog":
    case "sheet":
    case "drawer":
    case "popover":
    case "popover-trigger":
    case "hover-card":
    case "tooltip":
    case "dropdown-menu":
    case "breadcrumb":
    case "pagination":
    case "sidebar-trigger":
    case "card-action":
    case "tabs-list":
    case "tabs-trigger":
    case "select-value":
    case "radio-group-item":
    case "input-group-addon":
    case "input-group-button":
    case "input-group-text":
    case "input-otp":
    case "input-otp-group":
    case "input-otp-slot":
    case "input-otp-separator":
    case "item-media":
    case "item-actions":
    case "alert-action":
    case "attachment-media":
    case "attachment-actions":
    case "attachment-action":
    case "attachment-trigger":
      return { position: "relative", widthMode: "hug", heightMode: "hug" };
    case "card":
    case "card-header":
    case "card-title":
    case "card-description":
    case "card-content":
    case "card-footer":
    case "item":
    case "item-group":
    case "item-content":
    case "item-title":
    case "item-description":
    case "item-header":
    case "item-footer":
    case "item-separator":
    case "form":
    case "div":
    case "container":
    case "frame":
    case "stack-v":
    case "stack-h":
    case "table":
    case "tabs":
    case "tabs-content":
    case "accordion":
    case "accordion-item":
    case "accordion-trigger":
    case "accordion-content":
    case "collapsible":
    case "collapsible-trigger":
    case "collapsible-content":
    case "scroll-area":
    case "aspect-ratio":
    case "empty":
    case "alert":
    case "alert-title":
    case "alert-description":
    case "attachment":
    case "attachment-group":
    case "attachment-content":
    case "attachment-title":
    case "attachment-description":
    case "separator":
    case "input":
    case "input-group":
    case "input-group-input":
    case "input-group-textarea":
    case "textarea":
    case "select":
    case "select-trigger":
    case "select-content":
    case "select-group":
    case "select-label":
    case "select-item":
    case "select-separator":
    case "combobox":
    case "combobox-input":
    case "combobox-content":
    case "combobox-empty":
    case "combobox-list":
    case "combobox-group":
    case "combobox-label":
    case "combobox-item":
    case "combobox-separator":
    case "radio-group":
    case "field":
    case "slider":
    case "progress":
    case "calendar":
    case "popover-content":
    case "popover-header":
    case "popover-title":
    case "popover-description":
    case "text":
      return { position: "relative", widthMode: "fill", heightMode: "hug" };
    case "chat":
      return { position: "relative", widthMode: "fill", heightMode: "fixed", heightValue: "420px" };
    case "image":
      return { position: "relative", widthMode: "fill", heightMode: "fixed", heightValue: "220px" };
    default:
      return { position: "relative", widthMode: "fill", heightMode: "hug" };
  }
}

/**
 * Returns the default CSS unit for a Studio sizing mode along an axis.
 */
export function getDefaultUnitForSizingMode(
  mode: StudioSizingMode,
  axis: "width" | "height",
): string {
  if (mode === "relative") return "%";
  if (mode === "viewport") return axis === "width" ? "vw" : "vh";
  return "px";
}

/**
 * Normalizes a CSS length input string: if it is a bare number (e.g. "200", "-12.5"),
 * appends `defaultUnit` (default `"px"`). Trims surrounding whitespace; returns `undefined`
 * for empty/undefined input.
 */
export function normalizeCssLength(
  value: string | undefined,
  defaultUnit: string = "px",
): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return `${trimmed}${defaultUnit}`;
  }
  return trimmed;
}
