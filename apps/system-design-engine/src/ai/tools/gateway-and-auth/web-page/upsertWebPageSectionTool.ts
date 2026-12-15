import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import {
  createChatMessageCustomType,
  createNavItemCustomType,
  generateCanvasId,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  type EdgeLike,
  type EndpointLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import type { FrontendActionStepLike } from "@workspace/types";
import { z } from "zod";
import { convexPatchNodeData, fetchCanvasElements } from "../../../utils";
import { enrichActionSteps } from "../../frontendStepConfig";
import {
  applyConnectionWithEffects,
  ensureCustomTypesOnGlobalNode,
  findMatchingServiceEndpointForApiCall,
  resolveCustomTypeRef,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "../../shared";
import {
  extractHumanConversationText,
  sanitizeServiceEndpointRoute,
  sanitizeWebPageLabelAndRoute,
} from "../../routeNaming";
import {
  isPlainObject,
  readOptionalBoolean,
  readOptionalString,
  readPlainObjectArray,
} from "../helpers";
import {
  buildWiredEdgeKeySet,
  resolveTargetWebPage,
  wireActionApiCallEndpoints,
  wireActionWebSocketEmits,
} from "./sectionHelpers";
import {
  normalizeUpsertWebPageSectionInput,
  upsertWebPageSectionBaseSchema,
  type UpsertWebPageSectionInput,
} from "./sectionInputNormalization";

interface StoreFieldSummary {
  id?: string;
  name?: string;
  type?: string;
  isArray?: boolean;
  customTypeId?: string;
  customTypeGroupId?: string;
}

interface StoreActionBindingItem {
  id: string;
  storeNodeId: string;
  storeName?: string;
  targetFieldId?: string;
  targetFieldName?: string;
  actionType: string;
  updateSource: string;
}

function readStoreFields(storeNode: NodeLike | undefined): StoreFieldSummary[] {
  const rawFields = storeNode?.data?.fields;
  if (!Array.isArray(rawFields)) return [];
  const fields: StoreFieldSummary[] = [];
  for (const item of rawFields) {
    if (!isPlainObject(item)) continue;
    fields.push({
      id: readOptionalString(item, "id"),
      name: readOptionalString(item, "name"),
      type: readOptionalString(item, "type"),
      isArray: readOptionalBoolean(item, "isArray"),
      customTypeId: readOptionalString(item, "customTypeId"),
      customTypeGroupId: readOptionalString(item, "customTypeGroupId"),
    });
  }
  return fields;
}

function buildSectionStates(
  inputStates: UpsertWebPageSectionInput["stateObjects"],
  nodes: readonly NodeLike[],
  stateStores: readonly NodeLike[],
) {
  return (inputStates || []).map((st) => {
    const requestedStoreId = st.storeId || st.storeNodeId;
    const requestedStoreNameKey = st.storeName?.trim().toLowerCase();
    const matchedStore = requestedStoreId
      ? stateStores.find((s) => s.id === requestedStoreId)
      : requestedStoreNameKey
        ? stateStores.find(
            (s) =>
              String(s.data?.storeName || s.data?.label || "")
                .trim()
                .toLowerCase() === requestedStoreNameKey,
          )
        : undefined;
    const storeFields = readStoreFields(matchedStore);
    const requestedFieldId = st.fieldId || st.storeFieldId;
    const stateNameKey = st.name.trim().toLowerCase();
    const matchedStoreField = requestedFieldId
      ? storeFields.find((f) => f.id === requestedFieldId)
      : matchedStore
        ? storeFields.find((f) => String(f.name || "").trim().toLowerCase() === stateNameKey)
        : undefined;

    const resolvedStoreId = matchedStore?.id || requestedStoreId;
    const resolvedStoreName =
      (typeof matchedStore?.data?.storeName === "string"
        ? matchedStore.data.storeName
        : typeof matchedStore?.data?.label === "string"
          ? matchedStore.data.label
          : undefined) || st.storeName;
    const resolvedFieldId = matchedStoreField?.id || requestedFieldId;
    const resolvedType = st.type || matchedStoreField?.type || "string";
    const customType = resolveCustomTypeRef(
      resolvedType,
      nodes,
      st.customTypeId || matchedStoreField?.customTypeId,
      st.customTypeGroupId || matchedStoreField?.customTypeGroupId,
    );

    return {
      id: st.id || generateCanvasId("st"),
      name: st.name,
      type: resolvedType,
      isArray: st.isArray ?? matchedStoreField?.isArray ?? resolvedType.endsWith("[]"),
      ...(st.defaultValue !== undefined ? { defaultValue: st.defaultValue } : {}),
      ...(st.description ? { description: st.description } : {}),
      ...(st.renderConfig ? { renderConfig: st.renderConfig } : {}),
      ...(resolvedStoreId ? { storeId: resolvedStoreId, storeNodeId: resolvedStoreId } : {}),
      ...(resolvedStoreName ? { storeName: resolvedStoreName } : {}),
      ...(resolvedFieldId ? { fieldId: resolvedFieldId, storeFieldId: resolvedFieldId } : {}),
      ...(customType.customTypeId ? { customTypeId: customType.customTypeId } : {}),
      ...(customType.customTypeGroupId
        ? { customTypeGroupId: customType.customTypeGroupId }
        : {}),
    };
  });
}

const VALID_STORE_ACTION_TYPES = new Set([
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
]);

function normalizeStoreActionType(raw: unknown): string {
  if (typeof raw !== "string") return "set";
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (VALID_STORE_ACTION_TYPES.has(normalized)) return normalized;
  if (normalized === "replace" || normalized === "assign" || normalized === "overwrite") return "set";
  if (normalized === "push" || normalized === "add") return "append";
  if (normalized === "unshift") return "prepend";
  if (normalized === "delete" || normalized === "filter_out") return "remove";
  if (normalized === "clear") return "reset";
  if (normalized === "inc") return "increment";
  if (normalized === "dec") return "decrement";
  return "set";
}

function deriveStoreActionBindings(
  builtSteps: readonly FrontendActionStepLike[],
  stateStores: readonly NodeLike[],
): StoreActionBindingItem[] {
  const derivedStoreBindings: StoreActionBindingItem[] = [];

  for (const step of builtSteps) {
    if (step.type !== "state_mutation") continue;
    const isStoreTarget =
      step.stateTargetKind === "store" || typeof step.stateStoreNodeId === "string";
    if (!isStoreTarget) continue;

    const targetStore =
      (typeof step.stateStoreNodeId === "string"
        ? stateStores.find((s) => s.id === step.stateStoreNodeId)
        : undefined) ||
      (typeof step.stateKey === "string"
        ? stateStores.find((s) =>
            readStoreFields(s).some(
              (f) =>
                String(f.name || "").trim().toLowerCase() ===
                String(step.stateKey).trim().toLowerCase(),
            ),
          )
        : undefined);
    if (!targetStore) continue;

    const targetField = readStoreFields(targetStore).find(
      (f) =>
        String(f.name || "").trim().toLowerCase() ===
        String(step.stateKey || "").trim().toLowerCase(),
    );

    derivedStoreBindings.push({
      id: generateCanvasId("sab"),
      storeNodeId: targetStore.id,
      storeName:
        typeof targetStore.data?.storeName === "string"
          ? targetStore.data.storeName
          : typeof targetStore.data?.label === "string"
            ? targetStore.data.label
            : undefined,
      ...(targetField?.id ? { targetFieldId: targetField.id } : {}),
      ...(targetField?.name || typeof step.stateKey === "string"
        ? { targetFieldName: targetField?.name || String(step.stateKey) }
        : {}),
      actionType: normalizeStoreActionType(step.stateUpdateType),
      updateSource: "response",
    });
  }

  return derivedStoreBindings;
}

type InputActionSteps = NonNullable<UpsertWebPageSectionInput["actions"]>[number]["actionSteps"];

function sanitizeActionStepRoutes(
  steps: InputActionSteps,
  nodes: readonly NodeLike[],
  endpoints: readonly EndpointLikeRecord[],
  userText: string,
): InputActionSteps {
  if (!Array.isArray(steps)) return steps;
  return steps.map((step) => {
    if (!isPlainObject(step)) return step;
    const nextStep: Record<string, unknown> = { ...step };
    if (nextStep.type === "api_call" && typeof nextStep.route === "string" && nextStep.route.trim()) {
      const exactMatch = findMatchingServiceEndpointForApiCall(nextStep, nodes, endpoints);
      if (!exactMatch) {
        nextStep.route = sanitizeServiceEndpointRoute(nextStep.route, userText);
      }
    } else if (
      nextStep.type === "navigation" &&
      typeof nextStep.targetRoute === "string" &&
      nextStep.targetRoute.trim() &&
      !nextStep.targetPageId
    ) {
      const sanitizedNav = sanitizeWebPageLabelAndRoute({
        label: nextStep.targetRoute,
        route: nextStep.targetRoute,
        userText,
      });
      if (sanitizedNav.route) {
        nextStep.targetRoute = sanitizedNav.route;
      }
    }
    for (const nestedKey of ["thenSteps", "elseSteps", "onSuccessSteps", "onErrorSteps"] as const) {
      if (Array.isArray(nextStep[nestedKey])) {
        nextStep[nestedKey] = sanitizeActionStepRoutes(
          nextStep[nestedKey] as InputActionSteps,
          nodes,
          endpoints,
          userText,
        );
      }
    }
    return nextStep as NonNullable<InputActionSteps>[number];
  });
}

function buildSectionActions(params: {
  inputActions: UpsertWebPageSectionInput["actions"];
  prevActions: ReturnType<typeof readPlainObjectArray>;
  builtStates: ReturnType<typeof buildSectionStates>;
  nodes: readonly NodeLike[];
  endpoints: readonly EndpointLikeRecord[];
  stateStores: readonly NodeLike[];
  userText: string;
}) {
  const { inputActions, prevActions, builtStates, nodes, endpoints, stateStores, userText } = params;
  return (inputActions || []).map((act) => {
    const matchedPrevAction =
      !act.id && act.name
        ? prevActions.find(
            (pa) =>
              typeof pa.name === "string" &&
              pa.name.trim().toLowerCase() === act.name.trim().toLowerCase() &&
              typeof pa.id === "string",
          )
        : undefined;
    const id =
      act.id ||
      (typeof matchedPrevAction?.id === "string" ? matchedPrevAction.id : undefined) ||
      generateCanvasId("act");
    const sanitizedInputSteps = sanitizeActionStepRoutes(
      act.actionSteps || [],
      nodes,
      endpoints,
      userText,
    );
    const builtSteps = enrichActionSteps((sanitizedInputSteps || []) as FrontendActionStepLike[], {
      nodes,
      endpoints,
      sectionStates: builtStates,
    });
    const derivedStoreBindings = deriveStoreActionBindings(builtSteps, stateStores);
    const scope: "section" | "item" = act.scope || "section";

    return {
      id,
      name: act.name,
      event: act.event || "click",
      scope,
      ...(act.description ? { description: act.description } : {}),
      ...(act.navigationType ? { navigationType: act.navigationType } : {}),
      ...(act.targetRoute ? { targetRoute: act.targetRoute } : {}),
      ...(act.targetPageId ? { targetPageId: act.targetPageId } : {}),
      ...(derivedStoreBindings.length > 0
        ? {
            storeActionBinding: derivedStoreBindings[0],
            storeActionBindings: derivedStoreBindings,
          }
        : {}),
      actionSteps: builtSteps,
    };
  });
}

function buildSectionComponents(
  inputComponents: UpsertWebPageSectionInput["componentBindings"],
  builtStates: ReturnType<typeof buildSectionStates>,
  builtActions: ReturnType<typeof buildSectionActions>,
) {
  return (inputComponents || []).map((comp) => {
    const matchedState = comp.stateName
      ? builtStates.find((s) => s.name === comp.stateName)
      : undefined;
    const matchedAction = comp.actionName
      ? builtActions.find((a) => a.name === comp.actionName)
      : undefined;
    return {
      id: comp.id || generateCanvasId("comp"),
      name: comp.name || comp.component,
      label: comp.label || comp.name || comp.component,
      componentType: comp.component,
      ...(comp.variant ? { variant: comp.variant } : {}),
      ...(matchedState ? { valueStateId: matchedState.id, valueStateName: matchedState.name } : {}),
      ...(matchedAction
        ? {
            actionId: matchedAction.id,
            actionName: matchedAction.name,
            triggerEvent: matchedAction.event,
          }
        : {}),
      ...(comp.description ? { description: comp.description } : {}),
      ...(comp.propMappings ? { propMappings: comp.propMappings } : {}),
    };
  });
}

async function wireSectionEdges(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  pageId: string;
  sectionId: string;
  nodes: readonly NodeLike[];
  edges: readonly EdgeLike[];
  endpoints: readonly EndpointLikeRecord[];
  builtStates: ReturnType<typeof buildSectionStates>;
  builtActions: ReturnType<typeof buildSectionActions>;
}) {
  const { convex, projectId, pageId, sectionId, nodes, edges, endpoints, builtStates, builtActions } =
    params;

  const wiredStoreBindings: Array<{
    storeNodeId: string;
    fieldId: string;
    stateId?: string;
    actionId?: string;
    edgeId?: string;
  }> = [];

  const wiredKeys = buildWiredEdgeKeySet(edges);

  const { wiredEndpoints, unmatchedApiCalls } = await wireActionApiCallEndpoints({
    convex,
    projectId,
    pageId,
    nodes,
    endpoints,
    wiredKeys,
    actions: builtActions,
  });

  const { wiredWebSocketEmits } = await wireActionWebSocketEmits({
    convex,
    projectId,
    pageId,
    nodes,
    wiredKeys,
    actions: builtActions,
  });

  for (const st of builtStates) {
    if (!st.storeId || !st.fieldId) continue;
    const sourceHandle = getStateStoreFieldOutHandle(st.fieldId);
    const targetHandle = getSectionStateInHandle(sectionId, st.id);
    const key = `${st.storeId}::${sourceHandle}->${pageId}::${targetHandle}`;
    if (wiredKeys.has(key)) continue;
    const wireRes = await applyConnectionWithEffects({
      convex,
      projectId,
      sourceNodeId: st.storeId,
      targetNodeId: pageId,
      sourceHandle,
      targetHandle,
    });
    if (wireRes.ok) {
      wiredKeys.add(key);
      wiredStoreBindings.push({
        storeNodeId: st.storeId,
        fieldId: st.fieldId,
        stateId: st.id,
        edgeId: wireRes.edgeId,
      });
    }
  }

  for (const act of builtActions) {
    const bindings = act.storeActionBindings || [];
    for (const b of bindings) {
      if (!b.storeNodeId || !b.targetFieldId) continue;
      const sourceHandle = getWebPageActionOutHandle(act.id);
      const targetHandle = getStateStoreFieldInHandle(b.targetFieldId);
      const key = `${pageId}::${sourceHandle}->${b.storeNodeId}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;
      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageId,
        targetNodeId: b.storeNodeId,
        sourceHandle,
        targetHandle,
      });
      if (wireRes.ok) {
        wiredKeys.add(key);
        wiredStoreBindings.push({
          storeNodeId: b.storeNodeId,
          fieldId: b.targetFieldId,
          actionId: act.id,
          edgeId: wireRes.edgeId,
        });
      }
    }
  }

  return { wiredEndpoints, wiredStoreBindings, unmatchedApiCalls, wiredWebSocketEmits };
}

/**
 * Add or update a `PageSection` inside a `WebPage` node or zone layout node, including
 * `stateObjects`, `actions` (`actionSteps`), `componentBindings`, and auto-wired edges.
 */
export const upsertWebPageSectionTool = tool(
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

    const prevSections = readPlainObjectArray(page.data?.sections);
    const normalizedSecName = input.name.trim().toLowerCase();
    const matchedSection =
      (input.sectionId ? prevSections.find((s) => s.id === input.sectionId) : undefined) ??
      prevSections.find(
        (s) => typeof s.name === "string" && s.name.trim().toLowerCase() === normalizedSecName,
      ) ??
      (prevSections.length === 1 &&
      readPlainObjectArray(prevSections[0]?.actions).length === 0 &&
      readPlainObjectArray(prevSections[0]?.stateObjects).length === 0 &&
      readPlainObjectArray(prevSections[0]?.componentBindings).length === 0
        ? prevSections[0]
        : undefined);
    const sectionId =
      input.sectionId ||
      (typeof matchedSection?.id === "string" ? matchedSection.id : undefined) ||
      generateCanvasId("sec");
    const existingIdx = prevSections.findIndex((s) => s.id === sectionId);
    const prevActions =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.actions) : [];
    const prevStates =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.stateObjects) : [];
    const prevComponents =
      existingIdx >= 0 ? readPlainObjectArray(prevSections[existingIdx]?.componentBindings) : [];

    const stateStores = nodes.filter((n) => n.type === "state_store");
    const builtStates = buildSectionStates(input.stateObjects, nodes, stateStores);
    const builtActions = buildSectionActions({
      inputActions: input.actions,
      prevActions,
      builtStates,
      nodes,
      endpoints,
      stateStores,
      userText,
    });
    const builtComponents = buildSectionComponents(
      input.componentBindings,
      builtStates,
      builtActions,
    );

    const typesNeeded = [];
    if (
      builtComponents.some(
        (c) => c.componentType === "sidebar" || c.componentType === "topbar",
      )
    ) {
      typesNeeded.push(createNavItemCustomType());
    }
    if (builtComponents.some((c) => c.componentType === "chat")) {
      typesNeeded.push(createChatMessageCustomType());
    }
    if (typesNeeded.length > 0) {
      await ensureCustomTypesOnGlobalNode({ convex, projectId, items: typesNeeded });
    }

    const replacedActionIds = new Set(builtActions.map((a) => a.id));
    const mergedActions = [
      ...prevActions.filter((pa) => typeof pa.id !== "string" || !replacedActionIds.has(pa.id)),
      ...builtActions,
    ];
    const replacedStateNames = new Set(builtStates.map((st) => st.name.trim().toLowerCase()));
    const mergedStates = [
      ...prevStates.filter(
        (ps) =>
          typeof ps.name !== "string" || !replacedStateNames.has(ps.name.trim().toLowerCase()),
      ),
      ...builtStates,
    ];
    const replacedCompIds = new Set(builtComponents.map((c) => c.id));
    const mergedComponents = [
      ...prevComponents.filter((pc) => typeof pc.id !== "string" || !replacedCompIds.has(pc.id)),
      ...builtComponents,
    ];

    const prevSection = existingIdx >= 0 ? prevSections[existingIdx] : undefined;
    const prevRenderMode =
      typeof prevSection?.renderMode === "string" ? prevSection.renderMode : undefined;
    const prevLoadStrategy =
      typeof prevSection?.loadStrategy === "string" ? prevSection.loadStrategy : undefined;

    const newSection = {
      id: sectionId,
      name: input.name,
      renderMode: input.renderMode || prevRenderMode || "client",
      loadStrategy: input.loadStrategy || prevLoadStrategy || "eager",
      ...(input.description ? { description: input.description } : {}),
      ...(input.uiPrompt ? { uiPrompt: input.uiPrompt } : {}),
      actions: existingIdx >= 0 ? mergedActions : builtActions,
      stateObjects: existingIdx >= 0 ? mergedStates : builtStates,
      componentBindings: existingIdx >= 0 ? mergedComponents : builtComponents,
    };

    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? { ...s, ...newSection } : s))
        : [...prevSections, newSection];

    const hasWebSocketEmitStep = builtActions.some((a) =>
      a.actionSteps.some((s) => s.type === "websocket_emit"),
    );

    try {
      await convexPatchNodeData(convex, projectId, page.id, {
        sections: nextSections,
        ...(hasWebSocketEmitStep ? { websocketEnabled: true } : {}),
      });
    } catch (err) {
      logger.error(
        `[upsert_web_page_section] convexPatchNodeData failed on page=${page.id} section=${sectionId}:`,
        err,
      );
      throw err;
    }

    let wiredEndpoints: Awaited<ReturnType<typeof wireSectionEdges>>["wiredEndpoints"];
    let wiredStoreBindings: Awaited<ReturnType<typeof wireSectionEdges>>["wiredStoreBindings"];
    let unmatchedApiCalls: Awaited<ReturnType<typeof wireSectionEdges>>["unmatchedApiCalls"];
    try {
      ({ wiredEndpoints, wiredStoreBindings, unmatchedApiCalls } = await wireSectionEdges({
        convex,
        projectId,
        pageId: page.id,
        sectionId,
        nodes,
        edges,
        endpoints,
        builtStates,
        builtActions,
      }));
    } catch (err) {
      logger.error(
        `[upsert_web_page_section] wireSectionEdges failed on page=${page.id} section=${sectionId}:`,
        err,
      );
      throw err;
    }

    const pageLabel = String(page.data?.label || page.data?.route || page.id);
    const pageRoute = typeof page.data?.route === "string" ? page.data.route : undefined;
    const warnings: string[] = [];
    if (
      builtActions.length === 0 &&
      builtStates.length === 0 &&
      builtComponents.length === 0
    ) {
      warnings.push(
        "No actions, stateObjects, or componentBindings were provided; section has no interactive triggers or UI components yet.",
      );
    }
    if (unmatchedApiCalls.length > 0) {
      warnings.push(
        `${unmatchedApiCalls.length} api_call step(s) did not match any existing Service endpoint and were not wired.`,
      );
    }

    logger.info(
      `[upsert_web_page_section] page=${page.id} (${pageLabel}) section=${sectionId} ("${input.name}") actions=${builtActions.length} states=${builtStates.length} components=${builtComponents.length} wired=${wiredEndpoints.length} unmatched=${unmatchedApiCalls.length}`,
    );

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      ...(pageRoute ? { webPageRoute: pageRoute } : {}),
      sectionId,
      sectionName: input.name,
      actions: builtActions.map((a) => ({
        id: a.id,
        name: a.name,
        event: a.event,
        outHandle: getWebPageActionOutHandle(a.id),
        inHandle: getWebPageActionInHandle(a.id, a.event),
      })),
      stateObjects: builtStates.map((st) => ({
        id: st.id,
        name: st.name,
        type: st.type,
        ...(st.customTypeId ? { customTypeId: st.customTypeId } : {}),
        ...(st.storeId ? { storeId: st.storeId, fieldId: st.fieldId } : {}),
        inHandle: getSectionStateInHandle(sectionId, st.id),
      })),
      componentBindings: builtComponents.map((c) => ({
        id: c.id,
        name: c.name,
        componentType: c.componentType,
      })),
      ...(wiredEndpoints.length > 0 ? { wiredEndpoints } : {}),
      ...(wiredStoreBindings.length > 0 ? { wiredStoreBindings } : {}),
      ...(unmatchedApiCalls.length > 0 ? { unmatchedApiCalls } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      message: `Updated section "${input.name}" on WebPage "${pageLabel}" (${page.id}): ${builtActions.length} action(s), ${builtStates.length} state(s), ${builtComponents.length} component(s), ${wiredEndpoints.length} wired endpoint(s).${warnings.length > 0 ? ` Warnings: ${warnings.join(" ")}` : ""}`,
    });
  },
  {
    name: "upsert_web_page_section",
    description:
      "Add or update a PageSection inside a WebPage node OR zone layout node (`isLayout: true`) with modern UI actions (`click`, `submit`, `onMount`, `interval`, `sse`, `websocket`), `actionSteps`, `stateObjects`, and Shadcn `componentBindings` (`sidebar`, `topbar`, `chat`, `table`, `card`, `input`, `button`, etc.). On layout nodes, you can attach `onMount` lifecycle actions (e.g. fetch profile/workspace), `click` actions (e.g. signOut, quick-create), and `SidebarActionButton` items in `sidebar` `propMappings.sidebarStaticItems` / `sidebarGroups`. Automatically wires matching `api_call` steps (`events-<actionId>` -> `endpoint-in-<endpointId>`).",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertWebPageSectionInput,
      upsertWebPageSectionBaseSchema,
    ),
  },
);
