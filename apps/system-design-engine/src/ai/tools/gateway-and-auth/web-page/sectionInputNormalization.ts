import {
  generateCanvasId,
  getActionStepTypeMismatches,
  hookReducerActionSchema,
  reactHookTypeSchema,
  WEB_PAGE_EVENTS,
  type BackendNode,
  type Endpoint,
} from "@workspace/canvas";
import { z } from "zod";
import { isPlainObject, pickNonEmptyString, stripNullishFields } from "../helpers";
import { normalizeWebPageActionTriggerEvent } from "./webPageActionConvention";

export { pickNonEmptyString, stripNullishFields };

function normalizeStepKey(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_");
}

export function parseJsonIfString(val: unknown): unknown {
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

const STEP_TYPE_ALIAS_MAP: Record<string, string> = {
  service_call: "api_call",
  backend_call: "api_call",
  server_call: "api_call",
  http_call: "api_call",
  http_request: "api_call",
  http: "api_call",
  fetch: "api_call",
  api: "api_call",
  call_api: "api_call",
  call_endpoint: "api_call",
  invoke_endpoint: "api_call",
  endpoint_call: "api_call",
  endpoint_request: "api_call",
  endpoint: "api_call",
  rest_call: "api_call",
  api_request: "api_call",
  request: "api_call",
  health_check: "api_call",
  websocket: "websocket_emit",
  ws: "websocket_emit",
  ws_emit: "websocket_emit",
  websocket_emit: "websocket_emit",
  socket_emit: "websocket_emit",
  socketio: "websocket_emit",
  socket_io: "websocket_emit",
  webrtc: "webrtc_emit",
  rtc: "webrtc_emit",
  rtc_emit: "webrtc_emit",
  webrtc_emit: "webrtc_emit",
  toast: "notification",
  alert: "notification",
  notify: "notification",
  show_toast: "notification",
  show_notification: "notification",
  snackbar: "notification",
  navigate: "navigation",
  redirect: "navigation",
  redirect_to: "navigation",
  route: "navigation",
  go_to: "navigation",
  set_state: "state_mutation",
  update_state: "state_mutation",
  mutate_state: "state_mutation",
  state_update: "state_mutation",
  local_state: "state_mutation",
  local_storage: "browser_storage",
  session_storage: "browser_storage",
  localstorage: "browser_storage",
  sessionstorage: "browser_storage",
  upload: "storage_put",
  file_upload: "storage_put",
  s3_upload: "storage_put",
  clear_form: "reset_form",
  set_query_params: "update_query_params",
  query_params: "update_query_params",
  hook: "hook_call",
  call_hook: "hook_call",
  invoke_hook: "hook_call",
  set_hook: "hook_call",
  dispatch_hook: "hook_call",
  use_hook: "hook_call",
  hook_invoke: "hook_call",
  better_auth: "auth",
  betterauth: "auth",
  auth_client: "auth",
  auth_action: "auth",
  branch: "condition",
  if: "condition",
  check: "condition",
};

function normalizeActionStepType(rawStep: Record<string, unknown>): string | undefined {
  const rawType = pickNonEmptyString(
    rawStep.type,
    rawStep.stepType,
    rawStep.actionType,
    rawStep.kind,
    rawStep.step_type,
  );

  if (rawType) {
    const normalized = normalizeStepKey(rawType);
    return STEP_TYPE_ALIAS_MAP[normalized] ?? normalized;
  }

  if (
    rawStep.websocketNodeId !== undefined ||
    rawStep.websocketEmitterId !== undefined ||
    rawStep.websocketEmitterName !== undefined ||
    rawStep.websocketBindings !== undefined
  ) {
    return "websocket_emit";
  }
  if (
    rawStep.webrtcNodeId !== undefined ||
    rawStep.webrtcEmitterId !== undefined ||
    rawStep.webrtcEmitterName !== undefined ||
    rawStep.webrtcBindings !== undefined
  ) {
    return "webrtc_emit";
  }
  if (
    rawStep.method !== undefined ||
    rawStep.route !== undefined ||
    rawStep.url !== undefined ||
    rawStep.endpointId !== undefined ||
    rawStep.serviceNodeId !== undefined
  ) {
    return "api_call";
  }
  if (rawStep.authOperation !== undefined) return "auth";
  if (
    rawStep.notifyMessage !== undefined ||
    rawStep.notifyType !== undefined ||
    rawStep.notifyLevel !== undefined
  ) {
    return "notification";
  }
  if (
    rawStep.targetRoute !== undefined ||
    rawStep.targetPageId !== undefined ||
    rawStep.navType !== undefined
  ) {
    return "navigation";
  }
  if (
    rawStep.stateKey !== undefined ||
    rawStep.stateStoreNodeId !== undefined ||
    rawStep.stateTargetKind !== undefined
  ) {
    return "state_mutation";
  }
  if (
    rawStep.storageKey !== undefined ||
    rawStep.storageEngine !== undefined ||
    rawStep.storageOperation !== undefined
  ) {
    return "browser_storage";
  }
  if (rawStep.storageNodeId !== undefined || rawStep.bucketId !== undefined) {
    return "storage_put";
  }
  if (
    rawStep.hookId !== undefined ||
    rawStep.hookNodeId !== undefined ||
    rawStep.hookCallMode !== undefined ||
    rawStep.hookSetterName !== undefined ||
    rawStep.hookActionName !== undefined ||
    rawStep.hookBindings !== undefined ||
    rawStep.hookValueSource !== undefined
  ) {
    return "hook_call";
  }
  if (
    rawStep.conditionExpr !== undefined ||
    rawStep.thenSteps !== undefined ||
    rawStep.elseSteps !== undefined
  ) {
    return "condition";
  }
  if (
    rawStep.loopKind !== undefined ||
    rawStep.loopSteps !== undefined ||
    rawStep.loopBody !== undefined ||
    rawStep.iteratorVariable !== undefined
  ) {
    return "loop";
  }
  if (rawStep.trySteps !== undefined || rawStep.catchSteps !== undefined) {
    return "try_catch";
  }
  if (rawStep.parallelBranches !== undefined) return "parallel";
  if (
    rawStep.variableOperation !== undefined ||
    rawStep.declarationKind !== undefined ||
    rawStep.variableSource !== undefined
  ) {
    return "variable";
  }
  if (
    rawStep.queryParamsUpdates !== undefined ||
    rawStep.queryParamKey !== undefined ||
    rawStep.queryParamMode !== undefined
  ) {
    return "update_query_params";
  }
  if (rawStep.returnValueSource !== undefined) return "early_return";
  return undefined;
}

const EVENT_TARGET_KIND_ALIASES = new Set([
  "event_target",
  "eventtarget",
  "this",
  "this_element",
  "thiselement",
  "event",
  "e",
  "element",
]);

function normalizeFieldSource(raw: unknown): { kind: string; [k: string]: unknown } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return { kind: "literal", value: String(raw) };
  }
  if (isPlainObject(raw)) {
    const cleaned = stripNullishFields(raw);
    const rawKind =
      typeof cleaned.kind === "string" && cleaned.kind.trim()
        ? cleaned.kind.trim()
        : pickNonEmptyString(cleaned.type, cleaned.sourceType, cleaned.source) || "literal";
    const lowerKind = normalizeStepKey(rawKind);
    if (EVENT_TARGET_KIND_ALIASES.has(lowerKind)) {
      const targetRef = pickNonEmptyString(cleaned.targetRef, cleaned.ref, cleaned.target);
      const propPath = pickNonEmptyString(cleaned.propPath, cleaned.prop, cleaned.path);
      return {
        kind: "event_target",
        ...(targetRef === "currentTarget" || targetRef === "target" || targetRef === "event"
          ? { targetRef }
          : {}),
        propPath: propPath ?? "value",
      };
    }
    if (
      lowerKind === "prev_response" ||
      lowerKind === "prevresponse" ||
      lowerKind === "step_output" ||
      lowerKind === "prior_step" ||
      lowerKind === "previous_step" ||
      lowerKind === "step"
    ) {
      const stepId = pickNonEmptyString(cleaned.stepId, cleaned.step, cleaned.sourceStepId);
      const fieldPath = pickNonEmptyString(cleaned.fieldPath, cleaned.field, cleaned.path);
      return {
        kind: "prev_response",
        stepId: stepId ?? "",
        fieldPath: fieldPath ?? "",
      };
    }
    if (lowerKind === "literal") {
      return {
        kind: "literal",
        value: cleaned.value !== undefined && cleaned.value !== null ? String(cleaned.value) : "",
      };
    }
    return { ...cleaned, kind: rawKind };
  }
  return undefined;
}

function normalizeRequestBinding(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const nb = stripNullishFields(raw);

  if (typeof nb.slot === "string") {
    const s = normalizeStepKey(nb.slot);
    if (s === "query" || s === "query_params" || s === "queryparams" || s === "search") {
      nb.slot = "query_param";
    } else if (
      s === "path" ||
      s === "params" ||
      s === "param" ||
      s === "path_params" ||
      s === "pathparams"
    ) {
      nb.slot = "path_param";
    } else if (s === "headers") {
      nb.slot = "header";
    } else if (s === "body_param" || s === "json" || s === "payload") {
      nb.slot = "body";
    } else {
      nb.slot = s;
    }
  } else {
    nb.slot = "body";
  }

  const resolvedField = pickNonEmptyString(
    nb.targetField,
    nb.argName,
    nb.field,
    nb.param,
    nb.name,
    nb.key,
  );
  if (resolvedField) {
    nb.targetField = resolvedField;
  }

  const normalizedSource = normalizeFieldSource(nb.source);
  if (normalizedSource) {
    nb.source = normalizedSource;
  } else {
    const stateKey = pickNonEmptyString(nb.stateKey, nb.stateName);
    nb.source = stateKey
      ? { kind: "state_var", stateKey }
      : { kind: "literal", value: nb.value !== undefined ? String(nb.value) : "" };
  }

  return nb;
}

function normalizeArgSourceBinding(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const nb = stripNullishFields(raw);
  const argName = pickNonEmptyString(nb.argName, nb.paramName, nb.name, nb.targetField);
  const normalizedSource = normalizeFieldSource(nb.source);
  const stateKey = pickNonEmptyString(nb.stateKey, nb.stateName);
  const source =
    normalizedSource ??
    (stateKey
      ? { kind: "state_var", stateKey }
      : { kind: "literal", value: nb.value !== undefined ? String(nb.value) : "" });
  return {
    argName: argName ?? "",
    source,
  };
}

