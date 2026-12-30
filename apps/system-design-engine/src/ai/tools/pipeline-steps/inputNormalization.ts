import { z } from "zod";
import { paymentsActionEnum, pipelineStepTypeEnum } from "@workspace/canvas";
import { isPlainObject, pickNonEmptyString, stripNullishFields } from "../gateway-and-auth/helpers";

function normalizeKey(raw: string): string {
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

/**
 * Declarative pipeline step types supported by AI tools (excludes `custom_code`).
 * Aligned with `pipelineStepTypeEnum` in `@workspace/canvas/schemas/shared.ts`.
 */
export const declarativePipelineStepTypeEnum = pipelineStepTypeEnum.exclude([
  "custom_code",
]);

const PIPELINE_STEP_TYPE_ALIASES: Record<string, string> = {
  verify_auth: "auth_verify",
  auth: "auth_verify",
  auth_check: "auth_verify",
  jwt_verify: "auth_verify",
  session_verify: "auth_verify",
  var: "variable",
  declare_variable: "variable",
  set_variable: "variable",
  assign_variable: "variable",
  if: "condition",
  if_else: "condition",
  branch: "condition",
  try: "try_catch",
  error_handling: "try_catch",
  switch_case: "switch",
  fan_out: "parallel",
  concurrent: "parallel",
  for: "loop",
  for_each: "loop",
  foreach: "loop",
  while: "loop",
  short_circuit: "early_return",
  error_return: "early_return",
  guard_return: "early_return",
  db: "db_operation",
  database: "db_operation",
  database_operation: "db_operation",
  db_query: "db_operation",
  db_insert: "db_operation",
  db_update: "db_operation",
  db_delete: "db_operation",
  prisma: "db_operation",
  drizzle: "db_operation",
  sql: "db_operation",
  redis: "redis_operation",
  cache: "redis_operation",
  cache_operation: "redis_operation",
  redis_cache: "redis_operation",
  storage: "storage_operation",
  s3: "storage_operation",
  object_storage: "storage_operation",
  presign: "storage_operation",
  transformer: "transform",
  map: "transform",
  payments: "payments_operation",
  payment: "payments_operation",
  payment_operation: "payments_operation",
  creem: "payments_operation",
  checkout: "payments_operation",
  email: "email_send",
  send_email: "email_send",
  resend: "email_send",
  kafka: "kafka_publish",
  publish_event: "kafka_publish",
  publish_kafka: "kafka_publish",
  event_publish: "kafka_publish",
  rpc: "service_call",
  internal_call: "service_call",
  microservice_call: "service_call",
  external: "external_call",
  external_api: "external_call",
  http_call: "external_call",
  http_request: "external_call",
  fetch: "external_call",
  langgraph: "langgraph_invoke",
  lang_graph: "langgraph_invoke",
  langgraph_agent: "langgraph_invoke",
  agent_invoke: "langgraph_invoke",
  invoke_langgraph: "langgraph_invoke",
  invoke_agent: "langgraph_invoke",
  ai_agent: "langgraph_invoke",
  sse: "sse",
  sse_emit: "sse",
  sse_push: "sse",
  server_sent_events: "sse",
  webhook_push: "webhook_push",
  api_push: "webhook_push",
  webhook_emit: "webhook_push",
  webrtc: "webrtc_emit",
  webrtc_emit: "webrtc_emit",
  webrtc_push: "webrtc_emit",
  rtc_emit: "webrtc_emit",
  websocket: "websocket_emit",
  ws: "websocket_emit",
  ws_emit: "websocket_emit",
  websocket_emit: "websocket_emit",
  socket_emit: "websocket_emit",
  socketio: "websocket_emit",
  socket_io: "websocket_emit",
  ws_push: "websocket_emit",
  websocket_push: "websocket_emit",
  response: "return_response",
  return: "return_response",
  reply: "return_response",
  send_response: "return_response",
  http_response: "return_response",
  json_response: "return_response",
  return_json: "return_response",
  send_json: "return_response",
  api_response: "return_response",
  response_json: "return_response",
  respond: "return_response",
  return_step: "return_response",
  http_return: "return_response",
  send_json_response: "return_response",
};

const VALID_DECLARATIVE_STEP_TYPES = new Set<string>(declarativePipelineStepTypeEnum.options);

function hasAnyNonEmptyStr(...vals: unknown[]): boolean {
  return vals.some((v) => typeof v === "string" && v.trim().length > 0);
}

function hasNonEmptyArray(val: unknown): boolean {
  return Array.isArray(val) && val.length > 0;
}

function hasNonEmptyObj(val: unknown): boolean {
  return isPlainObject(val) && Object.keys(val).length > 0;
}

function isReturnLikeLabel(rawStep: Record<string, unknown>): "early_return" | "return_response" | undefined {
  const hint = pickNonEmptyString(rawStep.name, rawStep.outputVariable, rawStep.label);
  if (!hint) return undefined;
  const key = normalizeKey(hint);
  if (key === "early_return" || key.startsWith("early_return_")) {
    return "early_return";
  }
  if (
    key === "return_response" ||
    key === "send_response" ||
    key === "return_json" ||
    key === "http_response"
  ) {
    const code = Number(rawStep.statusCode);
    return Number.isFinite(code) && code >= 400 ? "early_return" : "return_response";
  }
  return undefined;
}

function inferPipelineStepType(rawStep: Record<string, unknown>): string | undefined {
  const hasDbIdentifiers =
    hasAnyNonEmptyStr(rawStep.tableNodeId, rawStep.dbRefNodeId, rawStep.operationId) ||
    hasNonEmptyObj(rawStep.functionRef);

  const explicit = pickNonEmptyString(
    rawStep.type,
    rawStep.stepType,
    rawStep.actionType,
    rawStep.kind,
    rawStep.step_type,
    rawStep.operationType,
    rawStep.stepKind,
  );
  if (explicit) {
    const normalized = normalizeKey(explicit);
    const mapped = PIPELINE_STEP_TYPE_ALIASES[normalized] ?? normalized;
    if (VALID_DECLARATIVE_STEP_TYPES.has(mapped)) {
      if (mapped === "db_operation" && !hasDbIdentifiers) {
        const returnOverride = isReturnLikeLabel(rawStep);
        if (returnOverride) return returnOverride;
      }
      return mapped;
    }
  }

  if (
    hasAnyNonEmptyStr(
      rawStep.langGraphTargetNodeId,
      rawStep.langgraphTargetNodeId,
      rawStep.langGraphAction,
      rawStep.langGraphThreadIdSource,
    ) ||
    hasNonEmptyObj(rawStep.langGraphStateMapping) ||
    hasNonEmptyObj(rawStep.langGraphMessagesConfig) ||
    typeof rawStep.langGraphStreamingEnabled === "boolean"
  ) {
    return "langgraph_invoke";
  }
  if (
    hasAnyNonEmptyStr(rawStep.authVerifyAuthNodeId, rawStep.authVerifyMode) ||
    hasNonEmptyArray(rawStep.authVerifyRequiredRoles) ||
    hasNonEmptyArray(rawStep.authVerifyRequiredOrgRoles)
  ) {
    return "auth_verify";
  }
  if (hasAnyNonEmptyStr(rawStep.emailNodeId, rawStep.emailTemplateId, rawStep.emailTemplateName)) {
    return "email_send";
  }
  if (
    hasAnyNonEmptyStr(
      rawStep.paymentsNodeId,
      rawStep.paymentsAction,
      rawStep.paymentsProductId,
    )
  ) {
    return "payments_operation";
  }
  if (hasAnyNonEmptyStr(rawStep.externalNodeId, rawStep.externalEndpointId)) {
    return "external_call";
  }
  if (hasAnyNonEmptyStr(rawStep.serviceId, rawStep.endpointId)) {
    return "service_call";
  }
  if (hasAnyNonEmptyStr(rawStep.storageNodeId, rawStep.bucketId)) {
    return "storage_operation";
  }
  if (hasAnyNonEmptyStr(rawStep.brokerNodeId, rawStep.messagingResourceId)) {
    return "kafka_publish";
  }
  if (
    hasAnyNonEmptyStr(
      rawStep.transformerNodeId,
      rawStep.transformerRefNodeId,
      rawStep.transformerName,
    )
  ) {
    return "transform";
  }
  if (
    hasAnyNonEmptyStr(
      rawStep.websocketNodeId,
      rawStep.websocketResourceId,
      rawStep.targetWebSocketNodeId,
      rawStep.targetWebsocketNodeId,
      rawStep.wsNodeId,
      rawStep.websocketEmitterId,
      rawStep.wsEmitterId,
    )
  ) {
    return "websocket_emit";
  }
  if (
    hasAnyNonEmptyStr(
      rawStep.webrtcNodeId,
      rawStep.webrtcResourceId,
      rawStep.targetWebRtcNodeId,
      rawStep.targetWebrtcNodeId,
      rawStep.rtcNodeId,
      rawStep.webrtcEmitterId,
      rawStep.rtcEmitterId,
    )
  ) {
    return "webrtc_emit";
  }
  if (hasAnyNonEmptyStr(rawStep.clientDeliveryWebhookUrl)) {
    return "webhook_push";
  }
  if (
    hasAnyNonEmptyStr(
      rawStep.clientDeliveryProtocol,
      rawStep.clientDeliveryEventName,
      rawStep.clientDeliveryTargetPageId,
    )
  ) {
    const proto = String(rawStep.clientDeliveryProtocol || "SSE").toUpperCase();
    if (proto === "WEBSOCKET" || proto === "WS") return "websocket_emit";
    if (proto === "WEBRTC") return "webrtc_emit";
    if (proto === "API_PUSH") return "webhook_push";
    return "sse";
  }
  if (hasNonEmptyObj(rawStep.cacheMiss) || hasNonEmptyArray(rawStep.cacheMissSteps)) {
    return "redis_operation";
  }
  if (hasAnyNonEmptyStr(rawStep.tableNodeId, rawStep.dbRefNodeId, rawStep.operationId)) {
    const labelHint = `${String(rawStep.name || "")} ${String(rawStep.operationId || "")}`.toLowerCase();
    return labelHint.includes("redis") || labelHint.includes("cache")
      ? "redis_operation"
      : "db_operation";
  }
  if (
    hasNonEmptyObj(rawStep.conditionExpr) ||
    hasNonEmptyArray(rawStep.thenSteps) ||
    hasNonEmptyArray(rawStep.elseSteps)
  ) {
    return "condition";
  }
  if (hasNonEmptyArray(rawStep.trySteps) || hasNonEmptyArray(rawStep.catchSteps)) {
    return "try_catch";
  }
  if (hasNonEmptyObj(rawStep.switchSource) || hasNonEmptyArray(rawStep.switchCases)) {
    return "switch";
  }
  if (hasNonEmptyArray(rawStep.parallelBranches)) {
    return "parallel";
  }
  if (
    hasNonEmptyObj(rawStep.loopSource) ||
    hasNonEmptyObj(rawStep.loopCollectionSource) ||
    hasNonEmptyArray(rawStep.loopBody)
  ) {
    return "loop";
  }
  if (
    hasAnyNonEmptyStr(rawStep.variableOperation, rawStep.declarationKind) ||
    hasNonEmptyObj(rawStep.variableSource)
  ) {
    return "variable";
  }
  if (
    (typeof rawStep.statusCode === "number" && Number.isFinite(rawStep.statusCode)) ||
    hasAnyNonEmptyStr(rawStep.responseMode)
  ) {
    const code = Number(rawStep.statusCode);
    return Number.isFinite(code) && code >= 400 ? "early_return" : "return_response";
  }

  const nameHint = pickNonEmptyString(rawStep.name, rawStep.label, rawStep.outputVariable);
  if (nameHint) {
    const lower = nameHint.toLowerCase();
    if (lower.includes("auth") && lower.includes("verify")) return "auth_verify";
    if (lower.includes("langgraph") || lower.includes("ai agent")) return "langgraph_invoke";
    if (lower.includes("early return") || lower.includes("early_return")) return "early_return";
    if (lower.includes("return") || lower.includes("response")) return "return_response";
  }

  return undefined;
}

const SOURCE_KIND_ALIASES: Record<string, string> = {
  body: "req_body",
  request_body: "req_body",
  reqbody: "req_body",
  input: "req_body",
  tool_input: "req_body",
  args: "req_body",
  tool_args: "req_body",
  params: "req_params",
  path_params: "req_params",
  path_param: "req_params",
  request_params: "req_params",
  reqparams: "req_params",
  query: "req_query",
  query_params: "req_query",
  query_param: "req_query",
  request_query: "req_query",
  reqquery: "req_query",
  headers: "req_headers",
  header: "req_headers",
  request_headers: "req_headers",
  reqheaders: "req_headers",
  event_header: "event_headers",
  ws_meta: "ws_event_meta",
  websocket_meta: "ws_event_meta",
  event_meta: "ws_event_meta",
  ws_event_meta: "ws_event_meta",
  user: "auth",
  session: "auth",
  auth_user: "auth",
  step: "step_output",
  prior_step: "step_output",
  previous_step: "step_output",
  literal: "inline",
  constant: "inline",
  value: "inline",
};

const VALID_FIELD_SOURCE_KINDS = new Set([
  "req_body",
  "req_params",
  "req_query",
  "req_headers",
  "event_headers",
  "ws_event_meta",
  "auth",
  "env",
  "state",
]);

function coerceInlineValue(val: unknown): string | number | boolean {
  if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
    return val;
  }
  if (val === undefined || val === null) {
    return "";
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function normalizeStepSource(raw: unknown): { kind: string; [k: string]: unknown } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean") {
    return { kind: "inline", value: raw };
  }
  if (!isPlainObject(raw)) return undefined;
  const cleaned = stripNullishFields(raw);
  const rawKind = pickNonEmptyString(cleaned.kind, cleaned.type, cleaned.sourceType, cleaned.source);
  const normalizedRawKind = rawKind ? normalizeKey(rawKind) : "inline";
  const kind = SOURCE_KIND_ALIASES[normalizedRawKind] ?? normalizedRawKind;

  if (kind === "step_output") {
    const stepId = pickNonEmptyString(cleaned.stepId, cleaned.step, cleaned.fromStep, cleaned.sourceStepId) ?? "";
    const field = typeof cleaned.field === "string" ? cleaned.field : undefined;
    return {
      kind: "step_output",
      stepId,
      ...(field !== undefined ? { field } : {}),
    };
  }
  if (kind === "inline") {
    return {
      kind: "inline",
      value: coerceInlineValue(cleaned.value),
    };
  }
  if (VALID_FIELD_SOURCE_KINDS.has(kind)) {
    const field = pickNonEmptyString(cleaned.field, cleaned.name, cleaned.key);
    return {
      kind,
      ...(field !== undefined ? { field } : {}),
    };
  }
  return {
    kind: "inline",
    value: coerceInlineValue(cleaned.value ?? cleaned.field ?? rawKind ?? ""),
  };
}

