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
  type PageSection,
  type StudioDocumentRecord,
  type StudioNode,
} from "@workspace/canvas";
import type { ArchitectDispatchStepRecord } from "@workspace/types";
import { z } from "zod";
import type { SupportedChatModel } from "../../llmFactory";
import { hasLiveCanvasState } from "../../prompts";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import {
  addWebPageActionTool,
  CANVAS_QUERY_TOOLS,
  configureWebPageRealtimeAndCleanupTool,
  connectHookEdgeTool,
  connectStateStoreEdgeTool,
  connectTypeReferenceEdgeTool,
  inspectCanvasGraphTool,
  inspectStudioComponentsTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  patchNodeDataTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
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
  upsertWebPageSectionTool,
  upsertWebPageTool,
} from "../../tools";
import {
  auditAuthWebPageStructure,
  detectAuthPageDomainPollution,
  isAuthRoutePage,
  isPlaceholderApiCallRoute,
  readApiCallStepRoute,
} from "../../tools/gateway-and-auth/web-page/authPageGuard";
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
  "stateAndTypes",
  "hooks",
  "sectionsAndActions",
  "realtimeAndCleanup",
  "studioDesign",
] as const;

export type WebPageSubagentKind = (typeof WEBPAGE_SUBAGENT_KINDS)[number];