export function normalizeActionStepItem(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);
  const resolvedType = normalizeActionStepType(next);
  if (resolvedType) {
    next.type = resolvedType;
  }

  if (typeof next.order === "string") {
    const parsedOrder = Number(next.order.trim());
    if (Number.isFinite(parsedOrder)) next.order = parsedOrder;
    else delete next.order;
  }

  if (next.loopSteps === undefined && next.loopBody !== undefined) {
    next.loopSteps = next.loopBody;
  }
  delete next.loopBody;

  for (const fieldSrcKey of [
    "stateValueSource",
    "hookValueSource",
    "authEmailSource",
    "authPasswordSource",
    "authNameSource",
    "authOrgIdSource",
    "storageValueSource",
    "returnValueSource",
    "queryParamValueSource",
    "variableSource",
    "loopSource",
  ] as const) {
    if (next[fieldSrcKey] !== undefined) {
      const normalized = normalizeFieldSource(next[fieldSrcKey]);
      if (normalized) next[fieldSrcKey] = normalized;
      else delete next[fieldSrcKey];
    }
  }

  for (const bindingKey of [
    "hookBindings",
    "transformBindings",
    "websocketBindings",
    "webrtcBindings",
    "statePayloadBindings",
  ] as const) {
    const parsed = parseJsonIfString(next[bindingKey]);
    if (Array.isArray(parsed)) {
      next[bindingKey] = parsed.map(normalizeArgSourceBinding);
    }
  }

  const parsedPathBindings = parseJsonIfString(next.pathParamBindings);
  if (Array.isArray(parsedPathBindings)) {
    next.pathParamBindings = parsedPathBindings.map((b) => {
      if (!isPlainObject(b)) return b;
      const nb = stripNullishFields(b);
      const paramName = pickNonEmptyString(nb.paramName, nb.name, nb.key);
      const source = normalizeFieldSource(nb.source) ?? { kind: "literal", value: "" };
      return { paramName: paramName ?? "", source };
    });
  }

  const parsedQueryBindings = parseJsonIfString(next.queryParamBindings);
  if (Array.isArray(parsedQueryBindings)) {
    next.queryParamBindings = parsedQueryBindings.map((b) => {
      if (!isPlainObject(b)) return b;
      const nb = stripNullishFields(b);
      const key = pickNonEmptyString(nb.key, nb.paramName, nb.name);
      const source = normalizeFieldSource(nb.source) ?? { kind: "literal", value: "" };
      return { key: key ?? "", source };
    });
  }

  const parsedQueryUpdates = parseJsonIfString(next.queryParamsUpdates);
  if (Array.isArray(parsedQueryUpdates)) {
    next.queryParamsUpdates = parsedQueryUpdates.map((u) => {
      if (!isPlainObject(u)) return u;
      const nu = stripNullishFields(u);
      const key = pickNonEmptyString(nu.key, nu.name, nu.paramName);
      if (key) nu.key = key;
      if (nu.valueSource !== undefined) {
        const normalized = normalizeFieldSource(nu.valueSource);
        if (normalized) nu.valueSource = normalized;
        else delete nu.valueSource;
      }
      return nu;
    });
  }

  if (typeof next.stateTargetKind === "string") {
    const k = normalizeStepKey(next.stateTargetKind);
    if (k === "section" || k === "page" || k === "component" || k === "local_state") {
      next.stateTargetKind = "local";
    } else if (k === "zustand" || k === "state_store" || k === "global" || k === "store_state") {
      next.stateTargetKind = "store";
    } else {
      next.stateTargetKind = k;
    }
  }

  if (typeof next.navType === "string") {
    const nt = normalizeStepKey(next.navType);
    if (nt === "internal" || nt === "url" || nt === "path" || nt === "external") {
      next.navType = next.targetPageId ? "page" : "route";
    } else {
      next.navType = nt;
    }
  }

  if (typeof next.navCondition === "string") {
    const nc = normalizeStepKey(next.navCondition);
    if (nc === "always" || nc === "immediate") next.navCondition = "direct";
    else if (nc === "success") next.navCondition = "on_success";
    else if (nc === "error" || nc === "failure") next.navCondition = "on_error";
    else next.navCondition = nc;
  }

  if (typeof next.notifyType === "string") {
    const nt = normalizeStepKey(next.notifyType);
    if (nt === "banner" || nt === "snackbar" || nt === "message") next.notifyType = "toast";
    else next.notifyType = nt;
  }

  if (typeof next.notifyLevel === "string") {
    const nl = normalizeStepKey(next.notifyLevel);
    if (nl === "warn") next.notifyLevel = "warning";
    else if (nl === "danger" || nl === "destructive" || nl === "err") next.notifyLevel = "error";
    else if (nl === "ok") next.notifyLevel = "success";
    else next.notifyLevel = nl;
  }

  const parsedBindings = parseJsonIfString(next.requestBindings);
  if (Array.isArray(parsedBindings)) {
    next.requestBindings = parsedBindings.map(normalizeRequestBinding);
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
    const nested = parseJsonIfString(next[nestedKey]);
    if (Array.isArray(nested)) {
      next[nestedKey] = nested.map(normalizeActionStepItem);
    }
  }

  const parsedParallelBranches = parseJsonIfString(next.parallelBranches);
  if (Array.isArray(parsedParallelBranches)) {
    next.parallelBranches = parsedParallelBranches.map((branch, idx) => {
      if (!isPlainObject(branch)) return branch;
      const nb = stripNullishFields(branch);
      const rawBranchSteps = parseJsonIfString(nb.steps);
      return {
        id: pickNonEmptyString(nb.id) || `branch-${idx + 1}`,
        label: pickNonEmptyString(nb.label, nb.name) || `Branch ${idx + 1}`,
        steps: Array.isArray(rawBranchSteps)
          ? rawBranchSteps.map(normalizeActionStepItem)
          : [],
      };
    });
  }

  return next;
}

export function normalizeWebPageActionObject(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const na = stripNullishFields(raw);
  const actionName = pickNonEmptyString(na.name, na.actionName, na.label, na.title);
  if (actionName) na.name = actionName;

  if (typeof na.event !== "string" || !na.event.trim()) {
    const triggerAlias = pickNonEmptyString(na.trigger, na.eventName, na.on);
    if (triggerAlias) {
      na.event = normalizeWebPageActionTriggerEvent(triggerAlias) ?? triggerAlias;
    } else {
      delete na.event;
    }
  } else {
    na.event = normalizeWebPageActionTriggerEvent(na.event) ?? na.event;
  }

  if (typeof na.scope === "string") {
    const sc = normalizeStepKey(na.scope);
    if (sc === "page" || sc === "global" || sc === "local") na.scope = "section";
    else if (sc === "row" || sc === "list_item") na.scope = "item";
    else na.scope = sc;
  }

  if (typeof na.navigationType === "string") {
    const nt = normalizeStepKey(na.navigationType);
    if (nt === "push" || nt === "replace" || nt === "programmatic") na.navigationType = "router";
    else if (nt === "anchor" || nt === "a" || nt === "href") na.navigationType = "link";
    else na.navigationType = nt;
  }

  if (isPlainObject(na.effectConfig)) {
    const ec = stripNullishFields(na.effectConfig);
    if (Array.isArray(ec.variableMappings)) {
      ec.variableMappings = ec.variableMappings.map((m) => {
        if (!isPlainObject(m)) return m;
        const nm = stripNullishFields(m);
        if (!pickNonEmptyString(nm.id)) {
          nm.id = generateCanvasId("evm");
        }
        return nm;
      });
    }
    na.effectConfig = ec;
  }

  if (isPlainObject(na.sseConfig)) {
    const sc = stripNullishFields(na.sseConfig);
    if (sc.retryDelayMs === undefined && typeof sc.retryDelay === "number") {
      sc.retryDelayMs = sc.retryDelay;
    }
    if (sc.eventFilters === undefined && Array.isArray(sc.eventTypes)) {
      sc.eventFilters = sc.eventTypes;
    }
    delete sc.retryDelay;
    delete sc.eventTypes;
    na.sseConfig = sc;
  }

  if (isPlainObject(na.wsConfig)) {
    const wc = stripNullishFields(na.wsConfig);
    if (wc.heartbeatIntervalMs === undefined && typeof wc.heartbeatInterval === "number") {
      wc.heartbeatIntervalMs = wc.heartbeatInterval;
    }
    delete wc.heartbeatInterval;
    na.wsConfig = wc;
  }

  if (isPlainObject(na.webRtcConfig)) {
    const rc = stripNullishFields(na.webRtcConfig);
    if (rc.signalingServerUrl === undefined && typeof rc.signalingServer === "string") {
      rc.signalingServerUrl = rc.signalingServer;
    }
    delete rc.signalingServer;
    na.webRtcConfig = rc;
  }

  let rawSteps = parseJsonIfString(na.actionSteps ?? na.steps);
  if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
  if (Array.isArray(rawSteps)) {
    na.actionSteps = rawSteps.map(normalizeActionStepItem);
  }
  return na;
}

export const COMPONENT_TYPE_ALIASES: Record<string, string> = {
  status: "badge",
  pill: "badge",
  tag: "badge",
  banner: "alert",
  heading: "text",
  title: "text",
  paragraph: "text",
  panel: "card",
  container: "card",
  form: "card",
  json: "code",
  list: "table",
  loader: "skeleton",
  loading: "spinner",
  link: "button",
  btn: "button",
};

/**
 * Preprocesses raw LLM arguments for `upsert_web_page_section` so common field aliases,
 * camelCase step types, stringified JSON collections, and `null` optional values normalize cleanly.
 */
export function normalizeUpsertWebPageSectionInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const resolvedPageId = pickNonEmptyString(
    next.webPageNodeId,
    next.pageId,
    next.nodeId,
    next.webPageId,
  );
  if (resolvedPageId) next.webPageNodeId = resolvedPageId;

  const resolvedSectionId = pickNonEmptyString(next.sectionId, next.secId);
  if (resolvedSectionId) next.sectionId = resolvedSectionId;

  const resolvedSectionName = pickNonEmptyString(
    next.name,
    next.label,
    next.sectionName,
    next.title,
  );
  if (resolvedSectionName) next.name = resolvedSectionName;

  const parsedStates = parseJsonIfString(next.stateObjects);
  if (Array.isArray(parsedStates)) {
    next.stateObjects = parsedStates.map((st) => {
      if (!isPlainObject(st)) return st;
      const ns = stripNullishFields(st, new Set(["defaultValue"]));
      const stateName = pickNonEmptyString(ns.name, ns.stateName, ns.key, ns.label);
      if (stateName) ns.name = stateName;
      if (typeof ns.type !== "string" || !ns.type.trim()) {
        const typeAlias = pickNonEmptyString(ns.valueType);
        if (typeAlias) ns.type = typeAlias;
        else delete ns.type;
      }
      if (ns.defaultValue === undefined && ns.initialValue !== undefined) {
        ns.defaultValue = ns.initialValue;
      }
      return ns;
    });
  }

  let rawActions = parseJsonIfString(next.actions ?? next.action);
  if (isPlainObject(rawActions)) {
    rawActions = [rawActions];
  }
  if (Array.isArray(rawActions)) {
    next.actions = rawActions.map(normalizeWebPageActionObject);
  }

  const parsedComponents = parseJsonIfString(next.componentBindings);
  if (Array.isArray(parsedComponents)) {
    next.componentBindings = parsedComponents.map((comp) => {
      if (!isPlainObject(comp)) return comp;
      const nc = stripNullishFields(comp);
      const rawComp = pickNonEmptyString(nc.component, nc.componentType, nc.type);
      if (rawComp) {
        const lower = rawComp.toLowerCase();
        nc.component = COMPONENT_TYPE_ALIASES[lower] ?? lower;
      }
      const parsedProps = parseJsonIfString(nc.propMappings ?? nc.props);
      if (isPlainObject(parsedProps)) {
        const rawExtra = parseJsonIfString(parsedProps.extraProps);
        if (isPlainObject(rawExtra)) {
          const normalizedExtra: Record<string, unknown> = {};
          for (const [k, rawVal] of Object.entries(rawExtra)) {
            const key = k.trim();
            if (!key) continue;
            if (isPlainObject(rawVal) && typeof rawVal.mode === "string") {
              normalizedExtra[key] = {
                ...rawVal,
                value: rawVal.value !== undefined ? String(rawVal.value) : "",
              };
            } else if (typeof rawVal === "boolean") {
              normalizedExtra[key] = {
                mode: "inline",
                value: rawVal ? "true" : "false",
                valueType: "boolean",
              };
            } else if (typeof rawVal === "number") {
              normalizedExtra[key] = {
                mode: "inline",
                value: String(rawVal),
                valueType: "number",
              };
            } else if (typeof rawVal === "string") {
              normalizedExtra[key] = {
                mode: "inline",
                value: rawVal,
                valueType: "string",
              };
            }
          }
          parsedProps.extraProps = normalizedExtra;
        }
        nc.propMappings = parsedProps;
      }
      const parsedElements = parseJsonIfString(nc.elements);
      if (Array.isArray(parsedElements)) {
        nc.elements = parsedElements.map((el) => {
          if (!isPlainObject(el)) return el;
          const nel = stripNullishFields(el);
          const rawElType = pickNonEmptyString(nel.elementType, nel.componentType, nel.component, nel.type);
          if (rawElType) {
            const lower = rawElType.toLowerCase();
            nel.elementType = COMPONENT_TYPE_ALIASES[lower] ?? lower;
          }
          return nel;
        });
      }
      return nc;
    });
  }

  const parsedHookRefs = parseJsonIfString(next.hookRefs ?? next.includedHooks);
  if (Array.isArray(parsedHookRefs)) {
    next.hookRefs = parsedHookRefs.map((ref) => {
      if (typeof ref === "string") {
        return { hookName: ref.trim() };
      }
      if (!isPlainObject(ref)) return ref;
      const nr = stripNullishFields(ref);
      const hookName = pickNonEmptyString(nr.hookName, nr.name);
      if (hookName) nr.hookName = hookName;
      return nr;
    });
  }

  const parsedLocalHooks = parseJsonIfString(next.localHooks ?? next.hooks);
  if (Array.isArray(parsedLocalHooks)) {
    next.localHooks = parsedLocalHooks.map((h) => {
      if (!isPlainObject(h)) return h;
      const nh = stripNullishFields(h);
      const name = pickNonEmptyString(nh.name, nh.hookName, nh.label);
      if (name) nh.name = name;
      const hookType = pickNonEmptyString(nh.hookType, nh.type);
      if (hookType) nh.hookType = hookType;
      const effectiveType = typeof nh.hookType === "string" ? nh.hookType : "useState";
      if (
        effectiveType === "useState" &&
        typeof nh.name === "string" &&
        /^use(?=[A-Z_])/.test(nh.name.trim())
      ) {
        const rawTrimmed = nh.name.trim();
        const stripped = rawTrimmed.replace(/^use(?=[A-Z_])/, "").replace(/^_+/, "");
        if (stripped) {
          const cleanName = stripped.charAt(0).toLowerCase() + stripped.slice(1);
          nh.name = cleanName;
          const rawDerivedSetter = `set${rawTrimmed.charAt(0).toUpperCase()}${rawTrimmed.slice(1)}`;
          if (typeof nh.setterName === "string" && nh.setterName.trim() === rawDerivedSetter) {
            nh.setterName = `set${cleanName.charAt(0).toUpperCase()}${cleanName.slice(1)}`;
          }
        }
      }
      return nh;
    });
  }

  return next;
}

const frontendFieldSourceInputSchema = z
  .object({ kind: z.string() })
  .passthrough()
  .describe(
    "Value mapping source. Kinds: 'state_var' ({ kind: 'state_var', stateKey, sourceType: 'local' | 'store', storeName? }) to read bound local useState hooks or Zustand store fields (use for submit/auth/API steps); 'event_target' ({ kind: 'event_target', targetRef: 'currentTarget' | 'target' | 'event', propPath }) ONLY for DOM event/element properties during change/input/keydown (e.g. propPath: 'value', 'checked', 'dataset.id', 'key') or 'formData.<field>' on uncontrolled <form> submit (NEVER e.currentTarget.email); 'prev_response' ({ kind: 'prev_response', stepId, fieldPath }); 'literal' ({ kind: 'literal', value }, e.g. value: '' to clear/reset a string state — do not wrap strings in extra quotes); 'route_param' | 'query_param' ({ paramName }); 'local_storage' | 'session_storage' ({ key }).",
  );

const functionSchemaFieldInputSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string(),
  required: z.boolean().optional(),
  isArray: z.boolean().optional(),
  description: z.string().optional(),
});

const stepFunctionRefInputSchema = z.object({
  name: z.string(),
  importPath: z.string(),
  signature: z.string().optional(),
  isGlobal: z.boolean().optional(),
  inputSchema: z.array(functionSchemaFieldInputSchema).optional(),
  returnSchema: z.array(functionSchemaFieldInputSchema).optional(),
});

const argSourceBindingInputSchema = z.object({
  argName: z.string(),
  source: frontendFieldSourceInputSchema,
});

const webPageActionLeafStepInputSchema = z.object({
  id: z.string().optional(),
  order: z.number().optional(),
  type: z
    .enum([
      "api_call",
      "auth",
      "state_mutation",
      "hook_call",
      "navigation",
      "notification",
      "reset_form",
      "update_query_params",
      "transform",
      "browser_storage",
      "storage_put",
      "websocket_emit",
      "webrtc_emit",
      "condition",
      "loop",
      "parallel",
      "try_catch",
      "variable",
      "early_return",
    ])
    .describe("Declarative WebPageNode action step type (no custom_code)"),
  name: z.string().optional(),
  description: z.string().optional(),
  edgeId: z.string().optional(),

  // api_call (method/route are input resolution aliases stripped before Convex)
  serviceNodeId: z.string().optional(),
  endpointId: z.string().optional(),
  method: z.string().optional(),
  route: z.string().optional(),
  requestBindings: z
    .array(
      z.object({
        id: z.string().optional(),
        slot: z.enum(["header", "path_param", "query_param", "body"]),
        targetField: z.string(),
        source: frontendFieldSourceInputSchema,
      }),
    )
    .optional(),

  // storage_put
  storageNodeId: z.string().optional(),
  storageRefNodeId: z.string().optional(),
  storageServiceNodeId: z.string().optional(),
  bucketId: z.string().optional(),
  bucketName: z.string().optional(),
  presignedUrlSource: z
    .object({ stepId: z.string(), fieldPath: z.string() })
    .optional(),
  fileSource: z
    .object({
      kind: z.enum(["state_var", "user_input"]),
      key: z.string(),
      sourceType: z.enum(["store", "local"]).optional(),
      storeNodeId: z.string().optional(),
      storeName: z.string().optional(),
    })
    .optional(),
  contentType: z.string().optional(),

  // state_mutation
  stateTargetKind: z.enum(["local", "store"]).optional(),
  stateStoreNodeId: z.string().optional(),
  stateKey: z.string().optional(),
  stateUpdateType: z
    .string()
    .optional()
    .describe("State mutation / reducer dispatch action (should match stateActionName for store targets)"),
  stateReducerName: z
    .string()
    .optional()
    .describe("Target field's reducer name on the StateStoreNode (e.g. 'messages_reducer')"),
  stateActionName: z
    .string()
    .optional()
    .describe("Reducer action to dispatch for the target StateStoreNode field (e.g. 'set', 'replace', 'append', 'toggle', 'reset', or custom action)"),
  stateTargetFieldId: z
    .string()
    .optional()
    .describe("Target field ID on the StateStoreNode"),
  stateValueSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Value source for state_mutation (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
    ),
  statePayloadBindings: z
    .array(argSourceBindingInputSchema)
    .optional()
    .describe(
      "Structured payload field bindings matching the target StateStore field's reducerInputFields (e.g. [{ argName: 'content', source: { kind: 'state_var', stateKey: 'chatInput', sourceType: 'local' } }]).",
    ),

  // hook_call
  hookNodeId: z
    .string()
    .optional()
    .describe(
      "Prefer 'local:section:<sectionId>' (or 'local:page:<pageId>') for WebPage localHooks; use a shared HookNode ID ONLY for complex reusable custom hooks on a HookNode",
    ),
  hookId: z.string().optional(),
  hookName: z.string().optional(),
  hookScope: z.enum(["app", "zone"]).optional(),
  hookType: z.string().optional(),
  hookCallMode: z.enum(["setter", "dispatch", "call"]).optional(),
  hookSetterName: z.string().optional(),
  hookActionName: z.string().optional(),
  hookValueSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Value source for hook_call setter/dispatch (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
    ),
  hookBindings: z.array(argSourceBindingInputSchema).optional(),

  // shared outputVariable (hook_call, transform, variable, websocket_emit, webrtc_emit)
  outputVariable: z.string().optional(),

  // navigation
  navType: z.enum(["route", "page"]).optional(),
  targetRoute: z.string().optional(),
  targetPageId: z.string().optional(),
  navCondition: z.enum(["direct", "on_success", "on_error"]).optional(),
  navMethod: z
    .enum(["router_push", "router_replace", "history_push", "history_replace"])
    .optional(),
  pathParamBindings: z
    .array(z.object({ paramName: z.string(), source: frontendFieldSourceInputSchema }))
    .optional(),
  queryParamBindings: z
    .array(z.object({ key: z.string(), source: frontendFieldSourceInputSchema }))
    .optional(),

  // notification
  notifyType: z.enum(["toast", "alert"]).optional(),
  notifyMessage: z.string().optional(),
  notifyLevel: z.enum(["success", "error", "info", "warning"]).optional(),

  // reset_form
  formTarget: z.string().optional(),

  // update_query_params
  queryParamKey: z.string().optional(),
  queryParamMode: z.enum(["set", "remove", "toggle"]).optional(),
  queryParamValueSource: frontendFieldSourceInputSchema.optional(),
  queryParamNavMode: z.enum(["replace", "push"]).optional(),
  queryParamScroll: z.boolean().optional(),
  queryParamsUpdates: z
    .array(
      z.object({
        key: z.string(),
        mode: z.enum(["set", "remove", "toggle"]),
        valueSource: frontendFieldSourceInputSchema.optional(),
      }),
    )
    .optional(),

  // transform (+ functionRef shared with websocket_emit/webrtc_emit)
  transformerNodeId: z.string().optional(),
  transformerRefNodeId: z.string().optional(),
  transformerName: z.string().optional(),
  functionRef: stepFunctionRefInputSchema.optional(),
  transformBindings: z.array(argSourceBindingInputSchema).optional(),
  responseSource: z
    .object({ stepId: z.string(), fieldPath: z.string().optional() })
    .optional(),

  // browser_storage
  browserStorageNodeId: z.string().optional(),
  storageEngine: z.enum(["localStorage", "sessionStorage"]).optional(),
  storageOperation: z.enum(["set", "remove", "clear", "toggle", "append"]).optional(),
  storageKey: z.string().optional(),
  storageValueSource: frontendFieldSourceInputSchema.optional(),

  // websocket_emit
  websocketNodeId: z.string().optional(),
  websocketEmitterId: z.string().optional(),
  websocketEmitterName: z.string().optional(),
  websocketBindings: z.array(argSourceBindingInputSchema).optional(),

  // webrtc_emit
  webrtcNodeId: z.string().optional(),
  webrtcEmitterId: z.string().optional(),
  webrtcEmitterName: z.string().optional(),
  webrtcBindings: z.array(argSourceBindingInputSchema).optional(),

  // variable
  variableOperation: z.enum(["declare", "mutate"]).optional(),
  declarationKind: z.enum(["const", "let"]).optional(),
  variableOperator: z.enum(["=", "+=", "-=", "push"]).optional(),
  variableDataType: z.string().optional(),
  variableMutationKind: z.enum(["variable", "property", "array_push"]).optional(),
  variablePropertyPath: z.string().optional(),
  variableSource: frontendFieldSourceInputSchema.optional(),

  // early_return
  returnValueSource: frontendFieldSourceInputSchema.optional(),
});