const CONDITION_OPERATOR_ALIASES: Record<string, string> = {
  "==": "eq",
  "===": "eq",
  equals: "eq",
  equal: "eq",
  "!=": "neq",
  "!==": "neq",
  not_equals: "neq",
  not_equal: "neq",
  ">": "gt",
  greater_than: "gt",
  ">=": "gte",
  greater_than_or_equal: "gte",
  "<": "lt",
  less_than: "lt",
  "<=": "lte",
  less_than_or_equal: "lte",
  "!": "falsy",
  is_falsy: "falsy",
  is_false: "falsy",
  is_truthy: "truthy",
  is_true: "truthy",
  is_null: "not_exists",
  missing: "not_exists",
  notexists: "not_exists",
  not_null: "exists",
  present: "exists",
  includes: "contains",
  startswith: "starts_with",
  endswith: "ends_with",
};

const VALID_CONDITION_OPERATORS = new Set([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "truthy",
  "falsy",
  "exists",
  "not_exists",
  "contains",
  "starts_with",
  "ends_with",
]);

const UNARY_CONDITION_OPERATORS = new Set([
  "truthy",
  "falsy",
  "exists",
  "not_exists",
]);

function normalizeConditionOperator(raw: unknown): string {
  if (typeof raw !== "string") return "truthy";
  const trimmed = raw.trim();
  if (CONDITION_OPERATOR_ALIASES[trimmed]) {
    return CONDITION_OPERATOR_ALIASES[trimmed]!;
  }
  const key = normalizeKey(trimmed);
  const mapped = CONDITION_OPERATOR_ALIASES[key] ?? key;
  return VALID_CONDITION_OPERATORS.has(mapped) ? mapped : "eq";
}

