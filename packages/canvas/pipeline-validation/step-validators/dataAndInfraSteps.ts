import type {
  Endpoint,
  EntityColumn,
  KafkaTopic,
  PipelineStepDraft,
  StepBinding,
} from "../../types";
import { toVarName } from "../../naming";
import {
  hasConfiguredBinding,
  isBindingSourceConfigured,
} from "../bindingsAndTree";
import { readValidationNodeData, type ValidationNodeLike } from "../types";

function isPrimaryKeyBound(
  bindings: StepBinding[],
  pkCol: EntityColumn | undefined,
): boolean {
  const pkName = pkCol?.name || "id";
  const pkLower = pkName.trim().toLowerCase();
  const pkVarLower = toVarName(pkName).toLowerCase();
  const pkBinding = bindings.find((b) => {
    const argLower = (b.argName || "").trim().toLowerCase();
    return argLower === pkLower || argLower === pkVarLower || argLower === "id";
  });
  return Boolean(pkBinding && isBindingSourceConfigured(pkBinding));
}

function hasUnconfiguredTargetEndpointPathParams(
  step: PipelineStepDraft,
  targetNode: ValidationNodeLike,
  bindings: StepBinding[],
): boolean {
  const targetEpId =
    step.externalEndpointId || step.tableNodeId || step.operationId;
  const targetEndpoints: Endpoint[] = readValidationNodeData(targetNode)?.endpoints || [];
  const targetEp = targetEndpoints.find(
    (ep) => ep.id === targetEpId || ep.name === targetEpId,
  );
  if (!targetEp?.pathParams || targetEp.pathParams.length === 0) {
    return false;
  }
  for (const param of targetEp.pathParams) {
    if (!param.name?.trim()) continue;
    if (!hasConfiguredBinding(bindings, param.name)) {
      return true;
    }
  }
  return false;
}

export function isAuthVerifyStepUnconfigured(step: PipelineStepDraft): boolean {
  const bindings = step.inputBindings || [];
  const tokenBinding =
    bindings.find(
      (b) =>
        b.argName === "token" ||
        b.argName === "authToken" ||
        b.argName === "authorization",
    ) || bindings[0];
  return !tokenBinding || !isBindingSourceConfigured(tokenBinding);
}

export function isTransformerStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  if (!step.functionRef?.name && !step.transformerNodeId) return true;

  // Resolve input schema from graph nodes (live canvas truth) or fallback to step
  const tNode = allNodes.find((n) => {
    const data = readValidationNodeData(n);
    return (
      (n.type === "transformer" || n.type === "transformer_ref") &&
      (n.id === step.transformerNodeId ||
        n.id === step.functionRef?.name ||
        data?.functionName === step.functionRef?.name ||
        data?.label === step.functionRef?.name ||
        (step.functionRef?.name &&
          (toVarName(data?.functionName || "") ===
            toVarName(step.functionRef.name) ||
            toVarName(data?.label || "") ===
              toVarName(step.functionRef.name))))
    );
  });

  const tData = readValidationNodeData(tNode);
  let inputSchema:
    | Array<{ name: string; type?: string; required?: boolean }>
    | undefined = tData?.inputSchema;
  if (tNode?.type === "transformer_ref" && tData?.transformerRef) {
    const refTarget = tData.transformerRef;
    const master = allNodes.find((m) => {
      const mData = readValidationNodeData(m);
      return (
        m.type === "transformer" &&
        (m.id === refTarget ||
          mData?.functionName === refTarget ||
          mData?.label === refTarget ||
          toVarName(mData?.functionName || "") === toVarName(refTarget) ||
          toVarName(mData?.label || "") === toVarName(refTarget))
      );
    });
    const masterData = readValidationNodeData(master);
    if (masterData) {
      inputSchema = masterData.inputSchema;
    }
  }

  // Fallback to step.functionRef if node was not found
  if (inputSchema === undefined) {
    inputSchema = step.functionRef?.inputSchema;
  }

  if (Array.isArray(inputSchema) && inputSchema.length > 0) {
    const validSchemaFields = inputSchema.filter((f) =>
      Boolean(f && f.name && f.name.trim().length > 0),
    );
    const requiredFields = validSchemaFields.filter(
      (f) => f.required !== false,
    );
    const fieldsToCheck =
      requiredFields.length > 0 ? requiredFields : validSchemaFields;

    if (fieldsToCheck.length > 0) {
      if (bindings.length === 0) return true;
      for (const field of fieldsToCheck) {
        if (!hasConfiguredBinding(bindings, field.name)) {
          return true;
        }
      }
    }
    return false;
  }

  // If input schema is not configured or empty: zero inputs required func()
  return false;
}

