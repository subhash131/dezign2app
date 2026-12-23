import { PageSection, ComponentPropMappings } from "@workspace/canvas/types";
import { toEnvVarName, toServiceBaseUrlEnvName } from "@/lib/compiler/utils";
import { EventComponentMeta } from "./eventGenerators";
import { collectHookCallCallbacks } from "./event-generators/hookCallStepResolver";
import { resolveSidebarItemHref } from "./layoutGenerators";
import {
  formatExtraPropValue,
  buildMergedClassNameAttr,
  buildExtraPropsAttrString,
  injectExtraPropsIntoRootTag,
  injectExtraPropsIntoSubTag,
} from "./extraPropsHelper";
import { createEventTimingEmitter, resolveEventTiming } from "./eventTiming";

const getHookCtxProp = (actionSteps?: Parameters<typeof collectHookCallCallbacks>[0]): string => {
  const keys = collectHookCallCallbacks(actionSteps).map((c) => c.key);
  return keys.length > 0 ? `, hooks: { ${keys.join(", ")} }` : "";
};

const getHookJsxAttr = (actionSteps?: Parameters<typeof collectHookCallCallbacks>[0]): string => {
  const keys = collectHookCallCallbacks(actionSteps).map((c) => c.key);
  return keys.length > 0 ? ` hooks={{ ${keys.join(", ")} }}` : "";
};

export interface SectionUnmountHook {
  handlerName: string;
  importPath: string;
  needsRouter?: boolean;
  needsParams?: boolean;
  needsSearchParams?: boolean;
  hookCallbackKeys?: string[];
}

export interface SectionHookInjection {
  importStatements?: string[];
  declarationLines?: string[];
  helperLines?: string[];
  reactImports?: string[];
  reactDomImports?: string[];
  requiresClient?: boolean;
  /** When section.separateUiAndCode is true, points to generated use<Section>Controller.ts */
  controllerHook?: {
    symbolName: string;
    importPath: string;
  };
}

export interface SectionUnmountOptions {
  unmountHooks?: SectionUnmountHook[];
  unmountInlineStatements?: string[];
  hookInjection?: SectionHookInjection;
}

export interface SectionMeta {
  id: string;
  name: string;
  folderName: string;
  componentName: string;
  renderMode?: "server" | "client";
  loadStrategy?: "eager" | "dynamic" | "dynamic-no-ssr";
  actions?: EventComponentMeta[];
  hasSidebar?: boolean;
  hasChat?: boolean;
  hasComponentBindings?: boolean;
  hasAuthActions?: boolean;
}

const CLIENT_ONLY_PACKAGES = new Set([
  "framer-motion",
  "canvas-confetti",
  "@tanstack/react-query",
  "@tanstack/react-table",
  "zustand",
]);

function resolveLibraryImports(libraries?: string[]): {
  libraryImports: string;
  requiresClient: boolean;
} {
  if (!libraries || libraries.length === 0) {
    return { libraryImports: "", requiresClient: false };
  }

  let requiresClient = false;
  const statements: string[] = [];

  for (const lib of libraries) {
    const clean = lib.trim();
    if (!clean) continue;
    if (CLIENT_ONLY_PACKAGES.has(clean)) {
      requiresClient = true;
    }
    const safeIdentifier = clean
      .replace(/^@/, "")
      .replace(/[^a-zA-Z0-9]/g, "_")
      .replace(/^_+/, "");
    statements.push(`import * as ${safeIdentifier} from "${clean}";`);
  }

  return {
    libraryImports: statements.length > 0 ? `${statements.join("\n")}\n` : "",
    requiresClient,
  };
}

function mapStateTypeToTs(type: string): string {
  switch (type) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return "unknown[]";
    case "object":
      return "Record<string, unknown>";
    default:
      return "unknown";
  }
}

function formatStateDefaultValue(type: string, defVal: unknown): string {
  if (defVal !== undefined && defVal !== null) {
    if (typeof defVal === "string") return JSON.stringify(defVal);
    if (typeof defVal === "number" || typeof defVal === "boolean") return String(defVal);
    try {
      return JSON.stringify(defVal);
    } catch {
      // fallback
    }
  }
  switch (type) {
    case "string":
      return '""';
    case "number":
      return "0";
    case "boolean":
      return "false";
    case "array":
      return "[]";
    case "object":
      return "{}";
    default:
      return "null";
  }
}

function toCamelCase(str: string): string {
  const clean = str.trim();
  if (!clean) return "state";
  if (/[\s\-_]/.test(clean)) {
    const words = clean.split(/[\s\-_]+/);
    return words[0]!.toLowerCase() + words.slice(1).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("");
  }
  return clean.charAt(0).toLowerCase() + clean.slice(1);
}

