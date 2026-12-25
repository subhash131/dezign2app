import {
  STATIC_PROP_MAPPING_NORMALIZERS,
  type ComponentPropMappings,
  type PageSection,
  type PrimitivePropDescriptor,
  type StudioBindingSource,
  type StudioComponentNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import type { StateStoreInfo } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-state-config/prop-mappings/types";
import type { StudioDataAndFunctionCatalog } from "../studioCatalog";
import type { StateOptionItem } from "./types";

function buildLabelPropPatch(
  selectedNode: StudioComponentNode,
  next: StudioBindingSource | undefined,
): Partial<StudioComponentNode> {
  if (next?.kind === "static") {
    const val = String(next.value ?? "");
    return {
      label: val,
      name: val || selectedNode.name,
      propMappings: {
        ...(selectedNode.propMappings || {}),
        labelBinding: val,
        labelMode: "inline",
        labelStoreId: undefined,
        labelStoreName: undefined,
      },
    };
  }
  if (next?.kind === "state") {
    return {
      propMappings: {
        ...(selectedNode.propMappings || {}),
        labelBinding: next.stateName,
        labelMode: "store_var",
        labelStoreName: next.storeName,
      },
    };
  }
  if (next?.kind === "expression") {
    return {
      propMappings: {
        ...(selectedNode.propMappings || {}),
        labelBinding: next.expr,
        labelMode: "expression",
        labelStoreId: undefined,
        labelStoreName: undefined,
      },
    };
  }
  return {
    propMappings: {
      ...(selectedNode.propMappings || {}),
      labelBinding: undefined,
      labelMode: undefined,
      labelStoreId: undefined,
      labelStoreName: undefined,
    },
  };
}

function buildBooleanGuardPatch(
  selectedNode: StudioComponentNode,
  key: "disabled" | "loading",
  next: StudioBindingSource | undefined,
): Partial<StudioComponentNode> {
  const curExtra = { ...(selectedNode.propMappings?.extraProps || {}) };
  if (next?.kind === "state" && next.stateName) {
    curExtra[key] = {
      mode: "store_var",
      value: next.stateName,
      storeName: next.storeName,
      valueType: "boolean",
    };
  } else if (next?.kind === "expression" && next.expr) {
    curExtra[key] = {
      mode: "expression",
      value: next.expr,
      valueType: "boolean",
    };
  } else if (next?.kind === "static" && next.value) {
    curExtra[key] = {
      mode: "inline",
      value: "true",
      valueType: "boolean",
    };
  } else {
    delete curExtra[key];
  }

  if (key === "disabled") {
    return {
      disabledStateName: next?.kind === "state" ? next.stateName : undefined,
      disabledStoreName: next?.kind === "state" ? next.storeName : undefined,
      propMappings: {
        ...(selectedNode.propMappings || {}),
        disabled: next?.kind === "static" ? Boolean(next.value) : undefined,
        extraProps: curExtra,
      },
    };
  }

  return {
    loadingStateName: next?.kind === "state" ? next.stateName : undefined,
    loadingStoreName: next?.kind === "state" ? next.storeName : undefined,
    propMappings: {
      ...(selectedNode.propMappings || {}),
      extraProps: curExtra,
    },
  };
}

/**
 * Builds the `StudioComponentNode` patch when a single schema property binding changes,
 * keeping legacy flat fields and `propMappings` synchronized for backward compatibility.
 */
export function buildPropBindingPatch(
  selectedNode: StudioComponentNode,
  desc: PrimitivePropDescriptor,
  next: StudioBindingSource | undefined,
): Partial<StudioComponentNode> {
  const nextBindings = { ...(selectedNode.bindings || {}) };
  if (next) nextBindings[desc.key] = next;
  else delete nextBindings[desc.key];

  const patch: Partial<StudioComponentNode> = {
    bindings: nextBindings,
  };

  if (desc.key === "label") {
    return { ...patch, ...buildLabelPropPatch(selectedNode, next) };
  }

  if (desc.key === "disabled" || desc.key === "loading") {
    return { ...patch, ...buildBooleanGuardPatch(selectedNode, desc.key, next) };
  }

  if (desc.twoWay || desc.key === "rows" || desc.key === "messages") {
    if (next?.kind === "state") {
      patch.valueStateName = next.stateName || undefined;
      patch.valueStoreName = next.storeName;
      patch.valueSourceType = next.sourceType || "local";
    } else {
      patch.valueStateName = undefined;
      patch.valueStoreName = undefined;
    }
    return patch;
  }

  if (next?.kind !== "static") {
    return patch;
  }

  if (desc.key === "href") {
    patch.href = String(next.value ?? "");
  } else if (desc.key === "src") {
    patch.src = String(next.value ?? "");
  } else if (desc.key === "alt") {
    patch.alt = String(next.value ?? "");
  } else if (desc.key === "placeholder") {
    const val = String(next.value ?? "");
    patch.placeholder = val;
    patch.propMappings = { ...(selectedNode.propMappings || {}), placeholder: val };
  } else if (desc.key === "variant") {
    const nextVar = String(next.value ?? "default");
    patch.variant = nextVar;
    if (selectedNode.propMappings?.extraProps?.variant) {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        extraProps: {
          ...(selectedNode.propMappings.extraProps || {}),
          variant: { mode: "inline", value: nextVar, valueType: "string" },
        },
      };
    }
  } else if (desc.key === "value" && !desc.twoWay) {
    patch.propMappings = {
      ...(selectedNode.propMappings || {}),
      value: String(next.value ?? ""),
    };
  } else {
    const normalizer = STATIC_PROP_MAPPING_NORMALIZERS[desc.key];
    if (normalizer) {
      patch.propMappings = {
        ...(selectedNode.propMappings || {}),
        [desc.key]: normalizer(next.value),
      };
    }
  }

  return patch;
}

