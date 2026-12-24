import type { BackendNode, Parameter, PageSection } from "@workspace/canvas";
import type { ComboboxOption } from "./ActionFlowCombobox";
import type {
  AvailablePath,
  EventTargetRef,
  FrontendActionStepDraft,
  FrontendFieldSource,
} from "./types";
import {
  formatEventTargetExpr,
  getDefaultEventTargetProp,
} from "./eventTargetProps";

export interface StateVarOption extends ComboboxOption {
  storeName?: string;
  storeId?: string;
  sourceType: "store" | "local";
}

export interface PageMappingContext {
  currentPageNode?: BackendNode;
  activeSectionName?: string;
  hasSectionUseState: boolean;
  rawToCleanStateMap: Record<string, string>;
  stateStores: BackendNode[];
  sectionStateVars: Array<{
    name: string;
    rawName?: string;
    type?: string;
    storeName?: string;
    storeId?: string;
    sourceKind?: "useState" | "state" | "store";
  }>;
  allStateVarOptions: StateVarOption[];
  routeParamSuggestions: ComboboxOption[];
  queryParamSuggestions: ComboboxOption[];
  formInputSuggestions: ComboboxOption[];
  storageKeySuggestions: {
    local: ComboboxOption[];
    session: ComboboxOption[];
  };
  pageRouteOptions: ComboboxOption[];
}

/**
 * Normalizes a `useState` hook/state identifier to its state variable name
 * (e.g. "useEmail" -> "email", "useDisplayName" -> "displayName"), while leaving
 * normal identifiers like "userEmail" or "email" intact.
 */
export function sanitizeUseStateVarName(rawName?: string): string {
  const trimmed = (rawName || "").trim();
  if (!trimmed) return "";
  const stripped = trimmed.replace(/^use(?=[A-Z_])/, "").replace(/^_+/, "");
  if (!stripped) return trimmed;
  return stripped.charAt(0).toLowerCase() + stripped.slice(1);
}

const DEFAULT_FORM_INPUT_SUGGESTIONS: ComboboxOption[] = [
  { value: "email", type: "string" },
  { value: "password", type: "string" },
  { value: "name", type: "string" },
  { value: "username", type: "string" },
  { value: "query", type: "string" },
  { value: "search", type: "string" },
];

const FORM_ELEMENT_TYPES = new Set([
  "input",
  "textarea",
  "select",
  "checkbox",
  "switch",
  "radio",
  "slider",
  "date-picker",
  "file-upload",
]);

function extractDynamicRouteParamsFromPath(route?: string): string[] {
  if (!route) return [];
  const params: string[] = [];
  const bracketMatches = route.matchAll(
    /\[\[?\.\.\.?([a-zA-Z0-9_-]+)\]?\]|\[([a-zA-Z0-9_-]+)\]/g,
  );
  for (const m of bracketMatches) {
    const name = m[1] || m[2];
    if (name && !params.includes(name)) params.push(name);
  }
  const colonMatches = route.matchAll(/:([a-zA-Z0-9_-]+)/g);
  for (const m of colonMatches) {
    const name = m[1];
    if (name && !params.includes(name)) params.push(name);
  }
  return params;
}

/**
 * Extracts all candidate variable, state, param, input, storage, and route options
 * for the active WebPageNode and canvas nodes.
 */
