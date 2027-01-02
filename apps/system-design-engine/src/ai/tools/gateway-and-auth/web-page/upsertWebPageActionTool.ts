import { tool } from "@langchain/core/tools";
import {
  generateCanvasId,
  hookItemSchema,
  type HookItem,
  type SectionHookRef,
} from "@workspace/canvas";
import { z } from "zod";
import { fetchCanvasElements } from "../../../utils";
import { extractHumanConversationText } from "../../routeNaming";
import { resolveToolContext, snapshotToCanvasRecords } from "../../shared";
import { isPlainObject, readPlainObjectArray } from "../helpers";
import { detectAuthPageDomainPollution } from "./authPageGuard";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  collectActionStepMappingWarnings,
  normalizeWebPageActionObject,
  pickNonEmptyString,
  stripNullishFields,
  webPageActionInputSchema,
} from "./sectionInputNormalization";
import { patchWebPageSectionsWithStudioSync } from "./studioHelpers";
import {
  buildSectionActions,
  wireSectionEdges,
} from "./upsertWebPageSectionTool";

export const upsertWebPageActionBaseSchema = webPageActionInputSchema.extend({
  webPageNodeId: z
    .string()
    .describe("Target WebPage node ID, label, or route (e.g. '/signup' or 'page-...')"),
  sectionId: z
    .string()
    .optional()
    .describe("Existing sectionId to target (defaults to first section)"),
  sectionName: z
    .string()
    .optional()
    .describe("Section title when matching by name or creating a new section (defaults to 'Main Content')"),
});

function normalizeUpsertWebPageActionInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const pageRef = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (pageRef) next.webPageNodeId = pageRef;
  return normalizeWebPageActionObject(next);
}

/**
 * Full-fidelity single-action upsert mirroring `WebPageEventConfig.tsx`:
 * supports every trigger event, item scoping, mount/effect/interval/paramChange/unmount configs,
 * realtime configs, navigation condition/code, and all 19 declarative actionSteps[] types.
 */
