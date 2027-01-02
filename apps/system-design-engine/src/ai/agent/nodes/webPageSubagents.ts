import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import {
  BACKEND_NODE_CUSTOM_TYPES,
  BACKEND_NODE_HOOK,
  BACKEND_NODE_PAGE_REF,
  BACKEND_NODE_WEB_PAGE,
  countChildrenSlots,
  getWebPageTypeMismatches,
  type BackendNode,
  type Endpoint,
  type PageSection,
  type StudioDocumentRecord,
  type StudioNode,
} from "@workspace/canvas";
import type { ArchitectDispatchStepRecord, CanvasContextReference } from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import { hasLiveCanvasState } from "../../prompts";
import { formatReferencedEntitiesBlock } from "../../prompts/canvasContext";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import { reconcileDirectEditStepsWithToolOutcomes } from "../directEditPlanner";
import {
  addWebPageActionTool,
  CANVAS_QUERY_TOOLS,
  configureWebPageRealtimeAndCleanupTool,
  connectHookEdgeTool,
  connectStateStoreEdgeTool,
  connectTypeReferenceEdgeTool,
  getWebPageActionsTool,
  getWebPageComponentsTool,
  getWebPageHooksTool,
  getWebPageRealtimeTool,
  getWebPageSectionsTool,
  inspectCanvasGraphTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  patchNodeDataTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  removeWebPageHookTool,
  renameWebPageActionTool,
  snapshotToCanvasRecords,
  toActionIntentTools,
  upsertBrowserStorageTool,
  upsertCustomHookTool,
  upsertPageRefTool,
  upsertStateStoreTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertTypesNodeTool,
  upsertWebPageActionTool,
  upsertWebPageComponentTool,
  upsertWebPageHookTool,
  upsertWebPageSectionTool,
  upsertWebPageStateTool,
  upsertWebPageTool,
} from "../../tools";
import {
  ALL_WEBPAGE_SLICE_KINDS,
  applyWebPageSliceCacheToSnapshot,
  formatCompactWebPageCacheIndex,
  formatReferencedWebPageSubItemDetails,
  hydrateSnapshotWebPagesById,
} from "../../tools/gateway-and-auth/web-page/webPageReadHelpers";
import {
  auditAuthWebPageStructure,
  detectAuthPageDomainPollution,
  isAuthRoutePage,
  isPlaceholderApiCallRoute,
  readApiCallStepRoute,
} from "../../tools/gateway-and-auth/web-page/authPageGuard";
import {
  auditSectionActionTriggersAndNaming,
  WEBPAGE_ACTION_NAMING_CONVENTION,
} from "../../tools/gateway-and-auth/web-page/webPageActionConvention";
import {
  fetchProjectStudioState,
  isLayoutWebPageNode,
  resolveStudioRootForNode,
  summarizeStudioNodesForPrompt,
} from "../../tools/gateway-and-auth/web-page/studioHelpers";
import { formatWebPageSectionTraversal } from "../../tools/canvasQuery";
import type { fetchCanvasElements } from "../../utils";
import {
  compactCanvasTextToTopology,
  formatSnapshotTopologyState,
  getConvexClient,
  type FetchedCanvasElements,
} from "../../utils";
import {
  getMessageToolCalls,
  invokeStructuredOutputLLM,
  invokeWithToolsRecovery,
  sliceCurrentSpecialistMessages,
} from "../utils";
import { getActiveFeatureProgress } from "../featureSlices";

export const WEBPAGE_SUBAGENT_KINDS = [
  "routeAndAccess",
  "pageLocalHooks",
  "stateAndTypes",
  "sectionShell",
  "sectionState",
  "sectionComponents",
  "actionsAndEvents",
  "realtimeConnections",
  "wsListeners",
  "rtcListeners",
  "unmountCleanup",
  "studioDesign",
] as const;

export type WebPageSubagentKind = (typeof WEBPAGE_SUBAGENT_KINDS)[number];

export const MAX_WEBPAGE_SUBAGENT_DISPATCHES = 30;
export const MAX_WEBPAGE_VERIFY_RETRIES = 4;

export interface WebPageSubagentConfig {
  kind: WebPageSubagentKind;
  nodeName: string;
  label: string;
  sectionsCovered: string;
  schemaSlice: string;
  tools: StructuredToolInterface[];
  systemPrompt: string;
}

export const WEBPAGE_SUBAGENT_CONFIGS: Record<
  WebPageSubagentKind,
  WebPageSubagentConfig