interface DbOperationEntry {
  id?: string;
  name?: string;
  kind?: string;
  enabled?: boolean;
  params?: Array<{ name?: string; required?: boolean }>;
}

const DB_OP_KIND_ALIASES: Readonly<Record<string, string>> = {
  findall: "findAll",
  findbyid: "findById",
  create: "create",
  insert: "create",
  update: "update",
  upsert: "upsert",
  delete: "delete",
  deletebyid: "delete",
};

function resolveDbTableNodeForValidation(
  step: PipelineStepDraft,
  allNodes: readonly ValidationNodeLike[],
): ValidationNodeLike | undefined {
  const tableId = step.tableNodeId || step.databaseId;
  if (!tableId) return undefined;
  let tableNode = allNodes.find(
    (n) =>
      (n.type === "entity" || n.type === "db_ref") &&
      (n.id === tableId || readValidationNodeData(n)?.tableRef === tableId),
  );
  const tableRef = readValidationNodeData(tableNode)?.tableRef;
  if (tableNode?.type === "db_ref" && tableRef) {
    const master = allNodes.find((n) => n.id === tableRef);
    if (master) tableNode = master;
  }
  return tableNode;
}

function matchesDbOpName(op: DbOperationEntry, target: string): boolean {
  const name = (op.name || "").trim();
  const trimmedTarget = target.trim();
  if (!name || !trimmedTarget) return false;
  return (
    name === trimmedTarget ||
    name.toLowerCase() === trimmedTarget.toLowerCase() ||
    toVarName(name) === toVarName(trimmedTarget)
  );
}

function findMatchingDbOperation(
  step: PipelineStepDraft,
  dbOps: readonly DbOperationEntry[],
  requireEnabled: boolean,
): DbOperationEntry | undefined {
  const pool = requireEnabled
    ? dbOps.filter((o) => o && o.enabled !== false)
    : dbOps.filter(Boolean);
  const fnName = (step.functionRef?.name || "").trim();
  const opId = (step.operationId || "").trim();

  if (fnName) {
    return pool.find((o) => matchesDbOpName(o, fnName));
  }

  if (!opId) return undefined;

  const directMatch = pool.find(
    (o) => o.id === opId || matchesDbOpName(o, opId),
  );
  if (directMatch) return directMatch;

  const aliasKind = DB_OP_KIND_ALIASES[opId.toLowerCase()];
  if (aliasKind) {
    return pool.find((o) => o.kind === aliasKind);
  }
  return undefined;
}

/**
 * Validates that a `db_operation` step references an existing, enabled operation
 * on its target entity (matching what `@workspace/db/helpers/<table>` exports).
 */
export function getDbOperationStepValidationIssues(
  step: PipelineStepDraft,
  allNodes: readonly ValidationNodeLike[],
): string[] {
  if (step.enabled === false) return [];
  const tableId = step.tableNodeId || step.databaseId;
  if (!tableId) {
    return ["Target database table is required."];
  }
  const fnName = (step.functionRef?.name || "").trim();
  const opId = (step.operationId || "").trim();
  if (!fnName && !opId) {
    return ["Target database operation is required."];
  }

  const tableNode = resolveDbTableNodeForValidation(step, allNodes);
  if (allNodes.length > 0 && !tableNode) {
    return ["Referenced database table no longer exists on canvas."];
  }

  const tableData = readValidationNodeData(tableNode);
  const dbOps = Array.isArray(tableData?.dbOperations)
    ? (tableData.dbOperations as DbOperationEntry[])
    : [];
  if (dbOps.length === 0) {
    return [];
  }

  const enabledMatch = findMatchingDbOperation(step, dbOps, true);
  if (enabledMatch) {
    return [];
  }

  const tableLabel = String(
    tableData?.label || tableData?.tableName || tableData?.tableRef || tableId,
  );
  const requested = fnName || opId;
  const disabledMatch = findMatchingDbOperation(step, dbOps, false);
  if (disabledMatch) {
    return [
      `Database operation "${requested}" is disabled on table "${tableLabel}".`,
    ];
  }

  const availableNames = dbOps
    .filter((o) => o && o.enabled !== false && o.name)
    .map((o) => o.name!)
    .slice(0, 8);
  const availableSuffix =
    availableNames.length > 0 ? ` (available: ${availableNames.join(", ")})` : "";
  return [
    `Database operation "${requested}" does not exist on table "${tableLabel}"${availableSuffix}.`,
  ];
}

