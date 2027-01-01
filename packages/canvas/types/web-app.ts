import type {
  UIEventItem,
  PageSection,
  Parameter,
  Schema,
  StateVariableType,
  PageStateObject,
  StoreActionType,
  StoreActionBinding,
  StateRenderComponent,
  SectionComponentBinding,
  ComponentElementBinding,
  ComponentBindingType,
  FrontendActionStepDraft,
  FrontendRequestFieldBinding,
  GridPlacement,
  DesignStyleConfig,
  StackTier,
  InteractionKind,
  VisibilityRule,
  MotionPreset,
  OverlayComponentConfig,
  ExpandableComponentConfig,
  SectionGridConfig,
  ContainerLayoutConfig,
} from "./simulation";
import type { WebAppZone, ProtectionRule, PaymentsPlanConfig } from "./auth";
import type { ClientDeliveryProtocol } from "./messaging";
import type { RealtimeProtocol, JsonValue } from "./realtime";
import type { NodeDependencyItem, ReducerTypeImport, TransformerPackageImport } from "./services";
import type { CustomTypeItem } from "./custom-types";
import type { PipelineStep } from "./pipeline";
import type { SocketIoStepConfig } from "../schemas";

export type {
  StoreActionType,
  StoreActionBinding,
  SectionComponentBinding,
  ComponentElementBinding,
  ComponentBindingType,
  GridPlacement,
  DesignStyleConfig,
  StackTier,
  InteractionKind,
  VisibilityRule,
  MotionPreset,
  OverlayComponentConfig,
  ExpandableComponentConfig,
  SectionGridConfig,
  ContainerLayoutConfig,
};

export interface ThemeModeTokens {
  background?: string;
  foreground?: string;
  card?: string;
  cardForeground?: string;
  popover?: string;
  popoverForeground?: string;
  primary?: string;
  primaryForeground?: string;
  secondary?: string;
  secondaryForeground?: string;
  muted?: string;
  mutedForeground?: string;
  accent?: string;
  accentForeground?: string;
  destructive?: string;
  destructiveForeground?: string;
  border?: string;
  input?: string;
  ring?: string;
  sidebar?: string;
  sidebarForeground?: string;
  sidebarPrimary?: string;
  sidebarPrimaryForeground?: string;
  sidebarAccent?: string;
  sidebarAccentForeground?: string;
  sidebarBorder?: string;
  sidebarRing?: string;
}

export interface ThemeDesignTokens {
  presetId?: string;
  primaryColor?: string;
  primaryForeground?: string;
  backgroundColor?: string;
  cardColor?: string;
  borderColor?: string;
  radiusRem?: number;
  fontSans?: string;
  fontMono?: string;
  darkModeDefault?: boolean;
  light?: ThemeModeTokens;
  dark?: ThemeModeTokens;
}

export interface CustomStudioComponentProp {
  name: string;
  type: "string" | "number" | "boolean" | "action";
  defaultValue?: string;
}

export interface CustomStudioComponent {
  id: string;
  name: string;
  description?: string;
  mode: "prefab" | "code";
  defaultGrid: Pick<GridPlacement, "colSpan" | "rowSpan">;
  minCols?: number;
  minRows?: number;
  /** When mode === "prefab", reusable child bindings inside this custom Lego block */
  elements?: ComponentElementBinding[];
  style?: DesignStyleConfig;
  /** When mode === "code", custom TSX + optional CSS module */
  tsxCode?: string;
  cssCode?: string;
  propsSchema?: CustomStudioComponentProp[];
  createdAt?: number;
  updatedAt?: number;
}

export type SectionIconName =
  | "layout-grid"
  | "table"
  | "form-input"
  | "message-square"
  | "bar-chart-3"
  | "box"
  | "sparkles"
  | "package";

export interface SectionPreset {
  id?: string;
  label: string;
  iconName?: SectionIconName;
  desc: string;
  renderMode: "server" | "client";
  loadStrategy: "eager" | "dynamic" | "dynamic-no-ssr";
  libraries: string[];
  defaultActions: {
    name: string;
    event: string;
    description?: string;
    requestBody?: Schema;
    requestBodyMode?: "field_builder" | "raw_json";
    queryParams?: Parameter[];
  }[];
  defaultDesc: string;
  defaultUiPrompt: string;
}

