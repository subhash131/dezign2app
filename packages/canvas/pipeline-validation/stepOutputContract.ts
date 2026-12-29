import type {
  BindingCheckSource,
  CustomTypeField,
  CustomTypeItem,
  Endpoint,
  PipelineStepDraft,
} from "../types";
import { getPaymentsActionDefinition } from "../constants/payments";
import { toVarName } from "../naming";
import {
  collectSourcesFromConditionExpr,
  parseSchemaJsonObject,
} from "./bindingsAndTree";
import {
  AUTH_USER_FIELD_CONTRACTS,
  collectObjectPathsRecursive,
  isObjectContainerType,
  matchesDeclaredPath,
} from "./endpointContract";
import {
  readValidationNodeData,
  type DeclaredSchemaPath,
  type ValidationEndpointLike,
  type ValidationNodeLike,
  type ValidationStepLike,
} from "./types";

export const AUTH_VERIFY_OUTPUT_FIELDS = [
  "id",
  "userId",
  "email",
  "name",
  "username",
  "role",
  "activeOrganizationId",
  "orgRole",
] as const;

export interface DeclaredPriorStepOutputResult {
  paths: DeclaredSchemaPath[];
  /** True when the step can emit arbitrary/untyped keys so unknown `step_output.field` should not be flagged. */
  isOpenEnded: boolean;
}

export interface ResolvedBindingSourceContract {
  label: string;
  tsType?: string;
  isArray?: boolean;
  isOptional?: boolean;
}

/**
 * Normalizes SQL / schema / TS field types to a coarse comparable primitive
 * category (`"string" | "number" | "boolean" | "object"`) plus array flag.
 */
export function normalizeContractType(rawType?: string): {
  tsType?: string;
  isArray: boolean;
} {
  if (!rawType) return { isArray: false };
  let trimmed = rawType.trim();
  let isArray = false;

  if (trimmed.endsWith("[]")) {
    isArray = true;
    trimmed = trimmed.slice(0, -2).trim();
  } else {
    const arrayMatch = /^Array\s*<([\s\S]*)>$/.exec(trimmed);
    if (arrayMatch?.[1]) {
      isArray = true;
      trimmed = arrayMatch[1].trim();
    } else if (trimmed.toLowerCase() === "array") {
      return { isArray: true };
    }
  }

  trimmed = trimmed
    .replace(/\|\s*(?:null|undefined)\b/g, "")
    .replace(/\b(?:null|undefined)\s*\|/g, "")
    .trim();

  const lower = trimmed.toLowerCase();
  if (
    lower === "string" ||
    lower === "text" ||
    lower === "uuid" ||
    lower === "date" ||
    lower === "datetime" ||
    lower === "timestamp" ||
    lower === "timestamptz" ||
    lower.startsWith("varchar") ||
    lower.startsWith("char")
  ) {
    return { tsType: "string", isArray };
  }
  if (
    lower === "number" ||
    lower === "int" ||
    lower === "integer" ||
    lower === "bigint" ||
    lower === "float" ||
    lower === "double" ||
    lower === "real" ||
    lower === "numeric" ||
    lower.startsWith("decimal")
  ) {
    return { tsType: "number", isArray };
  }
  if (lower === "boolean" || lower === "bool") {
    return { tsType: "boolean", isArray };
  }
  if (lower === "object" || lower === "json" || lower === "jsonb") {
    return { tsType: "object", isArray };
  }
  return { isArray };
}

function addDeclaredPath(
  paths: DeclaredSchemaPath[],
  seen: Set<string>,
  path: string | undefined,
  isObjectContainer = false,
  meta?: Omit<DeclaredSchemaPath, "path" | "isObjectContainer">,
): void {
  const trimmed = path?.trim();
  if (!trimmed || seen.has(trimmed)) return;
  seen.add(trimmed);
  paths.push({ path: trimmed, isObjectContainer, ...meta });
}

