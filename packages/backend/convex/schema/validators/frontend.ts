import { v } from "convex/values";
import { zodToConvex } from "convex-helpers/server/zod";
import {
  globalStoreDefinitionSchema,
  gridPlacementSchema,
  hookItemSchema,
  sectionGridConfigSchema,
  socketIoStepConfigSchema,
} from "@workspace/canvas/schemas";
import {
  backendParameterValidator,
  backendRequestBodyValidator,
  envVarConvexValidator,
  nodeDependencyItemConvexValidator,
} from "./shared";
import {
  frontendActionStepConvexValidator,
  frontendRequestFieldBindingConvexValidator,
  navigationPathParamBindingConvexValidator,
  navigationQueryParamBindingConvexValidator,
} from "./frontendSteps";
import {
  designStyleConfigValidator,
  expandableComponentConfigValidator,
  motionPresetValidator,
  overlayComponentConfigValidator,
  visibilityRuleValidator,
} from "./studio";

const gridPlacementConvexValidator = zodToConvex(gridPlacementSchema);
const sectionGridConfigConvexValidator = zodToConvex(sectionGridConfigSchema);
const socketIoStepConfigConvexValidator = zodToConvex(socketIoStepConfigSchema);
const globalStoreDefinitionConvexValidator = zodToConvex(
  globalStoreDefinitionSchema,
);

const baseHookItemConvexValidator = zodToConvex(
  hookItemSchema.omit({ actionSteps: true, cleanupSteps: true }),
);

export const hookItemConvexValidator = v.object({
  ...baseHookItemConvexValidator.fields,
  actionSteps: v.optional(v.array(frontendActionStepConvexValidator)),
  cleanupSteps: v.optional(v.array(frontendActionStepConvexValidator)),
});

// Simulation Case Validator
export const webPageSimulationCaseValidator = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  request: v.optional(
    v.object({
      headers: v.optional(v.record(v.string(), v.string())),
      params: v.optional(v.record(v.string(), v.string())),
      body: v.optional(
        v.union(
          v.string(),
          v.number(),
          v.boolean(),
          v.null(),
          v.record(v.string(), v.string()),
        ),
      ),
    }),
  ),
  expectedStatus: v.optional(v.number()),
  expectedBody: v.optional(
    v.union(
      v.string(),
      v.number(),
      v.boolean(),
      v.null(),
      v.record(v.string(), v.string()),
    ),
  ),
  enabled: v.optional(v.boolean()),
});

// Protocol Validators
export const sseConfigConvexValidator = v.object({
  reconnectStrategy: v.optional(v.string()),
  maxRetries: v.optional(v.number()),
  retryDelayMs: v.optional(v.number()),
  eventFilters: v.optional(v.array(v.string())),
  withCredentials: v.optional(v.boolean()),
});

export const wsConfigConvexValidator = v.object({
  payloadFormat: v.optional(v.string()),
  heartbeatIntervalMs: v.optional(v.number()),
  autoReconnect: v.optional(v.boolean()),
});

export const webRtcConfigConvexValidator = v.object({
  signalingServerUrl: v.optional(v.string()),
  peerRole: v.optional(v.string()),
  audioConstraints: v.optional(v.boolean()),
  videoConstraints: v.optional(v.boolean()),
  dataChannel: v.optional(v.boolean()),
});

export const pollingConfigConvexValidator = v.object({
  intervalMs: v.optional(v.number()),
  maxRounds: v.optional(v.number()),
  stopOnError: v.optional(v.boolean()),
});

