import { z } from "zod";
import {
  hookItemSchema,
  globalStoreFieldSchema,
  globalStoreActionSchema,
  stateStoreTestCaseSchema,
} from "./frontend";
import {
  schemaModelSchema,
  schemaModelInputSchema,
  parameterSchema,
  parameterInputSchema,
  transformerHelperSchema,
  transformerHelperInputSchema,
  socketIoStepConfigSchema,
  pipelineStepSchema,
  pipelineStepInputSchema,
  webSocketListenerModeEnum,
  webRtcListenerModeEnum,
} from "../shared";
import { endpointSchema, endpointInputSchema } from "../endpoints";
import {
  consumedEventSchema,
  consumedEventInputSchema,
  publishedEventSchema,
  publishedEventInputSchema,
} from "../events";
import {
  frontendActionStepSchema,
  frontendRequestFieldBindingSchema,
  navigationPathParamBindingSchema,
  navigationQueryParamBindingSchema,
} from "../frontendSteps";
import { simulationTestCaseSchema } from "../simulation";
import {
  designStyleConfigSchema,
  visibilityRuleSchema,
  motionPresetSchema,
  overlayComponentConfigSchema,
  themeDesignTokensSchema,
  customStudioComponentSchema,
} from "../studio";
import { customTypeItemSchema } from "./typesNode/item";
import {
  baseNodeDataSchema,
  resourceItemSchema,
  simpleDataSchema,
} from "./base";
import {
  INTER_SERVICE_PROTOCOL_HTTP,
  INTER_SERVICE_PROTOCOL_GRPC,
} from "../../constants";
import type { ConditionNode } from "../../types/auth";


export const nodeDependencyItemSchema = z.object({
  name: z.string().min(1),
  version: z.string().optional().default("latest"),
  isDev: z.boolean().optional().default(false),
  description: z.string().optional(),
  category: z.string().optional(),
  source: z.enum(["manual", "ai_inferred", "canvas_inferred"]).optional().default("manual"),
});
export type NodeDependencyItem = z.input<typeof nodeDependencyItemSchema>;

export const nodeDependencyItemInputSchema = z.object({
  name: z.string(),
  version: z.string().optional(),
  isDev: z.boolean().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  source: z.enum(["manual", "ai_inferred", "canvas_inferred"]).optional(),
}).passthrough();

export const externalInputVariableSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["string", "number", "boolean", "object", "array"]).default("string"),
  required: z.boolean().optional(),
  defaultValue: z.string().optional(),
  description: z.string().optional(),
});

export const externalQueryParamSchema = z.object({
  id: z.string(),
  key: z.string().optional(),
  value: z.string().optional(),
  name: z.string().optional(),
  type: z.string().optional(),
  required: z.boolean().optional(),
  defaultValue: z.string().optional(),
  description: z.string().optional(),
  enabled: z.boolean().optional(),
});

export const externalHeaderSchema = z.object({
  id: z.string(),
  key: z.string().optional(),
  value: z.string().optional(),
  name: z.string().optional(),
  type: z.string().optional(),
  required: z.boolean().optional(),
  defaultValue: z.string().optional(),
  description: z.string().optional(),
  enabled: z.boolean().optional(),
});

