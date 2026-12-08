import { tool } from "@langchain/core/tools";
import {
  createChatMessageCustomType,
  createNavItemCustomType,
  generateCanvasId,
  getEndpointInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  type EdgeLike,
  type EndpointLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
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
import { readPlainObjectArray } from "../helpers";
import {
  normalizeUpsertWebPageSectionInput,
  upsertWebPageSectionBaseSchema,
  type UpsertWebPageSectionInput,
} from "./sectionInputNormalization";

function resolveTargetWebPage(
  webPages: readonly NodeLike[],
  rawRefInput: string,
): NodeLike | undefined {
  const rawPageRef = rawRefInput.trim();
  const exact = webPages.find((n) => n.id === rawPageRef);
  if (exact) return exact;

  const normalizedRef = rawPageRef.toLowerCase();
  const byLabelOrRoute = webPages.filter(
    (n) =>
      String(n.data?.label || "").trim().toLowerCase() === normalizedRef ||
      String(n.data?.route || "").trim().toLowerCase() === normalizedRef,
  );
  return byLabelOrRoute.length === 1 ? byLabelOrRoute[0] : undefined;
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
    const storeFields = Array.isArray(matchedStore?.data?.fields)
      ? (matchedStore.data.fields as Array<{
          id?: string;
          name?: string;
          type?: string;
          isArray?: boolean;
          customTypeId?: string;
          customTypeGroupId?: string;
        }>)
      : [];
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

function deriveStoreActionBindings(
  builtSteps: readonly unknown[],
  stateStores: readonly NodeLike[],
) {
  const derivedStoreBindings: Array<{
    id: string;
    storeNodeId: string;
    storeName?: string;
    targetFieldId?: string;
    targetFieldName?: string;
    actionType: string;
    updateSource: string;
  }> = [];

  for (const step of builtSteps) {
    const stepRec = step as Record<string, unknown>;
    if (stepRec.type !== "state_mutation") continue;
    const isStoreTarget =
      stepRec.stateTargetKind === "store" || typeof stepRec.stateStoreNodeId === "string";
    if (!isStoreTarget) continue;

    const targetStore =
      (typeof stepRec.stateStoreNodeId === "string"
        ? stateStores.find((s) => s.id === stepRec.stateStoreNodeId)
        : undefined) ||
      (typeof stepRec.stateKey === "string"
        ? stateStores.find(
            (s) =>
              Array.isArray(s.data?.fields) &&
              (s.data.fields as Array<{ name?: string }>).some(
                (f) =>
                  String(f.name || "").trim().toLowerCase() ===
                  String(stepRec.stateKey).trim().toLowerCase(),
              ),
          )
        : undefined);
    if (!targetStore) continue;

    const targetField = Array.isArray(targetStore.data?.fields)
      ? (targetStore.data.fields as Array<{ id?: string; name?: string }>).find(
          (f) =>
            String(f.name || "").trim().toLowerCase() ===
            String(stepRec.stateKey || "").trim().toLowerCase(),
        )
      : undefined;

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
      ...(targetField?.name || typeof stepRec.stateKey === "string"
        ? { targetFieldName: targetField?.name || String(stepRec.stateKey) }
        : {}),
      actionType: typeof stepRec.stateUpdateType === "string" ? stepRec.stateUpdateType : "set",
      updateSource: "response",
    });
  }

  return derivedStoreBindings;
}