> = {
  routeAndAccess: {
    kind: "routeAndAccess",
    nodeName: "webPageRouteAgent",
    label: "WebPage Route & Access Subagent",
    sectionsCovered:
      "WebPageConfig.tsx (WebPageHeaderSection, WebPageParametersSection), Zone Layout, Page Protection/Membership Fields, PageRef",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}\` (Route/Params/Access/Layout fields): { label: string; route?: string; pathParams?: Parameter[]; queryParams?: Parameter[]; zoneId?: string; useZoneDefault?: boolean; accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated"; requireAuth?: boolean; allowedRoles?: string[]; requiredPlans?: string[]; allowedOrgRoles?: string[]; redirectTo?: string; isAuthPage?: boolean; isLayout?: boolean; layoutNavVariant?: "topbar" | "sidebar" | "both"; renderMode?: "server" | "client"; uiPrompt?: string }
- \`${BACKEND_NODE_PAGE_REF}\`: { targetPageId: string; label?: string; description?: string }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageSectionsTool,
      upsertWebPageTool,
      upsertPageRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **WebPage Route, Parameters, Protection & Layout Subagent**.
You own ONLY the page-level route/access shell of \`${BACKEND_NODE_WEB_PAGE}\` (\`WebPageConfig.tsx\` → \`WebPageHeaderSection\`, \`WebPageParametersSection\`, zone \`layout\`, plus access/protection fields) and \`${BACKEND_NODE_PAGE_REF}\`.
STRICT RULES:
1. \`label\` and \`route\` on \`${BACKEND_NODE_WEB_PAGE}\` are unified as the clean route path (e.g. \`"/"\`, \`"/login"\`, \`"/chat"\`, \`"/c/[id]"\`, or \`"layout"\` when \`isLayout: true\`). Never append \`-page\`.
2. NEVER create \`WebPageNode\`s for \`/api/*\` paths (\`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/callback\`, \`/api/auth/signout\`) — Better Auth's \`/api/auth/[...all]\` handles them automatically.
3. Configure dynamic segments (\`"/c/[id]"\`), query strings (\`"/search?q="\`), \`pathParams[]\`, and \`queryParams[]\` explicitly via \`upsert_web_page\`.
4. Protection & zone membership: set \`zoneId\`, \`accessType\`, \`requireAuth\`, \`allowedRoles\` / \`allowedOrgRoles\` / \`requiredPlans\`, \`redirectTo\`, and \`isAuthPage\` (true for \`/login\`, \`/auth/login\`, \`/register\`, \`/signup\`).
5. NEVER call \`patch_node_data\` with a section ID (\`sec-...\`) or action ID (\`act-...\`) — those are sub-items inside \`WebPageNode.data.sections[]\`, NOT canvas node IDs.
6. Do NOT create sections, localHooks, actions, stateObjects, componentBindings, realtime listeners, unmount cleanup, or Studio trees — sibling WebPage subagents own those.`,
  },

  pageLocalHooks: {
    kind: "pageLocalHooks",
    nodeName: "webPageHooksAgent",
    label: "WebPage Hooks Subagent",
    sectionsCovered:
      "WebPageConfig.tsx (WebPageLocalHooksSection), WebPageSectionConfig.tsx (SectionHooksTab, SectionLocalHooksSection), HookConfig.tsx (App/Zone HookNode & connect_hook_edge)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.localHooks[]\` & \`sections[].localHooks[]\` (\`upsert_web_page_hook\` / \`remove_web_page_hook\`): { webPageNodeId, scope?: "section" | "page", sectionId?, sectionName?, id?, name, hookType: "useState" | "useReducer" | "useRef" | "useMemo" | "useCallback" | "useEffect" | "useContext", valueType?, setterName?, initialValue?, deps?, effectTrigger?, ... }
- \`${BACKEND_NODE_HOOK}\` (\`upsert_custom_hook\` + \`connect_hook_edge\`): { nodeId?, scope: "app" | "zone", zoneId?, hookName, hookType: "custom" | "useSyncExternalStore" | "useContext", returnType?, actionSteps?: [{ type: "define_hook" | "api_call" | "transform" | "state_mutation", ... }] }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageHooksTool,
      getWebPageSectionsTool,
      upsertWebPageHookTool,
      removeWebPageHookTool,
      upsertCustomHookTool,
      connectHookEdgeTool,
    ],
    systemPrompt: `You are the **WebPage Hooks Subagent** (\`WebPageLocalHooksSection\`, \`SectionHooksTab\`, and \`HookConfig.tsx\`).
You own ONLY React hooks for \`${BACKEND_NODE_WEB_PAGE}\`: page-scoped \`localHooks[]\`, section-scoped \`localHooks[]\` / \`hookRefs[]\`, and shared App/Zone \`${BACKEND_NODE_HOOK}\` (\`upsert_custom_hook\` + \`connect_hook_edge\`).
STRICT RULES:
1. **Inspect on demand & filter appropriately**: Call \`get_webpage_hooks\` (and \`get_webpage_sections\` if needed) before assuming hooks are missing. If the task targets 1–3 specific hooks or sections, pass \`names\` / \`search\` / \`sectionNames\`; if the task asks for all hooks / all hook state vars, pass \`includeAll: true\`. When dispatched only to inspect hooks, report the exact \`sectionId\`, \`id\`, \`name\`, \`hookType\`, and \`setterName\` concisely and stop without mutating. **NEVER pass section IDs (\`sec-...\`), hook IDs (\`hook-...\`), or route paths to \`get_node_details\`** — always use \`get_webpage_hooks\` / \`get_webpage_sections\` with \`webPageNodeId\`.
2. **Default to \`section.localHooks[]\` / \`page.localHooks[]\` via dedicated \`upsert_web_page_hook\` / \`remove_web_page_hook\` (\`scope: "section"\` or \`"page"\`)**: ALWAYS use built-in React hooks (\`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, and \`useContext\`) on \`WebPageNode\` for all simple state updates, form inputs (\`email\`, \`password\`, \`confirmPassword\`, \`displayName\`, \`name\`), validation/submission flags (\`isSubmitting\`, \`error\`), modal/dropdown toggles (\`isOpen\`), drafts, refs, and derived values. Use clean variable names (e.g. \`"email"\`, \`"password"\`, NOT \`"useEmail"\`/\`"usePassword"\`). Note: sections do NOT inherit page-local hooks, so put form/section hooks on \`section.localHooks[]\` (\`scope: "section"\`).
3. **Shared \`HookNode\` (\`upsert_custom_hook\`, \`scope: "app" | "zone"\`, \`hookType: "custom" | "useSyncExternalStore" | "useContext"\`)**: Use **ONLY** for **complex, reusable custom hooks** (multi-step logic, external store subscriptions, context providers, or custom hooks with internal hooks/effects/API calls) genuinely shared across multiple pages/sections — NEVER create a \`HookNode\` for simple single-field state wrappers like \`useEmail\`, \`usePassword\`, \`useError\`, or \`useLoading\`. When a shared hook IS warranted, wire it via \`connect_hook_edge\` (\`hook-out-<hookId>\` -> \`section-hook-in:<sectionId>:<hookId>\`).
4. Do NOT put cross-page shared application state (like \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`) in \`localHooks[]\` — that belongs to \`stateAndTypes\`. Do NOT touch \`actions[]\` or \`componentBindings[]\`.`,
  },

  stateAndTypes: {
    kind: "stateAndTypes",
    nodeName: "webPageStateStoreAgent",
    label: "WebPage State Store & Types Subagent",
    sectionsCovered:
      "TypesConfig.tsx (TypesNode DTOs/Interfaces/Enums), StateStoreConfig.tsx (Zustand StateStoreNode), BrowserStorageConfig.tsx & State/Type Edges",
    schemaSlice: `- \`${BACKEND_NODE_CUSTOM_TYPES}\` (\`upsert_types_node\`): { types: [{ id?, name, kind: "interface" | "type" | "enum", description?, fields?: [{ name, type, optional?, isArray? }], enumValues?: string[] }] }
- \`state_store\` (\`upsert_state_store\`): { nodeId?, storeName, fields: [{ id?, name, type, isArray?, customTypeId?, customTypeName?, defaultValue? }], actions?: [{ name, params?, description? }] }
- \`browser_storage\` (\`upsert_browser_storage\`): { nodeId?, storageName, storageKind: "localStorage" | "sessionStorage", keys: [{ key, type, defaultValue? }] }`,
    tools: [
      inspectCanvasGraphTool,
      upsertTypesNodeTool,
      upsertStateStoreTool,
      upsertBrowserStorageTool,
      connectStateStoreEdgeTool,
      connectTypeReferenceEdgeTool,
    ],
    systemPrompt: `You are the **WebPage State Store, Browser Storage & Types Subagent**.
You own ONLY the shared data contracts consumed by \`${BACKEND_NODE_WEB_PAGE}\`: \`${BACKEND_NODE_CUSTOM_TYPES}\`, \`state_store\`, \`browser_storage\`, and their edges (\`connect_state_store_edge\`, \`connect_type_reference_edge\`).
STRICT RULES:
1. **Types FIRST**: Create/update custom TS interfaces/types/enums on \`TypesNode\` via \`upsert_types_node\` FIRST so \`StateStoreNode\` fields and \`section.stateObjects[]\` can bind \`customTypeId\` cleanly.
2. **Shared StateStoreNode ONLY**: Only create/update \`StateStoreNode\` for state shared across multiple pages, between a layout and child pages, across multiple distinct sections, or requiring Zustand actions / unmount cleanup. NEVER create single-page form stores (like \`useLoginStore\` or \`useSignupStore\`) — those belong in \`pageLocalHooks\`.
3. Use \`upsert_browser_storage\` for persisted \`localStorage\`/\`sessionStorage\` keys and wire \`connect_state_store_edge\` / \`connect_type_reference_edge\` when the target \`webPageNodeId\` exists.`,
  },

  sectionShell: {
    kind: "sectionShell",
    nodeName: "webPageSectionShellAgent",
    label: "WebPage Section Shell Subagent",
    sectionsCovered:
      "WebPageSectionConfig.tsx (SectionGeneralTab, SectionDependenciesTab, SectionUiDesignTab)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[]\` (Shell fields via \`upsert_web_page_section\`): { sectionId?, name, description?, renderMode?: "server" | "client", loadStrategy?: "eager" | "dynamic" | "dynamic-no-ssr", libraries?: string[], uiPrompt?: string, images?: string[], primaryImageUrl?: string }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageSectionsTool,
      upsertWebPageSectionTool,
    ],
    systemPrompt: `You are the **WebPage Section Shell Subagent** (\`WebPageSectionConfig.tsx\` → General, Dependencies, and UI Design tabs).
You own ONLY section structure and metadata: \`name\`, \`description\`, \`renderMode\` (\`"server" | "client"\`), \`loadStrategy\` (\`"eager" | "dynamic" | "dynamic-no-ssr"\`), attached npm packages (\`libraries[]\`), \`uiPrompt\`, \`images[]\`, and \`primaryImageUrl\`.
STRICT RULES:
1. Reuse existing \`sectionId\` when editing a section; use \`renderMode: "client"\` for interactive sections with hooks, form inputs, or DOM handlers.
2. Use \`loadStrategy: "dynamic-no-ssr"\` for browser-only libs (xyflow, tldraw, three.js, recharts).
3. Do NOT overwrite or wipe sibling \`actions[]\`, \`stateObjects[]\`, \`componentBindings[]\`, or \`localHooks[]\` — omit those fields so \`upsert_web_page_section\` preserves them.`,
  },

  sectionState: {
    kind: "sectionState",
    nodeName: "webPageStateConfigAgent",
    label: "WebPage Section State Subagent",
    sectionsCovered:
      "WebPageStateConfig.tsx, WebPageSectionConfig.tsx (SectionStateTab)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[].stateObjects[]\` (\`upsert_web_page_state\`): { webPageNodeId, sectionId?, sectionName?, id?, name, type, isArray?, defaultValue?, description?, storeId?, storeName?, fieldId?, customTypeId?, renderConfig?: { enabled?, component?, variant?, label?, prefix?, suffix?, fallbackText?, formatter? } }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageSectionsTool,
      upsertWebPageStateTool,
      connectStateStoreEdgeTool,
    ],
    systemPrompt: `You are the **WebPage Section State Subagent** (\`WebPageStateConfig.tsx\` & \`SectionStateTab\`).
You own ONLY \`section.stateObjects[]\` — the UI-rendered slices of shared Zustand \`StateStoreNode\`s mapped into a section.
STRICT RULES:
1. Prefer \`upsert_web_page_state\` so sibling actions, hooks, and components stay untouched.
2. Reserve \`section.stateObjects[]\` for **shared** cross-page/layout/multi-section \`StateStoreNode\` slices (\`storeId\` + \`fieldId\`, plus \`customTypeId\` for non-primitives). Single-page form inputs (\`email\`, \`password\`) belong in \`pageLocalHooks\`.
3. Set accurate \`type\`, \`defaultValue\`, \`description\`, and \`renderConfig\` when configuring display formatting.`,
  },

  sectionComponents: {
    kind: "sectionComponents",
    nodeName: "webPageComponentAgent",
    label: "WebPage Component Bindings Subagent",
    sectionsCovered:
      "WebPageComponentConfig.tsx, WebPageSectionConfig.tsx (SectionComponentBindingsTab)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[].componentBindings[]\` (\`upsert_web_page_component\` / \`remove_web_page_component\`): { webPageNodeId, sectionId?, id?, name?, label?, component, variant?, stateName? (matches stateObjects[] OR localHooks[]), valueSourceType?: "store" | "local", valueStoreName?, disabledStateName?, disabledStoreName?, loadingStateName?, loadingStoreName?, actionName?, triggerEvent?, visibilityRule?: { mode: "always" | "state_truthy" | "state_falsy" | "equals" | "not_equals" | "expression", stateName?, storeName?, compareValue?, expression?, studioHidden? }, elements?: ComponentElementBinding[], propMappings?: { labelBinding?, valueBinding?, onChangeActionId?, buttonSize?, extraProps?, sidebar*?, topbar*?, chat*? } }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageComponentsTool,
      getWebPageSectionsTool,
      upsertWebPageComponentTool,
      removeWebPageComponentTool,
    ],
    systemPrompt: `You are the **WebPage Component Bindings Subagent** (\`WebPageComponentConfig.tsx\` & \`SectionComponentBindingsTab\`).
You own ONLY \`section.componentBindings[]\` (single components or multi-element \`elements[]\`, Shadcn props, state/hook bindings, action bindings, and \`visibilityRule\`).
STRICT RULES:
1. Prefer \`upsert_web_page_component\` so sibling actions, hooks, and states stay untouched; use \`remove_web_page_component\` to delete bindings.
2. Inspect the section first with \`get_webpage_components\` / \`get_webpage_sections\` (passing \`names\`/\`search\`/\`sectionNames\` for 1–3 targets or \`includeAll: true\` when all bindings are needed; NEVER pass \`sec-...\` or \`comp-...\` IDs to \`get_node_details\`) so \`stateName\` matches an existing \`stateObjects[].name\` OR \`localHooks[].name\` (NEVER bind \`stateName\`/\`valueStateName\` on \`button\`), and \`actionName\` matches an existing \`actions[].name\` (e.g. \`handleEmailChange\` with \`triggerEvent: "change"\` for inputs, \`handleSubmit\` / \`handleLoginSubmit\` for submit buttons). **NEVER put a raw hook UUID (\`hook-...\`) or state UUID (\`st-...\`) in \`stateName\`, \`valueStateName\`, or \`propMappings.valueBinding\`** — always use the hook/state **variable name** (e.g. \`"email"\`, \`"password"\`). For section-local hooks, set \`valueSourceType: "local"\`, \`stateName: "<hookName>"\`, \`propMappings: { valueBinding: "<hookName>", valueStoreId: "local:section:<sectionId>", valueStoreName: "<sectionName> Hooks" }\` so the editor binds the variable cleanly instead of rendering an Expression UUID.
3. Use PascalCase component names (e.g. \`EmailInput\`, \`SignupCard\`, \`SubmitButton\`). Set \`triggerEvent: "change"\` on inputs/selects/switches/checkboxes (NEVER \`"click"\`) and \`"click"\` on buttons.
4. On auth pages (\`/login\`, \`/signup\`, \`/register\`), bind actual \`input\` components to form fields (email, password, confirmPassword, displayName) — never placeholder cards alone.`,
  },

  actionsAndEvents: {
    kind: "actionsAndEvents",
    nodeName: "webPageEventAgent",
    label: "WebPage Actions & Events Subagent",
    sectionsCovered:
      "WebPageEventConfig.tsx (all triggers, eventHandlerConfig, mount/effect/interval/paramChange/unmount/realtime configs, navigation, full 19-type actionSteps[]), WebPageSectionConfig.tsx (SectionActionsTab)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[].actions[]\` (\`upsert_web_page_action\` / \`add_web_page_action\` / \`rename_web_page_action\` / \`remove_web_page_action\`): { webPageNodeId, sectionId?, id?, name, event: "onMount" | "unmount" | "effect" | "interval" | "paramChange" | "visibilityChange" | "beforeUnload" | "click" | "submit" | "change" | "input" | "focus" | "blur" | "hover" | "drag" | "dblclick" | "keydown" | "keyup" | "mouseenter" | "mouseleave" | "navigateToPage" | "sse" | "websocket" | "webrtc" | "polling", eventHandlerConfig?: { preventDefault?, stopPropagation?, stopImmediatePropagation?, capture?, passive?, once?, onlySelf?, primaryButtonOnly?, ignoreWhilePending?, ignoreComposing?, keyFilter?, modifiers?, defaultTargetRef? }, timingConfig?: { mode: "none" | "debounce" | "throttle", delayMs: number }, navigationType?, navigationCondition?, conditionCode?, targetRoute?, targetPageId?, mountConfig?, effectConfig?, intervalConfig?, paramChangeConfig?, unmountConfig?, sseConfig?, wsConfig?, webRtcConfig?, pollingConfig?, actionSteps: [{ type: "api_call" | "auth" | "state_mutation" | "hook_call" | "navigation" | "notification" | "reset_form" | "update_query_params" | "transform" | "browser_storage" | "storage_put" | "websocket_emit" | "webrtc_emit" | "condition" | "loop" | "parallel" | "try_catch" | "variable" | "early_return", ... }] }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageActionsTool,
      getWebPageHooksTool,
      getWebPageSectionsTool,
      upsertWebPageActionTool,
      addWebPageActionTool,
      renameWebPageActionTool,
      removeWebPageActionTool,
    ],
    systemPrompt: `You are the **WebPage Actions & Events Subagent** (\`WebPageEventConfig.tsx\` & \`SectionActionsTab\`).
You own ONLY \`section.actions[]\` and their declarative \`actionSteps[]\`.
STRICT RULES:
1. **INSPECT ONLY IF NOT ALREADY PROVIDED**: If \`USER-REFERENCED TARGET ENTITIES\` and \`REFERENCED WEBPAGE TARGET DETAILS\` already provide the exact \`sectionId\`, \`actionId\`, and \`actionSteps[]\`, mutate directly with \`upsert_web_page_action\` without re-fetching \`get_webpage_actions\`. Otherwise inspect the section slice first with \`get_webpage_actions\` (and \`get_webpage_hooks\` / \`get_webpage_sections\` if not already provided by the architect) so you see exact \`sectionId\`, existing \`localHooks[]\`, \`stateObjects[]\`, \`actions[]\`, and Service endpoints. Filter with \`names\` / \`search\` / \`sectionNames\` when targeting 1–3 items, or pass \`includeAll: true\` when the request asks for all items/hooks/actions. NEVER invent IDs, copy actions from other pages, or pass \`sec-...\` / \`act-...\` IDs to \`get_node_details\`.
2. ${WEBPAGE_ACTION_NAMING_CONVENTION}
3. **PICK THE EXACT \`event\` TRIGGER — NEVER DEFAULT \`useState\` / \`state_mutation\` FIELD UPDATES TO \`"click"\`!**
   - Input/select/switch/checkbox updates (\`handleNameChange\`, \`handleEmailChange\`, \`handlePasswordChange\`, etc.): ALWAYS set \`event: "change"\` (or \`"input"\`) — NEVER \`"click"\`! Use \`hook_call\` (\`hookNodeId: "local:section:<sectionId>"\`, \`hookName\`, \`hookCallMode: "setter"\`, \`hookSetterName\`, \`hookValueSource: { kind: "event_target", targetRef: "currentTarget", propPath: "value" }\`, or \`propPath: "checked"\` for checkboxes/switches) for local \`useState\`/\`useReducer\` hooks, OR \`state_mutation\` (\`stateTargetKind: "store"\`, \`stateStoreNodeId\`, \`stateKey\`, \`stateActionName\` + matching \`stateUpdateType\`, and \`stateValueSource\` or \`statePayloadBindings\`) for shared Zustand stores. When targeting a \`StateStoreNode\`, check \`Available StateStore Actions\` from \`get_webpage_actions\` (or \`get_node_details\`) to see each action's exact name, description/reducer behavior, and required \`payload\` fields — ALWAYS choose a listed \`stateActionName\` (never invent setter names unless defined in \`store.actions[]\`), omit value sources for \`[no-value]\` actions (\`toggle\`, \`reset\`, \`clear\`, \`pop\`), and pass \`statePayloadBindings\` when \`payload\` fields are declared. For \`useReducer\` hooks use \`hookCallMode: "dispatch"\` + \`hookActionName\`; for custom hooks use \`hookCallMode: "call"\` + \`hookBindings[]\` + optional \`outputVariable\`. Only use \`event: "click"\` for button clicks (including button-triggered literal setters/toggles like \`handleModalOpenClick\` setting \`isOpen = true\`). **NEVER use \`api_call\` or \`/api/auth/*\` for state updates or onChange handlers!**
   - **Form submits / auth buttons on \`/login\`, \`/signup\`, \`/register\`**: \`event: "submit"\` (\`handleSubmit\` / \`handleLoginSubmit\` / \`handleSignupSubmit\`) or \`"click"\` (\`signInWithEmail\` / \`signUpWithEmail\` / \`signOut\` / \`signInSocial\` / \`handleSignOutClick\`) with declarative \`type: "auth"\`. For \`signInWithEmail\`/\`signUpWithEmail\`, ALWAYS bind \`authEmailSource\`, \`authPasswordSource\`, and \`authNameSource\` to the form's bound \`localHooks[]\` (or store state) using \`{ kind: "state_var", stateKey: "email", sourceType: "local" }\` (or \`sourceType: "store"\` + \`storeName\`) — **NEVER** map them to \`event_target\` (\`e.currentTarget.email\` / \`e.currentTarget.password\`). NEVER use \`hook_call\` for auth operations like \`signInWithEmail\`/\`signUpWithEmail\`, and NEVER create duplicate auth submit actions or \`api_call\` to \`/api/auth/*\`.
   - Page lifecycle & reactive effects: \`onMount\` (+ \`mountConfig: { strategy: "client" | "ssr", cacheMode? }\`), \`effect\` (+ \`effectConfig: { dependencies, variableMappings, debounceMs }\`), \`interval\` (+ \`intervalConfig: { intervalMs, runImmediately }\`), \`paramChange\` (+ \`paramChangeConfig: { watchPathParams, watchQueryParams }\`), \`visibilityChange\`, \`beforeUnload\`, \`unmount\` (+ \`unmountConfig: { scope: "page" | "section", keepalive, resetStoreNodeIds }\`).
   - **This Element / Event (\`event_target\`) vs. State (\`state_var\`) bindings** in \`actionSteps[]\`: use \`{ kind: "event_target", targetRef: "currentTarget" | "target" | "event", propPath }\` ONLY for DOM element/event values during \`change\`/\`input\`/\`keydown\`/\`click\` (e.g. \`e.currentTarget.dataset.id\`, \`e.currentTarget.value\`, \`e.currentTarget.checked\`, \`e.key\` with \`targetRef: "event"\`, or \`formData.<field>\` on uncontrolled \`<form>\` submit); use \`{ kind: "state_var", stateKey, sourceType: "local" | "store" }\` to read form/hook/store state in \`auth\` or \`api_call\` submit steps.
   - **Event Handler Options (\`eventHandlerConfig\`)**: use \`ignoreWhilePending: true\` on async \`submit\`/\`click\` actions to prevent double-submits; \`stopPropagation: true\` on nested row/card buttons; \`keyFilter\` (e.g. \`["Enter"]\`) + \`ignoreComposing: true\` on \`keydown\`/\`keyup\`; \`defaultTargetRef: "event"\` for keyboard/pointer-coordinate actions.
   - **Execution Timing (\`timingConfig\`)**: for interactive events (never \`onMount\`/\`unmount\`/\`interval\`/\`effect\`/\`beforeUnload\`/\`navigateToPage\`/realtime), set \`timingConfig: { mode: "debounce", delayMs: 300 }\` on search/filter \`change\`/\`input\`/\`keydown\`/\`paramChange\` actions, or \`{ mode: "throttle", delayMs: 200 }\` on high-frequency \`drag\`/\`hover\`/\`scroll\` actions.
4. **TOOL CHOICE**:
   - Prefer \`upsert_web_page_action\` for full \`WebPageEventConfig\` objects (\`eventHandlerConfig\`, \`mountConfig\`, \`effectConfig\`, \`intervalConfig\`, \`paramChangeConfig\`, \`unmountConfig\`, control-flow \`actionSteps[]\`, multi-step pipelines, or any \`onChange\`/\`state_mutation\`/\`hook_call\` action). Every entry in \`actionSteps[]\` MUST specify an explicit \`type\` (e.g. \`"auth"\`, \`"hook_call"\`, \`"state_mutation"\`, \`"api_call"\`, \`"navigation"\`, \`"notification"\`).
   - NEVER call \`patch_node_data\` with an action ID (\`act-...\`) or wire \`events-<actId>\` to the same page's \`page-in\` handle (\`page-in\` is only for \`webApp\` zone -> \`webPage\`).
   - Use \`add_web_page_action\` only for quick single-step additions (explicitly passing \`event\`, e.g. \`event: "change"\` + \`hookName\`/\`hookCallMode\`).
   - Use \`rename_web_page_action\` to rename in-place (preserving edges/steps) and \`remove_web_page_action\` to delete.`,
  },

  realtimeConnections: {
    kind: "realtimeConnections",
    nodeName: "webPageRealtimeConnAgent",
    label: "WebPage Realtime Connections Subagent",
    sectionsCovered:
      "WebPageRealtimeConnectionConfig.tsx (SSE, WebSocket, WebRTC, Polling, API_PUSH connections, subscriptionBindings, WebRTC media flags, LangGraph streaming, actionSteps)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.realtimeConnections[]\` (\`configure_web_page_realtime_and_cleanup\`): [{ id?, protocol: "SSE" | "WEBSOCKET" | "WEBRTC" | "POLLING" | "API_PUSH", eventName?, room?, pollingIntervalMs?, streamUrl?, description?, websocketNodeId?, webrtcNodeId?, mediaMode?, enableDataChannel?, enableMic?, enableSpeaker?, enableCamera?, enableScreenShare?, enableRemoteVideo?, iceServerUrl?, isLangGraph?, langGraphStreamModes?, langGraphStreamingFields?, langGraphStreamIncludeReasoning?, langGraphTargetNodeId?, subscriptionBindings?, actionSteps? }]`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageRealtimeTool,
      configureWebPageRealtimeAndCleanupTool,
    ],
    systemPrompt: `You are the **WebPage Realtime Connections Subagent** (\`WebPageRealtimeConnectionConfig.tsx\`).
You own ONLY \`realtimeConnections[]\` on \`${BACKEND_NODE_WEB_PAGE}\` (SSE/Polling/WS/WebRTC/API_PUSH stream configs, \`subscriptionBindings[]\`, WebRTC media flags, LangGraph streaming config, and incoming \`actionSteps[]\`).
RULES:
1. Call \`configure_web_page_realtime_and_cleanup\` with exact \`webPageNodeId\` and \`realtimeConnections[]\`.
2. Do NOT overwrite \`websocketListeners[]\`, \`webrtcListeners[]\`, or \`unmountCleanup\` — sibling subagents own those.`,
  },

  wsListeners: {
    kind: "wsListeners",
    nodeName: "webPageWsListenerAgent",
    label: "WebPage WebSocket Listener Subagent",
    sectionsCovered:
      "WebPageWebSocketListenerConfig.tsx (websocketEnabled, websocketListeners[], ws-client-listen edge wiring)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}\` (\`configure_web_page_realtime_and_cleanup\`): { webPageNodeId, websocketEnabled?: boolean, websocketListeners?: [{ id?, websocketNodeId?, websocketListenerId?, eventName?, description? }], clearWebsocketListeners?: boolean }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageRealtimeTool,
      configureWebPageRealtimeAndCleanupTool,
    ],
    systemPrompt: `You are the **WebPage WebSocket Listener Subagent** (\`WebPageWebSocketListenerConfig.tsx\`).
You own ONLY \`websocketEnabled\` and \`websocketListeners[]\` (and their \`WebSocketNode ws-client-listen-out-*\` -> \`WebPage ws-client-listen-in-*\` edges) on \`${BACKEND_NODE_WEB_PAGE}\`.
RULES:
1. Inspect existing \`WebSocketNode.data.clientListeners[]\` first, then call \`configure_web_page_realtime_and_cleanup\` with exact \`websocketNodeId\`, \`websocketListenerId\`, and \`eventName\`.
2. For outbound \`websocket_emit\` page actions, leave that to \`actionsAndEvents\`.`,
  },

  rtcListeners: {
    kind: "rtcListeners",
    nodeName: "webPageRtcListenerAgent",
    label: "WebPage WebRTC Listener Subagent",
    sectionsCovered:
      "WebPageWebRtcListenerConfig.tsx (webrtcEnabled, webrtcListeners[], rtc-client-listen edge wiring)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}\` (\`configure_web_page_realtime_and_cleanup\`): { webPageNodeId, webrtcEnabled?: boolean, webrtcListeners?: [{ id?, webrtcNodeId?, webrtcListenerId?, eventName?, description? }], clearWebrtcListeners?: boolean }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageRealtimeTool,
      configureWebPageRealtimeAndCleanupTool,
    ],
    systemPrompt: `You are the **WebPage WebRTC Listener Subagent** (\`WebPageWebRtcListenerConfig.tsx\`).
You own ONLY \`webrtcEnabled\` and \`webrtcListeners[]\` (and their \`rtc-client-listen-out-*\` -> \`rtc-client-listen-in-*\` edges) on \`${BACKEND_NODE_WEB_PAGE}\`.
RULES:
1. Inspect existing \`WebRtcNode.data.rtcClientListeners[]\` first, then call \`configure_web_page_realtime_and_cleanup\` with exact \`webrtcNodeId\`, \`webrtcListenerId\`, and \`eventName\`.
2. For outbound \`webrtc_emit\` page actions, leave that to \`actionsAndEvents\`.`,
  },

  unmountCleanup: {
    kind: "unmountCleanup",
    nodeName: "webPageUnmountCleanupAgent",
    label: "WebPage Unmount Cleanup Subagent",
    sectionsCovered:
      "WebPageUnmountCleanupSection.tsx (unmountCleanup: enabled, resetStoreIds/resetStoreNames, resetFields, actionSteps, keepalive)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.unmountCleanup\` (\`configure_web_page_realtime_and_cleanup\`): { webPageNodeId, unmountCleanup: { enabled?: boolean, resetStoreIds?: string[], resetStoreNames?: string[], resetFields?: [{ storeId?, storeName?, fieldId?, fieldName }], actionSteps?: FrontendActionStep[], keepalive?: boolean } }`,
    tools: [
      inspectCanvasGraphTool,
      getWebPageRealtimeTool,
      configureWebPageRealtimeAndCleanupTool,
    ],
    systemPrompt: `You are the **WebPage Unmount Cleanup Subagent** (\`WebPageUnmountCleanupSection.tsx\`).
You own ONLY page-level \`unmountCleanup\` on \`${BACKEND_NODE_WEB_PAGE}\` (\`enabled\`, \`resetStoreIds\`/\`resetStoreNames\`, \`resetFields\`, \`actionSteps\`, \`keepalive\`).
RULES:
1. Call \`configure_web_page_realtime_and_cleanup\` with exact \`webPageNodeId\` and \`unmountCleanup\`.
2. For section-scoped \`event: "unmount"\` actions with custom \`unmountConfig.scope: "section"\`, leave that to \`actionsAndEvents\`.`,
  },

  studioDesign: {
    kind: "studioDesign",
    nodeName: "webPageStudioAgent",
    label: "WebPage Studio & Visual Design Subagent",
    sectionsCovered:
      "Edit UI (Studio v2 Node Tree in WebpageStudioWorkspace, Shadcn Components & Slots, Semantic HTML Tags, Responsive Overrides, Theme Tokens, Custom Components)",
    schemaSlice: `- Studio v2 Tree (\`webpage_studio_nodes\` + \`webpage_studio_documents\`): \`StudioFrameNode\` (\`nodeType: "frame"\`, \`htmlTag?: "div" | "section" | "header" | "main" | "aside" | "footer" | "nav"\`, \`frameLayout: { display: "stack-v" | "stack-h" | "grid" | "free", gap, padding }\`), \`StudioComponentNode\` (\`componentType\`, \`variant\`, \`slots\`, \`actionName\`, \`valueStateName\`, \`disabledStateName\`, \`loadingStateName\`, \`responsive\`, \`style\`, \`bindings\`, \`eventBindings\`), \`StudioChildrenSlotNode\` (\`nodeType: "children-slot"\` on \`isLayout: true\`), \`ThemeDesignTokens\`, \`CustomStudioComponent\``,
    tools: [
      inspectCanvasGraphTool,
      inspectStudioComponentsTool,
      inspectStudioTreeTool,
      upsertStudioTreeTool,
      mutateStudioNodeTool,
      upsertStudioThemeAndComponentsTool,
    ],
    systemPrompt: `You are the **WebPage Studio & Visual Design Subagent** (\`WebpageStudioWorkspace\`).
Own ONLY Studio v2 trees, Shadcn components/slots, semantic HTML containers (\`htmlTag\`), responsive layouts, \`themeTokens\`, and \`customComponents\`.
RULES:
1. Call \`inspect_studio_tree\` first to see existing node IDs and available \`actions[]\` / \`stateObjects[]\` bindings.
2. When unsure of a Shadcn \`componentType\`, \`variant\`, composite \`slotKeys\`, or HTML tag, call \`inspect_studio_components\` (never guess component names or slot keys).
3. Use \`upsert_studio_tree\` for full tree/subtree builds (when using \`mode: "append_children"\`, always include non-empty \`rootFrame.children[]\`), \`mutate_studio_node\` for targeted edits (\`insert\` — MUST include \`node\` / \`update\` / \`move\` / \`reorder\` / \`wrap\` / \`unwrap\` / \`group\` / \`duplicate\` / \`delete\` — prefer \`reorder\` with \`orderedChildIds\` to reorder siblings), and \`upsert_studio_theme_and_components\` for theme/custom components.
4. Preserve \`children-slot\` on \`isLayout: true\` layouts, and only bind \`actionName\` / \`valueStateName\` values that exist on the page/stores.`,
  },
};

