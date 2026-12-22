import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
} from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { BACKEND_NODE_PAGE_REF, BACKEND_NODE_WEB_PAGE } from "@workspace/canvas";
import type { ArchitectDispatchStepRecord } from "@workspace/types";
import type { SupportedChatModel } from "../../llmFactory";
import { hasLiveCanvasState } from "../../prompts";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../../state";
import {
  addWebPageActionTool,
  configureWebPageRealtimeAndCleanupTool,
  connectHookEdgeTool,
  inspectCanvasGraphTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  patchNodeDataTool,
  removeWebPageActionTool,
  removeWebPageComponentTool,
  renameWebPageActionTool,
  toActionIntentTools,
  upsertCustomHookTool,
  upsertPageRefTool,
  upsertStateStoreTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertWebPageSectionTool,
  upsertWebPageTool,
} from "../../tools";
import {
  getMessageToolCalls,
  invokeWithToolsRecovery,
  sliceCurrentTurnMessages,
} from "../utils";
import { getActiveFeatureProgress } from "../featureSlices";

export const WEBPAGE_SUBAGENT_KINDS = [
  "routeAndAccess",
  "sectionsAndActions",
  "realtimeAndCleanup",
  "studioDesign",
] as const;

export type WebPageSubagentKind = (typeof WEBPAGE_SUBAGENT_KINDS)[number];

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

  sectionsAndActions: {
    kind: "sectionsAndActions",
    nodeName: "webPageSectionAgent",
    label: "WebPage Sections, Hooks & Actions Subagent",
    sectionsCovered:
      "SectionList, SectionBlock, SectionStateObjectsList, SectionHooksStrip, SectionComponentBindingsList, SectionActionRow, WebPageLocalHooksSection",
    schemaSlice: `- \`${BACKEND_NODE_WEB_PAGE}.sections[]\`: [{ id, name, renderMode?: "server" | "client", loadStrategy?: "eager" | "dynamic" | "dynamic-no-ssr", stateObjects?: [{ id, name, type, isArray?, storeId?, fieldId?, customTypeId?, renderConfig?, itemEvents? }], hookRefs?: [{ hookNodeId, hookId, hookName? }], localHooks?: HookItem[], componentBindings?: [{ id, name, label?, component, variant?, stateName?, disabledStateName?, loadingStateName?, actionName?, propMappings? }], actions?: [{ id, name, event: "click" | "submit" | "change" | "onMount" | "unmount" | "interval" | "effect" | "sse" | "websocket" | "webrtc", scope?: "section" | "item", actionSteps?: [{ type: "api_call" | "auth" | "state_mutation" | "hook_call" | "navigation" | "notification" | "reset_form" | "update_query_params" | "transform" | "browser_storage" | "storage_put" | "websocket_emit" | "webrtc_emit" | "condition", ... }] }] }]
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
    ],
    systemPrompt: `You are the **WebPage Sections, State, Hooks & Actions Subagent**.
You own ONLY \`sections[]\` (\`stateObjects[]\`, \`componentBindings[]\`, \`actions[]\`/\`actionSteps[]\`, \`localHooks[]\`, \`hookRefs[]\`) and page \`localHooks[]\` on \`${BACKEND_NODE_WEB_PAGE}\`.
STRICT RULES:
1. **TARGET THE EXACT WEBPAGE**: Always pass the exact \`webPageNodeId\` of the page you are editing. NEVER mix state, hooks, or actions from one page onto another page!
2. **AUTH PAGE ISOLATION RULE (CRITICAL)**: On authentication pages (\`/login\`, \`/auth/login\`, \`/register\`, \`/signup\`, or \`isAuthPage: true\`), NEVER add chat/messaging or unrelated domain state, hooks, or actions (e.g. \`messages\`, \`inputText\`, \`sendMessage\`, \`component: "chat"\`). Auth pages use ONLY declarative \`type: "auth"\` steps (\`authOperation\`: \`"signInEmail"\`, \`"signUpEmail"\`, \`"signInSocial"\`, \`"signOut"\`) with auth fields (\`email\`, \`password\`, \`name\`) — or Better Auth's built-in form when no custom section is requested. NEVER use \`api_call\` to \`/api/auth/*\`.
3. **Rendered State vs. Background State**: \`section.stateObjects[]\` is ONLY for Zustand \`StateStoreNode\` variables rendered on the UI (bound via \`storeId\`+\`fieldId\`, non-primitives typed via \`TypesNode\` \`customTypeId\`). Keep background state variables on \`StateStoreNode\` and mutate them in \`actions[]\` (\`state_mutation\`).
4. **Hooks**: Put component-local React hooks (\`useState\`, \`useMemo\`, \`useCallback\`, \`useRef\`, \`useReducer\`, \`useEffect\`, \`useContext\`) in \`section.localHooks[]\` (\`renderMode: "client"\`) or \`page.localHooks[]\`. Include shared App/Zone \`HookNode\` items via \`section.hookRefs[]\` (\`hook-out-<hookId>\` -> \`section-hook-in:<sectionId>:<hookId>\`). Use \`type: "hook_call"\` to call setters/dispatch/custom hooks.
5. **Single action / remove / move**: Prefer \`add_web_page_action\` for single button/action additions, \`remove_web_page_component\` / \`remove_web_page_action\` / \`rename_web_page_action\` for deletions/renames. For moves between sections, ALWAYS add to destination BEFORE removing from source.
6. **Component Props**: Set \`propMappings.labelBinding\` for button/element text and \`propMappings.extraProps\` for \`disabled\`, \`loading\`, \`variant\`, \`className\`, \`data-*\`, \`aria-*\` (never bind \`stateName\`/\`valueStateName\` on \`button\`).`,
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
      "Edit UI (Studio v2 Node Tree, Responsive Overrides, Theme Tokens, Custom Components), WebPageAiPromptsSection, WebPageCodeSyncSection",
    schemaSlice: `- Studio v2 Tree: \`StudioFrameNode\` (\`nodeType: "frame"\`, \`frameLayout: { display: "stack-v" | "stack-h" | "grid", gap, padding }\`), \`StudioComponentNode\` (\`componentType\`, \`actionName\`, \`valueStateName\`, \`responsive\`, \`style\`, \`slots\`), \`StudioChildrenSlotNode\` (\`nodeType: "children-slot"\` on \`isLayout: true\`), \`ThemeDesignTokens\`, \`CustomStudioComponent\``,
    tools: [
      inspectCanvasGraphTool,
      inspectStudioTreeTool,
      upsertStudioTreeTool,
      mutateStudioNodeTool,
      upsertStudioThemeAndComponentsTool,
      upsertWebPageTool,
    ],
    systemPrompt: `You are the **WebPage Studio & Visual Design Subagent**.
You own ONLY Webpage Studio v2 visual trees (\`Edit UI\`), responsive Flexbox/Grid layouts, \`themeTokens\`, \`customComponents\`, and \`uiPrompt\` on \`${BACKEND_NODE_WEB_PAGE}\`.
STRICT RULES:
1. ALWAYS call \`inspect_studio_tree\` first to inspect existing Studio node IDs and available \`actions[]\` / \`stateObjects[]\` bindings before mutating.
2. Use \`upsert_studio_tree\` for full tree/subtree replacements, \`mutate_studio_node\` for targeted node edits (\`insert\`/\`update\`/\`move\`/\`wrap\`/\`unwrap\`/\`group\`/\`duplicate\`/\`delete\`, including \`slotKey\` for composite components), and \`upsert_studio_theme_and_components\` for WebApp theme tokens / custom components.
3. Always preserve \`children-slot\` on \`isLayout: true\` layout nodes, and never invent unbound \`actionName\` / \`valueStateName\` values not present on the page.`,
  },
};