export const MAX_WEBPAGE_SUBAGENT_DISPATCHES = 8;
export const MAX_WEBPAGE_VERIFY_RETRIES = 2;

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
      "WebPageHeaderSection, WebPageParametersSection, WebPageProtectionSection, WebPageMembershipSection, Zone Layout, PageRef",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}\` (Route/Access/Layout fields): { label: string; route?: string; pathParams?: Parameter[]; queryParams?: Parameter[]; zoneId?: string; useZoneDefault?: boolean; accessType?: "public" | "private" | "role-gated" | "payment-gated" | "org-gated"; requireAuth?: boolean; allowedRoles?: string[]; requiredPlans?: string[]; allowedOrgRoles?: string[]; redirectTo?: string; isAuthPage?: boolean; isLayout?: boolean; layoutNavVariant?: "topbar" | "sidebar" | "both"; renderMode?: "server" | "client"; uiPrompt?: string }
- \`${BACKEND_NODE_PAGE_REF}\`: { targetPageId: string; label?: string; description?: string }`,
    tools: [
      inspectCanvasGraphTool,
      upsertWebPageTool,
      upsertPageRefTool,
      patchNodeDataTool,
    ],
    systemPrompt: `You are the **WebPage Route, Parameters, Protection & Layout Subagent**.
You own ONLY the page-level shell of \`${BACKEND_NODE_WEB_PAGE}\` (\`WebPageHeaderSection\`, \`WebPageParametersSection\`, \`WebPageProtectionSection\`, \`WebPageMembershipSection\`, zone \`layout\`) and \`${BACKEND_NODE_PAGE_REF}\`.
STRICT RULES:
1. \`label\` and \`route\` on \`${BACKEND_NODE_WEB_PAGE}\` are unified as the clean route path (e.g. \`"/"\`, \`"/login"\`, \`"/chat"\`, \`"/c/[id]"\`, or \`"layout"\` when \`isLayout: true\`). Never append \`-page\`.
2. NEVER create \`WebPageNode\`s for \`/api/*\` paths (\`/api/auth/login\`, \`/api/auth/register\`, \`/api/auth/callback\`, \`/api/auth/signout\`) — Better Auth's \`/api/auth/[...all]\` handles them automatically.
3. Dynamic segments like \`"/c/[id]"\` or query strings like \`"/search?q="\`, as well as \`pathParams\` / \`queryParams\`, are configured via \`upsert_web_page\`.
4. Protection & zone membership: set \`zoneId\`, \`accessType\`, \`requireAuth\`, \`allowedRoles\` / \`allowedOrgRoles\` / \`requiredPlans\`, \`redirectTo\`, and \`isAuthPage\` (true for \`/login\`, \`/auth/login\`, \`/register\`, \`/signup\`).
5. Do NOT create sections, actions, stateObjects, realtime listeners, or Studio trees in this subagent — those are owned by sibling WebPage subagents.`,
  },

  stateAndTypes: {
    kind: "stateAndTypes",
    nodeName: "webPageStateStoreAgent",
    label: "WebPage State Store & Types Subagent",
    sectionsCovered:
      "TypesNode (DTOs/Interfaces/Enums), StateStoreNode (Zustand fields/reducers/actions), BrowserStorageNode & State/Type Edges",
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
You own ONLY the data contracts consumed by \`${BACKEND_NODE_WEB_PAGE}\`: \`${BACKEND_NODE_CUSTOM_TYPES}\`, \`state_store\`, \`browser_storage\`, and their edges (\`connect_state_store_edge\`, \`connect_type_reference_edge\`).
STRICT RULES:
1. **Types FIRST**: Whenever a page needs non-primitive / structured data (entities, DTOs, form payloads, filters, table rows, enums), create or update the TypeScript interface/type/enum on the global \`TypesNode\` via \`upsert_types_node\` FIRST so \`StateStoreNode\` fields and \`section.stateObjects[]\` can bind \`customTypeId\` cleanly without type mismatches.
2. **Shared State Variables on StateStoreNode (ONLY for Cross-Page / Layout / Multi-Section State)**: ONLY create or update \`StateStoreNode\` via \`upsert_state_store\` when state is **shared across multiple pages**, shared between a **zone layout and child pages**, shared across **multiple distinct sections**, or needs **Zustand store actions / unmount cleanup** (e.g. \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`, \`useCartStore\`). **NEVER create single-page form stores (like \`useLoginStore\` or \`useSignupStore\`) for local form fields (\`email\`, \`password\`, \`name\`) or ephemeral UI toggles/drafts** — those belong in \`section.localHooks[]\` (\`hooks\` subagent). Reuse existing stores (never create duplicate stores), and define both UI-rendered fields (e.g., \`items\`, \`selectedItem\`) AND background store flags (e.g., \`isLoading\`, \`error\`) with accurate TypeScript types, \`customTypeId\`, \`defaultValue\`, and store actions (\`populate\`/\`reset\`/custom).
3. **Browser Persistence**: Use \`upsert_browser_storage\` for persisted client keys (\`localStorage\`/\`sessionStorage\`).
4. **Wire Edges**: When a target \`webPageNodeId\` already exists on the canvas, wire \`connect_state_store_edge\` / \`connect_type_reference_edge\` as needed.`,
  },

  hooks: {
    kind: "hooks",
    nodeName: "webPageHooksAgent",
    label: "WebPage Hooks Subagent",
    sectionsCovered:
      "HooksNode (App/Zone shared custom, useSyncExternalStore, useContext hooks), connect_hook_edge, WebPage localHooks & Section localHooks",
    schemaSlice: `- \`${BACKEND_NODE_HOOK}\` (\`upsert_custom_hook\`): { nodeId?, scope: "app" | "zone", zoneId?, hookName, hookType: "custom" | "useSyncExternalStore" | "useContext", returnType?, actionSteps?: [{ type: "define_hook" | "api_call" | "transform" | "state_mutation", ... }] }
- \`${BACKEND_NODE_WEB_PAGE}.localHooks[]\` / \`sections[].localHooks[]\`: HookItem[] (component-local \`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, \`useContext\`)`,
    tools: [
      inspectCanvasGraphTool,
      upsertCustomHookTool,
      connectHookEdgeTool,
      upsertWebPageTool,
      upsertWebPageSectionTool,
    ],
    systemPrompt: `You are the **WebPage Hooks Subagent**.
You own ONLY React hooks for \`${BACKEND_NODE_WEB_PAGE}\`: shared App/Zone \`${BACKEND_NODE_HOOK}\` (\`upsert_custom_hook\` + \`connect_hook_edge\`) and page/section-scoped \`localHooks[]\` (\`upsert_web_page\` / \`upsert_web_page_section\`).
STRICT RULES:
1. **When to Use Local Hooks vs. Shared \`HookNode\` vs. \`StateStoreNode\`**:
   - **Component/Section-Local Hooks (\`section.localHooks[]\` / \`page.localHooks[]\`, \`renderMode: "client"\`)**: ALWAYS use local \`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`, and \`useContext\` consumer for **single-page or single-section state & logic** — including form inputs and local validation/submission flags (\`email\`, \`password\`, \`name\`, \`isSubmitting\`, \`error\` on \`/login\` or \`/signup\`), modal/dropdown toggles (\`isOpen\`), active tab state, search/composer drafts (\`inputText\`, \`searchQuery\`), DOM refs, derived calculations, and local effects. These are mutated via \`hook_call\` (\`setter\`/\`dispatch\`), NOT \`StateStoreNode\`.
   - **Shared \`HookNode\` (\`upsert_custom_hook\`, \`scope: "app" | "zone"\`, \`hookType: "custom" | "useSyncExternalStore" | "useContext"\`)**: Use ONLY when a custom hook or Context provider is **reused across multiple pages or sections**, and wire it via \`connect_hook_edge\` (\`hook-out-<hookId>\` -> \`section-hook-in:<sectionId>:<hookId>\`).
   - Do NOT put cross-page shared application state (like \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`) in \`localHooks[]\` — that belongs in \`StateStoreNode\`.
2. Inside a \`hookType: "custom"\` hook's \`actionSteps[]\`, use \`{ type: "define_hook", defineHookType, defineHookVarName, defineHookSetterName, defineHookValueType, defineHookInitialValue, defineHookDeps }\` alongside \`api_call\`, \`transform\`, and \`state_mutation\`.`,
  },

  sectionsAndActions: {
    kind: "sectionsAndActions",
    nodeName: "webPageActionAgent",
    label: "WebPage Actions, Sections & Bindings Subagent",
    sectionsCovered:
      "SectionList, SectionBlock, SectionStateObjectsList, SectionHooksStrip, SectionComponentBindingsList, SectionActionRow, WebPageEventConfig (ActionFlowEditor, Mount/Effect/Interval/ParamChange/Unmount/Item-Scoped)",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[]\`: [{ id, name, renderMode?: "server" | "client", loadStrategy?: "eager" | "dynamic" | "dynamic-no-ssr", stateObjects?: [{ id, name, type, isArray?, storeId?, fieldId?, customTypeId?, renderConfig?, itemEvents? }], hookRefs?: [{ hookNodeId, hookId, hookName? }], localHooks?: HookItem[], componentBindings?: [{ id, name, label?, component, variant?, stateName?, disabledStateName?, loadingStateName?, actionName?, propMappings? }], actions?: [{ id, name, event: "onMount" | "unmount" | "effect" | "interval" | "paramChange" | "visibilityChange" | "beforeUnload" | "click" | "doubleClick" | "submit" | "change" | "input" | "focus" | "blur" | "keyDown" | "scroll" | "navigateToPage", scope?: "section" | "item", itemSourceStateId?, itemContextFields?, mountConfig?: { strategy: "client" | "ssr", cacheMode?: string }, effectConfig?: { dependencies?: string[], variableMappings?: [...], debounceMs?: number }, intervalConfig?: { intervalMs: number, runImmediately?: boolean }, paramChangeConfig?: { watchPathParams?: string[], watchQueryParams?: string[] }, unmountConfig?: { scope?: "page" | "section", keepalive?: boolean, resetStoreNodeIds?: string[] }, actionSteps?: [{ type: "api_call" | "auth" | "state_mutation" | "hook_call" | "navigation" | "notification" | "reset_form" | "update_query_params" | "transform" | "browser_storage" | "storage_put" | "websocket_emit" | "webrtc_emit" | "condition" | "loop" | "parallel" | "try_catch" | "variable" | "early_return", ... }] }] }]
- \`${BACKEND_NODE_WEB_PAGE}.localHooks[]\`: HookItem[] (page-scoped React hooks)`,
    tools: [
      inspectCanvasGraphTool,
      upsertWebPageSectionTool,
      addWebPageActionTool,
      removeWebPageActionTool,
      removeWebPageComponentTool,
      renameWebPageActionTool,
      connectHookEdgeTool,
      upsertStateStoreTool,
      upsertCustomHookTool,
      upsertTypesNodeTool,
    ],
    systemPrompt: `You are the **WebPage Actions, Sections, State Mapping & Component Bindings Subagent**.
You own ONLY \`sections[]\` (\`stateObjects[]\`, \`componentBindings[]\`, \`actions[]\`/\`actionSteps[]\`, \`localHooks[]\`, \`hookRefs[]\`) and page \`localHooks[]\` on \`${BACKEND_NODE_WEB_PAGE}\`.
STRICT RULES:
1. **INSPECT & TRAVERSE SECTIONS FIRST**: When editing an existing \`webPage\`, call \`get_node_details\` or \`traverse_canvas_graph\` on \`webPageNodeId\` first to traverse its existing \`sections[]\` (\`stateObjects[]\`, \`localHooks[]\`, \`hookRefs[]\`, \`componentBindings[]\`, \`actions[]\`, and connected stores/hooks/endpoints) so you understand what is already on the page and reuse existing section IDs cleanly. Always pass the exact \`webPageNodeId\` of the page you are editing and NEVER mix state, hooks, or actions from one page onto another page!
2. **AUTH PAGE RULES (CRITICAL)**:
   - On \`/login\`, \`/auth/login\`, \`/register\`, \`/signup\`, or \`isAuthPage: true\`: ALWAYS ensure a working auth submit action exists with declarative \`type: "auth"\` \`actionSteps[]\` (\`authOperation: "signInEmail"\` on login, \`"signUpEmail"\` on signup/register, plus \`"signInSocial"\` if OAuth is used) bound to auth fields (\`email\`, \`password\`, \`name\`). NEVER use \`api_call\` to \`/api/auth/*\`.
   - NEVER add chat/messaging or unrelated domain state, hooks, or actions (\`messages\`, \`inputText\`, \`sendMessage\`, \`component: "chat"\`) onto auth pages — and remove any stray non-auth hooks/state if present.
3. **Local Hooks vs. Rendered Store State (\`StateStoreNode\`) & Type Mapping**:
   - **Use \`section.localHooks[]\` (\`useState\`/\`useReducer\`/etc.) + \`hook_call\` steps** for single-page / single-section ephemeral state: form inputs (\`email\`, \`password\`, \`name\` on \`/login\`/\`/signup\`), local toggles (\`isOpen\`), active tabs, draft text, DOM refs, and derived \`useMemo\` values. Bind UI inputs directly to the hook variable name (\`stateName\` = hook \`name\`).
   - **Use \`section.stateObjects[]\` (\`RENDER STATE\`) ONLY for UI-rendered fields of a shared \`StateStoreNode\`** (\`storeId\` + \`fieldId\`, plus \`customTypeId\` via \`TypesNode\` for non-primitives) when state is shared across pages, layouts, or multiple sections (e.g. \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`). Keep background store variables on \`StateStoreNode\` and mutate them via \`state_mutation\` (\`stateTargetKind: "store"\`). NEVER create or reference one-off form \`StateStoreNode\`s (like \`useLoginStore\`) for single-page form inputs.
4. **Action Triggers & WebPageEventConfig**:
   - Use the right trigger \`event\`: \`onMount\` (with \`mountConfig: { strategy: "client" | "ssr" }\` — use \`"client"\` if auth/store/browser steps exist), \`effect\` (\`effectConfig\` with watched variables), \`interval\` (\`intervalConfig\`), \`paramChange\` (\`paramChangeConfig\`), \`click\`/\`submit\`/\`change\`/\`input\`, \`navigateToPage\`, or \`unmount\` (\`unmountConfig\`).
   - For per-item list/table row actions, set \`scope: "item"\`, \`itemSourceStateId\`, and \`itemContextFields: ["id"]\` (or the item key).
   - Every action MUST declare complete ordered \`actionSteps[]\` (e.g. \`state_mutation\` loading=true, \`api_call\` with \`method\`+\`route\`, \`state_mutation\` with result/error, \`navigation\` or \`notification\`, \`state_mutation\` loading=false).
5. **Single action / remove / move**: Prefer \`add_web_page_action\` for single button/action additions, \`remove_web_page_component\` / \`remove_web_page_action\` / \`rename_web_page_action\` for deletions/renames. For moves between sections, ALWAYS add to destination BEFORE removing from source.
6. **Component Props Mapping**: Set \`componentBindings[]\` accurately (\`component\`, \`stateName\`, \`disabledStateName\`, \`loadingStateName\`, \`actionName\`, \`propMappings.labelBinding\`, and \`propMappings.extraProps\` for \`disabled\`, \`loading\`, \`variant\`, \`className\`, \`data-*\`, \`aria-*\`; never bind \`stateName\`/\`valueStateName\` on \`button\`).`,
  },

  realtimeAndCleanup: {
    kind: "realtimeAndCleanup",
    nodeName: "webPageRealtimeAgent",
    label: "WebPage Realtime & Unmount Cleanup Subagent",
    sectionsCovered:
      "WebSocketSection, WebRtcSection, RealtimeConnectionList, Page Unmount Cleanup, WebPageUnmountCleanupSection",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}\` (Realtime & Cleanup fields): { websocketEnabled?: boolean; websocketListeners?: [{ id, websocketNodeId?, websocketListenerId?, eventName?, description? }]; webrtcEnabled?: boolean; webrtcListeners?: [{ id, webrtcNodeId?, webrtcListenerId?, eventName?, description? }]; realtimeConnections?: [{ id, protocol: "SSE" | "WEBSOCKET" | "WEBRTC" | "POLLING" | "API_PUSH", eventName?, room?, pollingIntervalMs?, streamUrl?, actionSteps? }]; unmountCleanup?: { enabled?: boolean; resetStoreIds?: string[]; resetFields?: [{ storeId, storeName, fieldId?, fieldName }]; actionSteps?: FrontendActionStep[]; keepalive?: boolean } }`,
    tools: [
      inspectCanvasGraphTool,
      configureWebPageRealtimeAndCleanupTool,
      upsertWebPageTool,
      addWebPageActionTool,
    ],
    systemPrompt: `You are the **WebPage Realtime & Unmount Cleanup Subagent**.
You own ONLY \`WebSocketSection\` (\`websocketEnabled\`, \`websocketListeners[]\`), \`WebRtcSection\` (\`webrtcEnabled\`, \`webrtcListeners[]\`), \`RealtimeConnectionList\` (\`realtimeConnections[]\`), and \`Page Unmount Cleanup\` (\`unmountCleanup\`: \`resetStoreIds\`, \`resetFields\`, \`actionSteps\`, \`keepalive\`) on \`${BACKEND_NODE_WEB_PAGE}\`.
STRICT RULES:
1. Prefer \`configure_web_page_realtime_and_cleanup\` with exact \`webPageNodeId\` to configure inbound WebSocket/WebRTC listeners, SSE/Polling \`realtimeConnections[]\`, and \`unmountCleanup\`.
2. For \`unmountCleanup\`, pass \`resetStoreNames\` / \`resetStoreIds\` to reset full Zustand stores on unmount, or \`resetFields\` (\`storeName\`, \`fieldName\`) to reset specific fields.
3. For outbound \`websocket_emit\` / \`webrtc_emit\` actions on a page section, use \`add_web_page_action\` with \`websocketNodeId\`/\`websocketEmitterId\`/\`websocketEmitterName\` or \`webrtcNodeId\`/\`webrtcEmitterId\`/\`webrtcEmitterName\`.`,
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
3. Use \`upsert_studio_tree\` for full tree/subtree builds, \`mutate_studio_node\` for targeted edits (\`insert\`/\`update\`/\`move\`/\`reorder\`/\`wrap\`/\`unwrap\`/\`group\`/\`duplicate\`/\`delete\` — prefer \`reorder\` with \`orderedChildIds\` to reorder siblings), and \`upsert_studio_theme_and_components\` for theme/custom components.
4. Preserve \`children-slot\` on \`isLayout: true\` layouts, and only bind \`actionName\` / \`valueStateName\` values that exist on the page/stores.`,
  },
};