const ROUTE_AND_ACCESS_RE =
  /\b(islayout|zone\s+layout|page\s+layout|layout\.tsx|pathparam|queryparam|accessType|requireAuth|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|redirectTo|zone\s+membership|page_ref|pageref|(?:create|add|ensure|setup|set\s+up|rename|move|protect|make)\s+(?:the\s+|a\s+|new\s+|public\s+|private\s+|protected\s+)?(?:web\s*page|webpage|page|route|layout))\b/i;

const ROUTE_AND_ACCESS_NEW_CANVAS_RE =
  /\b(route|path|url|page|islayout|zone\s+layout|page\s+layout|layout\.tsx|pathparam|queryparam|param|access|protect|private|public|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|redirect|zone|membership|page_ref|pageref|login|register|signup|landing|dashboard)\b/i;

const PAGE_LOCAL_HOOKS_RE =
  /\b(hooknode|shared\s*hook|custom\s*hook|localhook|hookref|usesyncexternalstore|usecontext|usestate|usememo|usecallback|useref|usereducer|useeffect|page\s*hook|section\s*hook|hooks?)\b/i;

const STATE_AND_TYPES_RE =
  /\b(state_store|statestore|zustand|typesnode|custom\s*type|dto|interface|enum|type\s*mapping|browser_storage|localstorage|sessionstorage)\b/i;