function toPascalCase(str: string): string {
  const camel = toCamelCase(str);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

function resolveDisabledAttr(props?: {
  disabled?: boolean;
  disabledMode?: "static" | "state_binding" | "expression";
  disabledBinding?: string;
  disabledInverted?: boolean;
  disabledExpression?: string;
}): string {
  if (!props) return "";
  if (props.disabledMode === "expression" && props.disabledExpression?.trim()) {
    return ` disabled={Boolean(${props.disabledExpression.trim()})}`;
  }
  if (props.disabledMode === "state_binding" && props.disabledBinding?.trim()) {
    const rawBinding = props.disabledBinding.trim();
    const isInverted = Boolean(props.disabledInverted || rawBinding.startsWith("!"));
    const cleanVar = toCamelCase(rawBinding.replace(/^!/, ""));
    return isInverted ? ` disabled={!${cleanVar}}` : ` disabled={Boolean(${cleanVar})}`;
  }
  return props.disabled ? " disabled" : "";
}

function resolveReadOnlyAttr(props?: {
  readOnly?: boolean;
  readOnlyMode?: "static" | "state_binding" | "expression";
  readOnlyBinding?: string;
  readOnlyInverted?: boolean;
  readOnlyExpression?: string;
}): string {
  if (!props) return "";
  if (props.readOnlyMode === "expression" && props.readOnlyExpression?.trim()) {
    return ` readOnly={Boolean(${props.readOnlyExpression.trim()})}`;
  }
  if (props.readOnlyMode === "state_binding" && props.readOnlyBinding?.trim()) {
    const rawBinding = props.readOnlyBinding.trim();
    const isInverted = Boolean(props.readOnlyInverted || rawBinding.startsWith("!"));
    const cleanVar = toCamelCase(rawBinding.replace(/^!/, ""));
    return isInverted ? ` readOnly={!${cleanVar}}` : ` readOnly={Boolean(${cleanVar})}`;
  }
  return props.readOnly ? " readOnly" : "";
}

function resolveActionTriggerUrl(
  actUrl: string,
  actName?: string,
  actions: EventComponentMeta[] = [],
): string {
  if (!actUrl || !actUrl.includes("://")) {
    return `"${actUrl || ""}"`;
  }
  const meta = actions.find(
    (a) => a.eventName === actName || a.componentName === actName,
  );
  const serviceName = meta?.serviceName;
  const cleanServiceName = serviceName?.trim();
  const { envVarName, publicEnvVarName } = toServiceBaseUrlEnvName(cleanServiceName || "SERVICE");
  const rawPrefix = toEnvVarName(cleanServiceName || "SERVICE");
  const legacyPublicName = `NEXT_PUBLIC_${rawPrefix}_BASE_URL`;
  const match = actUrl.match(/^([a-zA-Z]+:\/\/[^/]+)(.*)$/);
  if (!match) return `"${actUrl}"`;
  const origin = match[1] || "";
  const rest = match[2] || "";
  return `\`\${(process.env.${publicEnvVarName} || process.env.${legacyPublicName} || process.env.${envVarName} || "${origin}").replace(/\\/$/, "")}${rest}\``;
}

export function generateSectionComponent(
  section: PageSection,
  sectionCompName: string,
  eventComponents: EventComponentMeta[],
  sectionUnmountOptions?: SectionUnmountOptions,
): string {
  const sectionUnmountHooks = sectionUnmountOptions?.unmountHooks || [];
  const sectionUnmountStatements = sectionUnmountOptions?.unmountInlineStatements || [];
  const hookInjection = sectionUnmountOptions?.hookInjection;
  const hasSectionUnmount =
    sectionUnmountHooks.length > 0 || sectionUnmountStatements.length > 0;
  const { libraryImports, requiresClient: libRequiresClient } = resolveLibraryImports(section.libraries);
  const hasStates = Array.isArray(section.states) && section.states.length > 0;
  const hasStateObjects = Array.isArray(section.stateObjects) && section.stateObjects.length > 0;
  const renderedStateObjects = (section.stateObjects || []).filter(
    (st) => st.renderConfig?.enabled !== false,
  );
  const hasRenderedStateObjects = renderedStateObjects.length > 0;
  const hasComponentBindings = Array.isArray(section.componentBindings) && section.componentBindings.length > 0;

  // Track bound action IDs and names to suppress duplicate default action buttons
  const boundActionIds = new Set<string>();
  const boundActionNames = new Set<string>();
  if (hasComponentBindings) {
    (section.componentBindings || []).forEach((comp) => {
      if (comp.actionId) boundActionIds.add(comp.actionId);
      if (comp.actionName) boundActionNames.add(comp.actionName.trim().toLowerCase());
      comp.propMappings?.sidebarStaticItems?.forEach((sItem) => {
        if (sItem.actionId) boundActionIds.add(sItem.actionId);
        if (sItem.actionName) boundActionNames.add(sItem.actionName.trim().toLowerCase());
      });
      comp.propMappings?.sidebarGroups?.forEach((grp) => {
        grp.items?.forEach((sItem) => {
          if (sItem.actionId) boundActionIds.add(sItem.actionId);
          if (sItem.actionName) boundActionNames.add(sItem.actionName.trim().toLowerCase());
        });
      });
      if (comp.elements) {
        comp.elements.forEach((el) => {
          if (el.actionId) boundActionIds.add(el.actionId);
          if (el.actionName) boundActionNames.add(el.actionName.trim().toLowerCase());
        });
      }
    });
  }

  const findMatchingEventComponent = (
    actionId?: string,
    actionName?: string,
  ): EventComponentMeta | undefined => {
    if (!actionId && !actionName) return undefined;
    const cleanName = actionName?.trim().toLowerCase();
    return eventComponents.find((c) => {
      if (actionId && (c.eventItem?.id === actionId || c.componentName === actionId)) return true;
      if (cleanName) {
        if (c.eventName.trim().toLowerCase() === cleanName) return true;
        if (c.componentName.toLowerCase() === cleanName) return true;
        if (c.componentName.replace(/Action$/i, "").toLowerCase() === cleanName) return true;
      }
      return false;
    });
  };

  const usedHandleActionComponents = new Set<string>();
  const timingEmitter = createEventTimingEmitter();

  const isActionBound = (c: EventComponentMeta) => {
    if (c.eventItem?.scope === "item") return true;
    if (c.eventItem?.id && boundActionIds.has(c.eventItem.id)) return true;
    if (boundActionNames.has(c.eventName.trim().toLowerCase())) return true;
    const baseName = c.componentName.replace(/Action$/i, "").trim().toLowerCase();
    if (boundActionNames.has(baseName)) return true;
    return false;
  };

  const unmappedEventComponents = hasComponentBindings
    ? eventComponents.filter((c) => !isActionBound(c))
    : eventComponents;
  const hasUnmappedActions = unmappedEventComponents.length > 0;

  // Track bound state variable names and IDs to suppress duplicate debug state badges/cards
  const boundStateIds = new Set<string>();
  const boundStateVarNames = new Set<string>();
  if (hasComponentBindings) {
    (section.componentBindings || []).forEach((comp) => {
      if (comp.valueStateId) boundStateIds.add(comp.valueStateId);
      if (comp.valueStateName) boundStateVarNames.add(toCamelCase(comp.valueStateName));
      if (comp.disabledStateName) boundStateVarNames.add(toCamelCase(comp.disabledStateName));
      if (comp.loadingStateName) boundStateVarNames.add(toCamelCase(comp.loadingStateName));
      if (comp.propMappings?.sidebarNavBinding) boundStateVarNames.add(toCamelCase(comp.propMappings.sidebarNavBinding));
      if (comp.propMappings?.sidebarGroups) {
        comp.propMappings.sidebarGroups.forEach((grp) => {
          if (grp.mode === "dynamic" && grp.navBinding) {
            boundStateVarNames.add(toCamelCase(grp.navBinding));
          }
        });
      }
      if (comp.propMappings?.topbarNavBinding) boundStateVarNames.add(toCamelCase(comp.propMappings.topbarNavBinding));
      if (comp.propMappings?.valueBinding) boundStateVarNames.add(toCamelCase(comp.propMappings.valueBinding));
      if (comp.elements) {
        comp.elements.forEach((el) => {
          if (el.valueStateId) boundStateIds.add(el.valueStateId);
          if (el.valueStateName) boundStateVarNames.add(toCamelCase(el.valueStateName));
          if (el.disabledStateName) boundStateVarNames.add(toCamelCase(el.disabledStateName));
          if (el.loadingStateName) boundStateVarNames.add(toCamelCase(el.loadingStateName));
        });
      }
    });
  }

  const isStateBound = (st: { id: string; name: string }) => {
    if (boundStateIds.has(st.id)) return true;
    if (boundStateVarNames.has(toCamelCase(st.name || "state"))) return true;
    return false;
  };

  const unmappedStateObjects = hasComponentBindings
    ? renderedStateObjects.filter((st) => !isStateBound(st))
    : renderedStateObjects;
  const hasUnmappedStateObjects = unmappedStateObjects.length > 0;

  const boundStores = (section.actions || [])
    .flatMap((a) => a.storeActionBindings || (a.storeActionBinding ? [a.storeActionBinding] : []))
    .filter((b): b is NonNullable<typeof b> => Boolean(b && b.storeName));
  const hasStoreBindings = boundStores.length > 0;

  const isClient =
    section.renderMode === "client" ||
    libRequiresClient ||
    hasStates ||
    hasStateObjects ||
    hasStoreBindings ||
    hasComponentBindings ||
    hasSectionUnmount ||
    Boolean(hookInjection?.requiresClient);

  // Only import action components that are actually rendered as unmapped fallbacks
  const actionImports = unmappedEventComponents
    .map((c) => `import { ${c.componentName} } from "./${c.componentName}";`)
    .join("\n");

  // Collect declared React hook variable names and synthetic hook source names
  // so hook-backed bindings are never treated as Zustand stores (avoids bogus
  // `import { use... HooksStore } from "@/lib/stores"` and duplicate useState).
  const hookVarNames = new Set<string>();
  const hookSourceNames = new Set<string>(["section hooks", "app hooks", "zone hooks"]);
  if (section.name) {
    hookSourceNames.add(`${section.name} hooks`.trim().toLowerCase());
  }
  (section.localHooks || []).forEach((h) => {
    if (h.name) hookVarNames.add(toCamelCase(h.name));
    if (h.setterName) hookVarNames.add(toCamelCase(h.setterName));
  });
  (section.hookRefs || []).forEach((r) => {
    if (r.hookName) hookVarNames.add(toCamelCase(r.hookName));
  });
  (section.stateObjects || []).forEach((st) => {
    if (st.sourceType === "hook" || Boolean(st.hookId)) {
      if (st.name) hookVarNames.add(toCamelCase(st.name));
      if (st.hookName) {
        const lower = st.hookName.trim().toLowerCase();
        hookSourceNames.add(lower);
        hookSourceNames.add(`${lower} hooks`);
      }
    }
  });
  const isHookBackedStore = (
    storeName?: string,
    stateName?: string,
    storeId?: string,
  ): boolean => {
    if (storeId && storeId.startsWith("local:section:")) return true;
    if (stateName && hookVarNames.has(toCamelCase(stateName))) return true;
    if (!storeName) return false;
    const trimmed = storeName.trim().toLowerCase();
    if (!trimmed) return false;
    if (hookSourceNames.has(trimmed)) return true;
    if (trimmed.startsWith("local:section:")) return true;
    if (/\s+hooks?$/i.test(trimmed)) return true;
    return false;
  };

  const actionStoreNames = boundStores.map((b) => b.storeName!);
  const stateStoreNames = (section.stateObjects || [])
    .filter((s) => s.sourceType !== "hook" && !s.hookId && !isHookBackedStore(s.storeName, s.name, s.hookNodeId))
    .map((s) => s.storeName)
    .filter((n): n is string => Boolean(n));
  const guardStoreNames = (section.stateObjects || []).flatMap((s) => {
    const pm = s.renderConfig?.propMappings;
    return [
      !isHookBackedStore(pm?.readOnlyStoreName, pm?.readOnlyBinding, pm?.readOnlyStoreId)
        ? pm?.readOnlyStoreName
        : undefined,
      !isHookBackedStore(pm?.disabledStoreName, pm?.disabledBinding, pm?.disabledStoreId)
        ? pm?.disabledStoreName
        : undefined,
    ].filter((n): n is string => Boolean(n));
  });
  const copyStoreNames = (section.stateObjects || []).flatMap((s) => {
    const cfg = s.renderConfig;
    return cfg?.clickAction === "copy_to_clipboard" &&
      cfg.copySourceMode === "store_var" &&
      cfg.copyStoreName &&
      !isHookBackedStore(cfg.copyStoreName, cfg.copyStoreVar)
      ? [cfg.copyStoreName]
      : [];
  });
  const labelStoreNames = (section.stateObjects || []).flatMap((s) => {
    const cfg = s.renderConfig;
    return cfg?.labelMode === "store_var" &&
      cfg.labelStoreName &&
      !isHookBackedStore(cfg.labelStoreName, cfg.labelStoreVar)
      ? [cfg.labelStoreName]
      : [];
  });

  const findStoreNameForState = (stateName?: string, stateId?: string): string | undefined => {
    if (!stateName && !stateId) return undefined;
    const found = (section.stateObjects || []).find(
      (s) => (stateId && s.id === stateId) || (stateName && s.name === stateName),
    );
    if (!found || found.sourceType === "hook" || Boolean(found.hookId)) return undefined;
    return isHookBackedStore(found.storeName, found.name) ? undefined : found.storeName;
  };

  const componentStoreNames = (section.componentBindings || []).flatMap((comp) => {
    const list: string[] = [];
    const valState =
      comp.propMappings?.chatMessagesBinding ||
      comp.propMappings?.sidebarNavBinding ||
      comp.valueStateName;
    const valStore =
      comp.propMappings?.chatMessagesStoreName ||
      comp.propMappings?.sidebarNavStoreName ||
      comp.valueStoreName ||
      findStoreNameForState(comp.valueStateName, comp.valueStateId);
    if (valStore && !isHookBackedStore(valStore, valState, comp.propMappings?.valueStoreId)) {
      list.push(valStore);
    }
    const disStore = comp.disabledStoreName || findStoreNameForState(comp.disabledStateName);
    if (disStore && !isHookBackedStore(disStore, comp.disabledStateName, comp.propMappings?.disabledStoreId)) {
      list.push(disStore);
    }
    const loadStore = comp.loadingStoreName || findStoreNameForState(comp.loadingStateName);
    if (loadStore && !isHookBackedStore(loadStore, comp.loadingStateName)) {
      list.push(loadStore);
    }
    if (comp.propMappings?.labelMode === "store_var" && comp.propMappings?.labelStoreName) {
      if (!isHookBackedStore(comp.propMappings.labelStoreName, comp.propMappings.labelBinding, comp.propMappings.labelStoreId)) {
        list.push(comp.propMappings.labelStoreName);
      }
    }
    Object.values(comp.propMappings?.extraProps || {}).forEach((ep) => {
      if (ep?.mode === "store_var" && ep.storeName && !isHookBackedStore(ep.storeName, ep.value, ep.storeId)) {
        list.push(ep.storeName);
      }
    });

    if (comp.elements) {
      comp.elements.forEach((el) => {
        const elValState =
          el.propMappings?.chatMessagesBinding ||
          comp.propMappings?.chatMessagesBinding ||
          el.valueStateName;
        const elValStore =
          el.propMappings?.chatMessagesStoreName ||
          comp.propMappings?.chatMessagesStoreName ||
          el.valueStoreName ||
          findStoreNameForState(el.valueStateName, el.valueStateId);
        const elValStoreId =
          el.propMappings?.valueStoreId || comp.propMappings?.valueStoreId;
        if (elValStore && !isHookBackedStore(elValStore, elValState, elValStoreId)) {
          list.push(elValStore);
        }
        const elDisStore = el.disabledStoreName || findStoreNameForState(el.disabledStateName);
        if (elDisStore && !isHookBackedStore(elDisStore, el.disabledStateName, el.propMappings?.disabledStoreId)) {
          list.push(elDisStore);
        }
        const elLoadStore = el.loadingStoreName || findStoreNameForState(el.loadingStateName);
        if (elLoadStore && !isHookBackedStore(elLoadStore, el.loadingStateName)) {
          list.push(elLoadStore);
        }
        if (el.propMappings?.labelMode === "store_var" && el.propMappings?.labelStoreName) {
          if (!isHookBackedStore(el.propMappings.labelStoreName, el.propMappings.labelBinding, el.propMappings.labelStoreId)) {
            list.push(el.propMappings.labelStoreName);
          }
        }
        Object.values(el.propMappings?.extraProps || {}).forEach((ep) => {
          if (ep?.mode === "store_var" && ep.storeName && !isHookBackedStore(ep.storeName, ep.value, ep.storeId)) {
            list.push(ep.storeName);
          }
        });
      });
    }
    return list;
  });

  const uniqueStoreNames = Array.from(new Set([
    ...actionStoreNames,
    ...stateStoreNames,
    ...guardStoreNames,
    ...copyStoreNames,
    ...labelStoreNames,
    ...componentStoreNames,
  ]));

  const storeImports = uniqueStoreNames
    .map((sName) => {
      const clean = sName.replace(/Store$/i, "");
      const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
      return `import { ${hookName} } from "@/lib/stores";`;
    })
    .join("\n");

  const actionStoreHookCalls = Array.from(new Set(actionStoreNames)).map((sName) => {
    const clean = sName.replace(/Store$/i, "");
    const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
    return `  const ${toCamelCase(clean)}Store = ${hookName}();`;
  });

  const declaredVars = new Set<string>();
  const declaredSetters = new Set<string>();
  const declaredLocalStateVars = new Set<string>();

  const guardHookCalls: string[] = [];
  (section.stateObjects || []).forEach((st) => {
    const props = st.renderConfig?.propMappings;
    if (props?.disabledMode === "state_binding" && props.disabledBinding) {
      const cleanVar = toCamelCase(props.disabledBinding.replace(/^!/, ""));
      if (
        props.disabledStoreName &&
        !isHookBackedStore(props.disabledStoreName, props.disabledBinding, props.disabledStoreId) &&
        !declaredVars.has(cleanVar)
      ) {
        declaredVars.add(cleanVar);
        const cleanStore = props.disabledStoreName.replace(/Store$/i, "");
        const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
        guardHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${cleanVar});`);
      }
    }
    if (props?.readOnlyMode === "state_binding" && props.readOnlyBinding) {
      const cleanVar = toCamelCase(props.readOnlyBinding.replace(/^!/, ""));
      if (
        props.readOnlyStoreName &&
        !isHookBackedStore(props.readOnlyStoreName, props.readOnlyBinding, props.readOnlyStoreId) &&
        !declaredVars.has(cleanVar)
      ) {
        declaredVars.add(cleanVar);
        const cleanStore = props.readOnlyStoreName.replace(/Store$/i, "");
        const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
        guardHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${cleanVar});`);
      }
    }
    const cfg = st.renderConfig;
    if (
      cfg?.clickAction === "copy_to_clipboard" &&
      cfg.copySourceMode === "store_var" &&
      cfg.copyStoreVar
    ) {
      const cleanVar = toCamelCase(cfg.copyStoreVar);
      const storeName = cfg.copyStoreName || st.storeName;
      if (storeName && !declaredVars.has(cleanVar)) {
        declaredVars.add(cleanVar);
        const cleanStore = storeName.replace(/Store$/i, "");
        const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
        guardHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${cfg.copyStoreVar});`);
      }
    }
    if (
      cfg?.labelMode === "store_var" &&
      cfg.labelStoreVar
    ) {
      const cleanVar = toCamelCase(cfg.labelStoreVar);
      const storeName = cfg.labelStoreName || st.storeName;
      if (storeName && !declaredVars.has(cleanVar)) {
        declaredVars.add(cleanVar);
        const cleanStore = storeName.replace(/Store$/i, "");
        const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
        guardHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${cfg.labelStoreVar});`);
      }
    }
  });

  const debouncedStateObjectSetups: string[] = [];

  const stateObjectHookCalls = (section.stateObjects || []).map((st) => {
    const varName = toCamelCase(st.name || "state");
    const cfg = st.renderConfig;
    const props = cfg?.propMappings;
    const isInteractiveInput =
      cfg?.component === "input" &&
      (props?.readOnly === false ||
        props?.readOnlyMode === "state_binding" ||
        props?.readOnlyMode === "expression" ||
        Boolean(props?.debounceUpdate) ||
        props?.onChangeMode === "two_way" ||
        props?.onChangeMode === "action");

    const setterName = props?.targetSetterName || `set${toPascalCase(st.name || "state")}`;
    const clickStoreAction =
      cfg?.clickAction === "dispatch_store_action" && cfg.targetStoreActionName
        ? cfg.targetStoreActionName
        : undefined;

    // Check if this state is used by an interactive component in componentBindings
    const isBoundToInteractiveComponent = (section.componentBindings || []).some((comp) => {
      const matchComp = (comp.valueStateName && toCamelCase(comp.valueStateName) === varName) || comp.valueStateId === st.id;
      if (matchComp && ["input", "switch", "checkbox", "textarea", "select", "chat"].includes(comp.componentType || "")) return true;
      return (comp.elements || []).some((el) => {
        const matchEl = (el.valueStateName && toCamelCase(el.valueStateName) === varName) || el.valueStateId === st.id;
        return matchEl && ["input", "switch", "checkbox", "textarea", "select"].includes(el.elementType || "");
      });
    });

    const needsSetter = isInteractiveInput || isBoundToInteractiveComponent;

    // Hook-backed state objects are already declared by hookInjection — never emit
    // a bogus Zustand store selector or duplicate useState declaration.
    if (
      st.sourceType === "hook" ||
      Boolean(st.hookId) ||
      isHookBackedStore(st.storeName, st.name, st.hookNodeId)
    ) {
      declaredVars.add(varName);
      if (needsSetter) declaredSetters.add(setterName);
      return "";
    }

    if (st.storeName) {
      const clean = st.storeName.replace(/Store$/i, "");
      const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
      const lines: string[] = [];

      if (!declaredVars.has(varName)) {
        declaredVars.add(varName);
        lines.push(`  const ${varName} = ${hookName}((s) => s.${st.name});`);
      }

      if (needsSetter && !declaredSetters.has(setterName)) {
        declaredSetters.add(setterName);
        lines.push(`  const ${setterName} = ${hookName}((s) => s.${setterName});`);
      }
      if (clickStoreAction && !declaredSetters.has(clickStoreAction)) {
        declaredSetters.add(clickStoreAction);
        lines.push(`  const ${clickStoreAction} = ${hookName}((s) => s.${clickStoreAction});`);
      }
      return lines.join("\n");
    }

    const tsType = mapStateTypeToTs(st.type || "string");
    const defaultVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
    if (!declaredVars.has(varName)) {
      declaredVars.add(varName);
      declaredLocalStateVars.add(varName);
      if (needsSetter && !declaredSetters.has(setterName)) {
        declaredSetters.add(setterName);
        return `  const [${varName}, ${setterName}] = useState<${tsType}>(${defaultVal});`;
      }
      return `  const [${varName}] = useState<${tsType}>(${defaultVal});`;
    }
    return "";
  }).filter(Boolean);

  // Debounced input buffer setups
  (section.stateObjects || []).forEach((st) => {
    const cfg = st.renderConfig;
    const props = cfg?.propMappings;
    if (
      cfg?.component === "input" &&
      (props?.readOnly === false ||
        props?.readOnlyMode === "state_binding" ||
        props?.readOnlyMode === "expression" ||
        Boolean(props?.debounceUpdate) ||
        props?.onChangeMode === "two_way") &&
      Boolean(props?.debounceUpdate)
    ) {
      const varName = toCamelCase(st.name || "state");
      const bufferName = `${varName}Input`;
      const setBufferName = `set${toPascalCase(varName)}Input`;
      const inType = props?.inputType || (st.type === "number" ? "number" : "text");
      const setterName = props?.targetSetterName || `set${toPascalCase(st.name || "state")}`;
      const debounceMs = props?.debounceMs ?? 300;
      const commitCall = inType === "number"
        ? `${setterName}(Number(${bufferName}) || 0);`
        : `${setterName}(${bufferName});`;

      debouncedStateObjectSetups.push(`  const [${bufferName}, ${setBufferName}] = useState<string>(String(${varName} ?? ""));
  useEffect(() => {
    ${setBufferName}(String(${varName} ?? ""));
  }, [${varName}]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (${bufferName} !== String(${varName} ?? "")) {
        ${commitCall}
      }
    }, ${debounceMs});
    return () => clearTimeout(timer);
  }, [${bufferName}]);`);
    }
  });

  const hasDebouncedStateObject = debouncedStateObjectSetups.length > 0;

  const hasActions = eventComponents.length > 0;
  const isNavOnly =
    hasActions &&
    eventComponents.every((c) => c.eventType === "navigateToPage") &&
    !hasStates &&
    !hasStateObjects &&
    !hasStoreBindings &&
    !hasComponentBindings &&
    !hasSectionUnmount;

  // Generate useState statements for section.states
  const stateDeclarations = hasStates
    ? (section.states || [])
        .map((st) => {
          const varName = toCamelCase(st.name || "state");
          const setterName = `set${toPascalCase(st.name || "state")}`;
          declaredVars.add(varName);
          declaredSetters.add(setterName);
          declaredLocalStateVars.add(varName);
          const tsType = mapStateTypeToTs(st.type || "string");
          const defaultVal = formatStateDefaultValue(st.type || "string", st.defaultValue);
          return `  const [${varName}, ${setterName}] = useState<${tsType}>(${defaultVal});`;
        })
        .join("\n")
    : "";

  const debugStateSetup = hasUnmappedStateObjects
    ? `  const showDebugState =
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_STATE?.trim().toLowerCase() === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_UI?.trim().toLowerCase() === "true";`
    : "";

  let needsExtraUseState = false;
  const componentHookCalls: string[] = [];

  const processComponentBindingState = (item: {
    valueStateName?: string;
    valueStateId?: string;
    valueStoreName?: string;
    valueStoreId?: string;
    disabledStateName?: string;
    disabledStoreName?: string;
    disabledStoreId?: string;
    loadingStateName?: string;
    loadingStoreName?: string;
    type?: string;
  }) => {
    // 1. Value state
    if (item.valueStateName) {
      const cleanVar = toCamelCase(item.valueStateName);
      const setterName = `set${toPascalCase(item.valueStateName)}`;
      const isHookVar = isHookBackedStore(
        item.valueStoreName,
        item.valueStateName,
        item.valueStoreId,
      );
      const storeName = isHookVar
        ? undefined
        : item.valueStoreName || findStoreNameForState(item.valueStateName, item.valueStateId);
      const isInteractive = ["input", "switch", "checkbox", "textarea", "select"].includes(item.type || "");

      if (isHookVar) {
        declaredVars.add(cleanVar);
        if (isInteractive) declaredSetters.add(setterName);
      } else if (storeName) {
        const cleanStore = storeName.replace(/Store$/i, "");
        const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
        if (!declaredVars.has(cleanVar)) {
          declaredVars.add(cleanVar);
          componentHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${item.valueStateName});`);
        }
        if (isInteractive && !declaredSetters.has(setterName)) {
          declaredSetters.add(setterName);
          componentHookCalls.push(`  const ${setterName} = ${hookName}((s) => s.${setterName});`);
        }
      } else {
        if (!declaredVars.has(cleanVar)) {
          declaredVars.add(cleanVar);
          declaredLocalStateVars.add(cleanVar);
          needsExtraUseState = true;
          const defaultVal = item.type === "switch" || item.type === "checkbox" ? "false" : '""';
          const tsType = item.type === "switch" || item.type === "checkbox" ? "boolean" : "string";
          if (isInteractive) {
            declaredSetters.add(setterName);
            componentHookCalls.push(`  const [${cleanVar}, ${setterName}] = useState<${tsType}>(${defaultVal});`);
          } else {
            componentHookCalls.push(`  const [${cleanVar}] = useState<${tsType}>(${defaultVal});`);
          }
        }
      }
    }

    // 2. Disabled state
    if (item.disabledStateName) {
      const cleanVar = toCamelCase(item.disabledStateName);
      const isHookDisabled = isHookBackedStore(
        item.disabledStoreName,
        item.disabledStateName,
        item.disabledStoreId,
      );
      const storeName = isHookDisabled
        ? undefined
        : item.disabledStoreName || findStoreNameForState(item.disabledStateName);
      if (isHookDisabled) {
        declaredVars.add(cleanVar);
      } else if (!declaredVars.has(cleanVar)) {
        declaredVars.add(cleanVar);
        if (storeName) {
          const cleanStore = storeName.replace(/Store$/i, "");
          const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
          componentHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${item.disabledStateName});`);
        } else {
          needsExtraUseState = true;
          componentHookCalls.push(`  const [${cleanVar}] = useState<boolean>(false);`);
        }
      }
    }

    // 3. Loading state
    if (item.loadingStateName) {
      const cleanVar = toCamelCase(item.loadingStateName);
      const isHookLoading = isHookBackedStore(
        item.loadingStoreName,
        item.loadingStateName,
      );
      const storeName = isHookLoading
        ? undefined
        : item.loadingStoreName || findStoreNameForState(item.loadingStateName);
      if (isHookLoading) {
        declaredVars.add(cleanVar);
      } else if (!declaredVars.has(cleanVar)) {
        declaredVars.add(cleanVar);
        if (storeName) {
          const cleanStore = storeName.replace(/Store$/i, "");
          const hookName = `use${cleanStore.charAt(0).toUpperCase() + cleanStore.slice(1)}Store`;
          componentHookCalls.push(`  const ${cleanVar} = ${hookName}((s) => s.${item.loadingStateName});`);
        } else {
          needsExtraUseState = true;
          componentHookCalls.push(`  const [${cleanVar}] = useState<boolean>(false);`);
        }
      }
    }
  };

  (section.componentBindings || []).forEach((comp) => {
    const valState = comp.propMappings?.chatMessagesBinding || comp.propMappings?.sidebarNavBinding || comp.valueStateName;
    const valStore = comp.propMappings?.chatMessagesStoreName || comp.propMappings?.sidebarNavStoreName || comp.valueStoreName;
    processComponentBindingState({
      valueStateName: valState,
      valueStateId: comp.valueStateId,
      valueStoreName: valStore,
      valueStoreId: comp.propMappings?.valueStoreId,
      disabledStateName: comp.disabledStateName,
      disabledStoreName: comp.disabledStoreName,
      disabledStoreId: comp.propMappings?.disabledStoreId,
      loadingStateName: comp.loadingStateName,
      loadingStoreName: comp.loadingStoreName,
      type: comp.componentType,
    });
    if (comp.propMappings?.labelMode === "store_var" && comp.propMappings?.labelBinding) {
      processComponentBindingState({
        valueStateName: comp.propMappings.labelBinding,
        valueStoreName: comp.propMappings.labelStoreName,
        valueStoreId: comp.propMappings.labelStoreId,
        type: "text",
      });
    }
    Object.values(comp.propMappings?.extraProps || {}).forEach((ep) => {
      if (ep?.mode === "store_var" && ep.value) {
        processComponentBindingState({
          valueStateName: ep.value.replace(/^!/, ""),
          valueStoreName: ep.storeName,
          valueStoreId: ep.storeId,
          type: ep.valueType === "boolean" ? "switch" : "text",
        });
      }
    });
    if (comp.elements) {
      comp.elements.forEach((el) => {
        processComponentBindingState({
          valueStateName: el.propMappings?.chatMessagesBinding || comp.propMappings?.chatMessagesBinding || el.valueStateName,
          valueStateId: el.valueStateId,
          valueStoreName: el.propMappings?.chatMessagesStoreName || comp.propMappings?.chatMessagesStoreName || el.valueStoreName,
          valueStoreId: el.propMappings?.valueStoreId || comp.propMappings?.valueStoreId,
          disabledStateName: el.disabledStateName,
          disabledStoreName: el.disabledStoreName,
          disabledStoreId: el.propMappings?.disabledStoreId,
          loadingStateName: el.loadingStateName,
          loadingStoreName: el.loadingStoreName,
          type: el.elementType,
        });
        if (el.propMappings?.labelMode === "store_var" && el.propMappings?.labelBinding) {
          processComponentBindingState({
            valueStateName: el.propMappings.labelBinding,
            valueStoreName: el.propMappings.labelStoreName,
            valueStoreId: el.propMappings.labelStoreId,
            type: "text",
          });
        }
        Object.values(el.propMappings?.extraProps || {}).forEach((ep) => {
          if (ep?.mode === "store_var" && ep.value) {
            processComponentBindingState({
              valueStateName: ep.value.replace(/^!/, ""),
              valueStoreName: ep.storeName,
              valueStoreId: ep.storeId,
              type: ep.valueType === "boolean" ? "switch" : "text",
            });
          }
        });
      });
    }
  });

  const needsUseState =
    hasStates ||
    needsExtraUseState ||
    hasDebouncedStateObject ||
    (section.stateObjects || []).some((st) => !st.storeName);

  const needsUseEffect = hasDebouncedStateObject || hasSectionUnmount;

  const reactHookNames: string[] = [];
  if (needsUseState) reactHookNames.push("useState");
  if (needsUseEffect) reactHookNames.push("useEffect");
  (hookInjection?.reactImports || []).forEach((name) => {
    if (!reactHookNames.includes(name)) reactHookNames.push(name);
  });

  const reactImport =
    reactHookNames.length > 0
      ? `import React, { ${reactHookNames.join(", ")} } from "react";`
      : `import React from "react";`;
  const reactDomHookImports = Array.from(new Set(hookInjection?.reactDomImports || []));
  const reactDomImportLine =
    reactDomHookImports.length > 0
      ? `import { ${reactDomHookImports.join(", ")} } from "react-dom";\n`
      : "";
  const injectedHookImports = [
    ...(hookInjection?.controllerHook
      ? [`import { ${hookInjection.controllerHook.symbolName} } from "${hookInjection.controllerHook.importPath}";`]
      : []),
    ...(hookInjection?.importStatements || []),
  ];
  const injectedHookImportBlock =
    injectedHookImports.length > 0 ? `${Array.from(new Set(injectedHookImports)).join("\n")}\n` : "";
  const injectedHookHelperBlock =
    (hookInjection?.helperLines || []).length > 0
      ? `${hookInjection!.helperLines!.join("\n\n")}\n\n`
      : "";
  const injectedHookDeclLines = [
    ...(hookInjection?.controllerHook
      ? [`  const _controller = ${hookInjection.controllerHook.symbolName}();`]
      : []),
    ...(hookInjection?.declarationLines || []),
  ];

  const needsUnmountRouter = sectionUnmountHooks.some((h) => h.needsRouter);
  const needsUnmountParams = sectionUnmountHooks.some((h) => h.needsParams);
  const needsUnmountSearchParams = sectionUnmountHooks.some((h) => h.needsSearchParams);
  const unmountNavImports: string[] = [];
  if (needsUnmountRouter) unmountNavImports.push("useRouter");
  if (needsUnmountParams) unmountNavImports.push("useParams");
  if (needsUnmountSearchParams) unmountNavImports.push("useSearchParams");
  const sectionNavImportLine =
    unmountNavImports.length > 0
      ? `import { ${unmountNavImports.join(", ")} } from "next/navigation";\n`
      : "";
  const sectionUnmountHandlerImports = sectionUnmountHooks
    .map((h) => `import { ${h.handlerName} } from "${h.importPath}";`)
    .join("\n");
  const sectionNavHookLines = [
    needsUnmountRouter ? "  const router = useRouter();" : "",
    needsUnmountParams ? "  const routeParams = useParams();" : "",
    needsUnmountSearchParams ? "  const routeSearchParams = useSearchParams();" : "",
  ].filter(Boolean);
  const sectionUnmountCleanupLines = [
    ...sectionUnmountStatements.map((stmt) => `      ${stmt}`),
    ...sectionUnmountHooks.map((h) => {
      const ctxArgs: string[] = [];
      if (h.needsRouter) ctxArgs.push("router");
      if (h.needsParams) ctxArgs.push("routeParams");
      if (h.needsSearchParams) ctxArgs.push("routeSearchParams");
      if (h.hookCallbackKeys && h.hookCallbackKeys.length > 0) {
        ctxArgs.push(`hooks: { ${h.hookCallbackKeys.join(", ")} }`);
      }
      const argStr = ctxArgs.length > 0 ? `{ ${ctxArgs.join(", ")} }` : "";
      return `      void ${h.handlerName}(${argStr});`;
    }),
  ];
  const sectionUnmountEffectJsx =
    sectionUnmountCleanupLines.length > 0
      ? `  useEffect(() => {\n    return () => {\n${sectionUnmountCleanupLines.join("\n")}\n    };\n  }, []);`
      : "";

  const combinedSetupLines = [
    debugStateSetup,
    stateDeclarations,
    ...injectedHookDeclLines,
    ...stateObjectHookCalls,
    ...guardHookCalls,
    ...componentHookCalls,
    ...sectionNavHookLines,
    ...debouncedStateObjectSetups,
    ...actionStoreHookCalls,
    sectionUnmountEffectJsx,
  ].filter(Boolean).join("\n");

  if (isNavOnly) {
    const hasSidebarBinding = (section.componentBindings || []).some(
      (cb) => cb.componentType === "sidebar",
    );
    const mappedActionImports = Array.from(usedHandleActionComponents)
      .map((cName) => `import { handle${cName} } from "./${cName}";`)
      .join("\n");

    return `${isClient ? `"use client";\n\n` : ""}${reactImport}
${libraryImports}${storeImports ? `${storeImports}\n` : ""}${actionImports ? `${actionImports}\n` : ""}${mappedActionImports ? `${mappedActionImports}\n` : ""}export interface ${sectionCompName}Props {
  onTrigger?: (
    eventName: string,
    eventType: string,
    url: string,
    method: string,
    requireAuth?: boolean,
    customHeaders?: Record<string, string>,
    queryParams?: Record<string, string>,
    requestBody?: Record<string, string | number | boolean | null | undefined>,
  ) => Promise<unknown> | void;
}

export function ${sectionCompName}({ onTrigger }: ${sectionCompName}Props) {
${combinedSetupLines ? `${combinedSetupLines}\n\n` : ""}  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
${eventComponents
  .map((c) => `      <${c.componentName} onTrigger={onTrigger}${getHookJsxAttr(c.eventItem?.actionSteps)} />`)
  .join("\n")}
    </div>
  );
}

export default ${sectionCompName};
`;
  }

  const descriptionJsx = section.description
    ? `\n        <CardDescription className="text-xs text-muted-foreground">${section.description}</CardDescription>`
    : "";

  const neededShadcnImports = new Set<string>();
  let needsToast = false;

  const stateObjectsJsx = hasUnmappedStateObjects
    ? `\n        <div className="flex flex-wrap gap-2${hasComponentBindings ? " mt-3" : ""}">\n${unmappedStateObjects
        .map((st) => {
          const varName = toCamelCase(st.name || "state");
          const cfg = st.renderConfig;
          const props = cfg?.propMappings;

          const isStoreLabel = cfg?.labelMode === "store_var" && Boolean(cfg.labelStoreVar);
          const labelVar = isStoreLabel ? toCamelCase(cfg!.labelStoreVar!) : "";
          const staticLabel = cfg?.label || st.name;
          const label = staticLabel;
          const labelInline = isStoreLabel ? `{String(${labelVar})}: ` : `${staticLabel}: `;

          const valExprWithAffix = `typeof ${varName} === "object" ? JSON.stringify(${varName}) : String(${varName})`;

          const comp = cfg?.component;
          const variant = cfg?.variant || (comp === "badge" ? "secondary" : "default");

          let clickAttr = "";
          if (cfg?.clickAction === "copy_to_clipboard") {
            needsToast = true;
            const toastMsg = cfg.copyToastMessage || `Copied ${st.name} to clipboard!`;
            let copyExpr = `typeof ${varName} === "object" ? JSON.stringify(${varName}) : String(${varName})`;
            if (cfg.copySourceMode === "static") {
              const staticVal = cfg.copyStaticValue ?? "";
              copyExpr = JSON.stringify(staticVal);
            } else if (cfg.copySourceMode === "store_var" && cfg.copyStoreVar) {
              const cleanVar = toCamelCase(cfg.copyStoreVar);
              copyExpr = `typeof ${cleanVar} === "object" ? JSON.stringify(${cleanVar}) : String(${cleanVar})`;
            }
            clickAttr = ` onClick={() => { navigator.clipboard?.writeText(${copyExpr}); toast.success("${toastMsg}"); }}`;
          } else if (cfg?.clickAction === "dispatch_store_action" && cfg.targetStoreActionName) {
            clickAttr = ` onClick={() => ${cfg.targetStoreActionName}()}`;
          } else if (cfg?.clickAction === "trigger_event" && cfg.targetActionId) {
            const act = (section.actions || []).find((a) => a.id === cfg.targetActionId);
            const actName = act?.name || "action";
            const actEvent = act?.event || "click";
            const actUrl = act?.url || "";
            const actMethod = act?.method || "POST";
            const matchedTriggerAct = findMatchingEventComponent(cfg.targetActionId, actName);
            if (matchedTriggerAct && (matchedTriggerAct.eventItem?.actionSteps || []).length > 0) {
              usedHandleActionComponents.add(matchedTriggerAct.componentName);
              const rawCall = `handle${matchedTriggerAct.componentName}({ onTrigger${getHookCtxProp(matchedTriggerAct.eventItem?.actionSteps)} })`;
              const timing = resolveEventTiming(act);
              clickAttr = timing
                ? ` onClick={() => { ${timingEmitter.wrapCall(act?.id || cfg.targetActionId, act, rawCall)} }}`
                : ` onClick={async () => { await ${rawCall}; }}`;
            } else {
              const rawCall = `onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}")`;
              const timing = resolveEventTiming(act);
              clickAttr = timing
                ? ` onClick={() => { ${timingEmitter.wrapCall(act?.id || cfg.targetActionId, act, rawCall)} }}`
                : ` onClick={() => ${rawCall}}`;
            }
          } else if (cfg?.clickAction === "navigate" && cfg.targetRoute) {
            clickAttr = ` onClick={() => { window.location.href = "${cfg.targetRoute}"; }}`;
          }

          const isArrayState =
            st.type === "array" ||
            st.type?.endsWith("[]") ||
            st.type?.includes("[]");
          const itemActions = (section.actions || []).filter(
            (act) => act.scope === "item" && act.itemSourceStateId === st.id,
          );
          const primaryItemAct =
            itemActions[0] ||
            (cfg?.clickAction === "trigger_event" && cfg.targetActionId
              ? (section.actions || []).find(
                  (a) => a.id === cfg.targetActionId && a.scope === "item",
                )
              : undefined);

          if (isArrayState && primaryItemAct) {
            const keyField = primaryItemAct.itemContextFields?.[0] || "id";
            const actName = primaryItemAct.name || "itemClick";
            const actEvent = primaryItemAct.event || "click";
            const actUrl = primaryItemAct.url || "";
            const actMethod = primaryItemAct.method || "POST";
            const matchedItemAct = findMatchingEventComponent(primaryItemAct.id, actName);
            const itemTiming = resolveEventTiming(primaryItemAct);
            const itemClickAttr =
              matchedItemAct && (matchedItemAct.eventItem?.actionSteps || []).length > 0
                ? (() => {
                    usedHandleActionComponents.add(matchedItemAct.componentName);
                    const rawCall = `handle${matchedItemAct.componentName}({ onTrigger, payload: { ${keyField}: item?.${keyField} ?? item }${getHookCtxProp(matchedItemAct.eventItem?.actionSteps)} })`;
                    return itemTiming
                      ? ` onClick={() => { const _itemKey = item?.${keyField} ?? item; ${timingEmitter.wrapCall(primaryItemAct.id, primaryItemAct, `handle${matchedItemAct.componentName}({ onTrigger, payload: { ${keyField}: _itemKey }${getHookCtxProp(matchedItemAct.eventItem?.actionSteps)} })`)} }}`
                      : ` onClick={async () => { await ${rawCall}; }}`;
                  })()
                : itemTiming
                  ? ` onClick={() => { const _itemKey = item?.${keyField} ?? item; ${timingEmitter.wrapCall(primaryItemAct.id, primaryItemAct, `onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { ${keyField}: _itemKey })`)} }}`
                  : ` onClick={() => onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { ${keyField}: item?.${keyField} ?? item })}`;

            if (comp === "badge") {
              neededShadcnImports.add('import { Badge } from "@workspace/ui/components/badge";');
              return `          {Array.isArray(${varName}) && (${varName} || []).map((item: any, idx: number) => (
            <Badge key={item?.${keyField} ?? idx} variant="${variant}" className="text-xs cursor-pointer"${itemClickAttr}>
              {showDebugState && <span className="text-muted-foreground mr-1">${labelInline}</span>}
              {typeof item === "object" ? (item?.name || item?.title || item?.label || item?.${keyField} || JSON.stringify(item)) : String(item)}
            </Badge>
          ))}`;
            }
            if (comp === "button") {
              neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
              const btnSize = props?.buttonSize || "sm";
              const disabledAttr = resolveDisabledAttr(props);
              return `          {Array.isArray(${varName}) && (${varName} || []).map((item: any, idx: number) => (
            <Button key={item?.${keyField} ?? idx} variant="${variant}" size="${btnSize}"${disabledAttr} className="cursor-pointer"${itemClickAttr}>
              {showDebugState && <>{${isStoreLabel ? `String(${labelVar})` : `"${staticLabel}"`}}: </>}
              {typeof item === "object" ? (item?.name || item?.title || item?.label || item?.${keyField} || JSON.stringify(item)) : String(item)}
            </Button>
          ))}`;
            }
            if (comp === "card") {
              const cardTitle = isStoreLabel ? `{String(${labelVar})}` : (props?.titleBinding || staticLabel);
              return `          {Array.isArray(${varName}) && (${varName} || []).map((item: any, idx: number) => (
            <div key={item?.${keyField} ?? idx} className="p-3 rounded-lg border bg-card text-card-foreground shadow-xs cursor-pointer hover:border-primary/50 transition-colors"${itemClickAttr}>
              {showDebugState && <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">${cardTitle}</div>}
              <div className="text-sm font-bold mt-0.5 font-mono">
                {typeof item === "object" ? (item?.title || item?.name || item?.label || item?.${keyField} || JSON.stringify(item)) : String(item)}
              </div>
            </div>
          ))}`;
            }
            return `          {Array.isArray(${varName}) && (${varName} || []).map((item: any, idx: number) => (
            <div key={item?.${keyField} ?? idx} className="text-xs px-2.5 py-1 rounded bg-secondary/50 border border-border text-foreground font-mono cursor-pointer hover:bg-secondary transition-colors"${itemClickAttr}>
              {showDebugState && <span className="text-muted-foreground">${labelInline}</span>}
              {typeof item === "object" ? (item?.name || item?.title || item?.label || item?.${keyField} || JSON.stringify(item)) : String(item)}
            </div>
          ))}`;
          }

          if (comp === "badge") {
            neededShadcnImports.add('import { Badge } from "@workspace/ui/components/badge";');
            return `          <Badge key="${st.id}" variant="${variant}" className="text-xs${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>{showDebugState && <span className="text-muted-foreground mr-1">${labelInline}</span>}{${valExprWithAffix}}</Badge>`;
          }
          if (comp === "button") {
            neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
            const btnSize = props?.buttonSize || "sm";
            const disabledAttr = resolveDisabledAttr(props);
            return `          <Button key="${st.id}" variant="${variant}" size="${btnSize}"${disabledAttr}${clickAttr}>{showDebugState && <>{${isStoreLabel ? `String(${labelVar})` : `"${staticLabel}"`}}: </>}{${valExprWithAffix}}</Button>`;
          }
          if (comp === "switch") {
            neededShadcnImports.add('import { Switch } from "@workspace/ui/components/switch";');
            const disabledAttr = resolveDisabledAttr(props);
            return `          <div key="${st.id}" className="flex items-center gap-2 text-xs"><Switch checked={Boolean(${varName})}${disabledAttr} />{showDebugState && <span>${labelInline}</span>}</div>`;
          }
          if (comp === "progress") {
            neededShadcnImports.add('import { Progress } from "@workspace/ui/components/progress";');
            const maxVal = props?.max || 100;
            const showPct = props?.showPercent !== false;
            const progLabelExpr = isStoreLabel ? `{String(${labelVar})}` : `"${staticLabel}"`;
            return `          <div key="${st.id}" className="flex flex-col gap-1 min-w-[120px] text-xs"><span>{showDebugState && ${progLabelExpr}}{showPct ? (showDebugState ? \`: \${String(${varName})}%\` : \`\${String(${varName})}%\`) : ""}</span><Progress value={Number(${varName}) || 0} max={${maxVal}} /></div>`;
          }
          if (comp === "alert") {
            neededShadcnImports.add('import { Alert, AlertDescription } from "@workspace/ui/components/alert";');
            const alertTitle = props?.alertTitle ? `<strong>${props.alertTitle}</strong> ` : "";
            const alertLabelExpr = isStoreLabel ? `{String(${labelVar})}` : `"${staticLabel}"`;
            return `          <Alert key="${st.id}" className="py-2 px-3 text-xs"${clickAttr}><AlertDescription>${alertTitle}{showDebugState && <strong>{${alertLabelExpr}}: </strong>}{typeof ${varName} === "object" ? JSON.stringify(${varName}) : String(${varName})}</AlertDescription></Alert>`;
          }
          if (comp === "skeleton") {
            neededShadcnImports.add('import { Skeleton } from "@workspace/ui/components/skeleton";');
            const w = props?.skeletonWidth || "w-24";
            const h = props?.skeletonHeight || "h-6";
            return `          <Skeleton key="${st.id}" className="${h} ${w}" />`;
          }
          if (comp === "input") {
            neededShadcnImports.add('import { Input } from "@workspace/ui/components/input";');
            const inType = props?.inputType || (st.type === "number" ? "number" : "text");
            const ph = props?.placeholder ? ` placeholder="${props.placeholder}"` : "";
            const dis = resolveDisabledAttr(props);
            const readOnlyAttr = resolveReadOnlyAttr(props);
            const valExpr = props?.valueBinding ? props.valueBinding : `String(${varName})`;
            const setterName = props?.targetSetterName || `set${toPascalCase(st.name || "state")}`;

            const autoFocusAttr = props?.autoFocus ? " autoFocus" : "";
            const autoCompAttr = props?.autoComplete ? ` autoComplete="${props.autoComplete}"` : "";
            const maxLenAttr = props?.maxLength !== undefined ? ` maxLength={${props.maxLength}}` : "";
            const uxAttrs = `${autoFocusAttr}${autoCompAttr}${maxLenAttr}`;

            const isDynamicReadOnly =
              props?.readOnlyMode === "state_binding" || props?.readOnlyMode === "expression";
            const isInteractive =
              isDynamicReadOnly ||
              props?.readOnly === false ||
              Boolean(props?.debounceUpdate) ||
              props?.onChangeMode === "two_way" ||
              props?.onChangeMode === "action";

            if (!isInteractive || (props?.readOnly === true && !isDynamicReadOnly)) {
              return `          <Input key="${st.id}" type="${inType}" value={${valExpr}}${ph}${readOnlyAttr || " readOnly"}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
            }

            if (props?.debounceUpdate) {
              const bufferName = `${varName}Input`;
              const setBufferName = `set${toPascalCase(varName)}Input`;
              const commitCall = inType === "number"
                ? `${setterName}(Number(${bufferName}) || 0)`
                : `${setterName}(${bufferName})`;
              let enterAttr = "";
              if (props?.commitOnEnter !== false) {
                enterAttr = ` onKeyDown={(e) => { if (e.key === "Enter") { ${commitCall}; } }}`;
              }
              let blurAttr = "";
              if (props?.commitOnBlur !== false) {
                blurAttr = ` onBlur={() => { if (${bufferName} !== String(${varName} ?? "")) { ${commitCall}; } }}`;
              }
              return `          <Input key="${st.id}" type="${inType}" value={${bufferName}} onChange={(e) => ${setBufferName}(e.target.value)}${ph}${readOnlyAttr}${dis}${uxAttrs}${enterAttr}${blurAttr} className="h-8 text-xs max-w-xs" />`;
            }

            if (props?.onChangeMode === "action" && props?.onChangeActionId) {
              const act = (section.actions || []).find((a) => a.id === props.onChangeActionId);
              const actName = act?.name || "inputChange";
              const actUrl = act?.url || "";
              const actMethod = act?.method || "POST";
              const matchedInputAct = findMatchingEventComponent(props.onChangeActionId, actName);
              const inputTiming = resolveEventTiming(act);
              if (matchedInputAct && (matchedInputAct.eventItem?.actionSteps || []).length > 0) {
                usedHandleActionComponents.add(matchedInputAct.componentName);
                if (inputTiming) {
                  const rawCall = `handle${matchedInputAct.componentName}({ onTrigger, payload: { value: _val }${getHookCtxProp(matchedInputAct.eventItem?.actionSteps)} })`;
                  return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={(e) => { const _val = e.target.value; ${timingEmitter.wrapCall(act?.id || props.onChangeActionId, act, rawCall)} }}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
                }
                return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={async (e) => { await handle${matchedInputAct.componentName}({ onTrigger, payload: { value: e.target.value }${getHookCtxProp(matchedInputAct.eventItem?.actionSteps)} }); }}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
              }
              if (inputTiming) {
                const rawCall = `onTrigger?.("${actName}", "change", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { value: _val })`;
                return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={(e) => { const _val = e.target.value; ${timingEmitter.wrapCall(act?.id || props.onChangeActionId, act, rawCall)} }}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
              }
              return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={(e) => onTrigger?.("${actName}", "change", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { value: e.target.value })}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
            }

            if (props?.onChangeMode === "custom" && props?.customOnChange) {
              return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={${props.customOnChange}}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
            }

            const commitExpr = inType === "number"
              ? `${setterName}(Number(e.target.value) || 0)`
              : `${setterName}(e.target.value)`;
            return `          <Input key="${st.id}" type="${inType}" value={${valExpr}} onChange={(e) => ${commitExpr}}${ph}${readOnlyAttr}${dis}${uxAttrs} className="h-8 text-xs max-w-xs" />`;
          }
          if (comp === "avatar") {
            const fallbackText = props?.avatarFallback || (label ? label.slice(0, 2).toUpperCase() : "AV");
            if (props?.avatarSrc) {
              neededShadcnImports.add('import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";');
              return `          <Avatar key="${st.id}" className="h-8 w-8"><AvatarImage src="${props.avatarSrc}" alt="${label}" /><AvatarFallback>${fallbackText}</AvatarFallback></Avatar>`;
            }
            neededShadcnImports.add('import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";');
            return `          <Avatar key="${st.id}" className="h-8 w-8"><AvatarFallback>${fallbackText}</AvatarFallback></Avatar>`;
          }
          if (comp === "card") {
            const cardTitle = isStoreLabel ? `{String(${labelVar})}` : (props?.titleBinding || staticLabel);
            const cardDesc = props?.descriptionBinding ? `\n            <div className="text-[10px] text-muted-foreground">${props.descriptionBinding}</div>` : "";
            return `          <div key="${st.id}" className="p-3 rounded-lg border bg-card text-card-foreground shadow-xs${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>{showDebugState && <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">${cardTitle}</div>}${cardDesc}\n            <div className="text-sm font-bold mt-0.5 font-mono">{${valExprWithAffix}}</div>\n          </div>`;
          }

          return `          <div key="${st.id}" className="text-xs px-2.5 py-1 rounded bg-secondary/50 border border-border text-foreground font-mono${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>{showDebugState && <span className="text-muted-foreground">${labelInline}</span>}{${valExprWithAffix}}</div>`;
        })
        .join("\n")}\n        </div>`
    : "";

  const renderComponentItem = (
    item: {
      id: string;
      name: string;
      type: string;
      label?: string;
      placeholder?: string;
      variant?: string;
      valueStateName?: string;
      disabledStateName?: string;
      loadingStateName?: string;
      actionId?: string;
      actionName?: string;
      triggerEvent?: string;
      description?: string;
      style?: { customClassName?: string };
      propMappings?: ComponentPropMappings;
    },
    isChild: boolean = false,
    inFormCard: boolean = false,
  ): string => {
    const act = (section.actions || []).find((a) => a.id === item.actionId || a.name === item.actionName);
    const actName = act?.name || item.actionName || "action";
    const actEvent = act?.event || item.triggerEvent || "click";
    const actUrl = act?.url || "";
    const actMethod = act?.method || "POST";
    const hasAction = Boolean(item.actionId || item.actionName);
    const typesWithClickAttr = new Set([
      "button",
      "badge",
      "toggle",
      "tooltip",
      "dropdown-menu",
      "alert-dialog",
    ]);
    const isClickableType = typesWithClickAttr.has(item.type) || (!item.type && hasAction);
    const matchedAct = isClickableType ? findMatchingEventComponent(item.actionId, item.actionName || item.name) : undefined;
    const localStatePayloadExpr =
      declaredLocalStateVars.size > 0 &&
      (matchedAct?.eventItem?.actionSteps || []).some(
        (s) =>
          s.type === "auth" ||
          s.type === "transform" ||
          s.type === "api_call" ||
          s.type === "state_mutation" ||
          s.type === "browser_storage" ||
          s.type === "websocket_emit" ||
          s.type === "webrtc_emit" ||
          s.type === "update_query_params",
      )
        ? `, payload: { ${Array.from(declaredLocalStateVars).join(", ")} }`
        : "";
    let clickAttr = "";
    const matchedActObj = (section.actions || []).find(
      (a) => a.id === item.actionId || a.name === item.actionName,
    );
    const clickTiming = resolveEventTiming(matchedActObj);
    if (matchedAct) {
      usedHandleActionComponents.add(matchedAct.componentName);
      const rawCall = `handle${matchedAct.componentName}({ onTrigger${localStatePayloadExpr}${getHookCtxProp(matchedAct.eventItem?.actionSteps)} })`;
      clickAttr = clickTiming
        ? ` onClick={() => { ${timingEmitter.wrapCall(matchedActObj?.id || item.actionId || item.id, matchedActObj, rawCall)} }}`
        : ` onClick={async () => { await ${rawCall}; }}`;
    } else if (hasAction && isClickableType) {
      const rawCall = `onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}")`;
      clickAttr = clickTiming
        ? ` onClick={() => { ${timingEmitter.wrapCall(matchedActObj?.id || item.actionId || item.id, matchedActObj, rawCall)} }}`
        : ` onClick={() => ${rawCall}}`;
    }

    const extraProps = item.propMappings?.extraProps;
    const extraDisabledAttr = extraProps?.disabled
      ? (() => {
          const r = formatExtraPropValue(extraProps.disabled);
          if (r.isStatic) return r.literal === "false" ? "" : " disabled";
          return ` disabled={${r.expr}}`;
        })()
      : "";
    const disabledAttr = item.disabledStateName
      ? (item.propMappings?.disabledInverted
          ? ` disabled={!${toCamelCase(item.disabledStateName)}}`
          : ` disabled={Boolean(${toCamelCase(item.disabledStateName)})}`)
      : resolveDisabledAttr(item.propMappings) || extraDisabledAttr;

    const customStyleClass = item.style?.customClassName;
    const extraClassProp = extraProps?.className;
    const genericExtraAttrs = buildExtraPropsAttrString(extraProps, new Set(["disabled", "variant", "size"]));

    const rawValName = item.valueStateName || item.propMappings?.chatMessagesBinding || item.propMappings?.valueBinding;
    const valVar = rawValName ? toCamelCase(rawValName) : "";
    const setterVar = item.valueStateName ? `set${toPascalCase(item.valueStateName)}` : "";
    const hasSetter = valVar && declaredSetters.has(setterVar);

    const labelText = item.label || item.name;

    if (item.type === "button") {
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const btnSizeProp = extraProps?.size;
      const btnSizeAttr = btnSizeProp
        ? (() => {
            const r = formatExtraPropValue(btnSizeProp);
            return r.isStatic ? ` size=${r.literal}` : ` size={${r.expr}}`;
          })()
        : ` size="${item.propMappings?.buttonSize || "sm"}"`;

      const btnVariantProp = extraProps?.variant;
      const btnVariantAttr = btnVariantProp
        ? (() => {
            const r = formatExtraPropValue(btnVariantProp);
            return r.isStatic ? ` variant=${r.literal}` : ` variant={${r.expr}}`;
          })()
        : ` variant="${item.variant || "default"}"`;

      const btnExtraAttrs = buildExtraPropsAttrString(
        extraProps,
        new Set(["variant", "size", "disabled", "loading", "icon", "iconPosition", "className", ...(inFormCard ? ["type"] : [])]),
      );

      let loadingSpinnerJsx = "";
      if (item.loadingStateName) {
        neededShadcnImports.add('import { Spinner } from "@workspace/ui/components/spinner";');
        loadingSpinnerJsx = `{Boolean(${toCamelCase(item.loadingStateName)}) && <Spinner className="size-3 mr-1" />}`;
      } else if (extraProps?.loading) {
        const r = formatExtraPropValue(extraProps.loading);
        if (r.isStatic) {
          if (r.literal !== "false") {
            neededShadcnImports.add('import { Spinner } from "@workspace/ui/components/spinner";');
            loadingSpinnerJsx = `<Spinner className="size-3 mr-1" />`;
          }
        } else {
          neededShadcnImports.add('import { Spinner } from "@workspace/ui/components/spinner";');
          loadingSpinnerJsx = `{Boolean(${r.expr}) && <Spinner className="size-3 mr-1" />}`;
        }
      }

      const rawIcon =
        extraProps?.icon?.mode === "inline"
          ? extraProps.icon.value.trim()
          : item.propMappings?.icon?.trim() || "";
      const iconPascal = rawIcon
        ? rawIcon
            .split(/[-_\s]+/)
            .filter(Boolean)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join("")
        : "";
      let iconJsx = "";
      if (iconPascal && /^[A-Za-z][A-Za-z0-9]*$/.test(iconPascal)) {
        neededShadcnImports.add(`import { ${iconPascal} } from "lucide-react";`);
        iconJsx = `<${iconPascal} className="size-4 shrink-0" />`;
      }
      const iconPos =
        extraProps?.iconPosition?.mode === "inline"
          ? extraProps.iconPosition.value
          : item.propMappings?.iconPosition || "left";

      const labelBinding = item.propMappings?.labelBinding;
      const labelMode = item.propMappings?.labelMode;
      const buttonLabelJsx =
        labelBinding && (labelMode === "store_var" || (!labelMode && item.propMappings?.labelStoreName))
          ? `{String(${toCamelCase(labelBinding)} ?? ${JSON.stringify(labelText)})}`
          : labelBinding && labelMode === "expression"
            ? `{${labelBinding}}`
            : labelBinding || labelText;

      const innerJsx =
        iconPos === "right"
          ? `${loadingSpinnerJsx}${buttonLabelJsx}${iconJsx}`
          : `${loadingSpinnerJsx}${iconJsx}${buttonLabelJsx}`;

      if (inFormCard) {
        const cls = buildMergedClassNameAttr(
          "w-full h-9 text-xs font-semibold cursor-pointer gap-1.5",
          customStyleClass,
          extraClassProp,
        );
        return `<Button key="${item.id}" type="submit"${btnVariantAttr}${disabledAttr}${btnExtraAttrs}${cls}>${innerJsx}</Button>`;
      }
      const cls = buildMergedClassNameAttr(
        iconJsx || loadingSpinnerJsx ? "gap-1.5" : "",
        customStyleClass,
        extraClassProp,
      );
      return `<Button key="${item.id}"${btnVariantAttr}${btnSizeAttr}${disabledAttr}${clickAttr}${btnExtraAttrs}${cls}>${innerJsx}</Button>`;
    }

    if (item.type === "input") {
      neededShadcnImports.add('import { Input } from "@workspace/ui/components/input";');
      const ph = item.propMappings?.placeholder || item.placeholder || item.label || "Enter text...";
      const inType = item.propMappings?.inputType;
      const typeAttr = inType ? ` type="${inType}"` : "";
      const inputClassAttr = buildMergedClassNameAttr(
        inFormCard ? "h-9 text-xs w-full" : "h-8 text-xs max-w-xs",
        customStyleClass,
        extraClassProp,
      );
      const inputExtraAttrs = buildExtraPropsAttrString(extraProps, new Set(["disabled", "className", "type", "placeholder"]));
      let inputJsx = "";
      if (valVar && hasSetter) {
        let changeAttr = ` onChange={(e) => ${setterVar}(e.target.value)}`;
        if (hasAction) {
          const inputAct = findMatchingEventComponent(item.actionId, item.actionName || item.name);
          const inputActObj = (section.actions || []).find(
            (a) => a.id === item.actionId || a.name === item.actionName,
          );
          const inputTiming = resolveEventTiming(inputActObj);
          if (inputAct) {
            usedHandleActionComponents.add(inputAct.componentName);
            const rawCall = `handle${inputAct.componentName}({ onTrigger${getHookCtxProp(inputAct.eventItem?.actionSteps)} })`;
            changeAttr = inputTiming
              ? ` onChange={(e) => { const _val = e.target.value; ${setterVar}(_val); ${timingEmitter.wrapCall(inputActObj?.id || item.actionId || item.id, inputActObj, rawCall)} }}`
              : ` onChange={async (e) => { ${setterVar}(e.target.value); await ${rawCall}; }}`;
          } else {
            const rawCall = `onTrigger?.("${actName}", "change", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { value: _val })`;
            changeAttr = inputTiming
              ? ` onChange={(e) => { const _val = e.target.value; ${setterVar}(_val); ${timingEmitter.wrapCall(inputActObj?.id || item.actionId || item.id, inputActObj, rawCall)} }}`
              : ` onChange={(e) => { ${setterVar}(e.target.value); onTrigger?.("${actName}", "change", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { value: e.target.value }); }}`;
          }
        }
        inputJsx = `<Input${inFormCard ? "" : ` key="${item.id}"`}${typeAttr} placeholder="${ph}" value={String(${valVar} ?? "")}${changeAttr}${disabledAttr}${inputExtraAttrs}${inputClassAttr} />`;
      } else if (valVar) {
        inputJsx = `<Input${inFormCard ? "" : ` key="${item.id}"`}${typeAttr} placeholder="${ph}" defaultValue={String(${valVar} ?? "")}${disabledAttr}${inputExtraAttrs}${inputClassAttr} />`;
      } else {
        inputJsx = `<Input${inFormCard ? "" : ` key="${item.id}"`}${typeAttr} placeholder="${ph}"${disabledAttr}${inputExtraAttrs}${inputClassAttr} />`;
      }

      if (inFormCard && item.label) {
        neededShadcnImports.add('import { Label } from "@workspace/ui/components/label";');
        return `<div key="${item.id}" className="space-y-1.5">\n            <Label className="text-xs font-medium">${item.label}</Label>\n            ${inputJsx}\n          </div>`;
      }
      return inputJsx;
    }

    if (item.type === "switch") {
      neededShadcnImports.add('import { Switch } from "@workspace/ui/components/switch";');
      const switchClassAttr = buildMergedClassNameAttr("", customStyleClass, extraClassProp);
      if (valVar && hasSetter) {
        let changeAttr = ` onCheckedChange={(checked) => ${setterVar}(checked)}`;
        if (hasAction) {
          const switchAct = findMatchingEventComponent(item.actionId, item.actionName || item.name);
          const switchActObj = (section.actions || []).find(
            (a) => a.id === item.actionId || a.name === item.actionName,
          );
          const switchTiming = resolveEventTiming(switchActObj);
          if (switchAct) {
            usedHandleActionComponents.add(switchAct.componentName);
            const rawCall = `handle${switchAct.componentName}({ onTrigger${getHookCtxProp(switchAct.eventItem?.actionSteps)} })`;
            changeAttr = switchTiming
              ? ` onCheckedChange={(checked) => { ${setterVar}(checked); ${timingEmitter.wrapCall(switchActObj?.id || item.actionId || item.id, switchActObj, rawCall)} }}`
              : ` onCheckedChange={async (checked) => { ${setterVar}(checked); await ${rawCall}; }}`;
          } else {
            const rawCall = `onTrigger?.("${actName}", "change", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}", false, undefined, undefined, { checked })`;
            changeAttr = switchTiming
              ? ` onCheckedChange={(checked) => { ${setterVar}(checked); ${timingEmitter.wrapCall(switchActObj?.id || item.actionId || item.id, switchActObj, rawCall)} }}`
              : ` onCheckedChange={(checked) => { ${setterVar}(checked); ${rawCall}; }}`;
          }
        }
        return `<div key="${item.id}" className="flex items-center gap-2 text-xs"><Switch checked={Boolean(${valVar})}${changeAttr}${disabledAttr}${genericExtraAttrs}${switchClassAttr} /><span>${labelText}</span></div>`;
      }
      const checkedExpr = valVar ? `Boolean(${valVar})` : "false";
      return `<div key="${item.id}" className="flex items-center gap-2 text-xs"><Switch checked={${checkedExpr}}${disabledAttr}${genericExtraAttrs}${switchClassAttr} /><span>${labelText}</span></div>`;
    }

    if (item.type === "checkbox") {
      neededShadcnImports.add('import { Checkbox } from "@workspace/ui/components/checkbox";');
      const chkClassAttr = buildMergedClassNameAttr("", customStyleClass, extraClassProp);
      if (valVar && hasSetter) {
        const changeAttr = ` onCheckedChange={(checked) => ${setterVar}(Boolean(checked))}`;
        return `<div key="${item.id}" className="flex items-center gap-2 text-xs"><Checkbox checked={Boolean(${valVar})}${changeAttr}${disabledAttr}${genericExtraAttrs}${chkClassAttr} /><span>${labelText}</span></div>`;
      }
      const checkedExpr = valVar ? `Boolean(${valVar})` : "false";
      return `<div key="${item.id}" className="flex items-center gap-2 text-xs"><Checkbox checked={${checkedExpr}}${disabledAttr}${genericExtraAttrs}${chkClassAttr} /><span>${labelText}</span></div>`;
    }

    if (item.type === "badge") {
      neededShadcnImports.add('import { Badge } from "@workspace/ui/components/badge";');
      const badgeVariant =
        extraProps?.variant?.mode === "inline" && extraProps.variant.value
          ? extraProps.variant.value
          : item.variant || "secondary";
      const badgeClassAttr = buildMergedClassNameAttr(
        `text-xs${clickAttr ? " cursor-pointer" : ""}`,
        customStyleClass,
        extraClassProp,
      );
      if (valVar) {
        const prefix = item.label ? `<span className="text-muted-foreground mr-1">${item.label}:</span>` : "";
        return `<Badge key="${item.id}" variant="${badgeVariant}"${clickAttr}${genericExtraAttrs}${badgeClassAttr}>${prefix}{typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})}</Badge>`;
      }
      return `<Badge key="${item.id}" variant="${badgeVariant}"${clickAttr}${genericExtraAttrs}${badgeClassAttr}>${labelText}</Badge>`;
    }

    const renderRemainingComponentJsx = (): string => {
      if (item.type === "card") {
      if (valVar) {
        return `<div key="${item.id}" className="text-sm font-bold font-mono${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>{typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})}</div>`;
      }
      return `<div key="${item.id}" className="text-xs font-semibold text-card-foreground${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>${labelText}</div>`;
    }

    if (item.type === "progress") {
      neededShadcnImports.add('import { Progress } from "@workspace/ui/components/progress";');
      const valExpr = valVar ? `Number(${valVar}) || 0` : "50";
      return `<div key="${item.id}" className="flex flex-col gap-1 min-w-[120px] text-xs"><span>${labelText}</span><Progress value={${valExpr}} /></div>`;
    }

    if (item.type === "alert") {
      neededShadcnImports.add('import { Alert, AlertDescription, AlertTitle } from "@workspace/ui/components/alert";');
      const desc = valVar ? `{typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})}` : (item.description || item.name);
      return `<Alert key="${item.id}" className="py-2 px-3 text-xs"${clickAttr}><AlertTitle className="text-xs font-semibold">${labelText}</AlertTitle><AlertDescription className="text-xs">${desc}</AlertDescription></Alert>`;
    }

    if (item.type === "avatar") {
      neededShadcnImports.add('import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";');
      const fallback = labelText.slice(0, 2).toUpperCase();
      return `<Avatar key="${item.id}" className="h-8 w-8"><AvatarFallback>${fallback}</AvatarFallback></Avatar>`;
    }

    if (item.type === "skeleton") {
      neededShadcnImports.add('import { Skeleton } from "@workspace/ui/components/skeleton";');
      return `<Skeleton key="${item.id}" className="h-8 w-24" />`;
    }

    if (item.type === "textarea") {
      neededShadcnImports.add('import { Textarea } from "@workspace/ui/components/textarea";');
      const ph = item.placeholder || item.label || "Enter text...";
      if (valVar && hasSetter) {
        return `<Textarea key="${item.id}" placeholder="${ph}" value={String(${valVar} ?? "")} onChange={(e) => ${setterVar}(e.target.value)}${disabledAttr} className="text-xs max-w-sm" />`;
      }
      return `<Textarea key="${item.id}" placeholder="${ph}"${disabledAttr} className="text-xs max-w-sm" />`;
    }

    if (item.type === "sidebar") {
      neededShadcnImports.add(
        'import { SidebarProvider, Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarGroupContent, SidebarMenu, SidebarMenuItem, SidebarMenuButton } from "@workspace/ui/components/sidebar";',
      );
      neededShadcnImports.add(
        'import { SidebarHeader, SidebarTrigger, SidebarRail } from "@workspace/ui/components/sidebar";',
      );
      neededShadcnImports.add('import Link from "next/link";');
      neededShadcnImports.add(
        'import { PanelLeft, LayoutDashboard, BarChart2, Folder, Settings } from "lucide-react";',
      );

      const collapsible = item.propMappings?.sidebarCollapsible || "offcanvas";
      const variant = item.propMappings?.sidebarVariant || "sidebar";
      const side = item.propMappings?.sidebarSide;
      const sideAttr = side ? ` side="${side}"` : "";
      const navMode = item.propMappings?.sidebarNavMode || "dynamic";
      const title = item.propMappings?.sidebarTitle || "Dezign App";
      const activeNavVar = item.propMappings?.sidebarNavBinding
        ? toCamelCase(item.propMappings.sidebarNavBinding)
        : valVar;

      const sidebarGroups = item.propMappings?.sidebarGroups;
      const hasSidebarGroups = Boolean(sidebarGroups && sidebarGroups.length > 0);

      if (hasSidebarGroups) {
        const navIconNames = ["LayoutDashboard", "BarChart2", "Folder", "Settings"];
        const groupsJsx = sidebarGroups!
          .map((grp, gIdx) => {
            const groupLabel = grp.label || `Section ${gIdx + 1}`;
            if (grp.mode === "dynamic") {
              const dynVar = grp.navBinding ? toCamelCase(grp.navBinding) : valVar || "navItems";
              const labelField = grp.labelField || "title";
              const labelMode = grp.labelMode || "field";
              const keyField = grp.keyField || "id";
              const keyMode = grp.keyMode || "field";
              const linkPattern = grp.linkPattern || "";
              const linkMode = grp.linkMode || (linkPattern.includes("${") || linkPattern.includes("/") ? "inline" : "field");

              const hrefExpression = linkMode === "field" && linkPattern && !linkPattern.includes("${") && !linkPattern.includes("/")
                ? `navItem?.${linkPattern} ? (String(navItem?.${linkPattern}).startsWith("/") || String(navItem?.${linkPattern}).startsWith("http") ? String(navItem?.${linkPattern}) : "/" + String(navItem?.${linkPattern})) : "#"`
                : linkPattern
                ? "`" +
                  linkPattern.replace(
                    /\$\{([^}]+)\}|\{([^}]+)\}|\[([^\]]+)\]|:([a-zA-Z0-9_]+)/g,
                    (_match, a, b, c, d) => "${navItem?." + (a || b || c || d) + ' ?? ""}',
                  ) +
                  "`"
                : `navItem?.link || navItem?.href || "#"`;

              const labelExpression = labelMode === "inline" && labelField.includes("${")
                ? "`" +
                  labelField.replace(
                    /\$\{([^}]+)\}|\{([^}]+)\}/g,
                    (_match, a, b) => "${navItem?." + (a || b) + ' ?? ""}',
                  ) +
                  "`"
                : `navItem?.${labelField} ?? navItem?.name ?? navItem?.title ?? "Nav"`;

              const keyExpression = keyMode === "inline" && keyField.includes("${")
                ? "`" +
                  keyField.replace(
                    /\$\{([^}]+)\}|\{([^}]+)\}/g,
                    (_match, a, b) => "${navItem?." + (a || b) + ' ?? ""}',
                  ) +
                  "`"
                : `navItem?.${keyField} ?? navItem?.id ?? idx`;

              return `                <SidebarGroup key="${grp.id || gIdx}">
                  <SidebarGroupLabel className="text-[10px]">${groupLabel}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {(${dynVar} || []).map((navItem, idx: number) => {
                        const NavIcon = ([LayoutDashboard, BarChart2, Folder, Settings][(gIdx * 2 + idx) % 4]) ?? Folder;
                        const itemLabel = ${labelExpression};
                        const itemKey = ${keyExpression};
                        const itemHref = ${hrefExpression};
                        return (
                          <SidebarMenuItem key={itemKey}>
                            <SidebarMenuButton asChild tooltip={itemLabel} className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                              <Link href={itemHref} className="text-xs">
                                <NavIcon className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                                <span>{itemLabel}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>`;
            }

            const grpItems =
              grp.items && grp.items.length > 0
                ? grp.items
                : [
                    { id: `nav-${gIdx}-1`, name: `${groupLabel} Item 1`, link: "#" },
                  ];

            const groupStaticJsx = grpItems
              .map((sItem, sIdx) => {
                const IconComp = navIconNames[(gIdx * 2 + sIdx) % navIconNames.length];
                const isActionButton = sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName);
                if (isActionButton) {
                  const act = (section.actions || []).find((a) => a.id === sItem.actionId || a.name === sItem.actionName);
                  const actName = act?.name || sItem.actionName || "action";
                  const actEvent = act?.event || sItem.triggerEvent || "click";
                  const actUrl = act?.url || "";
                  const actMethod = act?.method || "POST";
                  const matchedAct = findMatchingEventComponent(sItem.actionId, sItem.actionName || sItem.name);
                  let clickAttr = "";
                  if (matchedAct) {
                    usedHandleActionComponents.add(matchedAct.componentName);
                    clickAttr = ` onClick={async () => { await handle${matchedAct.componentName}({ onTrigger${getHookCtxProp(matchedAct.eventItem?.actionSteps)} }); }}`;
                  } else {
                    clickAttr = ` onClick={() => onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}")}`;
                  }
                  return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"${clickAttr}>
                          <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                          <span>${sItem.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
                }
                const resolvedHref = resolveSidebarItemHref(sItem);
                return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton asChild tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <Link href="${resolvedHref}" className="text-xs">
                            <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                            <span>${sItem.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
              })
              .join("\n");

            return `                <SidebarGroup key="${grp.id || gIdx}">
                  <SidebarGroupLabel className="text-[10px]">${groupLabel}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
${groupStaticJsx}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>`;
          })
          .join("\n");

        return `<SidebarProvider key="${item.id}" className="min-h-0 w-auto">
            <Sidebar${sideAttr} collapsible="${collapsible}" variant="${variant}">
              <SidebarHeader className="border-b border-sidebar-border px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <PanelLeft className="size-4 text-primary shrink-0" />
                  <span className="text-sm font-semibold truncate group-data-[collapsible=icon]:hidden text-sidebar-foreground">
                    ${title}
                  </span>
                </div>
              </SidebarHeader>
              <SidebarContent>
${groupsJsx}
              </SidebarContent>
              <SidebarTrigger className="absolute -right-3.5 top-3.5 z-20 h-6 w-6 rounded-full border border-sidebar-border bg-background shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center justify-center text-sidebar-foreground cursor-pointer transition-all duration-200 group-data-[side=right]:-left-3.5 group-data-[side=right]:right-auto hover:scale-105 group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:translate-x-4 group-data-[side=right]:group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:-translate-x-4" />
              <SidebarRail />
            </Sidebar>
          </SidebarProvider>`;
      }

      if (navMode === "dynamic" && activeNavVar) {
        return `<SidebarProvider key="${item.id}" className="min-h-0 w-auto">
            <Sidebar${sideAttr} collapsible="${collapsible}" variant="${variant}">
              <SidebarHeader className="border-b border-sidebar-border px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <PanelLeft className="size-4 text-primary shrink-0" />
                  <span className="text-sm font-semibold truncate group-data-[collapsible=icon]:hidden text-sidebar-foreground">
                    ${title}
                  </span>
                </div>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupLabel className="text-[10px]">Navigation</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {(${activeNavVar} || []).map((navItem, idx: number) => {
                        const NavIcon = ([LayoutDashboard, BarChart2, Folder, Settings][idx % 4]) ?? Folder;
                        return (
                          <SidebarMenuItem key={navItem?.id || idx}>
                            <SidebarMenuButton asChild tooltip={navItem?.name} className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                              <Link href={navItem?.link || "#"} className="text-xs">
                                <NavIcon className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                                <span>{navItem?.name || "Nav"}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
              <SidebarTrigger className="absolute -right-3.5 top-3.5 z-20 h-6 w-6 rounded-full border border-sidebar-border bg-background shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center justify-center text-sidebar-foreground cursor-pointer transition-all duration-200 group-data-[side=right]:-left-3.5 group-data-[side=right]:right-auto hover:scale-105 group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:translate-x-4 group-data-[side=right]:group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:-translate-x-4" />
              <SidebarRail />
            </Sidebar>
          </SidebarProvider>`;
      }

      const staticItems =
        item.propMappings?.sidebarStaticItems && item.propMappings.sidebarStaticItems.length > 0
          ? item.propMappings.sidebarStaticItems
          : [
              { id: "nav-1", name: "Dashboard", link: "/dashboard" },
              { id: "nav-2", name: "Settings", link: "/settings" },
            ];

      const navIconNames = ["LayoutDashboard", "BarChart2", "Folder", "Settings"];
      const staticItemsJsx = staticItems
        .map(
          (sItem, sIdx) => {
            const IconComp = navIconNames[sIdx % navIconNames.length];
            const isActionButton = sItem.itemType === "action" || Boolean(sItem.actionId || sItem.actionName);
            if (isActionButton) {
              const act = (section.actions || []).find((a) => a.id === sItem.actionId || a.name === sItem.actionName);
              const actName = act?.name || sItem.actionName || "action";
              const actEvent = act?.event || sItem.triggerEvent || "click";
              const actUrl = act?.url || "";
              const actMethod = act?.method || "POST";
              const matchedAct = findMatchingEventComponent(sItem.actionId, sItem.actionName || sItem.name);
              let clickAttr = "";
              if (matchedAct) {
                usedHandleActionComponents.add(matchedAct.componentName);
                clickAttr = ` onClick={async () => { await handle${matchedAct.componentName}({ onTrigger${getHookCtxProp(matchedAct.eventItem?.actionSteps)} }); }}`;
              } else {
                clickAttr = ` onClick={() => onTrigger?.("${actName}", "${actEvent}", ${resolveActionTriggerUrl(actUrl, actName, eventComponents)}, "${actMethod}")}`;
              }
              return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"${clickAttr}>
                          <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                          <span>${sItem.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
            }
            const resolvedHref = resolveSidebarItemHref(sItem);
            return `                      <SidebarMenuItem key="${sItem.id}">
                        <SidebarMenuButton asChild tooltip="${sItem.name}" className="transition-all duration-150 ease-in-out cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                          <Link href="${resolvedHref}" className="text-xs">
                            <${IconComp} className="size-3.5 shrink-0 mr-2 inline-block transition-transform duration-150 group-hover/menu-item:scale-105" />
                            <span>${sItem.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>`;
          },
        )
        .join("\n");

      return `<SidebarProvider key="${item.id}" className="min-h-0 w-auto">
            <Sidebar${sideAttr} collapsible="${collapsible}" variant="${variant}">
              <SidebarHeader className="border-b border-sidebar-border px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <PanelLeft className="size-4 text-primary shrink-0" />
                  <span className="text-sm font-semibold truncate group-data-[collapsible=icon]:hidden text-sidebar-foreground">
                    ${title}
                  </span>
                </div>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupLabel className="text-[10px]">Navigation</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
${staticItemsJsx}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
              <SidebarTrigger className="absolute -right-3.5 top-3.5 z-20 h-6 w-6 rounded-full border border-sidebar-border bg-background shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center justify-center text-sidebar-foreground cursor-pointer transition-all duration-200 group-data-[side=right]:-left-3.5 group-data-[side=right]:right-auto hover:scale-105 group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:translate-x-4 group-data-[side=right]:group-data-[state=collapsed]:group-data-[collapsible=offcanvas]:-translate-x-4" />
              <SidebarRail />
            </Sidebar>
          </SidebarProvider>`;
    }

    if (item.type === "topbar") {
      neededShadcnImports.add('import Link from "next/link";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      neededShadcnImports.add('import { Layers } from "lucide-react";');

      const title = item.propMappings?.topbarTitle || "Dezign App";
      const sticky = item.propMappings?.topbarSticky ?? true;
      const showAuth = item.propMappings?.showAuthButtons ?? true;
      const signInText = item.propMappings?.signInText || "Sign In";
      const signInLink = item.propMappings?.signInLink || "/login";
      const registerText = item.propMappings?.registerText || "Register";
      const registerLink = item.propMappings?.registerLink || "/register";

      const navMode = item.propMappings?.topbarNavMode || "static";
      const activeNavVar = item.propMappings?.topbarNavBinding
        ? toCamelCase(item.propMappings.topbarNavBinding)
        : valVar;

      let navLinksJsx = "";
      if (navMode === "dynamic" && activeNavVar) {
        navLinksJsx = `            {(${activeNavVar} || []).map((navItem, idx: number) => (
              <Link
                key={navItem?.id || idx}
                href={navItem?.link || "#"}
                className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                {navItem?.name || "Nav"}
              </Link>
            ))}`;
      } else {
        const staticItems =
          item.propMappings?.topbarStaticItems && item.propMappings.topbarStaticItems.length > 0
            ? item.propMappings.topbarStaticItems
            : item.propMappings?.sidebarStaticItems && item.propMappings.sidebarStaticItems.length > 0
            ? item.propMappings.sidebarStaticItems
            : [
                { id: "nav-1", name: "Home", link: "/" },
                { id: "nav-2", name: "Features", link: "/features" },
                { id: "nav-3", name: "Pricing", link: "/pricing" },
                { id: "nav-4", name: "About", link: "/about" },
              ];

        navLinksJsx = staticItems
          .map((sItem) => {
            const resolvedHref = resolveSidebarItemHref(sItem);
            return `            <Link key="${sItem.id}" href="${resolvedHref}" className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors">${sItem.name}</Link>`;
          })
          .join("\n");
      }

      const authButtonsJsx = showAuth
        ? `          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="text-xs h-8">
              <Link href="${signInLink}">${signInText}</Link>
            </Button>
            <Button size="sm" asChild className="text-xs h-8">
              <Link href="${registerLink}">${registerText}</Link>
            </Button>
          </div>`
        : "";

      return `<header key="${item.id}" className="${sticky ? "sticky top-0 z-50 " : ""}w-full border-b border-border bg-background/80 backdrop-blur px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold text-sm tracking-tight text-foreground hover:opacity-90 transition-opacity">
            <Layers className="size-4 text-primary" />
            <span>${title}</span>
          </Link>
          <nav className="flex items-center gap-6">
${navLinksJsx}
          </nav>
${authButtonsJsx}
        </div>
      </header>`;
    }

    if (item.type === "select") {
      neededShadcnImports.add('import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@workspace/ui/components/select";');
      if (valVar && hasSetter) {
        return `<Select key="${item.id}" value={String(${valVar} ?? "")} onValueChange={(val) => ${setterVar}(val)}${disabledAttr}>
            <SelectTrigger className="h-8 text-xs max-w-xs">
              <SelectValue placeholder="${item.placeholder || labelText}" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="opt-1" className="text-xs">${labelText} 1</SelectItem>
              <SelectItem value="opt-2" className="text-xs">${labelText} 2</SelectItem>
            </SelectContent>
          </Select>`;
      }
      return `<Select key="${item.id}"${valVar ? ` defaultValue={String(${valVar} ?? "")}` : ""}${disabledAttr}>
          <SelectTrigger className="h-8 text-xs max-w-xs">
            <SelectValue placeholder="${item.placeholder || labelText}" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="opt-1" className="text-xs">${labelText} 1</SelectItem>
            <SelectItem value="opt-2" className="text-xs">${labelText} 2</SelectItem>
          </SelectContent>
        </Select>`;
    }

    if (item.type === "slider") {
      neededShadcnImports.add('import { Slider } from "@workspace/ui/components/slider";');
      const valNum = valVar ? `Number(${valVar}) || 50` : "50";
      return `<div key="${item.id}" className="flex flex-col gap-1 min-w-[140px] text-xs">
          <span>${labelText}: {String(${valVar ? `${valVar} ?? 50` : "50"})}</span>
          <Slider defaultValue={[${valNum}]} max={100} step={1}${disabledAttr} />
        </div>`;
    }

    if (item.type === "radio-group") {
      neededShadcnImports.add('import { RadioGroup, RadioGroupItem } from "@workspace/ui/components/radio-group";');
      neededShadcnImports.add('import { Label } from "@workspace/ui/components/label";');
      return `<RadioGroup key="${item.id}" defaultValue="r1" className="flex items-center gap-3 text-xs"${disabledAttr}>
          <div className="flex items-center gap-1.5">
            <RadioGroupItem value="r1" id="${item.id}-r1" />
            <Label htmlFor="${item.id}-r1" className="text-xs">${labelText}</Label>
          </div>
        </RadioGroup>`;
    }

    if (item.type === "tabs") {
      neededShadcnImports.add('import { Tabs, TabsList, TabsTrigger, TabsContent } from "@workspace/ui/components/tabs";');
      const descText = item.description || "Details tab content";
      return `<Tabs key="${item.id}" defaultValue="tab-1" className="w-full">
          <TabsList>
            <TabsTrigger value="tab-1" className="text-xs">${labelText}</TabsTrigger>
            <TabsTrigger value="tab-2" className="text-xs">Details</TabsTrigger>
          </TabsList>
          <TabsContent value="tab-1" className="text-xs text-muted-foreground pt-2">
            {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "Overview tab content"}
          </TabsContent>
          <TabsContent value="tab-2" className="text-xs text-muted-foreground pt-2">
            ${descText}
          </TabsContent>
        </Tabs>`;
    }

    if (item.type === "accordion") {
      neededShadcnImports.add('import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@workspace/ui/components/accordion";');
      const descText = item.description || "Accordion details";
      return `<Accordion key="${item.id}" type="single" collapsible className="w-full">
          <AccordionItem value="${item.id}">
            <AccordionTrigger className="text-xs font-semibold">${labelText}</AccordionTrigger>
            <AccordionContent className="text-xs text-muted-foreground">
              {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}
            </AccordionContent>
          </AccordionItem>
        </Accordion>`;
    }

    if (item.type === "dialog") {
      neededShadcnImports.add('import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@workspace/ui/components/dialog";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const descText = item.description || "Dialog content and details";
      return `<Dialog key="${item.id}">
          <DialogTrigger asChild>
            <Button variant="${item.variant || "outline"}" size="sm"${disabledAttr}>${labelText}</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-sm font-semibold">${labelText}</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}
              </DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>`;
    }

    if (item.type === "sheet" || item.type === "drawer") {
      neededShadcnImports.add('import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@workspace/ui/components/sheet";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const descText = item.description || "Drawer panel content and options";
      return `<Sheet key="${item.id}">
          <SheetTrigger asChild>
            <Button variant="${item.variant || "outline"}" size="sm"${disabledAttr}>${labelText}</Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle className="text-sm font-semibold">${labelText}</SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}
              </SheetDescription>
            </SheetHeader>
          </SheetContent>
        </Sheet>`;
    }

    if (item.type === "popover") {
      neededShadcnImports.add('import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@workspace/ui/components/popover";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const descText = item.description || "Popover details and context";
      return `<Popover key="${item.id}">
          <PopoverTrigger asChild>
            <Button variant="${item.variant || "outline"}" size="sm"${disabledAttr}>${labelText}</Button>
          </PopoverTrigger>
          <PopoverContent className="text-xs p-3">
            <PopoverHeader>
              <PopoverTitle>${labelText}</PopoverTitle>
              <PopoverDescription>{valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}</PopoverDescription>
            </PopoverHeader>
          </PopoverContent>
        </Popover>`;
    }

    if (item.type === "tooltip") {
      neededShadcnImports.add('import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@workspace/ui/components/tooltip";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      return `<TooltipProvider key="${item.id}">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="${item.variant || "ghost"}" size="sm"${disabledAttr}${clickAttr}>${labelText}</Button>
            </TooltipTrigger>
            <TooltipContent className="text-xs">
              <span>{valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${labelText}"}</span>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>`;
    }

    if (item.type === "dropdown-menu") {
      neededShadcnImports.add('import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@workspace/ui/components/dropdown-menu";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      return `<DropdownMenu key="${item.id}">
          <DropdownMenuTrigger asChild>
            <Button variant="${item.variant || "outline"}" size="sm"${disabledAttr}>${labelText} ▾</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="text-xs">
            <DropdownMenuItem className="text-xs"${clickAttr}>${labelText} Action</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>`;
    }

    if (item.type === "separator") {
      neededShadcnImports.add('import { Separator } from "@workspace/ui/components/separator";');
      return `<Separator key="${item.id}" className="my-2" />`;
    }

    if (item.type === "scroll-area") {
      neededShadcnImports.add('import { ScrollArea } from "@workspace/ui/components/scroll-area";');
      const descText = item.description || "Scrollable container content";
      return `<ScrollArea key="${item.id}" className="h-32 w-full rounded-md border p-2 text-xs">
          <div className="font-semibold mb-1">${labelText}</div>
          <div className="text-muted-foreground">{valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}</div>
        </ScrollArea>`;
    }

    if (item.type === "breadcrumb") {
      neededShadcnImports.add('import { Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb";');
      neededShadcnImports.add('import Link from "next/link";');
      return `<Breadcrumb key="${item.id}">
          <BreadcrumbList className="text-xs">
            <BreadcrumbItem><BreadcrumbLink asChild><Link href="/">Home</Link></BreadcrumbLink></BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem><BreadcrumbPage className="text-xs font-medium">${labelText}</BreadcrumbPage></BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>`;
    }

    if (item.type === "alert-dialog") {
      neededShadcnImports.add('import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from "@workspace/ui/components/alert-dialog";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const descText = item.description || "Confirm this action.";
      return `<AlertDialog key="${item.id}">
          <AlertDialogTrigger asChild>
            <Button variant="${item.variant || "outline"}" size="sm"${disabledAttr}>${labelText}</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="text-sm font-semibold">${labelText}</AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-muted-foreground">
                {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="text-xs">Cancel</AlertDialogCancel>
              <AlertDialogAction className="text-xs"${clickAttr}>Continue</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>`;
    }

    if (item.type === "collapsible") {
      neededShadcnImports.add('import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@workspace/ui/components/collapsible";');
      neededShadcnImports.add('import { Button } from "@workspace/ui/components/button";');
      const descText = item.description || "Collapsible content and options";
      return `<Collapsible key="${item.id}" className="w-full">
          <CollapsibleTrigger asChild>
            <Button variant="${item.variant || "ghost"}" size="sm" className="text-xs justify-between w-full">${labelText} ▾</Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="text-xs text-muted-foreground pt-1 px-2">
            {valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "${descText}"}
          </CollapsibleContent>
        </Collapsible>`;
    }

    if (item.type === "spinner") {
      neededShadcnImports.add('import { Spinner } from "@workspace/ui/components/spinner";');
      return `<div key="${item.id}" className="flex items-center gap-2 text-xs text-muted-foreground"><Spinner className="size-4" /><span>${labelText}</span></div>`;
    }

    if (item.type === "toggle") {
      neededShadcnImports.add('import { Toggle } from "@workspace/ui/components/toggle";');
      return `<Toggle key="${item.id}" size="sm" aria-label="${labelText}"${disabledAttr}${clickAttr}>${labelText}</Toggle>`;
    }

    if (item.type === "toggle-group") {
      neededShadcnImports.add('import { ToggleGroup, ToggleGroupItem } from "@workspace/ui/components/toggle-group";');
      return `<ToggleGroup key="${item.id}" type="single" size="sm"${disabledAttr}>
          <ToggleGroupItem value="item-1" className="text-xs">${labelText}</ToggleGroupItem>
          <ToggleGroupItem value="item-2" className="text-xs">Option 2</ToggleGroupItem>
        </ToggleGroup>`;
    }


    if (item.type === "chat") {
      neededShadcnImports.add('import { Chat } from "@workspace/ui/components/chat";');
      const chatTitle = item.propMappings?.chatTitle || labelText || "AI Assistant";
      const placeholder = item.propMappings?.chatPlaceholder || "Type a message...";
      const emptyTitle = item.propMappings?.chatEmptyTitle || "No messages yet";
      const emptyDesc = item.propMappings?.chatEmptyDescription || "Start a conversation to see messages here";
      const autoScroll = item.propMappings?.chatAutoScroll !== false ? "true" : "false";
      const showAvatars = item.propMappings?.chatShowAvatars !== false ? "true" : "false";

      const sendActionName = item.propMappings?.chatOnSendActionName || item.actionName;
      const matchedSendAct = findMatchingEventComponent(
        item.propMappings?.chatOnSendActionId || item.actionId,
        sendActionName,
      );
      const onSendProp =
        matchedSendAct && (matchedSendAct.eventItem?.actionSteps || []).length > 0
          ? (() => {
              usedHandleActionComponents.add(matchedSendAct.componentName);
              return `\n          onSendMessage={async (text) => {\n            await handle${matchedSendAct.componentName}({ onTrigger, payload: { message: text }${getHookCtxProp(matchedSendAct.eventItem?.actionSteps)} });\n          }}`;
            })()
          : sendActionName
          ? `\n          onSendMessage={async (text) => {\n            if (typeof onTrigger === "function") {\n              await onTrigger("${sendActionName}", "submit", "", "POST", false, {}, {}, { message: text });\n            }\n          }}`
          : "";

      const messagesProp = valVar ? `\n          messages={Array.isArray(${valVar}) ? ${valVar} : undefined}` : "";

      const alignment = item.propMappings?.chatAlignment || "center";
      const maxWidth = alignment === "full" ? "full" : (item.propMappings?.chatMaxWidth || "xl");
      const isFloating = alignment === "floating-right" || alignment === "floating-left";

      let floatingClass = "";
      if (alignment === "floating-right") {
        floatingClass = "fixed bottom-6 right-6 w-96 max-w-[calc(100vw-2rem)] shadow-2xl z-50 rounded-2xl h-[520px]";
      } else if (alignment === "floating-left") {
        floatingClass = "fixed bottom-6 left-6 w-96 max-w-[calc(100vw-2rem)] shadow-2xl z-50 rounded-2xl h-[520px]";
      }

      const fullChatClassName = isFloating
        ? floatingClass
        : "w-full h-full flex-1 min-h-0";

      return `<Chat
          key="${item.id}"
          title="${chatTitle}"
          placeholder="${placeholder}"
          emptyTitle="${emptyTitle}"
          emptyDescription="${emptyDesc}"
          autoScroll={${autoScroll}}
          showAvatars={${showAvatars}}${messagesProp}${onSendProp}
          alignment="${alignment}"
          maxWidth="${maxWidth}"
          className="${fullChatClassName}"
        />`;
    }

    if (item.type === "table") {
      neededShadcnImports.add('import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@workspace/ui/components/table";');
      return `<Table key="${item.id}" className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead className="text-xs">${labelText}</TableHead>
              <TableHead className="text-xs">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="text-xs font-medium">${labelText}</TableCell>
              <TableCell className="text-xs">{valVar ? (typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})) : "Data"}</TableCell>
            </TableRow>
          </TableBody>
        </Table>`;
    }

    if (item.type === "aspect-ratio") {
      neededShadcnImports.add('import { AspectRatio } from "@workspace/ui/components/aspect-ratio";');
      return `<div key="${item.id}" className="w-full max-w-[200px] overflow-hidden rounded-md border"><AspectRatio ratio={16 / 9} className="bg-muted flex items-center justify-center text-xs text-muted-foreground">${labelText}</AspectRatio></div>`;
    }

    if (item.type === "calendar") {
      neededShadcnImports.add('import { Calendar } from "@workspace/ui/components/calendar";');
      return `<Calendar key="${item.id}" mode="single" className="rounded-md border shadow-xs text-xs" />`;
    }

    if (item.type === "kbd") {
      neededShadcnImports.add('import { Kbd } from "@workspace/ui/components/kbd";');
      return `<Kbd key="${item.id}" className="text-xs">${labelText}</Kbd>`;
    }

    if (item.type === "empty") {
      neededShadcnImports.add('import { Empty, EmptyTitle, EmptyDescription } from "@workspace/ui/components/empty";');
      const descText = item.description || "No data available";
      return `<Empty key="${item.id}" className="p-4 border rounded-lg text-center"><EmptyTitle className="text-xs font-semibold">${labelText}</EmptyTitle><EmptyDescription className="text-xs text-muted-foreground">${descText}</EmptyDescription></Empty>`;
    }

    if (item.type === "item") {
      neededShadcnImports.add('import { Item, ItemContent, ItemTitle, ItemDescription } from "@workspace/ui/components/item";');
      const descText = item.description || "";
      return `<Item key="${item.id}" className="p-2 border rounded-md"><ItemContent><ItemTitle className="text-xs font-semibold">${labelText}</ItemTitle><ItemDescription className="text-xs text-muted-foreground">${descText}</ItemDescription></ItemContent></Item>`;
    }

    if (item.type === "field") {
      neededShadcnImports.add('import { Field, FieldLabel, FieldDescription } from "@workspace/ui/components/field";');
      neededShadcnImports.add('import { Input } from "@workspace/ui/components/input";');
      const descText = item.description || "";
      return `<Field key="${item.id}" className="gap-1"><FieldLabel className="text-xs">${labelText}</FieldLabel><Input placeholder="${item.placeholder || labelText}" className="h-8 text-xs max-w-xs" /><FieldDescription className="text-[10px] text-muted-foreground">${descText}</FieldDescription></Field>`;
    }

    if (item.type === "pagination") {
      neededShadcnImports.add('import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationPrevious, PaginationNext } from "@workspace/ui/components/pagination";');
      return `<Pagination key="${item.id}"><PaginationContent><PaginationItem><PaginationPrevious href="#" className="text-xs" /></PaginationItem><PaginationItem><PaginationLink href="#" isActive className="text-xs">1</PaginationLink></PaginationItem><PaginationItem><PaginationNext href="#" className="text-xs" /></PaginationItem></PaginationContent></Pagination>`;
    }

      // Default fallback
      if (valVar) {
        return `<div key="${item.id}" className="text-xs px-2.5 py-1 rounded bg-secondary/50 border border-border text-foreground font-mono${clickAttr ? " cursor-pointer" : ""}"${clickAttr}><span className="text-muted-foreground mr-1">${labelText}:</span>{typeof ${valVar} === "object" ? JSON.stringify(${valVar}) : String(${valVar})}</div>`;
      }
      return `<div key="${item.id}" className="text-xs px-2.5 py-1 rounded bg-secondary/50 border border-border text-foreground font-mono${clickAttr ? " cursor-pointer" : ""}"${clickAttr}>${labelText}</div>`;
    };

    const renderedOther = renderRemainingComponentJsx();
    const skip = new Set(["disabled", "variant", "size"]);

    if (item.type === "sidebar") {
      return injectExtraPropsIntoSubTag(renderedOther, "Sidebar", extraProps, skip, customStyleClass);
    }

    if (
      item.type === "dialog" ||
      item.type === "alert-dialog" ||
      item.type === "sheet" ||
      item.type === "drawer" ||
      item.type === "popover" ||
      item.type === "tooltip" ||
      item.type === "dropdown-menu" ||
      item.type === "collapsible"
    ) {
      return injectExtraPropsIntoSubTag(renderedOther, "Button", extraProps, skip, customStyleClass);
    }

    return injectExtraPropsIntoRootTag(
      renderedOther,
      extraProps,
      skip,
      customStyleClass,
    );
  };

  const componentBindingsJsx = hasComponentBindings
    ? (section.componentBindings || [])
        .map((comp) => {
          if (comp.elements && comp.elements.length > 0) {
            const isFormCard =
              comp.componentType === "card" &&
              comp.elements.some((el) => el.elementType === "input" || el.elementType === "textarea");

            const childElements = comp.elements.map((el) => {
              const isFieldChild = ["input", "textarea", "switch", "checkbox", "select"].includes(
                el.elementType || "",
              );
              return renderComponentItem(
                {
                  id: el.id,
                  name: el.name,
                  type: el.elementType || comp.componentType || "input",
                  label: el.label || comp.label,
                  placeholder: el.placeholder,
                  variant: el.variant || comp.variant,
                  valueStateName: el.valueStateName || comp.valueStateName,
                  disabledStateName: el.disabledStateName || comp.disabledStateName,
                  loadingStateName: el.loadingStateName || comp.loadingStateName,
                  actionId: el.actionId || (isFieldChild ? undefined : comp.actionId),
                  actionName: el.actionName || (isFieldChild ? undefined : comp.actionName),
                  triggerEvent: el.triggerEvent || (isFieldChild ? undefined : comp.triggerEvent),
                  description: el.description || comp.description,
                  style: el.style || comp.style,
                  propMappings: { ...(comp.propMappings || {}), ...(el.propMappings || {}) },
                },
                true,
                isFormCard,
              );
            });

            if (childElements.length === 1) {
              return `        ${childElements[0]}`;
            }

            if (isFormCard) {
              neededShadcnImports.add(
                'import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@workspace/ui/components/card";',
              );
              const formBtn = comp.elements.find((el) => el.elementType === "button");
              const formAction = findMatchingEventComponent(
                formBtn?.actionId || comp.actionId,
                formBtn?.actionName || comp.actionName,
              );
              let formSubmitAttr = "";
              if (formAction) {
                usedHandleActionComponents.add(formAction.componentName);
                const payloadPart =
                  declaredLocalStateVars.size > 0
                    ? `, payload: { ${Array.from(declaredLocalStateVars).join(", ")} }`
                    : "";
                const formActObj = (section.actions || []).find(
                  (a) => a.id === comp.actionId || a.name === comp.actionName,
                );
                const formTiming = resolveEventTiming(formActObj);
                const rawCall = `handle${formAction.componentName}({ onTrigger${payloadPart}${getHookCtxProp(formAction.eventItem?.actionSteps)} })`;
                formSubmitAttr = formTiming
                  ? ` onSubmit={(e) => { e.preventDefault(); ${timingEmitter.wrapCall(formActObj?.id || comp.actionId || comp.id, formActObj, rawCall)} }}`
                  : ` onSubmit={async (e) => { e.preventDefault(); await ${rawCall}; }}`;
              } else if (comp.actionId || comp.actionName) {
                const actObj = (section.actions || []).find(
                  (a) => a.id === comp.actionId || a.name === comp.actionName,
                );
                const aName = actObj?.name || comp.actionName || "submit";
                const aEvent = actObj?.event || "submit";
                const aUrl = actObj?.url || "";
                const aMethod = actObj?.method || "POST";
                const formTiming = resolveEventTiming(actObj);
                const rawCall = `onTrigger?.("${aName}", "${aEvent}", ${resolveActionTriggerUrl(aUrl, aName, eventComponents)}, "${aMethod}")`;
                formSubmitAttr = formTiming
                  ? ` onSubmit={(e) => { e.preventDefault(); ${timingEmitter.wrapCall(actObj?.id || comp.actionId || comp.id, actObj, rawCall)} }}`
                  : ` onSubmit={(e) => { e.preventDefault(); ${rawCall}; }}`;
              }
              const cardTitle = comp.label || comp.name || "Form";
              const cardDesc = comp.description
                ? `\n          <CardDescription className="text-xs text-muted-foreground">${comp.description}</CardDescription>`
                : "";
              return `        <Card key="${comp.id}" className="w-full max-w-md mx-auto border-border shadow-md">
          <CardHeader className="pb-4">
            <CardTitle className="text-xl font-bold tracking-tight">${cardTitle}</CardTitle>${cardDesc}
          </CardHeader>
          <CardContent>
            <form${formSubmitAttr} className="space-y-3">
${childElements.map((el) => `              ${el}`).join("\n")}
            </form>
          </CardContent>
        </Card>`;
            }

            return `        <div key="${comp.id}" className="flex flex-wrap items-center gap-2">\n${childElements
              .map((el) => `          ${el}`)
              .join("\n")}\n        </div>`;
          }

          return `        ${renderComponentItem(
            {
              id: comp.id,
              name: comp.name,
              type: comp.componentType || "button",
              label: comp.label,
              variant: comp.variant,
              valueStateName: comp.valueStateName,
              disabledStateName: comp.disabledStateName,
              loadingStateName: comp.loadingStateName,
              actionId: comp.actionId,
              actionName: comp.actionName,
              triggerEvent: comp.triggerEvent,
              description: comp.description,
              style: comp.style,
              propMappings: comp.propMappings,
            },
            false,
          )}`;
        })
        .join("\n")
    : "";

  const extraComponentImports = Array.from(neededShadcnImports).join("\n");
  const toastImport = needsToast ? `import { toast } from "sonner";\n` : "";

  const contentParts: string[] = [];
  if (hasComponentBindings && componentBindingsJsx) {
    contentParts.push(componentBindingsJsx);
  }
  if (hasUnmappedStateObjects && stateObjectsJsx) {
    contentParts.push(stateObjectsJsx);
  }
  if (hasUnmappedActions) {
    contentParts.push(
      `        <div className="flex flex-wrap gap-3">\n${unmappedEventComponents
        .map((c) => `          <${c.componentName} onTrigger={onTrigger}${getHookJsxAttr(c.eventItem?.actionSteps)} />`)
        .join("\n")}\n        </div>`,
    );
  }
  const hasSidebarBinding = (section.componentBindings || []).some(
    (cb) => cb.componentType === "sidebar",
  );
  const hasChatBinding = (section.componentBindings || []).some(
    (cb) => cb.componentType === "chat",
  );
  const contentJsx = contentParts.filter(Boolean).join("\n");
  const mappedActionImports = Array.from(usedHandleActionComponents)
    .map((cName) => `import { handle${cName} } from "./${cName}";`)
    .join("\n");

  const finalReactHookNames = [...reactHookNames];
  if (timingEmitter.needsUseRef() && !finalReactHookNames.includes("useRef")) {
    finalReactHookNames.push("useRef");
  }
  if (timingEmitter.needsUseEffect() && !finalReactHookNames.includes("useEffect")) {
    finalReactHookNames.push("useEffect");
  }
  const finalReactImport =
    finalReactHookNames.length > 0
      ? `import React, { ${finalReactHookNames.join(", ")} } from "react";`
      : `import React from "react";`;
  const timingRefLines = timingEmitter.getRefDeclarations("  ");
  const timingCleanupLines = timingEmitter.getCleanupLines("      ");
  const timingCleanupEffect =
    timingCleanupLines.length > 0
      ? `  useEffect(() => {\n    return () => {\n${timingCleanupLines.join("\n")}\n    };\n  }, []);`
      : "";
  const finalSetupLines = [
    combinedSetupLines,
    ...timingRefLines,
    timingCleanupEffect,
  ].filter(Boolean).join("\n");

  return `${isClient ? `"use client";\n\n` : ""}${finalReactImport}
${reactDomImportLine}${sectionNavImportLine}${injectedHookImportBlock}${extraComponentImports ? `${extraComponentImports}\n` : ""}${toastImport}${libraryImports}${storeImports ? `${storeImports}\n` : ""}${actionImports ? `${actionImports}\n` : ""}${mappedActionImports ? `${mappedActionImports}\n` : ""}${sectionUnmountHandlerImports ? `${sectionUnmountHandlerImports}\n` : ""}${injectedHookHelperBlock}export interface ${sectionCompName}Props {
  onTrigger?: (
    eventName: string,
    eventType: string,
    url: string,
    method: string,
    requireAuth?: boolean,
    customHeaders?: Record<string, string>,
    queryParams?: Record<string, string>,
    requestBody?: Record<string, string | number | boolean | null | undefined>,
  ) => Promise<unknown> | void;
}

export function ${sectionCompName}({ onTrigger }: ${sectionCompName}Props) {
${finalSetupLines ? `${finalSetupLines}\n\n` : ""}  return (
    <div className="${hasSidebarBinding ? "shrink-0" : hasChatBinding ? "w-full h-full flex-1 flex flex-col min-h-0" : "w-full space-y-4"}">
${contentJsx}
    </div>
  );
}

export default ${sectionCompName};
`;
}