/**
 * Synchronizes `AdditionalPropsMappingSection` changes (`extraProps.disabled`,
 * `extraProps.loading`, `extraProps.variant`) into Studio bindings and flat fields.
 */
export function buildExtraPropsBindingPatch(
  selectedNode: StudioComponentNode,
  stateStores: StateStoreInfo[],
  changes: Partial<ComponentPropMappings>,
): Partial<StudioComponentNode> {
  const updatedProps: ComponentPropMappings = {
    ...(selectedNode.propMappings || {}),
    ...changes,
  };
  const nextBindings = { ...(selectedNode.bindings || {}) };
  const patch: Partial<StudioComponentNode> = {
    propMappings: updatedProps,
    bindings: nextBindings,
  };

  if (!("extraProps" in changes)) {
    return patch;
  }

  const extra = changes.extraProps || {};
  const disProp = extra.disabled;
  if (disProp) {
    if (disProp.mode === "store_var" && disProp.value) {
      const isDisHook = stateStores.some(
        (s) =>
          s.sourceKind === "hook" &&
          (s.id === disProp.storeId || s.name === disProp.storeName),
      );
      patch.disabledStateName = disProp.value;
      patch.disabledStoreName = isDisHook ? undefined : disProp.storeName;
      updatedProps.disabledMode = "state_binding";
      updatedProps.disabledBinding = disProp.value;
      updatedProps.disabledStoreId = disProp.storeId;
      updatedProps.disabledStoreName = disProp.storeName;
      updatedProps.disabledInverted = Boolean(disProp.inverted);
      updatedProps.disabled = false;
      nextBindings.disabled = {
        kind: "state",
        stateName: disProp.value,
        ...(patch.disabledStoreName ? { storeName: patch.disabledStoreName } : {}),
        sourceType: patch.disabledStoreName ? "store" : "local",
      };
    } else if (disProp.mode === "expression") {
      patch.disabledStateName = undefined;
      patch.disabledStoreName = undefined;
      updatedProps.disabledMode = "expression";
      updatedProps.disabledExpression = disProp.value;
      updatedProps.disabledBinding = undefined;
      updatedProps.disabledStoreId = undefined;
      updatedProps.disabledStoreName = undefined;
      updatedProps.disabledInverted = false;
      updatedProps.disabled = false;
      nextBindings.disabled = { kind: "expression", expr: disProp.value };
    } else {
      patch.disabledStateName = undefined;
      patch.disabledStoreName = undefined;
      updatedProps.disabledMode = "static";
      updatedProps.disabled = disProp.value === "true";
      updatedProps.disabledBinding = undefined;
      updatedProps.disabledExpression = undefined;
      updatedProps.disabledStoreId = undefined;
      updatedProps.disabledStoreName = undefined;
      updatedProps.disabledInverted = false;
      nextBindings.disabled = { kind: "static", value: disProp.value === "true" };
    }
  } else {
    patch.disabledStateName = undefined;
    patch.disabledStoreName = undefined;
    updatedProps.disabled = false;
    updatedProps.disabledMode = undefined;
    updatedProps.disabledBinding = undefined;
    updatedProps.disabledExpression = undefined;
    updatedProps.disabledStoreId = undefined;
    updatedProps.disabledStoreName = undefined;
    updatedProps.disabledInverted = false;
    delete nextBindings.disabled;
  }

  const loadProp = extra.loading;
  if (loadProp && loadProp.mode === "store_var" && loadProp.value) {
    const isLoadHook = stateStores.some(
      (s) =>
        s.sourceKind === "hook" &&
        (s.id === loadProp.storeId || s.name === loadProp.storeName),
    );
    patch.loadingStateName = loadProp.value;
    patch.loadingStoreName = isLoadHook ? undefined : loadProp.storeName;
    nextBindings.loading = {
      kind: "state",
      stateName: loadProp.value,
      ...(patch.loadingStoreName ? { storeName: patch.loadingStoreName } : {}),
      sourceType: patch.loadingStoreName ? "store" : "local",
    };
  } else if (loadProp && loadProp.mode === "expression") {
    patch.loadingStateName = undefined;
    patch.loadingStoreName = undefined;
    nextBindings.loading = { kind: "expression", expr: loadProp.value };
  } else if (loadProp && loadProp.mode === "inline") {
    patch.loadingStateName = undefined;
    patch.loadingStoreName = undefined;
    nextBindings.loading = { kind: "static", value: loadProp.value !== "false" };
  } else {
    patch.loadingStateName = undefined;
    patch.loadingStoreName = undefined;
    delete nextBindings.loading;
  }

  const variantProp = extra.variant;
  if (variantProp && variantProp.mode === "inline" && variantProp.value) {
    patch.variant = variantProp.value;
  }

  return patch;
}

