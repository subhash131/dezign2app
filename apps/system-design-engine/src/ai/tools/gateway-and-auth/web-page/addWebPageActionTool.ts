import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import {
  WEB_PAGE_EVENTS,
  generateCanvasId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  hookItemSchema,
  type HookItem,
  type SectionHookRef,
} from "@workspace/canvas";
import type { FrontendActionStepLike, FrontendFieldSource } from "@workspace/types";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { enrichActionSteps } from "../../frontendStepConfig";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
} from "../../routeNaming";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution, isPlaceholderApiCallRoute } from "./authPageGuard";
import {
  buildWiredEdgeKeySet,
  hydrateTargetWebPageNode,
  resolveTargetWebPage,
  wireActionApiCallEndpoints,
  wireActionWebRtcEmits,
  wireActionWebSocketEmits,
} from "./sectionHelpers";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import {
  COMPONENT_TYPE_ALIASES,
  pickNonEmptyString,
  stripNullishFields,
} from "./sectionInputNormalization";
import {
  normalizeWebPageActionTriggerEvent,
  resolveWebPageActionTriggerEvent,
} from "./webPageActionConvention";

function normalizeAddWebPageActionInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;

  const sectionId = pickNonEmptyString(next.sectionId, next.secId);
  if (sectionId) next.sectionId = sectionId;

  const actionName = pickNonEmptyString(next.actionName, next.name, next.title);
  if (actionName) next.actionName = actionName;

  const triggerEvent = pickNonEmptyString(next.event, next.trigger, next.eventName, next.on);
  if (triggerEvent) {
    next.event = normalizeWebPageActionTriggerEvent(triggerEvent) ?? triggerEvent;
  }

  const buttonLabel = pickNonEmptyString(next.buttonLabel, next.label);
  if (buttonLabel) next.buttonLabel = buttonLabel;

  const rawComp = pickNonEmptyString(next.componentType, next.component);
  if (rawComp) {
    const lower = rawComp.toLowerCase();
    next.componentType = COMPONENT_TYPE_ALIASES[lower] ?? lower;
  }

  const authEmail = pickNonEmptyString(next.authEmailSource, next.email);
  if (authEmail) next.authEmailSource = authEmail;
  const authPassword = pickNonEmptyString(next.authPasswordSource, next.password);
  if (authPassword) next.authPasswordSource = authPassword;
  const authName = pickNonEmptyString(next.authNameSource, next.name);
  if (authName && next.authOperation) next.authNameSource = authName;

  return next;
}

const addWebPageActionSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID, label, or route (e.g. 'demo-page' or 'page-...')"),
  sectionId: z
    .string()
    .optional()
    .describe("Existing sectionId (`secId`), or omit to add to the existing section"),
  sectionName: z
    .string()
    .optional()
    .describe("Section title when creating a new section (defaults to 'Main Content')"),
  actionName: z
    .string()
    .describe(
      "Canonical camelCase action name (`handle<Subject><Event>`), e.g. 'handleNameChange', 'handleSubmit', 'handleDeleteClick', 'handleMount'",
    ),
  event: z
    .enum(WEB_PAGE_EVENTS)
    .optional()
    .describe(
      "Trigger event: 'click', 'submit', 'change', 'onMount', 'unmount', 'effect', 'interval', 'paramChange', 'visibilityChange', 'beforeUnload', 'focus', 'blur', 'hover', 'drag', 'dblclick', 'keydown', 'keyup', 'mouseenter', 'mouseleave', 'navigateToPage'",
    ),
  buttonLabel: z
    .string()
    .optional()
    .describe("UI button/component label inside the section (e.g. 'Check Health')"),
  componentType: z
    .string()
    .optional()
    .describe("UI component type when buttonLabel is set (defaults to 'button')"),
  stateTargetKind: z
    .enum(["local", "store"])
    .optional()
    .describe("For state_mutation step: 'store' (shared StateStoreNode) or 'local'"),
  stateStoreNodeId: z
    .string()
    .optional()
    .describe("Target Zustand StateStoreNode ID or name for state_mutation"),
  stateKey: z
    .string()
    .optional()
    .describe("Target state field/variable name for state_mutation (e.g. 'email', 'isLoading')"),
  stateUpdateType: z
    .string()
    .optional()
    .describe("State mutation type: 'set', 'replace', 'append', 'prepend', 'remove', 'toggle', 'increment', 'decrement', 'reset'"),
  stateActionName: z
    .string()
    .optional()
    .describe("Reducer action to dispatch for the target StateStoreNode field (e.g. 'set', 'replace', 'append', 'toggle', 'reset', or custom action name)"),
  stateReducerName: z
    .string()
    .optional()
    .describe("Target field's reducer name on the StateStoreNode"),
  stateTargetFieldId: z
    .string()
    .optional()
    .describe("Target field ID on the StateStoreNode"),
  stateValueSource: z
    .object({
      kind: z.enum([
        "auth_token",
        "cookie",
        "event_target",
        "literal",
        "local_storage",
        "prev_response",
        "query_param",
        "realtime_payload",
        "route_param",
        "session_storage",
        "state_var",
        "user_input",
      ]),
    })
    .passthrough()
    .optional()
    .describe(
      "Value source for state_mutation (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
    ),
  hookNodeId: z
    .string()
    .optional()
    .describe("For hook_call step: 'local:section:<sectionId>', 'local:page:<pageId>', or shared HookNode ID"),
  hookId: z.string().optional().describe("Target hook item ID for hook_call"),
  hookName: z
    .string()
    .optional()
    .describe("Target hook variable name for hook_call (e.g. 'email', 'password')"),
  hookCallMode: z
    .enum(["setter", "dispatch", "call"])
    .optional()
    .describe("Hook call mode: 'setter' (useState), 'dispatch' (useReducer), or 'call'"),
  hookSetterName: z
    .string()
    .optional()
    .describe("Setter name for useState hook_call (e.g. 'setEmail')"),
  hookActionName: z
    .string()
    .optional()
    .describe("Action name for useReducer dispatch hook_call"),
  hookValueSource: z
    .object({
      kind: z.enum([
        "auth_token",
        "cookie",
        "event_target",
        "literal",
        "local_storage",
        "prev_response",
        "query_param",
        "realtime_payload",
        "route_param",
        "session_storage",
        "state_var",
        "user_input",
      ]),
    })
    .passthrough()
    .optional()
    .describe(
      "Value source for hook_call (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
    ),
  hookBindings: z
    .array(
      z.object({
        argName: z.string(),
        source: z.object({ kind: z.string() }).passthrough(),
      }),
    )
    .optional()
    .describe("Arguments for custom hook_call (hookCallMode: 'call')"),
  outputVariable: z
    .string()
    .optional()
    .describe("Optional output variable name for custom hook_call"),
  serviceNodeId: z.string().optional().describe("Target Service node ID for api_call"),
  endpointId: z.string().optional().describe("Target Service endpoint ID for api_call"),
  method: z.string().optional().describe("HTTP method e.g. 'GET', 'POST'"),
  route: z
    .string()
    .optional()
    .describe(
      "Endpoint route e.g. '/health', '/chat' (never append '-endpoint', '-route', or '-page' unless explicitly requested)",
    ),
  notifyMessage: z.string().optional().describe("Optional toast message after the call"),
  authOperation: z
    .enum([
      "signOut",
      "signInWithEmail",
      "signUpWithEmail",
      "signInSocial",
      "setActiveOrg",
      "leaveOrg",
      "getSession",
    ])
    .optional()
    .describe("Better Auth client operation (`authClient.*`) for auth UI buttons (e.g. 'signOut', 'signInWithEmail', 'signUpWithEmail', 'signInSocial')"),
  authProvider: z.string().optional().describe("OAuth provider when authOperation='signInSocial' (e.g. 'google', 'github')"),
  authCallbackUrl: z.string().optional().describe("Optional callback/redirect URL for Better Auth client call"),
  authEmailSource: z
    .union([z.string(), z.object({ kind: z.string() }).passthrough()])
    .optional()
    .describe("Email field variable name or state_var source object for signInWithEmail/signUpWithEmail (e.g. 'email' or { kind: 'state_var', stateKey: 'email', sourceType: 'local' }; do NOT use event_target e.currentTarget.email)"),
  authPasswordSource: z
    .union([z.string(), z.object({ kind: z.string() }).passthrough()])
    .optional()
    .describe("Password field variable name or state_var source object for signInWithEmail/signUpWithEmail (e.g. 'password' or { kind: 'state_var', stateKey: 'password', sourceType: 'local' }; do NOT use event_target e.currentTarget.password)"),
  authNameSource: z
    .union([z.string(), z.object({ kind: z.string() }).passthrough()])
    .optional()
    .describe("Name field variable name or state_var source object for signUpWithEmail (e.g. 'name' or { kind: 'state_var', stateKey: 'name', sourceType: 'local' })"),
  onSuccess: z
    .string()
    .optional()
    .describe("Optional post-auth success route or redirect (e.g. '/chat' or 'redirect:/chat')"),
  onError: z
    .string()
    .optional()
    .describe("Optional error hook variable/ID or error toast message on auth failure (e.g. 'error' or 'Invalid credentials')"),
  websocketNodeId: z.string().optional().describe("Target WebSocketNode ID for websocket_emit"),
  websocketEmitterId: z
    .string()
    .optional()
    .describe("Client emitter ID on WebSocketNode.data.clientEmitters[]"),
  websocketEmitterName: z
    .string()
    .optional()
    .describe("Client emitter event name (e.g. 'chat.send', 'message.create')"),
  webrtcNodeId: z.string().optional().describe("Target WebRtcNode ID for webrtc_emit"),
  webrtcEmitterId: z
    .string()
    .optional()
    .describe("Client emitter ID on WebRtcNode.data.rtcClientEmitters[]"),
  webrtcEmitterName: z
    .string()
    .optional()
    .describe("Client emitter signal/channel name (e.g. 'offer', 'chat.data')"),
  eventHandlerConfig: z
    .object({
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
    })
    .optional()
    .describe("Event handler options (preventDefault, stopPropagation, ignoreWhilePending, keyFilter, modifiers, defaultTargetRef)"),
  timingConfig: z
    .object({
      mode: z.enum(["none", "debounce", "throttle"]),
      delayMs: z.number(),
    })
    .optional()
    .describe("Execution timing config (debounce or throttle with delayMs)"),
});