export const webPageActionStepInputSchema = webPageActionLeafStepInputSchema.extend({
  // condition
  conditionExpr: z.string().optional(),
  thenSteps: z.array(webPageActionLeafStepInputSchema).optional(),
  elseSteps: z.array(webPageActionLeafStepInputSchema).optional(),

  // auth
  authNodeId: z.string().optional(),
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
    .optional(),
  authProvider: z.string().optional(),
  authEmailSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Email source for signInWithEmail/signUpWithEmail. Bind to form hook/state via { kind: 'state_var', stateKey: 'email', sourceType: 'local' } (or sourceType: 'store' + storeName). Do NOT use event_target e.currentTarget.email.",
    ),
  authPasswordSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Password source for signInWithEmail/signUpWithEmail. Bind to form hook/state via { kind: 'state_var', stateKey: 'password', sourceType: 'local' } (or sourceType: 'store' + storeName). Do NOT use event_target e.currentTarget.password.",
    ),
  authNameSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Display name source for signUpWithEmail. Bind to form hook/state via { kind: 'state_var', stateKey: 'name', sourceType: 'local' } (or sourceType: 'store' + storeName).",
    ),
  authOrgIdSource: frontendFieldSourceInputSchema
    .optional()
    .describe(
      "Organization ID source for setActiveOrg/leaveOrg (e.g. { kind: 'state_var', stateKey: 'organizationId', sourceType: 'store' } or route_param/prev_response).",
    ),
  authCallbackUrl: z.string().optional(),
  authOutputVariable: z.string().optional(),
  enableOnExecuting: z.boolean().optional(),
  onExecutingSteps: z.array(webPageActionLeafStepInputSchema).optional(),
  enableOnSuccess: z.boolean().optional(),
  onSuccessSteps: z.array(webPageActionLeafStepInputSchema).optional(),
  enableOnError: z.boolean().optional(),
  onErrorSteps: z.array(webPageActionLeafStepInputSchema).optional(),

  // loop
  loopKind: z.enum(["for_each", "while", "for"]).optional(),
  loopSource: frontendFieldSourceInputSchema.optional(),
  iteratorVariable: z.string().optional(),
  loopConditionExpr: z.string().optional(),
  loopForStart: z.number().optional(),
  loopForEnd: z.number().optional(),
  loopForStep: z.number().optional(),
  loopMaxIterations: z.number().optional(),
  loopSteps: z.array(webPageActionLeafStepInputSchema).optional(),

  // try_catch
  trySteps: z.array(webPageActionLeafStepInputSchema).optional(),
  catchSteps: z.array(webPageActionLeafStepInputSchema).optional(),
  catchErrorVariable: z.string().optional(),

  // parallel
  failureMode: z.enum(["all", "allSettled"]).optional(),
  parallelBranches: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string().optional(),
        steps: z.array(webPageActionLeafStepInputSchema),
      }),
    )
    .optional(),
});

export const webPageStateObjectInputSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string().default("string"),
  isArray: z.boolean().optional(),
  defaultValue: z
    .union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(z.unknown()),
      z.record(z.string(), z.unknown()),
    ])
    .optional(),
  description: z.string().optional(),
  storeId: z.string().optional().describe("Existing Zustand StateStoreNode ID"),
  storeNodeId: z.string().optional(),
  storeName: z.string().optional(),
  fieldId: z.string().optional().describe("Existing field ID inside the StateStoreNode"),
  storeFieldId: z.string().optional(),
  customTypeId: z.string().optional().describe("TypesNode item ID or type-entity-<entityId>"),
  renderConfig: z
    .object({
      enabled: z.boolean().optional(),
      component: z.string().optional(),
      variant: z.string().optional(),
      label: z.string().optional(),
      prefix: z.string().optional(),
      suffix: z.string().optional(),
      fallbackText: z.string().optional(),
      formatter: z.string().optional(),
    })
    .passthrough()
    .optional(),
});

export const visibilityRuleInputSchema = z.object({
  mode: z.enum(["always", "state_truthy", "state_falsy", "equals", "not_equals", "expression"]),
  stateName: z.string().optional(),
  storeName: z.string().optional(),
  compareValue: z.string().optional(),
  expression: z.string().optional(),
  studioHidden: z.boolean().optional(),
});

export const componentElementBindingInputSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().optional(),
    elementType: z.string().optional(),
    label: z.string().optional(),
    placeholder: z.string().optional(),
    variant: z.string().optional(),
    valueStateName: z.string().optional(),
    valueStateId: z.string().optional(),
    valueStoreName: z.string().optional(),
    valueSourceType: z.enum(["store", "local"]).optional(),
    actionId: z.string().optional(),
    actionName: z.string().optional(),
    triggerEvent: z.string().optional(),
    disabledStateName: z.string().optional(),
    disabledStoreName: z.string().optional(),
    loadingStateName: z.string().optional(),
    loadingStoreName: z.string().optional(),
    propMappings: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const webPageActionInputSchema = z.object({
  id: z.string().optional(),
  name: z
    .string()
    .describe(
      "Canonical camelCase action name (`handle<Subject><Event>`), e.g. 'handleNameChange', 'handleSubmit', 'handleLoginSubmit', 'handleDeleteClick', 'handleMount'",
    ),
  event: z
    .enum(WEB_PAGE_EVENTS)
    .optional()
    .describe(
      "Trigger event: 'click', 'submit', 'change', 'onMount', 'unmount', 'effect', 'interval', 'paramChange', 'visibilityChange', 'beforeUnload', 'focus', 'blur', 'hover', 'drag', 'dblclick', 'keydown', 'keyup', 'mouseenter', 'mouseleave', 'navigateToPage'",
    ),
  description: z.string().optional(),
  navigationType: z.enum(["link", "router"]).optional(),
  navigationCondition: z.enum(["direct", "on_success", "on_condition", "on_error"]).optional(),
  conditionCode: z.string().optional(),
  targetRoute: z.string().optional(),
  targetPageId: z.string().optional(),
  mountConfig: z
    .object({
      strategy: z.enum(["client", "ssr"]).optional(),
      cacheMode: z.enum(["no-store", "force-cache", "revalidate"]).optional(),
      revalidateSeconds: z.number().optional(),
    })
    .optional(),
  effectConfig: z
    .object({
      dependencies: z.array(z.string()).optional(),
      variableMappings: z
        .array(
          z.object({
            id: z.string().optional(),
            source: z.enum(["section_state", "store", "param", "custom"]),
            variableName: z.string(),
            displayName: z.string().optional(),
            varType: z.string().optional(),
            sectionId: z.string().optional(),
            sectionName: z.string().optional(),
            storeId: z.string().optional(),
            storeName: z.string().optional(),
            paramKey: z.string().optional(),
          }),
        )
        .optional(),
      debounceMs: z.number().optional(),
    })
    .optional(),
  intervalConfig: z
    .object({
      intervalMs: z.number(),
      runImmediately: z.boolean().optional(),
    })
    .optional(),
  paramChangeConfig: z
    .object({
      watchPathParams: z.array(z.string()).optional(),
      watchQueryParams: z.array(z.string()).optional(),
    })
    .optional(),
  unmountConfig: z
    .object({
      scope: z.enum(["page", "section"]).optional(),
      keepalive: z.boolean().optional(),
      resetStoreNodeIds: z.array(z.string()).optional(),
      triggerEndpointId: z.string().optional(),
    })
    .optional(),
  sseConfig: z
    .object({
      reconnectStrategy: z.string().optional(),
      maxRetries: z.number().optional(),
      retryDelayMs: z.number().optional(),
      eventFilters: z.array(z.string()).optional(),
      withCredentials: z.boolean().optional(),
    })
    .optional(),
  wsConfig: z
    .object({
      payloadFormat: z.string().optional(),
      heartbeatIntervalMs: z.number().optional(),
      autoReconnect: z.boolean().optional(),
    })
    .optional(),
  webRtcConfig: z
    .object({
      signalingServerUrl: z.string().optional(),
      peerRole: z.string().optional(),
      audioConstraints: z.boolean().optional(),
      videoConstraints: z.boolean().optional(),
      dataChannel: z.boolean().optional(),
    })
    .optional(),
  pollingConfig: z
    .object({
      intervalMs: z.number().optional(),
      maxRounds: z.number().optional(),
      stopOnError: z.boolean().optional(),
    })
    .optional(),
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
    .optional(),
  timingConfig: z
    .object({
      mode: z.enum(["none", "debounce", "throttle"]),
      delayMs: z.number(),
    })
    .optional(),
  actionSteps: z.array(webPageActionStepInputSchema).optional(),
});