function buildSectionActions(params: {
  inputActions: UpsertWebPageSectionInput["actions"];
  prevActions: Array<Record<string, unknown>>;
  builtStates: ReturnType<typeof buildSectionStates>;
  nodes: readonly NodeLike[];
  endpoints: readonly EndpointLikeRecord[];
  stateStores: readonly NodeLike[];
}) {
  const { inputActions, prevActions, builtStates, nodes, endpoints, stateStores } = params;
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
    const builtSteps = enrichActionSteps(act.actionSteps || [], {
      nodes,
      endpoints,
      sectionStates: builtStates,
    });
    const derivedStoreBindings = deriveStoreActionBindings(builtSteps, stateStores);

    return {
      id,
      name: act.name,
      event: act.event || "click",
      scope: act.scope || ("section" as const),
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
      component: comp.component,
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

  const wiredEndpoints: Array<{
    actionId: string;
    actionName: string;
    serviceNodeId: string;
    endpointId: string;
    method: string;
    route: string;
    edgeId?: string;
  }> = [];
  const wiredStoreBindings: Array<{
    storeNodeId: string;
    fieldId: string;
    stateId?: string;
    actionId?: string;
    edgeId?: string;
  }> = [];

  const wiredKeys = new Set(
    edges.map(
      (e) => `${e.source}::${e.sourceHandle || ""}->${e.target}::${e.targetHandle || ""}`,
    ),
  );

  for (const act of builtActions) {
    for (const st of act.actionSteps) {
      if ((st as Record<string, unknown>).type !== "api_call") continue;
      const matchedEp = findMatchingServiceEndpointForApiCall(
        st as Record<string, unknown>,
        nodes,
        endpoints,
      );
      if (!matchedEp) continue;
      const sourceHandle = getWebPageActionOutHandle(act.id);
      const targetHandle = getEndpointInHandle(matchedEp.id);
      const key = `${pageId}::${sourceHandle}->${matchedEp.nodeId}::${targetHandle}`;
      if (wiredKeys.has(key)) continue;
      const wireRes = await applyConnectionWithEffects({
        convex,
        projectId,
        sourceNodeId: pageId,
        targetNodeId: matchedEp.nodeId,
        sourceHandle,
        targetHandle,
      });
      if (wireRes.ok) {
        wiredKeys.add(key);
        wiredEndpoints.push({
          actionId: act.id,
          actionName: act.name,
          serviceNodeId: matchedEp.nodeId,
          endpointId: matchedEp.id,
          method: matchedEp.type,
          route: matchedEp.name,
          edgeId: wireRes.edgeId,
        });
      }
    }
  }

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
    const bindings =
      (act as { storeActionBindings?: Array<{ storeNodeId: string; targetFieldId?: string }> })
        .storeActionBindings || [];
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

  return { wiredEndpoints, wiredStoreBindings };
}

/**
 * Add or update a `PageSection` inside a `WebPage` node or zone layout node, including
 * `stateObjects`, `actions` (`actionSteps`), `componentBindings`, and auto-wired edges.
 */
export const upsertWebPageSectionTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges, endpoints } = snapshotToCanvasRecords(snapshot);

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
    });
    const builtComponents = buildSectionComponents(
      input.componentBindings,
      builtStates,
      builtActions,
    );

    const typesNeeded = [];
    if (builtComponents.some((c) => c.component === "sidebar" || c.component === "topbar")) {
      typesNeeded.push(createNavItemCustomType());
    }
    if (builtComponents.some((c) => c.component === "chat")) {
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

    const newSection = {
      id: sectionId,
      name: input.name,
      renderMode: input.renderMode || "client",
      loadStrategy: input.loadStrategy || "eager",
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

    await convexPatchNodeData(convex, projectId, page.id, { sections: nextSections });

    const { wiredEndpoints, wiredStoreBindings } = await wireSectionEdges({
      convex,
      projectId,
      pageId: page.id,
      sectionId,
      nodes,
      edges,
      endpoints,
      builtStates,
      builtActions,
    });

    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      sectionId,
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
      ...(wiredEndpoints.length > 0 ? { wiredEndpoints } : {}),
      ...(wiredStoreBindings.length > 0 ? { wiredStoreBindings } : {}),
    });
  },
  {
    name: "upsert_web_page_section",
    description:
      "Add or update a PageSection inside a WebPage node OR zone layout node (`isLayout: true`) with modern UI actions (`click`, `submit`, `onMount`, `interval`, `sse`, `websocket`), `actionSteps`, `stateObjects`, and Shadcn `componentBindings` (`sidebar`, `topbar`, `chat`, `table`, `card`, `input`, `button`, etc.). On layout nodes, you can attach `onMount` lifecycle actions (e.g. fetch profile/workspace), `click` actions (e.g. signOut, quick-create), and `SidebarActionButton` items in `sidebar` `propMappings.sidebarStaticItems` / `sidebarGroups`. Automatically wires matching `api_call` steps (`events-<actionId>` -> `endpoint-in-<endpointId>`).",
    schema: z.preprocess(
      normalizeUpsertWebPageSectionInput,
      upsertWebPageSectionBaseSchema,
    ),
  },
);
