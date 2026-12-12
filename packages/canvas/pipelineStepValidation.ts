import type {
  BindingCheckItem,
  BindingCheckSource,
  ConditionExpr,
  Endpoint,
  EndpointLike,
  EntityColumn,
  KafkaTopic,
  PipelineStepDraft,
  StepBinding,
} from "./types";
import { toVarName } from "./naming";
import {
  extractEndpointPathParams,
  extractEndpointQueryParams,
} from "./utils";
import {
  extractEmailTemplateVariables,
  validateEmailAddressInput,
} from "./constants/email";
import { getPaymentsActionDefinition } from "./constants/payments";

export interface ValidationNodeLike {
  id: string;
  type?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
}

export type ValidationEndpointLike = Endpoint | EndpointLike | {
  id?: string;
  nodeId?: string;
  name?: string;
  type?: string;
  variant?: string;
  requireAuth?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  headers?: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pathParams?: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  queryParams?: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  requestBody?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payloadSchema?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pipelineSteps?: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  steps?: any[];
};

export type ValidationStepLike = PipelineStepDraft | {
  id?: string;
  name?: string;
  type: string;
  enabled?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
};

function parseSchemaJsonObject(rawJson?: string): unknown {
  if (!rawJson || !rawJson.trim()) return null;
  try {
    return JSON.parse(rawJson);
  } catch {
    try {
      const normalized = rawJson
        .replace(/\/\*[\s\S]*?\*\/|([^:]|^)\/\/.*$/gm, "$1")
        .replace(/`([\s\S]*?)`/g, (_, content: string) => {
          const escaped = content
            .replace(/\\/g, "\\\\")
            .replace(/"/g, '\\"')
            .replace(/\r?\n/g, "\\n");
          return `"${escaped}"`;
        })
        .replace(/'((?:\\.|[^'])*)'/g, (_, content: string) => {
          const escaped = content.replace(/"/g, '\\"');
          return `"${escaped}"`;
        })
        .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$-]*)\s*:/g, '$1"$2":')
        .replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(normalized);
    } catch {
      return null;
    }
  }
}

/**
 * Validates if an argument binding has a properly configured, non-empty source.
 */
export function isBindingSourceConfigured(
  binding: BindingCheckItem | StepBinding | undefined,
): boolean {
  if (!binding || !binding.source || !binding.source.kind) return false;
  const source = binding.source;
  const isWholeObjectArg =
    !binding.argName ||
    binding.argName.toLowerCase() === "payload" ||
    binding.argName.toLowerCase() === "data" ||
    binding.argName.toLowerCase() === "body" ||
    binding.argName.toLowerCase() === "_spread";

  if (source.kind === "inline") {
    if ("value" in source) {
      if (source.value === undefined || source.value === null) return false;
      if (typeof source.value === "string" && source.value.trim().length === 0) return false;
      return true;
    }
    return false;
  }

  if (source.kind === "step_output") {
    if ("stepId" in source) {
      if (!source.stepId?.trim()) return false;
      if (isWholeObjectArg) return true;
      return Boolean(source.field !== undefined && String(source.field).trim().length > 0);
    }
    return false;
  }

  if (source.kind === "req_body" || source.kind === "auth") {
    // If binding whole object arg (e.g. payload, body, data, auth, user), field can be empty. Otherwise field must be specified.
    if (isWholeObjectArg) return true;
    return Boolean(source.field !== undefined && String(source.field).trim().length > 0);
  }

  if ("field" in source) {
    return Boolean(source.field !== undefined && String(source.field).trim().length > 0);
  }

  return false;
}

/**
 * Recursively collects all nested steps within control flow blocks.
 */
export function collectNestedSteps<T extends ValidationStepLike>(step: T): T[] {
  const nested: T[] = [];
  const sAny = step as PipelineStepDraft;

  if (sAny.thenSteps) {
    for (const s of sAny.thenSteps) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.elseSteps) {
    for (const s of sAny.elseSteps) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.trySteps) {
    for (const s of sAny.trySteps) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.catchSteps) {
    for (const s of sAny.catchSteps) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.switchCases) {
    for (const c of sAny.switchCases) {
      if (c.steps) {
        for (const s of c.steps) {
          nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
        }
      }
    }
  }
  if (sAny.switchDefault) {
    for (const s of sAny.switchDefault) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.parallelBranches) {
    for (const b of sAny.parallelBranches) {
      if (b.steps) {
        for (const s of b.steps) {
          nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
        }
      }
    }
  }
  if (sAny.loopBody) {
    for (const s of sAny.loopBody) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }
  if (sAny.cacheMissSteps) {
    for (const s of sAny.cacheMissSteps) {
      nested.push(s as unknown as T, ...collectNestedSteps(s as unknown as T));
    }
  }

  return nested;
}

/**
 * Flattens all pipeline steps recursively including control flow branches.
 */
export function flattenAllPipelineSteps<T extends ValidationStepLike>(steps: T[]): T[] {
  const result: T[] = [];
  for (const step of steps) {
    result.push(step, ...collectNestedSteps(step));
  }
  return result;
}

// ─── Step-Specific Input Validators ──────────────────────────────────────────

function isTransformerStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  if (!step.functionRef?.name && !step.transformerNodeId) return true;

  // Resolve input schema from graph nodes (live canvas truth) or fallback to step
  const tNode = allNodes.find(
    (n) =>
      (n.type === "transformer" || n.type === "transformer_ref") &&
      (n.id === step.transformerNodeId ||
        n.id === step.functionRef?.name ||
        n.data?.functionName === step.functionRef?.name ||
        n.data?.label === step.functionRef?.name ||
        (step.functionRef?.name && (
          toVarName(n.data?.functionName || "") === toVarName(step.functionRef.name) ||
          toVarName(n.data?.label || "") === toVarName(step.functionRef.name)
        ))),
  );

  let inputSchema:
    | Array<{ name: string; type?: string; required?: boolean }>
    | undefined = tNode?.data?.inputSchema;
  if (tNode?.type === "transformer_ref" && tNode.data?.transformerRef) {
    const master = allNodes.find(
      (m) =>
        m.type === "transformer" &&
        (m.id === tNode.data?.transformerRef ||
          m.data?.functionName === tNode.data?.transformerRef ||
          m.data?.label === tNode.data?.transformerRef ||
          (tNode.data?.transformerRef && (
            toVarName(m.data?.functionName || "") === toVarName(tNode.data.transformerRef) ||
            toVarName(m.data?.label || "") === toVarName(tNode.data.transformerRef)
          ))),
    );
    if (master) {
      inputSchema = master.data?.inputSchema;
    }
  }

  // Fallback to step.functionRef if node was not found
  if (inputSchema === undefined) {
    inputSchema = step.functionRef?.inputSchema;
  }

  // If input schema has fields
  if (Array.isArray(inputSchema) && inputSchema.length > 0) {
    const validSchemaFields = inputSchema.filter(
      (f) => Boolean(f && f.name && f.name.trim().length > 0),
    );
    const requiredFields = validSchemaFields.filter(
      (f) => f.required !== false,
    );
    const fieldsToCheck =
      requiredFields.length > 0 ? requiredFields : validSchemaFields;

    if (fieldsToCheck.length > 0) {
      if (bindings.length === 0) return true;

      for (const field of fieldsToCheck) {
        const binding = bindings.find(
          (b) =>
            (b.argName || "").trim().toLowerCase() ===
            field.name.trim().toLowerCase(),
        );
        if (!binding || !isBindingSourceConfigured(binding)) {
          return true;
        }
      }
    }
    return false;
  }

  // If input schema is not configured or empty: zero inputs required func()
  return false;
}

function isDbOperationStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const tableId = step.tableNodeId || step.databaseId;
  if (!tableId) return true;

  let tableNode = allNodes.find(
    (n) =>
      (n.type === "entity" || n.type === "db_ref") &&
      (n.id === tableId || n.data?.tableRef === tableId),
  );
  if (tableNode?.type === "db_ref" && tableNode.data?.tableRef) {
    const master = allNodes.find((n) => n.id === tableNode!.data!.tableRef);
    if (master) tableNode = master;
  }

  const columns: EntityColumn[] = tableNode?.data?.columns || [];
  const pkCol = columns.find((c) => c.isPrimaryKey) || columns[0];
  const op = (step.operationId || step.functionRef?.name || "").toLowerCase();
  if (!op) return true;

  // 1. Pure findAll operations (without index/by) have no required input arguments
  if (op.includes("findall") && !op.includes("by")) {
    return false;
  }

  // Any non-optional binding that is present must be properly configured (non-empty source/field)
  if (
    bindings.some((b) => {
      const isOptionalPagination =
        b.argName?.toLowerCase() === "limit" || b.argName?.toLowerCase() === "offset";
      if (isOptionalPagination) return false;
      return !isBindingSourceConfigured(b);
    })
  ) {
    return true;
  }

  // 2. create / insert: requires not-null non-timestamp columns (or writable cols if none)
  if (op.includes("create") || op.includes("insert")) {
    const isAutoTimestampCol = (name?: string) => {
      const compact = (name || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      return compact === "createdat" || compact === "updatedat";
    };
    const requiredCols = columns.filter(
      (c) =>
        c.isNotNull &&
        !c.isPrimaryKey &&
        Boolean(c.name && c.name.trim()) &&
        !isAutoTimestampCol(c.name),
    );
    if (requiredCols.length > 0) {
      for (const col of requiredCols) {
        const binding = bindings.find(
          (b) =>
            (b.argName || "").trim().toLowerCase() ===
              col.name.trim().toLowerCase() ||
            (b.argName || "").trim().toLowerCase() ===
              toVarName(col.name).toLowerCase(),
        );
        if (!binding || !isBindingSourceConfigured(binding)) {
          return true;
        }
      }
      return false;
    }
    const writableCols = columns.filter(
      (c) =>
        !c.isPrimaryKey &&
        Boolean(c.name && c.name.trim()) &&
        !isAutoTimestampCol(c.name),
    );
    if (writableCols.length > 0 && bindings.length === 0) {
      return true;
    }
    return false;
  }

  // 3. update: requires primary key
  if (op.includes("update")) {
    const pkName = pkCol?.name || "id";
    const pkBinding = bindings.find(
      (b) =>
        (b.argName || "").trim().toLowerCase() ===
          pkName.trim().toLowerCase() ||
        (b.argName || "").trim().toLowerCase() ===
          toVarName(pkName).toLowerCase() ||
        (b.argName || "").trim().toLowerCase() === "id",
    );
    if (!pkBinding || !isBindingSourceConfigured(pkBinding)) {
      return true;
    }
    return false;
  }

  // 4. byid / findone / delete: requires primary key
  if (
    op.includes("byid") ||
    op.includes("findone") ||
    op.includes("delete")
  ) {
    const pkName = pkCol?.name || "id";
    const pkBinding = bindings.find(
      (b) =>
        (b.argName || "").trim().toLowerCase() ===
          pkName.trim().toLowerCase() ||
        (b.argName || "").trim().toLowerCase() ===
          toVarName(pkName).toLowerCase() ||
        (b.argName || "").trim().toLowerCase() === "id",
    );
    if (!pkBinding || !isBindingSourceConfigured(pkBinding)) {
      return true;
    }
    return false;
  }

  // 5. Check if tableNode has custom dbOperations with parameter definitions
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const customOps: any[] = tableNode?.data?.dbOperations || [];
  const matchedOp = customOps.find(
    (o) =>
      o.id === step.operationId ||
      o.name?.toLowerCase() === op ||
      (step.functionRef?.name && o.name === step.functionRef.name),
  );
  if (matchedOp) {
    if (matchedOp.kind === "findAll") return false;
    const requiredParams = (matchedOp.params || []).filter(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (p: any) => p && p.name && p.required !== false,
    );
    if (requiredParams.length > 0) {
      for (const p of requiredParams) {
        const binding = bindings.find(
          (b) => (b.argName || "").trim().toLowerCase() === p.name.trim().toLowerCase(),
        );
        if (!binding || !isBindingSourceConfigured(binding)) {
          return true;
        }
      }
      return false;
    }
    if ((matchedOp.params || []).length === 0 && bindings.length === 0) {
      return false;
    }
  }

  return false;
}

function isRedisOperationStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  const fn = (step.functionRef?.name || step.operationId || "").toLowerCase();
  if (!fn) return true;

  if (bindings.some((b) => !isBindingSourceConfigured(b))) {
    return true;
  }

  let requiredArgNames: string[] = ["key"];
  if (
    fn.includes("ping") ||
    fn.includes("dbsize") ||
    fn.includes("flushdb") ||
    fn.includes("time") ||
    fn.includes("info")
  ) {
    requiredArgNames = [];
  } else if (fn.includes("setex")) {
    requiredArgNames = ["key", "seconds", "value"];
  } else if (fn.includes("hset")) {
    requiredArgNames = ["key", "field", "value"];
  } else if (fn.includes("hget") || fn.includes("hdel")) {
    requiredArgNames = ["key", "field"];
  } else if (
    fn.includes("set") ||
    fn.includes("lpush") ||
    fn.includes("rpush")
  ) {
    requiredArgNames = ["key", "value"];
  } else if (fn.includes("publish")) {
    requiredArgNames = ["channel", "message"];
  } else if (fn.includes("xadd")) {
    requiredArgNames = ["stream", "fields"];
  } else if (fn.includes("expire")) {
    requiredArgNames = ["key", "seconds"];
  }

  for (const argName of requiredArgNames) {
    const binding = bindings.find(
      (b) => (b.argName || "").trim().toLowerCase() === argName.toLowerCase(),
    );
    if (!binding || !isBindingSourceConfigured(binding)) {
      return true;
    }
  }

  // Validate cache miss fallback DB bindings if enabled
  if (step.cacheMiss?.enabled && step.cacheMiss.action === "fallback_db") {
    const dbBindings = step.cacheMiss.inputBindings || [];
    if (dbBindings.length === 0) return true;
    if (dbBindings.some((b) => !isBindingSourceConfigured(b))) return true;
  }

  return false;
}

function isKafkaPublishStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const fnName = step.functionRef?.name || step.operationId || "";
  if (!fnName && !step.brokerNodeId && !step.messagingResourceId) return true;

  const isGeneric =
    fnName === "publishKafkaEvent" || (!fnName && !step.messagingResourceId);

  const brokerNodes = allNodes.filter(
    (n) =>
      n.type === "kafka" ||
      n.type === "eventstream" ||
      (n.type === "queue" &&
        n.data?.implementation?.toLowerCase() === "kafka"),
  );

  let targetTopic: KafkaTopic | undefined;
  for (const b of brokerNodes) {
    const topics: KafkaTopic[] = b.data?.topics || [];
    const match = topics.find(
      (t) =>
        t.id === step.messagingResourceId ||
        t.name === step.messagingResourceId ||
        t.id === step.operationId ||
        t.name === step.operationId ||
        (fnName &&
          (fnName.toLowerCase().includes(t.name?.toLowerCase()) ||
            fnName.toLowerCase() === `publish${t.name?.toLowerCase()}`)),
    );
    if (match) {
      targetTopic = match;
      break;
    }
  }

  const payloadSchema = targetTopic?.payloadSchema;
  if (
    payloadSchema &&
    Array.isArray(payloadSchema.fields) &&
    payloadSchema.fields.length > 0
  ) {
    const requiredFields = payloadSchema.fields.filter(
      (f) => f.required !== false && Boolean(f.name && f.name.trim()),
    );
    const fieldsToCheck =
      requiredFields.length > 0 ? requiredFields : payloadSchema.fields;

    for (const field of fieldsToCheck) {
      if (!field.name) continue;
      const binding = bindings.find(
        (b) =>
          (b.argName || "").trim().toLowerCase() ===
          field.name.trim().toLowerCase(),
      );
      if (!binding || !isBindingSourceConfigured(binding)) {
        return true;
      }
    }
    return false;
  }

  if (isGeneric) {
    const topicBinding = bindings.find(
      (b) => (b.argName || "").trim().toLowerCase() === "topic",
    );
    const payloadBinding = bindings.find(
      (b) =>
        (b.argName || "").trim().toLowerCase() === "payload" ||
        (b.argName || "").trim().toLowerCase() === "message",
    );
    if (!topicBinding || !isBindingSourceConfigured(topicBinding)) return true;
    if (!payloadBinding || !isBindingSourceConfigured(payloadBinding))
      return true;
    return false;
  }

  const payloadBinding = bindings.find(
    (b) =>
      (b.argName || "").trim().toLowerCase() === "payload" ||
      (b.argName || "").trim().toLowerCase() === "message" ||
      bindings.length > 0,
  );
  if (!payloadBinding || !isBindingSourceConfigured(payloadBinding)) {
    return true;
  }
  return false;
}

function isServiceCallStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const targetNodeId = step.externalNodeId || step.databaseId;
  if (!targetNodeId) return true;
  const targetService = allNodes.find((n) => n.id === targetNodeId);
  if (!targetService) return true;

  const targetEpId =
    step.externalEndpointId || step.tableNodeId || step.operationId;
  const targetEndpoints: Endpoint[] = targetService.data?.endpoints || [];
  const targetEp = targetEndpoints.find(
    (ep) => ep.id === targetEpId || ep.name === targetEpId,
  );

  if (targetEp?.pathParams && targetEp.pathParams.length > 0) {
    for (const param of targetEp.pathParams) {
      if (!param.name?.trim()) continue;
      const binding = bindings.find(
        (b) =>
          (b.argName || "").trim().toLowerCase() ===
          param.name.trim().toLowerCase(),
      );
      if (!binding || !isBindingSourceConfigured(binding)) {
        return true;
      }
    }
  }
  return false;
}

function isExternalCallStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const targetNodeId = step.externalNodeId || step.databaseId;
  if (!targetNodeId) return true;
  const targetNode = allNodes.find((n) => n.id === targetNodeId);
  if (!targetNode?.data?.baseUrl?.trim()) {
    return true;
  }

  const targetEpId =
    step.externalEndpointId || step.tableNodeId || step.operationId;
  const targetEndpoints: Endpoint[] = targetNode.data?.endpoints || [];
  const targetEp = targetEndpoints.find(
    (ep) => ep.id === targetEpId || ep.name === targetEpId,
  );

  if (targetEp?.pathParams && targetEp.pathParams.length > 0) {
    for (const param of targetEp.pathParams) {
      if (!param.name?.trim()) continue;
      const binding = bindings.find(
        (b) =>
          (b.argName || "").trim().toLowerCase() ===
          param.name.trim().toLowerCase(),
      );
      if (!binding || !isBindingSourceConfigured(binding)) {
        return true;
      }
    }
  }
  return false;
}

function isLangGraphStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getLangGraphStepValidationIssues(step, allNodes, endpoint).length > 0;
}

const PAYLOAD_OPTIONAL_WS_ACTIONS = new Set([
  "connect",
  "close",
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
  "fetchSockets",
  "disconnect",
  "disconnectSockets",
]);

function isWebSocketStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const sio = step.clientDeliverySocketIo;
  const action = sio?.action || "emit";

  const hasWsNodesOnCanvas = allNodes.some((n) => n.type === "websocket");
  if (hasWsNodesOnCanvas && !step.websocketNodeId) {
    // Allow steps that explicitly target a page/server directly for backward compatibility
    const hasLegacyTarget = Boolean(
      step.clientDeliveryTargetPageId ||
        step.clientDeliveryPageRefNodeId ||
        step.clientDeliveryTargetServerId ||
        (step.clientDeliveryTargetMappings || []).some((m) =>
          Boolean(m.targetPageId || m.pageRefNodeId || m.targetServerId),
        ),
    );
    if (!hasLegacyTarget) {
      return true;
    }
  }

  if (PAYLOAD_OPTIONAL_WS_ACTIONS.has(action)) {
    return false;
  }

  const socketPayloadBindings = sio
    ? [
        ...Object.values(sio.eventPayloads || {}).flat(),
        ...Object.values(sio.roomPayloads || {}).flat(),
      ]
    : [];
  const hasConfiguredSocketPayloads =
    socketPayloadBindings.length > 0 &&
    socketPayloadBindings.every((b) => isBindingSourceConfigured(b));

  if (!step.clientDeliveryPayloadMapping?.trim() && !hasConfiguredSocketPayloads) {
    const payloadBinding = bindings.find(
      (b) =>
        (b.argName || "").trim().toLowerCase() === "payload" ||
        (b.argName || "").trim().toLowerCase() === "message" ||
        (b.argName || "").trim().toLowerCase() === "data",
    );
    if (payloadBinding) {
      if (!isBindingSourceConfigured(payloadBinding)) {
        return true;
      }
    } else if (bindings.length === 0) {
      return true;
    }
  }

  if (
    bindings.some((b) => !isBindingSourceConfigured(b)) ||
    socketPayloadBindings.some((b) => !isBindingSourceConfigured(b))
  ) {
    return true;
  }
  return false;
}

function getWebSocketStepValidationIssues(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): string[] {
  const issues = [...getStepEndpointSourceIssues(step, endpoint)];
  const hasWsNodesOnCanvas = allNodes.some((n) => n.type === "websocket");
  if (
    hasWsNodesOnCanvas &&
    step.websocketNodeId &&
    !allNodes.some((n) => n.id === step.websocketNodeId && n.type === "websocket")
  ) {
    issues.push("Referenced WebSocket node no longer exists on canvas.");
  }
  return issues;
}

/**
 * Returns human-readable validation errors for a `websocket_emit` pipeline step
 * (missing WebSocket node/emitter, missing required payload fields, empty/duplicate
 * bindings, or references to undeclared endpoint fields).
 */
export function getWebSocketEmitStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetWsId = s.websocketNodeId || s.databaseId;
  if (!targetWsId) {
    issues.push("Target WebSocket node is required.");
    return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
  }

  const wsNode =
    allNodes.length > 0
      ? allNodes.find((n) => n.id === targetWsId && n.type === "websocket")
      : undefined;

  if (allNodes.length > 0 && !wsNode) {
    issues.push("Referenced WebSocket node no longer exists on canvas.");
    return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const emitters: any[] = [
    ...(wsNode?.data?.emitters || []),
    ...(wsNode?.data?.clientEmitters || []),
  ];
  const matchedEmitter = s.websocketResourceId
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      emitters.find((e: any) => e.id === s.websocketResourceId)
    : undefined;

  if (!s.websocketResourceId) {
    issues.push("Target WebSocket emitter is required.");
  } else if (wsNode && !matchedEmitter) {
    issues.push("Selected WebSocket emitter no longer exists on the WebSocket node.");
  }

  const argCounts = new Map<string, number>();
  for (const b of bindings) {
    const norm = (b.argName || "").trim().toLowerCase();
    if (!norm) continue;
    argCounts.set(norm, (argCounts.get(norm) || 0) + 1);
  }
  for (const [normArg, count] of argCounts.entries()) {
    if (count > 1) {
      issues.push(`Duplicate payload field binding for "${normArg}".`);
    }
  }

  for (const b of bindings) {
    if (!b.argName?.trim()) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${b.argName}".`);
    }
  }

  if (matchedEmitter) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const requiredFields = (matchedEmitter.payloadSchema?.fields || []).filter(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (f: any) => Boolean(f?.name?.trim()) && f.required !== false,
    );
    for (const field of requiredFields) {
      const bound = bindings.find(
        (b) => b.argName?.trim().toLowerCase() === field.name.trim().toLowerCase(),
      );
      if (!bound || !isBindingSourceConfigured(bound)) {
        issues.push(`Required emitter field "${field.name.trim()}" is not configured.`);
      }
    }
  }

  return [...issues, ...getStepEndpointSourceIssues(s, endpoint)];
}

function isWebSocketEmitStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getWebSocketEmitStepValidationIssues(step, allNodes, endpoint).length > 0;
}

function isPushToClientStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  if (step.clientDeliveryProtocol === "API_PUSH") {
    if (!step.clientDeliveryWebhookUrl?.trim() && !step.clientDeliveryTargetServerId) {
      return true;
    }
  } else {
    const hasMappingTarget = (step.clientDeliveryTargetMappings || []).some(
      (m) => Boolean(m.targetPageId || m.pageRefNodeId || m.targetServerId),
    );
    if (
      !step.clientDeliveryTargetPageId &&
      !step.clientDeliveryPageRefNodeId &&
      !step.clientDeliveryTargetServerId &&
      !hasMappingTarget
    ) {
      return true;
    }
  }
  const socketPayloadBindings =
    step.clientDeliveryProtocol === "WEBSOCKET" && step.clientDeliverySocketIo
      ? [
          ...Object.values(step.clientDeliverySocketIo.eventPayloads || {}).flat(),
          ...Object.values(step.clientDeliverySocketIo.roomPayloads || {}).flat(),
        ]
      : [];
  const hasConfiguredSocketPayloads =
    socketPayloadBindings.length > 0 &&
    socketPayloadBindings.every((b) => isBindingSourceConfigured(b));

  if (!step.clientDeliveryPayloadMapping?.trim() && !hasConfiguredSocketPayloads) {
    const payloadBinding = bindings.find(
      (b) =>
        (b.argName || "").trim().toLowerCase() === "payload" ||
        (b.argName || "").trim().toLowerCase() === "message" ||
        (b.argName || "").trim().toLowerCase() === "data",
    );
    if (payloadBinding) {
      if (!isBindingSourceConfigured(payloadBinding)) {
        return true;
      }
    } else {
      if (bindings.length === 0) {
        return true;
      }
    }
  }
  if (
    bindings.some((b) => !isBindingSourceConfigured(b)) ||
    socketPayloadBindings.some((b) => !isBindingSourceConfigured(b))
  ) {
    return true;
  }
  return false;
}

function isHttpEndpointTarget(endpoint?: ValidationEndpointLike): endpoint is Endpoint {
  if (!endpoint) return false;
  if ("variant" in endpoint && (endpoint as { variant?: string }).variant === "consume") {
    return false;
  }
  return true;
}

/**
 * Returns true when `endpoint` represents an actual HTTP endpoint contract
 * (as opposed to a minimal `EndpointLike` stub with only `id`/`pipelineSteps`).
 */
export function hasHttpEndpointContract(
  endpoint?: ValidationEndpointLike,
): endpoint is Endpoint {
  if (!isHttpEndpointTarget(endpoint)) return false;
  const ep = endpoint as Partial<Endpoint>;
  return (
    ep.name !== undefined ||
    ep.type !== undefined ||
    ep.requestBody !== undefined ||
    ep.pathParams !== undefined ||
    ep.queryParams !== undefined ||
    ep.headers !== undefined
  );
}

/**
 * Parses an explicit step accessor string (e.g. `body.thread_id`, `params.threadId`,
 * `query.limit`, `headers.x-thread-id`) into a `BindingCheckSource` for endpoint
 * validation. Bare identifiers without an explicit prefix (like prior-step variable
 * names `conv.id`) return `null` so they are not misclassified as `req_body`.
 */
export function parseStepAccessorToSource(
  accessor: string | undefined,
): BindingCheckSource | null {
  const trimmed = (accessor || "").trim();
  if (!trimmed) return null;

  if (trimmed === "auth" || trimmed.startsWith("auth.")) {
    return { kind: "auth", field: trimmed === "auth" ? "" : trimmed.slice(5) };
  }
  if (trimmed === "body" || trimmed.startsWith("body.")) {
    return { kind: "req_body", field: trimmed === "body" ? "" : trimmed.slice(5) };
  }
  if (trimmed === "event" || trimmed.startsWith("event.")) {
    return { kind: "req_body", field: trimmed === "event" ? "" : trimmed.slice(6) };
  }
  if (trimmed === "params" || trimmed.startsWith("params.")) {
    return { kind: "req_params", field: trimmed === "params" ? "" : trimmed.slice(7) };
  }
  if (trimmed === "query" || trimmed.startsWith("query.")) {
    return { kind: "req_query", field: trimmed === "query" ? "" : trimmed.slice(6) };
  }
  if (trimmed === "headers" || trimmed.startsWith("headers.")) {
    return { kind: "req_headers", field: trimmed === "headers" ? "" : trimmed.slice(8) };
  }
  const headerMatch = trimmed.match(/^(?:req\.)?headers\[['"]([^'"]+)['"]\]$/);
  if (headerMatch) {
    return { kind: "req_headers", field: headerMatch[1] };
  }
  if (
    trimmed === "env" ||
    trimmed === "process.env" ||
    trimmed.startsWith("env.") ||
    trimmed.startsWith("process.env.")
  ) {
    const field = trimmed.startsWith("process.env.")
      ? trimmed.slice(12)
      : trimmed.startsWith("env.")
        ? trimmed.slice(4)
        : "";
    return { kind: "env", field };
  }
  if (
    trimmed.startsWith("`") ||
    trimmed.startsWith('"') ||
    trimmed.startsWith("'") ||
    trimmed.includes("${") ||
    trimmed.startsWith("inline:")
  ) {
    const val = trimmed.startsWith("inline:") ? trimmed.slice(7).trim() : trimmed;
    return { kind: "inline", value: val };
  }

  return null;
}

/**
 * Checks whether a header field name is declared on an HTTP endpoint
 * (case-insensitive match against `endpoint.headers`, or implicit `Authorization`
 * when `endpoint.requireAuth === true`).
 */
export function hasDeclaredEndpointHeader(
  endpoint: ValidationEndpointLike,
  fieldName: string,
): boolean {
  const normalized = fieldName.trim().toLowerCase();
  if (!normalized) return true;
  const ep = endpoint as Endpoint;
  if (ep.requireAuth === true && normalized === "authorization") {
    return true;
  }
  const headers = Array.isArray(ep.headers) ? ep.headers : [];
  return headers.some((h) => {
    const nameMatch = (h.name || "").trim().toLowerCase() === normalized;
    const keyMatch = (h.key || "").trim().toLowerCase() === normalized;
    return nameMatch || keyMatch;
  });
}

function collectSourcesFromConditionExpr(
  expr: ConditionExpr | undefined,
  out: BindingCheckSource[],
): void {
  if (!expr) return;
  if ("left" in expr) {
    if (expr.left) out.push(expr.left);
    if (expr.right) out.push(expr.right);
  } else if ("and" in expr && Array.isArray(expr.and)) {
    expr.and.forEach((child) => collectSourcesFromConditionExpr(child, out));
  } else if ("or" in expr && Array.isArray(expr.or)) {
    expr.or.forEach((child) => collectSourcesFromConditionExpr(child, out));
  } else if ("not" in expr && expr.not) {
    collectSourcesFromConditionExpr(expr.not, out);
  }
}

function collectStepBindingSources(step: PipelineStepDraft): BindingCheckSource[] {
  const sources: BindingCheckSource[] = [];
  if (Array.isArray(step.inputBindings)) {
    for (const b of step.inputBindings) {
      if (b?.source) sources.push(b.source);
    }
  }
  if (step.variableSource) sources.push(step.variableSource);
  if (step.switchSource) sources.push(step.switchSource);
  if (step.loopSource) sources.push(step.loopSource);
  if (step.conditionExpr) collectSourcesFromConditionExpr(step.conditionExpr, sources);
  if (step.runIf) collectSourcesFromConditionExpr(step.runIf, sources);
  if (step.loopConditionExpr) collectSourcesFromConditionExpr(step.loopConditionExpr, sources);
  if (Array.isArray(step.cacheMiss?.inputBindings)) {
    for (const b of step.cacheMiss.inputBindings) {
      if (b?.source) sources.push(b.source);
    }
  }
  return sources;
}

