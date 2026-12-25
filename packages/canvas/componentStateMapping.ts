import type {
  ComponentBindingType,
  ComponentElementBinding,
  ComponentPropMappings,
  PageSection,
  SectionComponentBinding,
} from "./types/simulation";
import type { GlobalStoreField } from "./types/web-app";

export interface StoreNodeLike {
  id: string;
  type?: string;
  data?: {
    label?: string;
    storeName?: string;
    fields?: GlobalStoreField[];
  };
}

export interface ComponentValueStoreRef {
  fieldName: string;
  storeId?: string;
  storeName?: string;
  fieldId?: string;
}

export interface ResolvedComponentStoreMapping {
  storeNodeId: string;
  storeName: string;
  field: GlobalStoreField;
}

export type ComponentOrElementLike = Pick<
  SectionComponentBinding | ComponentElementBinding,
  "valueStateName" | "valueStateId" | "valueSourceType" | "valueStoreName" | "propMappings"
>;

/**
 * Extracts the StateStore field reference bound to a UI component's or element's value,
 * returning `null` for inline/expression values or local/hook-only state.
 */
export function extractComponentValueStoreRef(
  item: ComponentOrElementLike,
  componentType: ComponentBindingType | string,
  section?: Pick<PageSection, "stateObjects">,
): ComponentValueStoreRef | null {
  const pm = item.propMappings;
  if (pm?.valueMode === "inline" || pm?.valueMode === "expression") {
    return null;
  }

  let fieldName: string | undefined;
  let storeId: string | undefined;
  let storeName: string | undefined;

  switch (componentType) {
    case "chat":
      fieldName = pm?.chatMessagesBinding || pm?.valueBinding || item.valueStateName;
      storeId = pm?.chatMessagesStoreId || pm?.valueStoreId;
      storeName = pm?.chatMessagesStoreName || pm?.valueStoreName || item.valueStoreName;
      break;
    case "switch":
    case "checkbox":
      fieldName = pm?.checkedBinding || pm?.valueBinding || item.valueStateName;
      storeId = pm?.checkedStoreId || pm?.valueStoreId;
      storeName = pm?.checkedStoreName || pm?.valueStoreName || item.valueStoreName;
      break;
    case "progress":
      fieldName = pm?.progressValueBinding || pm?.valueBinding || item.valueStateName;
      storeId = pm?.progressValueStoreId || pm?.valueStoreId;
      storeName = pm?.progressValueStoreName || pm?.valueStoreName || item.valueStoreName;
      break;
    case "sidebar": {
      const hasDynamicNav =
        pm?.sidebarNavMode === "dynamic" ||
        Boolean(pm?.sidebarNavBinding) ||
        Boolean(pm?.sidebarNavStoreId) ||
        Boolean(pm?.sidebarNavStoreName) ||
        Boolean(item.valueStateName);
      if (hasDynamicNav) {
        fieldName = pm?.sidebarNavBinding || pm?.valueBinding || item.valueStateName;
        storeId = pm?.sidebarNavStoreId || pm?.valueStoreId;
        storeName = pm?.sidebarNavStoreName || pm?.valueStoreName || item.valueStoreName;
      } else if (Array.isArray(pm?.sidebarGroups)) {
        const dynGroup = pm.sidebarGroups.find(
          (g) => g.mode === "dynamic" && Boolean(g.navBinding),
        );
        if (dynGroup) {
          fieldName = dynGroup.navBinding;
          storeId = dynGroup.navStoreId;
          storeName = dynGroup.navStoreName;
        }
      }
      break;
    }
    case "topbar": {
      const hasDynamicNav =
        pm?.topbarNavMode === "dynamic" ||
        Boolean(pm?.topbarNavBinding) ||
        Boolean(pm?.topbarNavStoreId) ||
        Boolean(pm?.topbarNavStoreName) ||
        Boolean(item.valueStateName);
      if (hasDynamicNav) {
        fieldName = pm?.topbarNavBinding || pm?.valueBinding || item.valueStateName;
        storeId = pm?.topbarNavStoreId || pm?.valueStoreId;
        storeName = pm?.topbarNavStoreName || pm?.valueStoreName || item.valueStoreName;
      }
      break;
    }
    case "card":
      fieldName = pm?.cardValueBinding || pm?.valueBinding || item.valueStateName;
      storeId = pm?.valueStoreId;
      storeName = pm?.valueStoreName || item.valueStoreName;
      break;
    default:
      fieldName = item.valueStateName || pm?.valueBinding;
      storeId = pm?.valueStoreId;
      storeName = item.valueStoreName || pm?.valueStoreName;
      break;
  }

  const trimmedName = fieldName?.trim();
  if (!trimmedName) return null;

  const stateObjs = section?.stateObjects || [];
  const backingState = stateObjs.find(
    (st) =>
      (item.valueStateId && st.id === item.valueStateId) ||
      st.name === trimmedName,
  );
  if (
    backingState &&
    (backingState.sourceType === "hook" || Boolean(backingState.hookId)) &&
    !storeId &&
    !storeName
  ) {
    return null;
  }

  const resolvedStoreId =
    storeId || backingState?.storeId || backingState?.storeNodeId;
  const resolvedStoreName = storeName || backingState?.storeName;
  const resolvedFieldId = backingState?.fieldId || backingState?.storeFieldId;

  if (resolvedStoreId?.startsWith("local:")) {
    return null;
  }
  if (item.valueSourceType === "local" && !resolvedStoreId && !resolvedStoreName) {
    return null;
  }
  if (
    !resolvedStoreId &&
    !resolvedStoreName &&
    item.valueSourceType !== "store" &&
    pm?.valueMode !== "store_var"
  ) {
    return null;
  }

  return {
    fieldName: trimmedName,
    ...(resolvedStoreId ? { storeId: resolvedStoreId } : {}),
    ...(resolvedStoreName ? { storeName: resolvedStoreName } : {}),
    ...(resolvedFieldId ? { fieldId: resolvedFieldId } : {}),
  };
}