export function extractPageMappingContext(
  allNodes: BackendNode[] = [],
  webPageNodeId?: string,
  extraInputSuggestions: ComboboxOption[] = [],
  options?: { actionId?: string; sectionId?: string },
): PageMappingContext {
  const currentPageNode = webPageNodeId
    ? allNodes.find((n) => n.id === webPageNodeId)
    : undefined;

  const stateStores = allNodes.filter((n) => n.type === "state_store");

  // 1. Local section state vars & state objects (scoped to active section when actionId/sectionId is known)
  const sectionStateVars: PageMappingContext["sectionStateVars"] = [];
  const rawToCleanStateMap: Record<string, string> = {};
  const sections: PageSection[] = currentPageNode?.data?.sections || [];
  const targetSection = options?.sectionId
    ? sections.find((s) => s.id === options.sectionId)
    : options?.actionId
    ? sections.find((s) => (s.actions || []).some((a) => a.id === options.actionId))
    : undefined;
  const scopedSections = targetSection ? [targetSection] : sections;
  const activeSectionName =
    targetSection?.name || (sections.length === 1 ? sections[0]?.name : undefined);
  let hasSectionUseState = false;

  const pushSectionState = (
    name?: string,
    type?: string,
    storeName?: string,
    storeId?: string,
    sourceKind: "useState" | "state" | "store" = storeName || storeId ? "store" : "state",
    rawName?: string,
  ) => {
    const trimmed = name?.trim();
    if (!trimmed) return;
    if (rawName && rawName.trim() && rawName.trim() !== trimmed) {
      rawToCleanStateMap[rawName.trim()] = trimmed;
    }
    const existing = sectionStateVars.find((s) => s.name === trimmed);
    if (!existing) {
      sectionStateVars.push({
        name: trimmed,
        ...(rawName && rawName.trim() !== trimmed ? { rawName: rawName.trim() } : {}),
        type: type || "string",
        storeName,
        storeId,
        sourceKind,
      });
    } else if (sourceKind === "useState" && existing.sourceKind !== "useState") {
      existing.sourceKind = "useState";
      if (type) existing.type = type;
    }
  };

  scopedSections.forEach((sec) => {
    (sec.localHooks || []).forEach((h) => {
      if (h.hookType === "useState") {
        hasSectionUseState = true;
        const cleanName = sanitizeUseStateVarName(h.name);
        pushSectionState(cleanName, h.valueType, undefined, undefined, "useState", h.name);
      }
    });
    (sec.states || []).forEach((st) => {
      pushSectionState(st.name, st.type, undefined, undefined, "state");
    });
    (sec.stateObjects || []).forEach((st) => {
      const isHookObj = st.sourceType === "hook" || Boolean(st.hookId);
      const isLocalHookUseState =
        isHookObj &&
        ((st.hookType === "useState" || !st.hookType) && /^use(?=[A-Z_])/.test(st.name || ""));
      const resolvedName =
        (st.name && rawToCleanStateMap[st.name.trim()]) ||
        (isLocalHookUseState ? sanitizeUseStateVarName(st.name) : st.name);
      pushSectionState(
        resolvedName,
        st.type,
        isHookObj ? undefined : st.storeName,
        isHookObj ? undefined : st.storeId,
        isHookObj ? "useState" : st.storeName || st.storeId ? "store" : "state",
        st.name,
      );
    });
    (sec.componentBindings || []).forEach((comp) => {
      const compVar = comp.valueStateName || comp.propMappings?.valueBinding;
      if (compVar) {
        const isStoreBound = Boolean(comp.valueStoreName);
        const cleanCompVar = isStoreBound
          ? compVar
          : rawToCleanStateMap[compVar.trim()] ||
            (/^use(?=[A-Z_])/.test(compVar.trim()) ? sanitizeUseStateVarName(compVar) : compVar);
        pushSectionState(
          cleanCompVar,
          comp.propMappings?.inputType || "string",
          comp.valueStoreName,
          undefined,
          isStoreBound ? "store" : /^use(?=[A-Z_])/.test(compVar.trim()) ? "useState" : "state",
          isStoreBound ? undefined : compVar,
        );
      }
      (comp.elements || []).forEach((el) => {
        const elVar = el.valueStateName || el.propMappings?.valueBinding;
        if (elVar) {
          const storeName = el.valueStoreName || comp.valueStoreName;
          const isStoreBound = Boolean(storeName);
          const cleanElVar = isStoreBound
            ? elVar
            : rawToCleanStateMap[elVar.trim()] ||
              (/^use(?=[A-Z_])/.test(elVar.trim()) ? sanitizeUseStateVarName(elVar) : elVar);
          pushSectionState(
            cleanElVar,
            el.propMappings?.inputType || "string",
            storeName,
            undefined,
            isStoreBound ? "store" : /^use(?=[A-Z_])/.test(elVar.trim()) ? "useState" : "state",
            isStoreBound ? undefined : elVar,
          );
        }
      });
    });
  });

  if (!targetSection && Array.isArray(currentPageNode?.data?.localHooks)) {
    currentPageNode.data.localHooks.forEach((h) => {
      if (h.hookType === "useState") {
        const cleanName = sanitizeUseStateVarName(h.name);
        pushSectionState(cleanName, h.valueType, undefined, undefined, "useState", h.name);
      }
    });
  }

  // 2. Unified state var options (Zustand stores + local page/section state)
  const allStateVarOptions: StateVarOption[] = [];
  stateStores.forEach((s) => {
    const storeName = s.data?.label || s.data?.storeName || "Store";
    (s.data?.fields || []).forEach((f) => {
      if (!f?.name) return;
      allStateVarOptions.push({
        value: f.name,
        label: `${storeName}.${f.name}`,
        type: f.type || "string",
        group: "Zustand Stores",
        storeName,
        storeId: s.id,
        sourceType: "store",
      });
    });
  });

  sectionStateVars.forEach((st) => {
    if (st.storeName && allStateVarOptions.some((o) => o.value === st.name && o.sourceType === "store")) {
      return;
    }
    if (!allStateVarOptions.some((o) => o.value === st.name && o.sourceType === "local")) {
      allStateVarOptions.push({
        value: st.name,
        label: st.sourceKind === "useState" ? `useState: ${st.name}` : `Local: ${st.name}`,
        type: st.type || "string",
        group: st.storeId || st.storeName ? "Zustand Stores" : "Section useState",
        storeName: st.storeName,
        storeId: st.storeId,
        sourceType: st.storeId || st.storeName ? "store" : "local",
      });
    }
  });

  // 3. Route param suggestions
  const routeParamMap = new Map<string, ComboboxOption>();
  const pathParams: Parameter[] = currentPageNode?.data?.pathParams || [];
  pathParams.forEach((p) => {
    if (p.name) {
      routeParamMap.set(p.name, {
        value: p.name,
        label: p.name,
        type: p.type || "string",
      });
    }
  });
  extractDynamicRouteParamsFromPath(currentPageNode?.data?.path).forEach((p) => {
    if (!routeParamMap.has(p)) {
      routeParamMap.set(p, { value: p, label: p, type: "string" });
    }
  });
  const routeParamSuggestions = Array.from(routeParamMap.values());

  // 4. Query param suggestions
  const queryParams: Parameter[] = currentPageNode?.data?.queryParams || [];
  const queryParamSuggestions: ComboboxOption[] = queryParams
    .filter((q) => Boolean(q?.name))
    .map((q) => ({
      value: q.name,
      label: q.name,
      type: q.type || "string",
      description: q.description || undefined,
    }));

  // 5. Form input suggestions from page sections + caller overrides + common defaults
  const inputMap = new Map<string, ComboboxOption>();
  const addInput = (name?: string, type = "string", description?: string) => {
    const clean = name?.trim();
    if (!clean) return;
    if (!inputMap.has(clean)) {
      inputMap.set(clean, {
        value: clean,
        label: description ? `${clean} (${description})` : clean,
        type,
      });
    }
  };

  sections.forEach((sec) => {
    (sec.componentBindings || []).forEach((comp) => {
      if (comp.componentType && FORM_ELEMENT_TYPES.has(comp.componentType)) {
        const key = comp.propMappings?.valueBinding || comp.valueStateName || comp.name;
        addInput(key, comp.propMappings?.inputType || "string", comp.label);
      }
      (comp.elements || []).forEach((el) => {
        if (!el.elementType || FORM_ELEMENT_TYPES.has(el.elementType)) {
          const key = el.propMappings?.valueBinding || el.valueStateName || el.name;
          addInput(key, el.propMappings?.inputType || "string", el.label);
        }
      });
    });
  });

  extraInputSuggestions.forEach((opt) => addInput(opt.value, opt.type || "string", opt.description));
  DEFAULT_FORM_INPUT_SUGGESTIONS.forEach((opt) => addInput(opt.value, opt.type || "string"));

  // 6. Browser storage keys from canvas nodes
  const localKeys: ComboboxOption[] = [];
  const sessionKeys: ComboboxOption[] = [];
  allNodes
    .filter((n) => n.type === "browser_storage")
    .forEach((bn) => {
      const target = bn.data?.storageEngine === "sessionStorage" ? sessionKeys : localKeys;
      (bn.data?.keys || []).forEach((k) => {
        if (k?.name && !target.some((item) => item.value === k.name)) {
          target.push({
            value: k.name,
            label: k.name,
            type: k.type || "string",
          });
        }
      });
    });

  // 7. Page route options (for Auth callback URL, etc.)
  const routeSet = new Set<string>();
  const pageRouteOptions: ComboboxOption[] = [];
  allNodes
    .filter((n) => (n.type === "webPage" || n.type === "page_ref") && !n.data?.isLayout)
    .forEach((n) => {
      const route = n.data?.isRoot ? "/" : (n.data?.path || "").trim();
      if (!route || routeSet.has(route)) return;
      routeSet.add(route);
      pageRouteOptions.push({
        value: route,
        label: n.data?.label ? `${route} (${n.data.label})` : route,
        type: "page",
      });
    });

  return {
    currentPageNode,
    activeSectionName,
    hasSectionUseState,
    rawToCleanStateMap,
    stateStores,
    sectionStateVars,
    allStateVarOptions,
    routeParamSuggestions,
    queryParamSuggestions,
    formInputSuggestions: Array.from(inputMap.values()),
    storageKeySuggestions: { local: localKeys, session: sessionKeys },
    pageRouteOptions,
  };
}