// Store Action Binding Validator
export const storeActionBindingConvexValidator = v.object({
  id: v.optional(v.string()),
  storeNodeId: v.optional(v.string()),
  actionId: v.optional(v.string()),
  storeName: v.optional(v.string()),
  actionName: v.optional(v.string()),
  actionType: v.optional(
    v.union(
      v.literal("set"),
      v.literal("append"),
      v.literal("prepend"),
      v.literal("pop"),
      v.literal("remove"),
      v.literal("toggle"),
      v.literal("increment"),
      v.literal("decrement"),
      v.literal("update"),
      v.literal("reset"),
      v.literal("populate"),
      v.literal("custom"),
      v.literal("mutate"),
      v.literal("stream"),
    ),
  ),
  targetFieldId: v.optional(v.string()),
  targetFieldName: v.optional(v.string()),
  targetFieldType: v.optional(v.string()),
  updateSource: v.optional(
    v.union(
      v.literal("response"),
      v.literal("response_property"),
      v.literal("payload"),
      v.literal("direct"),
      v.literal("static"),
      v.literal("full_message"),
      v.literal("nested_property"),
    ),
  ),
  valuePath: v.optional(v.string()),
  customValue: v.optional(v.string()),
  payloadExpr: v.optional(v.string()),
  parameterMappings: v.optional(v.record(v.string(), v.string())),
});

// Storage Operation Binding Validator
export const storageOperationBindingConvexValidator = v.object({
  storageNodeId: v.optional(v.string()),
  bucketId: v.optional(v.string()),
  operationName: v.optional(v.string()),
  refNodeId: v.optional(v.string()),
  endpointId: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
});

// Reactive Effect Variable Mapping Validator
export const effectVariableMappingConvexValidator = v.object({
  id: v.string(),
  source: v.union(
    v.literal("section_state"),
    v.literal("store"),
    v.literal("param"),
    v.literal("custom"),
  ),
  variableName: v.string(),
  displayName: v.optional(v.string()),
  varType: v.optional(v.string()),
  sectionId: v.optional(v.string()),
  sectionName: v.optional(v.string()),
  storeId: v.optional(v.string()),
  storeName: v.optional(v.string()),
  paramKey: v.optional(v.string()),
});

// Reactive Effect Config Validator
export const effectConfigConvexValidator = v.object({
  dependencies: v.optional(v.array(v.string())),
  variableMappings: v.optional(v.array(effectVariableMappingConvexValidator)),
  debounceMs: v.optional(v.number()),
});

// Event Timing Config Validator (debounce / throttle)
export const eventTimingConfigConvexValidator = v.object({
  mode: v.union(v.literal("none"), v.literal("debounce"), v.literal("throttle")),
  delayMs: v.number(),
});

// Event Handler Config Validator (real-world DOM / React event options)
export const eventHandlerConfigConvexValidator = v.object({
  preventDefault: v.optional(v.boolean()),
  stopPropagation: v.optional(v.boolean()),
  stopImmediatePropagation: v.optional(v.boolean()),
  capture: v.optional(v.boolean()),
  passive: v.optional(v.boolean()),
  once: v.optional(v.boolean()),
  onlySelf: v.optional(v.boolean()),
  primaryButtonOnly: v.optional(v.boolean()),
  ignoreWhilePending: v.optional(v.boolean()),
  ignoreComposing: v.optional(v.boolean()),
  keyFilter: v.optional(v.array(v.string())),
  modifiers: v.optional(
    v.object({
      ctrl: v.optional(v.boolean()),
      meta: v.optional(v.boolean()),
      shift: v.optional(v.boolean()),
      alt: v.optional(v.boolean()),
      exact: v.optional(v.boolean()),
    }),
  ),
  defaultTargetRef: v.optional(
    v.union(v.literal("currentTarget"), v.literal("target"), v.literal("event")),
  ),
});

