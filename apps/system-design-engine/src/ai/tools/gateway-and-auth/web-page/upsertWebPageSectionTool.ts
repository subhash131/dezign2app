import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import {
  buildStateStoreData,
  createChatMessageCustomType,
  createNavItemCustomType,
  generateCanvasId,
  getHookOutHandle,
  getSectionHookInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  hookItemSchema,
  isClientOnlyHook,
  type EdgeLike,
  type EndpointLikeRecord,
  type HookItem,
  type NodeLike,
  type SectionHookRef,
} from "@workspace/canvas";
import type { FrontendActionStepLike } from "@workspace/types";
import { z } from "zod";
import { computeNextTierPosition } from "../../../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexUpsertNode,
  fetchCanvasElements,
} from "../../../utils";
import { enrichActionSteps } from "../../frontendStepConfig";
import {
  buildNormalizedHookItem,
  isHookNodeAccessibleToPage,
  type HookItemDraftInput,
} from "../../hookHelpers";
import {
  applyConnectionWithEffects,
  deepMergePlainObjects,
  ensureCustomTypesOnGlobalNode,
  findMatchingServiceEndpointForApiCall,
  mergeNamedItemsByIdOrName,
  resolveCustomTypeRef,
  resolveStateVariableTypeAndRef,
  resolveToolContext,
  snapshotToCanvasRecords,
  type CanvasNodeRecord,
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
  collectActionStepMappingWarnings,
  normalizeUpsertWebPageSectionInput,
  upsertWebPageSectionBaseSchema,
  type UpsertWebPageSectionInput,
} from "./sectionInputNormalization";
import { resolveWebPageActionTriggerEvent } from "./webPageActionConvention";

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

function toPascalIdentifier(raw: string): string {
  const parts = raw
    .replace(/\[([^\]]+)\]/g, " $1 ")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (parts.length === 0) return "";
  return parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");
}

function deriveDefaultStoreName(
  page: NodeLike,
  existingStores: readonly NodeLike[],
): string {
  const isLayout = Boolean(page.data?.isLayout);
  if (isLayout) {
    const rawZone = typeof page.data?.zoneId === "string" ? page.data.zoneId.trim() : "";
    const layoutBaseExists = existingStores.some(
      (s) =>
        String(s.data?.storeName || s.data?.label || "")
          .trim()
          .toLowerCase() === "uselayoutstore" &&
        s.data?.targetPageId !== page.id,
    );
    if (layoutBaseExists && rawZone) {
      const zonePascal = toPascalIdentifier(rawZone);
      if (zonePascal) return `use${zonePascal}LayoutStore`;
    }
    return "useLayoutStore";
  }

  const rawRoute =
    (typeof page.data?.route === "string" ? page.data.route : "") ||
    (typeof page.data?.label === "string" ? page.data.label : "");
  const routePascal = toPascalIdentifier(rawRoute);
  return routePascal ? `use${routePascal}Store` : "useAppStore";
}

/**
 * Ensures every `stateObject` on a `WebPage` section has a backing `StateStoreNode`
 * and field on the canvas, creating or updating `state_store` nodes as needed so
 * `WebPage` `stateObjects` remain true references/subscriptions rather than orphans.
 */
const UNTYPED_ARRAY_OR_OBJECT_TYPES = new Set([
  "",
  "array",
  "unknown",
  "unknown[]",
  "any",
  "any[]",
  "object",
  "object[]",
]);

function inferComponentBoundStateTypes(
  inputStates: UpsertWebPageSectionInput["stateObjects"],
  inputComponents: UpsertWebPageSectionInput["componentBindings"],
): UpsertWebPageSectionInput["stateObjects"] {
  if (!inputStates || inputStates.length === 0 || !inputComponents || inputComponents.length === 0) {
    return inputStates;
  }

  const promotedTypeByStateName = new Map<string, string>();
  for (const comp of inputComponents) {
    const compType = comp.component;
    const pm = isPlainObject(comp.propMappings) ? comp.propMappings : undefined;
    if (compType === "chat") {
      const chatState =
        (typeof pm?.chatMessagesBinding === "string" ? pm.chatMessagesBinding.trim() : "") ||
        (comp.stateName ? comp.stateName.trim() : "");
      if (chatState) {
        promotedTypeByStateName.set(chatState.toLowerCase(), "ChatMessage[]");
      }
    } else if (compType === "sidebar" || compType === "topbar") {
      const navState =
        (typeof pm?.sidebarNavBinding === "string" ? pm.sidebarNavBinding.trim() : "") ||
        (comp.stateName ? comp.stateName.trim() : "");
      if (navState) {
        promotedTypeByStateName.set(navState.toLowerCase(), "NavItem[]");
      }
    }
  }

  if (promotedTypeByStateName.size === 0) return inputStates;

  return inputStates.map((st) => {
    const promoted = promotedTypeByStateName.get(st.name.trim().toLowerCase());
    if (!promoted) return st;
    const currentType = (st.type || "").trim().toLowerCase();
    if (UNTYPED_ARRAY_OR_OBJECT_TYPES.has(currentType)) {
      return {
        ...st,
        type: promoted,
        isArray: true,
      };
    }
    return st;
  });
}