function normalizeConditionExprInput(raw: unknown): unknown {
  const parsed = parseJsonIfString(raw);
  if (!isPlainObject(parsed)) return parsed;
  const cleaned = stripNullishFields(parsed);

  if (Array.isArray(cleaned.and)) {
    return { and: cleaned.and.map(normalizeConditionExprInput) };
  }
  if (Array.isArray(cleaned.or)) {
    return { or: cleaned.or.map(normalizeConditionExprInput) };
  }
  if (cleaned.not !== undefined) {
    return { not: normalizeConditionExprInput(cleaned.not) };
  }
  if (Array.isArray(cleaned.clauses)) {
    const items = cleaned.clauses.map(normalizeConditionExprInput);
    if (items.length === 1) return items[0];
    const logic = String(cleaned.logic || cleaned.combinator || "and").toLowerCase();
    return logic === "or" ? { or: items } : { and: items };
  }

  const left = normalizeStepSource(cleaned.left ?? cleaned.source) ?? {
    kind: "inline",
    value: "",
  };
  const operator = normalizeConditionOperator(cleaned.operator ?? cleaned.op);
  const rawRight = cleaned.right ?? cleaned.value;
  const right =
    !UNARY_CONDITION_OPERATORS.has(operator) && rawRight !== undefined
      ? normalizeStepSource(rawRight)
      : undefined;

  return {
    left,
    operator,
    ...(right ? { right } : {}),
  };
}

function sanitizeConditionExprForConvex(
  raw: unknown,
  depth = 0,
): Record<string, unknown> | undefined {
  const normalized = normalizeConditionExprInput(raw);
  if (!isPlainObject(normalized)) return undefined;

  if (depth === 0) {
    if (Array.isArray(normalized.and)) {
      const children = normalized.and
        .map((c) => sanitizeConditionExprForConvex(c, 1))
        .filter((c): c is Record<string, unknown> => Boolean(c));
      return children.length > 0 ? { and: children } : undefined;
    }
    if (Array.isArray(normalized.or)) {
      const children = normalized.or
        .map((c) => sanitizeConditionExprForConvex(c, 1))
        .filter((c): c is Record<string, unknown> => Boolean(c));
      return children.length > 0 ? { or: children } : undefined;
    }
    if (isPlainObject(normalized.not)) {
      const child = sanitizeConditionExprForConvex(normalized.not, 1);
      return child ? { not: child } : undefined;
    }
  }

  if (normalized.left !== undefined) {
    const left = normalizeStepSource(normalized.left) ?? {
      kind: "inline",
      value: "",
    };
    const operator = normalizeConditionOperator(normalized.operator);
    const right =
      !UNARY_CONDITION_OPERATORS.has(operator) && normalized.right !== undefined
        ? normalizeStepSource(normalized.right)
        : undefined;
    return {
      left,
      operator,
      ...(right ? { right } : {}),
    };
  }

  return undefined;
}

export function normalizeInputBinding(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const nb = stripNullishFields(raw);
  const argName = pickNonEmptyString(nb.argName, nb.arg, nb.param, nb.targetField, nb.field, nb.name, nb.key);
  if (argName) nb.argName = argName;
  const normalizedSource = normalizeStepSource(nb.source);
  if (normalizedSource) {
    nb.source = normalizedSource;
  } else if (nb.value !== undefined) {
    nb.source = { kind: "inline", value: nb.value };
  }
  return nb;
}

const LANGGRAPH_KEY_ALIAS_MAP: Record<string, string> = {
  langgraphTargetNodeId: "langGraphTargetNodeId",
  langgraphAction: "langGraphAction",
  langgraphThreadIdSource: "langGraphThreadIdSource",
  langgraphStateMapping: "langGraphStateMapping",
  langgraphMessagesConfig: "langGraphMessagesConfig",
  langgraphStreamingEnabled: "langGraphStreamingEnabled",
  langgraphStreamingProtocol: "langGraphStreamingProtocol",
  langgraphStreamModes: "langGraphStreamModes",
  langgraphStreamIncludeReasoning: "langGraphStreamIncludeReasoning",
  langgraphStreamSubgraphs: "langGraphStreamSubgraphs",
  langgraphOutputMode: "langGraphOutputMode",
  langgraphOutputFields: "langGraphOutputFields",
  langgraphTrackTokenUsage: "langGraphTrackTokenUsage",
  langgraphHistoryFormat: "langGraphHistoryFormat",
};

/**
 * Normalizes a single backend `PipelineStep` object from LLM output to match
 * the `PipelineStep` schema in `@workspace/canvas/schemas/shared.ts` (used by `PipelineStepEditor`).
 */