// UI Event Item Validator
export const webPageEventConvexValidator = v.object({
  id: v.optional(v.string()),
  name: v.optional(v.string()),
  event: v.optional(v.string()),
  url: v.optional(v.string()),
  method: v.optional(v.string()),
  schema: v.optional(v.string()),
  navigationType: v.optional(v.union(v.literal("link"), v.literal("router"))),
  navigationCondition: v.optional(
    v.union(
      v.literal("direct"),
      v.literal("on_success"),
      v.literal("on_condition"),
      v.literal("on_error"),
    ),
  ),
  targetRoute: v.optional(v.string()),
  targetPageId: v.optional(v.string()),
  conditionCode: v.optional(v.string()),
  targetNodeId: v.optional(v.string()),
  targetEndpointId: v.optional(v.string()),
  targetServiceId: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
  sourceServiceNodeId: v.optional(v.string()),
  sourceItemName: v.optional(v.string()),
  sourceEventId: v.optional(v.string()),
  sourceServiceLabel: v.optional(v.string()),
  endpointId: v.optional(v.string()),
  targetEventId: v.optional(v.string()),
  eventId: v.optional(v.string()),
  isLangGraph: v.optional(v.boolean()),
  langGraphTargetNodeId: v.optional(v.string()),
  type: v.optional(v.string()),
  actionType: v.optional(v.string()),
  order: v.optional(v.number()),
  payloadExpr: v.optional(v.string()),
  headers: v.optional(v.array(backendParameterValidator)),
  pathParams: v.optional(v.array(backendParameterValidator)),
  queryParams: v.optional(v.array(backendParameterValidator)),
  requestBody: v.optional(backendRequestBodyValidator),
  requestBodyMode: v.optional(
    v.union(v.literal("field_builder"), v.literal("raw_json")),
  ),
  simulationCases: v.optional(v.array(webPageSimulationCaseValidator)),
  testCases: v.optional(v.array(v.any())),
  description: v.optional(v.string()),
  uiPrompt: v.optional(v.string()),
  renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
  libraries: v.optional(v.array(v.string())),
  sseConfig: v.optional(sseConfigConvexValidator),
  wsConfig: v.optional(wsConfigConvexValidator),
  webRtcConfig: v.optional(webRtcConfigConvexValidator),
  pollingConfig: v.optional(pollingConfigConvexValidator),
  storeActionBinding: v.optional(storeActionBindingConvexValidator),
  storeActionBindings: v.optional(v.array(storeActionBindingConvexValidator)),
  storageOperationBinding: v.optional(storageOperationBindingConvexValidator),
  storageNodeId: v.optional(v.string()),
  uploadBucketId: v.optional(v.string()),
  uploadMaxFileSizeMb: v.optional(v.number()),
  uploadAcceptedMimeTypes: v.optional(v.union(v.string(), v.array(v.string()))),
  eventType: v.optional(v.string()),
  actionSteps: v.optional(v.array(frontendActionStepConvexValidator)),
  pathParamBindings: v.optional(
    v.union(
      v.array(navigationPathParamBindingConvexValidator),
      v.record(v.string(), v.string()),
    ),
  ),
  queryParamBindings: v.optional(
    v.union(
      v.array(navigationQueryParamBindingConvexValidator),
      v.record(v.string(), v.string()),
    ),
  ),
  eventHandlerConfig: v.optional(eventHandlerConfigConvexValidator),
  intervalConfig: v.optional(
    v.object({
      intervalMs: v.number(),
      runImmediately: v.optional(v.boolean()),
    }),
  ),
  paramChangeConfig: v.optional(
    v.object({
      watchPathParams: v.optional(v.array(v.string())),
      watchQueryParams: v.optional(v.array(v.string())),
    }),
  ),
  effectConfig: v.optional(effectConfigConvexValidator),
  timingConfig: v.optional(eventTimingConfigConvexValidator),
  unmountConfig: v.optional(
    v.object({
      scope: v.optional(v.union(v.literal("page"), v.literal("section"))),
      keepalive: v.optional(v.boolean()),
      resetStoreNodeIds: v.optional(v.array(v.string())),
      triggerEndpointId: v.optional(v.string()),
    }),
  ),
  mountConfig: v.optional(
    v.object({
      strategy: v.optional(v.union(v.literal("client"), v.literal("ssr"))),
      cacheMode: v.optional(
        v.union(
          v.literal("no-store"),
          v.literal("force-cache"),
          v.literal("revalidate"),
        ),
      ),
      revalidateSeconds: v.optional(v.number()),
    }),
  ),
});