export function buildStateStoreInfos(
  canvasStoreNodes: readonly BackendNode[],
  canvasHookNodes: readonly BackendNode[],
  scopedSections: readonly PageSection[],
): StateStoreInfo[] {
  const list: StateStoreInfo[] = [];

  canvasStoreNodes.forEach((n) => {
    const sName = n.data?.storeName || n.data?.label || "Store";
    list.push({
      id: n.id,
      name: sName,
      scope: n.data?.scope,
      sourceKind: "store",
      fields: (n.data?.fields || []).map(
        (f: { id: string; name: string; type?: string }) => ({
          id: f.id,
          name: f.name,
          type: f.type,
        }),
      ),
    });
  });

  scopedSections.forEach((sec) => {
    const localStates = Array.isArray(sec.states) ? sec.states : [];
    if (localStates.length > 0) {
      list.push({
        id: `local:states:${sec.id}`,
        name: `${sec.name || "Section"} Local State`,
        scope: "section",
        sourceKind: "store",
        fields: localStates.map((st) => ({
          id: st.id,
          name: st.name,
          type: st.type,
        })),
      });
    }

    const localHooks = Array.isArray(sec.localHooks) ? sec.localHooks : [];
    if (localHooks.length > 0) {
      list.push({
        id: `local:section:${sec.id}`,
        name: `${sec.name || "Section"} Hooks`,
        scope: "section",
        sourceKind: "hook",
        fields: localHooks.map((h) => ({
          id: h.id,
          name: h.name,
          type: h.valueType || h.hookType,
        })),
      });
    }
  });

  canvasHookNodes.forEach((hn) => {
    const reactHooks = Array.isArray(hn.data?.reactHooks) ? hn.data.reactHooks : [];
    if (reactHooks.length === 0) return;
    list.push({
      id: hn.id,
      name: hn.data?.label || "Hooks",
      scope: hn.data?.scope === "app" ? "app" : "zone",
      sourceKind: "hook",
      fields: reactHooks.map(
        (h: { id: string; name: string; valueType?: string; hookType?: string }) => ({
          id: h.id,
          name: h.name,
          type: h.valueType || h.hookType,
        }),
      ),
    });
  });

  return list;
}