export function normalizePipelineStepItem(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  for (const [alias, canonical] of Object.entries(LANGGRAPH_KEY_ALIAS_MAP)) {
    if (next[alias] !== undefined && next[canonical] === undefined) {
      next[canonical] = next[alias];
    }
    delete next[alias];
  }

  const resolvedName = pickNonEmptyString(next.name, next.label, next.title, next.stepName);
  if (resolvedName) next.name = resolvedName;

  const resolvedType = inferPipelineStepType(next);
  if (resolvedType) {
    next.type = resolvedType;
  }

  if (next.type === "return_response" || next.type === "early_return") {
    delete next.tableNodeId;
    delete next.dbRefNodeId;
    delete next.operationId;
    delete next.databaseId;
  }

  if (next.type === "variable") {
    if (typeof next.variableOperation === "string") {
      const vo = normalizeKey(next.variableOperation);
      next.variableOperation = vo === "mutate" || vo === "assign" ? "assign" : "declare";
    }
    if (next.variableSource !== undefined) {
      const src = normalizeStepSource(next.variableSource);
      if (src) next.variableSource = src;
      else delete next.variableSource;
    }
  }

  if (next.type === "websocket_emit") {
    const wsNodeId = pickNonEmptyString(
      next.websocketNodeId,
      next.targetWebSocketNodeId,
      next.targetWebsocketNodeId,
      next.wsNodeId,
    );
    if (wsNodeId) next.websocketNodeId = wsNodeId;
    const wsResId = pickNonEmptyString(
      next.websocketResourceId,
      next.websocketEmitterId,
      next.wsEmitterId,
      next.emitterId,
    );
    if (wsResId) next.websocketResourceId = wsResId;
    delete next.targetWebSocketNodeId;
    delete next.targetWebsocketNodeId;
    delete next.wsNodeId;
    delete next.websocketEmitterId;
    delete next.wsEmitterId;
    delete next.emitterId;
  }

  if (next.type === "webrtc_emit") {
    const rtcNodeId = pickNonEmptyString(
      next.webrtcNodeId,
      next.targetWebRtcNodeId,
      next.targetWebrtcNodeId,
      next.rtcNodeId,
    );
    if (rtcNodeId) next.webrtcNodeId = rtcNodeId;
    const rtcResId = pickNonEmptyString(
      next.webrtcResourceId,
      next.webrtcEmitterId,
      next.rtcEmitterId,
      next.emitterId,
    );
    if (rtcResId) next.webrtcResourceId = rtcResId;
    delete next.targetWebRtcNodeId;
    delete next.targetWebrtcNodeId;
    delete next.rtcNodeId;
    delete next.webrtcEmitterId;
    delete next.rtcEmitterId;
    delete next.emitterId;
  }

  const parsedSocketIo = parseJsonIfString(next.clientDeliverySocketIo);
  if (isPlainObject(parsedSocketIo)) {
    next.clientDeliverySocketIo = parsedSocketIo;
  }
  const parsedTargetMappings = parseJsonIfString(next.clientDeliveryTargetMappings);
  if (Array.isArray(parsedTargetMappings)) {
    next.clientDeliveryTargetMappings = parsedTargetMappings;
  }

  if (next.type === "service_call") {
    const svcId = pickNonEmptyString(next.serviceId, next.targetServiceId, next.serviceNodeId, next.databaseId);
    if (svcId) {
      next.serviceId = svcId;
      next.databaseId = svcId;
    }
    const epId = pickNonEmptyString(next.endpointId, next.targetEndpointId, next.tableNodeId);
    if (epId) {
      next.endpointId = epId;
      next.tableNodeId = epId;
    }
  }

  if (next.loopCollectionSource !== undefined && next.loopSource === undefined) {
    next.loopSource = next.loopCollectionSource;
  }
  if (next.loopItemVar !== undefined && next.iteratorVariable === undefined) {
    next.iteratorVariable = next.loopItemVar;
  }
  if (next.loopSource !== undefined) {
    const src = normalizeStepSource(next.loopSource);
    if (src) next.loopSource = src;
    else delete next.loopSource;
  }
  if (next.switchSource !== undefined) {
    const src = normalizeStepSource(next.switchSource);
    if (src) next.switchSource = src;
    else delete next.switchSource;
  }

  const parsedBindings = parseJsonIfString(next.inputBindings);
  if (Array.isArray(parsedBindings)) {
    next.inputBindings = parsedBindings.map(normalizeInputBinding);
  }

  const parsedCond = parseJsonIfString(next.conditionExpr);
  if (isPlainObject(parsedCond)) {
    next.conditionExpr = normalizeConditionExprInput(parsedCond);
  }

  const parsedRunIf = parseJsonIfString(next.runIf);
  if (isPlainObject(parsedRunIf)) {
    next.runIf = normalizeConditionExprInput(parsedRunIf);
  }

  const parsedLoopCond = parseJsonIfString(next.loopConditionExpr);
  if (isPlainObject(parsedLoopCond)) {
    next.loopConditionExpr = normalizeConditionExprInput(parsedLoopCond);
  }

  const parsedCacheMiss = parseJsonIfString(next.cacheMiss);
  if (isPlainObject(parsedCacheMiss)) {
    const cm = stripNullishFields(parsedCacheMiss);
    if (Array.isArray(cm.inputBindings)) {
      cm.inputBindings = cm.inputBindings.map(normalizeInputBinding);
    }
    if (Array.isArray(cm.writeBackInputBindings)) {
      cm.writeBackInputBindings = cm.writeBackInputBindings.map(normalizeInputBinding);
    }
    next.cacheMiss = cm;
  }

  const parsedOnError = parseJsonIfString(next.onError);
  if (isPlainObject(parsedOnError)) {
    const oe = stripNullishFields(parsedOnError);
    if (typeof oe.action === "string") {
      const act = normalizeKey(oe.action);
      if (
        act === "throw" ||
        act === "fallback" ||
        act === "early_return" ||
        act === "ignore"
      ) {
        oe.action = act;
      }
    }
    next.onError = oe;
  }

  const parsedMsgCfg = parseJsonIfString(next.langGraphMessagesConfig);
  if (isPlainObject(parsedMsgCfg)) {
    next.langGraphMessagesConfig = parsedMsgCfg;
  }

  const parsedStateMap = parseJsonIfString(next.langGraphStateMapping);
  if (isPlainObject(parsedStateMap)) {
    next.langGraphStateMapping = parsedStateMap;
  }

  for (const nestedKey of [
    "thenSteps",
    "elseSteps",
    "trySteps",
    "catchSteps",
    "loopBody",
    "cacheMissSteps",
    "switchDefault",
  ] as const) {
    const nested = parseJsonIfString(next[nestedKey]);
    if (Array.isArray(nested)) {
      next[nestedKey] = nested.map(normalizePipelineStepItem);
    }
  }

  const parsedCases = parseJsonIfString(next.switchCases);
  if (Array.isArray(parsedCases)) {
    next.switchCases = parsedCases.map((c) => {
      if (!isPlainObject(c)) return c;
      const nc = stripNullishFields(c);
      const steps = parseJsonIfString(nc.steps);
      if (Array.isArray(steps)) nc.steps = steps.map(normalizePipelineStepItem);
      return nc;
    });
  }

  const parsedBranches = parseJsonIfString(next.parallelBranches);
  if (Array.isArray(parsedBranches)) {
    next.parallelBranches = parsedBranches.map((b) => {
      if (!isPlainObject(b)) return b;
      const nb = stripNullishFields(b);
      const steps = parseJsonIfString(nb.steps);
      if (Array.isArray(steps)) nb.steps = steps.map(normalizePipelineStepItem);
      return nb;
    });
  }

  return next;
}

function normalizeParamItem(item: unknown): unknown {
  if (typeof item === "string") {
    const rawStr = item.trim();
    if (!rawStr) return null;
    const colonIdx = rawStr.indexOf(":");
    let rawName = (colonIdx >= 0 ? rawStr.slice(0, colonIdx) : rawStr).trim();
    const rawType = colonIdx >= 0 ? rawStr.slice(colonIdx + 1).trim() : "";
    let required: boolean | undefined;
    if (rawName.endsWith("?")) {
      rawName = rawName.slice(0, -1).trim();
      required = false;
    }
    if (!rawName) return null;
    return {
      name: rawName,
      ...(rawType ? { type: rawType } : {}),
      ...(required !== undefined ? { required } : {}),
    };
  }
  if (!isPlainObject(item)) return item;
  const cleaned = stripNullishFields(item);
  let name = pickNonEmptyString(
    cleaned.name,
    cleaned.field,
    cleaned.fieldName,
    cleaned.paramName,
    cleaned.parameter,
    cleaned.key,
    cleaned.property,
    cleaned.label,
    cleaned.title,
  );
  if (!name && typeof cleaned.id === "string" && cleaned.id.trim() && !cleaned.id.startsWith("param_")) {
    name = cleaned.id.trim();
  }
  if (!name) {
    const entries = Object.entries(cleaned);
    if (entries.length === 1) {
      const [k, v] = entries[0]!;
      if (typeof v === "string") {
        return { name: k, type: v };
      }
      if (isPlainObject(v)) {
        return { name: k, ...stripNullishFields(v) };
      }
    }
  }
  if (name) cleaned.name = name;
  const pType = pickNonEmptyString(cleaned.type, cleaned.dataType, cleaned.valueType);
  if (pType) cleaned.type = pType;
  return cleaned;
}