// Page State Object Validator
export const pageStateObjectConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  type: v.string(),
  defaultValue: v.optional(v.any()),
  sourceType: v.optional(v.union(v.literal("store"), v.literal("hook"))),
  storeId: v.optional(v.string()),
  storeNodeId: v.optional(v.string()),
  storeName: v.optional(v.string()),
  fieldId: v.optional(v.string()),
  storeFieldId: v.optional(v.string()),
  hookNodeId: v.optional(v.string()),
  hookId: v.optional(v.string()),
  hookName: v.optional(v.string()),
  hookScope: v.optional(
    v.union(v.literal("app"), v.literal("zone")),
  ),
  hookType: v.optional(v.string()),
  customTypeId: v.optional(v.string()),
  customTypeGroupId: v.optional(v.string()),
  description: v.optional(v.string()),
  renderConfig: v.optional(v.any()),
  itemKeyField: v.optional(v.string()),
  itemSchema: v.optional(
    v.array(v.object({ name: v.string(), type: v.string() })),
  ),
  itemEvents: v.optional(v.array(v.any())),
  isArray: v.optional(v.boolean()),
  scope: v.optional(v.string()),
  order: v.optional(v.number()),
  suggestedComponent: v.optional(v.string()),
});

// Component Element Binding Validator
export const componentElementBindingConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  elementType: v.string(),
  label: v.optional(v.string()),
  placeholder: v.optional(v.string()),
  variant: v.optional(v.string()),
  valueStateName: v.optional(v.string()),
  valueStateId: v.optional(v.string()),
  valueSourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
  valueStoreName: v.optional(v.string()),
  disabledStateName: v.optional(v.string()),
  disabledStoreName: v.optional(v.string()),
  loadingStateName: v.optional(v.string()),
  loadingStoreName: v.optional(v.string()),
  triggerEvent: v.optional(v.string()),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  description: v.optional(v.string()),
  propMappings: v.optional(v.any()),
  grid: v.optional(gridPlacementConvexValidator),
  style: v.optional(designStyleConfigValidator),
  stackTier: v.optional(
    v.union(
      v.literal("flow"),
      v.literal("elevated"),
      v.literal("sticky"),
      v.literal("overlay"),
      v.literal("toast"),
    ),
  ),
  zOrder: v.optional(v.number()),
  interactionKind: v.optional(
    v.union(
      v.literal("flow"),
      v.literal("expandable"),
      v.literal("overlay"),
      v.literal("conditional"),
    ),
  ),
  visibilityRule: v.optional(visibilityRuleValidator),
  motionPreset: v.optional(motionPresetValidator),
  locked: v.optional(v.boolean()),
  customComponentId: v.optional(v.string()),
});

// Section Component Binding Validator
export const sectionComponentBindingConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  componentType: v.string(),
  label: v.optional(v.string()),
  variant: v.optional(v.string()),
  valueStateName: v.optional(v.string()),
  valueStateId: v.optional(v.string()),
  valueSourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
  valueStoreName: v.optional(v.string()),
  disabledStateName: v.optional(v.string()),
  disabledStoreName: v.optional(v.string()),
  loadingStateName: v.optional(v.string()),
  loadingStoreName: v.optional(v.string()),
  triggerEvent: v.optional(v.string()),
  actionId: v.optional(v.string()),
  actionName: v.optional(v.string()),
  description: v.optional(v.string()),
  propMappings: v.optional(v.any()),
  elements: v.optional(v.array(componentElementBindingConvexValidator)),
  grid: v.optional(gridPlacementConvexValidator),
  style: v.optional(designStyleConfigValidator),
  stackTier: v.optional(
    v.union(
      v.literal("flow"),
      v.literal("elevated"),
      v.literal("sticky"),
      v.literal("overlay"),
      v.literal("toast"),
    ),
  ),
  zOrder: v.optional(v.number()),
  interactionKind: v.optional(
    v.union(
      v.literal("flow"),
      v.literal("expandable"),
      v.literal("overlay"),
      v.literal("conditional"),
    ),
  ),
  visibilityRule: v.optional(visibilityRuleValidator),
  motionPreset: v.optional(motionPresetValidator),
  overlayConfig: v.optional(overlayComponentConfigValidator),
  expandableConfig: v.optional(expandableComponentConfigValidator),
  locked: v.optional(v.boolean()),
  customComponentId: v.optional(v.string()),
});

