import {
  DEFAULT_AUTH_FRAMEWORK,
  DEFAULT_BETTER_AUTH_VERSION,
  canUseHookInScope,
  describeStoreFieldActions,
  flattenAllPipelineSteps,
  getEmailTemplateOutHandle,
  getEndpointPipelineValidationIssues,
  getHookInHandle,
  getHookOutHandle,
  getSectionHookInHandle,
  getSectionStateInHandle,
  getStateStoreFieldInHandle,
  getStateStoreFieldOutHandle,
  getStepValidationIssues,
  getWebPageActionInHandle,
  getWebPageActionOutHandle,
  resolveEffectiveShareMode,
  WEBSOCKET_HANDLE_PREFIXES,
  WEBSOCKET_SECTION_METADATA,
  type PipelineStepDraft,
  type NodeLike,
  type ValidationEdgeLike,
} from "@workspace/canvas";
import {
  findUnmappedDbOperationArgs,
  getAvailableEntityDbOperations,
  hydrateEntityDbOperationsForValidation,
} from "../tools/dbOperationBindings";
import type {
  CanvasNodeDataRecord,
  CanvasSnapshotElements,
  CanvasSnapshotEndpointRecord,
} from "./canvasSnapshot";
import { renderCompiledTransformerPreview } from "./transformerPreview";

export interface NodeFormatContext {
  nid: string;
  type: string;
  label: string;
  data: CanvasNodeDataRecord;
  position?: { x: number; y: number };
  isTopology: boolean;
  isFullDetail: boolean;
  omitDisconnectedDiagnostics: boolean;
  rawNodes: NonNullable<CanvasSnapshotElements["nodes"]>;
  rawEdges: NonNullable<CanvasSnapshotElements["edges"]>;
  allKnownNodes: ReadonlyArray<{
    id?: string;
    nodeId?: string;
    type?: string;
    position?: { x: number; y: number };
    data?: CanvasNodeDataRecord | Record<string, unknown>;
  }>;
  allKnownEdges: ReadonlyArray<ValidationEdgeLike>;
  /** Full-canvas hydrated nodes used strictly for validation and reference resolution (not rendered). */
  validationNodes?: ReadonlyArray<NodeLike>;
  /** Full-canvas edges used strictly for pipeline/wiring validation (not rendered). */
  validationEdges?: ReadonlyArray<ValidationEdgeLike>;
  endpoints: CanvasSnapshotEndpointRecord[];
  events: NonNullable<CanvasSnapshotElements["events"]>;
  lines: string[];
  detectedErrors: string[];
  /** Include deterministic derived handle strings (default true). */
  includeDeterministicHandles?: boolean;
  /** Include raw Auth tableMappings / transformer raw JSON data dumps (default true). */
  includeInternalMappings?: boolean;
  /** Collapse auto-synthesized CRUD column lists into operation names only (default false). */
  collapseCrudOps?: boolean;
}

const TRANSIENT_UI_STATE_KEYS = new Set<string>([
  "selected",
  "dragging",
  "measured",
  "positionAbsolute",
  "resizing",
  "hidden",
]);

const TRANSIENT_OR_HEADER_NODE_KEYS = new Set<string>([
  "id",
  "nodeId",
  "label",
  "description",
  "position",
  "graphPosition",
  "fractionalIndex",
  ...TRANSIENT_UI_STATE_KEYS,
]);

const EMPTY_KEY_SET: ReadonlySet<string> = new Set<string>();

function getObjProp(obj: object, key: string): unknown {
  if (!(key in obj)) return undefined;
  for (const [k, v] of Object.entries(obj)) {
    if (k === key) return v;
  }
  return undefined;
}

function asPlainObj(val: unknown): object | undefined {
  return val && typeof val === "object" && !Array.isArray(val) ? val : undefined;
}

export function collectUnrenderedEntries(
  record: object | undefined,
  handledKeys: ReadonlySet<string>,
  extraExcludeKeys?: ReadonlySet<string>,
): Array<[string, unknown]> {
  if (!record || typeof record !== "object") return [];
  const extras: Array<[string, unknown]> = [];
  for (const [k, v] of Object.entries(record)) {
    if (
      TRANSIENT_UI_STATE_KEYS.has(k) ||
      handledKeys.has(k) ||
      extraExcludeKeys?.has(k)
    ) {
      continue;
    }
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).length === 0
    ) {
      continue;
    }
    extras.push([k, v]);
  }
  return extras;
}

function formatExtraAttributes(
  record: object | undefined,
  handledKeys: ReadonlySet<string>,
  extraExcludeKeys?: ReadonlySet<string>,
): string[] {
  return collectUnrenderedEntries(record, handledKeys, extraExcludeKeys).map(
    ([k, v]) => `${k}=${formatCompactRecord(v)}`,
  );
}

const ENV_VAR_HANDLED_KEYS = new Set(["id", "name", "description"]);

function appendExtraNodeDataFields(
  lines: string[],
  data: object | undefined,
  handledKeys: ReadonlySet<string>,
): void {
  const extras = collectUnrenderedEntries(data, handledKeys, TRANSIENT_OR_HEADER_NODE_KEYS);
  if (extras.length === 0) return;
  for (const [key, val] of extras) {
    if (key === "envVars" && Array.isArray(val)) {
      const items = val
        .map((ev) => {
          if (!ev || typeof ev !== "object") return String(ev);
          const rec = ev as Record<string, unknown>;
          const name = String(rec.name || rec.id || "");
          if (!name) return "";
          const meta = [
            rec.description ? String(rec.description) : "",
            rec.id ? `id=${String(rec.id)}` : "",
            ...formatExtraAttributes(rec, ENV_VAR_HANDLED_KEYS),
          ]
            .filter(Boolean)
            .join(", ");
          return meta ? `${name} (${meta})` : name;
        })
        .filter(Boolean);
      if (items.length > 0) lines.push(`  envVars: [${items.join("; ")}]`);
      continue;
    }
    lines.push(`  ${key}: ${formatCompactRecord(val)}`);
  }
}

export function formatCompactRecord(value: unknown, depth = 0): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (depth >= 12) return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => formatCompactRecord(v, depth + 1)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0),
    );
    return `{${entries.map(([k, v]) => `${k}:${formatCompactRecord(v, depth + 1)}`).join(",")}}`;
  }
  return String(value);
}

function summarizeConditionNode(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  const rec = node as Record<string, unknown>;
  if (rec.kind === "leaf" && rec.condition && typeof rec.condition === "object") {
    const c = rec.condition as Record<string, unknown>;
    const t = String(c.type || "");
    if (t === "auth") return [String(c.op || "signedIn")];
    if (t === "org") return [`org:${String(c.op || "required")}`];
    if (t === "access") return [`access:${String(c.op || "granted")}`];
    if (t === "orgRole" || t === "plan" || t === "subscriptionStatus") {
      const vals = Array.isArray(c.values) ? c.values.join("|") : "";
      return [`${t}(${vals})`];
    }
    if (t === "customClaim") {
      const key = String(c.key || "claim");
      const vals = Array.isArray(c.values)
        ? c.values.join("|")
        : c.value !== undefined
          ? String(c.value)
          : String(c.op || "");
      return [`${key}=${vals}`];
    }
    if (t === "serverGuard") {
      return [`serverGuard:${String(c.entityLabel || c.entityNodeId || "")}`];
    }
    return [t];
  }
  if (rec.kind === "group" && Array.isArray(rec.children)) {
    return rec.children.flatMap(summarizeConditionNode);
  }
  return [];
}

const ZONE_HANDLED_KEYS = new Set([
  "id",
  "handleId",
  "accessType",
  "name",
  "parentId",
  "protectionMode",
  "hasLayout",
  "rule",
]);
const ZONE_RULE_HANDLED_KEYS = new Set(["conditions", "id", "scope"]);