export const externalDataSchema = simpleDataSchema.extend({
  functionName: z.string().optional(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
  url: z.string().optional(),
  endpointPath: z.string().optional(),
  inputVariables: z.array(externalInputVariableSchema).optional(),
  queryParams: z.array(externalQueryParamSchema).optional(),
  headers: z.array(externalHeaderSchema).optional(),
  bodyType: z.enum(["json", "text", "raw", "none"]).optional(),
  bodyContent: z.string().optional(),
  responseSchema: z.any().optional(),
  errorResponseSchema: z.any().optional(),
  lastTestResult: z.any().optional(),
  baseUrl: z.string().optional(),
  authType: z.enum(["none", "bearer", "apiKey", "basic", "custom"]).optional(),
  authHeader: z.string().optional(),
  authQueryParam: z.string().optional(),
  apiKey: z.string().optional(),
  apiSecret: z.string().optional(),
  docsUrl: z.string().optional(),
  timeout: z.union([z.string(), z.number()]).optional(),
  rateLimit: z.string().optional(),
  defaultHeaders: z.array(parameterSchema).optional(),
  actions: z.array(resourceItemSchema).optional(),
  envVars: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

export const pageRefDataSchema = simpleDataSchema.extend({
  pageRefId: z.string().optional(),
  targetPageId: z.string().optional(),
  targetPageLabel: z.string().optional(),
  targetPageSlug: z.string().optional(),
  targetPageType: z.string().optional(),
});
export type PageRefNodeData = z.infer<typeof pageRefDataSchema>;

export const protectionRuleSchema = z.object({
  id: z.string().optional(),
  scope: z.enum(["zone", "page"]).optional(),
  conditions: z
    .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
  redirects: z.record(z.string()).optional(),
  customLogic: z
    .object({
      mode: z.enum(["naturalLanguage", "code"]),
      prompt: z.string().optional(),
      code: z.string().optional(),
    })
    .optional(),
});
export type WebPageProtectionRule = z.infer<typeof protectionRuleSchema>;

export const simulationCaseSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  request: z
    .object({
      headers: z.record(z.string()).optional(),
      params: z.record(z.string()).optional(),
      body: z.union([z.string(), z.number(), z.boolean(), z.null(), z.record(z.string())]).optional(),
    })
    .optional(),
  expectedStatus: z.number().optional(),
  expectedBody: z.union([z.string(), z.number(), z.boolean(), z.null(), z.record(z.string())]).optional(),
  enabled: z.boolean().optional(),
});

export const sseConfigSchema = z.object({
  reconnectStrategy: z.string().optional(),
  maxRetries: z.number().optional(),
  retryDelayMs: z.number().optional(),
  eventFilters: z.array(z.string()).optional(),
  withCredentials: z.boolean().optional(),
});

export const wsConfigSchema = z.object({
  payloadFormat: z.string().optional(),
  heartbeatIntervalMs: z.number().optional(),
  autoReconnect: z.boolean().optional(),
});

export const webRtcConfigSchema = z.object({
  signalingServerUrl: z.string().optional(),
  peerRole: z.string().optional(),
  audioConstraints: z.boolean().optional(),
  videoConstraints: z.boolean().optional(),
  dataChannel: z.boolean().optional(),
});

export const pollingConfigSchema = z.object({
  intervalMs: z.number().optional(),
  maxRounds: z.number().optional(),
  stopOnError: z.boolean().optional(),
});

export const storeActionBindingSchema = z.object({
  id: z.string().optional(),
  storeNodeId: z.string().optional(),
  actionId: z.string().optional(),
  storeName: z.string().optional(),
  actionName: z.string().optional(),
  actionType: z
    .enum([
      "set",
      "append",
      "prepend",
      "pop",
      "remove",
      "toggle",
      "increment",
      "decrement",
      "update",
      "reset",
      "populate",
      "custom",
      "mutate",
      "stream",
    ])
    .optional(),
  targetFieldId: z.string().optional(),
  targetFieldName: z.string().optional(),
  targetFieldType: z.string().optional(),
  updateSource: z
    .enum(["response", "response_property", "payload", "direct", "static", "full_message", "nested_property"])
    .optional(),
  valuePath: z.string().optional(),
  customValue: z.string().optional(),
  parameterMappings: z.record(z.string(), z.string()).optional(),
  payloadExpr: z.string().optional(),
});

export const storageOperationBindingSchema = z.object({
  storageNodeId: z.string().optional(),
  bucketId: z.string().optional(),
  operationName: z.string().optional(),
  refNodeId: z.string().optional(),
  endpointId: z.string().optional(),
  serviceNodeId: z.string().optional(),
});

export const effectVariableMappingSchema = z.object({
  id: z.string(),
  source: z.enum(["section_state", "store", "param", "custom"]),
  variableName: z.string(),
  displayName: z.string().optional(),
  varType: z.string().optional(),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
  storeId: z.string().optional(),
  storeName: z.string().optional(),
  paramKey: z.string().optional(),
});

export const effectConfigSchema = z.object({
  dependencies: z.array(z.string()).optional(),
  variableMappings: z.array(effectVariableMappingSchema).optional(),
  debounceMs: z.number().optional(),
});

export const eventTimingConfigSchema = z.object({
  mode: z.enum(["none", "debounce", "throttle"]),
  delayMs: z.number(),
});

export const eventHandlerConfigSchema = z.object({
  preventDefault: z.boolean().optional(),
  stopPropagation: z.boolean().optional(),
  stopImmediatePropagation: z.boolean().optional(),
  capture: z.boolean().optional(),
  passive: z.boolean().optional(),
  once: z.boolean().optional(),
  onlySelf: z.boolean().optional(),
  primaryButtonOnly: z.boolean().optional(),
  ignoreWhilePending: z.boolean().optional(),
  ignoreComposing: z.boolean().optional(),
  keyFilter: z.array(z.string()).optional(),
  modifiers: z
    .object({
      ctrl: z.boolean().optional(),
      meta: z.boolean().optional(),
      shift: z.boolean().optional(),
      alt: z.boolean().optional(),
      exact: z.boolean().optional(),
    })
    .optional(),
  defaultTargetRef: z.enum(["currentTarget", "target", "event"]).optional(),
});

export const clientEventInputSchema = z.object({
  id: z.string().optional().describe("Unique identifier for this event"),
  name: z
    .string()
    .describe("Logical name of the action (e.g., 'sendMessage', 'fetchData')"),
  event: z.string().optional().describe("The DOM event that triggers it"),
  schema: z.string().optional().describe("Input schema for the API call"),
  navigationType: z
    .enum(["link", "router"])
    .optional()
    .describe("Whether navigation uses declarative <Link> or programmatic useRouter().push()"),
  navigationCondition: z
    .enum(["direct", "on_success", "on_condition", "on_error"])
    .optional()
    .describe("Routing strategy condition"),
  targetRoute: z.string().optional().describe("Target URL route path"),
  targetPageId: z.string().optional().describe("ID of the target WebClient page node"),
  conditionCode: z.string().optional().describe("Expression or code for conditional router navigation"),
  targetNodeId: z
    .string()
    .optional()
    .describe(
      "If this event triggers an API call, specify the target service node ID to AUTOMATICALLY create an edge",
    ),
  targetEndpointId: z
    .string()
    .optional()
    .describe(
      "If this event triggers an API call, specify the target endpoint ID on the service node to AUTOMATICALLY create an edge",
    ),
  headers: z.array(parameterSchema).optional(),
  pathParams: z.array(parameterSchema).optional(),
  queryParams: z.array(parameterSchema).optional(),
  requestBody: schemaModelSchema.optional(),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional(),
  simulationCases: z
    .array(simulationCaseSchema)
    .optional()
    .describe("Named repeatable inputs for client-triggered simulations"),
  description: z.string().optional(),
  uiPrompt: z.string().optional(),
  renderMode: z.enum(["server", "client"]).optional(),
  libraries: z.array(z.string()).optional(),
  sseConfig: sseConfigSchema.optional(),
  wsConfig: wsConfigSchema.optional(),
  webRtcConfig: webRtcConfigSchema.optional(),
  pollingConfig: pollingConfigSchema.optional(),
  storeActionBinding: storeActionBindingSchema.optional(),
  storeActionBindings: z.array(storeActionBindingSchema).optional(),
  storageOperationBinding: storageOperationBindingSchema.optional(),
  storageNodeId: z.string().optional(),
  uploadBucketId: z.string().optional(),
  uploadMaxFileSizeMb: z.number().optional(),
  uploadAcceptedMimeTypes: z.union([z.string(), z.array(z.string())]).optional(),
  eventType: z.string().optional(),
  actionSteps: z.array(frontendActionStepSchema).optional(),
  pathParamBindings: z
    .union([
      z.array(navigationPathParamBindingSchema),
      z.record(z.string(), z.string()),
    ])
    .optional(),
  queryParamBindings: z
    .union([
      z.array(navigationQueryParamBindingSchema),
      z.record(z.string(), z.string()),
    ])
    .optional(),
  url: z.string().optional(),
  method: z.string().optional(),
  targetServiceId: z.string().optional(),
  serviceNodeId: z.string().optional(),
  sourceServiceNodeId: z.string().optional(),
  sourceItemName: z.string().optional(),
  sourceEventId: z.string().optional(),
  sourceServiceLabel: z.string().optional(),
  endpointId: z.string().optional(),
  targetEventId: z.string().optional(),
  eventId: z.string().optional(),
  isLangGraph: z.boolean().optional(),
  langGraphTargetNodeId: z.string().optional(),
  type: z.string().optional(),
  actionType: z.string().optional(),
  order: z.number().optional(),
  payloadExpr: z.string().optional(),
  testCases: z.array(simulationTestCaseSchema).optional(),
  eventHandlerConfig: eventHandlerConfigSchema.optional(),
  intervalConfig: z
    .object({
      intervalMs: z.number(),
      runImmediately: z.boolean().optional(),
    })
    .optional(),
  paramChangeConfig: z
    .object({
      watchPathParams: z.array(z.string()).optional(),
      watchQueryParams: z.array(z.string()).optional(),
    })
    .optional(),
  effectConfig: effectConfigSchema.optional(),
  timingConfig: eventTimingConfigSchema.optional(),
  unmountConfig: z
    .object({
      scope: z.enum(["page", "section"]).optional(),
      keepalive: z.boolean().optional(),
      resetStoreNodeIds: z.array(z.string()).optional(),
      triggerEndpointId: z.string().optional(),
    })
    .optional(),
  mountConfig: z
    .object({
      strategy: z.enum(["client", "ssr"]).optional(),
      cacheMode: z.enum(["no-store", "force-cache", "revalidate"]).optional(),
      revalidateSeconds: z.number().optional(),
    })
    .optional(),
});

export const webPageEventSchema = clientEventInputSchema;

export const stateRenderConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    component: z.string().optional(),
    variant: z.enum(["default", "secondary", "outline", "destructive"]).optional(),
    label: z.string().optional(),
    prefix: z.string().optional(),
    suffix: z.string().optional(),
    fallbackText: z.string().optional(),
    formatter: z.enum(["none", "currency", "number", "json", "date"]).optional(),
    clickAction: z.enum(["none", "trigger_event", "copy_to_clipboard", "navigate", "toggle_state"]).optional(),
    targetActionId: z.string().optional(),
    targetRoute: z.string().optional(),
    copyToastMessage: z.string().optional(),
    propMappings: z.record(z.any()).optional(),
  })
  .optional();