// Page Section Validator
export const pageSectionConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
  loadStrategy: v.optional(
    v.union(
      v.literal("eager"),
      v.literal("dynamic"),
      v.literal("dynamic-no-ssr"),
    ),
  ),
  actions: v.array(webPageEventConvexValidator),
  states: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        type: v.string(),
        defaultValue: v.optional(
          v.union(v.string(), v.number(), v.boolean(), v.null()),
        ),
        description: v.optional(v.string()),
      }),
    ),
  ),
  stateObjects: v.optional(v.array(pageStateObjectConvexValidator)),
  hookRefs: v.optional(
    v.array(
      v.object({
        hookNodeId: v.string(),
        hookId: v.string(),
        hookName: v.optional(v.string()),
        hookType: v.optional(v.string()),
        hookScope: v.optional(v.union(v.literal("app"), v.literal("zone"))),
      }),
    ),
  ),
  localHooks: v.optional(v.array(hookItemConvexValidator)),
  componentBindings: v.optional(
    v.array(sectionComponentBindingConvexValidator),
  ),
  description: v.optional(v.string()),
  uiPrompt: v.optional(v.string()),
  libraries: v.optional(v.array(v.string())),
  images: v.optional(v.array(v.string())),
  primaryImageUrl: v.optional(v.string()),
  title: v.optional(v.string()),
  order: v.optional(v.number()),
  icon: v.optional(v.string()),
  badge: v.optional(v.string()),
  color: v.optional(v.string()),
  style: v.optional(v.any()),
  position: v.optional(v.any()),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  customProps: v.optional(v.any()),
  componentType: v.optional(v.string()),
  components: v.optional(v.any()),
  subSections: v.optional(v.any()),
  gridConfig: v.optional(sectionGridConfigConvexValidator),
  separateUiAndCode: v.optional(v.boolean()),
});

// Protection Rule Validator
export const protectionRuleConvexValidator = v.object({
  id: v.optional(v.string()),
  scope: v.optional(v.union(v.literal("zone"), v.literal("page"))),
  conditions: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  redirects: v.optional(v.record(v.string(), v.string())),
  customLogic: v.optional(
    v.object({
      mode: v.union(v.literal("naturalLanguage"), v.literal("code")),
      prompt: v.optional(v.string()),
      code: v.optional(v.string()),
    }),
  ),
});