export const upsertWebPageActionTool = tool(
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
      return `Error: webPage "${input.webPageNodeId}" not found.`;
    }

    const authGuard = detectAuthPageDomainPollution({
      page,
      actionNames: [input.name],
      actionStepTypes: (input.actionSteps ?? []).map((st) => String(st.type || "")),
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
    const prevSection = existingIdx >= 0 ? prevSections[existingIdx] : undefined;
    const sectionName =
      (typeof prevSection?.name === "string" && prevSection.name) ||
      input.sectionName ||
      "Main Content";

    const prevActions = existingIdx >= 0 ? readPlainObjectArray(prevSection?.actions) : [];
    const prevStates = existingIdx >= 0 ? readPlainObjectArray(prevSection?.stateObjects) : [];
    const parsedSectionHooks = z.array(hookItemSchema).safeParse(prevSection?.localHooks);
    const sectionLocalHooks: HookItem[] = parsedSectionHooks.success
      ? parsedSectionHooks.data
      : [];
    const parsedPageHooks = z.array(hookItemSchema).safeParse(page.data?.localHooks);
    const pageLocalHooks: HookItem[] = parsedPageHooks.success ? parsedPageHooks.data : [];
    const sectionHookRefs: SectionHookRef[] = Array.isArray(prevSection?.hookRefs)
      ? (prevSection!.hookRefs as SectionHookRef[])
      : [];

    const stateStores = nodes.filter((n) => n.type === "state_store");
    const {
      webPageNodeId: _wp,
      sectionId: _sid,
      sectionName: _sname,
      ...actionInput
    } = input;

    const prevBindings =
      existingIdx >= 0 ? readPlainObjectArray(prevSection?.componentBindings) : [];
    const builtActions = buildSectionActions({
      inputActions: [actionInput],
      prevActions,
      builtStates: prevStates.map((st) => ({
        id: String(st.id || ""),
        name: String(st.name || ""),
        type: String(st.type || "string"),
        isArray: Boolean(st.isArray),
      })),
      nodes,
      endpoints,
      stateStores,
      userText,
      pageNodeId: page.id,
      sectionId,
      sectionLocalHooks,
      pageLocalHooks,
      sectionHookRefs,
      componentBindings: prevBindings,
    });
    const builtActionRaw = builtActions[0]!;
    const existingActionMatch = prevActions.find(
      (pa) =>
        pa.id === builtActionRaw.id ||
        (typeof pa.name === "string" &&
          pa.name.trim().toLowerCase() === builtActionRaw.name.trim().toLowerCase()),
    );
    const prevActionSteps = Array.isArray(existingActionMatch?.actionSteps)
      ? existingActionMatch.actionSteps
      : [];
    const builtAction =
      builtActionRaw.actionSteps.length === 0 && prevActionSteps.length > 0
        ? { ...builtActionRaw, actionSteps: prevActionSteps }
        : builtActionRaw;
    const mergedActions = [
      ...prevActions.filter((pa) => pa.id !== builtAction.id),
      builtAction,
    ];

    const updatedSection = {
      ...(prevSection || {}),
      id: sectionId,
      name: sectionName,
      renderMode:
        (typeof prevSection?.renderMode === "string" ? prevSection.renderMode : undefined) ||
        "client",
      loadStrategy:
        (typeof prevSection?.loadStrategy === "string" ? prevSection.loadStrategy : undefined) ||
        "eager",
      actions: mergedActions,
      stateObjects: prevStates,
      componentBindings:
        existingIdx >= 0 ? readPlainObjectArray(prevSection?.componentBindings) : [],
    };
    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? updatedSection : s))
        : [...prevSections, updatedSection];

    const hasWsEmit = builtAction.actionSteps.some((s) => s.type === "websocket_emit");
    const hasRtcEmit = builtAction.actionSteps.some((s) => s.type === "webrtc_emit");
    await patchWebPageSectionsWithStudioSync({
      convex,
      projectId,
      page,
      nextSections,
      extraPatch: {
        ...(hasWsEmit ? { websocketEnabled: true } : {}),
        ...(hasRtcEmit ? { webrtcEnabled: true } : {}),
      },
    });

    const { wiredEndpoints, unmatchedApiCalls } = await wireSectionEdges({
      convex,
      projectId,
      pageId: page.id,
      sectionId,
      nodes,
      edges,
      endpoints,
      builtStates: [],
      builtActions: [builtAction],
      hookRefs: sectionHookRefs,
      removedHookRefs: [],
    });

    const hasBoundComponent = prevBindings.some(
      (cb) =>
        cb.actionId === builtAction.id ||
        (typeof cb.actionName === "string" &&
          cb.actionName.trim().toLowerCase() === builtAction.name.trim().toLowerCase()),
    );

    const mappingWarnings = collectActionStepMappingWarnings({
      actions: [builtAction],
      sectionId,
      sectionName,
      nodes,
      endpoints,
      localHooks: sectionLocalHooks,
    });

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      sectionId,
      sectionName,
      action: {
        id: builtAction.id,
        name: builtAction.name,
        event: builtAction.event,
        stepsCount: builtAction.actionSteps.length,
        ...(builtAction.mountConfig ? { mountConfig: builtAction.mountConfig } : {}),
        ...(builtAction.effectConfig ? { effectConfig: builtAction.effectConfig } : {}),
        ...(builtAction.intervalConfig
          ? { intervalConfig: builtAction.intervalConfig }
          : {}),
        ...(builtAction.paramChangeConfig
          ? { paramChangeConfig: builtAction.paramChangeConfig }
          : {}),
        ...(builtAction.unmountConfig ? { unmountConfig: builtAction.unmountConfig } : {}),
        ...(builtAction.timingConfig ? { timingConfig: builtAction.timingConfig } : {}),
        ...(builtAction.eventHandlerConfig
          ? { eventHandlerConfig: builtAction.eventHandlerConfig }
          : {}),
      },
      wiredEndpoints,
      ...(unmatchedApiCalls.length > 0 ? { unmatchedApiCalls } : {}),
      ...(mappingWarnings.length > 0 ? { warnings: mappingWarnings } : {}),
      ...(!hasBoundComponent
        ? {
            unboundComponentHint: `No componentBindings[] entry in section "${sectionName}" references action "${builtAction.name}" (${builtAction.id}). If you are adding a UI control (e.g. a login button), call \`upsert_web_page_component\` to bind it to \`actionId: "${builtAction.id}"\` — do NOT remove and recreate this action.`,
          }
        : {}),
      message: `Upserted action "${builtAction.name}" (${builtAction.event}, steps=${builtAction.actionSteps.length}) in section "${sectionName}" on WebPage "${String(page.data?.label || page.id)}".${mappingWarnings.length > 0 ? ` Warnings: ${mappingWarnings.join(" ")}` : ""}`,
    });
  },
  {
    name: "upsert_web_page_action",
    description:
      "Full-fidelity single-action upsert mirroring WebPageEventConfig.tsx. Updates `sections[].actions[]` in-place (pass `id` to update an existing action rather than removing and recreating it; UI buttons/inputs are bound separately via `upsert_web_page_component`). Supports every trigger event (onMount, unmount, effect, interval, paramChange, visibilityChange, beforeUnload, click, submit, change, input, focus, blur, hover, keydown, keyup, navigateToPage), eventHandlerConfig (preventDefault, stopPropagation, stopImmediatePropagation, capture, passive, once, onlySelf, primaryButtonOnly, ignoreWhilePending, ignoreComposing, keyFilter, modifiers, defaultTargetRef), mountConfig, effectConfig, intervalConfig, paramChangeConfig, unmountConfig, sseConfig/wsConfig/webRtcConfig/pollingConfig, navigationCondition/conditionCode, and all 19 declarative actionSteps[] types without touching sibling states or components.",
    schema: z.preprocess(normalizeUpsertWebPageActionInput, upsertWebPageActionBaseSchema),
  },
);