export const pageStateItemFieldSchema = z.object({
  name: z.string(),
  type: z.string(),
});

export const gridPlacementBreakpointMobileSchema = z.object({
  mode: z.enum(["auto-stack", "custom"]),
  colStart: z.number().optional(),
  colSpan: z.number().optional(),
  rowStart: z.number().optional(),
  rowSpan: z.number().optional(),
});

export const gridPlacementBreakpointTabletSchema = z.object({
  mode: z.enum(["inherit", "custom"]),
  colStart: z.number().optional(),
  colSpan: z.number().optional(),
  rowStart: z.number().optional(),
  rowSpan: z.number().optional(),
});

export const gridPlacementSchema = z.object({
  colStart: z.number(),
  colSpan: z.number(),
  rowStart: z.number(),
  rowSpan: z.number(),
  mobile: gridPlacementBreakpointMobileSchema.optional(),
  tablet: gridPlacementBreakpointTabletSchema.optional(),
  alignSelf: z.enum(["start", "center", "end", "stretch"]).optional(),
  justifySelf: z.enum(["start", "center", "end", "stretch"]).optional(),
});

export const sectionGridConfigSchema = z.object({
  columns: z.union([z.literal(12), z.literal(24)]).optional(),
  rowUnitPx: z.number().optional(),
  gapPx: z.number().optional(),
  minRows: z.number().optional(),
  maxWidth: z.enum(["full", "7xl", "5xl", "3xl", "md"]).optional(),
  paddingX: z.number().optional(),
  paddingY: z.number().optional(),
  background: z.string().optional(),
  allowOverlap: z.boolean().optional(),
});

export const pageStateObjectSchema = z.object({
  id: z.string().describe("Unique state object ID"),
  name: z.string().describe("State variable / field name"),
  type: z.string().describe("State variable type (e.g. string, number, array, object)"),
  defaultValue: z.any().optional().describe("Default initial value"),
  storeId: z.string().optional().describe("Source Zustand StateStoreNode ID"),
  storeNodeId: z.string().optional().describe("Source Zustand StateStoreNode ID"),
  storeName: z.string().optional().describe("Source Zustand StateStore name"),
  fieldId: z.string().optional().describe("Source field ID within store"),
  storeFieldId: z.string().optional().describe("Alias for source field ID within store"),
  sourceType: z.enum(["store", "hook"]).optional().describe("Origin of this state object (Zustand store or React hook)"),
  hookNodeId: z.string().optional().describe("Source HookNode ID or local:section:<sectionId> for section-local hooks"),
  hookId: z.string().optional().describe("Source hook item ID"),
  hookName: z.string().optional().describe("Display name of the source hook node or section"),
  hookScope: z.enum(["app", "zone", "section"]).optional().describe("Scope of the source hook"),
  hookType: z.string().optional().describe("React hook type (e.g. useState, useMemo, useRef)"),
  customTypeId: z.string().optional().describe("Linked TypesNode item ID or type-entity-<entityId>"),
  customTypeGroupId: z.string().optional().describe("Linked TypesNode group ID"),
  description: z.string().optional().describe("Description of state object"),
  renderConfig: stateRenderConfigSchema.describe("Rendering and interaction configuration for this state variable"),
  itemEvents: z.array(z.any()).optional().describe("Item-level event actions for array state objects"),
  itemKeyField: z.string().optional().describe("Field used as key when mapping array items"),
  itemSchema: z.array(pageStateItemFieldSchema).optional().describe("Schema of array items"),
  isArray: z.boolean().optional(),
  scope: z.string().optional(),
  order: z.number().optional(),
  suggestedComponent: z.string().optional(),
});

