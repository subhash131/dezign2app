import {
  hookReducerActionSchema,
  reactHookTypeSchema,
} from "@workspace/canvas";
import { z } from "zod";
import { WEB_PAGE_EVENTS } from "@workspace/canvas";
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
  if (rawStep.conditionExpr !== undefined) return "condition";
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

function normalizeFieldSource(raw: unknown): { kind: string;[k: string]: unknown } | undefined {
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
        ...cleaned,
        kind: "event_target",
        ...(targetRef ? { targetRef } : {}),
        ...(propPath !== undefined ? { propPath } : {}),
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
      : { kind: "literal", value: nb.value ?? "" };
  }

  return nb;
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

  if (next.stateValueSource !== undefined) {
    const normalized = normalizeFieldSource(next.stateValueSource);
    if (normalized) next.stateValueSource = normalized;
    else delete next.stateValueSource;
  }

  if (next.hookValueSource !== undefined) {
    const normalized = normalizeFieldSource(next.hookValueSource);
    if (normalized) next.hookValueSource = normalized;
    else delete next.hookValueSource;
  }

  for (const fieldSrcKey of [
    "authEmailSource",
    "authPasswordSource",
    "authNameSource",
    "authOrgIdSource",
    "storageValueSource",
    "returnValueSource",
  ] as const) {
    if (next[fieldSrcKey] !== undefined) {
      const normalized = normalizeFieldSource(next[fieldSrcKey]);
      if (normalized) next[fieldSrcKey] = normalized;
      else delete next[fieldSrcKey];
    }
  }

  const parsedHookBindings = parseJsonIfString(next.hookBindings);
  if (Array.isArray(parsedHookBindings)) {
    next.hookBindings = parsedHookBindings.map((b) => {
      if (!isPlainObject(b)) return b;
      const nb = stripNullishFields(b);
      const argName = pickNonEmptyString(nb.argName, nb.paramName, nb.name, nb.targetField);
      if (argName) nb.argName = argName;
      const normalizedSource = normalizeFieldSource(nb.source);
      if (normalizedSource) {
        nb.source = normalizedSource;
      } else {
        const stateKey = pickNonEmptyString(nb.stateKey, nb.stateName);
        nb.source = stateKey
          ? { kind: "state_var", stateKey }
          : { kind: "literal", value: String(nb.value ?? "") };
      }
      return nb;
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

  for (const nestedKey of ["thenSteps", "elseSteps", "onSuccessSteps", "onErrorSteps"] as const) {
    const nested = parseJsonIfString(next[nestedKey]);
    if (Array.isArray(nested)) {
      next[nestedKey] = nested.map(normalizeActionStepItem);
    }
  }

  return next;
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
    next.actions = rawActions.map((act) => {
      if (!isPlainObject(act)) return act;
      const na = stripNullishFields(act);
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

      let rawSteps = parseJsonIfString(na.actionSteps ?? na.steps);
      if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
      if (Array.isArray(rawSteps)) {
        na.actionSteps = rawSteps.map(normalizeActionStepItem);
      }
      return na;
    });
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

export const webPageActionStepInputSchema = z
  .object({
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
          source: z.object({ kind: z.string() }).passthrough(),
        }),
      )
      .optional(),
    stateTargetKind: z.enum(["local", "store"]).optional(),
    stateStoreNodeId: z.string().optional(),
    stateKey: z.string().optional(),
    stateUpdateType: z.string().optional(),
    stateValueSource: z
      .object({ kind: z.string() })
      .passthrough()
      .optional()
      .describe(
        "Value source for state_mutation (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
      ),
    hookNodeId: z
      .string()
      .optional()
      .describe("Prefer 'local:section:<sectionId>' (or 'local:page:<pageId>') for WebPage localHooks; use a shared HookNode ID ONLY for complex reusable custom hooks on a HookNode"),
    hookId: z.string().optional(),
    hookName: z.string().optional(),
    hookScope: z.enum(["app", "zone"]).optional(),
    hookType: z.string().optional(),
    hookCallMode: z.enum(["setter", "dispatch", "call"]).optional(),
    hookSetterName: z.string().optional(),
    hookActionName: z.string().optional(),
    hookValueSource: z
      .object({ kind: z.string() })
      .passthrough()
      .optional()
      .describe(
        "Value source for hook_call setter/dispatch (e.g. { kind: 'event_target', targetRef: 'currentTarget', propPath: 'value' } or { kind: 'literal', value: '' })",
      ),
    hookBindings: z
      .array(
        z.object({
          argName: z.string(),
          source: z.object({ kind: z.string() }).passthrough(),
        }),
      )
      .optional(),
    outputVariable: z.string().optional(),
    navType: z.enum(["route", "page"]).optional(),
    targetRoute: z.string().optional(),
    targetPageId: z.string().optional(),
    navCondition: z.enum(["direct", "on_success", "on_error"]).optional(),
    notifyType: z.enum(["toast", "alert"]).optional(),
    notifyMessage: z.string().optional(),
    notifyLevel: z.enum(["success", "error", "info", "warning"]).optional(),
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
    authEmailSource: z.object({ kind: z.string() }).passthrough().optional(),
    authPasswordSource: z.object({ kind: z.string() }).passthrough().optional(),
    authNameSource: z.object({ kind: z.string() }).passthrough().optional(),
    authOrgIdSource: z.object({ kind: z.string() }).passthrough().optional(),
    authCallbackUrl: z.string().optional(),
    authOutputVariable: z.string().optional(),
    enableOnSuccess: z.boolean().optional(),
    onSuccessSteps: z.array(z.any()).optional(),
    enableOnError: z.boolean().optional(),
    onErrorSteps: z.array(z.any()).optional(),
    storageEngine: z.enum(["localStorage", "sessionStorage"]).optional(),
    storageOperation: z.enum(["set", "remove", "clear", "toggle", "append"]).optional(),
    storageKey: z.string().optional(),
    websocketNodeId: z.string().optional(),
    websocketEmitterId: z.string().optional(),
    websocketEmitterName: z.string().optional(),
    websocketBindings: z
      .array(
        z.object({
          id: z.string().optional(),
          argName: z.string(),
          targetField: z.string().optional(),
          source: z.object({ kind: z.string() }).passthrough(),
        }),
      )
      .optional(),
    webrtcNodeId: z.string().optional(),
    webrtcEmitterId: z.string().optional(),
    webrtcEmitterName: z.string().optional(),
    webrtcBindings: z
      .array(
        z.object({
          id: z.string().optional(),
          argName: z.string(),
          targetField: z.string().optional(),
          source: z.object({ kind: z.string() }).passthrough(),
        }),
      )
      .optional(),
    conditionExpr: z.string().optional(),
    thenSteps: z.array(z.any()).optional(),
    elseSteps: z.array(z.any()).optional(),
    trySteps: z.array(z.any()).optional(),
    catchSteps: z.array(z.any()).optional(),
    loopBody: z.array(z.any()).optional(),
    parallelBranches: z.array(z.any()).optional(),
  })
  .passthrough();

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
    })
    .optional(),
  sseConfig: z
    .object({
      reconnectStrategy: z.enum(["exponential", "linear", "none"]).optional(),
    })
    .passthrough()
    .optional(),
  wsConfig: z
    .object({
      heartbeatInterval: z.number().optional(),
    })
    .passthrough()
    .optional(),
  webRtcConfig: z
    .object({
      signalingServer: z.string().optional(),
    })
    .passthrough()
    .optional(),
  pollingConfig: z
    .object({
      intervalMs: z.number().optional(),
    })
    .passthrough()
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
