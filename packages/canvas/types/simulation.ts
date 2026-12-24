import type { JSONValue } from "./canvas-core";
import type { WebPageEventType } from "../graph-rules";
import type { BackendNodeType, BackendNode } from "./nodes";
import type { BackendEdgeType, BackendEdge } from "./edges";
import type { StudioFrameNode } from "./studio";
import type { HookItem } from "./web-app";
import type {
  BindingSlot,
  FrontendActionStepDraft,
  FrontendActionStepType,
  FrontendFieldSource,
  FrontendRequestFieldBinding,
  FrontendTransformBinding,
  NavigationMethod,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
  QueryParamUpdateItem,
} from "@workspace/types";


export type Parameter = {
  id: string;
  name: string;
  type: string;
  required: boolean;
  description?: string;
  defaultValue?: string;
  key?: string;
  value?: string;
  enabled?: boolean;
  enumValues?: string[];
  isArray?: boolean;
  nestedFields?: Parameter[];
};

export type Schema = {
  id: string;
  fields?: Parameter[];
  rawJson?: string;
  mode?: "field_builder" | "raw_json";
  requestBodyMode?: "field_builder" | "raw_json";
};

import type { processingOperationEnum, parameterTypeEnum } from "../schemas/primitives";
import type { z } from "zod";

export type ProcessingOperation = z.infer<typeof processingOperationEnum>;
export type ParameterType = z.infer<typeof parameterTypeEnum>;



// UI Specific Types
export type StateVariableType =
  | "string"
  | "number"
  | "boolean"
  | "array"
  | "object"
  | (string & {});

export interface SectionStateVariable {
  id: string;
  name: string;
  type: StateVariableType;
  defaultValue?: JSONValue;
  description?: string;
}

export type StateRenderComponent =
  | "badge"
  | "card"
  | "button"
  | "switch"
  | "checkbox"
  | "progress"
  | "input"
  | "alert"
  | "alert-title"
  | "alert-description"
  | "alert-action"
  | "avatar"
  | "skeleton"
  | "table"
  | "table-header"
  | "table-body"
  | "table-footer"
  | "table-row"
  | "table-head"
  | "table-cell"
  | "table-caption"
  | "code"
  | "text"
  | "sidebar"
  | "sidebar-group"
  | "sidebar-item"
  | "sidebar-trigger"
  | "topbar"
  | "chat";

export interface SidebarStaticItemParam {
  name: string;
  value: string;
  mode?: "static" | "store_var" | "route_param" | "query_param";
  storeName?: string;
  storeId?: string;
  storeVar?: string;
  sourceParamName?: string;
}

export interface SidebarStaticItemQueryParam {
  id: string;
  key: string;
  value: string;
  mode?: "static" | "store_var" | "route_param" | "query_param";
  storeName?: string;
  storeId?: string;
  storeVar?: string;
  sourceParamName?: string;
}

export interface SidebarSubItem {
  id: string;
  name: string;
  link?: string;
  icon?: string;
}

export interface SidebarStaticItem {
  id: string;
  name: string;
  link?: string;
  icon?: string;
  badge?: string;
  isActive?: boolean;
  itemType?: "link" | "action";
  actionId?: string;
  actionName?: string;
  triggerEvent?: string;
  subItems?: SidebarSubItem[];
  pathParams?: SidebarStaticItemParam[];
  queryParams?: SidebarStaticItemQueryParam[];
}

export interface SidebarGroupActionConfig {
  title?: string;
  icon?: string;
  actionId?: string;
  actionName?: string;
}

export interface SidebarGroupConfig {
  id: string;
  label?: string;
  mode?: "static" | "dynamic";
  items?: SidebarStaticItem[];
  navBinding?: string;
  navStoreId?: string;
  navStoreName?: string;
  action?: SidebarGroupActionConfig;
  labelField?: string;
  labelMode?: "field" | "inline";
  linkPattern?: string;
  linkMode?: "field" | "inline";
  keyField?: string;
  keyMode?: "field" | "inline";
  iconField?: string;
  iconMode?: "field" | "inline";
}

export type TopbarStaticItem = SidebarStaticItem;


export type SeparatorOrientation = "horizontal" | "vertical";

export interface SeparatorComponentProps {
  orientation?: SeparatorOrientation;
  decorative?: boolean;
}

export interface ComponentExtraPropBinding {
  mode: "inline" | "store_var" | "expression";
  value: string;
  storeId?: string;
  storeName?: string;
  inverted?: boolean;
  valueType?: "string" | "boolean" | "number" | "json";
}