/**
 * Lightweight flat tool mirroring the UI's SectionBlock + SectionComponentBindingsList flow:
 * adds/updates a single action (with optional `api_call` + toast) and optional bound UI
 * component (e.g. `button`) inside an existing WebPage component section.
 */
export const addWebPageActionTool = tool(
  async (input, config) => {
    const { state, projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);
    const userText = extractHumanConversationText(state);

    const webPages = nodes.filter((n) => n.type === "webPage");
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: resolveTargetWebPage(webPages, input.webPageNodeId),
    });
    if (!page) {
      const available = webPages
        .slice(0, 12)
        .map((n) => `${n.id} (${String(n.data?.label || n.data?.route || "Page")})`)
        .join(", ");
      return `Error: webPage "${input.webPageNodeId}" not found.${available ? ` Available webPage nodeIds: ${available}` : ""}`;
    }

    const authGuard = detectAuthPageDomainPollution({
      page,
      actionNames: [input.actionName],
      componentTypes: input.componentType ? [input.componentType] : [],
      actionStepTypes: [
        ...(input.websocketNodeId || input.websocketEmitterId || input.websocketEmitterName
          ? ["websocket_emit"]
          : []),
        ...(input.webrtcNodeId || input.webrtcEmitterId || input.webrtcEmitterName
          ? ["webrtc_emit"]
          : []),
      ],
      userText,
    });
    if (!authGuard.ok) {
      return JSON.stringify({
        ok: false,
        error: authGuard.error,
        message: authGuard.message,
      });
    }

    const prevSections = readPlainObjectArray(page.data?.sections);
    const matchedSection =
      (input.sectionId ? prevSections.find((s) => s.id === input.sectionId) : undefined) ??
      (input.sectionName
        ? prevSections.find(
          (s) =>
            typeof s.name === "string" &&
            s.name.trim().toLowerCase() === input.sectionName!.trim().toLowerCase(),
        )
        : undefined) ??
      prevSections[0];

    const sectionId =
      input.sectionId ||
      (typeof matchedSection?.id === "string" ? matchedSection.id : undefined) ||
      generateCanvasId("sec");
    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const sectionName =
      (existingIdx >= 0 && typeof prevSections[existingIdx]?.name === "string" && prevSections[existingIdx]?.name
        ? String(prevSections[existingIdx]?.name)
        : undefined) ||
      input.sectionName ||
      "Main Content";

    const prevActions =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.actions) : [];
    const prevStates =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.stateObjects) : [];
    const prevComponents =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.componentBindings) : [];

    const matchedPrevAction = prevActions.find(
      (pa) =>
        typeof pa.name === "string" &&
        pa.name.trim().toLowerCase() === input.actionName.trim().toLowerCase() &&
        typeof pa.id === "string",
    );
    const actionId =
      (typeof matchedPrevAction?.id === "string" ? matchedPrevAction.id : undefined) ||
      generateCanvasId("act");

    const sanitizedInputRoute = input.route
      ? sanitizeServiceEndpointRoute(input.route, userText)
      : undefined;
    if (sanitizedInputRoute && isPlaceholderApiCallRoute(sanitizedInputRoute)) {
      return JSON.stringify({
        ok: false,
        error: "invalid_api_call_route",
        message: `Blocked placeholder or built-in Better Auth api_call route "${sanitizedInputRoute}". Use \`authOperation\` for Better Auth flows, \`hookCallMode\`/\`hookName\` for local hook updates (\`onChange\`), \`stateKey\`/\`stateStoreNodeId\` for Zustand store updates, or a real domain Service endpoint route.`,
      });
    }
    const parsedSectionHooks = z
      .array(hookItemSchema)
      .safeParse(existingIdx >= 0 ? prevSections[existingIdx]?.localHooks : undefined);
    const sectionLocalHooks: HookItem[] = parsedSectionHooks.success
      ? parsedSectionHooks.data
      : [];
    const parsedPageHooks = z.array(hookItemSchema).safeParse(page.data?.localHooks);
    const pageLocalHooks: HookItem[] = parsedPageHooks.success ? parsedPageHooks.data : [];
    const sectionHookRefs: SectionHookRef[] =
      existingIdx >= 0 && Array.isArray(prevSections[existingIdx]?.hookRefs)
        ? (prevSections[existingIdx]!.hookRefs as SectionHookRef[])
        : [];
    const allLocalHooks = [...sectionLocalHooks, ...pageLocalHooks];
    const resolveHookOrVarSource = (raw: unknown): FrontendFieldSource | undefined => {
      if (raw === undefined || raw === null) return undefined;
      if (typeof raw === "object" && !Array.isArray(raw)) {
        return raw as FrontendFieldSource;
      }
      if (typeof raw !== "string" || !raw.trim()) return undefined;
      const trimmed = raw.trim();
      const matchedHook = allLocalHooks.find(
        (h) => h.id === trimmed || h.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (matchedHook) {
        return { kind: "state_var", stateKey: matchedHook.name } as FrontendFieldSource;
      }
      return { kind: "state_var", stateKey: trimmed } as FrontendFieldSource;
    };

    const rawSteps: FrontendActionStepLike[] = [];
    if (input.authOperation) {
      const emailSource = resolveHookOrVarSource(input.authEmailSource);
      const passwordSource = resolveHookOrVarSource(input.authPasswordSource);
      const nameSource = resolveHookOrVarSource(input.authNameSource);
      const onSuccessRoute = input.onSuccess
        ? input.onSuccess.trim().replace(/^redirect:\s*/i, "")
        : undefined;
      const onSuccessSteps: FrontendActionStepLike[] =
        onSuccessRoute && onSuccessRoute.startsWith("/")
          ? [{ type: "navigation", targetRoute: onSuccessRoute }]
          : [];
      const onErrorRaw = input.onError?.trim();
      const matchedErrorHook = onErrorRaw
        ? allLocalHooks.find(
          (h) => h.id === onErrorRaw || h.name.trim().toLowerCase() === onErrorRaw.toLowerCase(),
        )
        : undefined;
      const onErrorSteps: FrontendActionStepLike[] = matchedErrorHook
        ? [
          {
            type: "hook_call",
            hookNodeId: sectionLocalHooks.some((h) => h.id === matchedErrorHook.id)
              ? `local:section:${sectionId}`
              : `local:page:${page.id}`,
            hookId: matchedErrorHook.id,
            hookName: matchedErrorHook.name,
            hookCallMode: "setter",
            hookValueSource: {
              kind: "prev_response",
              stepId: input.authOperation,
              fieldPath: "error.message",
            },
          },
        ]
        : onErrorRaw
          ? [
            {
              type: "notification",
              notifyType: "toast",
              notifyLevel: "error",
              notifyMessage: onErrorRaw,
            },
          ]
          : [];
      rawSteps.push({
        type: "auth",
        authOperation: input.authOperation,
        ...(input.authProvider ? { authProvider: input.authProvider } : {}),
        ...(input.authCallbackUrl ? { authCallbackUrl: input.authCallbackUrl } : {}),
        ...(emailSource ? { authEmailSource: emailSource } : {}),
        ...(passwordSource ? { authPasswordSource: passwordSource } : {}),
        ...(nameSource ? { authNameSource: nameSource } : {}),
        ...(onSuccessSteps.length > 0 ? { enableOnSuccess: true, onSuccessSteps } : {}),
        ...(onErrorSteps.length > 0 ? { enableOnError: true, onErrorSteps } : {}),
      });
    }
    if (
      input.hookName ||
      input.hookId ||
      input.hookSetterName ||
      input.hookCallMode
    ) {
      const defaultTargetRef = input.eventHandlerConfig?.defaultTargetRef ?? "currentTarget";
      rawSteps.push({
        type: "hook_call",
        hookNodeId: input.hookNodeId || `local:section:${sectionId}`,
        ...(input.hookId ? { hookId: input.hookId } : {}),
        ...(input.hookName ? { hookName: input.hookName } : {}),
        hookCallMode: input.hookCallMode || "setter",
        ...(input.hookSetterName ? { hookSetterName: input.hookSetterName } : {}),
        ...(input.hookActionName ? { hookActionName: input.hookActionName } : {}),
        ...(input.outputVariable ? { outputVariable: input.outputVariable } : {}),
        ...(input.hookBindings
          ? { hookBindings: input.hookBindings as FrontendActionStepLike["hookBindings"] }
          : {}),
        ...(input.hookValueSource
          ? { hookValueSource: input.hookValueSource as FrontendFieldSource }
          : input.hookCallMode !== "call"
            ? {
              hookValueSource: {
                kind: "event_target",
                targetRef: defaultTargetRef,
                propPath: "value",
              } as FrontendFieldSource,
            }
            : {}),
      });
    }
    if (input.stateKey || input.stateStoreNodeId) {
      const defaultTargetRef = input.eventHandlerConfig?.defaultTargetRef ?? "currentTarget";
      rawSteps.push({
        type: "state_mutation",
        stateTargetKind: input.stateTargetKind || (input.stateStoreNodeId ? "store" : "local"),
        ...(input.stateStoreNodeId ? { stateStoreNodeId: input.stateStoreNodeId } : {}),
        ...(input.stateKey ? { stateKey: input.stateKey } : {}),
        ...(input.stateTargetFieldId ? { stateTargetFieldId: input.stateTargetFieldId } : {}),
        ...(input.stateReducerName ? { stateReducerName: input.stateReducerName } : {}),
        ...(input.stateActionName ? { stateActionName: input.stateActionName } : {}),
        ...(input.stateUpdateType ? { stateUpdateType: input.stateUpdateType } : {}),
        stateValueSource: (input.stateValueSource ?? {
          kind: "event_target",
          targetRef: defaultTargetRef,
          propPath: "value",
        }) as FrontendFieldSource,
      });
    }
    if (input.endpointId || sanitizedInputRoute || input.method || input.serviceNodeId) {
      rawSteps.push({
        type: "api_call",
        ...(input.method ? { method: input.method } : {}),
        ...(sanitizedInputRoute ? { route: sanitizedInputRoute } : {}),
        ...(input.serviceNodeId ? { serviceNodeId: input.serviceNodeId } : {}),
        ...(input.endpointId ? { endpointId: input.endpointId } : {}),
      });
    }
    if (input.websocketNodeId || input.websocketEmitterId || input.websocketEmitterName) {
      rawSteps.push({
        type: "websocket_emit",
        ...(input.websocketNodeId ? { websocketNodeId: input.websocketNodeId } : {}),
        ...(input.websocketEmitterId ? { websocketEmitterId: input.websocketEmitterId } : {}),
        ...(input.websocketEmitterName ? { websocketEmitterName: input.websocketEmitterName } : {}),
      });
    }
    if (input.webrtcNodeId || input.webrtcEmitterId || input.webrtcEmitterName) {
      rawSteps.push({
        type: "webrtc_emit",
        ...(input.webrtcNodeId ? { webrtcNodeId: input.webrtcNodeId } : {}),
        ...(input.webrtcEmitterId ? { webrtcEmitterId: input.webrtcEmitterId } : {}),
        ...(input.webrtcEmitterName ? { webrtcEmitterName: input.webrtcEmitterName } : {}),
      });
    }
    if (input.notifyMessage) {
      rawSteps.push({
        type: "notification",
        notifyType: "toast",
        notifyLevel: "info",
        notifyMessage: input.notifyMessage,
      });
    }

    const resolvedEvent = resolveWebPageActionTriggerEvent({
      rawEvent: input.event,
      actionName: input.actionName,
      componentTypes: input.componentType ? [input.componentType] : [],
      actionSteps: rawSteps as ReadonlyArray<Record<string, unknown>>,
      hasHookOrStateIntent: Boolean(
        input.hookCallMode || input.hookName || input.hookSetterName || input.stateKey || input.stateStoreNodeId,
      ),
      authOperation: input.authOperation,
    });

    const builtSteps = enrichActionSteps(rawSteps, {
      nodes,
      endpoints,
      sectionStates: prevStates.map((st) => ({
        id: typeof st.id === "string" ? st.id : undefined,
        name: typeof st.name === "string" ? st.name : undefined,
      })),
      pageNodeId: page.id,
      sectionId,
      sectionLocalHooks,
      pageLocalHooks,
      sectionHookRefs,
      actionEvent: resolvedEvent,
      defaultTargetRef: input.eventHandlerConfig?.defaultTargetRef,
    });

    const builtAction = {
      id: actionId,
      name: input.actionName,
      event: resolvedEvent,
      ...(input.eventHandlerConfig ? { eventHandlerConfig: input.eventHandlerConfig } : {}),
      ...(input.timingConfig ? { timingConfig: input.timingConfig } : {}),
      actionSteps: builtSteps,
    };

    const mergedActions = [
      ...prevActions.filter((pa) => pa.id !== actionId),
      builtAction,
    ];

    const shouldAddComponent = Boolean(input.buttonLabel || input.componentType);
    const compType = input.componentType || "button";
    const compLabel = input.buttonLabel || input.actionName;
    const matchedPrevComp = shouldAddComponent
      ? prevComponents.find(
        (pc) =>
          (pc.actionId === actionId ||
            (typeof pc.actionName === "string" &&
              pc.actionName.trim().toLowerCase() === input.actionName.trim().toLowerCase()) ||
            (typeof pc.label === "string" &&
              pc.label.trim().toLowerCase() === compLabel.trim().toLowerCase())) &&
          typeof pc.id === "string",
      )
      : undefined;
    const builtComponent = shouldAddComponent
      ? {
        ...(matchedPrevComp || {}),
        id:
          (typeof matchedPrevComp?.id === "string" ? matchedPrevComp.id : undefined) ||
          generateCanvasId("comp"),
        name: compLabel,
        label: compLabel,
        componentType: compType,
        variant:
          typeof matchedPrevComp?.variant === "string" ? matchedPrevComp.variant : "default",
        actionId,
        actionName: input.actionName,
        triggerEvent: builtAction.event,
      }
      : undefined;
    if (builtComponent && compType === "button" && "valueStateName" in builtComponent) {
      delete (builtComponent as Record<string, unknown>).valueStateName;
      delete (builtComponent as Record<string, unknown>).valueStateId;
      delete (builtComponent as Record<string, unknown>).valueStoreName;
    }

    const mergedComponents = builtComponent
      ? [...prevComponents.filter((pc) => pc.id !== builtComponent.id), builtComponent]
      : prevComponents;

    const updatedSection = {
      ...(existingIdx >= 0 ? prevSections[existingIdx] : {}),
      id: sectionId,
      name: sectionName,
      renderMode:
        (existingIdx >= 0 && typeof prevSections[existingIdx]?.renderMode === "string"
          ? prevSections[existingIdx]?.renderMode
          : undefined) || "client",
      loadStrategy:
        (existingIdx >= 0 && typeof prevSections[existingIdx]?.loadStrategy === "string"
          ? prevSections[existingIdx]?.loadStrategy
          : undefined) || "eager",
      actions: mergedActions,
      stateObjects: prevStates,
      componentBindings: mergedComponents,
    };

    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? updatedSection : s))
        : [...prevSections, updatedSection];

    const hasWsEmitStep = builtSteps.some((s) => s.type === "websocket_emit");
    const hasRtcEmitStep = builtSteps.some((s) => s.type === "webrtc_emit");
    try {
      await patchWebPageSectionsWithStudioSync({
        convex,
        projectId,
        page,
        nextSections,
        extraPatch: {
          ...(hasWsEmitStep ? { websocketEnabled: true } : {}),
          ...(hasRtcEmitStep ? { webrtcEnabled: true } : {}),
        },
      });
    } catch (err) {
      logger.error(
        `[add_web_page_action] convexPatchNodeData failed on page=${page.id} section=${sectionId}:`,
        err,
      );
      throw err;
    }

    let wiredEndpoints: Awaited<ReturnType<typeof wireActionApiCallEndpoints>>["wiredEndpoints"];
    let unmatchedApiCalls: Awaited<
      ReturnType<typeof wireActionApiCallEndpoints>
    >["unmatchedApiCalls"];
    const wiredKeys = buildWiredEdgeKeySet(edges);
    try {
      ({ wiredEndpoints, unmatchedApiCalls } = await wireActionApiCallEndpoints({
        convex,
        projectId,
        pageId: page.id,
        nodes,
        endpoints,
        wiredKeys,
        actions: [builtAction],
      }));
      await wireActionWebSocketEmits({
        convex,
        projectId,
        pageId: page.id,
        nodes,
        wiredKeys,
        actions: [builtAction],
      });
      await wireActionWebRtcEmits({
        convex,
        projectId,
        pageId: page.id,
        nodes,
        wiredKeys,
        actions: [builtAction],
      });
    } catch (err) {
      logger.error(
        `[add_web_page_action] wireActionApiCallEndpoints failed on page=${page.id} action=${actionId}:`,
        err,
      );
      throw err;
    }

    const pageLabel = String(page.data?.label || page.data?.route || page.id);
    const warnings: string[] = [];
    if (unmatchedApiCalls.length > 0) {
      warnings.push(
        `${unmatchedApiCalls.length} api_call step(s) did not match any existing Service endpoint and were not wired.`,
      );
    }

    logger.info(
      `[add_web_page_action] page=${page.id} (${pageLabel}) section=${sectionId} ("${sectionName}") action="${builtAction.name}" component=${builtComponent?.componentType || "none"} wired=${wiredEndpoints.length} unmatched=${unmatchedApiCalls.length}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      sectionId,
      sectionName,
      action: {
        id: actionId,
        name: builtAction.name,
        event: builtAction.event,
        outHandle: getWebPageActionOutHandle(actionId),
        inHandle: getWebPageActionInHandle(actionId, builtAction.event),
      },
      ...(builtComponent ? { componentBinding: builtComponent } : {}),
      ...(wiredEndpoints.length > 0 ? { wiredEndpoints } : {}),
      ...(unmatchedApiCalls.length > 0 ? { unmatchedApiCalls } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      message: `Added action "${builtAction.name}" (${builtAction.event})${builtComponent ? ` and ${builtComponent.componentType} "${builtComponent.label}"` : ""} inside section "${sectionName}" on WebPage "${pageLabel}" (${page.id}); wired ${wiredEndpoints.length} endpoint(s).${warnings.length > 0 ? ` Warnings: ${warnings.join(" ")}` : ""}`,
    });
  },
  {
    name: "add_web_page_action",
    description:
      "Lightweight tool to add or update a UI action (click/submit/change/input/onMount/effect/etc.) with auth, api_call, hook_call (local useState/useReducer updates), state_mutation (Zustand store updates), websocket_emit, webrtc_emit, or notification steps and an optional bound component inside an existing WebPage section. Do NOT invent /api/auth/* api_call routes — use authOperation for Better Auth or hook_call/state_mutation for onChange state updates. For full WebPageEventConfig objects (mountConfig, effectConfig, intervalConfig, paramChangeConfig, unmountConfig, complex control-flow actionSteps), use `upsert_web_page_action`. Do NOT use this to rename an existing action (use `rename_web_page_action`).",
    verboseParsingErrors: true,
    schema: z.preprocess(normalizeAddWebPageActionInput, addWebPageActionSchema),
  },
);