function formatWebAppNode(ctx: NodeFormatContext): void {
  const {
    nid,
    data,
    isTopology,
    allKnownEdges,
    allKnownNodes,
    lines,
    includeDeterministicHandles = true,
  } = ctx;
  const connectedAuthEdge = allKnownEdges.find((e) => {
    if (e.source !== nid && e.target !== nid) return false;
    const otherId = e.source === nid ? e.target : e.source;
    const otherNode = allKnownNodes.find((kn) => (kn.nodeId || kn.id) === otherId);
    return otherNode?.type === "auth";
  });
  const connectedAuthId = connectedAuthEdge
    ? connectedAuthEdge.source === nid
      ? connectedAuthEdge.target
      : connectedAuthEdge.source
    : undefined;
  const effectiveAuthNodeId = data.authNodeId || connectedAuthId || "none";
  const connectedAuthNote = connectedAuthId ? `, authConnected=true` : "";
  lines.push(
    isTopology
      ? `  port=${data.port ?? "3000"}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}`
      : `  [WebAppNode - Next.js v16 Frontend] port=${data.port ?? "3000"}, slug=${data.appSlug ?? ""}, authNodeId=${effectiveAuthNodeId}${connectedAuthNote}, authMode=${data.authMode ?? "none"}`,
  );
  const zones = data.zones || [];
  if (zones.length > 0) {
    lines.push(
      isTopology
        ? `  zones: ${zones.map((z) => `${z.id}(handle="${z.handleId}", access=${z.accessType}${z.parentId ? `, parentId="${z.parentId}"` : ""})`).join("; ")}`
        : `  ${includeDeterministicHandles ? `zones (wire to WebPage \`page-in\` via sourceNodeId=\`${nid}\`, sourceHandle=<handleId>)` : "zones"}: ${zones
            .map((z) => {
              const condSummary = summarizeConditionNode(z.rule?.conditions);
              const ruleExtras =
                z.rule && typeof z.rule === "object"
                  ? formatExtraAttributes(z.rule, ZONE_RULE_HANDLED_KEYS)
                  : [];
              const zoneExtras = formatExtraAttributes(z, ZONE_HANDLED_KEYS);
              const extras = [
                z.name ? `name="${z.name}"` : "",
                z.parentId ? `parentId="${z.parentId}"` : "",
                z.protectionMode ? `mode=${z.protectionMode}` : "",
                z.hasLayout ? "hasLayout" : "",
                condSummary.length > 0 ? `rules=[${condSummary.join(" & ")}]` : "",
                ...ruleExtras,
                ...zoneExtras,
              ]
                .filter(Boolean)
                .join(", ");
              return `${z.id}(handle="${z.handleId}", access=${z.accessType}${extras ? `, ${extras}` : ""})`;
            })
            .join("; ")}`,
    );
  }
}

export function formatSourcePreview(src: unknown): string {
  if (src === null || src === undefined) return "?";
  if (typeof src !== "object") return JSON.stringify(String(src));
  const s = src as Record<string, unknown>;
  switch (s.kind) {
    case "literal":
      return JSON.stringify(s.value ?? "");
    case "event_target": {
      const ref = String(s.targetRef || "currentTarget");
      const prop = String(s.propPath || "value");
      return ref === "event" ? `e.${prop}` : `e.${ref}.${prop}`;
    }
    case "state_var":
      return s.storeName
        ? `${String(s.storeName)}.${String(s.stateKey || "")}`
        : `state.${String(s.stateKey || "")}`;
    case "local_hook":
    case "hook":
      return s.hookName
        ? `hook.${String(s.hookName)}`
        : s.hookId
          ? `hook(${String(s.hookId)})`
          : "hook";
    case "user_input":
      return s.fieldName ? `input.${String(s.fieldName)}` : "state";
    case "prev_response":
      return s.fieldPath ? `step.${String(s.fieldPath)}` : "step";
    case "route_param":
      return `params.${String(s.paramName || "")}`;
    case "query_param":
      return `query.${String(s.paramName || "")}`;
    case "local_storage":
      return `localStorage.${String(s.key || "")}`;
    case "session_storage":
      return `sessionStorage.${String(s.key || "")}`;
    case "cookie":
      return `cookie.${String(s.cookieName || "")}`;
    case "auth_token":
      return "auth.token";
    case "realtime_payload":
      return s.fieldPath ? `stream.${String(s.fieldPath)}` : "stream";
    case "env":
      return `env.${String(s.envKey || s.key || "")}`;
    default:
      if (typeof s.hookName === "string") return `hook.${s.hookName}`;
      if (typeof s.stateKey === "string") return `state.${s.stateKey}`;
      if (typeof s.fieldName === "string") return `input.${s.fieldName}`;
      return String(s.kind || "?");
  }
}

export function formatBindingsPreview(bindings: unknown): string {
  if (!Array.isArray(bindings) || bindings.length === 0) return "";
  return bindings
    .map((b) => {
      if (!b || typeof b !== "object") return "?";
      const rec = b as Record<string, unknown>;
      const key = String(rec.argName || rec.targetField || rec.field || rec.key || "arg");
      const val =
        rec.source !== undefined
          ? formatSourcePreview(rec.source)
          : rec.value !== undefined
            ? JSON.stringify(rec.value)
            : "?";
      return `${key}=${val}`;
    })
    .join(", ");
}

function formatNestedStepsPreview(steps: unknown, depth: number): string {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  if (depth >= 3) return `[${steps.length} step(s)]`;
  return steps.map((s) => formatActionStepSummary(s, depth + 1)).join(" -> ");
}

const ACTION_STEP_STANDARD_KEYS = new Set([
  "id",
  "name",
  "order",
  "type",
  "hookCallMode",
  "hookId",
  "hookName",
  "hookNodeId",
  "hookScope",
  "hookSetterName",
  "hookType",
  "hookValueSource",
  "hookPayloadSource",
  "hookActionName",
  "hookBindings",
  "stateKey",
  "stateTargetKind",
  "stateUpdateType",
  "stateActionName",
  "stateStoreNodeId",
  "storeName",
  "stateValueSource",
  "authCallbackUrl",
  "authEmailSource",
  "authNodeId",
  "authOperation",
  "authPasswordSource",
  "authNameSource",
  "authProvider",
  "authOrgIdSource",
  "authOutputVariable",
  "enableOnError",
  "enableOnSuccess",
  "enableOnExecuting",
  "onErrorSteps",
  "onSuccessSteps",
  "onExecutingSteps",
  "navCondition",
  "navMethod",
  "navType",
  "targetPageId",
  "targetRoute",
  "navigationType",
  "edgeId",
  "endpointId",
  "serviceNodeId",
  "requestBindings",
  "responseBindings",
  "outputVariable",
  "method",
  "route",
  "url",
  "notifyLevel",
  "notifyMessage",
  "notifyType",
  "variableSource",
  "transformerName",
  "functionRef",
  "transformBindings",
  "storageEngine",
  "storageOperation",
  "storageKey",
  "storageValueSource",
  "queryParamsUpdates",
  "queryParamKey",
  "websocketEmitterId",
  "websocketEmitterName",
  "websocketNodeId",
  "websocketBindings",
  "webrtcEmitterId",
  "webrtcEmitterName",
  "webrtcNodeId",
  "webrtcBindings",
  "conditionExpr",
  "thenSteps",
  "elseSteps",
  "trySteps",
  "catchSteps",
  "loopBody",
  "loopItemVar",
  "parallelBranches",
  "bucketId",
  "storageNodeId",
  "delayMs",
  "ms",
]);

function formatActionStepBody(st: Record<string, unknown>, type: string, depth: number): string | null {

  if (type === "auth") {
    const op = typeof st.authOperation === "string" ? st.authOperation : "auth";
    const onExecutingPreview = formatNestedStepsPreview(st.onExecutingSteps, depth);
    const onSuccessPreview = formatNestedStepsPreview(st.onSuccessSteps, depth);
    const onErrorPreview = formatNestedStepsPreview(st.onErrorSteps, depth);
    const detailParts = [`op=${op}`];
    if (op === "signInWithEmail" || op === "signUpWithEmail") {
      detailParts.push(
        `email=${st.authEmailSource ? formatSourcePreview(st.authEmailSource) : "MISSING"}`,
      );
      detailParts.push(
        `password=${st.authPasswordSource ? formatSourcePreview(st.authPasswordSource) : "MISSING"}`,
      );
      if (op === "signUpWithEmail") {
        detailParts.push(
          `name=${st.authNameSource ? formatSourcePreview(st.authNameSource) : "MISSING"}`,
        );
      }
    } else if (op === "signInSocial") {
      detailParts.push(`provider=${String(st.authProvider || "google")}`);
    } else if (op === "setActiveOrg" || op === "leaveOrg") {
      detailParts.push(
        `orgId=${st.authOrgIdSource ? formatSourcePreview(st.authOrgIdSource) : "MISSING"}`,
      );
    }
    if (typeof st.authCallbackUrl === "string" && st.authCallbackUrl) {
      detailParts.push(`callbackUrl=${st.authCallbackUrl}`);
    }
    if (typeof st.authNodeId === "string" && st.authNodeId) {
      detailParts.push(`authNodeId=${st.authNodeId}`);
    }
    if (typeof st.authOutputVariable === "string" && st.authOutputVariable) {
      detailParts.push(`out=${st.authOutputVariable}`);
    }
    if (onExecutingPreview) {
      detailParts.push(`onExecuting=[${onExecutingPreview}]`);
    }
    detailParts.push(
      `onSuccess=${onSuccessPreview ? `[${onSuccessPreview}]` : st.authCallbackUrl ? "callbackUrl" : "MISSING"}`,
    );
    detailParts.push(`onError=${onErrorPreview ? `[${onErrorPreview}]` : "MISSING"}`);
    return `auth(${detailParts.join(", ")})`;
  }

  if (type === "hook_call") {
    const hookName = String(st.hookName || "hook");
    const mode = String(st.hookCallMode || "call");
    const scope = typeof st.hookScope === "string" ? st.hookScope : undefined;
    const outVar =
      typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    const scopeSuffix = scope ? `[${scope}]` : "";
    if (mode === "setter") {
      const setter =
        (typeof st.hookSetterName === "string" && st.hookSetterName.trim()) ||
        `set${hookName.charAt(0).toUpperCase()}${hookName.slice(1)}`;
      const valSrc = st.hookValueSource ?? st.hookPayloadSource;
      return `hook_call${scopeSuffix}(${setter}(${formatSourcePreview(valSrc)})${outVar})`;
    }
    if (mode === "dispatch") {
      const payload = st.hookPayloadSource ? `, ${formatSourcePreview(st.hookPayloadSource)}` : "";
      return `hook_call${scopeSuffix}(dispatch:${String(st.hookActionName || "ACTION")}${payload}${outVar})`;
    }
    const bindings = formatBindingsPreview(st.hookBindings);
    const argCount = Array.isArray(st.hookBindings) ? st.hookBindings.length : 0;
    return `hook_call${scopeSuffix}(${hookName}(${bindings || `${argCount} args`})${outVar})`;
  }

  if (type === "state_mutation") {
    const storePrefix =
      typeof st.storeName === "string" && st.storeName ? `${st.storeName}.` : "";
    const key = String(st.stateKey || "state");
    const op = String(st.stateActionName || st.stateUpdateType || "set");
    const val = st.stateValueSource ? `(${formatSourcePreview(st.stateValueSource)})` : "";
    return `state_mutation(${storePrefix}${key}.${op}${val})`;
  }

  if (type === "api_call") {
    const method = typeof st.method === "string" ? st.method.toUpperCase() : "";
    const route =
      typeof st.route === "string"
        ? st.route
        : typeof st.url === "string"
          ? st.url
          : "";
    const ep = String(st.endpointId || "endpoint");
    const reqB = formatBindingsPreview(st.requestBindings);
    const resB = formatBindingsPreview(st.responseBindings);
    const parts = [method && route ? `${method} ${route}` : ep];
    if (method && route && st.endpointId) parts.push(`ep=${ep}`);
    if (reqB) parts.push(`req={${reqB}}`);
    if (resB) parts.push(`res={${resB}}`);
    if (typeof st.outputVariable === "string" && st.outputVariable) {
      parts.push(`out=${st.outputVariable}`);
    }
    const onExecutingPreview = formatNestedStepsPreview(st.onExecutingSteps, depth);
    const onSuccessPreview = formatNestedStepsPreview(st.onSuccessSteps, depth);
    const onErrorPreview = formatNestedStepsPreview(st.onErrorSteps, depth);
    if (onExecutingPreview) parts.push(`onExecuting=[${onExecutingPreview}]`);
    if (onSuccessPreview) parts.push(`onSuccess=[${onSuccessPreview}]`);
    if (onErrorPreview) parts.push(`onError=[${onErrorPreview}]`);
    return `api_call(${parts.join(", ")})`;
  }

  if (type === "navigation") {
    const route = String(st.targetRoute || st.targetPageId || "/");
    const extras = [
      typeof st.navigationType === "string" ? st.navigationType : "",
      typeof st.navCondition === "string" && st.navCondition !== "direct" ? st.navCondition : "",
    ]
      .filter(Boolean)
      .join(",");
    return `navigation(${route}${extras ? ` [${extras}]` : ""})`;
  }

  if (type === "notification") {
    const lvl = String(st.notifyLevel || "info");
    const msg =
      typeof st.notifyMessage === "string" && st.notifyMessage
        ? `: ${JSON.stringify(st.notifyMessage)}`
        : "";
    return `notification(${lvl}${msg})`;
  }

  if (type === "variable") {
    const varName = String(st.outputVariable || "var");
    return `variable(${varName}=${formatSourcePreview(st.variableSource)})`;
  }

  if (type === "transform") {
    const fn = String(
      st.transformerName || (st.functionRef as Record<string, unknown> | undefined)?.name || "transform",
    );
    const bindings = formatBindingsPreview(st.transformBindings);
    const out =
      typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    return `transform(${fn}(${bindings})${out})`;
  }

  if (type === "browser_storage") {
    const val = st.storageValueSource ? `=${formatSourcePreview(st.storageValueSource)}` : "";
    const out =
      typeof st.outputVariable === "string" && st.outputVariable ? ` -> ${st.outputVariable}` : "";
    return `browser_storage(${String(st.storageEngine || "localStorage")}.${String(st.storageOperation || "set")}(${String(st.storageKey || "")}${val})${out})`;
  }

  if (type === "update_query_params") {
    if (Array.isArray(st.queryParamsUpdates) && st.queryParamsUpdates.length > 0) {
      const items = st.queryParamsUpdates
        .map((u) => {
          const rec = (u && typeof u === "object" ? u : {}) as Record<string, unknown>;
          return `${String(rec.key || "param")}=${formatSourcePreview(rec.source)}`;
        })
        .join(", ");
      return `update_query_params(${items})`;
    }
    return `update_query_params(${String(st.queryParamKey || "param")})`;
  }

  if (type === "websocket_emit") {
    const target = String(st.websocketEmitterName || st.websocketEmitterId || "emit");
    const bindings = formatBindingsPreview(st.websocketBindings);
    return `websocket_emit(${target}${bindings ? `(${bindings})` : ""})`;
  }

  if (type === "webrtc_emit") {
    const target = String(st.webrtcEmitterName || st.webrtcEmitterId || "emit");
    const bindings = formatBindingsPreview(st.webrtcBindings);
    return `webrtc_emit(${target}${bindings ? `(${bindings})` : ""})`;
  }

  if (type === "condition") {
    const thenP = formatNestedStepsPreview(st.thenSteps, depth);
    const elseP = formatNestedStepsPreview(st.elseSteps, depth);
    return `condition(${String(st.conditionExpr || "expr")}${thenP ? `, then=[${thenP}]` : ""}${elseP ? `, else=[${elseP}]` : ""})`;
  }

  if (type === "try_catch") {
    const tryP = formatNestedStepsPreview(st.trySteps, depth);
    const catchP = formatNestedStepsPreview(st.catchSteps, depth);
    return `try_catch(try=[${tryP || "empty"}], catch=[${catchP || "empty"}])`;
  }

  if (type === "loop" || type === "for_each") {
    const bodyP = formatNestedStepsPreview(st.loopBody, depth);
    return `${type}(var=${String(st.loopItemVar || "item")}, body=[${bodyP || "empty"}])`;
  }

  if (type === "parallel") {
    const count = Array.isArray(st.parallelBranches) ? st.parallelBranches.length : 0;
    return `parallel(${count} branches)`;
  }

  if (type === "storage_put" || type === "storage_get" || type === "storage_delete") {
    return `${type}(${String(st.bucketId || st.storageNodeId || "bucket")})`;
  }

  if (type === "delay" || type === "wait") {
    return `${type}(${String(st.delayMs ?? st.ms ?? 0)}ms)`;
  }

  return null;
}

export function formatActionStepSummary(step: unknown, depth = 0): string {
  if (!step || typeof step !== "object") return "step";
  const st = step as Record<string, unknown>;
  const type = String(st.type || "step");
  const core = formatActionStepBody(st, type, depth);
  const extraAttrs = formatExtraAttributes(
    st,
    core ? ACTION_STEP_STANDARD_KEYS : new Set(["id", "order", "type"]),
  );
  if (!core) {
    return extraAttrs.length > 0 ? `${type}(${extraAttrs.join(", ")})` : type;
  }
  if (extraAttrs.length === 0) return core;
  return core.endsWith(")")
    ? `${core.slice(0, -1)}, ${extraAttrs.join(", ")})`
    : `${core}(${extraAttrs.join(", ")})`;
}

export function formatWebPageActionConfigSummary(action: object): string {
  const parts: string[] = [];
  const mc = asPlainObj(getObjProp(action, "mountConfig"));
  if (mc) {
    parts.push(`mount={strategy:${String(getObjProp(mc, "strategy") || "client")},cache:${String(getObjProp(mc, "cacheMode") || "no-store")}}`);
  }
  const ec = asPlainObj(getObjProp(action, "effectConfig"));
  if (ec) {
    const rawDeps = getObjProp(ec, "dependencies");
    const deps = Array.isArray(rawDeps) ? rawDeps.join(",") : "";
    const rawVarMaps = getObjProp(ec, "variableMappings");
    const vars = Array.isArray(rawVarMaps)
      ? rawVarMaps
          .map((v) => {
            const vObj = asPlainObj(v);
            return String((vObj ? getObjProp(vObj, "variableName") : undefined) || "");
          })
          .filter(Boolean)
          .join(",")
      : "";
    const debounceMs = getObjProp(ec, "debounceMs");
    parts.push(`effect={deps:[${deps}]${vars ? `,vars:[${vars}]` : ""}${debounceMs ? `,debounce:${debounceMs}ms` : ""}}`);
  }
  const ic = asPlainObj(getObjProp(action, "intervalConfig"));
  if (ic) {
    parts.push(`interval={${String(getObjProp(ic, "intervalMs") ?? 5000)}ms,immediate:${Boolean(getObjProp(ic, "runImmediately"))}}`);
  }
  const pc = asPlainObj(getObjProp(action, "paramChangeConfig"));
  if (pc) {
    const rawWp = getObjProp(pc, "watchPathParams");
    const rawWq = getObjProp(pc, "watchQueryParams");
    const wp = Array.isArray(rawWp) ? rawWp.join(",") : "";
    const wq = Array.isArray(rawWq) ? rawWq.join(",") : "";
    parts.push(`paramChange={path:[${wp}],query:[${wq}]}`);
  }
  const uc = asPlainObj(getObjProp(action, "unmountConfig"));
  if (uc) {
    parts.push(`unmount={scope:${String(getObjProp(uc, "scope") || "page")},keepalive:${Boolean(getObjProp(uc, "keepalive"))}}`);
  }
  const tc = asPlainObj(getObjProp(action, "timingConfig"));
  if (tc) {
    const mode = getObjProp(tc, "mode");
    if (mode && mode !== "none") {
      parts.push(`timing={${String(mode)}:${String(getObjProp(tc, "delayMs") ?? 300)}ms}`);
    }
  }
  const ehc = asPlainObj(getObjProp(action, "eventHandlerConfig"));
  if (ehc) {
    const rawKeyFilter = getObjProp(ehc, "keyFilter");
    const defaultTargetRef = getObjProp(ehc, "defaultTargetRef");
    const flags = [
      getObjProp(ehc, "preventDefault") ? "preventDefault" : "",
      getObjProp(ehc, "stopPropagation") ? "stopPropagation" : "",
      getObjProp(ehc, "ignoreWhilePending") ? "ignoreWhilePending" : "",
      Array.isArray(rawKeyFilter) && rawKeyFilter.length > 0 ? `keys:[${rawKeyFilter.join(",")}]` : "",
      defaultTargetRef ? `ref:${String(defaultTargetRef)}` : "",
    ].filter(Boolean);
    if (flags.length > 0) parts.push(`handler={${flags.join(",")}}`);
  }
  const navCond = getObjProp(action, "navigationCondition");
  if (typeof navCond === "string" && navCond !== "direct") {
    parts.push(`navCond=${navCond}`);
  }
  const targetRoute = getObjProp(action, "targetRoute");
  if (typeof targetRoute === "string" && targetRoute) {
    parts.push(`targetRoute=${targetRoute}`);
  }
  return parts.join(", ");
}

function formatActionStepFlow(steps: Array<Record<string, unknown>>): string {
  return steps
    .map((st) => {
      const stType = typeof st.type === "string" ? st.type : "step";
      if (stType === "api_call") {
        const legacy = st as {
          method?: string;
          route?: string;
          url?: string;
          endpointId?: string;
          requestBindings?: unknown;
          responseBindings?: unknown;
          onExecutingSteps?: unknown;
          onSuccessSteps?: unknown;
          onErrorSteps?: unknown;
          outputVariable?: string;
        };
        const m = typeof legacy.method === "string" ? legacy.method.toUpperCase() : "";
        const r =
          typeof legacy.route === "string"
            ? legacy.route
            : typeof legacy.url === "string"
              ? legacy.url
              : "";
        if (
          m &&
          r &&
          !legacy.requestBindings &&
          !legacy.responseBindings &&
          !legacy.onExecutingSteps &&
          !legacy.onSuccessSteps &&
          !legacy.onErrorSteps &&
          !legacy.outputVariable
        ) {
          return `${stType} ${m} ${r}`;
        }
      }
      return formatActionStepSummary(st);
    })
    .join(" -> ");
}

function formatWebPageNode(ctx: NodeFormatContext): void {
  const {
    nid,
    label,
    data,
    isTopology,
    omitDisconnectedDiagnostics,
    allKnownEdges,
    allKnownNodes,
    lines,
    detectedErrors,
    includeDeterministicHandles = true,
  } = ctx;

  const connectedWebAppEdge = allKnownEdges.find((e) => {
    const isTarget = e.target === nid;
    const isSource = e.source === nid;
    if (!isTarget && !isSource) return false;
    const otherId = isSource ? e.target : e.source;
    const otherNode = allKnownNodes.find((node) => (node.nodeId || node.id) === otherId);
    return otherNode?.type === "webApp";
  });
  const connectedWebAppId = connectedWebAppEdge
    ? connectedWebAppEdge.source === nid
      ? connectedWebAppEdge.target
      : connectedWebAppEdge.source
    : null;
  const isDisconnected = !connectedWebAppId;
  if (isDisconnected && !omitDisconnectedDiagnostics) {
    detectedErrors.push(
      `WebPage "${label}" [id: \`${nid}\`, route: ${data.route ?? "/"}] is DISCONNECTED (not connected to any WebApp node — call \`connect_web_page_to_zone(webPageNodeId='${nid}', zone='<zoneId or handleId>')\` to connect it).`,
    );
  }
  const connectionLabel = !isDisconnected
    ? `connectedWebAppId=${connectedWebAppId}`
    : omitDisconnectedDiagnostics
      ? "connected=unknown (edges omitted)"
      : isTopology
        ? "connected=false (DISCONNECTED)"
        : "connected=false (DISCONNECTED: not connected to any WebApp node)";
  lines.push(
    isTopology
      ? `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, ${connectionLabel}`
      : `  route=${data.route ?? "/"}, isLayout=${Boolean(data.isLayout)}, zoneId=${data.zoneId ?? "none"}, access=${data.accessType ?? "public"}, renderMode=${data.renderMode ?? "client"}, ${connectionLabel}`,
  );
  if (!isTopology) {
    if (includeDeterministicHandles) {
      lines.push(`  handles: target=\`page-in\``);
    }
    const formatPageListener = (raw: unknown, fallbackKind: string): string => {
      const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const name = String(l.eventName || l.name || l.id || fallbackKind);
      const listenerExtras = formatExtraAttributes(
        l,
        new Set(["id", "eventName", "name"]),
      );
      const attrs = [
        l.id ? `id=${JSON.stringify(String(l.id))}` : "",
        ...listenerExtras,
      ].filter(Boolean);
      return attrs.length > 0 ? `${name}(${attrs.join(", ")})` : name;
    };
    const wsListeners = Array.isArray(data.websocketListeners)
      ? data.websocketListeners
      : [];
    if (data.websocketEnabled === true || wsListeners.length > 0) {
      lines.push(
        `  websocket: enabled=${Boolean(data.websocketEnabled)}, listeners=[${wsListeners.map((l) => formatPageListener(l, "ws")).join(", ")}]`,
      );
    }
    const rtcListeners = Array.isArray(data.webrtcListeners)
      ? data.webrtcListeners
      : [];
    if (data.webrtcEnabled === true || rtcListeners.length > 0) {
      lines.push(
        `  webrtc: enabled=${Boolean(data.webrtcEnabled)}, listeners=[${rtcListeners.map((l) => formatPageListener(l, "rtc")).join(", ")}]`,
      );
    }
  }
const SECTION_HANDLED_KEYS = new Set([
  "id",
  "name",
  "renderMode",
  "loadStrategy",
  "title",
  "description",
  "uiPrompt",
  "libraries",
  "stateObjects",
  "hookRefs",
  "localHooks",
  "actions",
  "componentBindings",
]);
const STATE_OBJ_HANDLED_KEYS = new Set([
  "id",
  "name",
  "type",
  "isArray",
  "storeName",
  "storeNodeId",
  "description",
  "initialValue",
]);
const HOOK_REF_HANDLED_KEYS = new Set(["hookName", "hookId", "hookNodeId", "hookScope"]);
const LOCAL_HOOK_HANDLED_KEYS = new Set([
  "id",
  "name",
  "hookType",
  "valueType",
  "setterName",
  "initialValue",
  "deps",
  "effectTrigger",
]);
const ACTION_HANDLED_KEYS = new Set([
  "id",
  "name",
  "event",
  "description",
  "actionSteps",
  "mountConfig",
  "effectConfig",
  "intervalConfig",
  "paramChangeConfig",
  "unmountConfig",
  "timingConfig",
  "eventHandlerConfig",
  "navigationCondition",
  "targetRoute",
]);
const COMPONENT_BINDING_HANDLED_KEYS = new Set([
  "id",
  "name",
  "componentType",
  "label",
  "propMappings",
  "elements",
  "variant",
  "valueStateName",
  "disabledStateName",
  "loadingStateName",
  "triggerEvent",
  "actionId",
  "actionName",
  "stackTier",
  "interactionKind",
]);

function formatLocalHookEntries(hooks: ReadonlyArray<unknown>, includeEffectTrigger: boolean): string {
  return hooks
    .map((h) => {
      const hRec = (h && typeof h === "object" ? h : {}) as Record<string, unknown>;
      const deps =
        Array.isArray(hRec.deps) && hRec.deps.length > 0
          ? `, deps=${formatCompactRecord(hRec.deps)}`
          : "";
      const extras = formatExtraAttributes(hRec, LOCAL_HOOK_HANDLED_KEYS);
      const extrasStr = extras.length > 0 ? `, ${extras.join(", ")}` : "";
      const trigStr =
        includeEffectTrigger && hRec.effectTrigger
          ? `, trigger=${String(hRec.effectTrigger)}`
          : "";
      return `${String(hRec.name || "")}:${String(hRec.hookType || "useState")}(id="${String(hRec.id || "")}"${hRec.valueType ? `, valueType="${String(hRec.valueType)}"` : ""}${hRec.setterName ? `, setter="${String(hRec.setterName)}"` : ""}${hRec.initialValue !== undefined ? `, initial=${JSON.stringify(hRec.initialValue)}` : ""}${deps}${trigStr}${extrasStr})`;
    })
    .join(", ");
}

  const pageLocalHooks = Array.isArray(data.localHooks) ? data.localHooks : [];
  if (!isTopology && pageLocalHooks.length > 0) {
    lines.push(`  localHooks: ${formatLocalHookEntries(pageLocalHooks, false)}`);
  }
  const sections = data.sections || [];
  if (isTopology) {
    if (sections.length > 0) {
      lines.push(
        `  sections: ${sections
          .map((sec) => {
            const acts = (sec.actions || [])
              .map((a) => `${a.name}:${a.event || "click"}`)
              .join(",");
            const comps = (sec.componentBindings || [])
              .map((c) => {
                const compKind = c.componentType || c.name || "component";
                const compLabel = c.name && c.name !== compKind ? `:${c.name}` : "";
                return `${compKind}${compLabel}`;
              })
              .join(",");
            return `${sec.name}(id="${sec.id}", states=${sec.stateObjects?.length ?? 0}, actions=[${acts}]${comps ? `, components=[${comps}]` : ""})`;
          })
          .join("; ")}`,
      );
    }
  } else {
    for (const sec of sections) {
      const secRenderMode = getObjProp(sec, "renderMode");
      const secLoadStrategy = getObjProp(sec, "loadStrategy");
      const secTitle = getObjProp(sec, "title");
      const secExtras = [
        secRenderMode ? `renderMode=${String(secRenderMode)}` : "",
        secLoadStrategy ? `loadStrategy=${String(secLoadStrategy)}` : "",
        secTitle && secTitle !== sec.name ? `title=${JSON.stringify(secTitle)}` : "",
        sec.description ? `desc=${JSON.stringify(sec.description)}` : "",
        sec.uiPrompt ? `uiPrompt=${JSON.stringify(sec.uiPrompt)}` : "",
        Array.isArray(sec.libraries) && sec.libraries.length > 0
          ? `libraries=[${sec.libraries.join(",")}]`
          : "",
        ...formatExtraAttributes(sec, SECTION_HANDLED_KEYS),
      ]
        .filter(Boolean)
        .join(", ");
      lines.push(`  section "${sec.name}" [secId: \`${sec.id}\`${secExtras ? `, ${secExtras}` : ""}]`);
      if (sec.stateObjects?.length) {
        lines.push(
          `    stateObjects: ${sec.stateObjects
            .map((st) => {
              const initialVal = getObjProp(st, "initialValue");
              const extraParts = [
                `id="${st.id}"`,
                st.isArray ? "isArray=true" : "",
                st.storeName ? `store=${st.storeName}` : "",
                st.storeNodeId ? `storeNodeId=${st.storeNodeId}` : "",
                st.description ? `desc=${JSON.stringify(st.description)}` : "",
                initialVal !== undefined
                  ? `initial=${JSON.stringify(initialVal)}`
                  : "",
                includeDeterministicHandles
                  ? `inHandle="${getSectionStateInHandle(sec.id, st.id)}"`
                  : "",
                ...formatExtraAttributes(st, STATE_OBJ_HANDLED_KEYS),
              ]
                .filter(Boolean)
                .join(", ");
              return `${st.name}:${st.type || "any"}(${extraParts})`;
            })
            .join(", ")}`,
        );
      }
      if (Array.isArray(sec.hookRefs) && sec.hookRefs.length > 0) {
        lines.push(
          `    hookRefs: ${sec.hookRefs
            .map((ref) => {
              const refExtras = formatExtraAttributes(ref, HOOK_REF_HANDLED_KEYS);
              const refExtrasStr = refExtras.length > 0 ? `, ${refExtras.join(", ")}` : "";
              return `${ref.hookName || ref.hookId}[hookNodeId="${ref.hookNodeId}", hookId="${ref.hookId}", scope=${ref.hookScope || "zone"}${includeDeterministicHandles ? `, inHandle="${getSectionHookInHandle(sec.id, ref.hookId)}"` : ""}${refExtrasStr}]`;
            })
            .join(", ")}`,
        );
      }
      if (Array.isArray(sec.localHooks) && sec.localHooks.length > 0) {
        lines.push(`    localHooks: ${formatLocalHookEntries(sec.localHooks, true)}`);
      }
      if (sec.actions?.length) {
        lines.push(
          `    actions: ${sec.actions
            .map((a) => {
              const steps = Array.isArray(a.actionSteps) ? a.actionSteps : [];
              const flow = formatActionStepFlow(steps as Array<Record<string, unknown>>);
              const cfgSummary = formatWebPageActionConfigSummary(a);
              const descPart = a.description ? `, desc=${JSON.stringify(a.description)}` : "";
              const actionExtras = formatExtraAttributes(a, ACTION_HANDLED_KEYS);
              const actionExtrasStr =
                actionExtras.length > 0 ? `, ${actionExtras.join(", ")}` : "";
              const handlePart = includeDeterministicHandles
                ? `outHandle="${getWebPageActionOutHandle(a.id)}", inHandle="${getWebPageActionInHandle(a.id, a.event)}", `
                : "";
              return `${a.name}[id="${a.id}", event=${a.event || "click"}${cfgSummary ? `, ${cfgSummary}` : ""}${descPart}${actionExtrasStr}](${handlePart}steps=${steps.length}${flow ? `, flow=[${flow}]` : ""})`;
            })
            .join(", ")}`,
        );
      }
      if (sec.componentBindings?.length) {
        lines.push(
          `    components: ${sec.componentBindings
            .map((c) => {
              const pmObj = asPlainObj(c.propMappings);
              const labelBindRaw = pmObj ? getObjProp(pmObj, "labelBinding") : undefined;
              const labelBind =
                typeof labelBindRaw === "string" && labelBindRaw.trim()
                  ? labelBindRaw.trim()
                  : "";
              const rawCompLabel =
                typeof c.label === "string" && c.label.trim() ? c.label.trim() : "";
              const effectiveLabel =
                labelBind ||
                (rawCompLabel && rawCompLabel !== String(c.name || "").trim()
                  ? rawCompLabel
                  : "");
              const pmClean = pmObj
                ? Object.fromEntries(
                    Object.entries(pmObj).filter(([k]) => k !== "labelBinding" && k !== "extraProps"),
                  )
                : undefined;
              const pmExtra = pmObj ? getObjProp(pmObj, "extraProps") : undefined;
              const pmExtraObj = asPlainObj(pmExtra);
              const elementsVal = getObjProp(c, "elements");
              const nestedEls = Array.isArray(elementsVal) && elementsVal.length > 0
                ? `, elements=${formatCompactRecord(elementsVal)}`
                : "";
              const stackTierVal = getObjProp(c, "stackTier");
              const interactionKindVal = getObjProp(c, "interactionKind");
              const compExtras = formatExtraAttributes(c, COMPONENT_BINDING_HANDLED_KEYS);
              const compExtrasStr =
                compExtras.length > 0 ? `, ${compExtras.join(", ")}` : "";
              return `${c.componentType || c.name || "component"}(id="${c.id}"${c.name && c.name !== c.componentType ? `, name="${c.name}"` : ""}${effectiveLabel ? `, label=${effectiveLabel}` : ""}${c.variant && c.variant !== "default" ? `, variant=${c.variant}` : ""}${c.valueStateName && c.componentType !== "button" ? `, value=${c.valueStateName}` : ""}${c.disabledStateName ? `, disabled=${c.disabledStateName}` : ""}${c.loadingStateName ? `, loading=${c.loadingStateName}` : ""}${c.triggerEvent ? `, trigger=${c.triggerEvent}` : ""}${c.actionId ? `, action=${c.actionId}` : ""}${pmClean && Object.keys(pmClean).length > 0 ? `, propMappings=${formatCompactRecord(pmClean)}` : ""}${pmExtraObj && Object.keys(pmExtraObj).length > 0 ? `, extraProps=${formatCompactRecord(pmExtraObj)}` : ""}${stackTierVal ? `, tier=${String(stackTierVal)}` : ""}${interactionKindVal ? `, kind=${String(interactionKindVal)}` : ""}${nestedEls}${compExtrasStr})`;
            })
            .join(", ")}`,
        );
      }
    }
  }
  const rtcs = data.realtimeConnections || [];
  if (rtcs.length > 0) {
    lines.push(
      `  realtimeConnections: ${rtcs
        .map((r) => {
          if (isTopology) {
            return `${r.protocol}:${r.eventName || r.id}(rtcId="${r.id}")`;
          }
          const rRec = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
          const rtcExtras = formatExtraAttributes(
            rRec,
            new Set(["id", "protocol", "eventName"]),
          );
          return `${r.protocol}:${r.eventName || r.id}(${[`rtcId="${r.id}"`, ...rtcExtras].join(", ")})`;
        })
        .join(", ")}`,
    );
  }
}