export async function ensureStateStoresForSectionStates(params: {
  convex: Parameters<typeof convexUpsertNode>[0];
  projectId: string;
  page: NodeLike;
  inputStates: UpsertWebPageSectionInput["stateObjects"];
  nodes: CanvasNodeRecord[];
  stateStores: CanvasNodeRecord[];
}): Promise<Array<{ nodeId: string; storeName: string; addedFields: string[] }>> {
  const { convex, projectId, page, inputStates, nodes, stateStores } = params;
  if (!inputStates || inputStates.length === 0) return [];

  type PendingField = {
    name: string;
    type: string;
    isArray?: boolean;
    defaultValue?: unknown;
    description?: string;
    customTypeId?: string;
    customTypeGroupId?: string;
  };
  type StorePlan = {
    existing?: CanvasNodeRecord;
    storeId: string;
    storeName: string;
    pendingFields: PendingField[];
  };

  const plansByStoreId = new Map<string, StorePlan>();
  const plansByStoreNameKey = new Map<string, StorePlan>();

  const findStoreByName = (name: string) => {
    const key = name.trim().toLowerCase();
    return stateStores.find(
      (s) =>
        String(s.data?.storeName || s.data?.label || "")
          .trim()
          .toLowerCase() === key,
    );
  };

  const pageTargetStore = stateStores.find((s) => s.data?.targetPageId === page.id);

  for (const st of inputStates) {
    const requestedStoreId = st.storeId || st.storeNodeId;
    const requestedStoreName = st.storeName?.trim();
    const stateNameKey = st.name.trim().toLowerCase();

    let targetStore =
      (requestedStoreId ? stateStores.find((s) => s.id === requestedStoreId) : undefined) ||
      (requestedStoreName ? findStoreByName(requestedStoreName) : undefined) ||
      stateStores.find((s) =>
        readStoreFields(s).some(
          (f) => String(f.name || "").trim().toLowerCase() === stateNameKey,
        ),
      ) ||
      (!requestedStoreName ? pageTargetStore : undefined);

    const targetStoreName =
      (typeof targetStore?.data?.storeName === "string" && targetStore.data.storeName.trim()) ||
      (typeof targetStore?.data?.label === "string" && targetStore.data.label.trim()) ||
      requestedStoreName ||
      deriveDefaultStoreName(page, stateStores);

    if (!targetStore) {
      targetStore = findStoreByName(targetStoreName);
    }

    const nameKey = targetStoreName.trim().toLowerCase();
    let plan = targetStore
      ? plansByStoreId.get(targetStore.id)
      : plansByStoreNameKey.get(nameKey);

    if (!plan) {
      const storeId = targetStore?.id || generateCanvasId("store");
      plan = {
        existing: targetStore,
        storeId,
        storeName: targetStoreName,
        pendingFields: [],
      };
      plansByStoreId.set(storeId, plan);
      plansByStoreNameKey.set(nameKey, plan);
    }

    plan.pendingFields.push({
      name: st.name,
      type: st.type || "string",
      ...(st.isArray !== undefined ? { isArray: st.isArray } : {}),
      ...(st.defaultValue !== undefined ? { defaultValue: st.defaultValue } : {}),
      ...(st.description ? { description: st.description } : {}),
      ...(st.customTypeId ? { customTypeId: st.customTypeId } : {}),
    });
  }

  const provisioned: Array<{ nodeId: string; storeName: string; addedFields: string[] }> = [];

  for (const plan of plansByStoreId.values()) {
    const existingFields = Array.isArray(plan.existing?.data?.fields)
      ? plan.existing.data.fields
      : [];
    const existingFieldNameKeys = new Set(
      existingFields.map((f) => String(f.name || "").trim().toLowerCase()).filter(Boolean),
    );
    const missingFields = plan.pendingFields.filter(
      (pf) => !existingFieldNameKeys.has(pf.name.trim().toLowerCase()),
    );
    const pendingByNameKey = new Map(
      plan.pendingFields.map((pf) => [pf.name.trim().toLowerCase(), pf]),
    );
    const hasUpgradableUntypedField = existingFields.some((ef) => {
      const key = String(ef.name || "").trim().toLowerCase();
      const pf = pendingByNameKey.get(key);
      if (!pf) return false;
      const efType = String(ef.type || "").trim().toLowerCase();
      const pfType = String(pf.type || "").trim().toLowerCase();
      return (
        UNTYPED_ARRAY_OR_OBJECT_TYPES.has(efType) &&
        !UNTYPED_ARRAY_OR_OBJECT_TYPES.has(pfType)
      );
    });

    if (plan.existing && missingFields.length === 0 && !hasUpgradableUntypedField) {
      continue;
    }

    const upgradedExistingFields = existingFields.map((ef) => {
      const key = String(ef.name || "").trim().toLowerCase();
      const pf = pendingByNameKey.get(key);
      if (!pf) return ef;
      const efType = String(ef.type || "").trim().toLowerCase();
      const pfType = String(pf.type || "").trim().toLowerCase();
      if (
        UNTYPED_ARRAY_OR_OBJECT_TYPES.has(efType) &&
        !UNTYPED_ARRAY_OR_OBJECT_TYPES.has(pfType)
      ) {
        return {
          ...ef,
          type: pf.type,
          ...(pf.isArray !== undefined ? { isArray: pf.isArray } : {}),
          ...(pf.customTypeId ? { customTypeId: pf.customTypeId } : {}),
          ...(pf.customTypeGroupId ? { customTypeGroupId: pf.customTypeGroupId } : {}),
        };
      }
      return ef;
    });

    const mergedFields = mergeNamedItemsByIdOrName(upgradedExistingFields, missingFields).map((f) => {
      const resolvedType = resolveStateVariableTypeAndRef({
        name: f.name,
        rawType: f.type,
        isArray: f.isArray,
        nodes,
        explicitCustomTypeId: f.customTypeId,
        explicitCustomTypeGroupId: f.customTypeGroupId,
      });
      return {
        ...f,
        type: resolvedType.type,
        isArray: resolvedType.isArray,
        ...(resolvedType.customTypeId ? { customTypeId: resolvedType.customTypeId } : {}),
        ...(resolvedType.customTypeGroupId
          ? { customTypeGroupId: resolvedType.customTypeGroupId }
          : {}),
      };
    });

    type StateStoreActionInput = NonNullable<
      Parameters<typeof buildStateStoreData>[0]["actions"]
    >[number];
    const existingActions: StateStoreActionInput[] = Array.isArray(plan.existing?.data?.actions)
      ? plan.existing.data.actions.map((a) => ({
          ...a,
          actionType: a.actionType === "stream" ? "custom" : a.actionType,
        }))
      : [];

    const built = buildStateStoreData({
      label:
        typeof plan.existing?.data?.label === "string"
          ? plan.existing.data.label
          : plan.storeName,
      storeName: plan.storeName,
      targetWebAppId:
        typeof plan.existing?.data?.targetWebAppId === "string"
          ? plan.existing.data.targetWebAppId
          : undefined,
      targetPageId:
        typeof plan.existing?.data?.targetPageId === "string"
          ? plan.existing.data.targetPageId
          : page.id,
      description:
        typeof plan.existing?.data?.description === "string"
          ? plan.existing.data.description
          : undefined,
      fields: mergedFields,
      actions: existingActions,
    });

    const position =
      plan.existing?.position ||
      computeNextTierPosition(nodes, "state_store", {
        anchorNodeId: page.id,
        offsetX: -340,
        offsetY: 0,
      });

    const nextData = {
      ...(plan.existing?.data || {}),
      ...built,
    };

    await convexUpsertNode(convex, projectId, plan.storeId, "state_store", position, nextData);

    const updatedRecord: CanvasNodeRecord = {
      id: plan.storeId,
      type: "state_store",
      position,
      data: nextData as CanvasNodeRecord["data"],
    };

    const nodeIdx = nodes.findIndex((n) => n.id === plan.storeId);
    if (nodeIdx >= 0) nodes[nodeIdx] = updatedRecord;
    else nodes.push(updatedRecord);

    const storeIdx = stateStores.findIndex((s) => s.id === plan.storeId);
    if (storeIdx >= 0) stateStores[storeIdx] = updatedRecord;
    else stateStores.push(updatedRecord);

    provisioned.push({
      nodeId: plan.storeId,
      storeName: plan.storeName,
      addedFields: missingFields.map((f) => f.name),
    });
  }

  return provisioned;
}