export const componentElementBindingSchema = z.object({
  id: z.string(),
  name: z.string(),
  elementType: z.string(),
  label: z.string().optional(),
  placeholder: z.string().optional(),
  variant: z.string().optional(),
  valueStateName: z.string().optional(),
  valueStateId: z.string().optional(),
  valueSourceType: z.enum(["store", "local"]).optional(),
  valueStoreName: z.string().optional(),
  disabledStateName: z.string().optional(),
  disabledStoreName: z.string().optional(),
  loadingStateName: z.string().optional(),
  loadingStoreName: z.string().optional(),
  triggerEvent: z.string().optional(),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  description: z.string().optional(),
  propMappings: z.any().optional(),
  grid: gridPlacementSchema.optional(),
  style: designStyleConfigSchema.optional(),
  stackTier: z.enum(["flow", "elevated", "sticky", "overlay", "toast"]).optional(),
  zOrder: z.number().optional(),
  interactionKind: z.enum(["flow", "expandable", "overlay", "conditional"]).optional(),
  visibilityRule: visibilityRuleSchema.optional(),
  motionPreset: motionPresetSchema.optional(),
  locked: z.boolean().optional(),
  customComponentId: z.string().optional(),
});

export const expandableItemConfigSchema = z.object({
  id: z.string(),
  label: z.string(),
  content: z.string().optional(),
  elements: z.array(componentElementBindingSchema).optional(),
});

export const expandableComponentConfigSchema = z.object({
  defaultExpanded: z.boolean().optional(),
  defaultActiveTabId: z.string().optional(),
  items: z.array(expandableItemConfigSchema).optional(),
});

export const sectionComponentBindingSchema = z.object({
  id: z.string(),
  name: z.string(),
  componentType: z.string(),
  label: z.string().optional(),
  variant: z.string().optional(),
  valueStateName: z.string().optional(),
  valueStateId: z.string().optional(),
  valueSourceType: z.enum(["store", "local"]).optional(),
  valueStoreName: z.string().optional(),
  disabledStateName: z.string().optional(),
  disabledStoreName: z.string().optional(),
  loadingStateName: z.string().optional(),
  loadingStoreName: z.string().optional(),
  triggerEvent: z.string().optional(),
  actionId: z.string().optional(),
  actionName: z.string().optional(),
  description: z.string().optional(),
  propMappings: z.any().optional(),
  elements: z.array(componentElementBindingSchema).optional(),
  grid: gridPlacementSchema.optional(),
  style: designStyleConfigSchema.optional(),
  stackTier: z.enum(["flow", "elevated", "sticky", "overlay", "toast"]).optional(),
  zOrder: z.number().optional(),
  interactionKind: z.enum(["flow", "expandable", "overlay", "conditional"]).optional(),
  visibilityRule: visibilityRuleSchema.optional(),
  motionPreset: motionPresetSchema.optional(),
  overlayConfig: overlayComponentConfigSchema.optional(),
  expandableConfig: expandableComponentConfigSchema.optional(),
  locked: z.boolean().optional(),
  customComponentId: z.string().optional(),
});

export const pageSectionSchema = z.object({
  id: z.string().describe("Unique identifier for this page section / component"),
  name: z.string().describe("Component name / section title"),
  renderMode: z.enum(["server", "client"]).optional().describe("Render mode for this component"),
  loadStrategy: z.enum(["eager", "dynamic", "dynamic-no-ssr"]).optional().describe("Loading strategy"),
  actions: z.array(webPageEventSchema).describe("Interactive actions inside this section"),
  states: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
        defaultValue: z
          .union([z.string(), z.number(), z.boolean(), z.null()])
          .optional(),
        description: z.string().optional(),
      }),
    )
    .optional()
    .describe("Local useState variables inside this section"),
  stateObjects: z
    .array(pageStateObjectSchema)
    .optional()
    .describe("Dynamic Zustand store state objects rendered in this section"),
  hookRefs: z
    .array(
      z.object({
        hookNodeId: z.string(),
        hookId: z.string(),
        hookName: z.string().optional(),
        hookType: z.string().optional(),
        hookScope: z.enum(["app", "zone"]).optional(),
      }),
    )
    .optional()
    .describe("Shared App/Zone HookNode items included in this section/component"),
  localHooks: z
    .array(hookItemSchema)
    .optional()
    .describe("Section-scoped React-specific hooks (useMemo, useCallback, useRef, useReducer, etc.)"),
  componentBindings: z
    .array(sectionComponentBindingSchema)
    .optional()
    .describe("UI component mappings binding state variables and actions"),
  description: z.string().optional().describe("Functional description of what this section does"),
  uiPrompt: z.string().optional().describe("Visual styling and theme prompt for this section"),
  libraries: z.array(z.string()).optional().describe("Third-party libraries used in this section"),
  images: z.array(z.string()).optional(),
  primaryImageUrl: z.string().optional(),
  gridConfig: sectionGridConfigSchema.optional(),
  separateUiAndCode: z.boolean().optional(),
});