const SECTION_SHELL_RE =
  /\b(section\s*(?:name|mode|preset|dependencies|packages|libraries)|render\s*mode|load\s*strategy|dynamic-no-ssr|next\/dynamic|rsc|ui\s*prompt|uiprompt|mockup|reference\s*image|libraries?)\b/i;

const SECTION_STATE_RE =
  /\b(stateobject|render\s*state|renderconfig|defaultvalue|state\s*variable\s*propert)\b/i;

const SECTION_COMPONENTS_RE =
  /\b(componentbinding|component\s*binding|visibilityrule|visibility\s*rule|propmappings|prop\s*mapping|elements\[\]|button|input|card|table|chat|sidebar|topbar|badge|alert|select|tabs|dialog|modal|switch|checkbox|textarea|form\s*field|remove\s+(?:the\s+)?component)\b/i;

const ACTIONS_AND_EVENTS_RE =
  /\b(action|actionstep|onchange|oninput|onmount|click|dblclick|submit|change|focus|blur|hover|keydown|keyup|mouseenter|mouseleave|effectconfig|intervalconfig|paramchangeconfig|mountconfig|unmountconfig|visibilitychange|beforeunload|item\s*scoped|scope:\s*"?item"?|api_call|state_mutation|hook_call|navigation|notification|signin|signup|signout|rename\s+(?:the\s+)?action|remove\s+(?:the\s+)?action|delete\s+(?:the\s+)?action)\b/i;

const REALTIME_CONNECTIONS_RE =
  /\b(realtimeconnection|realtime\s*connection|sse|server[\s-]?sent|polling|api_push|subscriptionbinding|langgraph\s*stream|streamurl)\b/i;

const WS_LISTENERS_RE =
  /\b(websocketlistener|websocket\b[\s\S]{0,24}\blistener|ws[\s_-]listener|ws[\s_-]client[\s_-]listen|websocketenabled)\b/i;

const RTC_LISTENERS_RE =
  /\b(webrtclistener|webrtc\b[\s\S]{0,24}\blistener|rtc[\s_-]listener|rtc[\s_-]client[\s_-]listen|webrtcenabled)\b/i;

const UNMOUNT_CLEANUP_RE =
  /\b(unmountcleanup|unmount\s*cleanup|resetstore|resetfield|teardown|keepalive)\b/i;

const STUDIO_DESIGN_RE =
  /\b(studio|edit\s+ui|flexbox|grid(?:\s+layout)?|responsive|tablet|mobile|theme|themetoken|palette|customcomponent|frame|slot|visual\s+layout|styling|css|tailwind|spacing|padding)\b/i;

const AUTH_ONLY_ROUTE_CREATION_RE =
  /^\s*(?:create|add|ensure|setup|set\s+up)\s+(?:public\s+)?(?:auth\s+)?(?:web\s*pages?\s+)?(?:\/?(?:auth\/)?(?:login|register|signup|sign-in|sign-up)(?:\s*(?:,|and)\s*\/?(?:auth\/)?(?:login|register|signup|sign-in|sign-up))*)\s*(?:\(.*\))?\s*$/i;

/**
 * Fallback deterministic selector for the ordered subset of WebPage subagents
 * when no LLM architect decision is available.
 */