export interface CategorizedLibrary {
  category: string;
  iconName?: SectionIconName;
  libs: string[];
}

export interface PresetTriggerOption {
  value: string;
  label: string;
  defaultRoute: string;
}

/**
 * A real-time connection that a WebPageNode listens on.
 * Connections can be manually declared OR derived from an `sse` / `websocket_emit` / `webrtc_emit` / `webhook_push` pipeline step.
 */
export interface RealtimeConnection {
  id: string;
  protocol: RealtimeProtocol;
  /** SSE event name or WebSocket message type to listen for (e.g. "order.updated") */
  eventName?: string;
  /** WebSocket / WebRTC broadcast room or signaling channel key */
  room?: string;
  /** WebRTC media streaming mode (computed / legacy compatibility) */
  mediaMode?: "data" | "audio" | "video" | "audio-video";
  /** WebRTC granular media & data capabilities */
  enableDataChannel?: boolean;
  enableAudio?: boolean; // legacy alias for enableMic
  enableMic?: boolean;
  enableSpeaker?: boolean;
  enableVideo?: boolean; // legacy alias for enableCamera
  enableCamera?: boolean;
  enableScreenShare?: boolean;
  enableRemoteVideo?: boolean;
  /** WebRTC peer role (defaults to "peer") */
  peerRole?: "peer" | "initiator" | "responder";
  /** Optional custom STUN/TURN server URL for WebRTC */
  iceServerUrl?: string;
  /** Polling interval in ms (for POLLING protocol) */
  pollingIntervalMs?: number;
  /** Stream URL override (SSE/WebSocket/WebRTC) */
  streamUrl?: string;
  /** Human-readable description */
  description?: string;
  /**
   * Derived fields — set automatically by realtime delivery pipeline steps.
   * These are read-only in the UI; deleting the step clears them.
   */
  sourceServiceNodeId?: string;
  sourceServiceLabel?: string;
  sourceServiceName?: string;
  sourceServicePort?: string;
  sourceEventId?: string;
  sourceItemName?: string;
  sourceItemType?: "endpoint" | "event";
  sourceStepName?: string;
  sourceStepType?: string;
  sourceStepIndex?: number;
  /** State Store binding to update when realtime messages arrive */
  storeActionBinding?: StoreActionBinding;
  storeActionBindings?: StoreActionBinding[];
  /** Parameter and auth mappings to establish subscription */
  subscriptionBindings?: FrontendRequestFieldBinding[];
  /** Dynamic route path parameter mappings (e.g. { id: "params.id" }) */
  pathParamBindings?: Record<string, string>;
  /** Dynamic route query parameter mappings (e.g. { tab: "query.tab" }) */
  queryParamBindings?: Record<string, string>;
  /** Action flow steps to execute when realtime message arrives */
  actionSteps?: FrontendActionStepDraft[];
  /** Optional linked transformer ID for handling incoming realtime events */
  transformerId?: string;
  /** Whether this connection is pushed by a LangGraph agent */
  isLangGraph?: boolean;
  /** Active stream modes configured in LangGraph invoke step (messages, updates, values, custom) */
  langGraphStreamModes?: string[];
  /** Streamed state channels */
  langGraphStreamingFields?: string[];
  /** Whether reasoning tokens are included in the stream */
  langGraphStreamIncludeReasoning?: boolean;
  /** Linked LangGraph agent node ID */
  langGraphTargetNodeId?: string;
  /** Socket.IO v4 configuration derived from a websocket_emit step */
  socketIo?: SocketIoStepConfig;
  /** Linked WebSocketNode ID */
  websocketNodeId?: string;
  /** Linked emitter ID on the WebSocketNode */
  websocketEmitterId?: string;
  /** Linked WebRtcNode ID */
  webrtcNodeId?: string;
  /** Linked emitter/channel ID on the WebRtcNode */
  webrtcEmitterId?: string;
}

/**
 * A mapped WebSocketNode client listener on a WebPageNode.
 */
export interface WebPageWebSocketListener {
  id: string;
  /** Linked decoupled WebSocketNode ID */
  websocketNodeId?: string;
  /** Linked client listener ID on that WebSocketNode (data.clientListeners[]) */
  websocketListenerId?: string;
  /** Cached listener event name for display & compiler fallback */
  eventName?: string;
  /** Optional human-readable description */
  description?: string;
}

