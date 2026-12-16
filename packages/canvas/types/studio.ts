import type {
  ComponentBindingType,
  ComponentPropMappings,
  DesignStyleConfig,
  ExpandableComponentConfig,
  InteractionKind,
  MotionPreset,
  OverlayComponentConfig,
  StackTier,
  VisibilityRule,
} from "./simulation";

export type StudioBreakpoint = "desktop" | "tablet" | "mobile";

export type StudioSizingMode = "fill" | "hug" | "fixed" | "relative";

export type StudioPositionMode = "relative" | "absolute" | "sticky" | "fixed";

export type StudioFrameDisplay = "stack-v" | "stack-h" | "grid" | "free";

export type StudioAlignItems = "start" | "center" | "end" | "stretch";

export type StudioJustifyContent = "start" | "center" | "end" | "between" | "around";

export interface StudioPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface StudioPins {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
}

export interface StudioBoxLayout {
  position: StudioPositionMode;
  pins?: StudioPins;
  widthMode: StudioSizingMode;
  widthValue?: string;
  heightMode: StudioSizingMode;
  heightValue?: string;
  minWidth?: string;
  maxWidth?: string;
  minHeight?: string;
  maxHeight?: string;
  aspectRatio?: string;
  zIndex?: number;
  overflow?: "visible" | "hidden" | "auto" | "scroll";
}

export interface StudioFrameLayout {
  display: StudioFrameDisplay;
  gap?: number;
  wrap?: boolean;
  padding?: StudioPadding;
  alignItems?: StudioAlignItems;
  justifyContent?: StudioJustifyContent;
  gridColumns?: number;
  gridMinColWidthPx?: number;
}

export interface StudioNodeLayoutPatch {
  position?: StudioPositionMode;
  pins?: StudioPins;
  widthMode?: StudioSizingMode;
  widthValue?: string;
  heightMode?: StudioSizingMode;
  heightValue?: string;
  minWidth?: string;
  maxWidth?: string;
  minHeight?: string;
  maxHeight?: string;
  zIndex?: number;
  overflow?: "visible" | "hidden" | "auto" | "scroll";
  display?: StudioFrameDisplay;
  gap?: number;
  wrap?: boolean;
  padding?: StudioPadding;
  alignItems?: StudioAlignItems;
  justifyContent?: StudioJustifyContent;
  gridColumns?: number;
  hidden?: boolean;
  fontSize?: DesignStyleConfig["fontSize"];
  textAlign?: DesignStyleConfig["textAlign"];
}

export interface StudioResponsiveOverrides {
  tablet?: StudioNodeLayoutPatch;
  mobile?: StudioNodeLayoutPatch;
}

export interface StudioRepeatConfig {
  enabled: boolean;
  /** Store or local array variable name to iterate over (.map) */
  arrayStateName?: string;
  storeName?: string;
  itemAlias?: string;
  emptyFallback?: string;
}

export interface StudioNodeBase {
  id: string;
  name: string;
  label?: string;
  locked?: boolean;
  hidden?: boolean;
  /** Next.js <Link href="..."> destination wrapping this frame/component */
  linkTo?: string;
  /** Repeat this node over a state/store array (.map) */
  repeat?: StudioRepeatConfig;
  layout: StudioBoxLayout;
  responsive?: StudioResponsiveOverrides;
  style?: DesignStyleConfig;
  motionPreset?: MotionPreset;
  visibilityRule?: VisibilityRule;
  stackTier?: StackTier;
  zOrder?: number;
}

export interface StudioFrameNode extends StudioNodeBase {
  nodeType: "frame";
  frameLayout: StudioFrameLayout;
  children: StudioNode[];
  /** Next.js Server vs Client component boundary for this frame */
  renderMode?: "server" | "client";
  /** Optional semantic HTML tag emitted by the compiler */
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
  /** Links back to a PageSection id when migrated/synced from section metadata */
  sectionId?: string;
}

export interface StudioChildrenSlotNode extends StudioNodeBase {
  nodeType: "children-slot";
  /** Optional React Suspense loading fallback text or component label */
  suspenseFallback?: string;
  /** Whether route transitions inside this layout emit template/AnimatePresence support */
  animateRouteTransitions?: boolean;
}

export interface StudioComponentNode extends StudioNodeBase {
  nodeType: "component";
  componentType: ComponentBindingType;
  variant?: string;
  placeholder?: string;
  description?: string;

  // State variable mappings
  valueStateName?: string;
  valueStateId?: string;
  valueSourceType?: "store" | "local";
  valueStoreName?: string;

  // Guard / status state bindings
  disabledStateName?: string;
  disabledStoreName?: string;
  loadingStateName?: string;
  loadingStoreName?: string;

  // Action trigger binding
  triggerEvent?: "click" | "change" | "submit" | "select" | (string & {});
  actionId?: string;
  actionName?: string;

  propMappings?: ComponentPropMappings;
  interactionKind?: InteractionKind;
  overlayConfig?: OverlayComponentConfig;
  expandableConfig?: ExpandableComponentConfig;
  customComponentId?: string;

  /** Next.js Link destination (for componentType === "link" or button links) */
  href?: string;
  /** Image source URL or alt text (for componentType === "image") */
  src?: string;
  alt?: string;
}

export type StudioNode = StudioFrameNode | StudioComponentNode | StudioChildrenSlotNode;