export const webPageComponentBindingInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  label: z.string().optional(),
  component: z
    .string()
    .default("card")
    .describe(
      "Shadcn component type: 'badge', 'card', 'button', 'switch', 'checkbox', 'progress', 'input', 'alert', 'avatar', 'skeleton', 'table', 'code', 'text', 'sidebar', 'topbar', 'chat', 'spinner', 'textarea', 'select', 'tabs', 'label'",
    ),
  variant: z.string().optional(),
  stateName: z.string().optional().describe("Matches stateObjects[].name OR localHooks[].name (not for buttons)"),
  valueSourceType: z.enum(["store", "local"]).optional(),
  valueStoreName: z.string().optional(),
  disabledStateName: z.string().optional().describe("Boolean state for disabled prop"),
  disabledStoreName: z.string().optional(),
  loadingStateName: z.string().optional().describe("Boolean state for loading spinner"),
  loadingStoreName: z.string().optional(),
  actionName: z.string().optional().describe("Matches actions[].name in this section"),
  triggerEvent: z.string().optional(),
  description: z.string().optional(),
  visibilityRule: visibilityRuleInputSchema.optional(),
  elements: z.array(componentElementBindingInputSchema).optional(),
  propMappings: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Props: labelBinding, valueBinding, onChangeActionId, buttonSize, extraProps ({ variant, className, disabled, loading, 'data-*', 'aria-*' }), sidebarTitle/sidebarGroups, topbarTitle, chat*"),
});

export const upsertWebPageSectionBaseSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Existing WebPage node ID (e.g. 'page-...'), not a handle ID"),
  sectionId: z.string().optional().describe("Existing sectionId to update, or omit to add section"),
  name: z.string().describe("Section title, e.g. 'Hero', 'Login Form', 'Orders Table', 'App Sidebar'"),
  description: z.string().optional(),
  uiPrompt: z.string().optional(),
  images: z.array(z.string()).optional().describe("Reference mockup image URLs or data URLs"),
  primaryImageUrl: z.string().optional().describe("Primary reference mockup image URL"),
  libraries: z.array(z.string()).optional().describe("npm package names attached to this section"),
  renderMode: z.enum(["server", "client"]).optional(),
  loadStrategy: z.enum(["eager", "dynamic", "dynamic-no-ssr"]).optional(),
  removeStateNames: z
    .array(z.string())
    .optional()
    .describe("Optional stateObjects[].name values to remove from this section"),
  clearStateObjects: z
    .boolean()
    .optional()
    .describe("Set true to remove all existing stateObjects from this section"),
  hookRefs: z
    .array(
      z.object({
        hookNodeId: z.string().optional().describe("Shared App/Zone HookNode ID"),
        hookId: z.string().optional().describe("Hook item ID inside the HookNode"),
        hookName: z.string().optional().describe("Hook name to resolve against accessible HookNodes"),
        hookType: z.string().optional(),
        hookScope: z.enum(["app", "zone"]).optional(),
      }),
    )
    .optional()
    .describe("Shared App/Zone HookNode items to include in this section (wires hook-out -> section-hook-in)"),
  removeHookRefNames: z
    .array(z.string())
    .optional()
    .describe("Optional hookRefs[].hookName values to remove from this section"),
  removeHookRefIds: z
    .array(z.string())
    .optional()
    .describe("Optional hookRefs[].hookId values to remove from this section"),
  clearHookRefs: z
    .boolean()
    .optional()
    .describe("Set true to remove all existing hookRefs from this section"),
  localHooks: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().describe("Variable or hook name, e.g. 'filterText', 'filteredItems', 'inputRef'"),
        hookType: reactHookTypeSchema.default("useState"),
        description: z.string().optional(),
        valueType: z.string().optional(),
        setterName: z.string().optional(),
        initialValue: z.string().optional(),
        deps: z.array(z.string()).optional(),
        effectTrigger: z.enum(["mount", "deps", "render"]).optional(),
        providerName: z.string().optional(),
        actions: z
          .array(hookReducerActionSchema.extend({ id: z.string().optional() }))
          .optional(),
        inputParams: z
          .array(
            z.object({
              id: z.string().optional(),
              name: z.string(),
              type: z.string(),
              required: z.boolean().optional(),
              defaultValue: z.string().optional(),
              description: z.string().optional(),
            }),
          )
          .optional(),
        returnSchema: z
          .array(
            z.object({
              id: z.string().optional(),
              name: z.string(),
              type: z.string(),
              required: z.boolean().optional(),
              description: z.string().optional(),
            }),
          )
          .optional(),
        logicMode: z.enum(["natural_language", "code", "steps"]).optional(),
        prompt: z.string().optional(),
        code: z.string().optional(),
        actionSteps: z.array(webPageActionStepInputSchema).optional(),
        hasCleanup: z.boolean().optional(),
        cleanupMode: z.enum(["natural_language", "code", "steps"]).optional(),
        cleanupPrompt: z.string().optional(),
        cleanupCode: z.string().optional(),
        cleanupSteps: z.array(webPageActionStepInputSchema).optional(),
      }),
    )
    .optional()
    .describe("Section-scoped React hooks (useState, useMemo, useCallback, useRef, useReducer, useEffect, useContext, etc.) — prefer this for single-page form inputs, UI toggles, drafts, refs, and local effects"),
  removeLocalHookNames: z
    .array(z.string())
    .optional()
    .describe("Optional localHooks[].name values to remove from this section"),
  clearLocalHooks: z
    .boolean()
    .optional()
    .describe("Set true to remove all existing localHooks from this section"),
  stateObjects: z
    .array(webPageStateObjectInputSchema)
    .optional()
    .describe("UI-rendered slices of a shared cross-page/layout/multi-section Zustand StateStoreNode (do NOT use for single-page form inputs or ephemeral UI toggles)"),
  actions: z.array(webPageActionInputSchema).optional(),
  componentBindings: z.array(webPageComponentBindingInputSchema).optional(),
});

export type UpsertWebPageSectionInput = z.infer<typeof upsertWebPageSectionBaseSchema>;

function pickAllowedFields(
  obj: Record<string, unknown>,
  allowedKeys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

export function sanitizeFieldSourceForConvex(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) {
    return {
      kind: "literal",
      value: raw !== undefined && raw !== null ? String(raw) : "",
    };
  }
  const kind = typeof raw.kind === "string" ? raw.kind : "literal";
  switch (kind) {
    case "literal":
      return {
        kind: "literal",
        value: raw.value !== undefined && raw.value !== null ? String(raw.value) : "",
      };
    case "state_var":
      return {
        kind: "state_var",
        stateKey: typeof raw.stateKey === "string" ? raw.stateKey : "",
        ...(raw.sourceType === "store" || raw.sourceType === "local"
          ? { sourceType: raw.sourceType }
          : {}),
        ...(typeof raw.storeNodeId === "string" ? { storeNodeId: raw.storeNodeId } : {}),
        ...(typeof raw.storeName === "string" ? { storeName: raw.storeName } : {}),
        ...(typeof raw.fieldPath === "string" ? { fieldPath: raw.fieldPath } : {}),
      };
    case "prev_response":
      return {
        kind: "prev_response",
        stepId: typeof raw.stepId === "string" ? raw.stepId : "",
        fieldPath: typeof raw.fieldPath === "string" ? raw.fieldPath : "",
      };
    case "user_input":
      return {
        kind: "user_input",
        fieldName: typeof raw.fieldName === "string" ? raw.fieldName : "",
      };
    case "route_param":
      return {
        kind: "route_param",
        paramName: typeof raw.paramName === "string" ? raw.paramName : "",
      };
    case "query_param":
      return {
        kind: "query_param",
        paramName: typeof raw.paramName === "string" ? raw.paramName : "",
      };
    case "session_storage":
      return {
        kind: "session_storage",
        key: typeof raw.key === "string" ? raw.key : "",
      };
    case "event_target":
      return {
        kind: "event_target",
        ...(raw.targetRef === "currentTarget" ||
        raw.targetRef === "target" ||
        raw.targetRef === "event"
          ? { targetRef: raw.targetRef }
          : {}),
        propPath: typeof raw.propPath === "string" ? raw.propPath : "value",
      };
    case "local_storage":
      return {
        kind: "local_storage",
        key: typeof raw.key === "string" ? raw.key : "",
      };
    case "cookie":
      return {
        kind: "cookie",
        cookieName: typeof raw.cookieName === "string" ? raw.cookieName : "",
      };
    case "auth_token":
      return {
        kind: "auth_token",
        ...(raw.tokenType === "session" ||
        raw.tokenType === "cookie" ||
        raw.tokenType === "local_storage"
          ? { tokenType: raw.tokenType }
          : {}),
      };
    case "realtime_payload":
      return {
        kind: "realtime_payload",
        ...(typeof raw.fieldPath === "string" ? { fieldPath: raw.fieldPath } : {}),
      };
    default:
      return { kind: "literal", value: "" };
  }
}

function sanitizeFunctionSchemaFields(raw: unknown): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((f): f is Record<string, unknown> => isPlainObject(f))
    .map((f) => ({
      ...(typeof f.id === "string" ? { id: f.id } : {}),
      name: typeof f.name === "string" ? f.name : "",
      type: typeof f.type === "string" ? f.type : "string",
      ...(typeof f.required === "boolean" ? { required: f.required } : {}),
      ...(typeof f.isArray === "boolean" ? { isArray: f.isArray } : {}),
      ...(typeof f.description === "string" ? { description: f.description } : {}),
    }));
}

function sanitizeStepFunctionRef(raw: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const inputSchema = sanitizeFunctionSchemaFields(raw.inputSchema);
  const returnSchema = sanitizeFunctionSchemaFields(raw.returnSchema);
  return {
    name: typeof raw.name === "string" ? raw.name : "transform",
    importPath: typeof raw.importPath === "string" ? raw.importPath : "@workspace/transformers",
    ...(typeof raw.signature === "string" ? { signature: raw.signature } : {}),
    ...(typeof raw.isGlobal === "boolean" ? { isGlobal: raw.isGlobal } : {}),
    ...(inputSchema !== undefined ? { inputSchema } : {}),
    ...(returnSchema !== undefined ? { returnSchema } : {}),
  };
}

function sanitizeArgSourceBindings(raw: unknown): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((b): b is Record<string, unknown> => isPlainObject(b))
    .map((b) => ({
      argName: typeof b.argName === "string" ? b.argName : "",
      source: sanitizeFieldSourceForConvex(b.source),
    }));
}