export function normalizeParamList(raw: unknown): unknown {
  const parsed = parseJsonIfString(raw);
  if (typeof parsed === "string") {
    const item = normalizeParamItem(parsed);
    return item ? [item] : [];
  }
  if (isPlainObject(parsed)) {
    // Handle single param object vs map { fieldName: "string" | { type, required } }
    if (
      parsed.name !== undefined ||
      parsed.field !== undefined ||
      parsed.fieldName !== undefined ||
      parsed.paramName !== undefined ||
      parsed.key !== undefined ||
      (typeof parsed.type === "string" && Object.keys(parsed).length <= 6)
    ) {
      return [normalizeParamItem(parsed)];
    }
    return Object.entries(parsed).map(([k, v]) => {
      if (typeof v === "string") return { name: k, type: v };
      if (isPlainObject(v)) return normalizeParamItem({ name: k, ...v });
      return { name: k };
    });
  }
  if (!Array.isArray(parsed)) return parsed;
  return parsed.map(normalizeParamItem).filter((v) => v !== null);
}

/**
 * Preprocesses raw LLM arguments for `upsert_service_endpoint`.
 */
export function normalizeUpsertServiceEndpointInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const serviceNodeId = pickNonEmptyString(
    next.serviceNodeId,
    next.serviceId,
    next.nodeId,
    next.parentServiceId,
    next.targetServiceId,
    next.service_node_id,
    next.service_id,
    next.node_id,
  );
  if (serviceNodeId) next.serviceNodeId = serviceNodeId;

  const endpointId = pickNonEmptyString(next.endpointId, next.endpoint_id, next.epId);
  if (endpointId) next.endpointId = endpointId;

  const route = pickNonEmptyString(
    next.route,
    next.path,
    next.url,
    next.endpoint,
    next.endpointPath,
    next.name,
  );
  if (route) next.route = route;

  if (typeof next.method === "string") {
    next.method = next.method.trim().toUpperCase();
  }

  for (const fieldKey of ["headers", "pathParams", "queryParams"] as const) {
    if (next[fieldKey] !== undefined) {
      next[fieldKey] = normalizeParamList(next[fieldKey]);
    }
  }

  const rawReqBodyObj = parseJsonIfString(next.requestBody ?? next.body);
  if (isPlainObject(rawReqBodyObj)) {
    if (next.requestBodyMode === undefined && typeof rawReqBodyObj.mode === "string") {
      next.requestBodyMode = rawReqBodyObj.mode;
    }
    if (next.requestBodyRawJson === undefined && typeof rawReqBodyObj.rawJson === "string") {
      next.requestBodyRawJson = rawReqBodyObj.rawJson;
    }
  }
  const reqBodySource = parseJsonIfString(
    next.requestBodyFields ?? next.bodyFields ?? next.requestBody ?? next.body,
  );
  if (next.requestBodyFields === undefined && reqBodySource !== undefined) {
    if (isPlainObject(reqBodySource) && reqBodySource.fields !== undefined) {
      next.requestBodyFields = reqBodySource.fields;
    } else if (!(isPlainObject(reqBodySource) && reqBodySource.rawJson !== undefined)) {
      next.requestBodyFields = reqBodySource;
    }
  }
  if (next.requestBodyFields !== undefined) {
    next.requestBodyFields = normalizeParamList(next.requestBodyFields);
  }

  const rawResBodyObj = parseJsonIfString(next.responseBody);
  if (isPlainObject(rawResBodyObj)) {
    if (next.responseMode === undefined && typeof rawResBodyObj.mode === "string") {
      next.responseMode = rawResBodyObj.mode;
    }
    if (next.responseBodyRawJson === undefined && typeof rawResBodyObj.rawJson === "string") {
      next.responseBodyRawJson = rawResBodyObj.rawJson;
    }
  }
  const resBodySource = parseJsonIfString(
    next.responseBodyFields ?? next.responseFields ?? next.responseBody,
  );
  if (next.responseBodyFields === undefined && resBodySource !== undefined) {
    if (isPlainObject(resBodySource) && resBodySource.fields !== undefined) {
      next.responseBodyFields = resBodySource.fields;
    } else if (!(isPlainObject(resBodySource) && resBodySource.rawJson !== undefined)) {
      next.responseBodyFields = resBodySource;
    }
  }
  if (next.responseBodyFields !== undefined) {
    next.responseBodyFields = normalizeParamList(next.responseBodyFields);
  }

  const rawErrBodyObj = parseJsonIfString(next.errorResponseBody);
  if (
    next.errorResponseBodyFields !== undefined ||
    next.errorResponseBodyRawJson !== undefined ||
    isPlainObject(rawErrBodyObj)
  ) {
    const errFields =
      next.errorResponseBodyFields !== undefined
        ? normalizeParamList(next.errorResponseBodyFields)
        : isPlainObject(rawErrBodyObj) && rawErrBodyObj.fields !== undefined
          ? normalizeParamList(rawErrBodyObj.fields)
          : undefined;
    const errRawJson =
      typeof next.errorResponseBodyRawJson === "string"
        ? next.errorResponseBodyRawJson
        : isPlainObject(rawErrBodyObj) && typeof rawErrBodyObj.rawJson === "string"
          ? rawErrBodyObj.rawJson
          : undefined;
    next.errorResponseBody = {
      ...(isPlainObject(rawErrBodyObj) ? rawErrBodyObj : {}),
      ...(Array.isArray(errFields) ? { fields: errFields } : {}),
      ...(errRawJson !== undefined ? { rawJson: errRawJson } : {}),
    };
  }

  let rawSteps = parseJsonIfString(next.pipelineSteps ?? next.steps);
  if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
  if (Array.isArray(rawSteps)) {
    next.pipelineSteps = rawSteps.map(normalizePipelineStepItem);
  }

  return next;
}

/**
 * Preprocesses raw LLM arguments for `upsert_endpoint_pipeline_steps`.
 */
export function normalizeUpsertEndpointPipelineStepsInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const serviceNodeId = pickNonEmptyString(
    next.serviceNodeId,
    next.serviceId,
    next.nodeId,
    next.parentServiceId,
    next.targetServiceId,
    next.service_node_id,
    next.service_id,
    next.node_id,
  );
  if (serviceNodeId) next.serviceNodeId = serviceNodeId;

  const endpointId = pickNonEmptyString(next.endpointId, next.endpoint_id, next.epId);
  if (endpointId) next.endpointId = endpointId;

  const route = pickNonEmptyString(next.route, next.path, next.url);
  if (route) next.route = route;

  if (typeof next.method === "string") {
    next.method = next.method.trim().toUpperCase();
  }

  let rawSteps = parseJsonIfString(next.pipelineSteps ?? next.steps);
  if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
  if (Array.isArray(rawSteps)) {
    next.pipelineSteps = rawSteps.map(normalizePipelineStepItem);
  }

  return next;
}

export const inputBindingSchema = z.object({
  argName: z
    .string()
    .describe("Target column/PK/parameter name (e.g. 'title', 'userId', 'id', 'body')"),
  source: z
    .object({ kind: z.string() })
    .passthrough()
    .describe(
      "Source descriptor: { kind: 'req_body'|'req_params'|'req_query'|'req_headers'|'ws_event_meta'|'auth'|'env'|'state', field: '<name>' }, { kind: 'step_output', stepId: '<priorStepId>', field?: '<name>' }, or { kind: 'inline', value: <literal> }",
    ),
});

export const paramSchemaField = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string().optional(),
  required: z.boolean().optional(),
  defaultValue: z.string().optional(),
  description: z.string().optional(),
});