// Realtime Connection Validator
export const realtimeConnectionConvexValidator = v.object({
  id: v.string(),
  protocol: v.union(
    v.literal("SSE"),
    v.literal("WEBSOCKET"),
    v.literal("WEBRTC"),
    v.literal("POLLING"),
    v.literal("API_PUSH"),
  ),
  eventName: v.optional(v.string()),
  room: v.optional(v.string()),
  mediaMode: v.optional(
    v.union(
      v.literal("data"),
      v.literal("audio"),
      v.literal("video"),
      v.literal("audio-video"),
    ),
  ),
  enableDataChannel: v.optional(v.boolean()),
  enableAudio: v.optional(v.boolean()),
  enableMic: v.optional(v.boolean()),
  enableSpeaker: v.optional(v.boolean()),
  enableVideo: v.optional(v.boolean()),
  enableCamera: v.optional(v.boolean()),
  enableScreenShare: v.optional(v.boolean()),
  enableRemoteVideo: v.optional(v.boolean()),
  peerRole: v.optional(
    v.union(v.literal("peer"), v.literal("initiator"), v.literal("responder")),
  ),
  iceServerUrl: v.optional(v.string()),
  pollingIntervalMs: v.optional(v.number()),
  streamUrl: v.optional(v.string()),
  description: v.optional(v.string()),
  sourceServiceNodeId: v.optional(v.string()),
  sourceServiceLabel: v.optional(v.string()),
  sourceServiceName: v.optional(v.string()),
  sourceServicePort: v.optional(v.string()),
  sourceEventId: v.optional(v.string()),
  sourceItemName: v.optional(v.string()),
  sourceItemType: v.optional(
    v.union(v.literal("endpoint"), v.literal("event")),
  ),
  sourceStepName: v.optional(v.string()),
  sourceStepType: v.optional(v.string()),
  sourceStepIndex: v.optional(v.number()),
  storeActionBinding: v.optional(storeActionBindingConvexValidator),
  storeActionBindings: v.optional(v.array(storeActionBindingConvexValidator)),
  subscriptionBindings: v.optional(
    v.array(frontendRequestFieldBindingConvexValidator),
  ),
  pathParamBindings: v.optional(v.record(v.string(), v.string())),
  queryParamBindings: v.optional(v.record(v.string(), v.string())),
  actionSteps: v.optional(v.array(frontendActionStepConvexValidator)),
  isLangGraph: v.optional(v.boolean()),
  langGraphStreamModes: v.optional(v.array(v.string())),
  langGraphStreamingFields: v.optional(v.array(v.string())),
  langGraphStreamIncludeReasoning: v.optional(v.boolean()),
  langGraphTargetNodeId: v.optional(v.string()),
  socketIo: v.optional(socketIoStepConfigConvexValidator),
  websocketNodeId: v.optional(v.string()),
  websocketEmitterId: v.optional(v.string()),
  webrtcNodeId: v.optional(v.string()),
  webrtcEmitterId: v.optional(v.string()),
  targetNodeId: v.optional(v.string()),
  targetEndpointId: v.optional(v.string()),
  targetServiceId: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
  url: v.optional(v.string()),
  method: v.optional(v.string()),
  name: v.optional(v.string()),
  headers: v.optional(v.array(backendParameterValidator)),
  pathParams: v.optional(v.array(backendParameterValidator)),
  queryParams: v.optional(v.array(backendParameterValidator)),
  requestBody: v.optional(backendRequestBodyValidator),
});