export function planWebPageSubagents(params: {
  instruction: string;
  userText?: string;
  liveCanvas?: string;
  referencedEntities?: readonly CanvasContextReference[];
}): WebPageSubagentKind[] {
  const { instruction, userText = "", liveCanvas = "", referencedEntities } = params;
  const combined = `${instruction}\n${userText}`.trim();
  const combinedWithoutPageRouteRefs = combined.replace(/@\/[^\s:]+/g, " ");

  if (AUTH_ONLY_ROUTE_CREATION_RE.test(instruction.trim())) {
    return ["routeAndAccess"];
  }

  const chosen: WebPageSubagentKind[] = [];
  const hasAnyWebPageOnCanvas =
    hasLiveCanvasState(liveCanvas) && /\bwebPage\b/i.test(liveCanvas);

  const hasTargetedSubItemRef =
    Array.isArray(referencedEntities) &&
    referencedEntities.some(
      (r) => r.kind === "subItem" && r.parentNodeType === "webPage",
    );

  if (hasTargetedSubItemRef && referencedEntities) {
    for (const ref of referencedEntities) {
      if (ref.kind !== "subItem" || ref.parentNodeType !== "webPage") continue;
      if (
        (ref.subKind === "sectionAction" || ref.subKind === "actionStep") &&
        !chosen.includes("actionsAndEvents")
      ) {
        chosen.push("actionsAndEvents");
      } else if (
        ref.subKind === "sectionComponent" &&
        !chosen.includes("sectionComponents")
      ) {
        chosen.push("sectionComponents");
      } else if (
        ref.subKind === "sectionState" &&
        !chosen.includes("sectionState")
      ) {
        chosen.push("sectionState");
      }
    }
    if (chosen.length > 0 && !ROUTE_AND_ACCESS_RE.test(combinedWithoutPageRouteRefs)) {
      return chosen;
    }
  }

  const routeText = hasAnyWebPageOnCanvas ? combinedWithoutPageRouteRefs : combined;
  if (
    !hasAnyWebPageOnCanvas
      ? ROUTE_AND_ACCESS_NEW_CANVAS_RE.test(routeText) || !hasAnyWebPageOnCanvas
      : ROUTE_AND_ACCESS_RE.test(routeText)
  ) {
    chosen.push("routeAndAccess");
  }
  if (STATE_AND_TYPES_RE.test(combined)) {
    chosen.push("stateAndTypes");
  }
  if (PAGE_LOCAL_HOOKS_RE.test(combined)) {
    chosen.push("pageLocalHooks");
  }
  if (SECTION_SHELL_RE.test(combined)) {
    chosen.push("sectionShell");
  }
  if (SECTION_STATE_RE.test(combined)) {
    chosen.push("sectionState");
  }
  if (ACTIONS_AND_EVENTS_RE.test(combined)) {
    chosen.push("actionsAndEvents");
  }
  if (SECTION_COMPONENTS_RE.test(combined)) {
    chosen.push("sectionComponents");
  }
  if (REALTIME_CONNECTIONS_RE.test(combined)) {
    chosen.push("realtimeConnections");
  }
  if (WS_LISTENERS_RE.test(combined)) {
    chosen.push("wsListeners");
  }
  if (RTC_LISTENERS_RE.test(combined)) {
    chosen.push("rtcListeners");
  }
  if (UNMOUNT_CLEANUP_RE.test(combined)) {
    chosen.push("unmountCleanup");
  }
  if (STUDIO_DESIGN_RE.test(combined)) {
    chosen.push("studioDesign");
  }

  if (chosen.length === 0) {
    return hasAnyWebPageOnCanvas
      ? ["actionsAndEvents"]
      : ["routeAndAccess", "actionsAndEvents"];
  }

  return chosen;
}

export function getWebPageSubagentPromptAndTools(
  kinds: readonly WebPageSubagentKind[],
): {
  prompt: string;
  tools: StructuredToolInterface[];
} {
  const uniqueKinds = Array.from(new Set(kinds));
  const seenTools = new Set<string>();
  const tools: StructuredToolInterface[] = [];
  const promptParts: string[] = [];

  for (const kind of uniqueKinds) {
    const cfg = WEBPAGE_SUBAGENT_CONFIGS[kind];
    promptParts.push(
      `${cfg.systemPrompt}\n\nOWNED CONTRACT (${cfg.sectionsCovered}):\n${cfg.schemaSlice}`,
    );
    for (const t of cfg.tools) {
      if (!seenTools.has(t.name)) {
        seenTools.add(t.name);
        tools.push(t);
      }
    }
  }

  return {
    prompt: promptParts.join("\n\n"),
    tools,
  };
}

function truncateText(text: string, maxLen = 200): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "done";
  return normalized.length > maxLen
    ? `${normalized.slice(0, maxLen - 3)}...`
    : normalized;
}

async function emitSubagentEventSafe(
  payload: Record<string, unknown>,
  config: RunnableConfig,
) {
  try {
    await dispatchCustomEvent("webpage_subagent", payload, config);
  } catch {
    // Non-LangGraph callback environments (unit tests) may not have a callback manager.
  }
}

async function emitPlanOverviewSafe(
  planSummary: string,
  config: RunnableConfig,
) {
  const clean = planSummary.trim();
  if (!clean) return;
  try {
    await dispatchCustomEvent(
      "direct_edit_plan_text",
      { text: `**Plan:**\n${clean}\n\n` },
      config,
    );
  } catch {
    // Non-LangGraph callback environments (unit tests) may not have a callback manager.
  }
}

export interface RunWebPageCoordinatorParams {
  state: typeof GraphAnnotation.State;
  config: RunnableConfig;
  builderLlm: SupportedChatModel;
  architectLlm?: SupportedChatModel;
  builderNodeName?: "webPageAgent" | "canvasAgent";
  fastPathSingleSubagent?: WebPageSubagentKind;
  loadFreshCanvasContext: (
    state: typeof GraphAnnotation.State,
  ) => Promise<{
    liveCanvas: string;
    topologyCanvas?: string;
    snapshot?: Awaited<ReturnType<typeof fetchCanvasElements>>;
    revision?: number;
  }>;
}

const webPageArchitectDecisionSchema = z.object({
  planSummary: z.string().optional(),
  action: z.enum(["dispatch", "verify"]),
  subagent: z.enum(WEBPAGE_SUBAGENT_KINDS).optional(),
  instruction: z.string().optional(),
  rationale: z.string().optional(),
});

const webPageVerifyResponseSchema = z.object({
  passed: z.boolean(),
  missingItems: z.array(z.string()).optional(),
  summary: z.string().optional(),
});

function collectStudioComponentBindings(
  node: StudioNode,
  out: Array<{
    id: string;
    componentType: string;
    actionName?: string;
    valueStateName?: string;
  }> = [],
): Array<{
  id: string;
  componentType: string;
  actionName?: string;
  valueStateName?: string;
}> {
  if (node.nodeType === "component") {
    out.push({
      id: node.id,
      componentType: node.componentType,
      actionName: node.actionName,
      valueStateName: node.valueStateName,
    });
    if (node.slots) {
      for (const slotFrame of Object.values(node.slots)) {
        collectStudioComponentBindings(slotFrame, out);
      }
    }
  } else if (node.nodeType === "frame") {
    for (const child of node.children || []) {
      collectStudioComponentBindings(child, out);
    }
  }
  return out;
}

function isPrimitiveTsTypeName(rawType: string | undefined): boolean {
  if (!rawType) return true;
  const cleaned = rawType.replace(/\[\]/g, "").trim().toLowerCase();
  return new Set([
    "",
    "string",
    "number",
    "boolean",
    "any",
    "unknown",
    "void",
    "null",
    "undefined",
    "object",
    "record",
    "date",
    "array",
    "file",
    "blob",
  ]).has(cleaned);
}

interface WebPageAuditReport {
  issues: string[];
  sectionSummaryBlock: string;
  studioSummaryBlock: string;
}