/**
 * Non-recursive tool-safe Zod schema matching `PipelineStep` in `@workspace/canvas/schemas/shared.ts`
 * (and `PipelineStepEditor.tsx`).
 */
export const pipelineStepToolSchema = z
  .object({
    id: z.string().optional(),
    name: z
      .string()
      .optional()
      .describe("Step label (e.g. 'Verify Auth', 'Create Conversation', 'Return 201')"),
    type: declarativePipelineStepTypeEnum.describe(
      "Declarative PipelineStep type (required; matches PipelineStepEditor — no custom_code)",
    ),
    description: z.string().optional(),
    enabled: z.boolean().optional(),
    outputVariable: z.string().optional(),
    outputSchema: z
      .array(
        z.object({
          name: z.string(),
          type: z.string(),
          required: z.boolean().optional(),
          description: z.string().optional(),
          isArray: z.boolean().optional(),
        }),
      )
      .optional(),
    runIf: z
      .record(z.unknown())
      .optional()
      .describe(
        "Optional step guard ConditionExpr: { left, operator, right } | { and: [...] } | { or: [...] } | { not: ... }",
      ),
    onError: z
      .object({
        action: z.enum(["throw", "fallback", "early_return", "ignore"]),
        statusCode: z.number().optional(),
        errorMessage: z.string().optional(),
        fallbackValue: z.string().optional(),
        retries: z.number().optional(),
      })
      .optional(),
    statusCode: z.number().optional(),
    responseMode: z.string().optional(),
    databaseId: z.string().optional(),
    tableNodeId: z
      .string()
      .optional()
      .describe("SchemaView entity ID for `db_operation` steps (or target endpoint ID for `service_call`)"),
    dbRefNodeId: z.string().optional(),
    operationId: z
      .string()
      .optional()
      .describe("DB/Redis/Storage operation name e.g. 'createConversation', 'findConversationById'"),
    cacheMiss: z.record(z.unknown()).optional(),
    cacheMissSteps: z.array(z.record(z.unknown())).optional(),
    authVerifyAuthNodeId: z.string().optional(),
    authVerifyMode: z.enum(["auto", "jwks", "better_auth_session"]).optional(),
    authVerifyExpirationPolicy: z.enum(["strict", "verify_signature_ignore_exp"]).optional(),
    authVerifyRequiredRoles: z.array(z.string()).optional(),
    authVerifyRequiredOrgRoles: z.array(z.string()).optional(),
    authVerifyRoleMatchMode: z.enum(["all", "any"]).optional(),
    authVerifyCheckRedisRevocation: z.boolean().optional(),
    emailNodeId: z.string().optional().describe("Target `email` node ID for `email_send`"),
    emailTemplateId: z.string().optional().describe("Template ID on the EmailNode for `email_send`"),
    emailTemplateName: z.string().optional().describe("Template name on the EmailNode for `email_send`"),
    emailMode: z.enum(["send", "batch", "reply"]).optional(),
    paymentsNodeId: z.string().optional().describe("Target `payments` node ID for `payments_operation`"),
    paymentsAction: paymentsActionEnum.optional().describe("Creem payments action e.g. 'create_checkout', 'get_subscription', 'create_portal'"),
    paymentsProductId: z.string().optional(),
    paymentsDiscountId: z.string().optional(),
    paymentsMeterId: z.string().optional(),
    serviceId: z.string().optional().describe("Target `service` node ID for `service_call`"),
    endpointId: z.string().optional().describe("Target endpoint ID for `service_call`"),
    externalNodeId: z.string().optional().describe("Target `external` API node ID for `external_call`"),
    externalEndpointId: z.string().optional().describe("Target endpoint ID on the External API node"),
    transformerNodeId: z.string().optional(),
    transformerRefNodeId: z.string().optional(),
    transformerName: z.string().optional(),
    functionRef: z.record(z.unknown()).optional(),
    variableOperation: z.enum(["declare", "assign", "mutate"]).optional(),
    declarationKind: z.enum(["const", "let", "reassign"]).optional(),
    variableDataType: z.string().optional(),
    variableSource: z.object({ kind: z.string() }).passthrough().optional(),
    variableOperator: z.enum(["=", "+=", "-=", "push"]).optional(),
    variablePropertyPath: z.string().optional(),
    variableMutationKind: z.enum(["variable", "property", "array_push"]).optional(),
    conditionExpr: z
      .record(z.unknown())
      .optional()
      .describe(
        "ConditionExpr for `condition` step: { left, operator, right } | { and: [...] } | { or: [...] } | { not: ... }",
      ),
    thenSteps: z.array(z.record(z.unknown())).optional(),
    elseSteps: z.array(z.record(z.unknown())).optional(),
    trySteps: z.array(z.record(z.unknown())).optional(),
    catchSteps: z.array(z.record(z.unknown())).optional(),
    switchSource: z.object({ kind: z.string() }).passthrough().optional(),
    switchCases: z.array(z.record(z.unknown())).optional(),
    switchDefault: z.array(z.record(z.unknown())).optional(),
    parallelBranches: z.array(z.record(z.unknown())).optional(),
    failureMode: z.enum(["all", "any"]).optional(),
    loopKind: z.enum(["for", "for_each", "while", "do_while"]).optional(),
    loopSource: z.object({ kind: z.string() }).passthrough().optional(),
    iteratorVariable: z.string().optional(),
    loopForStart: z.number().optional(),
    loopForEnd: z.number().optional(),
    loopForStep: z.number().optional(),
    loopConditionExpr: z.record(z.unknown()).optional(),
    loopMaxIterations: z.number().optional(),
    loopBody: z.array(z.record(z.unknown())).optional(),
    storageNodeId: z.string().optional(),
    bucketId: z.string().optional(),
    brokerNodeId: z.string().optional(),
    messagingResourceId: z.string().optional(),
    clientDeliveryProtocol: z.enum(["SSE", "WEBSOCKET", "WEBRTC", "API_PUSH"]).optional(),
    clientDeliveryTargetType: z.enum(["web_app", "server"]).optional(),
    clientDeliveryTargetWebAppId: z.string().optional(),
    clientDeliveryTargetPageId: z.string().optional(),
    clientDeliveryPageRefNodeId: z.string().optional(),
    clientDeliveryTargetServerId: z.string().optional(),
    clientDeliveryTargetEndpointId: z.string().optional(),
    clientDeliveryEventName: z.string().optional(),
    clientDeliveryRoom: z.string().optional(),
    clientDeliveryMediaMode: z.enum(["data", "audio", "video", "audio-video"]).optional(),
    clientDeliveryWebhookUrl: z.string().optional(),
    clientDeliveryWebhookMethod: z.enum(["POST", "PUT", "PATCH"]).optional(),
    clientDeliveryFilterExpr: z.string().optional(),
    clientDeliveryPayloadMapping: z.string().optional(),
    clientDeliveryPathParamBindings: z.record(z.string()).optional(),
    clientDeliveryQueryParamBindings: z.record(z.string()).optional(),
    clientDeliverySocketIo: z.record(z.unknown()).optional(),
    clientDeliveryTargetMappings: z.array(z.record(z.unknown())).optional(),
    websocketNodeId: z
      .string()
      .optional()
      .describe("Target WebSocketNode ID for `websocket_emit`"),
    websocketResourceId: z
      .string()
      .optional()
      .describe("Target server emitter ID on the WebSocketNode (`emitters[]`) for `websocket_emit`"),
    webrtcNodeId: z
      .string()
      .optional()
      .describe("Target WebRtcNode ID for `webrtc_emit`"),
    webrtcResourceId: z
      .string()
      .optional()
      .describe("Target channel/emitter ID on the WebRtcNode for `webrtc_emit`"),
    langGraphTargetNodeId: z.string().optional().describe("Target `langgraph` node ID for `langgraph_invoke`"),
    langGraphAction: z.enum(["invoke", "history"]).optional(),
    langGraphThreadIdSource: z.string().optional().describe("e.g. 'body.threadId', 'params.threadId', or 'auth.userId'"),
    langGraphStateMapping: z.record(z.string()).optional().describe("Maps state channel keys to request sources (e.g. { query: 'body.query' })"),
    langGraphMessagesConfig: z
      .object({
        mode: z.enum(["single", "bulk"]).optional(),
        userMessageSource: z.string().optional(),
        systemMessageSource: z.string().optional(),
        aiMessageSource: z.string().optional(),
        bulkMessagesSource: z.string().optional(),
        operation: z.enum(["append", "overwrite"]).optional(),
      })
      .optional(),
    langGraphStreamingEnabled: z.boolean().optional(),
    langGraphStreamingProtocol: z.enum(["sse", "raw", "websocket", "kafka", "redis_stream"]).optional(),
    langGraphStreamingKafkaNodeId: z.string().optional(),
    langGraphStreamingKafkaTopic: z.string().optional(),
    langGraphStreamingKafkaKey: z.string().optional(),
    langGraphStreamingRedisNodeId: z.string().optional(),
    langGraphStreamingRedisKey: z.string().optional(),
    langGraphStreamingRoom: z.string().optional(),
    langGraphStreamingFields: z.array(z.string()).optional(),
    langGraphStreamModes: z.array(z.enum(["messages", "updates", "values", "custom"])).optional(),
    langGraphStreamIncludeReasoning: z.boolean().optional(),
    langGraphStreamSubgraphs: z.boolean().optional(),
    langGraphOutputMode: z.enum(["full_state", "specific_fields", "last_message"]).optional(),
    langGraphOutputFields: z.array(z.string()).optional(),
    langGraphTrackTokenUsage: z.boolean().optional(),
    langGraphHistoryFormat: z.enum(["chat_messages", "full_state"]).optional(),
    langGraphHistoryExcludeToolMessages: z.boolean().optional(),
    langGraphHistoryPaginationEnabled: z.boolean().optional(),
    langGraphHistoryLimitSource: z.string().optional(),
    langGraphHistoryLimitDefault: z.number().optional(),
    langGraphHistoryBeforeSource: z.string().optional(),
    langGraphHistorySelect: z.array(z.string()).optional(),
    inputBindings: z
      .array(inputBindingSchema)
      .optional()
      .describe(
        "Input variable mappings for step arguments (required for db_operation columns/PK and return_response body)",
      ),
  })
  .passthrough();