export function buildSectionStates(
  inputStates: UpsertWebPageSectionInput["stateObjects"],
  nodes: readonly NodeLike[],
  stateStores: readonly NodeLike[],
  prevStates: ReturnType<typeof readPlainObjectArray> = [],
) {
  return (inputStates || []).map((st) => {
    const requestedStoreId = st.storeId || st.storeNodeId;
    const requestedStoreNameKey = st.storeName?.trim().toLowerCase();
    const stateNameKey = st.name.trim().toLowerCase();
    const matchedPrevState = prevStates.find(
      (ps) =>
        (st.id && ps.id === st.id) ||
        (typeof ps.name === "string" && ps.name.trim().toLowerCase() === stateNameKey),
    );
    const matchedStore = requestedStoreId
      ? stateStores.find((s) => s.id === requestedStoreId)
      : requestedStoreNameKey
        ? stateStores.find(
            (s) =>
              String(s.data?.storeName || s.data?.label || "")
                .trim()
                .toLowerCase() === requestedStoreNameKey,
          )
        : stateStores.find((s) =>
            readStoreFields(s).some(
              (f) => String(f.name || "").trim().toLowerCase() === stateNameKey,
            ),
          );
    const storeFields = readStoreFields(matchedStore);
    const requestedFieldId = st.fieldId || st.storeFieldId;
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
    const rawResolvedType =
      st.type ||
      matchedStoreField?.type ||
      (typeof matchedPrevState?.type === "string" && matchedPrevState.type
        ? matchedPrevState.type
        : undefined) ||
      "string";
    const resolvedStateType = resolveStateVariableTypeAndRef({
      name: st.name,
      rawType: rawResolvedType,
      isArray:
        st.isArray ??
        matchedStoreField?.isArray ??
        (typeof matchedPrevState?.isArray === "boolean" ? matchedPrevState.isArray : undefined),
      nodes,
      explicitCustomTypeId: st.customTypeId || matchedStoreField?.customTypeId,
      explicitCustomTypeGroupId: matchedStoreField?.customTypeGroupId,
    });
    const resolvedType = resolvedStateType.type;
    const customType = {
      ...(resolvedStateType.customTypeId ? { customTypeId: resolvedStateType.customTypeId } : {}),
      ...(resolvedStateType.customTypeGroupId
        ? { customTypeGroupId: resolvedStateType.customTypeGroupId }
        : {}),
    };

    const nextState = {
      id: st.id || (typeof matchedPrevState?.id === "string" ? matchedPrevState.id : undefined) || generateCanvasId("st"),
      name: st.name,
      type: resolvedType,
      isArray: resolvedStateType.isArray,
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
    return matchedPrevState ? deepMergePlainObjects(matchedPrevState, nextState) : nextState;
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
    for (const nestedKey of [
      "thenSteps",
      "elseSteps",
      "onExecutingSteps",
      "onSuccessSteps",
      "onErrorSteps",
      "loopSteps",
      "trySteps",
      "catchSteps",
    ] as const) {
      if (Array.isArray(nextStep[nestedKey])) {
        nextStep[nestedKey] = sanitizeActionStepRoutes(
          nextStep[nestedKey] as InputActionSteps,
          nodes,
          endpoints,
          userText,
        );
      }
    }
    if (Array.isArray(nextStep.parallelBranches)) {
      nextStep.parallelBranches = nextStep.parallelBranches.map((branch) =>
        isPlainObject(branch) && Array.isArray(branch.steps)
          ? {
              ...branch,
              steps: sanitizeActionStepRoutes(
                branch.steps as InputActionSteps,
                nodes,
                endpoints,
                userText,
              ),
            }
          : branch,
      );
    }
    return nextStep as NonNullable<InputActionSteps>[number];
  });
}

export function buildSectionActions(params: {
  inputActions: UpsertWebPageSectionInput["actions"];
  prevActions: ReturnType<typeof readPlainObjectArray>;
  builtStates: ReturnType<typeof buildSectionStates>;
  nodes: readonly NodeLike[];
  endpoints: readonly EndpointLikeRecord[];
  stateStores: readonly NodeLike[];
  userText: string;
  pageNodeId?: string;
  sectionId?: string;
  sectionLocalHooks?: readonly HookItem[];
  pageLocalHooks?: readonly HookItem[];
  sectionHookRefs?: readonly SectionHookRef[];
  componentBindings?: ReadonlyArray<Record<string, unknown>>;
}) {
  const {
    inputActions,
    prevActions,
    builtStates,
    nodes,
    endpoints,
    stateStores,
    userText,
    pageNodeId,
    sectionId,
    sectionLocalHooks,
    pageLocalHooks,
    sectionHookRefs,
    componentBindings = [],
  } = params;
  return (inputActions || []).map((act) => {
    const matchedPrevAction = prevActions.find(
      (pa) =>
        (act.id && pa.id === act.id) ||
        (act.name &&
          typeof pa.name === "string" &&
          pa.name.trim().toLowerCase() === act.name.trim().toLowerCase()),
    );
    const id =
      act.id ||
      (typeof matchedPrevAction?.id === "string" ? matchedPrevAction.id : undefined) ||
      generateCanvasId("act");
    const hasExplicitSteps = act.actionSteps !== undefined;
    const sanitizedInputSteps = hasExplicitSteps
      ? sanitizeActionStepRoutes(
          act.actionSteps || [],
          nodes,
          endpoints,
          userText,
        )
      : [];
    const boundComponentTypes = componentBindings
      .filter(
        (cb) =>
          (id && cb.actionId === id) ||
          (act.name &&
            typeof cb.actionName === "string" &&
            cb.actionName.trim().toLowerCase() === act.name.trim().toLowerCase()),
      )
      .map((cb) => String(cb.componentType || cb.component || ""))
      .filter(Boolean);
    const preResolvedEvent = resolveWebPageActionTriggerEvent({
      rawEvent: act.event,
      prevEvent:
        typeof matchedPrevAction?.event === "string" ? matchedPrevAction.event : undefined,
      actionName: act.name,
      componentTypes: boundComponentTypes,
      actionSteps: (sanitizedInputSteps || []) as ReadonlyArray<Record<string, unknown>>,
    });
    const builtSteps = hasExplicitSteps
      ? enrichActionSteps((sanitizedInputSteps || []) as FrontendActionStepLike[], {
          nodes,
          endpoints,
          sectionStates: builtStates,
          pageNodeId,
          sectionId,
          sectionLocalHooks,
          pageLocalHooks,
          sectionHookRefs,
          actionEvent: preResolvedEvent,
          defaultTargetRef: act.eventHandlerConfig?.defaultTargetRef,
        })
      : Array.isArray(matchedPrevAction?.actionSteps)
        ? (matchedPrevAction.actionSteps as FrontendActionStepLike[])
        : [];
    const derivedStoreBindings = deriveStoreActionBindings(builtSteps, stateStores);
    const resolvedEvent = resolveWebPageActionTriggerEvent({
      rawEvent: act.event,
      prevEvent:
        typeof matchedPrevAction?.event === "string" ? matchedPrevAction.event : undefined,
      actionName: act.name,
      componentTypes: boundComponentTypes,
      actionSteps: builtSteps as ReadonlyArray<Record<string, unknown>>,
    });

    const nextAction = {
      id,
      name: act.name,
      event: resolvedEvent,
      ...(act.description ? { description: act.description } : {}),
      ...(act.navigationType ? { navigationType: act.navigationType } : {}),
      ...(act.navigationCondition ? { navigationCondition: act.navigationCondition } : {}),
      ...(act.conditionCode ? { conditionCode: act.conditionCode } : {}),
      ...(act.targetRoute ? { targetRoute: act.targetRoute } : {}),
      ...(act.targetPageId ? { targetPageId: act.targetPageId } : {}),
      ...(act.mountConfig ? { mountConfig: act.mountConfig } : {}),
      ...(act.effectConfig
        ? {
            effectConfig: {
              ...act.effectConfig,
              ...(Array.isArray(act.effectConfig.variableMappings)
                ? {
                    variableMappings: act.effectConfig.variableMappings.map((m) => ({
                      ...m,
                      id: m.id || generateCanvasId("evm"),
                    })),
                  }
                : {}),
            },
          }
        : {}),
      ...(act.intervalConfig ? { intervalConfig: act.intervalConfig } : {}),
      ...(act.paramChangeConfig ? { paramChangeConfig: act.paramChangeConfig } : {}),
      ...(act.unmountConfig ? { unmountConfig: act.unmountConfig } : {}),
      ...(act.sseConfig ? { sseConfig: act.sseConfig } : {}),
      ...(act.wsConfig ? { wsConfig: act.wsConfig } : {}),
      ...(act.webRtcConfig ? { webRtcConfig: act.webRtcConfig } : {}),
      ...(act.pollingConfig ? { pollingConfig: act.pollingConfig } : {}),
      ...(act.eventHandlerConfig ? { eventHandlerConfig: act.eventHandlerConfig } : {}),
      ...(act.timingConfig ? { timingConfig: act.timingConfig } : {}),
      ...(derivedStoreBindings.length > 0
        ? {
            storeActionBinding: derivedStoreBindings[0],
            storeActionBindings: derivedStoreBindings,
          }
        : {}),
      actionSteps: builtSteps,
    };
    return matchedPrevAction ? deepMergePlainObjects(matchedPrevAction, nextAction) : nextAction;
  });
}

export function buildSectionComponents(
  inputComponents: UpsertWebPageSectionInput["componentBindings"],
  builtStates: ReturnType<typeof buildSectionStates>,
  builtActions: ReturnType<typeof buildSectionActions>,
  localHooks: readonly HookItem[] = [],
  sectionContext?: {
    sectionId?: string;
    sectionName?: string;
    pageId?: string;
    pageLabel?: string;
    sectionLocalHookIds?: ReadonlySet<string>;
    prevComponents?: ReturnType<typeof readPlainObjectArray>;
  },
) {
  const prevComponents = sectionContext?.prevComponents ?? [];
  return (inputComponents || []).map((comp) => {
    const matchedPrevComp = prevComponents.find(
      (pc) =>
        (comp.id && pc.id === comp.id) ||
        (comp.name &&
          typeof pc.name === "string" &&
          pc.name.trim().toLowerCase() === comp.name.trim().toLowerCase()),
    );
    const isButton = comp.component === "button";
    const pmRaw = isPlainObject(comp.propMappings) ? comp.propMappings : undefined;
    const rawValueBinding =
      pmRaw && typeof pmRaw.valueBinding === "string" && pmRaw.valueBinding.trim()
        ? pmRaw.valueBinding.trim()
        : undefined;
    const rawLookupRef =
      !isButton ? (comp.stateName?.trim() || rawValueBinding) : undefined;
    const rawLookupLower = rawLookupRef?.toLowerCase();

    const matchedState = rawLookupRef
      ? builtStates.find(
          (s) =>
            s.id === rawLookupRef ||
            s.name.trim().toLowerCase() === rawLookupLower,
        )
      : undefined;
    const matchedLocalHook =
      !matchedState && rawLookupRef
        ? localHooks.find(
            (h) =>
              h.id === rawLookupRef ||
              h.name.trim().toLowerCase() === rawLookupLower,
          )
        : undefined;
    const matchedAction = comp.actionName
      ? builtActions.find(
          (a) => a.name.trim().toLowerCase() === comp.actionName!.trim().toLowerCase(),
        )
      : undefined;
    const isMatchedHookFromSection = Boolean(
      matchedLocalHook &&
        sectionContext?.sectionId &&
        (!sectionContext.sectionLocalHookIds ||
          sectionContext.sectionLocalHookIds.has(matchedLocalHook.id)),
    );
    const localHookSourceId = isMatchedHookFromSection
      ? `local:section:${sectionContext!.sectionId}`
      : matchedLocalHook && sectionContext?.pageId
        ? `local:page:${sectionContext.pageId}`
        : undefined;
    const localHookSourceName = isMatchedHookFromSection
      ? `${sectionContext?.sectionName || "Section"} Hooks`
      : matchedLocalHook && sectionContext?.pageId
        ? `${sectionContext?.pageLabel || "Page"} Hooks`
        : undefined;
    const pm = (() => {
      if (!pmRaw && !matchedLocalHook && !matchedState) return undefined;
      const nextPm: Record<string, unknown> = pmRaw ? { ...pmRaw } : {};
      if (matchedLocalHook) {
        // Always bind the hook variable NAME (never a raw hook-<uuid> ID)
        // so StateStoreVariablePicker matches hookSources instead of falling back to "Expression".
        nextPm.valueBinding = matchedLocalHook.name;
        if (localHookSourceId && !nextPm.valueStoreId) {
          nextPm.valueStoreId = localHookSourceId;
        }
        if (localHookSourceName && !nextPm.valueStoreName) {
          nextPm.valueStoreName = localHookSourceName;
        }
      } else if (matchedState) {
        if (
          typeof nextPm.valueBinding === "string" &&
          (nextPm.valueBinding.trim() === matchedState.id ||
            /^st-[a-f0-9-]{8,}$/i.test(nextPm.valueBinding.trim()))
        ) {
          nextPm.valueBinding = matchedState.name;
        }
        if (matchedState.storeName && !nextPm.valueStoreName) {
          nextPm.valueStoreName = matchedState.storeName;
        }
      }
      return Object.keys(nextPm).length > 0 ? nextPm : undefined;
    })();
    const extraProps = pm && isPlainObject(pm.extraProps) ? pm.extraProps : undefined;
    const extraDisabled = extraProps && isPlainObject(extraProps.disabled) ? extraProps.disabled : undefined;
    const extraLoading = extraProps && isPlainObject(extraProps.loading) ? extraProps.loading : undefined;
    const extraVariant = extraProps && isPlainObject(extraProps.variant) ? extraProps.variant : undefined;

    const disabledStateName =
      comp.disabledStateName ||
      (extraDisabled?.mode === "store_var" && typeof extraDisabled.value === "string"
        ? extraDisabled.value
        : undefined);
    const disabledStoreName =
      comp.disabledStoreName ||
      (extraDisabled?.mode === "store_var" && typeof extraDisabled.storeName === "string"
        ? extraDisabled.storeName
        : undefined);
    const loadingStateName =
      comp.loadingStateName ||
      (extraLoading?.mode === "store_var" && typeof extraLoading.value === "string"
        ? extraLoading.value
        : undefined);
    const loadingStoreName =
      comp.loadingStoreName ||
      (extraLoading?.mode === "store_var" && typeof extraLoading.storeName === "string"
        ? extraLoading.storeName
        : undefined);
    const resolvedVariant =
      comp.variant ||
      (extraVariant?.mode === "inline" && typeof extraVariant.value === "string"
        ? extraVariant.value
        : undefined);
    const resolvedValueStoreName =
      comp.valueStoreName ||
      matchedState?.storeName ||
      localHookSourceName ||
      (pm && typeof pm.valueStoreName === "string" ? pm.valueStoreName : undefined);
    const resolvedValueSourceType: "store" | "local" | undefined =
      matchedLocalHook
        ? "local"
        : comp.valueSourceType ||
          (resolvedValueStoreName
            ? "store"
            : matchedState
              ? "local"
              : undefined);
    const isInputControl =
      /^(?:input|textarea|select|checkbox|switch|radio|slider)$/i.test(comp.component);
    const resolvedTriggerEvent =
      isInputControl &&
      matchedAction?.event === "change" &&
      (!comp.triggerEvent || comp.triggerEvent === "click")
        ? matchedAction.event
        : comp.triggerEvent || matchedAction?.event;

    const nextComp = {
      id: comp.id || (typeof matchedPrevComp?.id === "string" ? matchedPrevComp.id : undefined) || generateCanvasId("comp"),
      name: comp.name || (typeof matchedPrevComp?.name === "string" ? matchedPrevComp.name : undefined) || comp.component,
      label:
        comp.label ||
        (typeof matchedPrevComp?.label === "string" ? matchedPrevComp.label : undefined) ||
        comp.name ||
        comp.component,
      componentType: comp.component,
      ...(resolvedVariant ? { variant: resolvedVariant } : {}),
      ...(matchedState
        ? { valueStateId: matchedState.id, valueStateName: matchedState.name }
        : matchedLocalHook
          ? { valueStateId: matchedLocalHook.id, valueStateName: matchedLocalHook.name }
          : comp.stateName && !isButton
            ? { valueStateName: comp.stateName }
            : {}),
      ...(resolvedValueSourceType ? { valueSourceType: resolvedValueSourceType } : {}),
      ...(resolvedValueStoreName ? { valueStoreName: resolvedValueStoreName } : {}),
      ...(disabledStateName ? { disabledStateName } : {}),
      ...(disabledStoreName ? { disabledStoreName } : {}),
      ...(loadingStateName ? { loadingStateName } : {}),
      ...(loadingStoreName ? { loadingStoreName } : {}),
      ...(matchedAction
        ? {
            actionId: matchedAction.id,
            actionName: matchedAction.name,
            triggerEvent: resolvedTriggerEvent,
          }
        : comp.actionName
          ? {
              actionName: comp.actionName,
              ...(resolvedTriggerEvent ? { triggerEvent: resolvedTriggerEvent } : {}),
            }
          : resolvedTriggerEvent
            ? { triggerEvent: resolvedTriggerEvent }
            : {}),
      ...(comp.description ? { description: comp.description } : {}),
      ...(comp.visibilityRule ? { visibilityRule: comp.visibilityRule } : {}),
      ...(comp.elements && comp.elements.length > 0 ? { elements: comp.elements } : {}),
      ...(pm ? { propMappings: pm } : {}),
    };
    return matchedPrevComp ? deepMergePlainObjects(matchedPrevComp, nextComp) : nextComp;
  });
}

export async function wireSectionEdges(params: {
  convex: Parameters<typeof applyConnectionWithEffects>[0]["convex"];
  projectId: string;
  pageId: string;
  sectionId: string;
  nodes: readonly NodeLike[];
  edges: readonly EdgeLike[];
  endpoints: readonly EndpointLikeRecord[];
  builtStates: ReturnType<typeof buildSectionStates>;
  builtActions: ReturnType<typeof buildSectionActions>;
  hookRefs: readonly SectionHookRef[];
  removedHookRefs: readonly SectionHookRef[];
}) {
  const {
    convex,
    projectId,
    pageId,
    sectionId,
    nodes,
    edges,
    endpoints,
    builtStates,
    builtActions,
    hookRefs,
    removedHookRefs,
  } = params;

  const wiredStoreBindings: Array<{
    storeNodeId: string;
    fieldId: string;
    stateId?: string;
    actionId?: string;
    edgeId?: string;
  }> = [];

  const wiredHookRefs: Array<{
    hookNodeId: string;
    hookId: string;
    hookName?: string;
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

  await wireActionWebRtcEmits({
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

  for (const removedRef of removedHookRefs) {
    const sourceHandle = getHookOutHandle(removedRef.hookId);
    const targetHandle = getSectionHookInHandle(sectionId, removedRef.hookId);
    for (const e of edges) {
      if (
        e.source === removedRef.hookNodeId &&
        e.target === pageId &&
        e.sourceHandle === sourceHandle &&
        e.targetHandle === targetHandle
      ) {
        await convexRemoveEdge(convex, projectId, e.id);
      }
    }
  }

  for (const ref of hookRefs) {
    const sourceHandle = getHookOutHandle(ref.hookId);
    const targetHandle = getSectionHookInHandle(sectionId, ref.hookId);
    const key = `${ref.hookNodeId}::${sourceHandle}->${pageId}::${targetHandle}`;
    if (wiredKeys.has(key)) continue;
    const wireRes = await applyConnectionWithEffects({
      convex,
      projectId,
      sourceNodeId: ref.hookNodeId,
      targetNodeId: pageId,
      sourceHandle,
      targetHandle,
      extraEdgeData: {
        hookId: ref.hookId,
        ...(ref.hookName ? { hookName: ref.hookName } : {}),
        ...(ref.hookType ? { hookType: ref.hookType } : {}),
        ...(ref.hookScope ? { hookScope: ref.hookScope } : {}),
        sectionId,
      },
    });
    if (wireRes.ok) {
      wiredKeys.add(key);
      wiredHookRefs.push({
        hookNodeId: ref.hookNodeId,
        hookId: ref.hookId,
        ...(ref.hookName ? { hookName: ref.hookName } : {}),
        edgeId: wireRes.edgeId,
      });
    }
  }

  return {
    wiredEndpoints,
    wiredStoreBindings,
    wiredHookRefs,
    unmatchedApiCalls,
    wiredWebSocketEmits,
  };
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

    const authGuard = detectAuthPageDomainPollution({
      page,
      stateNames: (input.stateObjects ?? []).map((s) => s.name),
      hookNames: (input.localHooks ?? []).map((h) => h.name),
      actionNames: (input.actions ?? []).map((a) => a.name),
      componentTypes: (input.componentBindings ?? []).map((c) => c.component),
      actionStepTypes: (input.actions ?? []).flatMap((a) =>
        (a.actionSteps ?? []).map((st) => String(st.type || "")),
      ),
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
    const parsedPrevLocalHooks = z
      .array(hookItemSchema)
      .safeParse(existingIdx >= 0 ? prevSections[existingIdx]?.localHooks : undefined);
    const prevLocalHooks: HookItem[] = parsedPrevLocalHooks.success
      ? parsedPrevLocalHooks.data
      : [];
    const prevHookRefs: SectionHookRef[] =
      existingIdx >= 0 && Array.isArray(prevSections[existingIdx]?.hookRefs)
        ? (prevSections[existingIdx]!.hookRefs as SectionHookRef[])
        : [];
    const parsedPageLocalHooks = z.array(hookItemSchema).safeParse(page.data?.localHooks);
    const pageLocalHooks: HookItem[] = parsedPageLocalHooks.success
      ? parsedPageLocalHooks.data
      : [];

    // Resolve and merge section-local hooks
    const removeLocalHookNameSet = new Set(
      (input.removeLocalHookNames ?? [])
        .map((n) => n.trim().toLowerCase())
        .filter(Boolean),
    );
    let workingLocalHooks: HookItem[] = input.clearLocalHooks
      ? []
      : prevLocalHooks.filter(
          (h) => !removeLocalHookNameSet.has(h.name.trim().toLowerCase()),
        );
    for (const draft of input.localHooks ?? []) {
      const existingLocal = workingLocalHooks.find(
        (h) =>
          (draft.id && h.id === draft.id) ||
          h.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
      );
      const builtLocal = buildNormalizedHookItem(
        draft as HookItemDraftInput,
        "section",
        existingLocal,
      );
      if (!builtLocal.ok) {
        return JSON.stringify({
          ok: false,
          error: "invalid_section_hook_scope",
          message: builtLocal.error,
        });
      }
      workingLocalHooks = existingLocal
        ? workingLocalHooks.map((h) => (h.id === existingLocal.id ? builtLocal.hook : h))
        : [...workingLocalHooks, builtLocal.hook];
    }

    // Resolve and merge shared App/Zone hookRefs
    const hookRefWarnings: string[] = [];
    const removeRefIdSet = new Set(input.removeHookRefIds ?? []);
    const removeRefNameSet = new Set(
      (input.removeHookRefNames ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean),
    );
    const retainedPrevHookRefs = input.clearHookRefs
      ? []
      : prevHookRefs.filter(
          (r) =>
            !removeRefIdSet.has(r.hookId) &&
            !(r.hookName && removeRefNameSet.has(r.hookName.trim().toLowerCase())),
        );
    const removedHookRefs = prevHookRefs.filter(
      (r) => !retainedPrevHookRefs.some((k) => k.hookNodeId === r.hookNodeId && k.hookId === r.hookId),
    );

    const hookNodes = nodes.filter((n) => n.type === "hook");
    const resolvedNewHookRefs: SectionHookRef[] = [];
    for (const refInput of input.hookRefs ?? []) {
      let matchedNode: CanvasNodeRecord | undefined;
      let matchedHook: HookItem | undefined;

      if (refInput.hookNodeId) {
        matchedNode = hookNodes.find((n) => n.id === refInput.hookNodeId);
        if (!matchedNode) {
          hookRefWarnings.push(`HookNode "${refInput.hookNodeId}" not found.`);
          continue;
        }
        const access = isHookNodeAccessibleToPage(matchedNode, page, nodes, edges);
        if (!access.allowed) {
          return JSON.stringify({
            ok: false,
            error: "hook_scope_mismatch",
            message: access.reason,
          });
        }
        const items = Array.isArray(matchedNode.data?.reactHooks)
          ? (matchedNode.data.reactHooks as HookItem[])
          : [];
        matchedHook =
          (refInput.hookId ? items.find((h) => h.id === refInput.hookId) : undefined) ??
          (refInput.hookName
            ? items.find(
                (h) =>
                  h.name.trim().toLowerCase() === refInput.hookName!.trim().toLowerCase(),
              )
            : undefined);
      } else {
        for (const hn of hookNodes) {
          const access = isHookNodeAccessibleToPage(hn, page, nodes, edges);
          if (!access.allowed) continue;
          const items = Array.isArray(hn.data?.reactHooks)
            ? (hn.data.reactHooks as HookItem[])
            : [];
          const found =
            (refInput.hookId ? items.find((h) => h.id === refInput.hookId) : undefined) ??
            (refInput.hookName
              ? items.find(
                  (h) =>
                    h.name.trim().toLowerCase() ===
                    refInput.hookName!.trim().toLowerCase(),
                )
              : undefined);
          if (found) {
            matchedNode = hn;
            matchedHook = found;
            break;
          }
        }
      }

      if (!matchedNode || !matchedHook) {
        hookRefWarnings.push(
          `Shared hook "${refInput.hookName || refInput.hookId || "unknown"}" could not be resolved on any accessible App/Zone HookNode for this page.`,
        );
        continue;
      }

      const scope: "app" | "zone" = matchedNode.data?.scope === "app" ? "app" : "zone";
      resolvedNewHookRefs.push({
        hookNodeId: matchedNode.id,
        hookId: matchedHook.id,
        hookName: matchedHook.name,
        hookType: matchedHook.hookType,
        hookScope: scope,
      });
    }

    const mergedHookRefs: SectionHookRef[] = [...retainedPrevHookRefs];
    for (const nextRef of resolvedNewHookRefs) {
      const idx = mergedHookRefs.findIndex(
        (r) => r.hookNodeId === nextRef.hookNodeId && r.hookId === nextRef.hookId,
      );
      if (idx >= 0) mergedHookRefs[idx] = nextRef;
      else mergedHookRefs.push(nextRef);
    }

    const promotedInputStates = inferComponentBoundStateTypes(
      input.stateObjects,
      input.componentBindings,
    );

    const typesNeeded = [];
    const usesNavItem =
      (input.componentBindings || []).some(
        (c) => c.component === "sidebar" || c.component === "topbar",
      ) ||
      (promotedInputStates || []).some((st) => /\bNavItem\b/i.test(st.type || ""));
    const usesChatMessage =
      (input.componentBindings || []).some((c) => c.component === "chat") ||
      (promotedInputStates || []).some((st) => /\bChatMessage\b/i.test(st.type || ""));
    if (usesNavItem) {
      typesNeeded.push(createNavItemCustomType());
    }
    if (usesChatMessage) {
      typesNeeded.push(createChatMessageCustomType());
    }
    if (typesNeeded.length > 0) {
      await ensureCustomTypesOnGlobalNode({ convex, projectId, items: typesNeeded });
      const refreshedSnapshot = await fetchCanvasElements(convex, projectId);
      const refreshedNodes = snapshotToCanvasRecords(refreshedSnapshot).nodes;
      nodes.length = 0;
      nodes.push(...refreshedNodes);
    }

    const stateStores = nodes.filter((n) => n.type === "state_store");
    const provisionedStores = await ensureStateStoresForSectionStates({
      convex,
      projectId,
      page,
      inputStates: promotedInputStates,
      nodes,
      stateStores,
    });
    const builtStates = buildSectionStates(promotedInputStates, nodes, stateStores, prevStates);
    const builtActions = buildSectionActions({
      inputActions: input.actions,
      prevActions,
      builtStates,
      nodes,
      endpoints,
      stateStores,
      userText,
      pageNodeId: page.id,
      sectionId,
      sectionLocalHooks: workingLocalHooks,
      pageLocalHooks,
      sectionHookRefs: mergedHookRefs,
      componentBindings: [
        ...prevComponents,
        ...((input.componentBindings ?? []) as Array<Record<string, unknown>>),
      ],
    });
    const builtComponents = buildSectionComponents(
      input.componentBindings,
      builtStates,
      builtActions,
      [...workingLocalHooks, ...pageLocalHooks],
      {
        sectionId,
        sectionName: input.name,
        pageId: page.id,
        pageLabel: String(page.data?.route || page.data?.label || page.id),
        sectionLocalHookIds: new Set(workingLocalHooks.map((h) => h.id)),
        prevComponents,
      },
    );

    const replacedActionIds = new Set(builtActions.map((a) => a.id));
    const mergedActions = [
      ...prevActions.filter((pa) => typeof pa.id !== "string" || !replacedActionIds.has(pa.id)),
      ...builtActions,
    ];
    const replacedStateNames = new Set(builtStates.map((st) => st.name.trim().toLowerCase()));
    const removeStateNameSet = new Set(
      (input.removeStateNames ?? [])
        .map((n) => n.trim().toLowerCase())
        .filter(Boolean),
    );
    const basePrevStates = input.clearStateObjects
      ? []
      : prevStates.filter(
          (ps) =>
            typeof ps.name !== "string" ||
            (!replacedStateNames.has(ps.name.trim().toLowerCase()) &&
              !removeStateNameSet.has(ps.name.trim().toLowerCase())),
        );
    const removedStateCount =
      prevStates.length -
      basePrevStates.length -
      (input.clearStateObjects
        ? 0
        : prevStates.filter(
            (ps) => typeof ps.name === "string" && replacedStateNames.has(ps.name.trim().toLowerCase()),
          ).length);
    const mergedStates = [
      ...basePrevStates,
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

    const hasHookRefsField =
      mergedHookRefs.length > 0 ||
      input.hookRefs !== undefined ||
      input.clearHookRefs === true ||
      (input.removeHookRefIds?.length ?? 0) > 0 ||
      (input.removeHookRefNames?.length ?? 0) > 0 ||
      prevHookRefs.length > 0;
    const hasLocalHooksField =
      workingLocalHooks.length > 0 ||
      input.localHooks !== undefined ||
      input.clearLocalHooks === true ||
      (input.removeLocalHookNames?.length ?? 0) > 0 ||
      prevLocalHooks.length > 0;

    const effectiveRenderMode = input.renderMode || prevRenderMode || "client";
    const prevUiPrompt =
      typeof prevSection?.uiPrompt === "string" ? prevSection.uiPrompt : undefined;
    const prevDescription =
      typeof prevSection?.description === "string" ? prevSection.description : undefined;
    const prevLibraries = Array.isArray(prevSection?.libraries)
      ? (prevSection.libraries as string[])
      : undefined;
    const prevImages = Array.isArray(prevSection?.images)
      ? (prevSection.images as string[])
      : undefined;
    const prevPrimaryImageUrl =
      typeof prevSection?.primaryImageUrl === "string"
        ? prevSection.primaryImageUrl
        : undefined;
    const effectiveUiPrompt = input.uiPrompt ?? prevUiPrompt;
    const effectiveDescription = input.description ?? prevDescription;
    const effectiveLibraries = input.libraries ?? prevLibraries;
    const effectiveImages = input.images ?? prevImages;
    const effectivePrimaryImageUrl =
      input.primaryImageUrl ?? prevPrimaryImageUrl ?? effectiveImages?.[0];
    const COMPONENT_LIKE_SECTION_NAME_RE =
      /^[A-Z][a-zA-Z0-9]*(?:Input|Button|Form|Field|Select|Switch|Checkbox|Textarea|Badge|Alert)$/;
    const prevSectionName =
      typeof prevSection?.name === "string" && prevSection.name.trim()
        ? prevSection.name.trim()
        : undefined;
    const effectiveSectionName =
      existingIdx >= 0 &&
      prevSectionName &&
      !COMPONENT_LIKE_SECTION_NAME_RE.test(prevSectionName) &&
      COMPONENT_LIKE_SECTION_NAME_RE.test(input.name.trim())
        ? prevSectionName
        : input.name;
    const newSection = {
      id: sectionId,
      name: effectiveSectionName,
      renderMode: effectiveRenderMode,
      loadStrategy: input.loadStrategy || prevLoadStrategy || "eager",
      ...(effectiveDescription !== undefined ? { description: effectiveDescription } : {}),
      ...(effectiveUiPrompt !== undefined ? { uiPrompt: effectiveUiPrompt } : {}),
      ...(effectiveLibraries !== undefined ? { libraries: effectiveLibraries } : {}),
      ...(effectiveImages !== undefined ? { images: effectiveImages } : {}),
      ...(effectivePrimaryImageUrl !== undefined
        ? { primaryImageUrl: effectivePrimaryImageUrl }
        : {}),
      actions: existingIdx >= 0 ? mergedActions : builtActions,
      stateObjects: existingIdx >= 0 ? mergedStates : builtStates,
      componentBindings: existingIdx >= 0 ? mergedComponents : builtComponents,
      ...(hasHookRefsField ? { hookRefs: mergedHookRefs } : {}),
      ...(hasLocalHooksField ? { localHooks: workingLocalHooks } : {}),
    };

    const nextSections =
      existingIdx >= 0
        ? prevSections.map((s, idx) => (idx === existingIdx ? { ...s, ...newSection } : s))
        : [...prevSections, newSection];

    const hasWebSocketEmitStep = builtActions.some((a) =>
      a.actionSteps.some((s) => s.type === "websocket_emit"),
    );
    const hasWebRtcEmitStep = builtActions.some((a) =>
      a.actionSteps.some((s) => s.type === "webrtc_emit"),
    );

    try {
      await patchWebPageSectionsWithStudioSync({
        convex,
        projectId,
        page,
        nextSections,
        extraPatch: {
          ...(hasWebSocketEmitStep ? { websocketEnabled: true } : {}),
          ...(hasWebRtcEmitStep ? { webrtcEnabled: true } : {}),
        },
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
    let wiredHookRefs: Awaited<ReturnType<typeof wireSectionEdges>>["wiredHookRefs"];
    let unmatchedApiCalls: Awaited<ReturnType<typeof wireSectionEdges>>["unmatchedApiCalls"];
    try {
      ({ wiredEndpoints, wiredStoreBindings, wiredHookRefs, unmatchedApiCalls } =
        await wireSectionEdges({
          convex,
          projectId,
          pageId: page.id,
          sectionId,
          nodes,
          edges,
          endpoints,
          builtStates,
          builtActions,
          hookRefs: mergedHookRefs,
          removedHookRefs,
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
    const warnings: string[] = [...hookRefWarnings];
    if (
      effectiveRenderMode === "server" &&
      workingLocalHooks.some((h) => isClientOnlyHook(h.hookType))
    ) {
      warnings.push(
        `Section "${input.name}" has client-only localHooks while renderMode="server"; switch renderMode to "client".`,
      );
    }
    if (
      builtActions.length === 0 &&
      builtStates.length === 0 &&
      builtComponents.length === 0 &&
      mergedHookRefs.length === 0 &&
      workingLocalHooks.length === 0
    ) {
      warnings.push(
        "No actions, stateObjects, hooks, or componentBindings were provided; section has no interactive triggers or UI components yet.",
      );
    }
    if (unmatchedApiCalls.length > 0) {
      warnings.push(
        `${unmatchedApiCalls.length} api_call step(s) did not match any existing Service endpoint and were not wired.`,
      );
    }
    warnings.push(
      ...collectActionStepMappingWarnings({
        actions: builtActions,
        sectionId,
        sectionName: effectiveSectionName,
        nodes,
        endpoints,
        localHooks: workingLocalHooks,
      }),
    );

    logger.info(
      `[upsert_web_page_section] page=${page.id} (${pageLabel}) section=${sectionId} ("${input.name}") actions=${builtActions.length} states=${builtStates.length} hookRefs=${mergedHookRefs.length} localHooks=${workingLocalHooks.length} components=${builtComponents.length} wired=${wiredEndpoints.length} unmatched=${unmatchedApiCalls.length}`,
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
      ...(mergedHookRefs.length > 0
        ? {
            hookRefs: mergedHookRefs.map((ref) => ({
              ...ref,
              inHandle: getSectionHookInHandle(sectionId, ref.hookId),
            })),
          }
        : {}),
      ...(workingLocalHooks.length > 0
        ? {
            localHooks: workingLocalHooks.map((h) => ({
              id: h.id,
              name: h.name,
              hookType: h.hookType,
              ...(h.setterName ? { setterName: h.setterName } : {}),
            })),
          }
        : {}),
      componentBindings: builtComponents.map((c) => ({
        id: c.id,
        name: c.name,
        componentType: c.componentType,
      })),
      ...(wiredEndpoints.length > 0 ? { wiredEndpoints } : {}),
      ...(wiredStoreBindings.length > 0 ? { wiredStoreBindings } : {}),
      ...(wiredHookRefs.length > 0 ? { wiredHookRefs } : {}),
      ...(provisionedStores.length > 0 ? { provisionedStores } : {}),
      ...(unmatchedApiCalls.length > 0 ? { unmatchedApiCalls } : {}),
      ...(warnings.length > 0 ? { warnings } : {}),
      message: `Updated section "${effectiveSectionName}" on WebPage "${pageLabel}" (${page.id}): ${mergedActions.length} action(s), ${mergedStates.length} state(s)${removedStateCount > 0 ? `, ${removedStateCount} removed state(s)` : ""}, ${mergedHookRefs.length} hookRef(s), ${workingLocalHooks.length} localHook(s), ${mergedComponents.length} component(s), ${wiredEndpoints.length} wired endpoint(s).${warnings.length > 0 ? ` Warnings: ${warnings.join(" ")}` : ""}`,
    });
  },
  {
    name: "upsert_web_page_section",
    description:
      "Add or update a PageSection inside a WebPage node OR zone layout node (`isLayout: true`) with modern UI actions (`click`, `submit`, `onMount`, `interval`, `sse`, `websocket`, including `hook_call` steps for local hooks and `state_mutation` for shared stores), `actionSteps`, `localHooks` (useState, useMemo, useCallback, useRef, useReducer, useEffect, useContext — use for single-page form inputs, UI toggles, drafts, and refs), `stateObjects` (ONLY for UI-rendered fields of a shared cross-page/layout/multi-section StateStoreNode), section `hookRefs` (shared App/Zone HookNode items), and Shadcn `componentBindings` (`sidebar`, `topbar`, `chat`, `table`, `card`, `input`, `button`, etc.). Automatically wires matching `api_call` steps (`events-<actionId>` -> `endpoint-in-<endpointId>`) and `hookRefs` (`hook-out-<hookId>` -> `section-hook-in:<sectionId>:<hookId>`).",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertWebPageSectionInput,
      upsertWebPageSectionBaseSchema,
    ),
  },
);