// Web Page Node Data Validator
export const webPageConvexDataValidator = v.object({
  label: v.optional(v.string()),
  description: v.optional(v.string()),
  summary: v.optional(v.string()),
  appName: v.optional(v.string()),
  appSlug: v.optional(v.string()),
  showNav: v.optional(v.boolean()),
  accessType: v.optional(
    v.union(
      v.literal("public"),
      v.literal("private"),
      v.literal("role-gated"),
      v.literal("payment-gated"),
      v.literal("org-gated"),
    ),
  ),
  allowedRoles: v.optional(v.array(v.string())),
  requiredPlans: v.optional(v.array(v.string())),
  allowedOrgRoles: v.optional(v.array(v.string())),
  redirectTo: v.optional(v.string()),
  isAuthPage: v.optional(v.boolean()),
  authNodeId: v.optional(v.string()),
  zoneId: v.optional(v.string()),
  useZoneDefault: v.optional(v.boolean()),
  requireAuth: v.optional(v.boolean()),
  color: v.optional(v.string()),
  parentId: v.optional(v.string()),
  groupId: v.optional(v.string()),
  group: v.optional(v.string()),
  badge: v.optional(v.string()),
  position: v.optional(v.object({ x: v.number(), y: v.number() })),
  graphPosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  style: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  techStack: v.optional(v.string()),
  techVersion: v.optional(v.string()),
  isWebPage: v.optional(v.boolean()),
  isWebClient: v.optional(v.boolean()),
  isRoot: v.optional(v.boolean()),
  isLayout: v.optional(v.boolean()),
  layoutSidebarInitialized: v.optional(v.boolean()),
  layoutTopbarInitialized: v.optional(v.boolean()),
  pageSlug: v.optional(v.string()),
  path: v.optional(v.string()),
  route: v.optional(v.string()),
  targetServerId: v.optional(v.string()),
  targetRouteId: v.optional(v.string()),
  targetServiceId: v.optional(v.string()),
  targetServiceName: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
  pageSourceCode: v.optional(v.string()),
  aiEditing: v.optional(v.boolean()),
  headers: v.optional(v.array(backendParameterValidator)),
  pathParams: v.optional(v.array(backendParameterValidator)),
  queryParams: v.optional(v.array(backendParameterValidator)),
  requestBody: v.optional(backendRequestBodyValidator),
  requestBodyMode: v.optional(
    v.union(v.literal("field_builder"), v.literal("raw_json")),
  ),
  events: v.optional(v.array(webPageEventConvexValidator)),
  sections: v.optional(v.array(pageSectionConvexValidator)),
  stateObjects: v.optional(v.array(pageStateObjectConvexValidator)),
  localHooks: v.optional(v.array(hookItemConvexValidator)),
  pageStores: v.optional(v.array(globalStoreDefinitionConvexValidator)),
  realtimeConnections: v.optional(v.array(realtimeConnectionConvexValidator)),
  websocketEnabled: v.optional(v.boolean()),
  websocketListeners: v.optional(
    v.array(
      v.object({
        id: v.string(),
        websocketNodeId: v.optional(v.string()),
        websocketListenerId: v.optional(v.string()),
        eventName: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
  ),
  webrtcEnabled: v.optional(v.boolean()),
  webrtcListeners: v.optional(
    v.array(
      v.object({
        id: v.string(),
        webrtcNodeId: v.optional(v.string()),
        webrtcListenerId: v.optional(v.string()),
        eventName: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
  ),
  uiPrompt: v.optional(v.string()),
  renderMode: v.optional(v.union(v.literal("server"), v.literal("client"))),
  protectionOverride: v.optional(protectionRuleConvexValidator),
  customDependencies: v.optional(v.array(nodeDependencyItemConvexValidator)),
  stackOrder: v.optional(v.number()),

  // Storage & Image Upload configuration
  connectedStorageNodeId: v.optional(v.string()),
  uploadBucketId: v.optional(v.string()),
  uploadAcceptedMimeTypes: v.optional(v.array(v.string())),
  uploadMaxFileSizeMb: v.optional(v.number()),
  uploadPreviewMode: v.optional(
    v.union(v.literal("thumbnail"), v.literal("none")),
  ),
  autoGeneratePresignEndpoint: v.optional(v.boolean()),
  presignEndpointId: v.optional(v.string()),
  studioEnabled: v.optional(v.boolean()),
  separateUiAndCode: v.optional(v.boolean()),
  unmountCleanup: v.optional(
    v.object({
      enabled: v.optional(v.boolean()),
      resetStoreIds: v.optional(v.array(v.string())),
      resetFields: v.optional(
        v.array(
          v.object({
            storeId: v.string(),
            storeName: v.string(),
            fieldId: v.optional(v.string()),
            fieldName: v.string(),
          }),
        ),
      ),
      actionSteps: v.optional(v.array(frontendActionStepConvexValidator)),
      keepalive: v.optional(v.boolean()),
    }),
  ),

  // UI state tracking & routes
  endpoints: v.optional(v.array(v.any())),
  routeGroups: v.optional(v.array(v.any())),
  routes: v.optional(v.array(v.any())),
  activeSectionId: v.optional(v.string()),
  selectedSectionId: v.optional(v.string()),
  selectedActionId: v.optional(v.string()),
  apiRoutes: v.optional(v.array(v.any())),
  apiEndpoints: v.optional(v.array(v.any())),
  mockData: v.optional(v.any()),
  theme: v.optional(v.any()),
  metadata: v.optional(v.any()),
});

export const backendWebPageDataValidator = webPageConvexDataValidator;

// State Store Node Data Validator
export const stateStoreConvexDataValidator = v.object({
  label: v.optional(v.string()),
  storeName: v.optional(v.string()),
  targetWebAppId: v.optional(v.string()),
  targetPageId: v.optional(v.string()),
  fields: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        type: v.string(),
        isArray: v.optional(v.boolean()),
        required: v.optional(v.boolean()),
        defaultValue: v.optional(v.any()),
        description: v.optional(v.string()),
        reducer: v.optional(v.string()),
        customReducerCode: v.optional(v.string()),
        actions: v.optional(v.array(v.string())),
        reducerActions: v.optional(v.array(v.string())),
        reducerInputFields: v.optional(
          v.array(
            v.object({
              name: v.string(),
              type: v.string(),
              required: v.optional(v.boolean()),
            }),
          ),
        ),
        customTypeId: v.optional(v.string()),
        customTypeGroupId: v.optional(v.string()),
        suggestedComponent: v.optional(v.string()),
        actionId: v.optional(v.string()),
        actionType: v.optional(v.string()),
      }),
    ),
  ),
  actions: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        targetFieldId: v.optional(v.string()),
        targetFieldName: v.optional(v.string()),
        actionType: v.union(
          v.literal("set"),
          v.literal("append"),
          v.literal("prepend"),
          v.literal("pop"),
          v.literal("remove"),
          v.literal("toggle"),
          v.literal("increment"),
          v.literal("decrement"),
          v.literal("update"),
          v.literal("reset"),
          v.literal("populate"),
          v.literal("custom"),
          v.literal("mutate"),
        ),
        code: v.optional(v.string()),
        parameters: v.optional(
          v.array(
            v.object({
              id: v.optional(v.string()),
              name: v.string(),
              type: v.string(),
              required: v.optional(v.boolean()),
              description: v.optional(v.string()),
              defaultValue: v.optional(v.any()),
            }),
          ),
        ),
        connectedEndpointId: v.optional(v.string()),
        responseMappingMode: v.optional(
          v.union(
            v.literal("replace"),
            v.literal("merge"),
            v.literal("custom"),
          ),
        ),
        description: v.optional(v.string()),
        prompt: v.optional(v.string()),
        defaultManipulatorType: v.optional(
          v.union(
            v.literal("populate"),
            v.literal("reset"),
            v.literal("setter"),
            v.literal("mutate"),
            v.literal("append"),
            v.literal("pop"),
            v.literal("prepend"),
          ),
        ),
      }),
    ),
  ),
  testCases: v.optional(v.array(v.any())),
  disabledDefaultManipulators: v.optional(v.array(v.string())),
  deletedDefaultManipulators: v.optional(v.array(v.string())),
  stackOrder: v.optional(v.number()),
  description: v.optional(v.string()),
  color: v.optional(v.string()),
  parentId: v.optional(v.string()),
  groupId: v.optional(v.string()),
  group: v.optional(v.string()),
  badge: v.optional(v.string()),
  serviceNodeId: v.optional(v.string()),
  targetServiceId: v.optional(v.string()),
  position: v.optional(v.object({ x: v.number(), y: v.number() })),
  style: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
});