export const upsertServiceEndpointBaseSchema = z.object({
  serviceNodeId: z
    .string()
    .optional()
    .describe("Existing `service` node ID (optional if `endpointId` is provided)"),
  endpointId: z.string().optional(),
  method: z
    .enum(["GET", "POST", "PUT", "PATCH", "DELETE"])
    .optional()
    .describe("HTTP method (optional when updating existing `endpointId`)"),
  route: z
    .string()
    .optional()
    .describe(
      "Clean API route path e.g. '/api/orders/:id', '/chat' (optional when updating existing `endpointId`). Never append '-endpoint', '-route', or '-page' unless the user explicitly requested that exact path.",
    ),
  summary: z.string().optional(),
  businessLogic: z
    .string()
    .optional()
    .describe(
      "Concise step-by-step pseudo-code for this endpoint (e.g. '1. Verify JWT & org membership\\n2. Validate body\\n3. Insert row into orders\\n4. Return 201')",
    ),
  requireAuth: z.boolean().optional(),
  authRuleId: z.string().optional().describe("Reusable API Gateway AuthRule ID"),
  requiredRoles: z.array(z.string()).optional(),
  requiredScopes: z.array(z.string()).optional(),
  audience: z.string().optional(),
  headers: z.array(paramSchemaField).optional(),
  pathParams: z.array(paramSchemaField).optional(),
  queryParams: z.array(paramSchemaField).optional(),
  requestBodyMode: z.enum(["field_builder", "raw_json"]).optional(),
  requestBodyFields: z.array(paramSchemaField).optional(),
  requestBodyRawJson: z.string().optional(),
  responseMode: z
    .enum(["field_builder", "raw_json", "custom_expression", "schema_builder", "inferred"])
    .optional(),
  responseBodyFields: z.array(paramSchemaField).optional(),
  responseBodyRawJson: z.string().optional(),
  responseExpression: z.string().optional(),
  errorResponseBody: z
    .object({
      id: z.string().optional(),
      fields: z.array(paramSchemaField).optional(),
      rawJson: z.string().optional(),
    })
    .passthrough()
    .optional(),
  interServiceProtocol: z.enum(["http", "grpc"]).optional(),
  connectedStorageNodeId: z.string().optional(),
  uploadMaxFileSizeMb: z.number().optional(),
  uploadAcceptedMimeTypes: z.string().optional(),
  pipelineSteps: z.array(pipelineStepToolSchema).optional(),
});

export const upsertEndpointPipelineStepsBaseSchema = z.object({
  serviceNodeId: z
    .string()
    .optional()
    .describe("Existing `service` node ID (optional if `endpointId` is provided)"),
  endpointId: z.string().optional().describe("Existing endpoint ID on the service (or identify via method + route)"),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
  route: z
    .string()
    .optional()
    .describe(
      "Endpoint route e.g. '/conversations/ai' (never append '-endpoint', '-route', or '-page' unless explicitly requested)",
    ),
  mode: z
    .enum(["replace", "append"])
    .default("replace")
    .describe("'replace' overwrites pipelineSteps[], 'append' adds steps before return_response (or at end)"),
  pipelineSteps: z
    .array(pipelineStepToolSchema)
    .min(1)
    .describe("Ordered declarative PipelineStep items matching PipelineStepEditor"),
});

/**
 * Exact top-level keys accepted by `safePipelineStepSchema` in
 * `packages/backend/convex/schema/canvasValidators.ts`.
 */