function formatAuthNode(ctx: NodeFormatContext): void {
  const {
    data,
    isTopology,
    lines,
    includeDeterministicHandles = true,
    includeInternalMappings = true,
  } = ctx;
  if (isTopology) {
    const oauthList = (data.providers?.oauth || []).map((o) => o.provider).filter(Boolean);
    lines.push(
      `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, plugins=[${(data.plugins || []).join(",")}], oauth=[${oauthList.join(",")}], rbac=${Boolean(data.rbac)}, org=${Boolean(data.organization?.enabled)}, magicLink=${Boolean(data.providers?.magicLink)}`,
    );
    return;
  }
  lines.push(
    `  framework=${data.framework || DEFAULT_AUTH_FRAMEWORK}, version=${data.version || DEFAULT_BETTER_AUTH_VERSION}, dbAdapter=${data.dbAdapter || "drizzle"}, plugins=[${(data.plugins || []).join(",")}], dbId=${data.databaseId ?? "none"}, serviceAuthStrategy=${data.serviceAuthStrategy || "auto"}`,
  );
  const serializeObj = includeInternalMappings
    ? (v: unknown) => JSON.stringify(v)
    : (v: unknown) => formatCompactRecord(v);

  if (data.providers) {
    const ep = data.providers.emailPassword;
    const epExtras =
      ep && typeof ep === "object"
        ? formatExtraAttributes(
            ep,
            new Set([
              "enabled",
              "requireVerification",
              "minLength",
              "requireUppercase",
              "requireNumbers",
              "requireSpecialChars",
              "rateLimit",
            ]),
          )
        : [];
    const oauthList = (data.providers.oauth || [])
      .map((o) => {
        if (!o || !o.provider) return "";
        const oExtras = formatExtraAttributes(o, new Set(["provider"]));
        return oExtras.length > 0 ? `${o.provider}(${oExtras.join(", ")})` : o.provider;
      })
      .filter(Boolean);
    const epText = ep
      ? `{enabled:${Boolean(ep.enabled)},requireVerification:${Boolean(ep.requireVerification)},minLength:${ep.minLength ?? 8},upper:${Boolean(ep.requireUppercase)},num:${Boolean(ep.requireNumbers)},special:${Boolean(ep.requireSpecialChars)}${ep.rateLimit ? `,rateLimit:${serializeObj(ep.rateLimit)}` : ""}${epExtras.length > 0 ? `,${epExtras.join(",")}` : ""}}`
      : "default";
    const provExtraAttrs = formatExtraAttributes(
      data.providers,
      new Set(["emailPassword", "oauth", "magicLink", "passkey", "accountLinking"]),
    );
    const provExtraSuffix =
      provExtraAttrs.length > 0 ? `, ${provExtraAttrs.join(", ")}` : "";
    const providerExtras = includeInternalMappings
      ? `, oauth=[${oauthList.join(",")}], magicLink=${Boolean(data.providers.magicLink)}, passkey=${Boolean(data.providers.passkey)}${data.providers.accountLinking ? `, accountLinking=${JSON.stringify(data.providers.accountLinking)}` : ""}${provExtraSuffix}`
      : `${oauthList.length > 0 ? `, oauth=[${oauthList.join(",")}]` : ""}${data.providers.magicLink ? ", magicLink=true" : ""}${data.providers.passkey ? ", passkey=true" : ""}${data.providers.accountLinking ? `, accountLinking=${formatCompactRecord(data.providers.accountLinking)}` : ""}${provExtraSuffix}`;
    lines.push(`  providers: emailPassword=${epText}${providerExtras}`);
  }
  if (data.rbac) lines.push(`  rbac=${serializeObj(data.rbac)}`);
  if (data.organization) lines.push(`  organization=${serializeObj(data.organization)}`);
  if (data.session) lines.push(`  session=${serializeObj(data.session)}`);
  if (data.secondaryStorage?.enabled) {
    lines.push(`  secondaryStorage=${serializeObj(data.secondaryStorage)}`);
  }
  if (data.jwtConfig && Object.keys(data.jwtConfig).length > 0) {
    lines.push(`  jwtConfig=${serializeObj(data.jwtConfig)}`);
  }
  if (data.revocationCheck?.enabled) {
    lines.push(`  revocationCheck=${serializeObj(data.revocationCheck)}`);
  }
  if (Array.isArray(data.trustedOrigins) && data.trustedOrigins.length > 0) {
    lines.push(`  trustedOrigins=${serializeObj(data.trustedOrigins)}`);
  }
  if (Array.isArray(data.hooks) && data.hooks.length > 0) {
    lines.push(
      `  hooks=[${data.hooks
        .map((h) => {
          const basePrefix =
            h.hookType === "db"
              ? `db:${h.phase || "after"}:${h.model || "user"}.${h.operation || "create"}`
              : `endpoint:${h.phase || "after"}:${h.event || "/sign-up"}`;
          const hookExtras = formatExtraAttributes(
            h,
            new Set(["hookType", "phase", "model", "operation", "event", "enabled"]),
          );
          const extraStr = hookExtras.length > 0 ? `, ${hookExtras.join(", ")}` : "";
          return `${basePrefix}(enabled=${h.enabled ?? true}${extraStr})`;
        })
        .join(", ")}]`,
    );
  }
  if (data.tableMappings) {
    lines.push(`  tableMappings=${serializeObj(data.tableMappings)}`);
  }
  if (Array.isArray(data.additionalUserTables) && data.additionalUserTables.length > 0) {
    lines.push(`  additionalUserTables=${serializeObj(data.additionalUserTables)}`);
  }
  if (Array.isArray(data.additionalTables) && data.additionalTables.length > 0) {
    lines.push(`  additionalTables=${serializeObj(data.additionalTables)}`);
  }
  if (data.redirects) {
    lines.push(`  redirects=${serializeObj(data.redirects)}`);
  }
  if (data.paymentsPlugin) lines.push(`  paymentsPlugin=${serializeObj(data.paymentsPlugin)}`);
  if (data.emailPlugin) lines.push(`  emailPlugin=${serializeObj(data.emailPlugin)}`);
  if (includeDeterministicHandles) {
    lines.push(`  handles: targets=\`payments-plugin-in\`, \`email-plugin-in\`; source=\`auth-out\``);
  }
}