export interface ComponentPropMappings {
  // Input
  inputType?: "text" | "number" | "password" | "email" | "tel" | "url" | "date" | "search";
  // Input ReadOnly Flag & Dynamic Binding
  readOnlyMode?: "static" | "state_binding" | "expression";
  readOnly?: boolean;
  readOnlyBinding?: string;
  readOnlyInverted?: boolean;
  readOnlyExpression?: string;
  readOnlyStoreId?: string;
  readOnlyStoreName?: string;

  // Disabled Flag & Dynamic Binding
  disabledMode?: "static" | "state_binding" | "expression";
  disabled?: boolean;
  disabledBinding?: string;
  disabledInverted?: boolean;
  disabledExpression?: string;
  disabledStoreId?: string;
  disabledStoreName?: string;

  valueBinding?: string;
  valueMode?: "store_var" | "inline" | "expression";
  valueStoreId?: string;
  valueStoreName?: string;
  defaultValue?: string | number;

  // Switch & Checkbox state bindings
  checkedBinding?: string;
  checkedStoreId?: string;
  checkedStoreName?: string;
  checkedMode?: "store_var" | "inline" | "expression";

  // Input UX, Label & Placeholder
  hasLabel?: boolean;
  labelBinding?: string;
  labelMode?: "store_var" | "inline" | "expression";
  labelStoreId?: string;
  labelStoreName?: string;
  placeholder?: string;
  placeholderMode?: "store_var" | "inline" | "expression";
  placeholderStoreId?: string;
  placeholderStoreName?: string;

  // Card Value & Progress Value
  cardValueBinding?: string;
  cardValueStoreId?: string;
  cardValueStoreName?: string;
  cardValueMode?: "store_var" | "inline" | "expression";
  progressValueBinding?: string;
  progressValueStoreId?: string;
  progressValueStoreName?: string;
  progressValueMode?: "store_var" | "inline" | "expression";

  // Input onChange & Interactivity
  onChangeMode?: "two_way" | "action" | "custom";
  targetSetterName?: string;
  onChangeActionId?: string;
  customOnChange?: string;

  // Input Debounce Configuration
  debounceUpdate?: boolean;
  debounceMs?: number;
  commitOnEnter?: boolean;
  commitOnBlur?: boolean;

  // Input UX
  clearable?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  maxLength?: number;

  // Card
  cardSize?: "default" | "sm";
  titleBinding?: string;
  titleMode?: "store_var" | "inline" | "expression";
  titleStoreId?: string;
  titleStoreName?: string;
  descriptionBinding?: string;
  descriptionMode?: "store_var" | "inline" | "expression";
  descriptionStoreId?: string;
  descriptionStoreName?: string;

  // Button
  buttonSize?: "default" | "sm" | "lg" | "icon";

  // Icon (standalone & inline brick icons)
  icon?: string;
  iconPosition?: "left" | "right";
  iconSize?: number;
  iconStrokeWidth?: number;

  // Progress
  max?: number;
  showPercent?: boolean;

  // Alert
  alertTitle?: string;
  alertTitleMode?: "store_var" | "inline" | "expression";
  alertTitleStoreId?: string;
  alertTitleStoreName?: string;

  // Avatar
  avatarFallback?: string;
  avatarFallbackMode?: "store_var" | "inline" | "expression";
  avatarFallbackStoreId?: string;
  avatarFallbackStoreName?: string;
  avatarSrc?: string;
  avatarSrcMode?: "store_var" | "inline" | "expression";
  avatarSrcStoreId?: string;
  avatarSrcStoreName?: string;

  // Skeleton
  skeletonWidth?: string;
  skeletonHeight?: string;

  // Separator
  orientation?: SeparatorOrientation;
  decorative?: boolean;

  // Tabs
  value?: string;
  variant?: string;

  // Accordion
  selectionMode?: "single" | "multiple";
  collapsible?: boolean;

  // Select
  selectSize?: "sm" | "default";
  alignItemWithTrigger?: boolean;
  invalid?: boolean;

  // Checkbox & Switch
  defaultChecked?: boolean;
  switchSize?: "sm" | "default";

  // Combobox
  multiple?: boolean;
  autoHighlight?: boolean;
  showClear?: boolean;

  // InputGroup
  addonAlign?: "inline-start" | "inline-end" | "block-start" | "block-end";
  inputGroupButtonSize?: "xs" | "icon-xs" | "sm" | "icon-sm";