export function buildStateOptions(
  catalog: StudioDataAndFunctionCatalog | undefined,
  scopedSections: readonly PageSection[],
): StateOptionItem[] {
  if (catalog) {
    return catalog.dataOptions.map((opt) => ({
      id: opt.id,
      name: opt.stateName,
      label: opt.label,
      group: opt.group,
      storeName: opt.storeName,
      sourceType: opt.sourceType,
      alreadySubscribed: opt.alreadySubscribed,
      catalogOption: opt,
    }));
  }

  const allStates = scopedSections.flatMap((s) => s.states || []);
  const allStateObjects = scopedSections.flatMap((s) => s.stateObjects || []);
  const allLocalHooks = scopedSections.flatMap((s) =>
    (s.localHooks || []).map((h) => ({ hook: h, sectionName: s.name || "Section" })),
  );
  const allHookRefs = scopedSections.flatMap((s) =>
    (s.hookRefs || []).map((r) => ({ ref: r, sectionName: s.name || "Section" })),
  );

  return Array.from(
    new Map<string, StateOptionItem>([
      ...allStates
        .filter((st) => st.name.trim() !== "")
        .map(
          (st) =>
            [
              st.name,
              { name: st.name, label: `${st.name} (local)`, sourceType: "local" as const },
            ] as const,
        ),
      ...allLocalHooks
        .filter(({ hook }) => hook.name.trim() !== "")
        .map(
          ({ hook, sectionName }) =>
            [
              hook.name,
              {
                name: hook.name,
                label: `${hook.name} (section hook · ${sectionName})`,
                sourceType: "local" as const,
              },
            ] as const,
        ),
      ...allHookRefs
        .filter(({ ref }) => Boolean(ref.hookName?.trim()))
        .map(({ ref }) => {
          const name = ref.hookName!.trim();
          const scopeLabel = ref.hookScope ? `${ref.hookScope} hook` : "hook";
          return [
            name,
            {
              name,
              label: `${name} (${scopeLabel})`,
              sourceType: "local" as const,
            },
          ] as const;
        }),
      ...allStateObjects
        .filter((st) => st.name.trim() !== "")
        .map((st) => {
          const isHook = st.sourceType === "hook" || Boolean(st.hookId);
          const sourceLabel = isHook
            ? `${st.hookScope ? `${st.hookScope} hook` : "hook"}${st.hookName ? ` · ${st.hookName}` : ""}`
            : st.storeName || "store";
          return [
            st.name,
            {
              name: st.name,
              label: `${st.name} (${sourceLabel})`,
              storeName: isHook ? undefined : st.storeName,
              sourceType: !isHook && st.storeName ? ("store" as const) : ("local" as const),
            },
          ] as const;
        }),
    ]).values(),
  );
}