function formatHookNode(ctx: NodeFormatContext): void {
  const { nid, label, data, isTopology, lines, detectedErrors } = ctx;
  const hookScope = data.scope === "app" ? "app" : "zone";
  const hookItems = Array.isArray(data.reactHooks) ? data.reactHooks : [];
  const HOOK_ITEM_HANDLED_KEYS = new Set([
    "id",
    "name",
    "hookType",
    "shareMode",
    "valueType",
    "actionSteps",
  ]);
  const hooks = hookItems
    .map((h) => {
      const hId = h.id ?? "";
      const hName = h.name ?? hId;
      const hType = h.hookType ?? "custom";
      const isValidScope = canUseHookInScope(hType, hookScope);
      if (!isValidScope) {
        detectedErrors.push(
          `HookNode "${label}" [id: \`${nid}\`] contains component-local hook "${hName}" (${hType}) which is disallowed at ${hookScope} scope (move to WebPage/Section localHooks).`,
        );
      }
      const shareMode = isValidScope
        ? resolveEffectiveShareMode(
            {
              hookType: hType,
              shareMode: h.shareMode,
              targetEndpointId: h.targetEndpointId,
              name: hName,
            },
            hookScope,
          )
        : h.shareMode || "inline";
      const handles = hId ? `, out="${getHookOutHandle(hId)}", in="${getHookInHandle(hId)}"` : "";
      const stepFlow =
        Array.isArray(h.actionSteps) && h.actionSteps.length > 0
          ? `, steps=[${h.actionSteps
              .map((st: { type?: string; defineHookType?: string; defineHookVarName?: string }) =>
                st.type === "define_hook"
                  ? `define_hook ${st.defineHookType || "useState"}(${st.defineHookVarName || "value"})`
                  : isTopology
                    ? st.type || "step"
                    : formatActionStepSummary(st),
              )
              .join(" -> ")}]`
          : "";
      const hookExtras = !isTopology
        ? formatExtraAttributes(h, HOOK_ITEM_HANDLED_KEYS)
        : [];
      const extrasSuffix = hookExtras.length > 0 ? `, ${hookExtras.join(", ")}` : "";
      return `${hName}:${hType}(id="${hId}", mode=${shareMode}${h.valueType ? `, valueType="${h.valueType}"` : ""}${stepFlow}${handles}${extrasSuffix})`;
    })
    .join(", ");
  lines.push(
    `  scope=${hookScope}, zoneId=${data.zoneId ?? ""}${data.targetWebAppId ? `, targetWebAppId=${data.targetWebAppId}` : ""}, reactHooks=[${hooks}]`,
  );
}