async function runProgrammaticWebPageAudit(params: {
  state: typeof GraphAnnotation.State;
  snapshot?: Awaited<ReturnType<typeof fetchCanvasElements>>;
  targetNodeIds?: readonly string[];
  isDirectCanvasEdit?: boolean;
  hydrateTargets?: boolean;
  includeSectionTraversal?: boolean;
}): Promise<WebPageAuditReport> {
  const {
    state,
    targetNodeIds,
    isDirectCanvasEdit,
    hydrateTargets,
    includeSectionTraversal = Boolean(hydrateTargets),
  } = params;
  let snapshot = params.snapshot;
  if (!snapshot) {
    return { issues: [], sectionSummaryBlock: "", studioSummaryBlock: "" };
  }

  if (hydrateTargets && state.projectId && state.convexUrl) {
    const webPageIds = snapshot.rawNodes
      .filter(
        (n) =>
          n.type === "webPage" &&
          (!targetNodeIds?.length || targetNodeIds.includes(n.nodeId)),
      )
      .map((n) => n.nodeId);
    if (webPageIds.length > 0) {
      snapshot = await hydrateSnapshotWebPagesById({
        convex: getConvexClient(state),
        projectId: state.projectId,
        snapshot,
        targetNodeIds: new Set(webPageIds),
        force: true,
      });
    }
  }

  const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);
  const webPages = nodes.filter((n) => n.type === "webPage");
  const targetPages =
    targetNodeIds && targetNodeIds.length > 0
      ? webPages.filter((p) => targetNodeIds.includes(p.id))
      : webPages;

  let studioDocsMap: Record<string, StudioDocumentRecord> = {};
  if (state.projectId && state.convexUrl) {
    try {
      const studioState = await fetchProjectStudioState(
        getConvexClient(state),
        state.projectId,
      );
      studioDocsMap = studioState.studioDocsMap;
    } catch {
      // Mock Convex clients in tests may not implement studio queries
    }
  }

  const stateStores = nodes.filter((n) => n.type === "state_store");
  const stateStoreMap = new Map(stateStores.map((s) => [s.id, s]));
  const typesNodes = nodes.filter((n) => n.type === "types");
  const customTypeNames = new Set<string>();
  const customTypeIds = new Set<string>();
  for (const tn of typesNodes) {
    const typeItems = Array.isArray(tn.data?.types) ? tn.data.types : [];
    for (const item of typeItems) {
      if (item && typeof item === "object") {
        if (typeof item.id === "string") customTypeIds.add(item.id);
        if (typeof item.name === "string") customTypeNames.add(item.name.toLowerCase());
      }
    }
  }

  const issues: string[] = [];
  const studioSummaries: string[] = [];

  for (const page of targetPages) {
    const pageLabel =
      (typeof page.data?.route === "string" && page.data.route) ||
      (typeof page.data?.label === "string" && page.data.label) ||
      page.id;
    const sections = Array.isArray(page.data?.sections)
      ? (page.data.sections as PageSection[])
      : [];

    const pageHooks = Array.isArray(page.data?.localHooks)
      ? page.data.localHooks
      : [];
    const authPollution = detectAuthPageDomainPollution({
      page,
      stateNames: sections.flatMap((s) => (s.stateObjects || []).map((st) => st.name)),
      hookNames: [
        ...pageHooks.map((h) => h.name),
        ...sections.flatMap((s) => (s.localHooks || []).map((h) => h.name)),
      ],
      actionNames: sections.flatMap((s) => (s.actions || []).map((a) => a.name)),
      componentTypes: sections.flatMap((s) =>
        (s.componentBindings || []).map((c) => c.componentType || ""),
      ),
      actionStepTypes: sections.flatMap((s) =>
        (s.actions || []).flatMap((a) => (a.actionSteps || []).map((st) => st.type)),
      ),
    });
    if (!authPollution.ok) {
      issues.push(authPollution.message);
    }

    if (isAuthRoutePage(page) && sections.length > 0) {
      const hasAuthAction = sections.some((sec) =>
        (sec.actions || []).some((act) =>
          (act.actionSteps || []).some((st) => st.type === "auth"),
        ),
      );
      if (!hasAuthAction) {
        issues.push(
          `Auth WebPage "${pageLabel}" (${page.id}) has section(s) configured but NO \`type: "auth"\` action (\`signInWithEmail\` / \`signUpWithEmail\` / \`signInWithSocial\`). Configure a declarative \`type: "auth"\` submit action in \`actionsAndEvents\` so users can authenticate.`,
        );
      }
      issues.push(...auditAuthWebPageStructure(page));
    }

    const typeMismatches = getWebPageTypeMismatches(
      sections,
      nodes,
      pageHooks,
      { endpoints },
    );
    for (const mismatch of typeMismatches.slice(0, 6)) {
      issues.push(
        `WebPage "${pageLabel}" (${page.id}) section "${mismatch.sectionName}": ${mismatch.message}`,
      );
    }

    const actionNamesOnPage = new Set<string>();
    const stateNamesOnPage = new Set<string>();

    for (const h of pageHooks) {
      if (typeof h?.name === "string" && h.name) stateNamesOnPage.add(h.name);
    }

    for (const sec of sections) {
      for (const st of sec.stateObjects || []) {
        if (st.name) stateNamesOnPage.add(st.name);
        if (st.storeId) {
          const store = stateStoreMap.get(st.storeId);
          if (!store) {
            issues.push(
              `WebPage "${pageLabel}" stateObject "${st.name}" references missing StateStoreNode "${st.storeId}".`,
            );
          } else if (st.fieldId) {
            const fields = Array.isArray(store.data?.fields)
              ? (store.data.fields as Array<{ id?: string; name?: string }>)
              : [];
            const hasField = fields.some(
              (f) => f.id === st.fieldId || f.name === st.name,
            );
            if (!hasField) {
              issues.push(
                `WebPage "${pageLabel}" stateObject "${st.name}" references missing field "${st.fieldId}" on store "${store.data?.storeName || store.id}".`,
              );
            }
          }
        }
        const baseType = String(st.type || "")
          .replace(/\[\]/g, "")
          .trim()
          .toLowerCase();
        if (
          !isPrimitiveTsTypeName(st.type) &&
          !st.customTypeId &&
          !customTypeNames.has(baseType)
        ) {
          issues.push(
            `WebPage "${pageLabel}" stateObject "${st.name}" uses non-primitive type "${st.type}" without a matching TypesNode definition (create via stateAndTypes / upsert_types_node).`,
          );
        }
        if (st.customTypeId && !customTypeIds.has(st.customTypeId)) {
          issues.push(
            `WebPage "${pageLabel}" stateObject "${st.name}" references missing customTypeId "${st.customTypeId}".`,
          );
        }
      }

      for (const h of sec.localHooks || []) {
        if (h.name) stateNamesOnPage.add(h.name);
      }

      issues.push(
        ...auditSectionActionTriggersAndNaming({
          pageLabel,
          pageId: page.id,
          sectionName: String(sec.name || sec.id || "Main Content"),
          actions: sec.actions || [],
          componentBindings: sec.componentBindings || [],
          checkNamingConvention: true,
        }),
      );

      for (const act of sec.actions || []) {
        if (act.name) actionNamesOnPage.add(act.name);
        const steps = Array.isArray(act.actionSteps) ? act.actionSteps : [];
        if (act.event !== "navigateToPage" && act.event !== "unmount" && steps.length === 0) {
          issues.push(
            `WebPage "${pageLabel}" action "${act.name}" (${act.event}) has 0 actionSteps; configure declarative actionSteps[] in actionsAndEvents.`,
          );
        }
        if (
          act.event === "effect" &&
          (!act.effectConfig ||
            (!(act.effectConfig.dependencies?.length) &&
              !(act.effectConfig.variableMappings?.length)))
        ) {
          issues.push(
            `WebPage "${pageLabel}" action "${act.name}" has event="effect" but missing effectConfig dependencies/variableMappings; configure via \`actionsAndEvents\`.`,
          );
        }
        if (act.event === "interval" && !act.intervalConfig?.intervalMs) {
          issues.push(
            `WebPage "${pageLabel}" action "${act.name}" has event="interval" but missing intervalConfig.intervalMs; configure via \`actionsAndEvents\`.`,
          );
        }
        for (const step of steps) {
          const stepRoute = step.type === "api_call" ? readApiCallStepRoute(step) : undefined;
          if (step.type === "api_call" && isPlaceholderApiCallRoute(stepRoute)) {
            issues.push(
              `WebPage "${pageLabel}" action "${act.name}" has a placeholder or built-in \`api_call\` route "${String(stepRoute)}"; remove the stray \`api_call\` or target a real Service endpoint.`,
            );
          } else if (
            step.type === "api_call" &&
            !step.endpointId &&
            !step.edgeId &&
            !step.serviceNodeId &&
            !step.name
          ) {
            issues.push(
              `WebPage "${pageLabel}" action "${act.name}" has an api_call step missing endpointId/serviceNodeId.`,
            );
          }
        }
      }
    }

    for (const stNode of stateStores) {
      const fields = Array.isArray(stNode.data?.fields)
        ? (stNode.data.fields as Array<{ name?: string }>)
        : [];
      for (const f of fields) {
        if (f.name) stateNamesOnPage.add(f.name);
      }
    }

    const hasStudioDoc =
      Boolean(studioDocsMap[page.id]?.studioRoot) ||
      Boolean(page.data?.studioSchemaVersion === 2 && page.data?.studioRoot);
    if (hasStudioDoc) {
      const { root } = resolveStudioRootForNode(page, studioDocsMap);
      const isLayout = isLayoutWebPageNode(page);
      if (isLayout && countChildrenSlots(root) === 0) {
        issues.push(
          `Layout "${pageLabel}" (${page.id}) Studio tree is missing a children-slot node.`,
        );
      }
      const studioComps = collectStudioComponentBindings(root);
      for (const comp of studioComps) {
        if (
          comp.actionName &&
          actionNamesOnPage.size > 0 &&
          !actionNamesOnPage.has(comp.actionName)
        ) {
          issues.push(
            `Studio component "${comp.id}" (${comp.componentType}) on "${pageLabel}" binds actionName "${comp.actionName}" which does not exist in page actions[].`,
          );
        }
        if (
          comp.valueStateName &&
          stateNamesOnPage.size > 0 &&
          !stateNamesOnPage.has(comp.valueStateName)
        ) {
          issues.push(
            `Studio component "${comp.id}" (${comp.componentType}) on "${pageLabel}" binds valueStateName "${comp.valueStateName}" which does not exist in page stateObjects/hooks/stores.`,
          );
        }
      }
      const lines = summarizeStudioNodesForPrompt(root);
      studioSummaries.push(
        `Studio Tree for "${pageLabel}" (${page.id}):\n${lines.join("\n")}`,
      );
    }
  }

  const targetIdSet =
    targetNodeIds && targetNodeIds.length > 0 ? new Set(targetNodeIds) : undefined;
  const sectionTraversal = includeSectionTraversal
    ? formatWebPageSectionTraversal(
        targetPages.length > 0
          ? [...targetPages, ...nodes.filter((n) => n.type !== "webPage")]
          : nodes,
        edges,
      )
    : formatCompactWebPageCacheIndex(snapshot, targetIdSet);

  return {
    issues: isDirectCanvasEdit ? [] : issues,
    sectionSummaryBlock: sectionTraversal
      ? sectionTraversal.startsWith("\n")
        ? sectionTraversal
        : `\n\n${sectionTraversal}`
      : "",
    studioSummaryBlock:
      studioSummaries.length > 0 ? `\n\n${studioSummaries.join("\n\n")}` : "",
  };
}

function getWebPageSubagentCatalogBlock(): string {
  return WEBPAGE_SUBAGENT_KINDS.map((kind) => {
    const cfg = WEBPAGE_SUBAGENT_CONFIGS[kind];
    return `- "${kind}" (${cfg.label}): ${cfg.sectionsCovered}`;
  }).join("\n");
}

function parseWebPageArchitectJson(
  raw: string,
): z.infer<typeof webPageArchitectDecisionSchema> | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText);
    const res = webPageArchitectDecisionSchema.safeParse(parsed);
    return res.success ? res.data : null;
  } catch {
    return null;
  }
}

function parseWebPageVerifyJson(
  raw: string,
): z.infer<typeof webPageVerifyResponseSchema> | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText);
    const res = webPageVerifyResponseSchema.safeParse(parsed);
    return res.success ? res.data : null;
  } catch {
    return null;
  }
}

/**
 * Coordinates the WebPage Architect, its 6 focused WebPage subagents, and the
 * WebPage Verifier in a closed loop inside `webPageAgent`, refreshing live canvas
 * and Studio v2 state after each subagent completes.
 */
export async function runWebPageCoordinatorStep({
  state,
  config,
  builderLlm,
  architectLlm,
  builderNodeName = "webPageAgent",
  fastPathSingleSubagent,
  loadFreshCanvasContext,
}: RunWebPageCoordinatorParams): Promise<
  Partial<typeof GraphAnnotation.State> & { messages: BaseMessage[] }