/**
 * A mapped WebRtcNode client listener on a WebPageNode.
 */
export interface WebPageWebRtcListener {
  id: string;
  /** Linked decoupled WebRtcNode ID */
  webrtcNodeId?: string;
  /** Linked client listener ID on that WebRtcNode (data.rtcClientListeners[]) */
  webrtcListenerId?: string;
  /** Cached listener event name for display & compiler fallback */
  eventName?: string;
  /** Optional human-readable description */
  description?: string;
}

export interface GlobalStoreField {
  id: string;
  name: string;
  type: StateVariableType;
  isArray?: boolean;
  required?: boolean;
  defaultValue?: JsonValue;
  description?: string;
  suggestedComponent?: StateRenderComponent;
  actionId?: string;
  actionType?: StoreActionType | "none";
  reducer?: string;
  customReducerCode?: string;
  packageImports?: TransformerPackageImport[];
  typeImports?: ReducerTypeImport[];
  reducerActions?: string[];
  reducerInputFields?: Array<{ name: string; type: string; required?: boolean }>;
  actions?: string[];
  customTypeId?: string;
  customTypeGroupId?: string;
}

export interface GlobalStoreAction {
  id: string;
  name: string;
  targetFieldId?: string;
  targetFieldName?: string;
  actionType: StoreActionType;
  code?: string;
  parameters?: Parameter[];
  connectedEndpointId?: string;
  responseMappingMode?: "replace" | "merge" | "custom";
  description?: string;
  prompt?: string;
  defaultManipulatorType?:
    | "populate"
    | "reset"
    | "setter"
    | "mutate"
    | "append"
    | "pop"
    | "prepend"
    | "remove"
    | "update"
    | "stream"
    | "increment"
    | "decrement"
    | "toggle";
}

export interface StateStoreTestCase {
  id: string;
  name: string;
  manipulatorName: string;
  payload?: JsonValue;
  expectedField?: string;
  expectedValue?: JsonValue;
  status?: "passed" | "failed" | "idle";
  lastRunAt?: string;
  error?: string;
}

export interface GlobalStoreDefinition {
  id: string;
  name: string;
  description?: string;
  fields: GlobalStoreField[];
  actions?: GlobalStoreAction[];
  testCases?: StateStoreTestCase[];
  storage?: "memory" | "localStorage" | "sessionStorage";
  scope?: "global" | "local";
  targetPageId?: string;
  disabledDefaultManipulators?: string[];
  deletedDefaultManipulators?: string[];
  customTypes?: CustomTypeItem[];
}

/** WebApp node fields (canvas type). */
export interface CanvasWebAppNodeData {
  appSlug?: string;
  framework?: string;
  port?: string | number;
  skipDefaultPages?: boolean;
  routes?: Array<{
    id: string;
    name: string;
    path: string;
    accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated";
    allowedRoles?: string[];
    requiredPlans?: string[];
    allowedOrgRoles?: string[];
    redirectTo?: string;
    isAuthPage?: boolean;
    events?: UIEventItem[];
  }>;
  zones?: WebAppZone[];
  authMode?: "none" | "connected_auth_node" | "custom_jwt" | "better_auth";
  authNodeId?: string;
  paymentsNodeId?: string;
  emailNodeId?: string;
  defaultLoginRoute?: string;
  corsOrigins?: string;
  showNav?: boolean;
  customDependencies?: NodeDependencyItem[];
  envVars?: Array<{ id: string; name: string; description?: string }>;
  globalStores?: GlobalStoreDefinition[];
  expandedZones?: string[];
  expandedStoreZones?: string[];
  themeTokens?: ThemeDesignTokens;
  customComponents?: CustomStudioComponent[];
}

export type { PageStateObject };

export interface PageUnmountCleanupFieldTarget {
  storeId: string;
  storeName: string;
  fieldId?: string;
  fieldName: string;
}

