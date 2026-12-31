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

export type StudioSizingMode = "fill" | "hug" | "fixed" | "relative" | "viewport";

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
  /** Key expression for React reconciliation: undefined/"$index" (index), "$item" (primitive item), or dot field path (e.g. "id") */
  keyField?: string;
  emptyFallback?: string;
}

export type StudioBindingSource =
  | {
      kind: "static";
      value: string | number | boolean | string[];
    }
  | {
      kind: "state";
      stateName: string;
      storeName?: string;
      sourceType?: "local" | "store";
      fieldPath?: string;
    }
  | {
      kind: "loopItem";
      itemAlias: string;
      fieldPath?: string;
      useIndex?: boolean;
    }
  | {
      kind: "route";
      source: "param" | "query";
      key: string;
    }
  | {
      kind: "expression";
      expr: string;
    };

export interface StudioCollectionOption {
  id: string;
  label: string;
  value: string;
  href?: string;
  disabled?: boolean;
}

export interface StudioTableColumnConfig {
  id: string;
  header: string;
  accessorPath: string;
  cellKind: "text" | "badge" | "avatar" | "link" | "button";
  actionId?: string;
  actionName?: string;
}

export interface StudioCollectionConfig {
  optionsMode?: "static" | "dynamic";
  options?: StudioCollectionOption[];
  itemsBinding?: StudioBindingSource;
  labelField?: string;
  valueField?: string;
  hrefField?: string;
  columns?: StudioTableColumnConfig[];
  emptyText?: string;
}

export interface StudioEventBinding {
  event: "click" | "change" | "submit" | "select" | "rowClick" | "openChange" | (string & {});
  targetKind: "action" | "setter" | "navigate" | "overlay";
  actionId?: string;
  actionName?: string;
  setterStateName?: string;
  setterStoreName?: string;
  navigateTo?: string;
  overlayNodeId?: string;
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
  /** Custom data-* attributes emitted on the rendered element (useful for parent event delegation) */
  dataset?: Record<string, string>;
}

export interface StudioFrameNode extends StudioNodeBase {
  nodeType: "frame";
  frameLayout: StudioFrameLayout;
  children: StudioNode[];
  /** Multi-event bindings (e.g. delegated click on a parent container) */
  eventBindings?: Record<string, StudioEventBinding>;
  /** Next.js Server vs Client component boundary for this frame */
  renderMode?: "server" | "client";
  /** Optional semantic HTML tag emitted by the compiler */
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
  /** Links back to a PageSection id when migrated/synced from section metadata */
  sectionId?: string;
  /** True when created by grouping/wrapping elements so canvas clicks select the group first */
  isGroup?: boolean;
  /** Optional slot key when this frame is a named component slot (e.g. "header", "content", "footer") */
  slotKey?: string;
}

export interface StudioChildrenSlotNode extends StudioNodeBase {
  nodeType: "children-slot";
  /** Optional React Suspense loading fallback text or component label */
  suspenseFallback?: string;
  /** Whether route transitions inside this layout emit template/AnimatePresence support */
  animateRouteTransitions?: boolean;
  frameLayout?: StudioFrameLayout;
  renderMode?: "server" | "client";
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
}

export interface StudioComponentNode extends StudioNodeBase {
  nodeType: "component";
  componentType: ComponentBindingType;
  variant?: string;
  placeholder?: string;
  description?: string;
  frameLayout?: StudioFrameLayout;
  renderMode?: "server" | "client";
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";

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
  /** Unified schema-driven bindings for content, controlled inputs, and guards */
  bindings?: Record<string, StudioBindingSource>;
  /** Options / columns configuration for Select, RadioGroup, Combobox, Table, Breadcrumb, etc. */
  collectionConfig?: StudioCollectionConfig;
  /** Nested Framer child trees for composite Shadcn components (Card, Tabs, Accordion, Dialog, Sheet, etc.) */
  slots?: Record<string, StudioFrameNode>;
  /** Multi-event bindings (click, change, submit, select, rowClick, openChange) */
  eventBindings?: Record<string, StudioEventBinding>;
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

export interface StudioNodeRecordBase {
  pageNodeId: string;
  nodeId: string;
  parentId?: string;
  slotKey?: string;
  order: number;
  childrenIds?: string[];
  name: string;
  label?: string;
  locked?: boolean;
  hidden?: boolean;
  linkTo?: string;
  repeat?: StudioRepeatConfig;
  layout: StudioBoxLayout;
  responsive?: StudioResponsiveOverrides;
  style?: DesignStyleConfig;
  motionPreset?: MotionPreset;
  visibilityRule?: VisibilityRule;
  stackTier?: StackTier;
  zOrder?: number;
  dataset?: Record<string, string>;
}

export interface StudioFrameRecord extends StudioNodeRecordBase {
  nodeType: "frame";
  frameLayout: StudioFrameLayout;
  eventBindings?: Record<string, StudioEventBinding>;
  renderMode?: "server" | "client";
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
  sectionId?: string;
}

export interface StudioChildrenSlotRecord extends StudioNodeRecordBase {
  nodeType: "children-slot";
  suspenseFallback?: string;
  animateRouteTransitions?: boolean;
  frameLayout?: StudioFrameLayout;
  renderMode?: "server" | "client";
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
}

export interface StudioComponentRecord extends StudioNodeRecordBase {
  nodeType: "component";
  componentType: ComponentBindingType;
  variant?: string;
  placeholder?: string;
  description?: string;
  frameLayout?: StudioFrameLayout;
  renderMode?: "server" | "client";
  htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav";
  valueStateName?: string;
  valueStateId?: string;
  valueSourceType?: "store" | "local";
  valueStoreName?: string;
  disabledStateName?: string;
  disabledStoreName?: string;
  loadingStateName?: string;
  loadingStoreName?: string;
  triggerEvent?: "click" | "change" | "submit" | "select" | (string & {});
  actionId?: string;
  actionName?: string;
  propMappings?: ComponentPropMappings;
  bindings?: Record<string, StudioBindingSource>;
  collectionConfig?: StudioCollectionConfig;
  eventBindings?: Record<string, StudioEventBinding>;
  interactionKind?: InteractionKind;
  overlayConfig?: OverlayComponentConfig;
  expandableConfig?: ExpandableComponentConfig;
  customComponentId?: string;
  href?: string;
  src?: string;
  alt?: string;
}

export type StudioNodeRecord =
  | StudioFrameRecord
  | StudioComponentRecord
  | StudioChildrenSlotRecord;