const ROUTE_AND_ACCESS_RE =
  /\b(route|path|url|page|islayout|zone\s+layout|page\s+layout|layout\.tsx|pathparam|queryparam|param|access|protect|private|public|role[\s-]?gated|org[\s-]?gated|payment[\s-]?gated|redirect|zone|membership|page_ref|pageref|login|register|signup|landing|dashboard|create\s+(?:the\s+)?web\s*page|add\s+(?:the\s+)?web\s*page|rename\s+(?:the\s+)?(?:page|route))\b/i;

const SECTIONS_AND_ACTIONS_RE =
  /\b(section|button|form|action|actionstep|click|submit|onmount|change|state|stateobject|statestore|state_store|zustand|hook|localhook|hookref|usestate|usememo|usecallback|useref|usereducer|useeffect|usecontext|component|card|table|input|chat|sidebar|topbar|badge|alert|select|tabs|dialog|modal|api_call|state_mutation|hook_call|navigation|notification|signin|signup|signout|remove|delete|rename|move)\b/i;

const REALTIME_AND_CLEANUP_RE =
  /\b(websocket|ws[\s_-]|webrtc|sse|server[\s-]?sent|polling|realtime|real[\s-]?time|listener|subscribe|unmount|cleanup|unmountcleanup|resetstore|resetfield|keepalive|stream)\b/i;