export interface PageUnmountCleanupConfig {
  enabled?: boolean;
  /** Entire Zustand store node IDs to reset on page unmount (`useStore.getState().reset()`). */
  resetStoreIds?: string[];
  /** Specific Zustand store fields to reset on page unmount (`useStore.getState().reset<Field>()`). */
  resetFields?: PageUnmountCleanupFieldTarget[];
  /** Pipeline steps & functions to execute on page unmount (transform, api_call, browser_storage, custom_code, state_mutation, auth). */
  actionSteps?: FrontendActionStepDraft[];
  /** Whether unmount API calls should use fetch keepalive (default: true). */
  keepalive?: boolean;
}

/** Web Page node fields (canvas type). */
export interface CanvasWebPageNodeData {
  appName?: string;
  appSlug?: string;
  showNav?: boolean;
  accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated";
  allowedRoles?: string[];
  requiredPlans?: string[];
  allowedOrgRoles?: string[];
  redirectTo?: string;
  isAuthPage?: boolean;
  isRoot?: boolean;
  isLayout?: boolean;
  layoutSidebarInitialized?: boolean;
  layoutTopbarInitialized?: boolean;
  authNodeId?: string;
  zoneId?: string;
  useZoneDefault?: boolean;
  protectionOverride?: ProtectionRule;
  events?: UIEventItem[];
  sections?: PageSection[];
  metadata?: Record<string, unknown>;
  stateObjects?: PageStateObject[];
  /** Page-scoped React hooks (useState, useMemo, useEffect, etc.). */
  localHooks?: HookItem[];
  uiPrompt?: string;
  renderMode?: "server" | "client";
  headers?: Parameter[];
  pathParams?: Parameter[];
  queryParams?: Parameter[];
  requestBody?: Schema;
  requestBodyMode?: "field_builder" | "raw_json";
  summary?: string;
  requireAuth?: boolean;
  /** Real-time push connections (SSE, WebSocket, WebRTC, Polling) for this page */
  realtimeConnections?: RealtimeConnection[];
  /** Whether WebSocket client listeners are enabled on this page */
  websocketEnabled?: boolean;
  /** Mapped WebSocketNode client listeners for this page */
  websocketListeners?: WebPageWebSocketListener[];
  /** Whether WebRTC client listeners are enabled on this page */
  webrtcEnabled?: boolean;
  /** Mapped WebRtcNode client listeners for this page */
  webrtcListeners?: WebPageWebRtcListener[];
  customDependencies?: NodeDependencyItem[];
  pageStores?: GlobalStoreDefinition[];
  stackOrder?: number;

  // Storage & Image Upload configuration
  connectedStorageNodeId?: string;
  uploadBucketId?: string;
  uploadAcceptedMimeTypes?: string[];
  uploadMaxFileSizeMb?: number;
  uploadPreviewMode?: "thumbnail" | "none";
  autoGeneratePresignEndpoint?: boolean;
  presignEndpointId?: string;
  unmountCleanup?: PageUnmountCleanupConfig;
  /** Whether the Webpage Editing Studio has been configured on this page */
  studioEnabled?: boolean;
  /** Studio schema version (2 = recursive Framer-style Frame/Auto-Layout tree) */
  studioSchemaVersion?: 1 | 2;
  /** Unified recursive Studio tree for the page or layout node */
  studioRoot?: import("./studio").StudioFrameNode;
  /** Explicit Next.js App Router layout scope when isLayout is true */
  layoutScope?: "root" | "route-group" | "segment";
  /** When true, compiler separates Controller (.ts), UI (.tsx), and CSS (.module.css) files */
  separateUiAndCode?: boolean;
}

export interface PaymentsCapabilitiesConfig {
  portal?: boolean;
  subscriptionManagement?: boolean;
  discounts?: boolean;
  transactions?: boolean;
  licenses?: boolean;
  credits?: boolean;
  meters?: boolean;
}

export interface PaymentsMeterConfig {
  id: string;
  name: string;
  eventName: string;
  aggregation: "count" | "sum" | "max";
  unitLabel: string;
}

export interface PaymentsCustomFieldConfig {
  key: string;
  label: string;
  type: "text" | "checkbox";
  optional?: boolean;
}

export interface PaymentsCreditsConfig {
  unitLabel?: string;
  autoGrantOnRenewal?: boolean;
}

export interface PaymentsWebhookHandlerConfig {
  id: string;
  name?: string;
  events: string[];
  pipelineSteps?: PipelineStep[];
}