/**
 * Returns true if any enabled pipeline step (including nested control-flow steps)
 * is an `auth_verify` step.
 */
export function hasEnabledAuthVerifyStep(
  steps: ValidationStepLike[] | undefined,
): boolean {
  if (!Array.isArray(steps) || steps.length === 0) return false;
  return flattenAllPipelineSteps(steps).some(
    (step) => step.enabled !== false && step.type === "auth_verify",
  );
}

/**
 * Returns true if any enabled pipeline step (including nested control-flow steps)
 * references the given `req_headers` field name (case-insensitive).
 */
export function endpointReferencesHeader(
  steps: ValidationStepLike[] | undefined,
  headerName: string,
): boolean {
  if (!Array.isArray(steps) || steps.length === 0) return false;
  const target = headerName.trim().toLowerCase();
  if (!target) return false;

  for (const step of flattenAllPipelineSteps(steps)) {
    if (step.enabled === false) continue;
    for (const src of collectStepBindingSources(step as PipelineStepDraft)) {
      if (src.kind === "req_headers" && (src.field || "").trim().toLowerCase() === target) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns any `req_headers` field names referenced by a step that are missing
 * from the HTTP endpoint's declared `headers`.
 */
export function getMissingEndpointHeaderFields(
  step: ValidationStepLike,
  endpoint?: ValidationEndpointLike,
): string[] {
  if (!isHttpEndpointTarget(endpoint)) return [];
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const src of collectStepBindingSources(step as PipelineStepDraft)) {
    if (src.kind === "req_headers" && src.field && src.field.trim().length > 0) {
      const trimmed = src.field.trim();
      const lower = trimmed.toLowerCase();
      if (!hasDeclaredEndpointHeader(endpoint, trimmed) && !seen.has(lower)) {
        seen.add(lower);
        missing.push(trimmed);
      }
    }
  }
  return missing;
}

function isAuthVerifyStepUnconfigured(step: PipelineStepDraft): boolean {
  const bindings = step.inputBindings || [];
  const tokenBinding =
    bindings.find(
      (b) =>
        b.argName === "token" ||
        b.argName === "authToken" ||
        b.argName === "authorization",
    ) || bindings[0];
  if (!tokenBinding || !isBindingSourceConfigured(tokenBinding)) {
    return true;
  }
  return false;
}

function isStorageOperationStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  if (!step.storageNodeId && !step.brokerNodeId) return true;
  if (!step.bucketId) return true;
  if (bindings.some((b) => !isBindingSourceConfigured(b))) {
    return true;
  }
  return false;
}

interface DeclaredSchemaPath {
  path: string;
  isObjectContainer?: boolean;
}

function isObjectContainerType(typeName?: string): boolean {
  const norm = (typeName || "").trim().toLowerCase();
  return (
    norm === "object" ||
    norm === "json" ||
    norm === "jsonb" ||
    norm === "record" ||
    norm === "any" ||
    norm.startsWith("record<")
  );
}

function collectObjectPathsRecursive(
  obj: Record<string, unknown>,
  prefix: string,
  out: DeclaredSchemaPath[],
): void {
  for (const [key, val] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const isNestedObj =
      val !== null && typeof val === "object" && !Array.isArray(val);
    out.push({ path: fullPath, isObjectContainer: isNestedObj });
    if (isNestedObj) {
      collectObjectPathsRecursive(
        val as Record<string, unknown>,
        fullPath,
        out,
      );
    }
  }
}

function getDeclaredBodySchemaPaths(
  endpoint?: ValidationEndpointLike,
): DeclaredSchemaPath[] {
  if (!endpoint) return [];
  const schema = isHttpEndpointTarget(endpoint)
    ? endpoint.requestBody
    : (endpoint as { payloadSchema?: Endpoint["requestBody"] }).payloadSchema;
  if (!schema) return [];

  const paths: DeclaredSchemaPath[] = [];
  if (Array.isArray(schema.fields)) {
    for (const f of schema.fields) {
      if (f?.name?.trim()) {
        paths.push({
          path: f.name.trim(),
          isObjectContainer: isObjectContainerType(f.type),
        });
      }
    }
  }
  if (schema.rawJson) {
    const parsed = parseSchemaJsonObject(schema.rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      collectObjectPathsRecursive(parsed as Record<string, unknown>, "", paths);
    }
  }
  return paths;
}

function matchesDeclaredPath(
  field: string,
  declared: DeclaredSchemaPath[],
): boolean {
  const target = field.trim();
  if (!target) return true;
  return declared.some((entry) => {
    const p = entry.path;
    return (
      p === target ||
      (entry.isObjectContainer === true && target.startsWith(`${p}.`))
    );
  });
}

function getDeclaredPathParamNames(endpoint: Endpoint): string[] {
  const names = new Set<string>();
  if (Array.isArray(endpoint.pathParams)) {
    for (const p of endpoint.pathParams) {
      const trimmed = (p?.name || "").trim();
      if (trimmed) names.add(trimmed);
    }
  }
  for (const routeParam of extractEndpointPathParams(endpoint.name || "")) {
    const trimmed = routeParam.trim();
    if (trimmed) names.add(trimmed);
  }
  return Array.from(names);
}

function getDeclaredQueryParamNames(endpoint: Endpoint): string[] {
  const names = new Set<string>();
  if (Array.isArray(endpoint.queryParams)) {
    for (const q of endpoint.queryParams) {
      const trimmed = (q?.name || "").trim();
      if (trimmed) names.add(trimmed);
    }
  }
  for (const qp of extractEndpointQueryParams(endpoint.name || "")) {
    const trimmed = (qp?.name || "").trim();
    if (trimmed) names.add(trimmed);
  }
  return Array.from(names);
}

/**
 * Validates whether a `BindingCheckSource` referencing an endpoint contract
 * (`req_params`, `req_query`, `req_headers`, `req_body`) points to an existing
 * declared field on the endpoint. Returns a human-readable error or `null`.
 */
export function getEndpointSourceFieldError(
  src: BindingCheckSource | undefined,
  endpoint?: ValidationEndpointLike,
  options?: { allowWholeBody?: boolean },
): string | null {
  if (!endpoint || !src) return null;
  const field = "field" in src ? (src.field || "").trim() : "";

  if (src.kind === "req_params") {
    if (!hasHttpEndpointContract(endpoint)) return null;
    if (!field) {
      return "Path parameter name is missing.";
    }
    const params = getDeclaredPathParamNames(endpoint);
    if (!params.includes(field)) {
      return `Path parameter "${field}" does not exist on this endpoint.`;
    }
    return null;
  }

  if (src.kind === "req_query") {
    if (!hasHttpEndpointContract(endpoint)) return null;
    if (!field) {
      return "Query parameter name is missing.";
    }
    const queryParams = getDeclaredQueryParamNames(endpoint);
    if (!queryParams.includes(field)) {
      return `Query parameter "${field}" does not exist on this endpoint.`;
    }
    return null;
  }

  if (src.kind === "req_headers") {
    if (!hasHttpEndpointContract(endpoint)) return null;
    if (!field) {
      return "Header name is missing.";
    }
    if (!hasDeclaredEndpointHeader(endpoint, field)) {
      return `Header "${field}" is not declared on this endpoint.`;
    }
    return null;
  }

  if (src.kind === "req_body") {
    if (!field) {
      if (options?.allowWholeBody === false) {
        return "Request Body field is missing.";
      }
      return null;
    }
    const isHttp = isHttpEndpointTarget(endpoint);
    if (isHttp && !hasHttpEndpointContract(endpoint)) return null;
    const declaredBody = getDeclaredBodySchemaPaths(endpoint);
    const label = isHttp ? "Request Body" : "Event Payload";
    if (isHttp && declaredBody.length === 0) {
      return `${label} has no declared fields; "${field}" does not exist.`;
    }
    if (declaredBody.length > 0 && !matchesDeclaredPath(field, declaredBody)) {
      return `Field "${field}" is not declared in ${label}.`;
    }
    return null;
  }

  return null;
}

function getEmailBindingEndpointSourceError(
  binding: StepBinding,
  endpoint?: ValidationEndpointLike,
): string | null {
  if (!binding.source) return null;
  const field = "field" in binding.source ? (binding.source.field || "").trim() : "";
  if (!field) return null;
  return getEndpointSourceFieldError(binding.source, endpoint, { allowWholeBody: true });
}

const EMAIL_ENVELOPE_OVERRIDE_ARGS = new Set([
  "to",
  "cc",
  "bcc",
  "replyto",
  "from",
]);

/**
 * Returns human-readable validation errors for an `email_send` pipeline step
 * (missing Email node/template, missing required variables, empty/duplicate
 * bindings, or references to undeclared endpoint fields).
 */
export function getEmailSendStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetEmailId = s.emailNodeId || s.databaseId;
  const emailNode = targetEmailId
    ? allNodes.find((n) => n.id === targetEmailId && n.type === "email")
    : allNodes.find((n) => n.type === "email");

  if (!emailNode) {
    issues.push("Email Service node is missing or disconnected.");
    return issues;
  }

  const matchedTpl = s.emailTemplateId
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ? emailNode.data?.templates?.find((t: any) => t.id === s.emailTemplateId)
    : undefined;

  if (s.emailTemplateId && !matchedTpl) {
    issues.push("Selected email template no longer exists on the Email node.");
  }

  const argCounts = new Map<string, number>();
  for (const b of bindings) {
    const norm = (b.argName || "").trim().toLowerCase();
    if (!norm) continue;
    argCounts.set(norm, (argCounts.get(norm) || 0) + 1);
  }
  for (const [normArg, count] of argCounts.entries()) {
    if (count > 1) {
      issues.push(`Duplicate argument binding for "${normArg}".`);
    }
  }

  for (const b of bindings) {
    if (!b.argName?.trim()) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${b.argName}".`);
      continue;
    }
    const sourceErr = getEmailBindingEndpointSourceError(b, endpoint);
    if (sourceErr) {
      issues.push(`${b.argName}: ${sourceErr}`);
      continue;
    }
    if (b.source?.kind === "inline" && typeof b.source.value === "string") {
      const normArg = b.argName.trim().toLowerCase();
      if (
        normArg === "from" ||
        normArg === "fromemail" ||
        normArg === "to" ||
        normArg === "cc" ||
        normArg === "bcc" ||
        normArg === "replyto" ||
        normArg === "email"
      ) {
        const allowMultiple = normArg !== "from" && normArg !== "fromemail";
        const addrCheck = validateEmailAddressInput(b.source.value, {
          allowMultiple,
          allowTemplateVars: false,
        });
        if (!addrCheck.valid && addrCheck.error) {
          issues.push(`${b.argName}: ${addrCheck.error}`);
        }
      }
    }
  }

  if (matchedTpl) {
    const headerChecks: Array<{
      label: string;
      val: string | undefined;
      allowMultiple: boolean;
    }> = [
      { label: "Sender Email (From)", val: matchedTpl.from, allowMultiple: false },
      { label: "Send To (To)", val: matchedTpl.to, allowMultiple: true },
      { label: "CC", val: matchedTpl.cc, allowMultiple: true },
      { label: "BCC", val: matchedTpl.bcc, allowMultiple: true },
      { label: "Reply-To", val: matchedTpl.replyTo, allowMultiple: true },
    ];
    for (const hc of headerChecks) {
      const res = validateEmailAddressInput(hc.val, {
        allowMultiple: hc.allowMultiple,
        allowTemplateVars: true,
      });
      if (!res.valid && res.error) {
        issues.push(`Template "${matchedTpl.name}" ${hc.label}: ${res.error}`);
      }
    }

    const tplVars = extractEmailTemplateVariables(matchedTpl);
    const allowedNormArgs = new Set<string>(EMAIL_ENVELOPE_OVERRIDE_ARGS);
    if (s.emailMode === "reply") {
      allowedNormArgs.add("inreplyto");
    }
    for (const v of tplVars) {
      if (v.name?.trim()) {
        allowedNormArgs.add(v.name.trim().toLowerCase());
      }
      if (v.required !== false) {
        const binding = bindings.find(
          (b) =>
            (b.argName || "").trim().toLowerCase() ===
            v.name.trim().toLowerCase(),
        );
        if (!binding) {
          issues.push(`Missing required template variable "${v.name}".`);
        }
      }
    }

    if (!matchedTpl.to?.trim()) {
      const hasToBinding = bindings.some(
        (b) =>
          (b.argName || "").trim().toLowerCase() === "to" &&
          isBindingSourceConfigured(b),
      );
      if (!hasToBinding) {
        issues.push(
          `Template "${matchedTpl.name}" has no recipient ("to") configured.`,
        );
      }
    }

    for (const b of bindings) {
      const norm = (b.argName || "").trim().toLowerCase();
      if (norm && !allowedNormArgs.has(norm)) {
        issues.push(
          `"${b.argName}" is not an input variable of template "${matchedTpl.name}".`,
        );
      }
    }
  } else if (!s.emailTemplateId) {
    if (s.emailMode === "batch") {
      const hasEmails = bindings.some(
        (b) =>
          (b.argName || "").trim().toLowerCase() === "emails" &&
          isBindingSourceConfigured(b),
      );
      if (!hasEmails && bindings.length === 0) {
        issues.push('Batch email send requires an "emails" array mapping.');
      }
    } else {
      const hasTo = bindings.some(
        (b) =>
          (b.argName || "").trim().toLowerCase() === "to" &&
          isBindingSourceConfigured(b),
      );
      const hasSubject = bindings.some(
        (b) =>
          (b.argName || "").trim().toLowerCase() === "subject" &&
          isBindingSourceConfigured(b),
      );
      if (!hasTo) issues.push('Missing required "to" recipient mapping.');
      if (!hasSubject) issues.push('Missing required "subject" mapping.');
    }
  }

  return issues;
}

function isEmailSendStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): boolean {
  return getEmailSendStepValidationIssues(step, allNodes, endpoint).length > 0;
}

/**
 * Returns human-readable validation errors for a `payments_operation` pipeline step
 * (missing Payments node, invalid/missing action, missing required args, or empty/duplicate bindings).
 */
export function getPaymentsOperationStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const bindings = s.inputBindings || [];

  const targetPaymentsId = s.paymentsNodeId || s.databaseId;
  const paymentsNode = targetPaymentsId
    ? allNodes.find((n) => n.id === targetPaymentsId && n.type === "payments")
    : allNodes.find((n) => n.type === "payments");

  if (!paymentsNode) {
    issues.push("Payments (Creem) node is missing or disconnected.");
    return issues;
  }

  const actionName = s.paymentsAction || "create_checkout";
  const actionDef = getPaymentsActionDefinition(actionName);
  if (!actionDef) {
    issues.push(`Unsupported payments action "${actionName}".`);
    return issues;
  }

  const argCounts = new Map<string, number>();
  for (const b of bindings) {
    const norm = (b.argName || "").trim().toLowerCase();
    if (!norm) continue;
    argCounts.set(norm, (argCounts.get(norm) || 0) + 1);
  }
  for (const [normArg, count] of argCounts.entries()) {
    if (count > 1) {
      issues.push(`Duplicate argument binding for "${normArg}".`);
    }
  }

  const configuredByName = new Map<string, BindingCheckItem>();
  for (const b of bindings) {
    const name = (b.argName || "").trim();
    if (!name) continue;
    if (!isBindingSourceConfigured(b)) {
      issues.push(`Missing source mapping for "${name}".`);
      continue;
    }
    configuredByName.set(name, b);
  }

  for (const arg of actionDef.args) {
    if (arg.required && !configuredByName.has(arg.name)) {
      issues.push(`Missing required "${arg.name}" mapping for ${actionDef.label}.`);
    }
  }

  if (
    actionName === "get_customer" &&
    !configuredByName.has("customerId") &&
    !configuredByName.has("email")
  ) {
    issues.push('Get Customer requires either "customerId" or "email" mapping.');
  }

  if (
    actionName === "get_discount" &&
    !configuredByName.has("discountCode") &&
    !configuredByName.has("discountId")
  ) {
    issues.push('Get Discount requires either "discountCode" or "discountId" mapping.');
  }

  if (actionName === "create_discount") {
    const typeBinding = configuredByName.get("type");
    const inlineType =
      typeBinding?.source?.kind === "inline"
        ? String(typeBinding.source.value || "").toLowerCase()
        : undefined;
    if (inlineType === "percentage" && !configuredByName.has("percentage")) {
      issues.push('Percentage discount requires "percentage" mapping.');
    }
    if (inlineType === "fixed") {
      if (!configuredByName.has("amount")) {
        issues.push('Fixed discount requires "amount" mapping.');
      }
      if (!configuredByName.has("currency")) {
        issues.push('Fixed discount requires "currency" mapping.');
      }
    }
  }

  return issues;
}

function isPaymentsOperationStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
): boolean {
  return getPaymentsOperationStepValidationIssues(step, allNodes).length > 0;
}

function isWholeObjectBindingArg(argName?: string): boolean {
  const norm = (argName || "").trim().toLowerCase();
  return !norm || norm === "payload" || norm === "data" || norm === "body" || norm === "_spread";
}

/**
 * Returns human-readable validation errors for any endpoint source references
 * (`req_body`, `req_params`, `req_query`, `req_headers`) used in a step's
 * bindings, variable assignment, loop/switch inputs, or condition expressions.
 */
export function getStepEndpointSourceIssues(
  step: ValidationStepLike,
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false || !endpoint) return [];
  const issues: string[] = [];
  const seen = new Set<string>();
  const pushIssue = (msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      issues.push(msg);
    }
  };

  const checkBinding = (b: StepBinding | BindingCheckItem) => {
    if (!b?.source) return;
    const allowWholeBody = isWholeObjectBindingArg(b.argName);
    const err = getEndpointSourceFieldError(b.source, endpoint, { allowWholeBody });
    if (err) {
      pushIssue(b.argName?.trim() ? `${b.argName.trim()}: ${err}` : err);
    }
  };

  if (Array.isArray(s.inputBindings)) {
    for (const b of s.inputBindings) {
      checkBinding(b);
    }
  }
  if (Array.isArray(s.cacheMiss?.inputBindings)) {
    for (const b of s.cacheMiss.inputBindings) {
      checkBinding(b);
    }
  }

  if (s.variableSource) {
    const err = getEndpointSourceFieldError(s.variableSource, endpoint, { allowWholeBody: true });
    if (err) {
      pushIssue(s.outputVariable?.trim() ? `${s.outputVariable.trim()}: ${err}` : err);
    }
  }
  if (s.switchSource) {
    const err = getEndpointSourceFieldError(s.switchSource, endpoint, { allowWholeBody: false });
    if (err) pushIssue(err);
  }
  if (s.loopSource) {
    const err = getEndpointSourceFieldError(s.loopSource, endpoint, { allowWholeBody: true });
    if (err) pushIssue(err);
  }

  const exprSources: BindingCheckSource[] = [];
  if (s.conditionExpr) collectSourcesFromConditionExpr(s.conditionExpr, exprSources);
  if (s.runIf) collectSourcesFromConditionExpr(s.runIf, exprSources);
  if (s.loopConditionExpr) collectSourcesFromConditionExpr(s.loopConditionExpr, exprSources);
  for (const src of exprSources) {
    const err = getEndpointSourceFieldError(src, endpoint, { allowWholeBody: true });
    if (err) pushIssue(err);
  }

  return issues;
}

/**
 * Returns human-readable validation errors for a `langgraph_invoke` pipeline step
 * (missing agent node, missing/invalid `thread_id` mapping against endpoint contract,
 * missing/invalid message or state channel mappings, or unmapped required inputChannels).
 */