function readFieldNames(arr: unknown): string[] {
  return Array.isArray(arr)
    ? arr
        .map((item) =>
          item && typeof item === "object" && "name" in item
            ? String((item as { name?: unknown }).name || "").trim()
            : "",
        )
        .filter(Boolean)
    : [];
}

function readRawJsonKeys(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return Object.keys(parsed as Record<string, unknown>);
    }
  } catch {
    // ignore non-JSON raw preview
  }
  return [];
}

const ENDPOINT_HANDLED_KEYS = new Set([
  "id",
  "nodeId",
  "name",
  "type",
  "pathParams",
  "queryParams",
  "headers",
  "requestBody",
  "responseBody",
  "responseFields",
  "summary",
  "businessLogic",
  "pipelineSteps",
  "steps",
]);
const EVENT_HANDLED_KEYS = new Set([
  "id",
  "nodeId",
  "name",
  "variant",
]);
const PIPELINE_STEP_CORE_HANDLED_KEYS = new Set([
  "id",
  "name",
  "type",
  "order",
  "outputVariable",
  "inputBindings",
]);
const PIPELINE_STEP_LANGGRAPH_HANDLED_KEYS = new Set([
  ...PIPELINE_STEP_CORE_HANDLED_KEYS,
  "langGraphTargetNodeId",
  "langGraphAction",
  "langGraphThreadIdSource",
  "langGraphHistoryFormat",
  "langGraphHistoryPaginationEnabled",
  "langGraphStreamingEnabled",
  "langGraphStreamingProtocol",
  "langGraphStreamModes",
  "clientDeliveryTargetPageId",
  "clientDeliveryEventName",
  "langGraphStreamIncludeReasoning",
  "langGraphStreamSubgraphs",
  "langGraphOutputMode",
  "langGraphTrackTokenUsage",
]);

function summarizeEndpointFieldSchemas(ep: object): string {
  const sections: string[] = [];
  const formatFieldList = (label: string, arr: unknown) => {
    if (!Array.isArray(arr) || arr.length === 0) return;
    let hasRichMeta = false;
    const formatted = arr
      .map((item) => {
        const rec = asPlainObj(item);
        if (!rec) return "";
        const rawName = getObjProp(rec, "name");
        const rawId = getObjProp(rec, "id");
        const name = String(rawName || rawId || "").trim();
        if (!name) return "";
        const rawType = getObjProp(rec, "type");
        const typeStr = typeof rawType === "string" && rawType ? rawType : "";
        const rawIsArray = getObjProp(rec, "isArray");
        const isArr = Boolean(rawIsArray) && !typeStr.endsWith("[]");
        const rawRequired = getObjProp(rec, "required");
        const reqFlag = rawRequired === false ? "?" : rawRequired === true ? "!" : "";
        const rawDefault = getObjProp(rec, "defaultValue");
        const defVal =
          rawDefault !== undefined ? `=${JSON.stringify(rawDefault)}` : "";
        const extraPairs = formatExtraAttributes(
          rec,
          new Set(["id", "name", "type", "required", "isArray", "defaultValue"]),
        );
        if (typeStr || rawRequired !== undefined || rawIsArray !== undefined || defVal || extraPairs.length > 0) {
          hasRichMeta = true;
        }
        const metaStr = extraPairs.length > 0 ? `{${extraPairs.join(",")}}` : "";
        return `${name}${reqFlag}${typeStr ? `:${typeStr}${isArr ? "[]" : ""}` : isArr ? ":any[]" : ""}${defVal}${metaStr}`;
      })
      .filter(Boolean);
    if (hasRichMeta && formatted.length > 0) {
      sections.push(`${label}=[${formatted.join(", ")}]`);
    }
  };
  formatFieldList("params", getObjProp(ep, "pathParams"));
  formatFieldList("query", getObjProp(ep, "queryParams"));
  formatFieldList("headers", getObjProp(ep, "headers"));
  const reqBody = asPlainObj(getObjProp(ep, "requestBody"));
  formatFieldList("body", reqBody ? getObjProp(reqBody, "fields") : undefined);
  const reqRawJson = reqBody ? getObjProp(reqBody, "rawJson") : undefined;
  if (typeof reqRawJson === "string" && reqRawJson.trim()) {
    sections.push(`bodyJson=${reqRawJson.trim()}`);
  }
  const resBody = asPlainObj(getObjProp(ep, "responseBody"));
  formatFieldList("response", (resBody ? getObjProp(resBody, "fields") : undefined) ?? getObjProp(ep, "responseFields"));
  const resRawJson = resBody ? getObjProp(resBody, "rawJson") : undefined;
  if (typeof resRawJson === "string" && resRawJson.trim()) {
    sections.push(`responseJson=${resRawJson.trim()}`);
  }
  return sections.length > 0 ? `, fieldSchemas={${sections.join("; ")}}` : "";
}

function formatStepDetailsSummary(steps: PipelineStepDraft[]): string {
  const details = steps
    .map((s) => {
      const bindings = Array.isArray(s.inputBindings)
        ? s.inputBindings
            .map((b) => {
              const src = b?.source;
              if (!src) return `${b?.argName || ""}=?`;
              if (src.kind === "step_output") {
                return `${b.argName}<=step:${src.stepId || "?"}${src.field ? `.${src.field}` : ""}`;
              }
              if (src.kind === "inline") {
                return `${b.argName}=${JSON.stringify(src.value)}`;
              }
              return `${b.argName}<=${src.kind}${src.field ? `.${src.field}` : ""}`;
            })
            .join(",")
        : "";
      const handledKeys =
        s.type === "langgraph_invoke"
          ? PIPELINE_STEP_LANGGRAPH_HANDLED_KEYS
          : PIPELINE_STEP_CORE_HANDLED_KEYS;
      const stepExtras = formatExtraAttributes(
        s,
        handledKeys,
        s.enabled === true ? new Set(["enabled"]) : undefined,
      );
      const extrasSuffix = stepExtras.length > 0 ? `[${stepExtras.join(",")}]` : "";
      return `${s.id || ""}:${s.type}${s.outputVariable ? `->${s.outputVariable}` : ""}${bindings ? `(${bindings})` : ""}${extrasSuffix}`;
    })
    .join("; ");
  return `, stepDetails=[${details}]`;
}