export const realtimeConnectionSchema = z.object({
  id: z.string().describe("Unique identifier for this real-time connection"),
  protocol: z
    .enum(["SSE", "WEBSOCKET", "WEBRTC", "POLLING", "API_PUSH"])
    .describe("Delivery protocol for real-time messages"),
  eventName: z.string().optional().describe("Event name or message type to listen for"),
  room: z.string().optional().describe("Broadcast room or channel key for WebSockets"),
  mediaMode: z
    .enum(["data", "audio", "video", "audio-video"])
    .optional(),
  enableDataChannel: z.boolean().optional(),
  enableAudio: z.boolean().optional(),
  enableMic: z.boolean().optional(),
  enableSpeaker: z.boolean().optional(),
  enableVideo: z.boolean().optional(),
  enableCamera: z.boolean().optional(),
  enableScreenShare: z.boolean().optional(),
  enableRemoteVideo: z.boolean().optional(),
  peerRole: z.enum(["peer", "initiator", "responder"]).optional(),
  iceServerUrl: z.string().optional(),
  pollingIntervalMs: z.number().optional().describe("Polling interval in milliseconds"),
  streamUrl: z.string().optional().describe("Stream URL override"),
  description: z.string().optional().describe("Description of real-time listener"),
  sourceServiceNodeId: z.string().optional().describe("ID of service node pushing this stream"),
  sourceServiceLabel: z.string().optional().describe("Label of service node pushing this stream"),
  sourceServiceName: z.string().optional().describe("Name of service pushing this stream"),
  sourceServicePort: z.string().optional().describe("Port of service pushing this stream"),
  sourceEventId: z.string().optional().describe("ID of source event or endpoint"),
  sourceItemName: z.string().optional().describe("Name of endpoint or event pushing this stream"),
  sourceItemType: z.enum(["endpoint", "event"]).optional().describe("Type of pipeline owner"),
  sourceStepName: z.string().optional().describe("Name of pipeline step pushing this stream"),
  sourceStepType: z.string().optional().describe("Type of pipeline step pushing this stream"),
  sourceStepIndex: z.number().optional().describe("Index of pipeline step pushing this stream"),
  storeActionBinding: storeActionBindingSchema.optional(),
  storeActionBindings: z.array(storeActionBindingSchema).optional(),
  subscriptionBindings: z.array(frontendRequestFieldBindingSchema).optional().describe("Parameter and auth mappings to establish subscription"),
  pathParamBindings: z.record(z.string(), z.string()).optional().describe("URL path parameter bindings"),
  queryParamBindings: z.record(z.string(), z.string()).optional().describe("URL query parameter bindings"),
  actionSteps: z.array(frontendActionStepSchema).optional().describe("Sequential action steps to execute on realtime message"),
  isLangGraph: z.boolean().optional().describe("Whether this connection is pushed by a LangGraph agent"),
  langGraphStreamModes: z.array(z.string()).optional().describe("Active stream modes configured in LangGraph invoke step"),
  langGraphStreamingFields: z.array(z.string()).optional().describe("Streamed state channels"),
  langGraphStreamIncludeReasoning: z.boolean().optional().describe("Whether reasoning tokens are included in the stream"),
  langGraphTargetNodeId: z.string().optional().describe("Linked LangGraph agent node ID"),
  socketIo: socketIoStepConfigSchema.optional().describe("Socket.IO v4 configuration derived from websocket_emit"),
  websocketNodeId: z.string().optional().describe("Linked WebSocketNode ID"),
  websocketEmitterId: z.string().optional().describe("Linked emitter ID on the WebSocketNode"),
  webrtcNodeId: z.string().optional().describe("Linked WebRtcNode ID"),
  webrtcEmitterId: z.string().optional().describe("Linked emitter/channel ID on the WebRtcNode"),
});

export const pageUnmountCleanupSchema = z.object({
  enabled: z.boolean().optional(),
  resetStoreIds: z.array(z.string()).optional(),
  resetFields: z
    .array(
      z.object({
        storeId: z.string(),
        storeName: z.string(),
        fieldId: z.string().optional(),
        fieldName: z.string(),
      }),
    )
    .optional(),
  actionSteps: z.array(frontendActionStepSchema).optional(),
  keepalive: z.boolean().optional(),
});