/**
 * Resolves a component/element's value binding to an actual `StateStoreNode` and `GlobalStoreField`.
 */
export function resolveComponentValueStoreMapping<N extends StoreNodeLike>(params: {
  item: ComponentOrElementLike;
  componentType: ComponentBindingType | string;
  section?: Pick<PageSection, "stateObjects">;
  storeNodes: readonly N[];
}): ResolvedComponentStoreMapping | null {
  const { item, componentType, section, storeNodes } = params;
  const ref = extractComponentValueStoreRef(item, componentType, section);
  if (!ref) return null;

  const stores = storeNodes.filter((n) => n.type === "state_store");
  let matchedStore: N | undefined;

  if (ref.storeId) {
    matchedStore = stores.find((n) => n.id === ref.storeId);
  }
  if (!matchedStore && ref.storeName) {
    const targetName = ref.storeName.trim().toLowerCase();
    matchedStore =
      stores.find(
        (n) => (n.data?.storeName || n.data?.label) === ref.storeName,
      ) ||
      stores.find(
        (n) =>
          (n.data?.storeName || n.data?.label || "").trim().toLowerCase() ===
          targetName,
      );
  }
  if (!matchedStore && !ref.storeId && !ref.storeName) {
    matchedStore = stores.find((n) =>
      (n.data?.fields || []).some(
        (f) =>
          (ref.fieldId && f.id === ref.fieldId) ||
          f.name === ref.fieldName,
      ),
    );
  }

  if (!matchedStore) return null;

  const fields = matchedStore.data?.fields || [];
  const matchedField =
    (ref.fieldId ? fields.find((f) => f.id === ref.fieldId) : undefined) ||
    fields.find((f) => f.name === ref.fieldName) ||
    fields.find((f) => f.name.trim() === ref.fieldName);

  if (!matchedField) return null;

  const resolvedStoreName =
    matchedStore.data?.storeName ||
    matchedStore.data?.label ||
    ref.storeName ||
    "Store";

  return {
    storeNodeId: matchedStore.id,
    storeName: resolvedStoreName,
    field: matchedField,
  };
}

/**
 * Builds the value-mapping patch when wiring a `StateStoreNode` field directly to a UI component/element.
 */