  // InputOTP
  otpPattern?: "default" | "digits" | "digits_and_chars";
  slotIndex?: number;

  // Item
  itemSize?: "default" | "sm" | "xs";

  // Attachment
  attachmentState?: "idle" | "uploading" | "processing" | "error" | "done";
  attachmentSize?: "default" | "sm" | "xs";

  // Calendar
  calendarMode?: "single" | "range" | "multiple";
  captionLayout?: "label" | "dropdown" | "dropdown-months" | "dropdown-years";
  showWeekNumber?: boolean;
  showOutsideDays?: boolean;
  buttonVariant?: "ghost" | "outline" | "default" | "secondary";

  // Date Picker
  datePickerVariant?: "button" | "input";
  dateFormat?: "PPP" | "PP" | "P" | "yyyy-MM-dd";

  // Menubar
  inset?: boolean;
  shortcut?: string;

  // Questionnaire
  required?: boolean;
  shortcuts?: boolean;

  // Resizable
  withHandle?: boolean;
  defaultSize?: number;
  minSize?: number;
  maxSize?: number;

  // Sheet
  sheetSide?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;

  // Table
  tableCaption?: string;
  tableFooterLabel?: string;
  tableFooterValue?: string;
  tablePreviewRows?: number;

  // AI Model Selector
  selectedModel?: string;
  reasoningEffort?: "low" | "medium" | "high";

  // Collapsible
  defaultOpen?: boolean;

  // Sidebar
  sidebarTitle?: string;
  sidebarSubtitle?: string;
  sidebarNavMode?: "static" | "dynamic";
  sidebarNavBinding?: string;
  sidebarNavStoreId?: string;
  sidebarNavStoreName?: string;
  sidebarStaticItems?: Array<SidebarStaticItem>;
  sidebarGroups?: Array<SidebarGroupConfig>;
  sidebarCollapsible?: "offcanvas" | "icon" | "none";
  sidebarVariant?: "sidebar" | "floating" | "inset";
  sidebarSide?: "left" | "right";
  sidebarShowTrigger?: boolean;
  sidebarShowRail?: boolean;
  sidebarShowSearch?: boolean;
  sidebarShowBrandHeader?: boolean;
  sidebarGroupLabel?: string;
  sidebarGroupCollapsible?: boolean;
  sidebarItemLink?: string;
  sidebarItemIcon?: string;
  sidebarItemBadge?: string;
  sidebarItemActive?: boolean;

  // Topbar
  topbarTitle?: string;
  topbarNavMode?: "static" | "dynamic";
  topbarNavBinding?: string;
  topbarNavStoreId?: string;
  topbarNavStoreName?: string;
  topbarStaticItems?: Array<SidebarStaticItem>;
  topbarSticky?: boolean;
  showAuthButtons?: boolean;
  signInText?: string;
  signInLink?: string;
  registerText?: string;
  registerLink?: string;

  // Chat (AI Elements)
  chatTitle?: string;
  chatPlaceholder?: string;
  chatAutoScroll?: boolean;
  chatShowScrollButton?: boolean;
  chatEmptyTitle?: string;
  chatEmptyDescription?: string;
  chatShowAvatars?: boolean;
  chatAlignment?: "center" | "left" | "right" | "full" | "floating-right" | "floating-left";
  chatMaxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "full";
  chatHeight?: "sm" | "md" | "lg" | "xl" | "full";
  chatMessagesBinding?: string;
  chatMessagesStoreId?: string;
  chatMessagesStoreName?: string;
  chatInputBinding?: string;
  chatInputStoreId?: string;
  chatInputStoreName?: string;
  chatOnSendActionId?: string;
  chatOnSendActionName?: string;
  chatOnFetchActionId?: string;
  chatOnFetchActionName?: string;
  chatStreamConnectionId?: string;
  chatStreamProtocol?: "SSE" | "WEBSOCKET";
  chatStreamEventName?: string;

  // Reasoning / Trace (AI Elements)
  reasoningStreaming?: boolean;
  reasoningDuration?: string;
  reasoningDefaultOpen?: boolean;
  traceStatus?: "running" | "done" | "error";

  // Overlay default slot seeding flag (prevents re-seeding after user deletes default children)
  _overlayDefaultsSeeded?: boolean;

  // Custom props
  customProps?: Record<string, string>;
  extraProps?: Record<string, ComponentExtraPropBinding>;
}