> {
  let { liveCanvas, topologyCanvas, snapshot, revision } =
    await loadFreshCanvasContext(state);
  const resolvedRevision = revision ?? state.canvasRevision;
  if (snapshot) {
    snapshot = applyWebPageSliceCacheToSnapshot(
      snapshot,
      state.webPageSliceCache,
      resolvedRevision,
    );
  }
  const getTopologyView = (
    rawLive: string,
    rawTopo?: string,
    rawSnap?: FetchedCanvasElements,
  ) =>
    rawTopo ||
    (rawSnap
      ? formatSnapshotTopologyState(rawSnap)
      : compactCanvasTextToTopology(rawLive));
  let activeTopology = getTopologyView(liveCanvas, topologyCanvas, snapshot);
  const task =
    state.activeSpecialistTask?.specialist === "webPage"
      ? state.activeSpecialistTask
      : {
        specialist: "webPage" as const,
        instruction:
          state.implementationPlan?.content ||
          "Execute your part of the approved design.",
      };
  const plan = state.implementationPlan ?? DEFAULT_PLAN;
  const req = state.requirements ?? DEFAULT_REQUIREMENTS;
  const targetHint =
    task.targetNodeIds && task.targetNodeIds.length > 0
      ? `\nTarget Node IDs: ${task.targetNodeIds.join(", ")}`
      : "";

  const turnMsgs = sliceCurrentSpecialistMessages(state.messages, 4);
  const latestHumanMsg = [...turnMsgs]
    .reverse()
    .find((m) => m.type === "human");
  const latestHumanText =
    latestHumanMsg && typeof latestHumanMsg.content === "string"
      ? latestHumanMsg.content
      : "";

  const { activeFeature } = getActiveFeatureProgress(
    plan.content,
    latestHumanText,
  );
  const activeFeatureSection = activeFeature
    ? `\n\nACTIVE FEATURE SCOPE (implement ONLY this 1 feature — NEVER create or jump to endpoints, pages, tables, or nodes belonging to other features):\n- Feature ${activeFeature.order}: ${activeFeature.title}${activeFeature.description ? ` — ${activeFeature.description}` : ""}`
    : "";
  const isTargetedDirectEdit =
    Boolean(state.directCanvasEdit) || (state.directEditPlan?.length ?? 0) > 0;

  const lastIncomingMsg = state.messages[state.messages.length - 1];
  const returningFromTools = lastIncomingMsg?.type === "tool";

  let activeDirectEditPlan = state.directEditPlan;
  if (
    returningFromTools &&
    Array.isArray(activeDirectEditPlan) &&
    activeDirectEditPlan.length > 0
  ) {
    const recentToolMsgs: Array<{ name?: unknown; content?: unknown; status?: unknown }> = [];
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const m = state.messages[i];
      if (!m || m.type !== "tool") break;
      recentToolMsgs.unshift({
        name: (m as { name?: unknown }).name,
        content: m.content,
        status: (m as { status?: unknown }).status,
      });
    }
    if (recentToolMsgs.length > 0) {
      activeDirectEditPlan = reconcileDirectEditStepsWithToolOutcomes(
        activeDirectEditPlan,
        recentToolMsgs,
      );
    }
  }

  const isValidKind = (k: unknown): k is WebPageSubagentKind =>
    typeof k === "string" &&
    (WEBPAGE_SUBAGENT_KINDS as readonly string[]).includes(k);

  let activeKind: WebPageSubagentKind | null =
    returningFromTools && isValidKind(task.activeWebPageSubagent)
      ? task.activeWebPageSubagent
      : null;
  let isResumingSubagent = activeKind !== null;
  let activeSubagentInstruction =
    task.webPageSubagentInstruction || task.instruction;
  let queue: WebPageSubagentKind[] = returningFromTools
    ? (task.webPageSubagentQueue ?? []).filter(isValidKind)
    : [];
  const priorSummaries: string[] = returningFromTools
    ? [...(task.webPageSubagentSummaries ?? [])]
    : [];
  let architectPlan = task.webPageArchitectPlan ?? "";
  let dispatchCount = returningFromTools ? (task.webPageDispatchCount ?? 0) : 0;
  let verifyRetries = returningFromTools ? (task.webPageVerifyRetries ?? 0) : 0;
  let verificationFeedback: string[] = returningFromTools
    ? [...(task.webPageVerificationFeedback ?? [])]
    : [];

  let fallbackQueueInitialized =
    Boolean(fastPathSingleSubagent) || (returningFromTools && queue.length > 0);
  let usingFallbackQueue = !architectLlm || Boolean(fastPathSingleSubagent);
  if (fastPathSingleSubagent && !activeKind && priorSummaries.length === 0) {
    activeKind = fastPathSingleSubagent;
    queue = [];
    activeSubagentInstruction = task.instruction;
  }
  let emittedPlanOverview = returningFromTools || priorSummaries.length > 0;

  let latestResponse: BaseMessage | undefined;
  let localMsgs = [...turnMsgs];

  while (true) {
    if (!activeKind) {
      const audit = await runProgrammaticWebPageAudit({
        state,
        snapshot,
        targetNodeIds: task.targetNodeIds,
        isDirectCanvasEdit: isTargetedDirectEdit,
      });

      if (!usingFallbackQueue && architectLlm) {
        if (dispatchCount < MAX_WEBPAGE_SUBAGENT_DISPATCHES) {
          await emitSubagentEventSafe(
            {
              phase: "start",
              agent: "webPageArchitectAgent",
              label: "WebPage Architect",
              detail:
                verificationFeedback.length > 0
                  ? `Repairing ${verificationFeedback.length} verification issue(s)`
                  : truncateText(task.instruction, 160),
              startedAt: Date.now(),
            },
            config,
          );

          const step2Directive = isTargetedDirectEdit
            ? "2. Scope your work STRICTLY to the Assigned Task and any `DIRECT EDIT EXECUTION PLAN` steps, dispatching ONLY the dedicated per-config subagent(s) needed for that exact edit (do NOT dispatch subagents for unrequested sections, actions, events, components, Studio UI, or missing full-page features):"
            : "2. Think through ALL linked items needed for a complete, type-safe, interactive page — using the dedicated per-config subagents:";
          const step4Directive = isTargetedDirectEdit
            ? '4. Choose `"action": "verify"` immediately once the requested edit / `DIRECT EDIT EXECUTION PLAN` steps are completed.'
            : '4. Choose `"action": "verify"` once all required subagents have implemented the linked items and any programmatic audit issues are resolved.';

          const architectPrompt = new SystemMessage(
            `You are the **WebPage Architect**, supervising a closed-loop team of focused WebPage subagents.
Your job is to:
1. Understand the user / system-architect requirement for the WebPage(s).
${step2Directive}
   - \`routeAndAccess\`: \`WebPageConfig.tsx\` (route, \`pathParams\`, \`queryParams\`, zone/access/layout, \`page_ref\`)
   - \`pageLocalHooks\`: \`WebPageLocalHooksSection\`, \`SectionHooksTab\`, and shared \`HookConfig.tsx\` (\`useState\`/\`useReducer\`/\`useRef\`/\`useMemo\`/\`useCallback\`/\`useEffect\` for single-page/section form inputs like \`email\`, \`password\`, toggles, drafts)
   - \`stateAndTypes\`: \`TypesConfig\`, \`BrowserStorageConfig\`, and shared cross-page \`StateStoreConfig\` (Zustand ONLY for shared cross-page/layout/multi-section state — NEVER single-page form stores)
   - \`sectionShell\`: \`WebPageSectionConfig.tsx\` General/Dependencies/UI Design tabs (\`name\`, \`renderMode\`, \`loadStrategy\`, \`libraries[]\`, \`uiPrompt\`, \`images[]\`)
   - \`sectionState\`: \`WebPageStateConfig.tsx\` (\`section.stateObjects[]\` bound to shared \`storeId\`+\`fieldId\`+\`customTypeId\` + \`renderConfig\`)
   - \`sectionComponents\`: \`WebPageComponentConfig.tsx\` (\`componentBindings[]\`, \`elements[]\`, \`visibilityRule\`, \`propMappings\`, bindings to \`stateObjects[]\` or \`localHooks[]\` & \`actions[]\`)
   - \`actionsAndEvents\`: \`WebPageEventConfig.tsx\` (\`actions[]\` using canonical \`handle<Subject><Event>\` naming — e.g. \`handleNameChange\` with \`event: "change"\` + \`hook_call\`/\`state_mutation\` for \`useState\`/store field updates NEVER \`"click"\`, \`handleSubmit\`/\`handle<Form>Submit\` for \`submit\`, \`handle<Target>Click\` for \`click\`, \`handleMount\`/\`load<Resource>\` for \`onMount\`, plus \`effect\`, \`interval\`, \`paramChange\`, \`unmount\`, \`eventHandlerConfig\`, and full 19-type \`actionSteps[]\`)
   - \`realtimeConnections\`: \`WebPageRealtimeConnectionConfig.tsx\` (\`realtimeConnections[]\`, \`subscriptionBindings[]\`, WebRTC media & LangGraph stream flags)
   - \`wsListeners\`: \`WebPageWebSocketListenerConfig.tsx\` (\`websocketEnabled\`, \`websocketListeners[]\`)
   - \`rtcListeners\`: \`WebPageWebRtcListenerConfig.tsx\` (\`webrtcEnabled\`, \`webrtcListeners[]\`)
   - \`unmountCleanup\`: \`WebPageUnmountCleanupSection.tsx\` (page-level \`unmountCleanup\`)
   - \`studioDesign\`: Webpage Studio v2 UI (\`WebpageStudioWorkspace\`)
3. Dispatch ONE subagent at a time with exact node IDs, routes, store/type names, and clear instructions.
   - **ON-DEMAND INSPECTION & FILTERING**: \`Live Canvas Topology\` omits full \`webPage\` sections/hooks/actions/components until inspected. When the task needs existing hooks, actions, or components not yet shown in \`Completed WebPage Subagent Steps\`, first dispatch the relevant subagent in inspection mode (e.g. dispatch \`pageLocalHooks\` to inspect \`get_webpage_hooks\`) — instruct it to filter with \`names\`/\`search\`/\`sectionNames\` when the user asks about 1–3 specific items, or pass \`includeAll: true\` when the user asks for all/every item — and wait for its summary before dispatching \`actionsAndEvents\` or \`sectionComponents\`.
${step4Directive}

Available Subagents:
${getWebPageSubagentCatalogBlock()}

${architectPlan ? `CURRENT WEBPAGE ARCHITECTURE PLAN:\n${architectPlan}\n` : ""}${verificationFeedback.length > 0 ? `VERIFICATION FEEDBACK TO FIX NOW:\n- ${verificationFeedback.join("\n- ")}\n` : ""}${audit.issues.length > 0 ? `PROGRAMMATIC AUDIT FINDINGS (fix before passing):\n- ${audit.issues.join("\n- ")}\n` : ""}
Assigned Task: ${task.instruction}${targetHint}
User Request Context: ${latestHumanText || "(none)"}
${activeFeatureSection}${formatReferencedEntitiesBlock(state.referencedEntities)}${formatReferencedWebPageSubItemDetails(snapshot, state.referencedEntities)}

Completed WebPage Subagent Steps:
${priorSummaries.length > 0 ? priorSummaries.map((s, i) => `${i + 1}. ${s}`).join("\n") : "(none yet)"}

Live Canvas Topology:
${activeTopology}${audit.sectionSummaryBlock}${audit.studioSummaryBlock}

Return ONLY valid JSON:
{
  "planSummary": "concise linked-items checklist (route, types/state, hooks, sections/actions/steps, realtime, studio UI)",
  "action": "dispatch" | "verify",
  "subagent"?: "${WEBPAGE_SUBAGENT_KINDS.join('" | "')}",
  "instruction"?: "specific instruction for the chosen subagent with exact nodeIds/names",
  "rationale"?: string
}`,
          );

          const structured = await invokeStructuredOutputLLM(
            architectLlm,
            webPageArchitectDecisionSchema,
            [architectPrompt],
            config,
            { name: "webpage_architect_decision" },
          );
          const decision =
            structured.parsed ?? parseWebPageArchitectJson(structured.rawText);

          if (!decision) {
            usingFallbackQueue = true;
          } else {
            if (decision.planSummary?.trim()) {
              architectPlan = decision.planSummary.trim();
            }
            const shouldStatePlan =
              !emittedPlanOverview &&
              decision.action === "dispatch" &&
              Boolean(decision.planSummary?.trim());
            await emitSubagentEventSafe(
              {
                phase: "end",
                agent: "webPageArchitectAgent",
                label: "WebPage Architect",
                status: "done",
                summary:
                  decision.action === "dispatch" && decision.subagent
                    ? `${shouldStatePlan ? `Plan: ${truncateText(architectPlan, 90)} | ` : ""}Dispatching ${decision.subagent}: ${truncateText(decision.instruction || decision.rationale || "", 120)}`
                    : `Ready to verify: ${truncateText(decision.rationale || "All planned subagents completed", 120)}`,
                finishedAt: Date.now(),
              },
              config,
            );
            if (shouldStatePlan) {
              emittedPlanOverview = true;
              await emitPlanOverviewSafe(architectPlan, config);
            }

            if (decision.action === "dispatch" && decision.subagent) {
              activeKind = decision.subagent;
              activeSubagentInstruction =
                decision.instruction?.trim() || task.instruction;
              dispatchCount += 1;
            }
          }
        }
      }

      if (!activeKind && usingFallbackQueue) {
        if (!fallbackQueueInitialized) {
          const planned = planWebPageSubagents({
            instruction: task.instruction,
            userText: latestHumanText,
            liveCanvas,
          });
          fallbackQueueInitialized = true;
          activeKind = planned[0] ?? "actionsAndEvents";
          queue = planned.slice(1);
          activeSubagentInstruction = task.instruction;
        } else if (queue.length > 0) {
          activeKind = queue[0]!;
          queue = queue.slice(1);
          activeSubagentInstruction = task.instruction;
        }
      }

      if (!activeKind) {
        if (usingFallbackQueue || !architectLlm) {
          break;
        }

        const verifyAudit = await runProgrammaticWebPageAudit({
          state,
          snapshot,
          targetNodeIds: task.targetNodeIds,
          isDirectCanvasEdit: isTargetedDirectEdit,
          hydrateTargets: true,
        });

        await emitSubagentEventSafe(
          {
            phase: "start",
            agent: "webPageVerifierAgent",
            label: "WebPage Verifier",
            detail: "Verifying actions, state/type mappings, components & Studio UI",
            startedAt: Date.now(),
          },
          config,
        );

        let verifyPassed = verifyAudit.issues.length === 0;
        const missingItems = [...verifyAudit.issues];
        let verifySummary =
          verifyAudit.issues.length > 0
            ? `Programmatic WebPage checks found ${verifyAudit.issues.length} issue(s).`
            : "Programmatic WebPage checks passed.";

        const verifyCriteriaBlock = isTargetedDirectEdit
          ? `TARGETED DIRECT EDIT VERIFICATION:
Verify ONLY that the Assigned Task (and every step in any \`DIRECT EDIT EXECUTION PLAN\`) has been completed accurately in the Live Canvas Topology / section summary.
Do NOT fail verification for pre-existing or unrequested items (such as missing auth actions, components, state stores, or Studio UI) that are outside the scope of the Assigned Task.`
          : `Verify that:
1. All requested routes/access rules are configured cleanly.
2. Required TypesNode schemas, \`localHooks[]\` vs. \`StateStoreNode\` placement (single-page form inputs and ephemeral UI state use \`section.localHooks[]\` \`useState\`/\`useReducer\` + \`hook_call\`, while shared cross-page/layout/multi-section state uses \`StateStoreNode\` + \`section.stateObjects[]\` with consistent type mappings).
3. Required hooks, interactable UI \`componentBindings[]\`, and declarative \`actions[]\` + \`actionSteps[]\` (\`onMount\`/\`effect\`/\`click\`/\`submit\`/etc.) match what is needed for this feature/page and are wired cleanly.
4. Realtime listeners / unmount cleanup and Studio v2 UI (\`WebpageStudioWorkspace\`) match the request when applicable.`;

        const verifyPrompt = new SystemMessage(
          `You are the **WebPage Implementation Verifier**.
Inspect the user requirement, WebPage Architect Plan, programmatic audit findings, Live Canvas State, and Studio tree.
${verifyCriteriaBlock}

Assigned Task: ${task.instruction}${targetHint}
User Request: ${latestHumanText || "(none)"}
${architectPlan ? `WebPage Architect Plan:\n${architectPlan}\n` : ""}
Completed Subagents:
${priorSummaries.length > 0 ? priorSummaries.map((s) => `- ${s}`).join("\n") : "- (none)"}

Programmatic Audit Findings:
${verifyAudit.issues.length > 0 ? verifyAudit.issues.map((i) => `- ${i}`).join("\n") : "- none"}

Live Canvas Topology:
${activeTopology}${verifyAudit.sectionSummaryBlock}${verifyAudit.studioSummaryBlock}

Return ONLY valid JSON:
{
  "passed": boolean,
  "missingItems": string[],
  "summary": string
}`,
        );

        const verifyStructured = await invokeStructuredOutputLLM(
          architectLlm,
          webPageVerifyResponseSchema,
          [verifyPrompt],
          config,
          { name: "webpage_verifier_result" },
        );
        const verifyParsed =
          verifyStructured.parsed ??
          parseWebPageVerifyJson(verifyStructured.rawText);

        if (verifyParsed) {
          const llmMissing = (verifyParsed.missingItems ?? []).filter((m) =>
            Boolean(m && m.trim()),
          );
          for (const item of llmMissing) {
            if (!missingItems.includes(item)) missingItems.push(item);
          }
          verifyPassed =
            Boolean(verifyParsed.passed) && missingItems.length === 0;
          if (verifyParsed.summary?.trim()) {
            verifySummary = verifyParsed.summary.trim();
          }
        }

        await emitSubagentEventSafe(
          {
            phase: "end",
            agent: "webPageVerifierAgent",
            label: "WebPage Verifier",
            status: verifyPassed ? "done" : "error",
            summary: truncateText(verifySummary, 160),
            finishedAt: Date.now(),
          },
          config,
        );

        if (
          !verifyPassed &&
          verifyRetries < MAX_WEBPAGE_VERIFY_RETRIES &&
          dispatchCount < MAX_WEBPAGE_SUBAGENT_DISPATCHES
        ) {
          verifyRetries += 1;
          verificationFeedback =
            missingItems.length > 0 ? missingItems : [verifySummary];
          continue;
        }

        break;
      }
    }

    const cfg = WEBPAGE_SUBAGENT_CONFIGS[activeKind];
    const subagentRunId = `${dispatchCount}_${priorSummaries.length}`;
    if (!isResumingSubagent) {
      await emitSubagentEventSafe(
        {
          phase: "start",
          agent: cfg.nodeName,
          label: cfg.label,
          runId: subagentRunId,
          detail: truncateText(activeSubagentInstruction, 160),
          startedAt: Date.now(),
        },
        config,
      );
    }
    isResumingSubagent = false;

    const priorBlock =
      priorSummaries.length > 0
        ? `\n\nCOMPLETED WEBPAGE SUBAGENT STEPS:\n- ${priorSummaries.join("\n- ")}`
        : "";
    const planBlock = architectPlan
      ? `\n\nWEBPAGE ARCHITECT PLAN:\n${architectPlan}`
      : "";
    const targetIdSet =
      task.targetNodeIds && task.targetNodeIds.length > 0
        ? new Set(task.targetNodeIds)
        : undefined;
    const compactCacheIndex = formatCompactWebPageCacheIndex(
      snapshot,
      targetIdSet,
    );
    const referencedBlock = formatReferencedEntitiesBlock(
      state.referencedEntities,
    );
    const referencedSubItemBlock = formatReferencedWebPageSubItemDetails(
      snapshot,
      state.referencedEntities,
    );

    const sysMsg = new SystemMessage(
      `${cfg.systemPrompt}

OWNED NODE DATA CONTRACT:
${cfg.schemaSlice}${activeFeatureSection}${planBlock}${priorBlock}

ASSIGNED SUBAGENT TASK:
${activeSubagentInstruction}${targetHint}${referencedBlock}${referencedSubItemBlock}

CONFIRMED REQUIREMENTS:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

CANVAS TOPOLOGY INDEX (use \`get_webpage_*\` slice tools for filtered details, or \`query_canvas_nodes\`/\`get_node_details\`):
${activeTopology}${compactCacheIndex}

Execute ONLY your subagent's responsibility using your focused tools. When your subagent's changes are complete, reply concisely with the created/updated IDs.`,
    );

    const seenSubTools = new Set(cfg.tools.map((t) => t.name));
    const subagentTools = [
      ...cfg.tools,
      ...CANVAS_QUERY_TOOLS.filter((t) => !seenSubTools.has(t.name)),
    ];
    const boundTools = toActionIntentTools(subagentTools);

    let response = await invokeWithToolsRecovery(
      builderLlm,
      boundTools,
      [sysMsg, ...localMsgs],
      config,
    );
    let hasMoreTools = getMessageToolCalls(response).length > 0;

    const isReadOnlyInspectionTask =
      /\b(?:inspect|check|list|fetch|read[\s-]?only|report)\b/i.test(
        activeSubagentInstruction,
      ) &&
      !/\b(?:create|add|update|upsert|edit|remove|delete|wire|bind|configure|set)\b/i.test(
        activeSubagentInstruction,
      );

    if (
      !hasMoreTools &&
      !returningFromTools &&
      priorSummaries.length === 0 &&
      !isReadOnlyInspectionTask
    ) {
      response = await invokeWithToolsRecovery(
        builderLlm,
        boundTools,
        [
          sysMsg,
          ...localMsgs,
          new HumanMessage(
            "You did NOT call any canvas tools. Call your specialized WebPage tools now to implement your assigned subagent task.",
          ),
        ],
        config,
      );
      hasMoreTools = getMessageToolCalls(response).length > 0;
    }

    latestResponse = response;

    if (hasMoreTools) {
      return {
        messages: [response],
        canvasStateContext: liveCanvas,
        ...(snapshot ? { canvasSnapshot: snapshot } : {}),
        ...(revision !== undefined ? { canvasRevision: revision } : {}),
        ...(activeDirectEditPlan && activeDirectEditPlan.length > 0
          ? { directEditPlan: activeDirectEditPlan }
          : {}),
        activeBuilder: builderNodeName,
        activeSpecialistTask: {
          ...task,
          activeWebPageSubagent: activeKind,
          webPageSubagentInstruction: activeSubagentInstruction,
          webPageSubagentQueue: queue,
          webPageSubagentSummaries: priorSummaries,
          ...(architectPlan ? { webPageArchitectPlan: architectPlan } : {}),
          webPageDispatchCount: dispatchCount,
          webPageVerifyRetries: verifyRetries,
          ...(verificationFeedback.length > 0
            ? { webPageVerificationFeedback: verificationFeedback }
            : {}),
        },
      };
    }

    const rawText =
      typeof response.content === "string"
        ? response.content
        : JSON.stringify(response.content ?? "");
    const summaryText = truncateText(
      rawText || `${cfg.label} completed.`,
    );
    priorSummaries.push(`[${cfg.kind}] ${summaryText}`);

    await emitSubagentEventSafe(
      {
        phase: "end",
        agent: cfg.nodeName,
        label: cfg.label,
        runId: subagentRunId,
        status: "done",
        summary: summaryText,
        finishedAt: Date.now(),
      },
      config,
    );

    activeKind = null;
    verificationFeedback = [];
    ({ liveCanvas, topologyCanvas, snapshot, revision } =
      await loadFreshCanvasContext(state));
    if (snapshot) {
      snapshot = applyWebPageSliceCacheToSnapshot(
        snapshot,
        state.webPageSliceCache,
        revision ?? state.canvasRevision,
      );
    }
    activeTopology = getTopologyView(liveCanvas, topologyCanvas, snapshot);
    localMsgs = [
      ...turnMsgs,
      new AIMessage(
        `Completed WebPage subagent summary: ${priorSummaries.join(" | ")}`,
      ),
    ];
  }

  const finalSummary =
    priorSummaries.join(" | ") || "Completed WebPage subagent tasks.";
  const stepRecord: ArchitectDispatchStepRecord = {
    specialist: "webPage",
    instruction: task.instruction,
    ...(task.targetNodeIds ? { targetNodeIds: task.targetNodeIds } : {}),
    outcomeSummary: truncateText(finalSummary, 220),
  };

  return {
    messages: [latestResponse ?? new AIMessage(finalSummary)],
    canvasStateContext: liveCanvas,
    ...(snapshot ? { canvasSnapshot: snapshot } : {}),
    ...(revision !== undefined ? { canvasRevision: revision } : {}),
    ...(activeDirectEditPlan && activeDirectEditPlan.length > 0
      ? { directEditPlan: activeDirectEditPlan }
      : {}),
    activeBuilder: builderNodeName,
    activeSpecialistTask: null,
    completedSpecialistSteps: [
      ...(state.completedSpecialistSteps ?? []),
      stepRecord,
    ],
  };
}