/**
 * Builds a properly typed `state_var` source with store metadata preserved when matched.
 */
export function buildStateVarSource(
  rawKey: string,
  ctx: PageMappingContext,
  preferredStoreId?: string,
): Extract<FrontendFieldSource, { kind: "state_var" }> {
  // Support "StoreName.fieldName" format gracefully if typed/picked
  let stateKey = rawKey;
  let storeNameHint: string | undefined;
  if (rawKey.includes(".") && !rawKey.includes("[")) {
    const [prefix, rest] = rawKey.split(".");
    const matchedStoreByPrefix = ctx.stateStores.find(
      (s) => (s.data?.label || s.data?.storeName) === prefix,
    );
    if (matchedStoreByPrefix && rest) {
      storeNameHint = prefix;
      stateKey = rest;
    }
  }

  if (preferredStoreId === "__local__") {
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey,
    };
  }

  const targetStore = preferredStoreId
    ? ctx.stateStores.find((s) => s.id === preferredStoreId)
    : storeNameHint
    ? ctx.stateStores.find((s) => (s.data?.label || s.data?.storeName) === storeNameHint)
    : ctx.stateStores.find((s) => (s.data?.fields || []).some((f) => f.name === stateKey));

  if (targetStore) {
    return {
      kind: "state_var",
      sourceType: "store",
      storeNodeId: targetStore.id,
      storeName: targetStore.data?.label || targetStore.data?.storeName || "Store",
      stateKey,
    };
  }

  const localMatch = ctx.sectionStateVars.find((v) => v.name === stateKey);
  if (localMatch && !localMatch.storeId) {
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey,
    };
  }

  return {
    kind: "state_var",
    sourceType: "local",
    stateKey,
  };
}