export interface StateRenderConfig {
  enabled?: boolean;
  component?: StateRenderComponent;
  variant?: "default" | "secondary" | "outline" | "destructive";
  label?: string;
  labelMode?: "static" | "store_var";
  labelStoreId?: string;
  labelStoreName?: string;
  labelStoreVar?: string;
  fallbackText?: string;
  formatter?: "none" | "currency" | "number" | "json" | "date";
  clickAction?: "none" | "trigger_event" | "copy_to_clipboard" | "navigate" | "toggle_state" | "dispatch_store_action";
  targetActionId?: string;
  targetRoute?: string;
  copyToastMessage?: string;
  copySourceMode?: "current" | "store_var" | "static";
  copyStaticValue?: string;
  copyStoreId?: string;
  copyStoreName?: string;
  copyStoreVar?: string;
  targetStoreId?: string;
  targetStoreActionId?: string;
  targetStoreActionName?: string;
  propMappings?: ComponentPropMappings;
}

export interface PageStateObject {
  id: string;
  name: string;
  type: string;
  isArray?: boolean;
  defaultValue?: JSONValue;
  sourceType?: "store" | "hook";
  storeId?: string;
  storeNodeId?: string;
  storeName?: string;
  fieldId?: string;
  storeFieldId?: string;
  hookNodeId?: string;
  hookId?: string;
  hookName?: string;
  hookScope?: "app" | "zone" | "section";
  hookType?: string;
  customTypeId?: string;
  customTypeGroupId?: string;
  description?: string;
  renderConfig?: StateRenderConfig;
  itemEvents?: UIEventItem[];
  itemKeyField?: string;
  itemSchema?: Array<{ name: string; type: string }>;
}

export type ComponentBindingType =
  | "button"
  | "button-group"
  | "input"
  | "input-group"
  | "input-group-input"
  | "input-group-textarea"
  | "input-group-addon"
  | "input-group-button"
  | "input-group-text"
  | "input-otp"
  | "input-otp-group"
  | "input-otp-slot"
  | "input-otp-separator"
  | "textarea"
  | "card"
  | "card-header"
  | "card-title"
  | "card-description"
  | "card-action"
  | "card-content"
  | "card-footer"
  | "badge"
  | "switch"
  | "checkbox"
  | "radio-group"
  | "radio-group-item"
  | "select"
  | "select-trigger"
  | "select-value"
  | "select-content"
  | "select-group"
  | "select-label"
  | "select-item"
  | "select-separator"
  | "combobox"
  | "combobox-input"
  | "combobox-content"
  | "combobox-empty"
  | "combobox-list"
  | "combobox-group"
  | "combobox-label"
  | "combobox-item"
  | "combobox-separator"
  | "slider"
  | "toggle"
  | "toggle-group"
  | "calendar"
  | "date-picker"
  | "field"
  | "progress"
  | "alert"
  | "alert-title"
  | "alert-description"
  | "alert-action"
  | "avatar"
  | "skeleton"
  | "spinner"
  | "kbd"
  | "empty"
  | "separator"
  | "aspect-ratio"
  | "table"
  | "table-header"
  | "table-body"
  | "table-footer"
  | "table-row"
  | "table-head"
  | "table-cell"
  | "table-caption"
  | "form"
  | "tabs"
  | "tabs-list"
  | "tabs-trigger"
  | "tabs-content"
  | "accordion"
  | "accordion-item"
  | "accordion-trigger"
  | "accordion-content"
  | "collapsible"
  | "collapsible-trigger"
  | "collapsible-content"
  | "scroll-area"
  | "item"
  | "item-group"
  | "item-separator"
  | "item-media"
  | "item-content"
  | "item-title"
  | "item-description"
  | "item-actions"
  | "item-header"
  | "item-footer"
  | "attachment"
  | "attachment-group"
  | "attachment-media"
  | "attachment-content"
  | "attachment-title"
  | "attachment-description"
  | "attachment-actions"
  | "attachment-action"
  | "attachment-trigger"
  | "dialog"
  | "alert-dialog"
  | "sheet"
  | "drawer"
  | "popover"
  | "popover-trigger"
  | "popover-content"
  | "popover-header"
  | "popover-title"
  | "popover-description"
  | "overlay-header"
  | "overlay-title"
  | "overlay-description"
  | "hover-card"
  | "menubar"
  | "menubar-menu"
  | "menubar-trigger"
  | "menubar-content"
  | "menubar-group"
  | "menubar-label"
  | "menubar-item"
  | "menubar-checkbox-item"
  | "menubar-radio-group"
  | "menubar-radio-item"
  | "menubar-separator"
  | "menubar-shortcut"
  | "menubar-sub"
  | "menubar-sub-trigger"
  | "menubar-sub-content"
  | "questionnaire"
  | "questionnaire-progress"
  | "questionnaire-item"
  | "questionnaire-title"
  | "questionnaire-description"
  | "questionnaire-choices"
  | "questionnaire-choice"
  | "questionnaire-input"
  | "questionnaire-error"
  | "questionnaire-actions"
  | "questionnaire-previous"
  | "questionnaire-skip"
  | "questionnaire-next"
  | "questionnaire-submit"
  | "resizable-panel-group"
  | "resizable-panel"
  | "resizable-handle"
  | "chat-header"
  | "message-scroller"
  | "chat-message"
  | "chat-input"
  | "model-selector"
  | "reasoning"
  | "trace-collapsible"
  | "trace-line"
  | "trace-icon"
  | "trace-title"
  | "trace-description"
  | "trace-content"
  | "tooltip"
  | "dropdown-menu"
  | "breadcrumb"
  | "pagination"
  | "sidebar"
  | "sidebar-group"
  | "sidebar-item"
  | "sidebar-trigger"
  | "topbar"
  | "chat"
  | "text"
  | "div"
  | "container"
  | "frame"
  | "stack-v"
  | "stack-h"
  | "children-slot"
  | "link"
  | "image"
  | "icon"
  | "custom"
  | (string & {});