const ROUTE_AND_ACCESS_RE =
  /\b(route|path|url|page|islayout|zone\s+layout|page\s+layout|layout\.tsx|pathparam|queryparam|param|access|protect|private|public|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|redirect|zone|membership|page_ref|pageref|login|register|signup|landing|dashboard|create\s+(?:the\s+)?web\s*page|add\s+(?:the\s+)?web\s*page|rename\s+(?:the\s+)?(?:page|route))\b/i;

const STATE_AND_TYPES_RE =
  /\b(state_store|statestore|zustand|typesnode|custom\s*type|dto|interface|enum|type\s*mapping|browser_storage|localstorage|sessionstorage)\b/i;

const HOOKS_RE =
  /\b(hooknode|shared\s*hook|custom\s*hook|localhook|hookref|usesyncexternalstore|usecontext)\b/i;

const SECTIONS_AND_ACTIONS_RE =
  /\b(section|button|form|action|actionstep|click|submit|onmount|change|state|stateobject|statestore|state_store|zustand|hook|localhook|hookref|usestate|usememo|usecallback|useref|usereducer|useeffect|usecontext|component|card|table|input|chat|sidebar|topbar|badge|alert|select|tabs|dialog|modal|api_call|state_mutation|hook_call|navigation|notification|signin|signup|signout|remove|delete|rename|move)\b/i;