export interface PaymentsDiscountConfig {
  id: string;
  name: string;
  code: string;
  type: "percentage" | "fixed";
  percentage?: number;
  amount?: number;
  currency?: string;
  duration?: "forever" | "once" | "repeating";
  durationInMonths?: number;
  maxRedemptions?: number;
  expiryDate?: string;
  appliesToProducts?: string[];
}

/** Payments node fields (canvas type). */
export interface CanvasPaymentsNodeData {
  provider?: "creem" | string;
  version?: string;
  integrationMode?: "better_auth_plugin" | "standalone_sdk";
  plans?: PaymentsPlanConfig[];
  discounts?: PaymentsDiscountConfig[];
  eventMapping?: Record<
    string,
    "active" | "trialing" | "past_due" | "scheduled_cancel" | "canceled" | "expired" | "unpaid" | "paused"
  >;
  webhookEvents?: string[];
  webhookHandlers?: PaymentsWebhookHandlerConfig[];
  apiKeyEnv?: string;
  webhookSecretEnv?: string;
  testModeEnv?: string;
  successUrl?: string;
  gracePeriodDays?: number;
  capabilities?: PaymentsCapabilitiesConfig;
  creditsConfig?: PaymentsCreditsConfig;
  meters?: PaymentsMeterConfig[];
  customFields?: PaymentsCustomFieldConfig[];
}

export interface EmailTemplateVariable {
  name: string;
  type: "string" | "string[]" | "number" | "boolean";
  required?: boolean;
  defaultValue?: string;
}

export interface EmailTemplateConfig {
  id: string;
  name: string;
  to?: string;
  cc?: string;
  bcc?: string;
  replyTo?: string;
  from?: string;
  subject: string;
  mode?: "html" | "react";
  html?: string;
  text?: string;
  variables?: EmailTemplateVariable[];
}

export interface EmailCapabilitiesConfig {
  transactional?: boolean;
  batch?: boolean;
  reactEmail?: boolean;
  webhooks?: boolean;
  receiving?: boolean;
  mailbox?: boolean;
  attachments?: boolean;
  domains?: boolean;
}

export interface EmailAuthFlowsConfig {
  verification?: boolean;
  passwordReset?: boolean;
  magicLink?: boolean;
  orgInvitation?: boolean;
}

export interface EmailMailboxConfig {
  receivingDomain?: string;
  receivingDomainEnv?: string;
  addresses?: string[];
  allowCatchAll?: boolean;
  autoSyncOnList?: boolean;
  archiveAttachmentsToStorage?: boolean;
  threadingMode?: "message_id" | "subject";
  generateInboxUi?: boolean;
}

export interface EmailWebhookHandlerConfig {
  id: string;
  name?: string;
  events: string[];
  pipelineSteps?: PipelineStep[];
}

/** Email (Resend) node fields (canvas type). */
export interface CanvasEmailNodeData {
  provider?: "resend" | string;
  version?: string;
  apiKeyEnv?: string;
  fromEmailEnv?: string;
  defaultFromEmail?: string;
  replyTo?: string;
  webhookSecretEnv?: string;
  receivingDomainEnv?: string;
  capabilities?: EmailCapabilitiesConfig;
  authFlows?: EmailAuthFlowsConfig;
  mailboxConfig?: EmailMailboxConfig;
  templates?: EmailTemplateConfig[];
  webhookEvents?: string[];
  webhookHandlers?: EmailWebhookHandlerConfig[];
  envVars?: Array<{ id: string; name: string; description?: string }>;
}

/** Page Reference node fields (canvas type). */
export interface CanvasPageRefNodeData {
  pageRefId?: string;
  targetPageId?: string;
  targetPageLabel?: string;
  targetPageSlug?: string;
  targetPageType?: string;
}

/** Scope for a HooksNode container on the canvas graph (page/section hooks live in config sidebars). */
export type HookScope = "app" | "zone";

/** Any container scope where a HookItem can live (graph nodes + page/section sidebars). */
export type AnyHookScope = HookScope | "page" | "section";

/** Semantic role of a React hook, independent of scope and compilation mode. */
export type HookRole =
  | "defines-state"
  | "derived"
  | "consumes"
  | "side-effect"
  | "body-only";

