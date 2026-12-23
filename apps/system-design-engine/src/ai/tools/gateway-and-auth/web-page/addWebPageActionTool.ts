import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import {
  generateCanvasId,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  hookItemSchema,
  type HookItem,
  type SectionHookRef,
} from "@workspace/canvas";
import type { FrontendActionStepLike } from "@workspace/types";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { enrichActionSteps } from "../../frontendStepConfig";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
} from "../../routeNaming";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution } from "./authPageGuard";
import {
  buildWiredEdgeKeySet,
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

  const triggerEvent = pickNonEmptyString(next.event, next.trigger);
  if (triggerEvent) next.event = triggerEvent;

  const buttonLabel = pickNonEmptyString(next.buttonLabel, next.label);
  if (buttonLabel) next.buttonLabel = buttonLabel;

  const rawComp = pickNonEmptyString(next.componentType, next.component);
  if (rawComp) {
    const lower = rawComp.toLowerCase();
    next.componentType = COMPONENT_TYPE_ALIASES[lower] ?? lower;
  }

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
    .describe("Action name inside the section (e.g. 'checkHealth', 'loadOrders')"),
  event: z
    .string()
    .default("click")
    .describe("Trigger event: 'click', 'submit', 'onMount', 'change'"),
  buttonLabel: z
    .string()
    .optional()
    .describe("UI button/component label inside the section (e.g. 'Check Health')"),
  componentType: z
    .string()
    .optional()
    .describe("UI component type when buttonLabel is set (defaults to 'button')"),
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
      "signInEmail",
      "signUpEmail",
      "signInSocial",
      "setActiveOrg",
      "leaveOrg",
      "getSession",
    ])
    .optional()
    .describe("Better Auth client operation (`authClient.*`) for auth UI buttons (e.g. 'signOut', 'signInEmail', 'signUpEmail', 'signInSocial')"),
  authProvider: z.string().optional().describe("OAuth provider when authOperation='signInSocial' (e.g. 'google', 'github')"),
  authCallbackUrl: z.string().optional().describe("Optional callback/redirect URL for Better Auth client call"),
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
    const page = resolveTargetWebPage(webPages, input.webPageNodeId);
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
    const rawSteps: FrontendActionStepLike[] = [];
    if (input.authOperation) {
      rawSteps.push({
        type: "auth",
        authOperation: input.authOperation,
        ...(input.authProvider ? { authProvider: input.authProvider } : {}),
        ...(input.authCallbackUrl ? { authCallbackUrl: input.authCallbackUrl } : {}),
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
    });

    const actionScope: "section" | "item" = "section";
    const builtAction = {
      id: actionId,
      name: input.actionName,
      event: input.event || "click",
      scope: actionScope,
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
      "Lightweight tool to add or update a UI action (click/submit/onMount) and optional UI button/component inside an existing WebPage component section, and auto-wire it to a Service endpoint. Prefer this flat tool over `upsert_web_page_section` when adding a button or action to an existing page. Do NOT use this to rename an existing action (use `rename_web_page_action` instead so actionSteps and edges are preserved).",
    verboseParsingErrors: true,
    schema: z.preprocess(normalizeAddWebPageActionInput, addWebPageActionSchema),
  },
);