export function buildStoreFieldComponentPatch(params: {
  existing: ComponentOrElementLike;
  componentType: ComponentBindingType | string;
  storeNodeId: string;
  storeName: string;
  field: Pick<GlobalStoreField, "id" | "name">;
  valueStateId?: string;
}): {
  valueStateName: string;
  valueStateId?: string;
  valueSourceType: "store";
  valueStoreName: string;
  propMappings: ComponentPropMappings;
} {
  const { existing, componentType, storeNodeId, storeName, field, valueStateId } = params;
  const basePm: ComponentPropMappings = {
    ...(existing.propMappings || {}),
    valueBinding: field.name,
    valueStoreId: storeNodeId,
    valueStoreName: storeName,
    valueMode: "store_var",
  };

  if (componentType === "switch" || componentType === "checkbox") {
    basePm.checkedBinding = field.name;
    basePm.checkedStoreId = storeNodeId;
    basePm.checkedStoreName = storeName;
  } else if (componentType === "progress") {
    basePm.progressValueBinding = field.name;
    basePm.progressValueStoreId = storeNodeId;
    basePm.progressValueStoreName = storeName;
  } else if (componentType === "card") {
    basePm.cardValueBinding = field.name;
  } else if (componentType === "chat") {
    basePm.chatMessagesBinding = field.name;
    basePm.chatMessagesStoreId = storeNodeId;
    basePm.chatMessagesStoreName = storeName;
  } else if (componentType === "sidebar") {
    basePm.sidebarNavMode = "dynamic";
    basePm.sidebarNavBinding = field.name;
    basePm.sidebarNavStoreId = storeNodeId;
    basePm.sidebarNavStoreName = storeName;
  } else if (componentType === "topbar") {
    basePm.topbarNavMode = "dynamic";
    basePm.topbarNavBinding = field.name;
    basePm.topbarNavStoreId = storeNodeId;
    basePm.topbarNavStoreName = storeName;
  }

  return {
    valueStateName: field.name,
    ...(valueStateId ? { valueStateId } : existing.valueStateId ? { valueStateId: existing.valueStateId } : {}),
    valueSourceType: "store",
    valueStoreName: storeName,
    propMappings: basePm,
  };
}

/**
 * Clears the StateStore value binding from a UI component or element when its edge is deleted.
 */
export function clearStoreFieldFromComponentBinding<
  T extends ComponentOrElementLike,
>(item: T, targetStoreId?: string): T {
  const pm = item.propMappings ? { ...item.propMappings } : undefined;
  if (pm) {
    const matchesStore = (sid?: string) => !targetStoreId || !sid || sid === targetStoreId;
    if (matchesStore(pm.valueStoreId)) {
      delete pm.valueBinding;
      delete pm.valueStoreId;
      delete pm.valueStoreName;
      if (pm.valueMode === "store_var") delete pm.valueMode;
    }
    if (matchesStore(pm.checkedStoreId)) {
      delete pm.checkedBinding;
      delete pm.checkedStoreId;
      delete pm.checkedStoreName;
    }
    if (matchesStore(pm.progressValueStoreId)) {
      delete pm.progressValueBinding;
      delete pm.progressValueStoreId;
      delete pm.progressValueStoreName;
    }
    delete pm.cardValueBinding;
    if (matchesStore(pm.chatMessagesStoreId)) {
      delete pm.chatMessagesBinding;
      delete pm.chatMessagesStoreId;
      delete pm.chatMessagesStoreName;
    }
    if (matchesStore(pm.sidebarNavStoreId)) {
      delete pm.sidebarNavBinding;
      delete pm.sidebarNavStoreId;
      delete pm.sidebarNavStoreName;
      if (pm.sidebarNavMode === "dynamic") pm.sidebarNavMode = "static";
    }
    if (matchesStore(pm.topbarNavStoreId)) {
      delete pm.topbarNavBinding;
      delete pm.topbarNavStoreId;
      delete pm.topbarNavStoreName;
      if (pm.topbarNavMode === "dynamic") pm.topbarNavMode = "static";
    }
  }

  const next: T = { ...item };
  delete next.valueStateName;
  delete next.valueStateId;
  delete next.valueSourceType;
  delete next.valueStoreName;
  if (pm && Object.keys(pm).length > 0) {
    next.propMappings = pm;
  } else {
    delete next.propMappings;
  }
  return next;
}