export function sanitizeFrontendActionStepForConvex(
  raw: unknown,
  idx = 0,
  depth = 0,
  usedIds: Set<string> = new Set<string>(),
): Record<string, unknown> {
  if (!isPlainObject(raw)) {
    const fallbackId = generateCanvasId("astep");
    usedIds.add(fallbackId);
    return {
      id: fallbackId,
      order: idx + 1,
      type: "notification",
      notifyType: "toast",
      notifyLevel: "info",
    };
  }

  const s = stripNullishFields(raw);
  const type = typeof s.type === "string" ? s.type : "notification";
  const rawId = typeof s.id === "string" ? s.id.trim() : "";
  const uniqueId = rawId && !usedIds.has(rawId) ? rawId : generateCanvasId("astep");
  usedIds.add(uniqueId);
  const base: Record<string, unknown> = {
    id: uniqueId,
    order: typeof s.order === "number" && Number.isFinite(s.order) ? s.order : idx + 1,
    type,
    ...(typeof s.name === "string" ? { name: s.name } : {}),
    ...(typeof s.description === "string" ? { description: s.description } : {}),
    ...(typeof s.edgeId === "string" ? { edgeId: s.edgeId } : {}),
  };

  switch (type) {
    case "api_call": {
      const requestBindings = Array.isArray(s.requestBindings)
        ? s.requestBindings
            .filter((b): b is Record<string, unknown> => isPlainObject(b))
            .map((b) => ({
              id: typeof b.id === "string" && b.id ? b.id : generateCanvasId("bind"),
              slot:
                b.slot === "header" ||
                b.slot === "path_param" ||
                b.slot === "query_param" ||
                b.slot === "body"
                  ? b.slot
                  : "body",
              targetField: typeof b.targetField === "string" ? b.targetField : "",
              source: sanitizeFieldSourceForConvex(b.source),
            }))
        : undefined;
      const includeBranches = depth === 0;
      return {
        ...base,
        ...(typeof s.serviceNodeId === "string" ? { serviceNodeId: s.serviceNodeId } : {}),
        ...(typeof s.endpointId === "string" ? { endpointId: s.endpointId } : {}),
        ...(requestBindings !== undefined ? { requestBindings } : {}),
        ...(includeBranches && typeof s.enableOnExecuting === "boolean"
          ? { enableOnExecuting: s.enableOnExecuting }
          : {}),
        ...(includeBranches && Array.isArray(s.onExecutingSteps)
          ? {
              onExecutingSteps: s.onExecutingSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(includeBranches && typeof s.enableOnSuccess === "boolean"
          ? { enableOnSuccess: s.enableOnSuccess }
          : {}),
        ...(includeBranches && Array.isArray(s.onSuccessSteps)
          ? {
              onSuccessSteps: s.onSuccessSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(includeBranches && typeof s.enableOnError === "boolean"
          ? { enableOnError: s.enableOnError }
          : {}),
        ...(includeBranches && Array.isArray(s.onErrorSteps)
          ? {
              onErrorSteps: s.onErrorSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
      };
    }

    case "storage_put": {
      const presignedUrlSource = isPlainObject(s.presignedUrlSource)
        ? {
            stepId:
              typeof s.presignedUrlSource.stepId === "string"
                ? s.presignedUrlSource.stepId
                : "",
            fieldPath:
              typeof s.presignedUrlSource.fieldPath === "string"
                ? s.presignedUrlSource.fieldPath
                : "presignedUrl",
          }
        : undefined;
      const fileSource = isPlainObject(s.fileSource)
        ? {
            kind: s.fileSource.kind === "user_input" ? "user_input" : "state_var",
            key: typeof s.fileSource.key === "string" ? s.fileSource.key : "",
            ...(s.fileSource.sourceType === "store" || s.fileSource.sourceType === "local"
              ? { sourceType: s.fileSource.sourceType }
              : {}),
            ...(typeof s.fileSource.storeNodeId === "string"
              ? { storeNodeId: s.fileSource.storeNodeId }
              : {}),
            ...(typeof s.fileSource.storeName === "string"
              ? { storeName: s.fileSource.storeName }
              : {}),
          }
        : undefined;
      return {
        ...base,
        ...(typeof s.storageNodeId === "string" ? { storageNodeId: s.storageNodeId } : {}),
        ...(typeof s.storageRefNodeId === "string"
          ? { storageRefNodeId: s.storageRefNodeId }
          : {}),
        ...(typeof s.storageServiceNodeId === "string"
          ? { storageServiceNodeId: s.storageServiceNodeId }
          : {}),
        ...(typeof s.bucketId === "string" ? { bucketId: s.bucketId } : {}),
        ...(typeof s.bucketName === "string" ? { bucketName: s.bucketName } : {}),
        ...(presignedUrlSource ? { presignedUrlSource } : {}),
        ...(fileSource ? { fileSource } : {}),
        ...(typeof s.contentType === "string" ? { contentType: s.contentType } : {}),
      };
    }

    case "state_mutation": {
      const statePayloadBindings = sanitizeArgSourceBindings(s.statePayloadBindings);
      return {
        ...base,
        ...(s.stateTargetKind === "local" || s.stateTargetKind === "store"
          ? { stateTargetKind: s.stateTargetKind }
          : {}),
        ...(typeof s.stateStoreNodeId === "string"
          ? { stateStoreNodeId: s.stateStoreNodeId }
          : {}),
        ...(typeof s.stateKey === "string" ? { stateKey: s.stateKey } : {}),
        ...(typeof s.stateUpdateType === "string" ? { stateUpdateType: s.stateUpdateType } : {}),
        ...(typeof s.stateReducerName === "string"
          ? { stateReducerName: s.stateReducerName }
          : {}),
        ...(typeof s.stateActionName === "string" ? { stateActionName: s.stateActionName } : {}),
        ...(typeof s.stateTargetFieldId === "string"
          ? { stateTargetFieldId: s.stateTargetFieldId }
          : {}),
        ...(s.stateValueSource !== undefined
          ? { stateValueSource: sanitizeFieldSourceForConvex(s.stateValueSource) }
          : {}),
        ...(statePayloadBindings !== undefined ? { statePayloadBindings } : {}),
      };
    }

    case "hook_call": {
      const hookBindings = sanitizeArgSourceBindings(s.hookBindings);
      return {
        ...base,
        hookNodeId: typeof s.hookNodeId === "string" ? s.hookNodeId : "",
        ...(typeof s.hookId === "string" ? { hookId: s.hookId } : {}),
        ...(typeof s.hookName === "string" ? { hookName: s.hookName } : {}),
        ...(s.hookScope === "app" || s.hookScope === "zone"
          ? { hookScope: s.hookScope }
          : {}),
        ...(typeof s.hookType === "string" ? { hookType: s.hookType } : {}),
        ...(s.hookCallMode === "setter" ||
        s.hookCallMode === "dispatch" ||
        s.hookCallMode === "call"
          ? { hookCallMode: s.hookCallMode }
          : {}),
        ...(typeof s.hookSetterName === "string" ? { hookSetterName: s.hookSetterName } : {}),
        ...(typeof s.hookActionName === "string" ? { hookActionName: s.hookActionName } : {}),
        ...(s.hookValueSource !== undefined
          ? { hookValueSource: sanitizeFieldSourceForConvex(s.hookValueSource) }
          : {}),
        ...(hookBindings !== undefined ? { hookBindings } : {}),
        ...(typeof s.outputVariable === "string" ? { outputVariable: s.outputVariable } : {}),
      };
    }

    case "define_hook":
      return {
        ...base,
        ...(typeof s.defineHookType === "string" ? { defineHookType: s.defineHookType } : {}),
        ...(typeof s.defineHookVarName === "string"
          ? { defineHookVarName: s.defineHookVarName }
          : {}),
        ...(typeof s.defineHookSetterName === "string"
          ? { defineHookSetterName: s.defineHookSetterName }
          : {}),
        ...(typeof s.defineHookValueType === "string"
          ? { defineHookValueType: s.defineHookValueType }
          : {}),
        ...(typeof s.defineHookInitialValue === "string"
          ? { defineHookInitialValue: s.defineHookInitialValue }
          : {}),
        ...(Array.isArray(s.defineHookDeps)
          ? { defineHookDeps: s.defineHookDeps.map(String) }
          : {}),
        ...(typeof s.defineHookCode === "string" ? { defineHookCode: s.defineHookCode } : {}),
      };

    case "navigation": {
      const pathParamBindings = Array.isArray(s.pathParamBindings)
        ? s.pathParamBindings
            .filter((b): b is Record<string, unknown> => isPlainObject(b))
            .map((b) => ({
              paramName: typeof b.paramName === "string" ? b.paramName : "",
              source: sanitizeFieldSourceForConvex(b.source),
            }))
        : undefined;
      const queryParamBindings = Array.isArray(s.queryParamBindings)
        ? s.queryParamBindings
            .filter((b): b is Record<string, unknown> => isPlainObject(b))
            .map((b) => ({
              key: typeof b.key === "string" ? b.key : "",
              source: sanitizeFieldSourceForConvex(b.source),
            }))
        : undefined;
      return {
        ...base,
        ...(s.navType === "route" || s.navType === "page" ? { navType: s.navType } : {}),
        ...(typeof s.targetRoute === "string" ? { targetRoute: s.targetRoute } : {}),
        ...(typeof s.targetPageId === "string" ? { targetPageId: s.targetPageId } : {}),
        ...(s.navCondition === "direct" ||
        s.navCondition === "on_success" ||
        s.navCondition === "on_error"
          ? { navCondition: s.navCondition }
          : {}),
        ...(s.navMethod === "router_push" ||
        s.navMethod === "router_replace" ||
        s.navMethod === "history_push" ||
        s.navMethod === "history_replace"
          ? { navMethod: s.navMethod }
          : {}),
        ...(pathParamBindings !== undefined ? { pathParamBindings } : {}),
        ...(queryParamBindings !== undefined ? { queryParamBindings } : {}),
      };
    }

    case "custom_code":
      return {
        ...base,
        ...(typeof s.code === "string" ? { code: s.code } : {}),
      };

    case "notification":
      return {
        ...base,
        ...(s.notifyType === "toast" || s.notifyType === "alert"
          ? { notifyType: s.notifyType }
          : {}),
        ...(typeof s.notifyMessage === "string" ? { notifyMessage: s.notifyMessage } : {}),
        ...(s.notifyLevel === "success" ||
        s.notifyLevel === "error" ||
        s.notifyLevel === "info" ||
        s.notifyLevel === "warning"
          ? { notifyLevel: s.notifyLevel }
          : {}),
      };

    case "reset_form":
      return {
        ...base,
        ...(typeof s.formTarget === "string" ? { formTarget: s.formTarget } : {}),
      };

    case "update_query_params": {
      const queryParamsUpdates = Array.isArray(s.queryParamsUpdates)
        ? s.queryParamsUpdates
            .filter((u): u is Record<string, unknown> => isPlainObject(u))
            .map((u) => ({
              key: typeof u.key === "string" ? u.key : "",
              mode:
                u.mode === "set" || u.mode === "remove" || u.mode === "toggle"
                  ? u.mode
                  : "set",
              ...(u.valueSource !== undefined
                ? { valueSource: sanitizeFieldSourceForConvex(u.valueSource) }
                : {}),
            }))
        : undefined;
      return {
        ...base,
        ...(typeof s.queryParamKey === "string" ? { queryParamKey: s.queryParamKey } : {}),
        ...(s.queryParamMode === "set" ||
        s.queryParamMode === "remove" ||
        s.queryParamMode === "toggle"
          ? { queryParamMode: s.queryParamMode }
          : {}),
        ...(s.queryParamValueSource !== undefined
          ? { queryParamValueSource: sanitizeFieldSourceForConvex(s.queryParamValueSource) }
          : {}),
        ...(s.queryParamNavMode === "replace" || s.queryParamNavMode === "push"
          ? { queryParamNavMode: s.queryParamNavMode }
          : {}),
        ...(typeof s.queryParamScroll === "boolean"
          ? { queryParamScroll: s.queryParamScroll }
          : {}),
        ...(queryParamsUpdates !== undefined ? { queryParamsUpdates } : {}),
      };
    }

    case "transform": {
      const functionRef = sanitizeStepFunctionRef(s.functionRef);
      const transformBindings = sanitizeArgSourceBindings(s.transformBindings);
      const responseSource = isPlainObject(s.responseSource)
        ? {
            stepId: typeof s.responseSource.stepId === "string" ? s.responseSource.stepId : "",
            ...(typeof s.responseSource.fieldPath === "string"
              ? { fieldPath: s.responseSource.fieldPath }
              : {}),
          }
        : undefined;
      return {
        ...base,
        ...(typeof s.transformerNodeId === "string"
          ? { transformerNodeId: s.transformerNodeId }
          : {}),
        ...(typeof s.transformerRefNodeId === "string"
          ? { transformerRefNodeId: s.transformerRefNodeId }
          : {}),
        ...(typeof s.transformerName === "string"
          ? { transformerName: s.transformerName }
          : {}),
        ...(typeof s.outputVariable === "string" ? { outputVariable: s.outputVariable } : {}),
        ...(functionRef ? { functionRef } : {}),
        ...(transformBindings !== undefined ? { transformBindings } : {}),
        ...(responseSource ? { responseSource } : {}),
      };
    }

    case "browser_storage":
      return {
        ...base,
        ...(typeof s.browserStorageNodeId === "string"
          ? { browserStorageNodeId: s.browserStorageNodeId }
          : {}),
        ...(s.storageEngine === "localStorage" || s.storageEngine === "sessionStorage"
          ? { storageEngine: s.storageEngine }
          : {}),
        ...(s.storageOperation === "set" ||
        s.storageOperation === "remove" ||
        s.storageOperation === "clear" ||
        s.storageOperation === "toggle" ||
        s.storageOperation === "append"
          ? { storageOperation: s.storageOperation }
          : {}),
        ...(typeof s.storageKey === "string" ? { storageKey: s.storageKey } : {}),
        ...(s.storageValueSource !== undefined
          ? { storageValueSource: sanitizeFieldSourceForConvex(s.storageValueSource) }
          : {}),
      };

    case "websocket_emit": {
      const websocketBindings = sanitizeArgSourceBindings(s.websocketBindings);
      const functionRef = sanitizeStepFunctionRef(s.functionRef);
      return {
        ...base,
        ...(typeof s.websocketNodeId === "string"
          ? { websocketNodeId: s.websocketNodeId }
          : {}),
        ...(typeof s.websocketEmitterId === "string"
          ? { websocketEmitterId: s.websocketEmitterId }
          : {}),
        ...(typeof s.websocketEmitterName === "string"
          ? { websocketEmitterName: s.websocketEmitterName }
          : {}),
        ...(websocketBindings !== undefined ? { websocketBindings } : {}),
        ...(typeof s.outputVariable === "string" ? { outputVariable: s.outputVariable } : {}),
        ...(functionRef ? { functionRef } : {}),
      };
    }

    case "webrtc_emit": {
      const webrtcBindings = sanitizeArgSourceBindings(s.webrtcBindings);
      const functionRef = sanitizeStepFunctionRef(s.functionRef);
      return {
        ...base,
        ...(typeof s.webrtcNodeId === "string" ? { webrtcNodeId: s.webrtcNodeId } : {}),
        ...(typeof s.webrtcEmitterId === "string"
          ? { webrtcEmitterId: s.webrtcEmitterId }
          : {}),
        ...(typeof s.webrtcEmitterName === "string"
          ? { webrtcEmitterName: s.webrtcEmitterName }
          : {}),
        ...(webrtcBindings !== undefined ? { webrtcBindings } : {}),
        ...(typeof s.outputVariable === "string" ? { outputVariable: s.outputVariable } : {}),
        ...(functionRef ? { functionRef } : {}),
      };
    }

    case "variable":
      return {
        ...base,
        ...(typeof s.outputVariable === "string" ? { outputVariable: s.outputVariable } : {}),
        ...(s.variableOperation === "declare" || s.variableOperation === "mutate"
          ? { variableOperation: s.variableOperation }
          : {}),
        ...(s.declarationKind === "const" || s.declarationKind === "let"
          ? { declarationKind: s.declarationKind }
          : {}),
        ...(s.variableOperator === "=" ||
        s.variableOperator === "+=" ||
        s.variableOperator === "-=" ||
        s.variableOperator === "push"
          ? { variableOperator: s.variableOperator }
          : {}),
        ...(typeof s.variableDataType === "string"
          ? { variableDataType: s.variableDataType }
          : {}),
        ...(s.variableMutationKind === "variable" ||
        s.variableMutationKind === "property" ||
        s.variableMutationKind === "array_push"
          ? { variableMutationKind: s.variableMutationKind }
          : {}),
        ...(typeof s.variablePropertyPath === "string"
          ? { variablePropertyPath: s.variablePropertyPath }
          : {}),
        ...(s.variableSource !== undefined
          ? { variableSource: sanitizeFieldSourceForConvex(s.variableSource) }
          : {}),
      };

    case "early_return":
      return {
        ...base,
        ...(s.returnValueSource !== undefined
          ? { returnValueSource: sanitizeFieldSourceForConvex(s.returnValueSource) }
          : {}),
      };

    case "condition":
      return {
        ...base,
        ...(typeof s.conditionExpr === "string" ? { conditionExpr: s.conditionExpr } : {}),
        ...(Array.isArray(s.thenSteps)
          ? {
              thenSteps: s.thenSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(Array.isArray(s.elseSteps)
          ? {
              elseSteps: s.elseSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
      };

    case "auth":
      return {
        ...base,
        ...(typeof s.authNodeId === "string" ? { authNodeId: s.authNodeId } : {}),
        ...(typeof s.authOperation === "string" ? { authOperation: s.authOperation } : {}),
        ...(typeof s.authProvider === "string" ? { authProvider: s.authProvider } : {}),
        ...(s.authEmailSource !== undefined
          ? { authEmailSource: sanitizeFieldSourceForConvex(s.authEmailSource) }
          : {}),
        ...(s.authPasswordSource !== undefined
          ? { authPasswordSource: sanitizeFieldSourceForConvex(s.authPasswordSource) }
          : {}),
        ...(s.authNameSource !== undefined
          ? { authNameSource: sanitizeFieldSourceForConvex(s.authNameSource) }
          : {}),
        ...(s.authOrgIdSource !== undefined
          ? { authOrgIdSource: sanitizeFieldSourceForConvex(s.authOrgIdSource) }
          : {}),
        ...(typeof s.authCallbackUrl === "string"
          ? { authCallbackUrl: s.authCallbackUrl }
          : {}),
        ...(typeof s.authOutputVariable === "string"
          ? { authOutputVariable: s.authOutputVariable }
          : {}),
        ...(typeof s.enableOnExecuting === "boolean"
          ? { enableOnExecuting: s.enableOnExecuting }
          : {}),
        ...(Array.isArray(s.onExecutingSteps)
          ? {
              onExecutingSteps: s.onExecutingSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(typeof s.enableOnSuccess === "boolean"
          ? { enableOnSuccess: s.enableOnSuccess }
          : {}),
        ...(Array.isArray(s.onSuccessSteps)
          ? {
              onSuccessSteps: s.onSuccessSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(typeof s.enableOnError === "boolean"
          ? { enableOnError: s.enableOnError }
          : {}),
        ...(Array.isArray(s.onErrorSteps)
          ? {
              onErrorSteps: s.onErrorSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
      };

    case "loop":
      return {
        ...base,
        ...(s.loopKind === "for_each" || s.loopKind === "while" || s.loopKind === "for"
          ? { loopKind: s.loopKind }
          : {}),
        ...(s.loopSource !== undefined
          ? { loopSource: sanitizeFieldSourceForConvex(s.loopSource) }
          : {}),
        ...(typeof s.iteratorVariable === "string"
          ? { iteratorVariable: s.iteratorVariable }
          : {}),
        ...(typeof s.loopConditionExpr === "string"
          ? { loopConditionExpr: s.loopConditionExpr }
          : {}),
        ...(typeof s.loopForStart === "number" ? { loopForStart: s.loopForStart } : {}),
        ...(typeof s.loopForEnd === "number" ? { loopForEnd: s.loopForEnd } : {}),
        ...(typeof s.loopForStep === "number" ? { loopForStep: s.loopForStep } : {}),
        ...(typeof s.loopMaxIterations === "number"
          ? { loopMaxIterations: s.loopMaxIterations }
          : {}),
        ...(Array.isArray(s.loopSteps)
          ? {
              loopSteps: s.loopSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
      };

    case "try_catch":
      return {
        ...base,
        ...(Array.isArray(s.trySteps)
          ? {
              trySteps: s.trySteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(Array.isArray(s.catchSteps)
          ? {
              catchSteps: s.catchSteps.map((st, cIdx) =>
                sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
              ),
            }
          : {}),
        ...(typeof s.catchErrorVariable === "string"
          ? { catchErrorVariable: s.catchErrorVariable }
          : {}),
      };

    case "parallel": {
      const parallelBranches = Array.isArray(s.parallelBranches)
        ? s.parallelBranches
            .filter((b): b is Record<string, unknown> => isPlainObject(b))
            .map((b, bIdx) => ({
              id: typeof b.id === "string" && b.id ? b.id : `branch-${bIdx + 1}`,
              label:
                typeof b.label === "string" && b.label ? b.label : `Branch ${bIdx + 1}`,
              steps: Array.isArray(b.steps)
                ? b.steps.map((st, cIdx) =>
                    sanitizeFrontendActionStepForConvex(st, cIdx, depth + 1, usedIds),
                  )
                : [],
            }))
        : undefined;
      return {
        ...base,
        ...(s.failureMode === "all" || s.failureMode === "allSettled"
          ? { failureMode: s.failureMode }
          : {}),
        ...(parallelBranches !== undefined ? { parallelBranches } : {}),
      };
    }

    default:
      return base;
  }
}

const WEB_PAGE_EVENT_SCALAR_KEYS = [
  "id",
  "name",
  "event",
  "url",
  "method",
  "schema",
  "navigationType",
  "navigationCondition",
  "targetRoute",
  "targetPageId",
  "conditionCode",
  "targetNodeId",
  "targetEndpointId",
  "targetServiceId",
  "serviceNodeId",
  "sourceServiceNodeId",
  "sourceItemName",
  "sourceEventId",
  "sourceServiceLabel",
  "endpointId",
  "targetEventId",
  "eventId",
  "isLangGraph",
  "langGraphTargetNodeId",
  "type",
  "actionType",
  "order",
  "payloadExpr",
  "headers",
  "pathParams",
  "queryParams",
  "requestBody",
  "requestBodyMode",
  "simulationCases",
  "testCases",
  "description",
  "uiPrompt",
  "renderMode",
  "libraries",
  "storageOperationBinding",
  "storageNodeId",
  "uploadBucketId",
  "uploadMaxFileSizeMb",
  "uploadAcceptedMimeTypes",
  "eventType",
  "pathParamBindings",
  "queryParamBindings",
] as const;

const STORE_ACTION_BINDING_KEYS = [
  "id",
  "storeNodeId",
  "actionId",
  "storeName",
  "actionName",
  "actionType",
  "targetFieldId",
  "targetFieldName",
  "targetFieldType",
  "updateSource",
  "valuePath",
  "customValue",
  "payloadExpr",
  "parameterMappings",
] as const;

/**
 * Projects a WebPage action (`UIEventItem`) and its `actionSteps[]` to strictly match
 * Convex's `webPageEventConvexValidator` + `frontendActionStepConvexValidator` so no
 * stray LLM/enricher fields cause opaque Convex `Server Error`s.
 */
export function sanitizeWebPageActionForConvex(
  raw: object,
): Record<string, unknown> {
  const cleaned = stripNullishFields(raw);
  const out = pickAllowedFields(cleaned, WEB_PAGE_EVENT_SCALAR_KEYS);

  if (isPlainObject(cleaned.sseConfig)) {
    out.sseConfig = pickAllowedFields(cleaned.sseConfig, [
      "reconnectStrategy",
      "maxRetries",
      "retryDelayMs",
      "eventFilters",
      "withCredentials",
    ]);
  }
  if (isPlainObject(cleaned.wsConfig)) {
    out.wsConfig = pickAllowedFields(cleaned.wsConfig, [
      "payloadFormat",
      "heartbeatIntervalMs",
      "autoReconnect",
    ]);
  }
  if (isPlainObject(cleaned.webRtcConfig)) {
    out.webRtcConfig = pickAllowedFields(cleaned.webRtcConfig, [
      "signalingServerUrl",
      "peerRole",
      "audioConstraints",
      "videoConstraints",
      "dataChannel",
    ]);
  }
  if (isPlainObject(cleaned.pollingConfig)) {
    out.pollingConfig = pickAllowedFields(cleaned.pollingConfig, [
      "intervalMs",
      "maxRounds",
      "stopOnError",
    ]);
  }
  if (isPlainObject(cleaned.storeActionBinding)) {
    out.storeActionBinding = pickAllowedFields(
      cleaned.storeActionBinding,
      STORE_ACTION_BINDING_KEYS,
    );
  }
  if (Array.isArray(cleaned.storeActionBindings)) {
    out.storeActionBindings = cleaned.storeActionBindings
      .filter((b): b is Record<string, unknown> => isPlainObject(b))
      .map((b) => pickAllowedFields(b, STORE_ACTION_BINDING_KEYS));
  }
  if (isPlainObject(cleaned.eventHandlerConfig)) {
    const ehc = pickAllowedFields(cleaned.eventHandlerConfig, [
      "preventDefault",
      "stopPropagation",
      "stopImmediatePropagation",
      "capture",
      "passive",
      "once",
      "onlySelf",
      "primaryButtonOnly",
      "ignoreWhilePending",
      "ignoreComposing",
      "keyFilter",
      "defaultTargetRef",
    ]);
    if (isPlainObject(cleaned.eventHandlerConfig.modifiers)) {
      ehc.modifiers = pickAllowedFields(cleaned.eventHandlerConfig.modifiers, [
        "ctrl",
        "meta",
        "shift",
        "alt",
        "exact",
      ]);
    }
    out.eventHandlerConfig = ehc;
  }
  if (isPlainObject(cleaned.intervalConfig)) {
    out.intervalConfig = {
      intervalMs:
        typeof cleaned.intervalConfig.intervalMs === "number"
          ? cleaned.intervalConfig.intervalMs
          : 5000,
      ...(typeof cleaned.intervalConfig.runImmediately === "boolean"
        ? { runImmediately: cleaned.intervalConfig.runImmediately }
        : {}),
    };
  }
  if (isPlainObject(cleaned.paramChangeConfig)) {
    out.paramChangeConfig = pickAllowedFields(cleaned.paramChangeConfig, [
      "watchPathParams",
      "watchQueryParams",
    ]);
  }
  if (isPlainObject(cleaned.effectConfig)) {
    const ec = pickAllowedFields(cleaned.effectConfig, ["dependencies", "debounceMs"]);
    if (Array.isArray(cleaned.effectConfig.variableMappings)) {
      ec.variableMappings = cleaned.effectConfig.variableMappings
        .filter((m): m is Record<string, unknown> => isPlainObject(m))
        .map((m) => ({
          id: typeof m.id === "string" && m.id ? m.id : generateCanvasId("evm"),
          source:
            m.source === "section_state" ||
            m.source === "store" ||
            m.source === "param" ||
            m.source === "custom"
              ? m.source
              : "custom",
          variableName: typeof m.variableName === "string" ? m.variableName : "",
          ...pickAllowedFields(m, [
            "displayName",
            "varType",
            "sectionId",
            "sectionName",
            "storeId",
            "storeName",
            "paramKey",
          ]),
        }));
    }
    out.effectConfig = ec;
  }
  if (
    isPlainObject(cleaned.timingConfig) &&
    (cleaned.timingConfig.mode === "none" ||
      cleaned.timingConfig.mode === "debounce" ||
      cleaned.timingConfig.mode === "throttle")
  ) {
    out.timingConfig = {
      mode: cleaned.timingConfig.mode,
      delayMs:
        typeof cleaned.timingConfig.delayMs === "number"
          ? cleaned.timingConfig.delayMs
          : 300,
    };
  }
  if (isPlainObject(cleaned.unmountConfig)) {
    out.unmountConfig = pickAllowedFields(cleaned.unmountConfig, [
      "scope",
      "keepalive",
      "resetStoreNodeIds",
      "triggerEndpointId",
    ]);
  }
  if (isPlainObject(cleaned.mountConfig)) {
    out.mountConfig = pickAllowedFields(cleaned.mountConfig, [
      "strategy",
      "cacheMode",
      "revalidateSeconds",
    ]);
  }
  if (Array.isArray(cleaned.actionSteps)) {
    const usedIds = new Set<string>();
    out.actionSteps = cleaned.actionSteps.map((st, idx) =>
      sanitizeFrontendActionStepForConvex(st, idx, 0, usedIds),
    );
  }

  return out;
}

export function sanitizeWebPageHookForConvex(
  raw: object,
): Record<string, unknown> {
  const cleaned = stripNullishFields(raw);
  const actionUsedIds = new Set<string>();
  const cleanupUsedIds = new Set<string>();
  return {
    ...cleaned,
    ...(Array.isArray(cleaned.actionSteps)
      ? {
          actionSteps: cleaned.actionSteps.map((st, idx) =>
            sanitizeFrontendActionStepForConvex(st, idx, 0, actionUsedIds),
          ),
        }
      : {}),
    ...(Array.isArray(cleaned.cleanupSteps)
      ? {
          cleanupSteps: cleaned.cleanupSteps.map((st, idx) =>
            sanitizeFrontendActionStepForConvex(st, idx, 0, cleanupUsedIds),
          ),
        }
      : {}),
  };
}

export function sanitizeWebPageSectionForConvex(
  raw: object,
): Record<string, unknown> {
  const cleaned = stripNullishFields(raw);
  return {
    ...cleaned,
    ...(Array.isArray(cleaned.actions)
      ? {
          actions: cleaned.actions.map((act) =>
            isPlainObject(act) ? sanitizeWebPageActionForConvex(act) : act,
          ),
        }
      : {}),
    ...(Array.isArray(cleaned.localHooks)
      ? {
          localHooks: cleaned.localHooks.map((hk) =>
            isPlainObject(hk) ? sanitizeWebPageHookForConvex(hk) : hk,
          ),
        }
      : {}),
  };
}

/**
 * Fallback projection for remote Convex deployments running older `frontendSteps.ts`
 * validators that do not yet whitelist newer optional fields like `auth.authNodeId`,
 * `hook_call.outputVariable`, `variable.outputVariable`, or `websocket_emit`/`webrtc_emit`
 * `outputVariable` and `functionRef`.
 */
export function stripLegacyUnsupportedWebPageActionFields(
  action: Record<string, unknown>,
): Record<string, unknown> {
  const stripStep = (raw: unknown): unknown => {
    if (!isPlainObject(raw)) return raw;
    const step = { ...raw };
    if (step.type === "auth") {
      delete step.authNodeId;
      delete step.enableOnExecuting;
      delete step.onExecutingSteps;
    } else if (step.type === "api_call") {
      delete step.enableOnExecuting;
      delete step.onExecutingSteps;
      delete step.enableOnSuccess;
      delete step.onSuccessSteps;
      delete step.enableOnError;
      delete step.onErrorSteps;
    } else if (step.type === "hook_call" || step.type === "variable") {
      delete step.outputVariable;
    } else if (step.type === "websocket_emit" || step.type === "webrtc_emit") {
      delete step.outputVariable;
      delete step.functionRef;
    }
    for (const k of [
      "thenSteps",
      "elseSteps",
      "onExecutingSteps",
      "onSuccessSteps",
      "onErrorSteps",
      "loopSteps",
      "trySteps",
      "catchSteps",
    ] as const) {
      if (Array.isArray(step[k])) {
        step[k] = (step[k] as unknown[]).map(stripStep);
      }
    }
    if (Array.isArray(step.parallelBranches)) {
      step.parallelBranches = step.parallelBranches.map((b) =>
        isPlainObject(b) && Array.isArray(b.steps)
          ? { ...b, steps: (b.steps as unknown[]).map(stripStep) }
          : b,
      );
    }
    return step;
  };
  return {
    ...action,
    ...(Array.isArray(action.actionSteps)
      ? { actionSteps: action.actionSteps.map(stripStep) }
      : {}),
  };
}

/**
 * Validates `actionSteps[]` field mappings (`requestBindings` vs endpoint schema and
 * `prev_response` references vs prior step outputs) so WebPage action tools surface
 * precise diagnostics immediately when a step maps nonexistent fields.
 */
export function collectActionStepMappingWarnings(params: {
  actions: ReadonlyArray<{
    id?: string;
    name?: string;
    actionSteps?: readonly unknown[];
  }>;
  sectionId?: string;
  sectionName?: string;
  nodes: readonly unknown[];
  endpoints: readonly unknown[];
  localHooks?: ReadonlyArray<{
    id?: string;
    name?: string;
    hookType?: string;
    valueType?: string;
    setterName?: string;
  }>;
}): string[] {
  const warnings: string[] = [];
  for (const act of params.actions) {
    if (!Array.isArray(act.actionSteps) || act.actionSteps.length === 0) continue;
    const mismatches = getActionStepTypeMismatches(
      act.actionSteps,
      params.nodes as readonly BackendNode[],
      {
        sectionId: params.sectionId,
        sectionName: params.sectionName,
        actionId: act.id,
        actionName: act.name,
        localHooks: params.localHooks,
        endpoints: params.endpoints as readonly Endpoint[],
      },
    );
    for (const m of mismatches) {
      if (m.message && !warnings.includes(m.message)) {
        warnings.push(m.message);
      }
    }
  }
  return warnings;
}