/**
 * Creates a default `FrontendFieldSource` when switching the source kind in UI editors.
 */
export function createDefaultFieldSourceForKind(
  kind: FrontendFieldSource["kind"],
  ctx: PageMappingContext,
  options?: {
    priorSteps?: FrontendActionStepDraft[];
    incomingPaths?: AvailablePath[];
    eventType?: string;
    defaultTargetRef?: EventTargetRef;
    defaultFieldName?: string;
    defaultLiteral?: string;
  },
): FrontendFieldSource {
  const priorSteps = options?.priorSteps || [];
  const incomingPaths = options?.incomingPaths || [];

  switch (kind) {
    case "literal":
      return { kind: "literal", value: options?.defaultLiteral ?? "" };
    case "user_input":
      return {
        kind: "user_input",
        fieldName: options?.defaultFieldName || ctx.formInputSuggestions[0]?.value || "",
      };
    case "state_var": {
      if (options?.defaultFieldName) {
        const lowerDefault = options.defaultFieldName.toLowerCase();
        const matchedOpt = ctx.allStateVarOptions.find(
          (o) => o.value.toLowerCase() === lowerDefault,
        );
        if (matchedOpt) {
          return {
            kind: "state_var",
            sourceType: matchedOpt.sourceType,
            storeNodeId: matchedOpt.storeId,
            storeName: matchedOpt.storeName,
            stateKey: matchedOpt.value,
          };
        }
      }
      const firstStore = ctx.stateStores[0];
      if (firstStore && firstStore.data?.fields?.[0]?.name) {
        return {
          kind: "state_var",
          sourceType: "store",
          storeNodeId: firstStore.id,
          storeName: firstStore.data?.label || firstStore.data?.storeName || "Store",
          stateKey: firstStore.data.fields[0].name,
        };
      }
      return {
        kind: "state_var",
        sourceType: "local",
        stateKey: ctx.sectionStateVars[0]?.name || options?.defaultFieldName || "",
      };
    }
    case "prev_response":
      return {
        kind: "prev_response",
        stepId: priorSteps[0]?.id || "",
        fieldPath: "",
      };
    case "route_param":
      return {
        kind: "route_param",
        paramName: ctx.routeParamSuggestions[0]?.value || "",
      };
    case "query_param":
      return {
        kind: "query_param",
        paramName: ctx.queryParamSuggestions[0]?.value || "",
      };
    case "session_storage":
      return {
        kind: "session_storage",
        key: ctx.storageKeySuggestions.session[0]?.value || "",
      };
    case "local_storage":
      return {
        kind: "local_storage",
        key: ctx.storageKeySuggestions.local[0]?.value || "",
      };
    case "cookie":
      return { kind: "cookie", cookieName: "" };
    case "event_target": {
      const ref: EventTargetRef = options?.defaultTargetRef || "currentTarget";
      return {
        kind: "event_target",
        targetRef: ref,
        propPath: getDefaultEventTargetProp(options?.eventType, ref),
      };
    }
    case "realtime_payload":
      return {
        kind: "realtime_payload",
        fieldPath: incomingPaths[0]?.path || "",
      };
    case "auth_token":
      return { kind: "auth_token", tokenType: "session" };
  }
}