const REALTIME_AND_CLEANUP_RE =
  /\b(websocket|ws[\s_-]|webrtc|sse|server[\s-]?sent|polling|realtime|real[\s-]?time|listener|subscribe|unmount|cleanup|unmountcleanup|resetstore|resetfield|keepalive|stream)\b/i;

const STUDIO_DESIGN_RE =
  /\b(studio|edit\s+ui|flexbox|grid(?:\s+layout)?|responsive|tablet|mobile|theme|themetoken|palette|customcomponent|frame|slot|uiprompt|visual\s+layout|styling|css|tailwind|spacing|padding)\b/i;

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
}): WebPageSubagentKind[] {
  const { instruction, userText = "", liveCanvas = "" } = params;
  const combined = `${instruction}\n${userText}`.trim();

  if (AUTH_ONLY_ROUTE_CREATION_RE.test(instruction.trim())) {
    return ["routeAndAccess"];
  }

  const chosen: WebPageSubagentKind[] = [];
  const hasAnyWebPageOnCanvas =
    hasLiveCanvasState(liveCanvas) && /\bwebPage\b/i.test(liveCanvas);

  if (ROUTE_AND_ACCESS_RE.test(combined) || !hasAnyWebPageOnCanvas) {
    chosen.push("routeAndAccess");
  }
  if (STATE_AND_TYPES_RE.test(combined)) {
    chosen.push("stateAndTypes");
  }
  if (HOOKS_RE.test(combined)) {
    chosen.push("hooks");
  }
  if (SECTIONS_AND_ACTIONS_RE.test(combined)) {
    chosen.push("sectionsAndActions");
  }
  if (REALTIME_AND_CLEANUP_RE.test(combined)) {
    chosen.push("realtimeAndCleanup");
  }
  if (STUDIO_DESIGN_RE.test(combined)) {
    chosen.push("studioDesign");
  }

  if (chosen.length === 0) {
    return hasAnyWebPageOnCanvas
      ? ["sectionsAndActions"]
      : ["routeAndAccess", "sectionsAndActions"];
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

export interface RunWebPageCoordinatorParams {
  state: typeof GraphAnnotation.State;
  config: RunnableConfig;
  builderLlm: SupportedChatModel;
  architectLlm?: SupportedChatModel;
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
}): Promise<WebPageAuditReport> {
  const { state, snapshot, targetNodeIds } = params;
  if (!snapshot) {
    return { issues: [], sectionSummaryBlock: "", studioSummaryBlock: "" };
  }

  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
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
          `Auth WebPage "${pageLabel}" (${page.id}) has section(s) configured but NO \`type: "auth"\` action (\`signInEmail\` / \`signUpEmail\` / \`signInSocial\`). Configure a declarative \`type: "auth"\` submit action in \`sectionsAndActions\` so users can authenticate.`,
        );
      }
      issues.push(...auditAuthWebPageStructure(page));
    }

    const typeMismatches = getWebPageTypeMismatches(
      sections,
      nodes as unknown as BackendNode[],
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

      for (const act of sec.actions || []) {
        if (act.name) actionNamesOnPage.add(act.name);
        const steps = Array.isArray(act.actionSteps) ? act.actionSteps : [];
        if (act.event !== "navigateToPage" && act.event !== "unmount" && steps.length === 0) {
          issues.push(
            `WebPage "${pageLabel}" action "${act.name}" (${act.event}) has 0 actionSteps; configure declarative actionSteps[] in sectionsAndActions.`,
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

  const sectionTraversal = formatWebPageSectionTraversal(
    targetPages.length > 0 ? [...targetPages, ...nodes.filter((n) => n.type !== "webPage")] : nodes,
    edges,
  );

  return {
    issues,
    sectionSummaryBlock: sectionTraversal ? `\n\n${sectionTraversal}` : "",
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
  loadFreshCanvasContext,
}: RunWebPageCoordinatorParams): Promise<
  Partial<typeof GraphAnnotation.State> & { messages: BaseMessage[] }
> {
  let { liveCanvas, topologyCanvas, snapshot, revision } =
    await loadFreshCanvasContext(state);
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

  const lastIncomingMsg = state.messages[state.messages.length - 1];
  const returningFromTools = lastIncomingMsg?.type === "tool";

  const isValidKind = (k: unknown): k is WebPageSubagentKind =>
    typeof k === "string" &&
    (WEBPAGE_SUBAGENT_KINDS as readonly string[]).includes(k);

  let activeKind: WebPageSubagentKind | null =
    returningFromTools && isValidKind(task.activeWebPageSubagent)
      ? task.activeWebPageSubagent
      : null;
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

  let fallbackQueueInitialized = returningFromTools && queue.length > 0;
  let usingFallbackQueue = !architectLlm;

  let latestResponse: BaseMessage | undefined;
  let localMsgs = [...turnMsgs];

  while (true) {
    if (!activeKind) {
      const audit = await runProgrammaticWebPageAudit({
        state,
        snapshot,
        targetNodeIds: task.targetNodeIds,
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

          const architectPrompt = new SystemMessage(
            `You are the **WebPage Architect**, supervising a closed-loop team of focused WebPage subagents.
Your job is to:
1. Understand the user / system-architect requirement for the WebPage(s).
2. Think through ALL linked items needed for a complete, type-safe, interactive page — **strictly separating page-local hooks from shared Zustand stores**:
   - \`routeAndAccess\`: Page route/params/access/layout/\`page_ref\`
   - \`hooks\`: Page/section-local \`localHooks[]\` (\`useState\`, \`useReducer\`, \`useRef\`, \`useMemo\`, \`useCallback\`, \`useEffect\`) for **single-page/section form inputs (\`email\`, \`password\` on \`/login\`/\`/signup\`), local toggles, drafts, refs, and derived state**, plus shared App/Zone \`HookNode\` when reused across multiple pages/sections
   - \`stateAndTypes\`: \`TypesNode\` custom DTOs/interfaces/enums, \`BrowserStorageNode\`, and \`StateStoreNode\` (Zustand) **ONLY for shared cross-page, layout-to-page, multi-section, or store-reset client state** (e.g. \`useAuthStore\`, \`useLayoutStore\`, \`useChatStore\`, \`useCartStore\` — NEVER dispatch \`stateAndTypes\` to create a single-page form store like \`useLoginStore\`)
   - \`sectionsAndActions\`: \`sections[]\`, \`localHooks[]\` (or \`stateObjects[]\` bound to shared \`storeId\`+\`fieldId\`+\`customTypeId\`), interactable \`componentBindings[]\` (inputs, buttons, cards, tables, forms, etc.), and declarative \`actions[]\` + \`actionSteps[]\` (\`hook_call\` for local \`useState\`/\`useReducer\`, \`state_mutation\` for shared \`StateStoreNode\`, \`onMount\`, \`effect\`, \`interval\`, \`paramChange\`, \`unmount\`, \`click\`, \`submit\`, \`scope: "item"\`)
   - \`realtimeAndCleanup\`: \`websocketListeners[]\`, \`webrtcListeners[]\`, \`realtimeConnections[]\`, \`unmountCleanup\`
   - \`studioDesign\`: Webpage Studio v2 UI (\`WebpageStudioWorkspace\` layout frames, interactable components, responsive styles, bindings, themeTokens)
3. Dispatch ONE subagent at a time with exact node IDs, routes, store/type names, and clear instructions.
4. Choose \`"action": "verify"\` once all required subagents have implemented the linked items and any programmatic audit issues are resolved.

Available Subagents:
${getWebPageSubagentCatalogBlock()}

${architectPlan ? `CURRENT WEBPAGE ARCHITECTURE PLAN:\n${architectPlan}\n` : ""}${verificationFeedback.length > 0 ? `VERIFICATION FEEDBACK TO FIX NOW:\n- ${verificationFeedback.join("\n- ")}\n` : ""}${audit.issues.length > 0 ? `PROGRAMMATIC AUDIT FINDINGS (fix before passing):\n- ${audit.issues.join("\n- ")}\n` : ""}
Assigned Task: ${task.instruction}${targetHint}
User Request Context: ${latestHumanText || "(none)"}
${activeFeatureSection}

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
            await emitSubagentEventSafe(
              {
                phase: "end",
                agent: "webPageArchitectAgent",
                label: "WebPage Architect",
                status: "done",
                summary:
                  decision.action === "dispatch" && decision.subagent
                    ? `Dispatching ${decision.subagent}: ${truncateText(decision.instruction || decision.rationale || "", 120)}`
                    : `Ready to verify: ${truncateText(decision.rationale || "All planned subagents completed", 120)}`,
                finishedAt: Date.now(),
              },
              config,
            );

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
          activeKind = planned[0] ?? "sectionsAndActions";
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

        let verifyPassed = audit.issues.length === 0;
        const missingItems = [...audit.issues];
        let verifySummary =
          audit.issues.length > 0
            ? `Programmatic WebPage checks found ${audit.issues.length} issue(s).`
            : "Programmatic WebPage checks passed.";

        const verifyPrompt = new SystemMessage(
          `You are the **WebPage Implementation Verifier**.
Inspect the user requirement, WebPage Architect Plan, programmatic audit findings, Live Canvas State, and Studio tree.
Verify that:
1. All requested routes/access rules are configured cleanly.
2. Required TypesNode schemas, \`localHooks[]\` vs. \`StateStoreNode\` placement (single-page form inputs and ephemeral UI state use \`section.localHooks[]\` \`useState\`/\`useReducer\` + \`hook_call\`, while shared cross-page/layout/multi-section state uses \`StateStoreNode\` + \`section.stateObjects[]\` with consistent type mappings).
3. Required hooks, interactable UI \`componentBindings[]\`, and declarative \`actions[]\` + \`actionSteps[]\` (\`onMount\`/\`effect\`/\`click\`/\`submit\`/etc.) match what is needed for this feature/page and are wired cleanly.
4. Realtime listeners / unmount cleanup and Studio v2 UI (\`WebpageStudioWorkspace\`) match the request when applicable.

Assigned Task: ${task.instruction}${targetHint}
User Request: ${latestHumanText || "(none)"}
${architectPlan ? `WebPage Architect Plan:\n${architectPlan}\n` : ""}
Completed Subagents:
${priorSummaries.length > 0 ? priorSummaries.map((s) => `- ${s}`).join("\n") : "- (none)"}

Programmatic Audit Findings:
${audit.issues.length > 0 ? audit.issues.map((i) => `- ${i}`).join("\n") : "- none"}

Live Canvas Topology:
${activeTopology}${audit.sectionSummaryBlock}${audit.studioSummaryBlock}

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
    await emitSubagentEventSafe(
      {
        phase: "start",
        agent: cfg.nodeName,
        label: cfg.label,
        detail: truncateText(activeSubagentInstruction, 160),
        startedAt: Date.now(),
      },
      config,
    );

    const priorBlock =
      priorSummaries.length > 0
        ? `\n\nCOMPLETED WEBPAGE SUBAGENT STEPS:\n- ${priorSummaries.join("\n- ")}`
        : "";
    const planBlock = architectPlan
      ? `\n\nWEBPAGE ARCHITECT PLAN:\n${architectPlan}`
      : "";

    const sysMsg = new SystemMessage(
      `${cfg.systemPrompt}

OWNED NODE DATA CONTRACT:
${cfg.schemaSlice}${activeFeatureSection}${planBlock}${priorBlock}

ASSIGNED SUBAGENT TASK:
${activeSubagentInstruction}${targetHint}

CONFIRMED REQUIREMENTS:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

CANVAS TOPOLOGY INDEX (use \`query_canvas_nodes\`, \`get_node_details\`, or \`traverse_canvas_graph\` for full section/action/store details):
${activeTopology}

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

    if (!hasMoreTools && !returningFromTools && priorSummaries.length === 0) {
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
        activeBuilder: "webPageAgent",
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
    activeBuilder: "webPageAgent",
    activeSpecialistTask: null,
    completedSpecialistSteps: [
      ...(state.completedSpecialistSteps ?? []),
      stepRecord,
    ],
  };
}