function normalizeCompactId(raw?: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function resolveEntityNodeForStep(
  step: PipelineStepDraft,
  allNodes: readonly ValidationNodeLike[],
): ValidationNodeLike | undefined {
  const targetId = step.tableNodeId || step.databaseId;
  let tableNode = targetId
    ? allNodes.find(
        (n) =>
          n.id === targetId ||
          (n.type === "db_ref" && readValidationNodeData(n)?.tableRef === targetId),
      )
    : undefined;
  const tableRef = readValidationNodeData(tableNode)?.tableRef;
  if (tableNode?.type === "db_ref" && tableRef) {
    const master = allNodes.find((n) => n.id === tableRef);
    if (master) tableNode = master;
  }
  if (!tableNode && step.databaseId) {
    tableNode = allNodes.find(
      (n) =>
        n.id === step.databaseId &&
        (n.type === "entity" || n.type === "db_ref" || n.type === "redis_schema" || n.type === "redis-cache"),
    );
    const fallbackRef = readValidationNodeData(tableNode)?.tableRef;
    if (tableNode?.type === "db_ref" && fallbackRef) {
      const master = allNodes.find((n) => n.id === fallbackRef);
      if (master) tableNode = master;
    }
  }
  return tableNode;
}

function collectEndpointsFromNodes(
  allNodes: readonly ValidationNodeLike[],
  explicitEndpoints?: readonly ValidationEndpointLike[],
): ValidationEndpointLike[] {
  const result: ValidationEndpointLike[] = [...(explicitEndpoints || [])];
  const seen = new Set(
    result
      .map((e) => e?.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  );
  for (const n of allNodes) {
    const nodeEps = readValidationNodeData(n)?.endpoints;
    if (!Array.isArray(nodeEps)) continue;
    for (const ep of nodeEps) {
      if (ep && typeof ep === "object") {
        const id = (ep as { id?: string }).id;
        if (!id || !seen.has(id)) {
          if (id) seen.add(id);
          result.push(ep as ValidationEndpointLike);
        }
      }
    }
  }
  return result;
}

function findMatchingEndpointForCallStep(
  step: PipelineStepDraft,
  allNodes: readonly ValidationNodeLike[],
  endpoints: readonly ValidationEndpointLike[],
): { endpoint?: Endpoint; externalNode?: ValidationNodeLike } {
  const extNode = allNodes.find(
    (n) => n.id === step.externalNodeId || n.id === step.databaseId,
  );
  const extData = readValidationNodeData(extNode);
  const candidates = [
    ...(Array.isArray(extData?.endpoints) ? extData.endpoints : []),
    ...endpoints,
  ] as Endpoint[];
  const ref = (
    step.externalEndpointId ||
    step.endpointId ||
    step.tableNodeId ||
    step.operationId ||
    ""
  ).trim();
  const refCompact = normalizeCompactId(ref);
  const matched =
    candidates.find((ep) => ep?.id === ref || ep?.name === ref) ||
    (refCompact
      ? candidates.find(
          (ep) =>
            normalizeCompactId(ep?.id) === refCompact ||
            normalizeCompactId(ep?.name) === refCompact,
        )
      : undefined);
  return { endpoint: matched, externalNode: extNode };
}

/**
 * Resolves the declared downstream output fields exposed by a prior `PipelineStep`
 * (aligned with `PipelineStepEditor`'s `source-paths/step-resolvers/`).
 */
export function getPriorStepDeclaredOutputPaths(
  priorStepInput: ValidationStepLike,
  allNodes: readonly ValidationNodeLike[] = [],
  allEndpoints?: readonly ValidationEndpointLike[],
): DeclaredPriorStepOutputResult {
  const priorStep = priorStepInput as PipelineStepDraft;
  const paths: DeclaredSchemaPath[] = [];
  const seen = new Set<string>();
  const push = (
    p?: string,
    isObj = false,
    meta?: Omit<DeclaredSchemaPath, "path" | "isObjectContainer">,
  ) => addDeclaredPath(paths, seen, p, isObj, meta);

  if (Array.isArray(priorStep.outputSchema)) {
    for (const f of priorStep.outputSchema) {
      push(f?.name, isObjectContainerType(f?.type));
    }
  }

  switch (priorStep.type) {
    case "auth_verify": {
      for (const f of AUTH_VERIFY_OUTPUT_FIELDS) push(f);
      return { paths, isOpenEnded: false };
    }

    case "db_operation": {
      const tableNode = resolveEntityNodeForStep(priorStep, allNodes);
      const tableData = readValidationNodeData(tableNode);
      if (!tableData) {
        return { paths, isOpenEnded: paths.length === 0 };
      }
      const columns: Array<{
        name?: string;
        type?: string;
        isPrimaryKey?: boolean;
        isNotNull?: boolean;
      }> = Array.isArray(tableData.columns)
        ? tableData.columns
        : [];
      const ops: Array<{
        id?: string;
        name?: string;
        kind?: string;
        returnType?: string;
        signature?: string;
      }> = Array.isArray(tableData.dbOperations)
        ? tableData.dbOperations
        : [];
      const matchedOp = ops.find(
        (op) =>
          (priorStep.operationId &&
            (op.id === priorStep.operationId || op.name === priorStep.operationId)) ||
          (priorStep.functionRef?.name && op.name === priorStep.functionRef.name),
      );
      const fnLower = (
        priorStep.functionRef?.name ||
        priorStep.operationId ||
        priorStep.name ||
        matchedOp?.name ||
        ""
      ).toLowerCase();
      const opKind = matchedOp?.kind;
      const returnTypeStr =
        matchedOp?.returnType || matchedOp?.signature?.split("):").pop() || "";
      const isArrayReturn =
        priorStep.functionRef?.returnIsArray === true ||
        opKind === "findAll" ||
        opKind === "fetchByIndex" ||
        fnLower.startsWith("findall") ||
        fnLower.startsWith("getall") ||
        fnLower.startsWith("list") ||
        returnTypeStr.includes("[]") ||
        returnTypeStr.includes("Array<");
      const isDeleteReturn =
        opKind === "delete" ||
        fnLower.startsWith("delete") ||
        returnTypeStr.includes("{ success: boolean");
      const isCreateReturn =
        opKind === "create" ||
        fnLower.startsWith("create") ||
        fnLower.startsWith("insert");

      const colMeta = (c: {
        type?: string;
        isPrimaryKey?: boolean;
        isNotNull?: boolean;
      }) => {
        const { tsType, isArray } = normalizeContractType(c.type);
        return {
          ...(tsType ? { tsType } : {}),
          isArray,
          isOptional: !c.isPrimaryKey && !c.isNotNull,
        };
      };

      if (isArrayReturn) {
        push("length", false, { tsType: "number", isArray: false, isOptional: false });
        push("[0]", true, { isArray: false, isOptional: true });
        for (const c of columns) {
          if (c?.name?.trim()) {
            const colName = c.name.trim();
            push(`[0].${colName}`, isObjectContainerType(c.type), colMeta(c));
          }
        }
      } else if (isDeleteReturn) {
        push("success", false, { tsType: "boolean", isArray: false, isOptional: false });
        push("message", false, { tsType: "string", isArray: false, isOptional: false });
      } else {
        for (const c of columns) {
          if (c?.name?.trim()) {
            push(c.name, isObjectContainerType(c.type), colMeta(c));
          }
        }
        if (isCreateReturn) {
          push("message", false, { tsType: "string", isArray: false, isOptional: true });
          push("success", false, { tsType: "boolean", isArray: false, isOptional: true });
        }
      }
      return { paths, isOpenEnded: paths.length === 0 };
    }

    case "redis_operation": {
      push("success");
      push("data", true);
      push("error", true);
      push("error.message");
      const tableNode = resolveEntityNodeForStep(priorStep, allNodes);
      const tableCols = readValidationNodeData(tableNode)?.columns;
      const columns: Array<{ name?: string; type?: string }> = Array.isArray(
        tableCols,
      )
        ? tableCols
        : [];
      for (const c of columns) {
        if (c?.name?.trim()) {
          const isObj = isObjectContainerType(c.type);
          push(`data.${c.name.trim()}`, isObj);
          push(c.name.trim(), isObj);
        }
      }
      push("data.length");
      push("length");
      return { paths, isOpenEnded: false };
    }

    case "storage_operation": {
      const opName = (
        priorStep.functionRef?.name ||
        priorStep.operationId ||
        ""
      ).toLowerCase();
      if (
        opName.includes("uploadpresigned") ||
        opName.includes("presign_upload") ||
        opName.includes("presignedupload") ||
        opName === "getuploadpresignedurl"
      ) {
        for (const f of [
          "uploadUrl",
          "presignedUrl",
          "signedUrl",
          "url",
          "key",
          "bucket",
          "method",
          "expiresInSeconds",
        ]) {
          push(f);
        }
        return { paths, isOpenEnded: false };
      }
      if (
        opName.includes("downloadpresigned") ||
        opName.includes("presign_download") ||
        opName.includes("presigneddownload") ||
        opName === "getdownloadpresignedurl"
      ) {
        for (const f of [
          "downloadUrl",
          "presignedUrl",
          "signedUrl",
          "url",
          "key",
          "bucket",
          "method",
          "expiresInSeconds",
        ]) {
          push(f);
        }
        return { paths, isOpenEnded: false };
      }
      if (opName.includes("listobjects") || opName === "list") {
        push("length");
        push("[0]", true);
        push("[0].Key");
        push("[0].Size");
        push("bucket");
        return { paths, isOpenEnded: false };
      }
      if (opName.includes("objectexists") || opName === "exists") {
        for (const f of ["exists", "key", "bucket", "status"]) push(f);
        return { paths, isOpenEnded: false };
      }
      if (opName.includes("deleteobject") || opName.includes("delete")) {
        for (const f of ["success", "key", "bucket", "status"]) push(f);
        return { paths, isOpenEnded: false };
      }
      if (opName.includes("uploadobject") || opName === "upload") {
        for (const f of ["url", "key", "bucket", "etag", "success", "status"]) {
          push(f);
        }
        return { paths, isOpenEnded: false };
      }
      return { paths, isOpenEnded: true };
    }

    case "transform": {
      let matchedNode: ValidationNodeLike | undefined;
      if (priorStep.transformerNodeId) {
        matchedNode = allNodes.find((n) => n.id === priorStep.transformerNodeId);
        const matchedRef = readValidationNodeData(matchedNode)?.transformerRef;
        if (matchedNode?.type === "transformer_ref" && matchedRef) {
          const refTarget = String(matchedRef);
          const master = allNodes.find((m) => {
            const mData = readValidationNodeData(m);
            return (
              m.type === "transformer" &&
              (m.id === refTarget ||
                mData?.functionName === refTarget ||
                mData?.label === refTarget ||
                toVarName(String(mData?.functionName || "")) === toVarName(refTarget))
            );
          });
          if (master) matchedNode = master;
        }
      }
      if (!matchedNode && priorStep.functionRef?.name) {
        const fnName = priorStep.functionRef.name;
        matchedNode = allNodes.find((n) => {
          const nData = readValidationNodeData(n);
          return (
            n.type === "transformer" &&
            (n.id === fnName ||
              nData?.functionName === fnName ||
              nData?.label === fnName ||
              toVarName(String(nData?.functionName || "")) === toVarName(fnName))
          );
        });
      }

      const matchedData = readValidationNodeData(matchedNode);
      if (matchedData?.returnSchemaRawJson) {
        const parsed = parseSchemaJsonObject(
          String(matchedData.returnSchemaRawJson),
        );
        if (parsed) {
          const rawPaths: DeclaredSchemaPath[] = [];
          collectObjectPathsRecursive(parsed, "", rawPaths);
          for (const rp of rawPaths) push(rp.path, rp.isObjectContainer);
        }
      }

      const returnSchema =
        (matchedData?.returnSchema as Array<{
          name?: string;
          type?: string;
          isArray?: boolean;
          nestedFields?: Array<{ name?: string; type?: string }>;
        }>) || priorStep.functionRef?.returnSchema;

      if (Array.isArray(returnSchema)) {
        const addFields = (
          items: ReadonlyArray<{
            name?: string;
            type?: string;
            isArray?: boolean;
            nestedFields?: ReadonlyArray<{ name?: string; type?: string }>;
          }>,
          prefix = "",
        ) => {
          for (const item of items) {
            if (!item?.name?.trim()) continue;
            const fullPath = prefix ? `${prefix}.${item.name.trim()}` : item.name.trim();
            const pType = item.type || (item.isArray ? "array" : "string");
            push(fullPath, isObjectContainerType(pType));
            if (Array.isArray(item.nestedFields)) {
              addFields(item.nestedFields, fullPath);
            } else if (pType) {
              for (const tn of allNodes.filter((n) => n.type === "types")) {
                const typesList = readValidationNodeData(tn)?.types as CustomTypeItem[] | undefined;
                const matchedType = typesList?.find(
                  (t) =>
                    t.name === pType ||
                    (typeof t.name === "string" &&
                      toVarName(t.name) === toVarName(pType)),
                );
                matchedType?.fields?.forEach((tf: CustomTypeField) => {
                  if (tf.name) {
                    push(`${fullPath}.${tf.name}`, isObjectContainerType(tf.type));
                  }
                });
              }
            }
          }
        };
        addFields(returnSchema);
      }

      return { paths, isOpenEnded: paths.length === 0 };
    }

    case "service_call":
    case "external_call": {
      const endpoints = collectEndpointsFromNodes(allNodes, allEndpoints);
      const { endpoint, externalNode } = findMatchingEndpointForCallStep(
        priorStep,
        allNodes,
        endpoints,
      );
      let hasDeclaredResponse = false;
      if (endpoint?.responseBody) {
        if (Array.isArray(endpoint.responseBody.fields) && endpoint.responseBody.fields.length > 0) {
          hasDeclaredResponse = true;
          for (const f of endpoint.responseBody.fields) {
            push(f?.name, isObjectContainerType(f?.type));
          }
        }
        if (endpoint.responseBody.rawJson) {
          const parsed = parseSchemaJsonObject(endpoint.responseBody.rawJson);
          if (parsed) {
            hasDeclaredResponse = true;
            const nested: DeclaredSchemaPath[] = [];
            collectObjectPathsRecursive(parsed, "", nested);
            for (const item of nested) push(item.path, item.isObjectContainer);
          }
        }
      }
      const externalErrorSchema = readValidationNodeData(externalNode)?.errorResponseSchema;
      if (externalErrorSchema) {
        const errSchema = externalErrorSchema as {
          fields?: Array<{ name?: string; type?: string }>;
        };
        if (Array.isArray(errSchema?.fields)) {
          for (const f of errSchema.fields) {
            if (f?.name?.trim()) push(`error.${f.name.trim()}`, isObjectContainerType(f.type));
          }
        } else if (typeof errSchema === "object" && errSchema !== null) {
          const nestedErr: DeclaredSchemaPath[] = [];
          collectObjectPathsRecursive(errSchema, "error", nestedErr);
          for (const item of nestedErr) push(item.path, item.isObjectContainer);
        }
      }
      if (endpoint?.errorResponseBody?.fields) {
        for (const f of endpoint.errorResponseBody.fields) {
          if (f?.name?.trim()) push(`error.${f.name.trim()}`, isObjectContainerType(f.type));
        }
      }
      if (endpoint?.errorResponseBody?.rawJson) {
        const parsed = parseSchemaJsonObject(endpoint.errorResponseBody.rawJson);
        if (parsed) {
          const nestedErr: DeclaredSchemaPath[] = [];
          collectObjectPathsRecursive(parsed, "error", nestedErr);
          for (const item of nestedErr) push(item.path, item.isObjectContainer);
        }
      }
      push("success");
      push("status");
      push("error", true);
      push("error.message");
      push("error.error");
      push("error.statusCode");
      return { paths, isOpenEnded: !hasDeclaredResponse };
    }

    case "payments_operation": {
      const def = getPaymentsActionDefinition(
        priorStep.paymentsAction || "create_checkout",
      );
      if (def) {
        for (const field of def.outputFields) {
          push(field.name, isObjectContainerType(field.type));
        }
      }
      return { paths, isOpenEnded: paths.length === 0 };
    }

    case "langgraph_invoke": {
      if (priorStep.langGraphAction === "history") {
        if (priorStep.langGraphHistoryFormat === "full_state") {
          push("values", true);
          push("next");
          push("threadId");
          push("messages");
          return { paths, isOpenEnded: false };
        }
        push("length");
        push("[0]", true);
        return { paths, isOpenEnded: false };
      }

      if (priorStep.langGraphOutputMode === "last_message") {
        push("content");
        push("messages");
        push("threadId");
      } else if (
        priorStep.langGraphOutputMode === "specific_fields" &&
        Array.isArray(priorStep.langGraphOutputFields)
      ) {
        for (const f of priorStep.langGraphOutputFields) push(f, true);
        push("messages");
        push("threadId");
      } else {
        const lgNode = priorStep.langGraphTargetNodeId
          ? allNodes.find((n) => n.id === priorStep.langGraphTargetNodeId)
          : undefined;
        const lgData = readValidationNodeData(lgNode);
        const outputChannels = (lgData?.outputChannels ||
          lgData?.stateChannels) as
          | Array<{ key?: string; name?: string; type?: string }>
          | undefined;
        if (Array.isArray(outputChannels)) {
          for (const ch of outputChannels) {
            push(ch.key || ch.name, isObjectContainerType(ch.type));
          }
        }
        push("messages");
        push("threadId");
      }
      if (priorStep.langGraphTrackTokenUsage) {
        push("usage", true);
        push("usage.input_tokens");
        push("usage.output_tokens");
        push("usage.total_tokens");
        push("usage.reasoning_tokens");
      }
      return { paths, isOpenEnded: paths.length <= 2 };
    }

    case "websocket_emit": {
      const wsNode = priorStep.websocketNodeId
        ? allNodes.find(
            (n) => n.id === priorStep.websocketNodeId && n.type === "websocket",
          )
        : undefined;
      const emitter = priorStep.websocketResourceId
        ? (
            readValidationNodeData(wsNode)?.emitters as
              | Array<{
                  id?: string;
                  ackSchema?: { fields?: Array<{ name?: string; type?: string }> };
                }>
              | undefined
          )?.find((e) => e.id === priorStep.websocketResourceId)
        : undefined;
      if (Array.isArray(emitter?.ackSchema?.fields) && emitter.ackSchema.fields.length > 0) {
        for (const f of emitter.ackSchema.fields) {
          push(f?.name, isObjectContainerType(f?.type));
        }
      } else {
        push("emitted");
        push("event");
      }
      return { paths, isOpenEnded: false };
    }

    case "email_send": {
      push("success");
      push("id");
      push("messageId");
      push("error", true);
      return { paths, isOpenEnded: false };
    }

    case "variable": {
      const vType = (priorStep.variableDataType || "").trim().toLowerCase();
      const isScalar =
        vType === "string" || vType === "number" || vType === "boolean";
      return {
        paths,
        isOpenEnded: paths.length === 0 && !isScalar,
      };
    }

    default:
      return { paths, isOpenEnded: true };
  }
}

/**
 * Finds the ordered visible `priorSteps` for a step ID inside a nested step tree,
 * or `null` if the step ID is not found in `steps`.
 */
export function findPriorStepsInTree(
  steps: readonly PipelineStepDraft[],
  targetStepId: string,
  outerScope: readonly PipelineStepDraft[] = [],
): PipelineStepDraft[] | null {
  const seenInBlock: PipelineStepDraft[] = [];

  for (const step of steps) {
    if (step.id === targetStepId) {
      return [...outerScope, ...seenInBlock];
    }

    const childOuter = [...outerScope, ...seenInBlock, step];
    const branches: Array<readonly PipelineStepDraft[] | undefined> = [
      step.thenSteps,
      step.elseSteps,
      step.trySteps,
      step.catchSteps,
      step.loopBody,
      step.cacheMissSteps,
      step.switchDefault,
      ...(Array.isArray(step.switchCases)
        ? step.switchCases.map((c) => c.steps)
        : []),
      ...(Array.isArray(step.parallelBranches)
        ? step.parallelBranches.map((b) => b.steps)
        : []),
    ];
    for (const branch of branches) {
      if (Array.isArray(branch)) {
        const found = findPriorStepsInTree(branch, targetStepId, childOuter);
        if (found) return found;
      }
    }

    seenInBlock.push(step);
  }

  return null;
}

/**
 * Validates all `step_output` source references in a step against visible prior steps
 * and their declared output schemas.
 */
export function getStepOutputSourceIssues(
  step: ValidationStepLike,
  allNodes: readonly ValidationNodeLike[] = [],
  endpoint?: ValidationEndpointLike,
  priorStepsOverride?: readonly PipelineStepDraft[],
): string[] {
  const s = step as PipelineStepDraft;
  if (s.enabled === false) return [];

  let priorSteps: readonly PipelineStepDraft[] | null = null;
  if (priorStepsOverride) {
    priorSteps = priorStepsOverride;
  } else if (s.id && Array.isArray(endpoint?.pipelineSteps) && endpoint.pipelineSteps.length > 0) {
    priorSteps = findPriorStepsInTree(
      endpoint.pipelineSteps as PipelineStepDraft[],
      s.id,
    );
  }

  if (!priorSteps) return [];

  const allEndpoints = collectEndpointsFromNodes(allNodes);
  const issues: string[] = [];
  const seenIssues = new Set<string>();
  const pushIssue = (msg: string) => {
    if (!seenIssues.has(msg)) {
      seenIssues.add(msg);
      issues.push(msg);
    }
  };

  const checkSource = (src: BindingCheckSource | undefined, label?: string) => {
    if (!src || src.kind !== "step_output") return;
    const prefix = label?.trim() ? `${label.trim()}: ` : "";
    const stepId = (src.stepId || "").trim();
    if (!stepId) {
      pushIssue(`${prefix}Referenced previous step ID is missing.`);
      return;
    }
    const targetStep = priorSteps!.find((p) => p.id === stepId);
    if (!targetStep) {
      pushIssue(
        `${prefix}Step output references missing or later step "${stepId}".`,
      );
      return;
    }

    const field = (src.field || "").trim();
    if (!field) return;

    const declared = getPriorStepDeclaredOutputPaths(
      targetStep,
      allNodes,
      allEndpoints,
    );
    if (!declared.isOpenEnded && declared.paths.length > 0 && !matchesDeclaredPath(field, declared.paths)) {
      const targetLabel =
        targetStep.name || targetStep.outputVariable || targetStep.id;
      const available = declared.paths
        .slice(0, 8)
        .map((p) => p.path)
        .join(", ");
      pushIssue(
        `${prefix}Field "${field}" does not exist on output of step "${targetLabel}"${available ? ` (available: ${available})` : ""}.`,
      );
    }
  };

  if (Array.isArray(s.inputBindings)) {
    for (const b of s.inputBindings) {
      checkSource(b?.source, b?.argName);
    }
  }
  if (Array.isArray(s.cacheMiss?.inputBindings)) {
    for (const b of s.cacheMiss.inputBindings) {
      checkSource(b?.source, b?.argName);
    }
  }
  if (Array.isArray(s.cacheMiss?.writeBackInputBindings)) {
    for (const b of s.cacheMiss.writeBackInputBindings) {
      checkSource(b?.source, b?.argName);
    }
  }
  if (s.variableSource) checkSource(s.variableSource, s.outputVariable);
  if (s.switchSource) checkSource(s.switchSource);
  if (s.loopSource) checkSource(s.loopSource);

  const exprSources: BindingCheckSource[] = [];
  if (s.conditionExpr) collectSourcesFromConditionExpr(s.conditionExpr, exprSources);
  if (s.runIf) collectSourcesFromConditionExpr(s.runIf, exprSources);
  if (s.loopConditionExpr) {
    collectSourcesFromConditionExpr(s.loopConditionExpr, exprSources);
  }
  for (const src of exprSources) {
    checkSource(src);
  }

  return issues;
}

/**
 * Resolves coarse type, array cardinality, and optionality metadata for a
 * binding source so step validators (e.g. WebSocket/WebRTC emitters) can flag
 * type/nullability mismatches directly on canvas nodes.
 */
export function resolveBindingSourceContract(
  source: BindingCheckSource | undefined,
  allNodes: readonly ValidationNodeLike[],
  endpoint?: ValidationEndpointLike,
): ResolvedBindingSourceContract | null {
  if (!source) return null;

  if (source.kind === "step_output") {
    const stepId = (source.stepId || "").trim();
    if (!stepId) return null;
    const epSteps: PipelineStepDraft[] = Array.isArray(endpoint?.pipelineSteps)
      ? (endpoint.pipelineSteps as PipelineStepDraft[])
      : Array.isArray((endpoint as { steps?: PipelineStepDraft[] })?.steps)
        ? ((endpoint as { steps?: PipelineStepDraft[] }).steps as PipelineStepDraft[])
        : [];
    const targetStep = epSteps.find((p) => p.id === stepId);
    if (!targetStep) return null;
    const stepLabel =
      targetStep.outputVariable || targetStep.name || targetStep.id || stepId;
    const field = (source.field || "").trim();

    if (!field) {
      if (targetStep.type === "db_operation") {
        const declared = getPriorStepDeclaredOutputPaths(targetStep, allNodes);
        const isArray = declared.paths.some((p) => p.path === "[0]");
        return { label: stepLabel, isArray };
      }
      return null;
    }

    const declared = getPriorStepDeclaredOutputPaths(targetStep, allNodes);
    const matched = declared.paths.find((p) => p.path === field);
    if (!matched) return null;
    return {
      label: `${stepLabel}.${field}`,
      ...(matched.tsType ? { tsType: matched.tsType } : {}),
      ...(matched.isArray !== undefined ? { isArray: matched.isArray } : {}),
      ...(matched.isOptional !== undefined
        ? { isOptional: matched.isOptional }
        : {}),
    };
  }

  if (source.kind === "req_body") {
    const field = (source.field || "").trim();
    const requestBody =
      endpoint && "requestBody" in endpoint
        ? (endpoint.requestBody as { fields?: Array<{ name?: string; type?: string; required?: boolean }> } | undefined)
        : undefined;
    const fields = Array.isArray(requestBody?.fields) ? requestBody.fields : [];
    const matched = field
      ? fields.find((f) => f?.name?.trim() === field)
      : undefined;
    if (!matched) return null;
    const { tsType, isArray } = normalizeContractType(matched.type);
    return {
      label: `body.${field}`,
      ...(tsType ? { tsType } : {}),
      isArray,
      isOptional: matched.required === false,
    };
  }

  if (source.kind === "req_query" || source.kind === "req_params") {
    const field = (source.field || "").trim();
    const queryParams =
      endpoint && "queryParams" in endpoint
        ? (endpoint.queryParams as Array<{ name?: string; type?: string; required?: boolean }> | undefined)
        : undefined;
    const pathParams =
      endpoint && "pathParams" in endpoint
        ? (endpoint.pathParams as Array<{ name?: string; type?: string; required?: boolean }> | undefined)
        : undefined;
    const list =
      source.kind === "req_query"
        ? Array.isArray(queryParams)
          ? queryParams
          : []
        : Array.isArray(pathParams)
          ? pathParams
          : [];
    const matched = field
      ? list.find((f) => f?.name?.trim() === field)
      : undefined;
    if (!matched) return null;
    const { tsType, isArray } = normalizeContractType(matched.type);
    return {
      label: `${source.kind === "req_query" ? "query" : "params"}.${field}`,
      ...(tsType ? { tsType } : {}),
      isArray,
      isOptional: source.kind === "req_query" && matched.required === false,
    };
  }

  if (source.kind === "auth") {
    const field = (source.field || "").trim();
    if (!field) return null;
    const contract = Object.prototype.hasOwnProperty.call(
      AUTH_USER_FIELD_CONTRACTS,
      field,
    )
      ? AUTH_USER_FIELD_CONTRACTS[field]
      : undefined;
    if (contract) {
      return {
        label: `auth.${field}`,
        tsType: contract.tsType,
        isArray: contract.isArray,
        isOptional: contract.isOptional,
      };
    }
    return {
      label: `auth.${field}`,
      tsType: "string | number | boolean | null | undefined",
      isArray: false,
      isOptional: true,
    };
  }

  return null;
}