// Browser Storage Node Data Validator
export const browserStorageKeyConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  type: v.string(),
  defaultValue: v.optional(v.any()),
  description: v.optional(v.string()),
});

export const browserStorageConvexDataValidator = v.object({
  label: v.optional(v.string()),
  storageName: v.optional(v.string()),
  description: v.optional(v.string()),
  storageEngine: v.optional(
    v.union(v.literal("localStorage"), v.literal("sessionStorage")),
  ),
  namespace: v.optional(v.string()),
  keys: v.optional(v.array(browserStorageKeyConvexValidator)),
  targetWebAppId: v.optional(v.string()),
  targetPageId: v.optional(v.string()),
  targetPageIds: v.optional(v.array(v.string())),
  color: v.optional(v.string()),
  parentId: v.optional(v.string()),
  groupId: v.optional(v.string()),
  group: v.optional(v.string()),
  badge: v.optional(v.string()),
  position: v.optional(v.object({ x: v.number(), y: v.number() })),
  graphPosition: v.optional(v.object({ x: v.number(), y: v.number() })),
  style: v.optional(
    v.record(
      v.string(),
      v.union(v.string(), v.number(), v.boolean(), v.null()),
    ),
  ),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  aiEditing: v.optional(v.boolean()),
  envVars: v.optional(v.array(envVarConvexValidator)),
  systemBadge: v.optional(v.string()),
  readOnly: v.optional(v.boolean()),
  isReadOnly: v.optional(v.boolean()),
  stackOrder: v.optional(v.number()),
});

export const backendBrowserStorageDataValidator =
  browserStorageConvexDataValidator;