/**
 * Auto-maps a target parameter name (e.g. "email", "password", "name", "organizationId")
 * against available page state, store fields, form inputs, route/query params, and prior steps.
 */
export function autoMatchFieldSource(
  targetName: string,
  ctx: PageMappingContext,
  options?: {
    priorSteps?: FrontendActionStepDraft[];
    incomingPaths?: AvailablePath[];
    fallbackKind?: "state_var" | "user_input" | "literal";
  },
): FrontendFieldSource {
  const lower = targetName.trim().toLowerCase();

  if (options?.incomingPaths && options.incomingPaths.length > 0) {
    const matchedIncoming = options.incomingPaths.find(
      (ip) => ip.path.toLowerCase() === lower,
    );
    if (matchedIncoming) {
      return { kind: "realtime_payload", fieldPath: matchedIncoming.path };
    }
    if (lower === "payload" || lower === "input" || lower === "data" || lower === "event") {
      return { kind: "realtime_payload", fieldPath: "" };
    }
  }

  // Prefer explicit page local state vars (e.g., Auth section forms bind name/email/password to local state)
  const localStateVars = ctx.sectionStateVars.filter((st) => !st.storeId && !st.storeName);
  const matchedLocalState = localStateVars.find(
    (st) => st.name.toLowerCase() === lower,
  );
  if (matchedLocalState) {
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey: matchedLocalState.name,
    };
  }

  if (lower === "name") {
    const nameAliases = ["displayname", "fullname", "username"];
    const matchedNameAlias = localStateVars.find((st) =>
      nameAliases.includes(st.name.toLowerCase()),
    );
    if (matchedNameAlias) {
      return {
        kind: "state_var",
        sourceType: "local",
        stateKey: matchedNameAlias.name,
      };
    }
  }

  // Next check Zustand state store fields
  const matchedStoreOption = ctx.allStateVarOptions.find(
    (st) => st.sourceType === "store" && st.value.toLowerCase() === lower,
  );
  if (matchedStoreOption) {
    return {
      kind: "state_var",
      sourceType: "store",
      storeNodeId: matchedStoreOption.storeId,
      storeName: matchedStoreOption.storeName,
      stateKey: matchedStoreOption.value,
    };
  }

  // Next check form inputs detected on the page (backed by local state)
  const matchedFormInput = ctx.formInputSuggestions.find(
    (inp) => inp.value.toLowerCase() === lower,
  );
  if (matchedFormInput) {
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey: matchedFormInput.value,
    };
  }

  // Next check route and query params
  const matchedRoute = ctx.routeParamSuggestions.find(
    (r) => r.value.toLowerCase() === lower,
  );
  if (matchedRoute) {
    return { kind: "route_param", paramName: matchedRoute.value };
  }

  const matchedQuery = ctx.queryParamSuggestions.find(
    (q) => q.value.toLowerCase() === lower,
  );
  if (matchedQuery) {
    return { kind: "query_param", paramName: matchedQuery.value };
  }

  // Check prior steps for transformer / api_call results when fallback isn't forced
  for (const pStep of [...(options?.priorSteps || [])].reverse()) {
    if (pStep.type === "api_call" || pStep.type === "transform") {
      return {
        kind: "prev_response",
        stepId: pStep.id,
        fieldPath: lower,
      };
    }
  }

  if (options?.fallbackKind === "state_var" || options?.fallbackKind === "user_input") {
    return buildStateVarSource(targetName, ctx);
  }
  return { kind: "literal", value: "" };
}