function isAutoTimestampCol(name?: string): boolean {
  const compact = (name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return compact === "createdat" || compact === "updatedat";
}

export function isDbOperationStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  if (getDbOperationStepValidationIssues(step, allNodes).length > 0) {
    return true;
  }

  const tableNode = resolveDbTableNodeForValidation(step, allNodes);
  const tableData = readValidationNodeData(tableNode);
  const columns: EntityColumn[] = tableData?.columns || [];
  const pkCol = columns.find((c) => c.isPrimaryKey) || columns[0];
  const op = (step.operationId || step.functionRef?.name || "").toLowerCase();
  if (!op) return true;

  // 1. Pure findAll operations (without index/by) have no required input arguments
  if (op.includes("findall") && !op.includes("by")) {
    return false;
  }

  const isWriteWithAutoTimestamps =
    op.includes("create") ||
    op.includes("insert") ||
    op.includes("update") ||
    op.includes("upsert");

  // Any non-optional binding that is present must be properly configured (non-empty source/field)
  if (
    bindings.some((b) => {
      const argLower = (b.argName || "").trim().toLowerCase();
      const isOptionalPagination = argLower === "limit" || argLower === "offset";
      if (isOptionalPagination) return false;
      if (isWriteWithAutoTimestamps && isAutoTimestampCol(b.argName)) return false;
      return !isBindingSourceConfigured(b);
    })
  ) {
    return true;
  }

  // 2. create / insert: requires not-null non-timestamp columns (or writable cols if none)
  if (op.includes("create") || op.includes("insert")) {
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
    return writableCols.length > 0 && bindings.length === 0;
  }

  // 3 & 4. update / byid / findone / delete: require primary key
  if (
    op.includes("update") ||
    op.includes("byid") ||
    op.includes("findone") ||
    op.includes("delete")
  ) {
    return !isPrimaryKeyBound(bindings, pkCol);
  }

  // 5. Check if tableNode has custom dbOperations with parameter definitions
  const customOps: DbOperationEntry[] = Array.isArray(tableData?.dbOperations)
    ? (tableData.dbOperations as DbOperationEntry[])
    : [];
  const matchedOp = customOps.find(
    (o) =>
      o.id === step.operationId ||
      o.name?.toLowerCase() === op ||
      (step.functionRef?.name && o.name === step.functionRef.name),
  );
  if (matchedOp) {
    if (matchedOp.kind === "findAll") return false;
    const requiredParams = (matchedOp.params || []).filter(
      (p): p is { name: string; required?: boolean } =>
        Boolean(p && p.name && p.required !== false),
    );
    if (requiredParams.length > 0) {
      for (const p of requiredParams) {
        if (!hasConfiguredBinding(bindings, p.name)) {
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

export function isRedisOperationStepUnconfigured(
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
    if (!hasConfiguredBinding(bindings, argName)) {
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

export function isStorageOperationStepUnconfigured(
  step: PipelineStepDraft,
  bindings: StepBinding[],
): boolean {
  if (!step.storageNodeId && !step.brokerNodeId) return true;
  if (!step.bucketId) return true;
  return bindings.some((b) => !isBindingSourceConfigured(b));
}

export function isKafkaPublishStepUnconfigured(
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
        readValidationNodeData(n)?.implementation?.toLowerCase() === "kafka"),
  );

  let targetTopic: KafkaTopic | undefined;
  for (const b of brokerNodes) {
    const topics: KafkaTopic[] = readValidationNodeData(b)?.topics || [];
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
      if (!hasConfiguredBinding(bindings, field.name)) {
        return true;
      }
    }
    return false;
  }

  if (isGeneric) {
    return (
      !hasConfiguredBinding(bindings, "topic") ||
      (!hasConfiguredBinding(bindings, "payload") &&
        !hasConfiguredBinding(bindings, "message"))
    );
  }

  const payloadBinding = bindings.find(
    (b) =>
      (b.argName || "").trim().toLowerCase() === "payload" ||
      (b.argName || "").trim().toLowerCase() === "message" ||
      bindings.length > 0,
  );
  return !payloadBinding || !isBindingSourceConfigured(payloadBinding);
}

export function isServiceCallStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const targetNodeId = step.externalNodeId || step.databaseId;
  if (!targetNodeId) return true;
  const targetService = allNodes.find((n) => n.id === targetNodeId);
  if (!targetService) return true;
  return hasUnconfiguredTargetEndpointPathParams(step, targetService, bindings);
}

export function isExternalCallStepUnconfigured(
  step: PipelineStepDraft,
  allNodes: ValidationNodeLike[],
  bindings: StepBinding[],
): boolean {
  const targetNodeId = step.externalNodeId || step.databaseId;
  if (!targetNodeId) return true;
  const targetNode = allNodes.find((n) => n.id === targetNodeId);
  if (!targetNode || !readValidationNodeData(targetNode)?.baseUrl?.trim()) {
    return true;
  }
  return hasUnconfiguredTargetEndpointPathParams(step, targetNode, bindings);
}