function formatServiceNode(ctx: NodeFormatContext): void {
  const {
    nid,
    type,
    label,
    data,
    isTopology,
    isFullDetail,
    omitDisconnectedDiagnostics,
    allKnownNodes,
    allKnownEdges,
    validationNodes,
    validationEdges,
    endpoints,
    events,
    lines,
    detectedErrors,
    includeDeterministicHandles = true,
  } = ctx;

  const roleLabel =
    type === "serverless"
      ? "ServerlessNode"
      : type === "api_gateway"
        ? "APIGatewayNode"
        : "ServiceNode - Backend API";
  lines.push(
    `  [${roleLabel}] port=${data.port ?? ""}, tech=${data.techStack ?? "express"}${data.techVersion ? `@${data.techVersion}` : ""}${includeDeterministicHandles ? "; target=`types-in`" : ""}`,
  );
  const nodeEps = endpoints.filter((e) => e.nodeId === nid);
  const formatNodes =
    validationNodes && validationNodes.length > 0
      ? validationNodes
      : hydrateEntityDbOperationsForValidation(
          allKnownNodes.map((n) => ({
            id: n.nodeId || n.id || "unknown",
            type: n.type,
            position: n.position || { x: 0, y: 0 },
            data: (n.data || {}) as Record<string, unknown>,
          })),
        );
  const effectiveValidationEdges =
    validationEdges && validationEdges.length > 0 ? validationEdges : allKnownEdges;

  if (nodeEps.length > 0) {
    lines.push(
      `  endpoints: ${nodeEps
        .map((ep) => {
          const steps = Array.isArray(ep.pipelineSteps)
            ? (ep.pipelineSteps as PipelineStepDraft[])
            : [];
          const allSteps = flattenAllPipelineSteps(steps);
          const unmapped = allSteps
            .filter((s) => s.enabled !== false && s.type === "db_operation")
            .map((s) => {
              const missing = findUnmappedDbOperationArgs(s, formatNodes);
              if (missing.length > 0) {
                detectedErrors.push(
                  `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name}": unmapped db_operation args [${missing.join(", ")}]`,
                );
                return `${s.name}(missing=[${missing.join(",")}])`;
              }
              return null;
            })
            .filter((v): v is string => Boolean(v));
          const stepErrors = allSteps
            .filter((s) => s.enabled !== false)
            .map((s) => {
              const issues = getStepValidationIssues(s, formatNodes, ep);
              if (issues.length > 0) {
                detectedErrors.push(
                  `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\` step "${s.name || s.type}": ${issues.join(" | ")}`,
                );
                return `${s.name || s.type}(${issues.join(" | ")})`;
              }
              return null;
            })
            .filter((v): v is string => Boolean(v));
          const epPipelineIssues = !omitDisconnectedDiagnostics
            ? getEndpointPipelineValidationIssues(ep, nid, formatNodes, effectiveValidationEdges)
            : [];
          const extraEpErrors: string[] = [];
          for (const epIssue of epPipelineIssues) {
            const alreadyRecorded =
              stepErrors.some((se) => se.includes(epIssue)) ||
              (unmapped.length > 0 && epIssue.includes("has unconfigured inputs"));
            if (!alreadyRecorded) {
              detectedErrors.push(
                `**${label}** (serviceNodeId=\`${nid}\`, endpointId=\`${ep.id}\`) \`${ep.type} ${ep.name}\`: ${epIssue}`,
              );
              extraEpErrors.push(epIssue);
            }
          }
          const combinedEpErrors = [...stepErrors, ...extraEpErrors];
          const pathNames = readFieldNames(ep.pathParams);
          const queryNames = readFieldNames(ep.queryParams);
          const headerNames = readFieldNames(ep.headers);
          const reqBody = ep.requestBody as { fields?: unknown; rawJson?: unknown } | undefined;
          const bodyNames = Array.from(
            new Set([
              ...readFieldNames(reqBody?.fields),
              ...readRawJsonKeys(reqBody?.rawJson),
            ]),
          );
          const resBody = (
            ep as { responseBody?: { fields?: unknown; rawJson?: unknown }; responseFields?: unknown }
          ).responseBody;
          const resFields = (ep as { responseFields?: unknown }).responseFields;
          const responseNames = Array.from(
            new Set([
              ...readFieldNames(resBody?.fields),
              ...readFieldNames(resFields),
              ...readRawJsonKeys(resBody?.rawJson),
            ]),
          );
          const contractParts = [
            pathNames.length > 0 ? `params=[${pathNames.join(",")}]` : "",
            queryNames.length > 0 ? `query=[${queryNames.join(",")}]` : "",
            headerNames.length > 0 ? `headers=[${headerNames.join(",")}]` : "",
            bodyNames.length > 0 ? `body=[${bodyNames.join(",")}]` : "",
            responseNames.length > 0 ? `response=[${responseNames.join(",")}]` : "",
          ].filter(Boolean);
          const contractSuffix = contractParts.length > 0 ? `, ${contractParts.join(", ")}` : "";
          const unmappedSuffix =
            unmapped.length > 0 ? `, unmappedDbSteps=[${unmapped.join("; ")}]` : "";
          const stepErrorsSuffix =
            combinedEpErrors.length > 0 ? `, stepErrors=[${combinedEpErrors.join("; ")}]` : "";
          const pipelineSummary =
            (!isTopology || combinedEpErrors.length > 0 || unmapped.length > 0) &&
            steps.length > 0
              ? `, pipeline=[${steps
                  .map((s, idx) => {
                    const outVar =
                      typeof s.outputVariable === "string" && s.outputVariable.trim()
                        ? `->${s.outputVariable.trim()}`
                        : "";
                    const tgt =
                      s.type === "langgraph_invoke" && typeof s.langGraphTargetNodeId === "string"
                        ? `(target=${s.langGraphTargetNodeId})`
                        : "";
                    return `${idx + 1}:${s.type}:${s.name || s.type}${tgt}${outVar}`;
                  })
                  .join(", ")}]`
              : "";
          const stepDetailsSummary =
            !isTopology && steps.length > 0 ? formatStepDetailsSummary(steps) : "";
          const descParts = [
            typeof ep.summary === "string" && ep.summary.trim()
              ? `summary=${JSON.stringify(ep.summary.trim())}`
              : "",
            typeof (ep as { businessLogic?: unknown }).businessLogic === "string" &&
            String((ep as { businessLogic?: unknown }).businessLogic).trim()
              ? `logic=${JSON.stringify(String((ep as { businessLogic?: unknown }).businessLogic).trim())}`
              : "",
          ].filter(Boolean);
          const epMetaSuffix = descParts.length > 0 ? `, ${descParts.join(", ")}` : "";
          const lgSteps = steps.filter((s) => s.type === "langgraph_invoke");
          const langGraphSummary =
            lgSteps.length > 0
              ? `, langgraph=[${lgSteps
                  .map((s) => {
                    const lgParts: string[] = [];
                    if (typeof s.langGraphTargetNodeId === "string" && s.langGraphTargetNodeId) {
                      lgParts.push(`target=${s.langGraphTargetNodeId}`);
                    }
                    lgParts.push(`action=${s.langGraphAction === "history" ? "history" : "invoke"}`);
                    if (typeof s.langGraphThreadIdSource === "string" && s.langGraphThreadIdSource) {
                      lgParts.push(`thread=${s.langGraphThreadIdSource}`);
                    }
                    if (s.langGraphAction === "history") {
                      if (typeof s.langGraphHistoryFormat === "string") {
                        lgParts.push(`format=${s.langGraphHistoryFormat}`);
                      }
                      if (s.langGraphHistoryPaginationEnabled) {
                        lgParts.push("paginated=true");
                      }
                    } else if (s.langGraphStreamingEnabled) {
                      const proto = String(s.langGraphStreamingProtocol || "sse");
                      const modes = Array.isArray(s.langGraphStreamModes)
                        ? s.langGraphStreamModes.join("+")
                        : "messages";
                      lgParts.push(`stream=${proto}[${modes}]`);
                      if (
                        typeof s.clientDeliveryTargetPageId === "string" &&
                        s.clientDeliveryTargetPageId
                      ) {
                        lgParts.push(`targetPage=${s.clientDeliveryTargetPageId}`);
                      }
                      if (
                        typeof s.clientDeliveryEventName === "string" &&
                        s.clientDeliveryEventName
                      ) {
                        lgParts.push(`event=${s.clientDeliveryEventName}`);
                      }
                      if (s.langGraphStreamIncludeReasoning === false) {
                        lgParts.push("reasoning=off");
                      }
                      if (s.langGraphStreamSubgraphs) {
                        lgParts.push("subgraphs=true");
                      }
                    } else if (typeof s.langGraphOutputMode === "string") {
                      lgParts.push(`output=${s.langGraphOutputMode}`);
                    }
                    if (s.langGraphTrackTokenUsage) {
                      lgParts.push("tokenUsage=true");
                    }
                    return `${s.name || "langgraph_invoke"}(${lgParts.join(", ")})`;
                  })
                  .join("; ")}]`
              : "";
          const extraEpAttrs = !isTopology
            ? formatExtraAttributes(
                ep,
                ENDPOINT_HANDLED_KEYS,
                getObjProp(ep, "route") === ep.name ? new Set(["route"]) : undefined,
              )
            : [];
          const extraEpSuffix =
            extraEpAttrs.length > 0 ? `, ${extraEpAttrs.join(", ")}` : "";
          const fieldSchemasSuffix = !isTopology
            ? summarizeEndpointFieldSchemas(ep)
            : "";
          return isTopology
            ? `${ep.type} ${ep.name}(id="${ep.id}", steps=${steps.length}${unmappedSuffix}${stepErrorsSuffix})`
            : `${ep.type} ${ep.name}(id="${ep.id}", ${includeDeterministicHandles ? `in="endpoint-in-${ep.id}", out="endpoint-out-${ep.id}", ` : ""}steps=${steps.length}${contractSuffix}${fieldSchemasSuffix}${epMetaSuffix}${pipelineSummary}${stepDetailsSummary}${langGraphSummary}${extraEpSuffix}${unmappedSuffix}${stepErrorsSuffix})`;
        })
        .join("; ")}`,
    );
  }
  const nodeEvs = events.filter((ev) => ev.nodeId === nid);
  if (nodeEvs.length > 0) {
    lines.push(
      `  events: ${nodeEvs
        .map((ev) => {
          const evIssues =
            ev.variant === "consume" && !omitDisconnectedDiagnostics
              ? getEndpointPipelineValidationIssues(ev, nid, formatNodes, effectiveValidationEdges)
              : [];
          for (const msg of evIssues) {
            detectedErrors.push(
              `**${label}** (nodeId=\`${nid}\`, eventId=\`${ev.id}\`) consumer \`${ev.name || ev.id}\`: ${msg}`,
            );
          }
          const errSuffix = evIssues.length > 0 ? `, errors=[${evIssues.join(" | ")}]` : "";
          const evExtras = !isTopology
            ? formatExtraAttributes(ev, EVENT_HANDLED_KEYS)
            : [];
          const evExtrasSuffix = evExtras.length > 0 ? `, ${evExtras.join(", ")}` : "";
          return `${ev.variant || "event"}:${ev.name}(id="${ev.id}"${evExtrasSuffix}${errSuffix})`;
        })
        .join(", ")}`,
    );
  }
}

const COLUMN_HANDLED_KEYS = new Set([
  "id",
  "name",
  "type",
  "isPrimaryKey",
  "isUnique",
  "isForeignKey",
  "references",
]);
const INDEX_HANDLED_KEYS = new Set(["id", "name", "columns", "isUnique"]);

function formatEntityNode(ctx: NodeFormatContext): void {
  const {
    nid,
    type,
    label,
    data,
    position,
    isTopology,
    lines,
    collapseCrudOps = false,
  } = ctx;
  const cols = data.columns || [];
  const idxs = data.indexes || [];
  const colStr = cols
    .map((c) => {
      const tags: string[] = [];
      if (c.isPrimaryKey) tags.push("PK");
      if (c.isUnique) tags.push("UQ");
      if (c.isForeignKey && c.references?.table) {
        tags.push(`FK->${c.references.table}.${c.references.column || "id"}`);
      } else if (c.isForeignKey) {
        tags.push("FK");
      }
      const colExtras =
        !isTopology && !collapseCrudOps
          ? formatExtraAttributes(
              c,
              COLUMN_HANDLED_KEYS,
              getObjProp(c, "nullable") === true ? new Set(["nullable"]) : undefined,
            )
          : [];
      return `${c.name}:${c.type}${tags.length > 0 ? `(${tags.join(",")})` : ""}${colExtras.length > 0 ? `{${colExtras.join(",")}}` : ""}`;
    })
    .join(", ");
  const idxStr = idxs
    .map((i) => {
      const iExtras =
        !isTopology && !collapseCrudOps
          ? formatExtraAttributes(i, INDEX_HANDLED_KEYS)
          : [];
      const parts = [i.columns || "", i.isUnique ? "unique" : "", ...iExtras].filter(Boolean);
      return `${i.name || "idx"}(${parts.join(",")})`;
    })
    .join(", ");
  const ops =
    type === "entity"
      ? getAvailableEntityDbOperations({
          id: nid,
          type,
          position: position || { x: 0, y: 0 },
          data,
        })
      : [];
  const isDefaultCrudOp = (op: (typeof ops)[number]): boolean =>
    op.id.startsWith("auto-find-all-") ||
    op.id.startsWith("auto-find-by-id-") ||
    op.id.startsWith("auto-create-") ||
    op.id.startsWith("auto-update-") ||
    op.id.startsWith("auto-upsert-") ||
    op.id.startsWith("auto-delete-");
  let opsStr = "";
  if (ops.length > 0) {
    if (collapseCrudOps) {
      const crudOps = ops.filter(isDefaultCrudOp).map((o) => o.name);
      const customOps = ops
        .filter((o) => !isDefaultCrudOp(o))
        .map(
          (o) =>
            `${o.name}(${o.args.map((a) => `${a.name}${a.required ? "" : "?"}`).join(",")})`,
        );
      if (crudOps.length > 0) opsStr += `, crud=[${crudOps.join(", ")}]`;
      if (customOps.length > 0) opsStr += `, ops=[${customOps.join(", ")}]`;
    } else {
      opsStr = `, ops=[${ops
        .map(
          (o) =>
            `${o.name}(${o.args.map((a) => `${a.name}${a.required ? "" : "?"}`).join(",")})`,
        )
        .join(", ")}]`;
    }
  }
  lines.push(
    isTopology
      ? collapseCrudOps
        ? (() => {
            const crudCount = ops.filter(isDefaultCrudOp).length;
            const customNames = ops.filter((o) => !isDefaultCrudOp(o)).map((o) => o.name);
            const customPart = customNames.length > 0 ? `, customOps=[${customNames.join(", ")}]` : "";
            return `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, cols=[${cols.map((c) => c.name).join(", ")}]${crudCount > 0 ? `, crud=${crudCount}` : ""}${customPart}`;
          })()
        : `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, cols=[${cols.map((c) => c.name).join(", ")}], ops=[${ops.map((o) => o.name).join(", ")}]`
      : `  [SchemaView] dbId=${data.databaseId ?? "none"}, table=${data.tableName ?? label}, dbType=${data.dbType ?? "relational"}, cols=[${colStr}]${idxStr ? `, indexes=[${idxStr}]` : collapseCrudOps ? "" : ", indexes=[]"}${opsStr}`,
  );
  if (!isTopology && Array.isArray(data.dbOperations) && data.dbOperations.length > 0) {
    const richOps = data.dbOperations
      .filter((o) => {
        const oObj = asPlainObj(o);
        if (!oObj) return false;
        const isAuto = getObjProp(oObj, "isAutoGenerated") === true;
        if (!isAuto) return true;
        return Boolean(
          getObjProp(oObj, "prompt") ||
            getObjProp(oObj, "pagination") ||
            getObjProp(oObj, "description") ||
            getObjProp(oObj, "returnType"),
        );
      })
      .map((o) => {
        const opHandled = new Set(
          ctx.isFullDetail ? ["name", "enabled"] : ["name", "enabled", "code"],
        );
        const oObj = asPlainObj(o);
        const enabledVal = oObj ? getObjProp(oObj, "enabled") : undefined;
        const extras = oObj
          ? formatExtraAttributes(
              oObj,
              opHandled,
              enabledVal === true ? new Set(["enabled"]) : undefined,
            )
          : [];
        const opLabel = String(
          (oObj ? getObjProp(oObj, "name") || getObjProp(oObj, "id") : undefined) || "op",
        );
        return `${opLabel}${extras.length > 0 ? `(${extras.join(", ")})` : ""}`;
      });
    if (richOps.length > 0) {
      lines.push(`  dbOpDetails: [${richOps.join("; ")}]`);
    }
  }
}

function formatWebSocketNode(ctx: NodeFormatContext): void {
  const { data, isTopology, lines } = ctx;
  const serverCfg = data.serverConfig;
  const clientCfg = data.clientConfig;
  const WS_ITEM_HANDLED_KEYS = new Set([
    "id",
    "name",
    "eventName",
    "action",
    "rooms",
    "pipelineSteps",
    "payloadSchema",
  ]);
  const formatPayloadSchemaStr = (ps: unknown): string => {
    if (!ps || typeof ps !== "object") return "";
    const rec = ps as Record<string, unknown>;
    const fields = Array.isArray(rec.fields)
      ? (rec.fields as Array<Record<string, unknown>>)
          .map((f) => {
            const name = String(f.name || f.id || "");
            if (!name) return "";
            const req = f.required === false ? "?" : f.required === true ? "!" : "";
            const typ = typeof f.type === "string" && f.type ? f.type : "any";
            const isArr = Boolean(f.isArray) && !typ.endsWith("[]");
            const fExtras = formatExtraAttributes(
              f,
              new Set(["id", "name", "type", "required", "isArray"]),
            );
            return `${name}${req}:${typ}${isArr ? "[]" : ""}${fExtras.length > 0 ? `{${fExtras.join(",")}}` : ""}`;
          })
          .filter(Boolean)
      : [];
    const psExtras = formatExtraAttributes(rec, new Set(["id", "fields"]));
    const parts = [
      fields.length > 0 ? `fields=[${fields.join(",")}]` : "",
      ...psExtras,
    ].filter(Boolean);
    return parts.length > 0 ? `, payloadSchema={${parts.join(",")}}` : "";
  };
  const formatSectionItems = (key: keyof typeof WEBSOCKET_SECTION_METADATA) => {
    const meta = WEBSOCKET_SECTION_METADATA[key];
    const items = data[meta.dataKey] || [];
    return items.map((item) => {
      const itemId = item.id || "";
      const eventName =
        "eventName" in item && typeof item.eventName === "string" ? item.eventName : undefined;
      const itemName = item.name || eventName || itemId;
      const action = "action" in item && item.action ? `, action=${item.action}` : "";
      const rooms =
        Array.isArray(item.rooms) && item.rooms.length > 0
          ? `, rooms=[${item.rooms.join(",")}]`
          : "";
      const stepsArr =
        "pipelineSteps" in item && Array.isArray(item.pipelineSteps)
          ? (item.pipelineSteps as PipelineStepDraft[])
          : null;
      if (isTopology) {
        const stepsCount = stepsArr ? `, steps=${stepsArr.length}` : "";
        return `${itemName}(id="${itemId}", in="${meta.inHandlePrefix}${itemId}", out="${meta.outHandlePrefix}${itemId}"${action}${rooms}${stepsCount})`;
      }
      const psStr = formatPayloadSchemaStr(getObjProp(item, "payloadSchema"));
      const itemExtras = formatExtraAttributes(item, WS_ITEM_HANDLED_KEYS);
      const extrasStr = itemExtras.length > 0 ? `, ${itemExtras.join(", ")}` : "";
      const stepsStr =
        stepsArr && stepsArr.length > 0
          ? `, steps=${stepsArr.length}${formatStepDetailsSummary(stepsArr)}`
          : "";
      return `${itemName}(id="${itemId}", in="${meta.inHandlePrefix}${itemId}", out="${meta.outHandlePrefix}${itemId}"${action}${rooms}${psStr}${extrasStr}${stepsStr})`;
    });
  };
  const ce = formatSectionItems("clientEmitter");
  const sl = formatSectionItems("listener");
  const se = formatSectionItems("emitter");
  const cl = formatSectionItems("clientListener");
  lines.push(
    `  [WebSocketNode] attachMode=${data.attachMode || "attach"}, hostServiceNodeId=${data.hostServiceNodeId || "none"}, serverEnabled=${serverCfg?.enabled !== false}, serverPath=${serverCfg?.path || "/ws"}, clientEnabled=${clientCfg?.enabled !== false}, handleIn=\`${WEBSOCKET_HANDLE_PREFIXES.NODE_IN}\``,
  );
  if (!isTopology) {
    if (serverCfg && typeof serverCfg === "object") {
      lines.push(`  serverConfig: ${formatCompactRecord(serverCfg)}`);
    }
    if (clientCfg && typeof clientCfg === "object") {
      lines.push(`  clientConfig: ${formatCompactRecord(clientCfg)}`);
    }
  }
  if (ce.length > 0) lines.push(`  clientEmitters: ${ce.join(", ")}`);
  if (sl.length > 0) lines.push(`  serverListeners: ${sl.join(", ")}`);
  if (se.length > 0) lines.push(`  serverEmitters: ${se.join(", ")}`);
  if (cl.length > 0) lines.push(`  clientListeners: ${cl.join(", ")}`);
}