export const webPageDataSchema = simpleDataSchema.extend({
  appName: z.string().optional().describe("Parent web application display name"),
  appSlug: z.string().optional().describe("Parent web application slug (e.g. customer-portal)"),
  showNav: z.boolean().optional(),
  accessType: z
    .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
    .optional()
    .describe("Page access control level"),
  allowedRoles: z.array(z.string()).optional().describe("User roles allowed access"),
  requiredPlans: z.array(z.string()).optional().describe("Subscription plan tiers allowed access"),
  allowedOrgRoles: z.array(z.string()).optional().describe("Organization roles allowed access"),
  redirectTo: z.string().optional().describe("Route path to redirect unauthorized users"),
  isAuthPage: z.boolean().optional().describe("Whether this page is the auth/login page"),
  authNodeId: z.string().optional().describe("Connected AuthNode ID"),
  zoneId: z.string().optional().describe("Connected WebApp zone ID"),
  useZoneDefault: z.boolean().optional().describe("Whether to inherit zone rules or custom override"),
  protectionOverride: protectionRuleSchema.optional().describe("Protection rule override"),
  isWebClient: z.boolean().optional(),
  isRoot: z.boolean().optional(),
  isLayout: z.boolean().optional().describe("Whether this node acts as the route group layout.tsx wrapper"),
  layoutSidebarInitialized: z.boolean().optional().describe("Whether default sidebar component has been initialized for this layout"),
  layoutTopbarInitialized: z.boolean().optional().describe("Whether default topbar component has been initialized for this layout"),
  pageSlug: z.string().optional(),
  path: z.string().optional(),
  route: z.string().optional(),
  targetServerId: z.string().optional(),
  targetRouteId: z.string().optional(),
  headers: z.array(parameterSchema).optional().describe("Custom request headers sent by this web page"),
  pathParams: z.array(parameterSchema).optional().describe("URL path parameters for API requests"),
  queryParams: z.array(parameterSchema).optional().describe("URL query parameters for API requests"),
  requestBody: schemaModelSchema.optional().describe("Request body schema for API calls"),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional().describe("UI mode for request body schema"),
  summary: z.string().optional().describe("Summary description of client API call"),
  requireAuth: z.boolean().optional().describe("Whether Authorization: Bearer <token> is forwarded automatically (defaults to true)"),
  pageSourceCode: z.string().optional().describe("AI-edited TSX source code for this WebClient page"),
  aiEditing: z.boolean().optional().describe("Whether AI agent is actively streaming page edit"),
  events: z.array(clientEventInputSchema).optional(),
  sections: z.array(pageSectionSchema).optional().describe("Sections hierarchy containing actions"),
  stateObjects: z.array(pageStateObjectSchema).optional().describe("Dynamic state objects configured on this page"),
  localHooks: z.array(hookItemSchema).optional().describe("Page-scoped React hooks (useState, useMemo, useEffect, etc.)"),
  realtimeConnections: z.array(realtimeConnectionSchema).optional().describe("Real-time push streams"),
  websocketEnabled: z.boolean().optional().describe("Whether WebSocket client listeners/emitters are enabled on this WebPage"),
  websocketListeners: z
    .array(
      z.object({
        id: z.string(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional()
    .describe("Mapped WebSocketNode client listeners on this WebPage"),
  webrtcEnabled: z.boolean().optional().describe("Whether WebRTC client listeners/emitters are enabled on this WebPage"),
  webrtcListeners: z
    .array(
      z.object({
        id: z.string(),
        webrtcNodeId: z.string().optional(),
        webrtcListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional()
    .describe("Mapped WebRtcNode client listeners on this WebPage"),
  uiPrompt: z.string().optional().describe("Page-level AI prompt"),
  renderMode: z.enum(["server", "client"]).optional().describe("Page-level render mode"),
  customDependencies: z.array(nodeDependencyItemSchema).optional(),
  stackOrder: z.number().optional().describe("User-defined stack order index in hand-of-cards mode"),
  // Storage & Image Upload configuration
  connectedStorageNodeId: z.string().optional(),
  uploadBucketId: z.string().optional(),
  uploadAcceptedMimeTypes: z.array(z.string()).optional(),
  uploadMaxFileSizeMb: z.number().optional(),
  uploadPreviewMode: z.enum(["thumbnail", "none"]).optional(),
  autoGeneratePresignEndpoint: z.boolean().optional(),
  presignEndpointId: z.string().optional(),
  unmountCleanup: pageUnmountCleanupSchema.optional(),
  studioEnabled: z.boolean().optional(),
  separateUiAndCode: z.boolean().optional(),
});

export const webPageDataInputSchema = baseNodeDataSchema.extend({
  description: z.string().optional(),
  appName: z.string().optional(),
  appSlug: z.string().optional(),
  accessType: z
    .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
    .optional(),
  allowedRoles: z.array(z.string()).optional(),
  requiredPlans: z.array(z.string()).optional(),
  allowedOrgRoles: z.array(z.string()).optional(),
  redirectTo: z.string().optional(),
  isAuthPage: z.boolean().optional(),
  authNodeId: z.string().optional(),
  zoneId: z.string().optional(),
  isLayout: z.boolean().optional(),
  layoutSidebarInitialized: z.boolean().optional(),
  layoutTopbarInitialized: z.boolean().optional(),
  useZoneDefault: z.boolean().optional(),
  headers: z.array(parameterInputSchema).optional(),
  pathParams: z.array(parameterInputSchema).optional(),
  queryParams: z.array(parameterInputSchema).optional(),
  requestBody: schemaModelInputSchema.optional(),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional(),
  summary: z.string().optional(),
  requireAuth: z.boolean().optional(),
  pageSourceCode: z.string().optional(),
  aiEditing: z.boolean().optional(),
  events: z.array(clientEventInputSchema).optional(),
  sections: z.array(pageSectionSchema).optional(),
  realtimeConnections: z.array(realtimeConnectionSchema).optional(),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z
    .array(
      z.object({
        id: z.string(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  webrtcEnabled: z.boolean().optional(),
  webrtcListeners: z
    .array(
      z.object({
        id: z.string(),
        webrtcNodeId: z.string().optional(),
        webrtcListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  uiPrompt: z.string().optional(),
  renderMode: z.enum(["server", "client"]).optional(),
  customDependencies: z.array(nodeDependencyItemInputSchema).optional(),
  stackOrder: z.number().optional(),
  // Storage & Image Upload configuration
  connectedStorageNodeId: z.string().optional(),
  uploadBucketId: z.string().optional(),
  uploadAcceptedMimeTypes: z.array(z.string()).optional(),
  uploadMaxFileSizeMb: z.number().optional(),
  uploadPreviewMode: z.enum(["thumbnail", "none"]).optional(),
  autoGeneratePresignEndpoint: z.boolean().optional(),
  presignEndpointId: z.string().optional(),
  unmountCleanup: pageUnmountCleanupSchema.optional(),
  studioEnabled: z.boolean().optional(),
  separateUiAndCode: z.boolean().optional(),
});

// --- WebApp Node ---
export const webAppRouteSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  method: z.string().optional(),
  service: z.string().optional(),
  authRuleId: z.string().optional(),
  accessType: z
    .enum(["public", "private", "role-gated", "payment-gated", "org-gated"])
    .optional(),
  allowedRoles: z.array(z.string()).optional(),
  requiredPlans: z.array(z.string()).optional(),
  allowedOrgRoles: z.array(z.string()).optional(),
  redirectTo: z.string().optional(),
  isAuthPage: z.boolean().optional(),
  events: z.array(clientEventInputSchema).optional(),
});
export type WebAppRoute = z.infer<typeof webAppRouteSchema>;

export const conditionPrimitiveSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("auth"),
    op: z.enum(["signedIn", "signedOut"]),
  }),
  z.object({
    type: z.literal("org"),
    op: z.enum(["required", "notRequired"]),
  }),
  z.object({
    type: z.literal("orgRole"),
    op: z.enum(["in", "notIn"]),
    values: z.array(z.string()),
  }),
  z.object({
    type: z.literal("access"),
    op: z.enum(["granted", "notGranted"]),
  }),
  z.object({
    type: z.literal("subscriptionStatus"),
    op: z.enum(["statusIn", "statusNotIn"]),
    values: z.array(z.enum(["active", "trialing", "past_due", "canceled", "expired"])),
  }),
  z.object({
    type: z.literal("plan"),
    op: z.enum(["in", "notIn"]),
    values: z.array(z.string()),
  }),
  z.object({
    type: z.literal("customClaim"),
    key: z.string(),
    op: z.enum(["eq", "neq", "in", "notIn", "truthy", "falsy"]),
    value: z.union([z.string(), z.number(), z.boolean()]).optional(),
    values: z.array(z.string()).optional(),
  }),
  z.object({
    type: z.literal("serverGuard"),
    entityNodeId: z.string(),
    entityLabel: z.string().optional(),
    dbFunctionId: z.string().optional(),
    entityField: z.string().optional(),
  }),
]);

export const conditionLeafSchema = z.object({
  kind: z.literal("leaf"),
  condition: conditionPrimitiveSchema,
});

export const conditionGroupLevel1Schema = z.object({
  kind: z.literal("group"),
  op: z.enum(["AND", "OR", "NOT"]),
  children: z.array(conditionLeafSchema),
});

export const conditionGroupSchema = z.object({
  kind: z.literal("group"),
  op: z.enum(["AND", "OR", "NOT"]),
  children: z.array(z.union([conditionLeafSchema, conditionGroupLevel1Schema])),
});

export const conditionNodeSchema = z.union([
  conditionLeafSchema,
  conditionGroupSchema,
]);

export const webAppZoneSchema = z.object({
  id: z.string(),
  parentId: z.string().optional(),
  name: z.string(),
  handleId: z.string(),
  accessType: z.enum(["public", "protected"]),
  /** "middleware" = Edge JWT check (default), "server-guard" = server-side DB check */
  protectionMode: z.enum(["middleware", "server-guard"]).optional(),
  /** Server-side guard config — only used when protectionMode = "server-guard" */
  serverGuard: z
    .object({
      entityNodeId: z.string(),
      entityLabel: z.string().optional(),
      checkMode: z.enum(["dbFunction", "columnValue"]),
      dbFunctionId: z.string().optional(),
      dbFunctionName: z.string().optional(),
      entityField: z.string().optional(),
      entityFieldExpectedValue: z.string().optional(),
      param: z.enum(["userId", "sessionToken", "header"]),
      headerName: z.string().optional(),
      requireSession: z.boolean().optional(),
      failRedirect: z.string(),
    })
    .optional(),
  rule: z
    .object({
      id: z.string(),
      scope: z.enum(["zone", "page"]),
      conditions: conditionNodeSchema.optional(),
      redirects: z.record(z.string(), z.string()).optional(),
      customLogic: z
        .object({
          mode: z.enum(["naturalLanguage", "code"]),
          prompt: z.string().optional(),
          code: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
  hasLayout: z.boolean().optional(),
  layoutDescription: z.string().optional(),
  layoutSourceCode: z.string().optional(),
  layoutImageUrl: z.string().optional(),
  layoutImages: z.array(z.string()).optional(),
});

export const globalStoreDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  fields: z.array(globalStoreFieldSchema),
  actions: z.array(globalStoreActionSchema).optional(),
  testCases: z.array(stateStoreTestCaseSchema).optional(),
  storage: z.enum(["memory", "localStorage", "sessionStorage"]).optional(),
  scope: z.enum(["global", "local"]).optional(),
  targetPageId: z.string().optional(),
  disabledDefaultManipulators: z.array(z.string()).optional(),
  deletedDefaultManipulators: z.array(z.string()).optional(),
  customTypes: z.array(customTypeItemSchema).optional(),
});

export const webAppDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    appSlug: z.string().optional(),
    framework: z.string().optional(),
    port: z.union([z.string(), z.number()]).optional(),
    skipDefaultPages: z.boolean().optional(),
    routes: z.array(webAppRouteSchema).optional(),
    zones: z.array(webAppZoneSchema).optional(),
    authMode: z
      .enum(["none", "connected_auth_node", "custom_jwt", "better_auth"])
      .optional(),
    authNodeId: z.string().optional(),
    paymentsNodeId: z.string().optional(),
    emailNodeId: z.string().optional(),
    defaultLoginRoute: z.string().optional(),
    corsOrigins: z.string().optional(),
    showNav: z.boolean().optional(),
    customDependencies: z.array(nodeDependencyItemSchema).optional(),
    envVars: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          description: z.string().optional(),
        }),
      )
      .optional(),
    globalStores: z.array(globalStoreDefinitionSchema).optional(),
    expandedZones: z.array(z.string()).optional(),
    expandedStoreZones: z.array(z.string()).optional(),
    themeTokens: themeDesignTokensSchema.optional(),
    customComponents: z.array(customStudioComponentSchema).optional(),
  })
  .passthrough();
export type WebAppNodeData = z.infer<typeof webAppDataSchema>;

export const serviceWebSocketListenerSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  description: z.string().optional(),
  engine: z.enum(["ws", "socket.io"]).optional(),
  listenerMode: webSocketListenerModeEnum.optional(),
  sourceServiceNodeId: z.string().optional(),
  sourceUrl: z.string().optional(),
  path: z.string().optional(),
  namespace: z.string().optional(),
  rooms: z.array(z.string()).optional(),
  authBindings: z.record(z.string()).optional(),
  queryBindings: z.record(z.string()).optional(),
  autoConnect: z.boolean().optional(),
  reconnect: z.boolean().optional(),
  reconnectIntervalMs: z.number().optional(),
  ackEnabled: z.boolean().optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
  pipelineSteps: z.array(pipelineStepSchema).optional(),
  /** Metadata cached for derived upstream WebSocket / realtime connections */
  sourceStepId: z.string().optional(),
  sourceItemId: z.string().optional(),
  sourceItemName: z.string().optional(),
  sourceItemType: z.enum(["endpoint", "event"]).optional(),
  sourceServiceLabel: z.string().optional(),
  websocketNodeId: z.string().optional(),
  websocketListenerId: z.string().optional(),
});

export const serviceWebSocketListenerInputSchema = serviceWebSocketListenerSchema
  .omit({ pipelineSteps: true, payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    name: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
    pipelineSteps: z.array(pipelineStepInputSchema).optional(),
  })
  .passthrough();

export const serviceWebRtcListenerSchema = z.object({
  id: z.string(),
  name: z.string().default(""),
  description: z.string().optional(),
  signalingTransport: z.enum(["websocket", "http-sse"]).optional(),
  listenerMode: webRtcListenerModeEnum.optional(),
  sourceServiceNodeId: z.string().optional(),
  sourceUrl: z.string().optional(),
  path: z.string().optional(),
  rooms: z.array(z.string()).optional(),
  dataChannelLabel: z.string().optional(),
  payloadSchema: schemaModelSchema.optional(),
  ackSchema: schemaModelSchema.optional(),
  pipelineSteps: z.array(pipelineStepSchema).optional(),
  sourceStepId: z.string().optional(),
  sourceItemId: z.string().optional(),
  sourceItemName: z.string().optional(),
  sourceItemType: z.enum(["endpoint", "event"]).optional(),
  sourceServiceLabel: z.string().optional(),
  webrtcNodeId: z.string().optional(),
  webrtcListenerId: z.string().optional(),
});

export const serviceWebRtcListenerInputSchema = serviceWebRtcListenerSchema
  .omit({ pipelineSteps: true, payloadSchema: true, ackSchema: true })
  .extend({
    id: z.string().optional(),
    name: z.string().optional(),
    payloadSchema: schemaModelInputSchema.optional(),
    ackSchema: schemaModelInputSchema.optional(),
    pipelineSteps: z.array(pipelineStepInputSchema).optional(),
  })
  .passthrough();

export const serviceDataSchema = baseNodeDataSchema
  .extend({
    serviceFolder: z.string().optional(),
    description: z.string().optional(),
    techStack: z.string().optional(),
    port: z.string().optional(),
    grpcPort: z.string().optional(),
    interServiceProtocol: z
      .enum([INTER_SERVICE_PROTOCOL_HTTP, INTER_SERVICE_PROTOCOL_GRPC])
      .optional(),
    cors: z.boolean().optional(),
    enableWebSocket: z.boolean().optional(),
    enableSse: z.boolean().optional(),
    enableRealtime: z.boolean().optional(),
    webSocketListeners: z.array(serviceWebSocketListenerSchema).optional(),
    webRtcListeners: z.array(serviceWebRtcListenerSchema).optional(),
    realtimeConnections: z.array(realtimeConnectionSchema).optional(),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z
    .array(
      z.object({
        id: z.string(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  webrtcEnabled: z.boolean().optional(),
  webrtcListeners: z
    .array(
      z.object({
        id: z.string(),
        webrtcNodeId: z.string().optional(),
        webrtcListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),

    corsOrigins: z.string().optional(),
    rateLimit: z.string().optional(),
    baseUrl: z.string().optional(),
    endpoints: z.array(endpointSchema).optional(),
    consumedEvents: z.array(consumedEventSchema).optional(),
    publishedEvents: z.array(publishedEventSchema).optional(),
    inputs: z.array(resourceItemSchema).optional(),
    outputs: z.array(resourceItemSchema).optional(),
    logic: z.array(resourceItemSchema).optional(),
    routeGroups: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          basePath: z.string(),
          endpoints: z.array(endpointSchema),
        }),
      )
      .optional(),
    /** Local data-transformation helper functions attached to this service */
    transformerHelpers: z.array(transformerHelperSchema).optional(),
    customDependencies: z.array(nodeDependencyItemSchema).optional(),
    expandedStepStacks: z.array(z.string()).optional(),
    envVars: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          description: z.string().optional(),
        }),
      )
      .optional(),
  })
  .strict();
export type ServiceNodeData = z.infer<typeof serviceDataSchema>;

export const serviceDataInputSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    techStack: z.string().optional(),
    port: z.string().optional(),
    grpcPort: z.string().optional(),
    interServiceProtocol: z
      .enum([INTER_SERVICE_PROTOCOL_HTTP, INTER_SERVICE_PROTOCOL_GRPC])
      .optional(),
    cors: z.boolean().optional(),
    enableWebSocket: z.boolean().optional(),
    enableSse: z.boolean().optional(),
    enableRealtime: z.boolean().optional(),
    webSocketListeners: z.array(serviceWebSocketListenerInputSchema).optional(),
    webRtcListeners: z.array(serviceWebRtcListenerInputSchema).optional(),
    realtimeConnections: z.array(realtimeConnectionSchema).optional(),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z
    .array(
      z.object({
        id: z.string(),
        websocketNodeId: z.string().optional(),
        websocketListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),
  webrtcEnabled: z.boolean().optional(),
  webrtcListeners: z
    .array(
      z.object({
        id: z.string(),
        webrtcNodeId: z.string().optional(),
        webrtcListenerId: z.string().optional(),
        eventName: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .optional(),


    corsOrigins: z.string().optional(),
    rateLimit: z.string().optional(),
    baseUrl: z.string().optional(),
    endpoints: z.array(endpointInputSchema).optional(),
    consumedEvents: z.array(consumedEventInputSchema).optional(),
    publishedEvents: z.array(publishedEventInputSchema).optional(),
    inputs: z
      .array(
        z.object({ id: z.string().optional(), name: z.string() }).passthrough(),
      )
      .optional(),
    outputs: z
      .array(
        z.object({ id: z.string().optional(), name: z.string() }).passthrough(),
      )
      .optional(),
    logic: z
      .array(
        z.object({ id: z.string().optional(), name: z.string() }).passthrough(),
      )
      .optional(),
    routeGroups: z
      .array(
        z
          .object({
            id: z.string().optional(),
            name: z.string(),
            basePath: z.string(),
            endpoints: z.array(endpointInputSchema),
          })
          .passthrough(),
      )
      .optional(),
    /** Local data-transformation helper functions attached to this service */
    transformerHelpers: z.array(transformerHelperInputSchema).optional(),
    customDependencies: z.array(nodeDependencyItemInputSchema).optional(),
    expandedStepStacks: z.array(z.string()).optional(),
  })
  .passthrough();

export const workerTaskTriggerSchema = z.object({
  id: z.string(),
  type: z.enum(["event", "cron"]),
  value: z.string().optional(),
});
export type WorkerTaskTrigger = z.infer<typeof workerTaskTriggerSchema>;

export const workerTaskSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  triggers: z.array(workerTaskTriggerSchema).optional(),
  inputSchema: schemaModelSchema.optional(),
  outputSchema: schemaModelSchema.optional(),
  retryPolicy: z.string().optional(),
  timeout: z.string().optional(),
});
export type WorkerTask = z.infer<typeof workerTaskSchema>;

// --- Worker Node ---
export const workerDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    // Core Resources
    tasks: z.array(workerTaskSchema).optional(),
    // Implementation
    queueSources: z.array(z.string()).optional(), // IDs of broker nodes it pulls from
    // Configuration (Advanced)
    concurrency: z.number().optional(),
    retryPolicy: z
      .enum(["NONE", "EXPONENTIAL_BACKOFF", "FIXED_INTERVAL"])
      .optional(),
    maxRetries: z.number().optional(),
    // Tags
    tags: z.array(z.string()).optional(),
    expandedStepStacks: z.array(z.string()).optional(),
  })
  .strict();
export type WorkerNodeData = z.infer<typeof workerDataSchema>;

// --- Serverless Function Node ---
export const serverlessDataSchema = baseNodeDataSchema
  .extend({
    description: z.string().optional(),
    // Core Resources
    endpoints: z.array(endpointSchema).optional(),
    // Implementation
    triggerType: z.enum(["HTTP", "Event", "CRON", "Queue"]).optional(),
    runtime: z.string().optional(), // "nodejs20.x", "python3.12", "go1.x"
    // Configuration (Advanced)
    memoryMb: z.number().optional(),
    timeoutSec: z.number().optional(),
    // Tags
    tags: z.array(z.string()).optional(),
    expandedStepStacks: z.array(z.string()).optional(),
  })
  .strict();
export type ServerlessNodeData = z.infer<typeof serverlessDataSchema>;