export function getLangGraphStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];
  const issues: string[] = [];
  const seen = new Set<string>();
  const pushIssue = (msg: string) => {
    if (!seen.has(msg)) {
      seen.add(msg);
      issues.push(msg);
    }
  };

  if (!s.langGraphTargetNodeId) {
    pushIssue("Target LangGraph agent is not selected.");
    return issues;
  }
  const targetNode = allNodes.find((n) => n.id === s.langGraphTargetNodeId);
  if (!targetNode) {
    pushIssue("Target LangGraph agent node is missing or deleted.");
    return issues;
  }

  const checkAccessor = (
    label: string,
    accessor: string | undefined,
    allowWholeBody = false,
  ) => {
    const trimmed = accessor?.trim();
    if (!trimmed) return;
    const src = parseStepAccessorToSource(trimmed);
    if (!src) return;
    const err = getEndpointSourceFieldError(src, endpoint, { allowWholeBody });
    if (err) {
      pushIssue(`${label}: ${err}`);
    }
  };

  // Check runIf guard source errors if any
  if (s.runIf) {
    const guardSources: BindingCheckSource[] = [];
    collectSourcesFromConditionExpr(s.runIf, guardSources);
    for (const src of guardSources) {
      const err = getEndpointSourceFieldError(src, endpoint, { allowWholeBody: true });
      if (err) pushIssue(err);
    }
  }

  // History mode: only requires target LangGraph node, valid threadId source, and optional pagination sources
  if (s.langGraphAction === "history") {
    const threadSrc = s.langGraphThreadIdSource?.trim();
    if (!threadSrc) {
      pushIssue("Session thread_id source is missing.");
    } else {
      checkAccessor("thread_id", threadSrc, false);
    }

    if (s.langGraphHistoryPaginationEnabled) {
      const limitSrc = s.langGraphHistoryLimitSource?.trim() || "query.limit";
      checkAccessor("limit", limitSrc, false);
      const beforeSrc = s.langGraphHistoryBeforeSource?.trim() || "query.before";
      checkAccessor("before", beforeSrc, false);
    }

    return issues;
  }

  // 1. Session Thread ID (Checkpointer Memory)
  const rawMemoryConfig = targetNode.data?.memoryConfig;
  const memoryConfig = rawMemoryConfig ?? { checkpointer: "memory", enabled: true };
  const hasMemory =
    !(rawMemoryConfig && rawMemoryConfig.enabled === false) &&
    Boolean(memoryConfig.checkpointer);
  const hasExplicitMemory = Boolean(
    rawMemoryConfig && rawMemoryConfig.enabled !== false && rawMemoryConfig.checkpointer,
  );
  const threadSrc = s.langGraphThreadIdSource?.trim();

  if (hasMemory) {
    if (!threadSrc) {
      if (hasHttpEndpointContract(endpoint) || hasExplicitMemory) {
        pushIssue("Session thread_id source is not configured.");
      }
    } else if (endpoint) {
      checkAccessor("thread_id", threadSrc, false);
    }
  } else if (threadSrc && endpoint) {
    checkAccessor("thread_id", threadSrc, false);
  }

  const inputBindings = s.inputBindings || [];
  const stateMapping = s.langGraphStateMapping || {};

  // 2. Conversation / Messages Channel Mapping
  if (s.langGraphMessagesConfig) {
    const msgCfg = s.langGraphMessagesConfig;
    if (msgCfg.mode === "bulk") {
      if (!msgCfg.bulkMessagesSource?.trim()) {
        pushIssue("Messages array source is not configured.");
      } else {
        checkAccessor("messages", msgCfg.bulkMessagesSource, true);
      }
    } else {
      if (!msgCfg.userMessageSource?.trim()) {
        pushIssue("User Message source is not configured.");
      } else {
        checkAccessor("User Message", msgCfg.userMessageSource, false);
      }
    }
    if (msgCfg.systemMessageSource?.trim()) {
      checkAccessor("System Prompt", msgCfg.systemMessageSource, false);
    }
    if (msgCfg.aiMessageSource?.trim()) {
      checkAccessor("AI Message", msgCfg.aiMessageSource, false);
    }
  } else if (
    hasHttpEndpointContract(endpoint) &&
    Object.keys(stateMapping).length === 0 &&
    inputBindings.length === 0
  ) {
    // When nothing is explicitly mapped, runtime falls back to body.messages ?? body.message
    const declaredBody = getDeclaredBodySchemaPaths(endpoint);
    const hasMessageField =
      matchesDeclaredPath("message", declaredBody) && declaredBody.length > 0;
    const hasMessagesField =
      matchesDeclaredPath("messages", declaredBody) && declaredBody.length > 0;
    if (!hasMessageField && !hasMessagesField) {
      pushIssue(
        declaredBody.length === 0
          ? 'User Message: Request Body has no declared fields; "message" does not exist.'
          : 'User Message: Field "message" is not declared in Request Body.',
      );
    }
  }

  // 3. Explicit inputBindings
  const validatedBindingKeys = new Set<string>();
  for (const b of inputBindings) {
    const argName = b.argName?.trim();
    if (!argName) continue;
    validatedBindingKeys.add(argName);
    if (!isBindingSourceConfigured(b)) {
      pushIssue(`Missing source mapping for "${argName}".`);
      continue;
    }
    if (endpoint && b.source) {
      const err = getEndpointSourceFieldError(b.source, endpoint, {
        allowWholeBody: isWholeObjectBindingArg(argName),
      });
      if (err) {
        pushIssue(`${argName}: ${err}`);
      }
    }
  }

  // 4. langGraphStateMapping entries
  for (const [key, rawAccessor] of Object.entries(stateMapping)) {
    if (key === "thread_id" || key === "threadId") continue;
    if (s.langGraphMessagesConfig && (key === "messages" || key === "message")) {
      continue;
    }
    if (validatedBindingKeys.has(key)) continue;
    if (!rawAccessor?.trim()) {
      pushIssue(`Missing source mapping for "${key}".`);
      continue;
    }
    checkAccessor(key, rawAccessor, true);
  }

  // 5. Required inputChannels declared by target agent
  const hasMessagesConfigured = Boolean(
    (s.langGraphMessagesConfig?.mode === "bulk"
      ? s.langGraphMessagesConfig.bulkMessagesSource?.trim()
      : s.langGraphMessagesConfig?.userMessageSource?.trim()) ||
    (stateMapping["messages"] !== undefined && stateMapping["messages"] !== "") ||
    (stateMapping["message"] !== undefined && stateMapping["message"] !== "") ||
    inputBindings.some(
      (b) =>
        (b.argName === "messages" || b.argName === "message") &&
        isBindingSourceConfigured(b),
    ),
  );

  const isChannelMapped = (req: { key?: string; stateChannelKey?: string }) => {
    const key = req.key || "";
    const stateKey = req.stateChannelKey;
    const lowerKey = key.toLowerCase();

    const isMessagesChannel =
      lowerKey === "messages" ||
      lowerKey === "message" ||
      (stateKey !== undefined &&
        stateKey
          .split(",")
          .map((item) => item.trim().toLowerCase())
          .includes("messages"));

    if (isMessagesChannel && hasMessagesConfigured) {
      return true;
    }

    const keysToCheck = [key];
    if (stateKey) {
      for (const sk of stateKey.split(",")) {
        const trimmed = sk.trim();
        if (trimmed && !keysToCheck.includes(trimmed)) {
          keysToCheck.push(trimmed);
        }
      }
    }

    return keysToCheck.some((k) => {
      const hasInMapping =
        k in stateMapping &&
        stateMapping[k] !== undefined &&
        stateMapping[k] !== "";
      const hasInBindings = inputBindings.some(
        (b) => b.argName === k && isBindingSourceConfigured(b),
      );
      return hasInMapping || hasInBindings;
    });
  };

  const inputChannels = targetNode.data?.inputChannels;
  if (Array.isArray(inputChannels) && inputChannels.length > 0) {
    const requiredChannels = inputChannels.filter(
      (c: { required?: boolean; key?: string }) => c.required && c.key,
    );
    for (const req of requiredChannels) {
      if (req.key === "thread_id" || req.key === "threadId") continue;
      if (!isChannelMapped(req)) {
        pushIssue(`Missing required input channel "${req.key}" mapping.`);
      }
    }
  }

  return issues;
}

// ─── Master Step Input Validator ─────────────────────────────────────────────

/**
 * Validates if an individual pipeline step has missing / unconfigured input bindings
 * or invalid endpoint contract mappings.
 */
export function isStepInputUnconfigured(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): boolean {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return false;
  if (s.type === "return_response") {
    return getStepEndpointSourceIssues(s, endpoint).length > 0;
  }

  // Recursively check nested steps in control flow branches
  const nested = collectNestedSteps(s);
  if (nested.some((child) => isStepInputUnconfigured(child, allNodes, endpoint))) {
    return true;
  }

  if (s.type === "langgraph_invoke") {
    return isLangGraphStepUnconfigured(s, allNodes, endpoint);
  }

  if (s.type === "email_send") {
    return isEmailSendStepUnconfigured(s, allNodes, endpoint);
  }

  if (getStepEndpointSourceIssues(s, endpoint).length > 0) {
    return true;
  }

  const bindings = s.inputBindings || [];

  if (s.type === "auth_verify") {
    return isAuthVerifyStepUnconfigured(s);
  }

  if (s.type === "transform") {
    return isTransformerStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "db_operation") {
    return isDbOperationStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "redis_operation") {
    return isRedisOperationStepUnconfigured(s, bindings);
  }

  if (s.type === "storage_operation") {
    return isStorageOperationStepUnconfigured(s, bindings);
  }

  if (s.type === "kafka_publish") {
    return isKafkaPublishStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "service_call") {
    return isServiceCallStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "external_call") {
    return isExternalCallStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "push_to_client") {
    return isPushToClientStepUnconfigured(s, bindings);
  }

  if (s.type === "websocket") {
    return isWebSocketStepUnconfigured(s, allNodes, bindings);
  }

  if (s.type === "websocket_emit") {
    return isWebSocketEmitStepUnconfigured(s, allNodes, endpoint);
  }

  if (s.type === "payments_operation") {
    return isPaymentsOperationStepUnconfigured(s, allNodes);
  }

  return false;
}

/**
 * Returns all human-readable validation issues for a pipeline step (both
 * step-specific errors and invalid/missing endpoint contract references).
 */
export function getStepValidationIssues(
  step: ValidationStepLike,
  allNodes: ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];

  if (s.type === "email_send") {
    return getEmailSendStepValidationIssues(s, allNodes, endpoint);
  }
  if (s.type === "payments_operation") {
    return [
      ...getPaymentsOperationStepValidationIssues(s, allNodes),
      ...getStepEndpointSourceIssues(s, endpoint),
    ];
  }
  if (s.type === "langgraph_invoke") {
    return getLangGraphStepValidationIssues(s, allNodes, endpoint);
  }
  if (s.type === "websocket") {
    return getWebSocketStepValidationIssues(s, allNodes, endpoint);
  }
  if (s.type === "websocket_emit") {
    return getWebSocketEmitStepValidationIssues(s, allNodes, endpoint);
  }

  return getStepEndpointSourceIssues(s, endpoint);
}