export function formatCanvasNodeDetails(ctx: NodeFormatContext): void {
  const {
    type,
    label,
    data,
    isTopology,
    allKnownNodes,
    validationNodes,
    lines,
    includeDeterministicHandles = true,
    includeInternalMappings = true,
  } = ctx;

  if (type === "webApp") {
    formatWebAppNode(ctx);
  } else if (type === "webPage") {
    formatWebPageNode(ctx);
  } else if (type === "auth") {
    formatAuthNode(ctx);
  } else if (type === "payments") {
    const plans = data.plans || [];
    lines.push(
      `  plans: ${plans
        .map((p) => {
          if (isTopology) return `${p.name}(${p.price})`;
          const pExtras = formatExtraAttributes(p, new Set(["name", "price"]));
          return `${p.name}(${[String(p.price ?? ""), ...pExtras].filter(Boolean).join(", ")})`;
        })
        .join(", ")}; source=\`injects-plugin-out\``,
    );
  } else if (type === "email") {
    const templates = data.templates || [];
    lines.push(
      `  provider=${data.provider || "resend"}, templates=[${templates
        .map((t) => {
          if (isTopology) return `${t.name}(out="${getEmailTemplateOutHandle(t.id)}")`;
          const tExtras = formatExtraAttributes(t, new Set(["name"]));
          return `${t.name}(${[`out="${getEmailTemplateOutHandle(t.id)}"`, ...tExtras].join(", ")})`;
        })
        .join(", ")}]; handles: target=\`email-in\`, sources=\`injects-plugin-out\`, \`email-received-out\``,
    );
  } else if (type === "page_ref") {
    lines.push(
      `  targetPageId=${data.targetPageId ?? "none"}; handles: target=\`page-ref-in\`, source=\`ref-out\``,
    );
  } else if (type === "state_store") {
    const fields = data.fields || [];
    const storeActions = Array.isArray(data.actions) ? data.actions : [];
    const FIELD_COMPACT_HANDLED = new Set([
      "id",
      "name",
      "type",
      "customTypeId",
      "customReducerCode",
      "actions",
      "reducerActions",
      "reducerInputFields",
    ]);
    const FIELD_FULL_HANDLED = new Set([
      "id",
      "name",
      "type",
      "customTypeId",
      "actions",
      "reducerActions",
      "reducerInputFields",
    ]);
    lines.push(
      `  storeName=${data.storeName || label}, fields=[${fields
        .map((f) => {
          const actionDescs = describeStoreFieldActions(f, storeActions);
          if (isTopology) {
            const actList = actionDescs
              .filter((a) => a.action !== "default")
              .map((a) => a.action)
              .join("|");
            return `${f.name}:${f.type}${f.isArray && !String(f.type || "").endsWith("[]") ? "[]" : ""}(in="${getStateStoreFieldInHandle(f.id)}", out="${getStateStoreFieldOutHandle(f.id)}"${f.customTypeId ? `, customTypeId="${f.customTypeId}"` : ""}${actList ? `, actions=${actList}` : ""})`;
          }
          const fExtras = formatExtraAttributes(
            f,
            ctx.isFullDetail ? FIELD_FULL_HANDLED : FIELD_COMPACT_HANDLED,
            getObjProp(f, "isArray") === false ? new Set(["isArray"]) : undefined,
          );
          const actionSummaries = actionDescs
            .filter((a) => a.action !== "default")
            .map((a) => {
              const argsStr =
                a.inputFields && a.inputFields.length > 0
                  ? `(${a.inputFields.map((p) => `${p.name}${p.required === false ? "?" : ""}:${p.type}`).join(", ")})`
                  : a.valueless
                    ? "(no-value)"
                    : "";
              return `${a.action}${argsStr}: ${a.description}`;
            });
          const attrs = [
            `in="${getStateStoreFieldInHandle(f.id)}"`,
            `out="${getStateStoreFieldOutHandle(f.id)}"`,
            f.customTypeId ? `customTypeId="${f.customTypeId}"` : "",
            actionSummaries.length > 0 ? `actions=[${actionSummaries.join(" | ")}]` : "",
            ...fExtras,
          ].filter(Boolean);
          return `${f.name}:${f.type}(${attrs.join(", ")})`;
        })
        .join(", ")}]`,
    );
    if (!isTopology && storeActions.length > 0) {
      const actionDetails = storeActions
        .map((sa) => {
          const name = String(sa.name || "").trim();
          if (!name) return "";
          const target = sa.targetFieldName ? `->${sa.targetFieldName}` : "";
          const kind = sa.actionType ? `:${sa.actionType}` : "";
          const desc =
            typeof sa.description === "string" && sa.description.trim()
              ? `: ${sa.description.trim()}`
              : typeof sa.code === "string" && sa.code.trim()
                ? `: ${sa.code.trim().replace(/\s+/g, " ").slice(0, 100)}`
                : "";
          return `${name}(${kind}${target})${desc}`;
        })
        .filter(Boolean);
      if (actionDetails.length > 0) {
        lines.push(`  storeActions=[${actionDetails.join(" | ")}]`);
      }
    }
  } else if (type === "browser_storage") {
    const keys = data.keys || [];
    lines.push(
      `  engine=${data.storageEngine || "localStorage"}, keys=[${keys
        .map((k) => {
          if (isTopology) return `${k.name}:${k.type}(id="${k.id}")`;
          const kExtras = formatExtraAttributes(k, new Set(["id", "name", "type"]));
          return `${k.name}:${k.type}(${[`id="${k.id}"`, ...kExtras].join(", ")})`;
        })
        .join(", ")}]`,
    );
  } else if (type === "hook") {
    formatHookNode(ctx);
  } else if (type === "service" || type === "serverless" || type === "api_gateway") {
    formatServiceNode(ctx);
  } else if (type === "transformer") {
    const installedPkgs = Array.isArray(data.customDependencies)
      ? data.customDependencies
          .filter((d) => Boolean(d?.name?.trim()))
          .map((d) => `${d.name.trim()}@${d.version?.trim() || "latest"}`)
      : [];
    const installedSuffix =
      installedPkgs.length > 0 ? `, installedPackages=[${installedPkgs.join(", ")}]` : "";
    lines.push(
      `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${installedSuffix}${isTopology || !includeDeterministicHandles ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
    );
    if (!isTopology) {
      if (includeInternalMappings) {
        lines.push(`  data: ${JSON.stringify(data)}`);
      } else {
        const extraMeta = Object.fromEntries(
          Object.entries(data as Record<string, unknown>).filter(
            ([k, v]) =>
              v !== undefined &&
              v !== null &&
              k !== "label" &&
              k !== "description" &&
              k !== "code" &&
              k !== "functionName" &&
              k !== "scope" &&
              k !== "transformerRef" &&
              !(Array.isArray(v) && v.length === 0),
          ),
        );
        if (Object.keys(extraMeta).length > 0) {
          lines.push(`  data: ${formatCompactRecord(extraMeta)}`);
        }
      }
      lines.push(
        `  compiledCode:\n\`\`\`ts\n${renderCompiledTransformerPreview(data, label)}\n\`\`\``,
      );
    }
  } else if (type === "transformer_ref") {
    lines.push(
      `  fn=${data.functionName ?? label}, scope=${data.scope ?? "global"}, ref=${data.transformerRef ?? ""}${isTopology ? "" : "; handles=`transformer-in`, `transformer-out`"}`,
    );
    if (!isTopology) {
      lines.push(`  data: ${JSON.stringify(data)}`);
    }
  } else if (type === "types") {
    const typesList = data.types || [];
    lines.push(
      isTopology
        ? `  scope=${data.scope ?? "global"}, types=[${typesList.map((t) => t.name).join(", ")}]`
        : `  scope=${data.scope ?? "global"}, types=[${typesList
            .map((t) => {
              const sourceTag = t.id.startsWith("type-entity-")
                ? "entity"
                : t.id.startsWith("type-endpoint-")
                  ? "endpoint"
                  : "custom";
              const fieldHandled = ctx.isFullDetail
                ? new Set(["name", "type", "required", "isArray"])
                : new Set(["id", "name", "type", "required", "isArray"]);
              const formatTypeField = (rawField: unknown) => {
                const f = asPlainObj(rawField) ?? {};
                const fname = String(getObjProp(f, "name") || getObjProp(f, "id") || "field");
                const rawFtype = getObjProp(f, "type");
                const ftype = typeof rawFtype === "string" && rawFtype ? rawFtype : "string";
                const opt = getObjProp(f, "required") === false ? "?" : "";
                const arr = getObjProp(f, "isArray") && !ftype.endsWith("[]") ? "[]" : "";
                const fExtras = formatExtraAttributes(f, fieldHandled);
                return `${fname}${opt}:${ftype}${arr}${fExtras.length > 0 ? `{${fExtras.join(",")}}` : ""}`;
              };
              const preview = t.enumValues?.length
                ? `enum[${t.enumValues.join("|")}]`
                : t.fields?.length
                  ? `{${t.fields.map(formatTypeField).join(", ")}}`
                  : t.kind || "interface";
              const tExtras = formatExtraAttributes(
                t,
                new Set(["id", "name", "enumValues", "fields"]),
              );
              const metaParts = [
                `${sourceTag}: ${preview}`,
                ...tExtras,
                `out="type-out-${t.id}"`,
              ].filter(Boolean);
              return `${t.name}(${metaParts.join(", ")})`;
            })
            .join(", ")}]`,
    );
  } else if (type === "database" || type === "redis_instance") {
    lines.push(
      `  [SchemaView] engine=${data.dbEngine || "postgres"}, type=${data.dbType || "relational"}`,
    );
  } else if (type === "entity" || type === "redis_schema") {
    formatEntityNode(ctx);
  } else if (type === "db_ref") {
    const entityLookupPool =
      validationNodes && validationNodes.length > 0 ? validationNodes : allKnownNodes;
    const targetEntity = entityLookupPool.find(
      (n) =>
        ((n as { nodeId?: string; id?: string }).nodeId || (n as { id?: string }).id) ===
          data.tableRef && n.type === "entity",
    );
    const refOps = targetEntity
      ? getAvailableEntityDbOperations({
          id:
            (targetEntity as { nodeId?: string; id?: string }).nodeId ||
            (targetEntity as { id?: string }).id ||
            "unknown",
          type: targetEntity.type,
          position: targetEntity.position || { x: 0, y: 0 },
          data: targetEntity.data || {},
        })
      : [];
    const refOpsStr =
      refOps.length > 0 ? `; ops=[${refOps.map((o) => o.name).join(", ")}]` : "";
    lines.push(`  tableRef=${data.tableRef ?? "none"}, dbId=${data.databaseId ?? "none"}${refOpsStr}`);
  } else if (type === "redis-cache") {
    lines.push(
      `  schemaRef=${data.schemaRef ?? "none"}, dbId=${data.databaseId ?? "none"}; target=\`database-target\``,
    );
  } else if (type === "vector_db_ref") {
    lines.push(
      `  collectionRef=${data.collectionRef ?? "none"}, dbRef=${data.dbRef ?? "none"}; target=\`database-target\``,
    );
  } else if (type === "storage") {
    const buckets = data.buckets || [];
    lines.push(
      `  provider=${data.storageProvider || "s3"}, buckets=[${buckets
        .map((b) => {
          if (isTopology) return `${b.name}(out="buckets:out:${b.id}")`;
          const bExtras = formatExtraAttributes(b, new Set(["name"]));
          return `${b.name}(${[`out="buckets:out:${b.id}"`, ...bExtras].join(", ")})`;
        })
        .join(", ")}]`,
    );
  } else if (type === "storage_operation_ref") {
    lines.push(
      `  storageNodeId=${data.storageNodeId ?? ""}, bucket=${data.bucketName ?? ""}; target=\`storage-ref-header\``,
    );
  } else if (type === "kafka") {
    const topics = data.topics || [];
    lines.push(
      `  topics=[${topics
        .map((t) => {
          if (isTopology) return `${t.name}(in="topics:in:${t.id}", out="topics:out:${t.id}")`;
          const tExtras = formatExtraAttributes(t, new Set(["name"]));
          return `${t.name}(${[`in="topics:in:${t.id}"`, `out="topics:out:${t.id}"`, ...tExtras].join(", ")})`;
        })
        .join(", ")}]`,
    );
  } else if (type === "external") {
    lines.push(
      `  fn=${data.functionName ?? label}, ${data.method || "POST"} ${data.url || ""}; targets=\`input-vars-in\`, \`external-in\`; source=\`external-out\``,
    );
  } else if (type === "langgraph") {
    const steps = data.graphSteps || [];
    const graphEdges = data.graphEdges || [];
    const stateChs = data.stateChannels || [];
    const inChs = data.inputChannels || [];
    const outChs = data.outputChannels || [];
    const toolDefs = data.toolDefinitions || [];
    const mwDefs = data.middlewareDefinitions || [];
    const memCfg = data.memoryConfig;
    const edgeSummary = graphEdges
      .map((e) => `${e.source}->${(e.targets || []).map((t) => t.id).join("|")}`)
      .join(", ");
    if (isTopology) {
      lines.push(
        `  checkpointer=${memCfg?.enabled === false ? "none" : memCfg?.checkpointer || "postgres"}, stateChannels=[${stateChs.map((c) => `${c.key}:${c.type}`).join(", ")}], inputChannels=[${inChs.map((c) => (c.required ? `${c.key}*` : c.key)).join(", ")}], steps=[${steps.map((s) => `${s.name}:${s.type}(${s.id})`).join(", ")}], graphEdges=[${edgeSummary}], tools=[${toolDefs.map((t) => t.name || t.id).join(", ")}], middleware=[${mwDefs.map((m) => m.name || m.type).join(", ")}], outputChannels=[${outChs.map((c) => `${c.name}(out="channel-out-${c.id}")`).join(", ")}]; source=\`langgraph-out\``,
      );
    } else {
      const memStr = memCfg
        ? `memoryConfig=${formatCompactRecord(memCfg)}`
        : "checkpointer=postgres";
      const stateStr = stateChs
        .map((c) => {
          const cExtras = formatExtraAttributes(c, new Set(["key", "type"]));
          return `${c.key}:${c.type}${cExtras.length > 0 ? `(${cExtras.join(", ")})` : ""}`;
        })
        .join(", ");
      const inStr = inChs
        .map((c) => {
          const cExtras = formatExtraAttributes(c, new Set(["key", "required"]));
          return `${c.required ? `${c.key}*` : c.key}${cExtras.length > 0 ? `(${cExtras.join(", ")})` : ""}`;
        })
        .join(", ");
      const stepsStr = steps
        .map((s) => {
          const sExtras = formatExtraAttributes(s, new Set(["id", "name", "type"]));
          return `${s.name}:${s.type}(${[`id="${s.id}"`, ...sExtras].join(", ")})`;
        })
        .join(", ");
      const edgesDetail = graphEdges
        .map((e) => {
          const eExtras = formatExtraAttributes(e, new Set(["source", "targets"]));
          const tgts = (e.targets || []).map((t) => formatCompactRecord(t)).join("|");
          return `${e.source}->[${tgts}]${eExtras.length > 0 ? `(${eExtras.join(", ")})` : ""}`;
        })
        .join(", ");
      const toolsStr = toolDefs.map((t) => formatCompactRecord(t)).join(", ");
      const mwStr = mwDefs.map((m) => formatCompactRecord(m)).join(", ");
      const outStr = outChs
        .map((c) => {
          const cExtras = formatExtraAttributes(c, new Set(["name"]));
          return `${c.name}(${[`out="channel-out-${c.id}"`, ...cExtras].join(", ")})`;
        })
        .join(", ");
      lines.push(
        `  ${memStr}, stateChannels=[${stateStr}], inputChannels=[${inStr}], steps=[${stepsStr}], graphEdges=[${edgesDetail}], tools=[${toolsStr}], middleware=[${mwStr}], outputChannels=[${outStr}]; source=\`langgraph-out\``,
      );
    }
  } else if (type === "websocket") {
    formatWebSocketNode(ctx);
  } else if (
    type === "sqs" ||
    type === "pubsub" ||
    type === "queue" ||
    type === "eventstream" ||
    type === "redis-pubsub" ||
    type === "redis-streams"
  ) {
    const queues = data.queues || [];
    const channels = data.channels || [];
    const streams = data.streams || [];
    const resourceItems = queues.length > 0 ? queues : channels.length > 0 ? channels : streams;
    const itemsStr = resourceItems
      .map((r) => {
        if (isTopology) return `${r.name || r.id || "item"}(id="${r.id || ""}")`;
        const rExtras = formatExtraAttributes(r, new Set(["id", "name"]));
        return `${r.name || r.id || "item"}(${[`id="${r.id || ""}"`, ...rExtras].join(", ")})`;
      })
      .join(", ");
    const sqsBroker = data.sqsBroker;
    const brokerMeta = [
      sqsBroker?.fifo !== undefined ? `fifo=${Boolean(sqsBroker.fifo)}` : "",
      data.delivery ? `delivery=${String(data.delivery)}` : "",
      data.failureHandling ? `failureHandling=${String(data.failureHandling)}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    lines.push(
      `  [Messaging:${type}]${brokerMeta ? ` ${brokerMeta},` : ""} items=[${itemsStr}]`,
    );
  } else if (
    type === "worker" ||
    type === "load_balancer" ||
    type === "webhook" ||
    type === "search_index" ||
    type === "identity_provider" ||
    type === "llm" ||
    type === "mcp_server"
  ) {
    const extraParts: string[] = [];
    if (data.provider) extraParts.push(`provider=${String(data.provider)}`);
    if (data.model) extraParts.push(`model=${String(data.model)}`);
    if (data.algorithm) extraParts.push(`algorithm=${String(data.algorithm)}`);
    if (data.concurrency !== undefined) extraParts.push(`concurrency=${String(data.concurrency)}`);
    if (Array.isArray(data.webhookEvents) && data.webhookEvents.length > 0) {
      extraParts.push(`events=[${data.webhookEvents.join(",")}]`);
    }
    if (Array.isArray(data.indexes) && data.indexes.length > 0) {
      extraParts.push(`indexes=${data.indexes.length}`);
    }
    lines.push(
      `  [Node:${type}]${extraParts.length > 0 ? ` ${extraParts.join(", ")}` : ""}`,
    );
  } else {
    lines.push(`  [Node:${type}]`);
  }

  if (!RAW_DATA_DUMP_NODE_TYPES.has(type)) {
    const handledKeys = HANDLED_NODE_DATA_KEYS[type];
    if (!isTopology || !handledKeys) {
      appendExtraNodeDataFields(
        lines,
        data as Record<string, unknown>,
        handledKeys ?? EMPTY_KEY_SET,
      );
    }
  }
}

const RAW_DATA_DUMP_NODE_TYPES = new Set(["transformer", "transformer_ref"]);

const HANDLED_NODE_DATA_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  webApp: new Set(["port", "appSlug", "authNodeId", "authMode", "zones"]),
  webPage: new Set([
    "route",
    "isLayout",
    "zoneId",
    "accessType",
    "renderMode",
    "websocketEnabled",
    "websocketListeners",
    "webrtcEnabled",
    "webrtcListeners",
    "localHooks",
    "sections",
    "realtimeConnections",
  ]),
  auth: new Set([
    "framework",
    "version",
    "dbAdapter",
    "plugins",
    "databaseId",
    "serviceAuthStrategy",
    "providers",
    "rbac",
    "organization",
    "session",
    "secondaryStorage",
    "jwtConfig",
    "revocationCheck",
    "trustedOrigins",
    "hooks",
    "tableMappings",
    "additionalUserTables",
    "additionalTables",
    "redirects",
    "paymentsPlugin",
    "emailPlugin",
  ]),
  payments: new Set(["plans"]),
  email: new Set(["provider", "templates"]),
  page_ref: new Set(["targetPageId"]),
  state_store: new Set(["storeName", "fields"]),
  browser_storage: new Set(["storageEngine", "keys"]),
  hook: new Set(["scope", "zoneId", "targetWebAppId", "reactHooks"]),
  service: new Set([
    "port",
    "techStack",
    "techVersion",
    "endpoints",
    "events",
    "publishedEvents",
    "consumedEvents",
  ]),
  serverless: new Set([
    "port",
    "techStack",
    "techVersion",
    "endpoints",
    "events",
    "publishedEvents",
    "consumedEvents",
  ]),
  api_gateway: new Set([
    "port",
    "techStack",
    "techVersion",
    "endpoints",
    "events",
    "publishedEvents",
    "consumedEvents",
  ]),
  types: new Set(["scope", "types"]),
  database: new Set(["dbEngine", "dbType"]),
  redis_instance: new Set(["dbEngine", "dbType"]),
  entity: new Set(["databaseId", "tableName", "dbType", "columns", "indexes", "dbOperations"]),
  redis_schema: new Set(["databaseId", "tableName", "dbType", "columns", "indexes", "dbOperations"]),
  db_ref: new Set(["tableRef", "databaseId"]),
  "redis-cache": new Set(["schemaRef", "databaseId"]),
  vector_db_ref: new Set(["collectionRef", "dbRef"]),
  storage: new Set(["storageProvider", "buckets"]),
  storage_operation_ref: new Set(["storageNodeId", "bucketName"]),
  kafka: new Set(["topics"]),
  external: new Set(["functionName", "method", "url"]),
  langgraph: new Set([
    "memoryConfig",
    "stateChannels",
    "inputChannels",
    "graphSteps",
    "graphEdges",
    "toolDefinitions",
    "middlewareDefinitions",
    "outputChannels",
  ]),
  websocket: new Set([
    "attachMode",
    "hostServiceNodeId",
    "serverConfig",
    "clientConfig",
    "clientEmitters",
    "listeners",
    "emitters",
    "clientListeners",
  ]),
  sqs: new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  pubsub: new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  queue: new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  eventstream: new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  "redis-pubsub": new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  "redis-streams": new Set(["queues", "channels", "streams", "sqsBroker", "delivery", "failureHandling"]),
  worker: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  load_balancer: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  webhook: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  search_index: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  identity_provider: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  llm: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  mcp_server: new Set(["provider", "model", "algorithm", "concurrency", "webhookEvents", "indexes"]),
  group: EMPTY_KEY_SET,
};