export type StackTier = "flow" | "elevated" | "sticky" | "overlay" | "toast";

export type InteractionKind = "flow" | "expandable" | "overlay" | "conditional";

export interface GridPlacement {
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
  mobile?: {
    mode: "auto-stack" | "custom";
    colStart?: number;
    colSpan?: number;
    rowStart?: number;
    rowSpan?: number;
  };
  tablet?: {
    mode: "inherit" | "custom";
    colStart?: number;
    colSpan?: number;
    rowStart?: number;
    rowSpan?: number;
  };
  alignSelf?: "start" | "center" | "end" | "stretch";
  justifySelf?: "start" | "center" | "end" | "stretch";
}

export interface ContainerLayoutConfig {
  mode: "stack" | "row" | "grid";
  gap?: number;
  columns?: number;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "between";
}

export type BorderRadiusPreset = "none" | "sm" | "md" | "lg" | "xl" | "full";

export interface DesignStyleConfig {
  background?: string;
  textColor?: string;
  borderColor?: string;
  borderWidth?: "0" | "1" | "2" | "4";
  borderRadius?: BorderRadiusPreset | (string & {});
  shadow?: "none" | "sm" | "md" | "lg";
  padding?: string;
  fontSize?: "xs" | "sm" | "base" | "lg" | "xl" | "2xl" | "3xl";
  fontWeight?: "normal" | "medium" | "semibold" | "bold";
  fontStyle?: "normal" | "italic";
  textDecoration?: "none" | "underline" | "line-through";
  textAlign?: "left" | "center" | "right";
  opacity?: number;
  customClassName?: string;
  containerLayout?: ContainerLayoutConfig;
}

export interface VisibilityRule {
  mode: "always" | "state_truthy" | "state_falsy" | "equals" | "not_equals" | "expression";
  stateName?: string;
  storeName?: string;
  compareValue?: string;
  expression?: string;
  /** Studio-only preview visibility toggle; does not affect compiled runtime code */
  studioHidden?: boolean;
}

export interface MotionPreset {
  preset:
    | "none"
    | "fade"
    | "slide-up"
    | "slide-down"
    | "slide-left"
    | "slide-right"
    | "scale"
    | "hover-lift"
    | "spring";
  durationMs?: number;
  delayMs?: number;
  hoverScale?: number;
  tapScale?: number;
  animatePresence?: boolean;
}

export interface OverlayComponentConfig {
  triggerLabel?: string;
  title?: string;
  description?: string;
  side?: "top" | "right" | "bottom" | "left";
  size?: "sm" | "md" | "lg" | "xl";
}

export interface ExpandableItemConfig {
  id: string;
  label: string;
  content?: string;
  elements?: ComponentElementBinding[];
}

export interface ExpandableComponentConfig {
  defaultExpanded?: boolean;
  defaultActiveTabId?: string;
  items?: ExpandableItemConfig[];
}