/** How a hook item compiles: inline in a component, wrapped in a Context Provider, or as a reusable custom hook file. */
export type HookShareMode = "inline" | "provider" | "custom-hook";

/** Official React 19 hook & API categories. */
export type ReactHookCategory =
  | "state"
  | "context"
  | "ref"
  | "effect"
  | "performance"
  | "other"
  | "react-dom"
  | "api"
  | "custom";

/** Official React 19 built-in hooks + React DOM hook (useFormStatus). */
export type ReactHookKind =
  // State Hooks
  | "useState"
  | "useReducer"
  | "useActionState"
  | "useOptimistic"
  // Context Hooks
  | "useContext"
  // Ref Hooks
  | "useRef"
  | "useImperativeHandle"
  // Effect Hooks
  | "useEffect"
  | "useLayoutEffect"
  | "useInsertionEffect"
  // Performance Hooks
  | "useMemo"
  | "useCallback"
  | "useTransition"
  | "useDeferredValue"
  // Other Hooks
  | "useId"
  | "useSyncExternalStore"
  | "useDebugValue"
  // React DOM Hooks
  | "useFormStatus";

/** React 19 APIs that are not traditional hooks (different usage rules). */
export type ReactApiKind = "use";

export type HookType = ReactHookKind | ReactApiKind | "custom";

export interface HookReducerAction {
  id: string;
  name: string;
  payloadType?: string;
  description?: string;
}

/** Single React hook definition inside an app/zone HooksNode, page localHooks, or section localHooks. */
export interface HookItem {
  id: string;
  name: string;
  hookType: HookType;
  /** Compilation output mode. Meaningful only at app/zone scope (page/section are always "inline"). */
  shareMode?: HookShareMode;
  description?: string;
  valueType?: string;
  setterName?: string;
  initialValue?: string;
  deps?: string[];
  /** Explicit trigger mode for effect hooks: "mount" ([]), "deps" ([...]), or "render" (no deps array). */
  effectTrigger?: "mount" | "deps" | "render";
  providerName?: string;
  actions?: HookReducerAction[];
  inputParams?: Parameter[];
  returnSchema?: Parameter[];
  logicMode?: "natural_language" | "code" | "steps";
  prompt?: string;
  code?: string;
  actionSteps?: FrontendActionStepDraft[];
  hasCleanup?: boolean;
  cleanupMode?: "natural_language" | "code" | "steps";
  cleanupPrompt?: string;
  cleanupCode?: string;
  cleanupSteps?: FrontendActionStepDraft[];
  targetEndpointId?: string;
  targetEventId?: string;
}

/** Scoped Hooks container node fields for canvas graph view (1 per webApp root or zone). */
export interface CanvasHookNodeData {
  scope?: HookScope;
  targetWebAppId?: string;
  zoneId?: string;
  /** Distinct from AuthNode's `hooks` (AuthHookConfig[]) to avoid BackendNodeData union collision. */
  reactHooks?: HookItem[];
}

/** State Store node fields for canvas graph view (modeled after TransformerNode). */
export interface CanvasStateStoreNodeData {
  storeName?: string;
  description?: string;
  scope?: "global" | "local";
  storage?: "memory" | "localStorage" | "sessionStorage";
  targetWebAppId?: string;
  targetPageId?: string;
  fields?: GlobalStoreField[];
  actions?: GlobalStoreAction[];
  testCases?: StateStoreTestCase[];
  disabledDefaultManipulators?: string[];
  deletedDefaultManipulators?: string[];
  customTypes?: CustomTypeItem[];
  customDependencies?: NodeDependencyItem[];
  stackOrder?: number;
}

export type BrowserStorageEngine = "localStorage" | "sessionStorage";

export interface BrowserStorageKey {
  id: string;
  name: string;
  type: "string" | "number" | "boolean" | "object" | "array";
  defaultValue?: string | number | boolean;
  description?: string;
}

/** Browser Storage node fields for canvas graph view (localStorage / sessionStorage key-value store). */
export interface CanvasBrowserStorageNodeData {
  storageName?: string;
  description?: string;
  storageEngine?: BrowserStorageEngine;
  namespace?: string;
  keys?: BrowserStorageKey[];
  targetWebAppId?: string;
  targetPageId?: string;
  targetPageIds?: string[];
}