/**
 * Normalizes legacy `user_input` sources to `state_var` (`sourceType: "local"`) for UI editors.
 */
export function normalizeFieldSourceForUi(
  src?: FrontendFieldSource,
  ctx?: PageMappingContext,
): FrontendFieldSource | undefined {
  if (!src) return src;
  if (src.kind === "user_input") {
    const mapped = ctx?.rawToCleanStateMap[src.fieldName] || src.fieldName;
    return {
      kind: "state_var",
      sourceType: "local",
      stateKey: mapped,
    };
  }
  if (
    src.kind === "state_var" &&
    ctx &&
    src.sourceType !== "store" &&
    !src.storeNodeId &&
    !src.storeName &&
    src.stateKey &&
    ctx.rawToCleanStateMap[src.stateKey]
  ) {
    return {
      ...src,
      stateKey: ctx.rawToCleanStateMap[src.stateKey]!,
    };
  }
  return src;
}

/**
 * Formats any `FrontendFieldSource` into a concise human-readable code preview token.
 */
export function formatFieldSourceSummary(
  src?: FrontendFieldSource,
  fallback = "value",
  ctx?: Pick<PageMappingContext, "rawToCleanStateMap">,
): string {
  if (!src) return fallback;
  switch (src.kind) {
    case "literal":
      return `"${src.value || ""}"`;
    case "state_var": {
      if (src.fieldPath) return src.fieldPath;
      if (src.storeName) return `${src.storeName}.${src.stateKey || "value"}`;
      const cleanKey = (ctx && src.stateKey && ctx.rawToCleanStateMap[src.stateKey]) || src.stateKey;
      return cleanKey ? `state.${cleanKey}` : "state";
    }
    case "user_input": {
      const cleanName = (src.fieldName || "").trim();
      if (!cleanName) return "state";
      const mapped = ctx?.rawToCleanStateMap[cleanName];
      return mapped ? `state.${mapped}` : `input.${cleanName}`;
    }
    case "prev_response":
      return src.fieldPath ? `step.${src.fieldPath}` : "step";
    case "route_param":
      return `params.${src.paramName}`;
    case "query_param":
      return `query.${src.paramName}`;
    case "session_storage":
      return `sessionStorage.${src.key}`;
    case "local_storage":
      return `localStorage.${src.key}`;
    case "cookie":
      return `cookie.${src.cookieName}`;
    case "event_target":
      return formatEventTargetExpr(src.targetRef || "currentTarget", src.propPath);
    case "realtime_payload":
      return `stream.${src.fieldPath || "payload"}`;
    case "auth_token":
      return src.tokenType === "cookie"
        ? "cookie.session_token"
        : src.tokenType === "local_storage"
        ? "localStorage.auth_token"
        : "auth.sessionToken";
  }
}