export interface SectionGridConfig {
  columns?: 12 | 24;
  rowUnitPx?: number;
  gapPx?: number;
  minRows?: number;
  maxWidth?: "full" | "7xl" | "5xl" | "3xl" | "md";
  paddingX?: number;
  paddingY?: number;
  background?: string;
  allowOverlap?: boolean;
}

export interface ComponentElementBinding {
  id: string;
  name: string;
  elementType: ComponentBindingType;
  label?: string;
  placeholder?: string;
  variant?: string;
  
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

  description?: string;
  propMappings?: ComponentPropMappings;

  // Webpage Studio design metadata
  grid?: GridPlacement;
  style?: DesignStyleConfig;
  stackTier?: StackTier;
  zOrder?: number;
  interactionKind?: InteractionKind;
  visibilityRule?: VisibilityRule;
  motionPreset?: MotionPreset;
  locked?: boolean;
  customComponentId?: string;
}

export interface SectionComponentBinding {
  id: string;
  name: string;
  componentType: ComponentBindingType;
  label?: string;
  variant?: string;
  
  // Multiple Shadcn UI elements within this component (e.g. 2 inputs and a button)
  elements?: ComponentElementBinding[];
  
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

  description?: string;
  propMappings?: ComponentPropMappings;

  // Webpage Studio Lego grid, style, layer & interaction metadata
  grid?: GridPlacement;
  style?: DesignStyleConfig;
  stackTier?: StackTier;
  zOrder?: number;
  interactionKind?: InteractionKind;
  visibilityRule?: VisibilityRule;
  motionPreset?: MotionPreset;
  overlayConfig?: OverlayComponentConfig;
  expandableConfig?: ExpandableComponentConfig;
  locked?: boolean;
  customComponentId?: string;
}

export interface SectionHookRef {
  hookNodeId: string;
  hookId: string;
  hookName?: string;
  hookType?: string;
  hookScope?: "app" | "zone";
}

export type PageSection = {
  id: string;
  name: string;
  renderMode?: "server" | "client";
  loadStrategy?: "eager" | "dynamic" | "dynamic-no-ssr";
  actions: UIEventItem[];
  states?: SectionStateVariable[];
  stateObjects?: PageStateObject[];
  /** Shared App/Zone HookNode items explicitly included in this section/component. */
  hookRefs?: SectionHookRef[];
  /** Section-scoped React-specific hooks (useMemo, useCallback, useRef, useReducer, etc.). Edited in Section Config sidebar. */
  localHooks?: HookItem[];
  componentBindings?: SectionComponentBinding[];
  description?: string;
  uiPrompt?: string;
  libraries?: string[];
  images?: string[];
  primaryImageUrl?: string;
  /** Lego grid configuration for this section in the Webpage Editing Studio */
  gridConfig?: SectionGridConfig;
  /** Recursive Framer-style Frame/Auto-Layout tree for this section */
  rootFrame?: StudioFrameNode;
  /** Studio schema version (2 = recursive Frame/Auto-Layout tree) */
  studioSchemaVersion?: 1 | 2;
  /** When true, compiler generates separate Controller (.ts), UI (.tsx), and CSS (.module.css) files */
  separateUiAndCode?: boolean;
};

export type StoreActionType =
  | "set"
  | "append"
  | "prepend"
  | "pop"
  | "remove"
  | "toggle"
  | "increment"
  | "decrement"
  | "update"
  | "reset"
  | "populate"
  | "custom"
  | "mutate"
  | "stream";

export interface StoreActionBinding {
  id?: string;
  storeNodeId?: string;
  storeName?: string;
  actionId?: string;
  actionName?: string;
  actionType?: StoreActionType;
  targetFieldId?: string;
  targetFieldName?: string;
  targetFieldType?: string;
  updateSource?: "response" | "response_property" | "payload" | "direct" | "static" | "full_message" | "nested_property";
  valuePath?: string;
  customValue?: string;
  parameterMappings?: Record<string, string>;
}

export type {
  BindingSlot,
  FrontendActionStepDraft,
  FrontendActionStepType,
  FrontendFieldSource,
  FrontendRequestFieldBinding,
  FrontendTransformBinding,
  NavigationMethod,
  NavigationPathParamBinding,
  NavigationQueryParamBinding,
  QueryParamUpdateItem,
};