const ALLOWED_CONVEX_PIPELINE_STEP_KEYS = new Set<string>([
  "id",
  "name",
  "description",
  "type",
  "enabled",
  "runIf",
  "onError",
  "cacheMiss",
  "statusCode",
  "responseMode",
  "databaseId",
  "tableNodeId",
  "dbRefNodeId",
  "externalNodeId",
  "externalEndpointId",
  "serviceId",
  "endpointId",
  "operationId",
  "storageNodeId",
  "bucketId",
  "brokerNodeId",
  "messagingResourceId",
  "functionRef",
  "transformerNodeId",
  "transformerRefNodeId",
  "transformerName",
  "inputBindings",
  "outputVariable",
  "declarationKind",
  "variableOperation",
  "variableDataType",
  "variableSource",
  "variableOperator",
  "variablePropertyPath",
  "variableMutationKind",
  "outputSchema",
  "customCode",
  "conditionExpr",
  "thenSteps",
  "elseSteps",
  "trySteps",
  "catchSteps",
  "cacheMissSteps",
  "switchSource",
  "switchCases",
  "switchDefault",
  "parallelBranches",
  "failureMode",
  "loopKind",
  "loopSource",
  "iteratorVariable",
  "loopForStart",
  "loopForEnd",
  "loopForStep",
  "loopConditionExpr",
  "loopMaxIterations",
  "loopBody",
  "clientDeliveryProtocol",
  "clientDeliveryTargetType",
  "clientDeliveryTargetWebAppId",
  "clientDeliveryTargetPageId",
  "clientDeliveryPageRefNodeId",
  "clientDeliveryTargetServerId",
  "clientDeliveryTargetEndpointId",
  "clientDeliveryEventName",
  "clientDeliveryRoom",
  "clientDeliveryMediaMode",
  "clientDeliveryEnableDataChannel",
  "clientDeliveryEnableAudio",
  "clientDeliveryEnableMic",
  "clientDeliveryEnableSpeaker",
  "clientDeliveryEnableVideo",
  "clientDeliveryEnableCamera",
  "clientDeliveryEnableScreenShare",
  "clientDeliveryEnableRemoteVideo",
  "clientDeliveryIceServer",
  "clientDeliveryWebhookUrl",
  "clientDeliveryWebhookMethod",
  "clientDeliveryFilterExpr",
  "clientDeliveryPayloadMapping",
  "clientDeliveryPathParamBindings",
  "clientDeliveryQueryParamBindings",
  "clientDeliverySocketIo",
  "clientDeliveryTargetMappings",
  "websocketNodeId",
  "websocketResourceId",
  "webrtcNodeId",
  "webrtcResourceId",
  "langGraphTargetNodeId",
  "langGraphStateMapping",
  "langGraphThreadIdSource",
  "langGraphStreamingEnabled",
  "langGraphStreamingProtocol",
  "langGraphStreamingKafkaNodeId",
  "langGraphStreamingKafkaTopic",
  "langGraphStreamingKafkaKey",
  "langGraphStreamingRedisNodeId",
  "langGraphStreamingRedisKey",
  "langGraphStreamingRoom",
  "langGraphStreamingFields",
  "langGraphStreamModes",
  "langGraphStreamIncludeReasoning",
  "langGraphStreamSubgraphs",
  "langGraphOutputMode",
  "langGraphOutputFields",
  "langGraphTrackTokenUsage",
  "langGraphAction",
  "langGraphHistoryFormat",
  "langGraphHistoryExcludeToolMessages",
  "langGraphHistoryPaginationEnabled",
  "langGraphHistoryLimitSource",
  "langGraphHistoryLimitDefault",
  "langGraphHistoryBeforeSource",
  "langGraphHistorySelect",
  "langGraphMessagesConfig",
  "authVerifyAuthNodeId",
  "authVerifyMode",
  "authVerifyExpirationPolicy",
  "authVerifyRequiredRoles",
  "authVerifyRequiredOrgRoles",
  "authVerifyRoleMatchMode",
  "authVerifyCheckRedisRevocation",
  "emailNodeId",
  "emailTemplateId",
  "emailTemplateName",
  "emailMode",
  "paymentsNodeId",
  "paymentsAction",
  "paymentsProductId",
  "paymentsDiscountId",
  "paymentsMeterId",
]);

const ALLOWED_LANGGRAPH_MESSAGES_CONFIG_KEYS = new Set([
  "mode",
  "userMessageSource",
  "systemMessageSource",
  "aiMessageSource",
  "bulkMessagesSource",
  "operation",
]);

function sanitizePipelineStepForConvex(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) return {};
  const cleaned = stripNullishFields(raw);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(cleaned)) {
    if (!ALLOWED_CONVEX_PIPELINE_STEP_KEYS.has(key)) continue;
    out[key] = value;
  }

  if (Array.isArray(out.inputBindings)) {
    out.inputBindings = out.inputBindings
      .filter(isPlainObject)
      .map((b) => {
        const argName = typeof b.argName === "string" ? b.argName : "";
        const source = normalizeStepSource(b.source) ?? { kind: "inline", value: "" };
        return { argName, source };
      });
  }

  for (const srcKey of ["variableSource", "switchSource", "loopSource"] as const) {
    if (out[srcKey] !== undefined) {
      const normalized = normalizeStepSource(out[srcKey]);
      if (normalized) out[srcKey] = normalized;
      else delete out[srcKey];
    }
  }

  if (isPlainObject(out.langGraphMessagesConfig)) {
    const cfg: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(stripNullishFields(out.langGraphMessagesConfig))) {
      if (ALLOWED_LANGGRAPH_MESSAGES_CONFIG_KEYS.has(k)) cfg[k] = v;
    }
    out.langGraphMessagesConfig = cfg;
  }

  for (const exprKey of ["runIf", "conditionExpr", "loopConditionExpr"] as const) {
    if (out[exprKey] !== undefined) {
      const sanitizedExpr = sanitizeConditionExprForConvex(out[exprKey]);
      if (sanitizedExpr) out[exprKey] = sanitizedExpr;
      else delete out[exprKey];
    }
  }

  if (isPlainObject(out.cacheMiss)) {
    const cm = { ...out.cacheMiss };
    for (const bKey of ["inputBindings", "writeBackInputBindings"] as const) {
      if (Array.isArray(cm[bKey])) {
        cm[bKey] = (cm[bKey] as unknown[])
          .filter(isPlainObject)
          .map((b) => ({
            argName: typeof b.argName === "string" ? b.argName : "",
            source: normalizeStepSource(b.source) ?? { kind: "inline", value: "" },
          }));
      }
    }
    out.cacheMiss = cm;
  }

  for (const nestedKey of [
    "thenSteps",
    "elseSteps",
    "trySteps",
    "catchSteps",
    "loopBody",
    "cacheMissSteps",
    "switchDefault",
  ] as const) {
    if (Array.isArray(out[nestedKey])) {
      out[nestedKey] = (out[nestedKey] as unknown[]).map(sanitizePipelineStepForConvex);
    }
  }

  if (Array.isArray(out.switchCases)) {
    out.switchCases = (out.switchCases as unknown[])
      .filter(isPlainObject)
      .map((c) => ({
        ...stripNullishFields(c),
        steps: Array.isArray(c.steps)
          ? c.steps.map(sanitizePipelineStepForConvex)
          : [],
      }));
  }

  if (Array.isArray(out.parallelBranches)) {
    out.parallelBranches = (out.parallelBranches as unknown[])
      .filter(isPlainObject)
      .map((b) => ({
        ...stripNullishFields(b),
        steps: Array.isArray(b.steps)
          ? b.steps.map(sanitizePipelineStepForConvex)
          : [],
      }));
  }

  return out;
}

/**
 * Strips unknown keys from endpoint `pipelineSteps[]` and nested bindings/sources so
 * Convex's strict `backendEndpointDataValidator` does not fail with an opaque `Server Error`.
 */
export function sanitizeEndpointDataForConvex(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const cleaned = stripNullishFields(data);
  if (Array.isArray(cleaned.pipelineSteps)) {
    cleaned.pipelineSteps = cleaned.pipelineSteps.map(sanitizePipelineStepForConvex);
  }
  return cleaned;
}

/**
 * Fallback projection for remote Convex deployments running older `canvasValidators.ts`
 * that do not yet whitelist newer optional fields like `langGraphMessagesConfig.operation`,
 * `emailTemplateName`, `transformerRefNodeId`, or `transformerName`.
 */
export function stripLegacyUnsupportedConvexFields(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const stripStep = (raw: unknown): unknown => {
    if (!isPlainObject(raw)) return raw;
    const step = { ...raw };
    delete step.emailTemplateName;
    delete step.transformerRefNodeId;
    delete step.transformerName;
    if (isPlainObject(step.langGraphMessagesConfig)) {
      const { operation: _dropOp, ...restCfg } = step.langGraphMessagesConfig;
      step.langGraphMessagesConfig = restCfg;
    }
    for (const k of [
      "thenSteps",
      "elseSteps",
      "trySteps",
      "catchSteps",
      "loopBody",
      "cacheMissSteps",
      "switchDefault",
    ] as const) {
      if (Array.isArray(step[k])) {
        step[k] = (step[k] as unknown[]).map(stripStep);
      }
    }
    return step;
  };
  return {
    ...data,
    ...(Array.isArray(data.pipelineSteps)
      ? { pipelineSteps: data.pipelineSteps.map(stripStep) }
      : {}),
  };
}