const STUDIO_DESIGN_RE =
  /\b(studio|edit\s+ui|flexbox|grid(?:\s+layout)?|responsive|tablet|mobile|theme|themetoken|palette|customcomponent|frame|slot|uiprompt|visual\s+layout|styling|css|tailwind|spacing|padding)\b/i;

const AUTH_ONLY_ROUTE_CREATION_RE =
  /^\s*(?:create|add|ensure|setup|set\s+up)\s+(?:public\s+)?(?:auth\s+)?(?:web\s*pages?\s+)?(?:\/?(?:auth\/)?(?:login|register|signup|sign-in|sign-up)(?:\s*(?:,|and)\s*\/?(?:auth\/)?(?:login|register|signup|sign-in|sign-up))*)\s*(?:\(.*\))?\s*$/i;

/**
 * Selects the ordered subset of WebPage subagents needed for a given instruction/request.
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
  loadFreshCanvasContext: (
    state: typeof GraphAnnotation.State,
  ) => Promise<{ liveCanvas: string }>;
}

/**
 * Coordinates the 4 focused WebPage subagents sequentially inside `webPageAgent`,
 * refreshing live canvas context between subagents so downstream subagents
 * (e.g. `sectionsAndActions` or `realtimeAndCleanup`) observe IDs created upstream.
 */
export async function runWebPageCoordinatorStep({
  state,
  config,
  builderLlm,
  loadFreshCanvasContext,
}: RunWebPageCoordinatorParams) {
  let { liveCanvas } = await loadFreshCanvasContext(state);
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

  const turnMsgs = sliceCurrentTurnMessages(state.messages, 6);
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

  let activeKind: WebPageSubagentKind;
  let queue: WebPageSubagentKind[];
  let priorSummaries: string[] = [
    ...(task.webPageSubagentSummaries ?? []),
  ];

  const isValidKind = (k: unknown): k is WebPageSubagentKind =>
    typeof k === "string" &&
    (WEBPAGE_SUBAGENT_KINDS as readonly string[]).includes(k);

  if (returningFromTools && isValidKind(task.activeWebPageSubagent)) {
    activeKind = task.activeWebPageSubagent;
    queue = (task.webPageSubagentQueue ?? []).filter(isValidKind);
  } else {
    const planned = planWebPageSubagents({
      instruction: task.instruction,
      userText: latestHumanText,
      liveCanvas,
    });
    activeKind = planned[0] ?? "sectionsAndActions";
    queue = planned.slice(1);
    priorSummaries = [];
  }

  let latestResponse: BaseMessage | undefined;
  let localMsgs = [...turnMsgs];

  while (true) {
    const cfg = WEBPAGE_SUBAGENT_CONFIGS[activeKind];
    await emitSubagentEventSafe(
      {
        phase: "start",
        agent: cfg.nodeName,
        label: cfg.label,
        detail: truncateText(task.instruction, 160),
        startedAt: Date.now(),
      },
      config,
    );

    const priorBlock =
      priorSummaries.length > 0
        ? `\n\nCOMPLETED WEBPAGE SUBAGENT STEPS:\n- ${priorSummaries.join("\n- ")}`
        : "";

    const sysMsg = new SystemMessage(
      `${cfg.systemPrompt}

OWNED NODE DATA CONTRACT:
${cfg.schemaSlice}${activeFeatureSection}${priorBlock}

ASSIGNED ARCHITECT TASK:
${task.instruction}${targetHint}

CONFIRMED REQUIREMENTS:
- Functional: ${req.functional.join("; ") || "none"}
- Non-Functional: ${req.nonFunctional.join("; ") || "none"}

CURRENT LIVE CANVAS STATE:
${liveCanvas}

Execute ONLY your subagent's responsibility using your focused tools. When your subagent's changes are complete, reply concisely with the created/updated IDs.`,
    );

    const subagentTools = hasLiveCanvasState(liveCanvas)
      ? cfg.tools.filter((t) => t.name !== "inspect_canvas_graph")
      : cfg.tools;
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
        activeBuilder: "webPageAgent",
        activeSpecialistTask: {
          ...task,
          activeWebPageSubagent: activeKind,
          webPageSubagentQueue: queue,
          webPageSubagentSummaries: priorSummaries,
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

    if (queue.length === 0) {
      break;
    }

    // Advance to the next queued WebPage subagent with freshly refreshed canvas state.
    activeKind = queue[0]!;
    queue = queue.slice(1);
    ({ liveCanvas } = await loadFreshCanvasContext(state));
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
    activeBuilder: "webPageAgent",
    activeSpecialistTask: null,
    completedSpecialistSteps: [
      ...(state.completedSpecialistSteps ?? []),
      stepRecord,
    ],
  };
}