export interface EffectVariableMapping {
  id: string;
  source: "section_state" | "store" | "param" | "custom";
  variableName: string;
  displayName?: string;
  varType?: string;
  sectionId?: string;
  sectionName?: string;
  storeId?: string;
  storeName?: string;
  paramKey?: string;
}

export interface EffectConfig {
  dependencies?: string[];
  variableMappings?: EffectVariableMapping[];
  debounceMs?: number;
}

export interface EventTimingConfig {
  mode: "none" | "debounce" | "throttle";
  delayMs: number;
}

export interface EventHandlerModifiers {
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  exact?: boolean;
}

export interface EventHandlerConfig {
  preventDefault?: boolean;
  stopPropagation?: boolean;
  stopImmediatePropagation?: boolean;
  capture?: boolean;
  passive?: boolean;
  once?: boolean;
  onlySelf?: boolean;
  primaryButtonOnly?: boolean;
  ignoreWhilePending?: boolean;
  ignoreComposing?: boolean;
  keyFilter?: string[];
  modifiers?: EventHandlerModifiers;
  defaultTargetRef?: "currentTarget" | "target" | "event";
}

export interface MountConfig {
  strategy?: "client" | "ssr";
  cacheMode?: "no-store" | "force-cache" | "revalidate";
  revalidateSeconds?: number;
}

export type UIEventItem = {
  id: string;
  name: string;
  event?: WebPageEventType | (string & {});
  url?: string;
  method?: string;
  schema?: string;
  headers?: Parameter[];
  pathParams?: Parameter[];
  queryParams?: Parameter[];
  requestBody?: Schema;
  requestBodyMode?: "field_builder" | "raw_json";
  navigationType?: "link" | "router";
  navigationCondition?: "direct" | "on_success" | "on_condition" | "on_error";
  targetRoute?: string;
  targetPageId?: string;
  conditionCode?: string;
  testCases?: SimulationTestCase[];
  // AI context
  description?: string;
  uiPrompt?: string;
  libraries?: string[];
  renderMode?: "server" | "client";
  // State Store action binding
  storeActionBinding?: StoreActionBinding;
  storeActionBindings?: StoreActionBinding[];
  // Storage operation binding (when linked to storage_operation_ref)
  storageOperationBinding?: {
    storageNodeId?: string;
    bucketId?: string;
    operationName?: string;
    refNodeId?: string;
    endpointId?: string;
    serviceNodeId?: string;
  };
  storageNodeId?: string;
  uploadBucketId?: string;
  uploadMaxFileSizeMb?: number;
  uploadAcceptedMimeTypes?: string;
  actionType?: string;
  eventType?: string;
  // Sequential multi-step flow configuration
  actionSteps?: FrontendActionStepDraft[];
  pathParamBindings?: NavigationPathParamBinding[];
  queryParamBindings?: NavigationQueryParamBinding[];
  // SSE config (when event === "sse")
  sseConfig?: {
    reconnectStrategy?: "none" | "exponential" | "linear";
    maxRetries?: number;
    retryDelay?: number;
    eventTypes?: string[];
    withCredentials?: boolean;
    authMode?: "header" | "query" | "cookie" | "none";
  };
  // WebSocket config (when event === "websocket")
  wsConfig?: {
    protocol?: "json" | "binary" | "text";
    reconnectOnDisconnect?: boolean;
    heartbeatInterval?: number;
    authMode?: "query-param" | "header" | "first-message" | "none";
    messageHandlers?: { name: string; description: string }[];
  };
  // WebRTC config (when event === "webrtc")
  webRtcConfig?: {
    signalingServer?: string;
    iceServers?: {
      urls: string;
      username?: string;
      credential?: string;
    }[];
    mediaConstraints?: { audio: boolean; video: boolean };
    hasDataChannel?: boolean;
    role?: "initiator" | "responder" | "both";
    description?: string;
  };
  // Polling config (when event === "polling")
  pollingConfig?: {
    intervalMs?: number;
    stopOnError?: boolean;
    maxRounds?: number;
  };
  // Lifecycle & Effect configs
  mountConfig?: MountConfig;
  intervalConfig?: {
    intervalMs: number;
    runImmediately?: boolean;
  };
  paramChangeConfig?: {
    watchPathParams?: string[];
    watchQueryParams?: string[];
  };
  effectConfig?: EffectConfig;
  timingConfig?: EventTimingConfig;
  eventHandlerConfig?: EventHandlerConfig;
  unmountConfig?: {
    scope?: "page" | "section";
    keepalive?: boolean;
    resetStoreNodeIds?: string[];
    triggerEndpointId?: string;
  };
};

/** A global simulation scenario. */
export type SimulationTestCase = {
  id: string;
  name: string;
  targetNodeId: string;
  targetEventId?: string;
  isAutoGenerated?: boolean;
  category?: "auto" | "manual";
  /** Incoming route/edge that invokes a LangGraph node. */
  targetRouteId?: string;
  /** Initial values for LangGraph state channels before the graph starts. */
  initialState?: Record<string, JSONValue>;
  /** Explicit branch choice for each router step, keyed by router step id. */
  routerChoices?: Record<string, string>;
  /** Expected final LangGraph state values. */
  expectedState?: Record<string, JSONValue>;
  request?: {
    headers?: Record<string, string>;
    params?: Record<string, string>;
    body?: JSONValue;
  };
  expectedStatus?: number;
  expectedBody?: JSONValue;
  enabled?: boolean;
  mocks?: Record<string, { returnData?: JSONValue; status?: number }>;
  expectedPath?: string[];
};

export interface TestCaseItem {
  id?: string;
  testCaseId?: string;
  name?: string;
  targetNodeId?: string;
  nodeId?: string;
  targetEventId?: string;
  request?: {
    headers?: Record<string, string>;
    params?: Record<string, string>;
    body?: JSONValue;
  };
  expectedStatus?: number;
  expectedBody?: JSONValue;
}

// --- AI Adapter Types ---

export type CanvasOperation =
  | {
      op: "add_node";
      type: BackendNodeType;
      label: string;
      position?: { x: number; y: number };
      data?: Partial<BackendNode["data"]>;
    }
  | { op: "update_node"; id: string; changes: Partial<BackendNode> }
  | { op: "delete_node"; id: string }
  | {
      op: "add_edge";
      source: string;
      target: string;
      type: BackendEdgeType;
      data?: Partial<BackendEdge["data"]>;
    }
  | { op: "update_edge"; id: string; changes: Partial<BackendEdge> }
  | { op: "delete_edge"; id: string }
  | { op: "run_auto_layout" }
  | {
      op: "add_shape";
      type: string;
      x: number;
      y: number;
      props: Record<string, string | number | boolean | null>;
    }
  | {
      op: "update_shape";
      id: string;
      props: Record<string, string | number | boolean | null>;
    }
  | { op: "delete_shape"; id: string };

export interface CanvasAdapter<TDoc> {
  getState: () => TDoc;
  applyOperations: (ops: CanvasOperation[]) => void;
  serialize: () => string; // For AI context
}

// --- Input Types (for AI tools & Store operations) ---

export interface ParameterInputType {
  id?: string;
  name: string;
  type: string;
  required: boolean;
  description?: string;
  defaultValue?: string;
  key?: string;
  value?: string;
}

export interface PublishedEventInputType {
  id?: string;
  name: string;
  kind?: string;
  schema?: string;
  targetNodeId?: string;
  targetResourceId?: string;
}

export interface ConsumedEventInputType {
  id?: string;
  name: string;
  kind?: string;
  schema?: string;
  handlerLogic?: string;
  targetNodeId?: string;
  targetResourceId?: string;
}

export interface EndpointInputType {
  id?: string;
  name: string;
  type: string;
  headers?: ParameterInputType[];
  pathParams?: ParameterInputType[];
  queryParams?: ParameterInputType[];
  requestBody?: { fields: ParameterInputType[]; rawJson?: string };
  responseBody?: { fields: ParameterInputType[]; rawJson?: string };
  simulationOutput?: JSONValue;
  processingSteps?: {
    id?: string;
    text: string;
    operation?: string;
    config?: Record<string, string | number | boolean | null>;
  }[];
  output?: string;
  businessLogic?: string;
  summary?: string;
  requiredRoles?: string[];
  requiredScopes?: string[];
  audience?: string;
  databaseNodeIds?: string[];
  databaseNodeId?: string;
  publishedEvents?: PublishedEventInputType[];
  requestBodyMode?: "field_builder" | "raw_json";
  responseMode?: "field_builder" | "raw_json" | "custom_expression" | "schema_builder" | "inferred";
  responseExpression?: string;
  requireAuth?: boolean;
  code?: string;
  /** Ordered pipeline steps — explicit field-level bindings per argument */
  pipelineSteps?: EndpointPipelineStepInput[];
}

import type { PipelineStepDraft } from "./pipeline";

export type EndpointPipelineStepInput = PipelineStepDraft;

