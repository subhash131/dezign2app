import {
  generateCanvasId,
  toPascalCase,
  toVarName,
  type NodeLike,
} from "@workspace/canvas";
import {
  enrichEndpointDbOperationSteps,
  isBindingConfigured,
  normalizeIdentifier,
  resolveDbOperationTargetEntity,
  type EndpointDataForBinding,
  type EntityColumnLike,
  type ParamFieldLike,
  type PipelineStepLike,
  type StepInputBindingLike,
} from "./dbOperationBindings";

const DATA_PRODUCING_STEP_TYPES = new Set([
  "db_operation",
  "transform",
  "redis_operation",
  "storage_operation",
  "external_call",
  "service_call",
  "langgraph_invoke",
  "payments_operation",
  "variable",
]);

const WHOLE_OBJECT_ARG_NAMES = new Set([
  "",
  "body",
  "payload",
  "data",
  "_spread",
]);

function isWholeObjectArgName(argName: string | undefined): boolean {
  return WHOLE_OBJECT_ARG_NAMES.has((argName || "").trim().toLowerCase());
}

function ensureHeaderField(
  headers: ParamFieldLike[],
  name: string,
  required = true,
): void {
  const norm = normalizeIdentifier(name);
  if (!norm) return;
  if (!headers.some((h) => normalizeIdentifier(h.name) === norm)) {
    headers.push({
      id: generateCanvasId("param"),
      name,
      type: "string",
      required,
    });
  }
}

function findMatchingExistingStep(
  rawStep: PipelineStepLike,
  existingSteps: readonly PipelineStepLike[],
  usedIds: Set<string>,
): PipelineStepLike | undefined {
  if (rawStep.id) {
    const byId = existingSteps.find((es) => es.id === rawStep.id);
    if (byId) return byId;
  }

  const rawType = rawStep.type;
  const rawNameNorm = normalizeIdentifier(rawStep.name);
  const rawOpNorm = normalizeIdentifier(
    rawStep.operationId || rawStep.functionRef?.name,
  );
  const rawVarNorm = normalizeIdentifier(rawStep.outputVariable);

  return existingSteps.find((es) => {
    if (!es.id || usedIds.has(es.id)) return false;
    if (es.type !== rawType) return false;
    if (rawNameNorm && normalizeIdentifier(es.name) === rawNameNorm) return true;
    if (
      rawOpNorm &&
      normalizeIdentifier(es.operationId || es.functionRef?.name) === rawOpNorm
    ) {
      return true;
    }
    if (rawVarNorm && normalizeIdentifier(es.outputVariable) === rawVarNorm) {
      return true;
    }
    if (
      rawType === "return_response" ||
      rawType === "auth_verify"
    ) {
      return true;
    }
    return false;
  });
}

function assignStepIdentity(
  rawStep: PipelineStepLike,
  existingSteps: readonly PipelineStepLike[],
  usedIds: Set<string>,
  legacyIdMap: Map<string, string>,
): PipelineStepLike {
  const matchedExisting = findMatchingExistingStep(
    rawStep,
    existingSteps,
    usedIds,
  );
  const resolvedId =
    rawStep.id?.trim() ||
    matchedExisting?.id?.trim() ||
    generateCanvasId("step");

  usedIds.add(resolvedId);
  if (matchedExisting?.id && matchedExisting.id !== resolvedId) {
    legacyIdMap.set(matchedExisting.id, resolvedId);
  }

  const normalized: PipelineStepLike = {
    ...rawStep,
    id: resolvedId,
    name:
      rawStep.name?.trim() ||
      rawStep.outputVariable?.trim() ||
      rawStep.operationId?.trim() ||
      rawStep.type,
    enabled: rawStep.enabled ?? true,
    inputBindings: Array.isArray(rawStep.inputBindings)
      ? rawStep.inputBindings
      : [],
  };

  if (Array.isArray(rawStep.thenSteps)) {
    normalized.thenSteps = rawStep.thenSteps.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.thenSteps as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.elseSteps)) {
    normalized.elseSteps = rawStep.elseSteps.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.elseSteps as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.trySteps)) {
    normalized.trySteps = rawStep.trySteps.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.trySteps as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.catchSteps)) {
    normalized.catchSteps = rawStep.catchSteps.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.catchSteps as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.loopBody)) {
    normalized.loopBody = rawStep.loopBody.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.loopBody as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.cacheMissSteps)) {
    normalized.cacheMissSteps = rawStep.cacheMissSteps.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.cacheMissSteps as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.switchDefault)) {
    normalized.switchDefault = rawStep.switchDefault.map((s) =>
      assignStepIdentity(
        s as PipelineStepLike,
        (matchedExisting?.switchDefault as PipelineStepLike[] | undefined) || [],
        usedIds,
        legacyIdMap,
      ),
    );
  }
  if (Array.isArray(rawStep.switchCases)) {
    normalized.switchCases = (
      rawStep.switchCases as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
    ).map((c, idx) => ({
      ...c,
      steps: Array.isArray(c.steps)
        ? c.steps.map((s) =>
            assignStepIdentity(
              s,
              ((matchedExisting?.switchCases as Array<{ steps?: PipelineStepLike[] }> | undefined)?.[idx]?.steps) || [],
              usedIds,
              legacyIdMap,
            ),
          )
        : c.steps,
    }));
  }
  if (Array.isArray(rawStep.parallelBranches)) {
    normalized.parallelBranches = (
      rawStep.parallelBranches as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
    ).map((b, idx) => ({
      ...b,
      steps: Array.isArray(b.steps)
        ? b.steps.map((s) =>
            assignStepIdentity(
              s,
              ((matchedExisting?.parallelBranches as Array<{ steps?: PipelineStepLike[] }> | undefined)?.[idx]?.steps) || [],
              usedIds,
              legacyIdMap,
            ),
          )
        : b.steps,
    }));
  }

  return normalized;
}

/**
 * Resolves a `step_output.stepId` reference against available prior steps.
 * Supports exact IDs, `step:<id>` prefixes, outputVariable names, step names,
 * operation names, step types (most recent), 1-based step indices, and legacy IDs.
 */
export function resolvePriorStepId(
  rawRef: string | undefined,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap?: ReadonlyMap<string, string>,
): string | undefined {
  if (!rawRef || priorSteps.length === 0) return undefined;
  const cleaned = rawRef.trim().replace(/^step:/i, "");
  if (!cleaned) return undefined;

  // 1. Exact ID match
  const exactId = priorSteps.find((s) => s.id === cleaned);
  if (exactId?.id) return exactId.id;

  // 2. Legacy ID remap
  const remapped = legacyIdMap?.get(cleaned);
  if (remapped) {
    const byRemapped = priorSteps.find((s) => s.id === remapped);
    if (byRemapped?.id) return byRemapped.id;
  }

  const norm = normalizeIdentifier(cleaned);

  // 3. Exact or normalized outputVariable match
  const byVar =
    priorSteps.find((s) => s.outputVariable === cleaned) ||
    priorSteps.find((s) => norm && normalizeIdentifier(s.outputVariable) === norm);
  if (byVar?.id) return byVar.id;

  // 4. Exact or normalized step name match
  const byName =
    priorSteps.find((s) => s.name === cleaned) ||
    priorSteps.find((s) => norm && normalizeIdentifier(s.name) === norm);
  if (byName?.id) return byName.id;

  // 5. Operation / functionRef name match
  const byOp = priorSteps.find(
    (s) =>
      norm &&
      (normalizeIdentifier(s.operationId) === norm ||
        normalizeIdentifier(s.functionRef?.name) === norm),
  );
  if (byOp?.id) return byOp.id;

  // 6. Step type match (most recent prior step of that type)
  const reversed = [...priorSteps].reverse();
  const byType = reversed.find((s) => normalizeIdentifier(s.type) === norm);
  if (byType?.id) return byType.id;

  // 7. 1-based step index pattern ("step-1", "step_1", "step1", "1")
  const idxMatch = cleaned.match(/^(?:step[-_]?)?(\d+)$/i);
  if (idxMatch?.[1]) {
    const oneBased = Number.parseInt(idxMatch[1], 10);
    if (oneBased >= 1 && oneBased <= priorSteps.length) {
      return priorSteps[oneBased - 1]?.id;
    }
  }

  return undefined;
}

function findLastDataStep(
  priorSteps: readonly PipelineStepLike[],
): PipelineStepLike | undefined {
  for (let i = priorSteps.length - 1; i >= 0; i--) {
    const s = priorSteps[i]!;
    if (s.enabled !== false && DATA_PRODUCING_STEP_TYPES.has(s.type) && s.id) {
      return s;
    }
  }
  return undefined;
}

function findMatchingParamName(
  argName: string,
  fields: readonly ParamFieldLike[],
): string | undefined {
  const argNorm = normalizeIdentifier(argName);
  return fields.find((f) => normalizeIdentifier(f.name) === argNorm)?.name;
}

function autoMapArgsForStep(
  args: Array<{ name: string; type?: string; required?: boolean }>,
  existingBindings: StepInputBindingLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
  nodes: readonly NodeLike[],
): StepInputBindingLike[] {
  const mapped: StepInputBindingLike[] = [...existingBindings];
  const isMapped = (argName: string) =>
    mapped.some(
      (b) => normalizeIdentifier(b.argName) === normalizeIdentifier(argName),
    );

  const pathParams = endpointData.pathParams || [];
  const queryParams = endpointData.queryParams || [];
  const bodyFields = endpointData.requestBody?.fields || [];
  const hasAuthNode = nodes.some((n) => n.type === "auth");
  const priorAuth = [...priorSteps]
    .reverse()
    .find((s) => s.type === "auth_verify" && s.enabled !== false && s.id);
  const lastDataStep = findLastDataStep(priorSteps);

  for (const arg of args) {
    if (!arg.name?.trim() || isMapped(arg.name)) continue;

    const paramMatch = findMatchingParamName(arg.name, pathParams);
    if (paramMatch) {
      mapped.push({
        argName: arg.name,
        source: { kind: "req_params", field: paramMatch },
      });
      continue;
    }

    const queryMatch = findMatchingParamName(arg.name, queryParams);
    if (queryMatch) {
      mapped.push({
        argName: arg.name,
        source: { kind: "req_query", field: queryMatch },
      });
      continue;
    }

    const argNorm = normalizeIdentifier(arg.name);
    if (
      priorAuth?.id &&
      (argNorm === "userid" ||
        argNorm === "createdby" ||
        argNorm === "authorid" ||
        argNorm === "ownerid")
    ) {
      mapped.push({
        argName: arg.name,
        source: { kind: "step_output", stepId: priorAuth.id, field: "userId" },
      });
      continue;
    }

    const bodyMatch = findMatchingParamName(arg.name, bodyFields);
    if (bodyMatch) {
      mapped.push({
        argName: arg.name,
        source: { kind: "req_body", field: bodyMatch },
      });
      continue;
    }

    if (
      (endpointData.requireAuth || hasAuthNode) &&
      (argNorm === "userid" ||
        argNorm === "createdby" ||
        argNorm === "authorid" ||
        argNorm === "ownerid")
    ) {
      mapped.push({
        argName: arg.name,
        source: { kind: "auth", field: "userId" },
      });
      continue;
    }

    if (lastDataStep?.id && arg.required !== false) {
      if (isWholeObjectArgName(arg.name)) {
        mapped.push({
          argName: arg.name,
          source: { kind: "step_output", stepId: lastDataStep.id },
        });
      }
    }
  }

  return mapped;
}

const AUTH_VERIFY_OUTPUT_FIELDS = [
  "id",
  "userId",
  "email",
  "name",
  "username",
  "role",
  "activeOrganizationId",
  "orgRole",
] as const;

function getPriorStepOutputFields(
  priorStep: PipelineStepLike,
  nodes: readonly NodeLike[],
): string[] {
  const fields: string[] = [];
  const pushField = (f?: string) => {
    const trimmed = f?.trim();
    if (trimmed && !fields.includes(trimmed)) fields.push(trimmed);
  };

  const outputSchema = priorStep.outputSchema as
    | Array<{ name?: string }>
    | undefined;
  if (Array.isArray(outputSchema)) {
    for (const f of outputSchema) pushField(f?.name);
  }

  if (priorStep.type === "auth_verify") {
    for (const f of AUTH_VERIFY_OUTPUT_FIELDS) pushField(f);
  }

  if (priorStep.type === "db_operation") {
    const { entity } = resolveDbOperationTargetEntity(priorStep, nodes);
    const cols = entity?.data?.columns as EntityColumnLike[] | undefined;
    if (Array.isArray(cols)) {
      for (const c of cols) pushField(c?.name);
    }
  }

  if (priorStep.type === "transform") {
    const returnSchema = (
      priorStep.functionRef as
        | { returnSchema?: Array<{ name?: string }> }
        | undefined
    )?.returnSchema;
    if (Array.isArray(returnSchema)) {
      for (const f of returnSchema) pushField(f?.name);
    }
  }

  return fields;
}

function normalizeStepOutputField(
  argName: string | undefined,
  rawField: string | undefined,
  priorStep: PipelineStepLike,
  nodes: readonly NodeLike[],
): string {
  const trimmed = (rawField || "").trim();
  const outputFields = getPriorStepOutputFields(priorStep, nodes);
  const findMatchingOutputField = (candidate: string): string | undefined => {
    const norm = normalizeIdentifier(candidate);
    if (!norm) return undefined;
    return outputFields.find((f) => normalizeIdentifier(f) === norm);
  };

  // Explicit whole-object markers -> "" (SmartPathInput renders "(whole <var>)")
  if (
    !trimmed ||
    /^\(whole\b/i.test(trimmed) ||
    trimmed.toLowerCase() === "whole" ||
    trimmed === "*" ||
    trimmed.toLowerCase() === "root"
  ) {
    if (!isWholeObjectArgName(argName) && argName) {
      const byArg = findMatchingOutputField(argName);
      if (byArg) return byArg;
    }
    return "";
  }

  // If the caller accidentally passed the prior step's name, outputVariable, id, or operationId
  // as `source.field`, resolve to a matching output field for `argName` or clear to "" (whole value).
  const trimmedNorm = normalizeIdentifier(trimmed);
  const isStepRefNoise =
    trimmedNorm === normalizeIdentifier(priorStep.name) ||
    trimmedNorm === normalizeIdentifier(priorStep.outputVariable) ||
    trimmedNorm === normalizeIdentifier(priorStep.id) ||
    trimmedNorm === normalizeIdentifier(priorStep.operationId) ||
    trimmedNorm === normalizeIdentifier(priorStep.functionRef?.name);

  if (isStepRefNoise) {
    const exactOutputField = findMatchingOutputField(trimmed);
    if (exactOutputField && !isWholeObjectArgName(argName)) {
      return exactOutputField;
    }
    if (!isWholeObjectArgName(argName) && argName) {
      const byArg = findMatchingOutputField(argName);
      if (byArg) return byArg;
    }
    return "";
  }

  // For whole-object target args (body/data/payload), keep "" unless trimmed is a real output field
  if (isWholeObjectArgName(argName)) {
    const matched = findMatchingOutputField(trimmed);
    return matched || "";
  }

  return findMatchingOutputField(trimmed) || trimmed;
}

function resolveStepInputBindings(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[],
): StepInputBindingLike[] {
  const rawBindings = Array.isArray(step.inputBindings) ? step.inputBindings : [];
  const lastDataStep = findLastDataStep(priorSteps);

  return rawBindings.map((b) => {
    if (b.source?.kind !== "step_output") return b;
    const resolvedStepId = resolvePriorStepId(
      b.source.stepId,
      priorSteps,
      legacyIdMap,
    );
    if (resolvedStepId) {
      const targetStep = priorSteps.find((s) => s.id === resolvedStepId);
      const normalizedField = targetStep
        ? normalizeStepOutputField(b.argName, b.source.field, targetStep, nodes)
        : (b.source.field ?? "");
      return {
        ...b,
        source: {
          ...b.source,
          stepId: resolvedStepId,
          field: normalizedField,
        },
      };
    }

    // If stepId was invalid/dangling and this is a whole-object binding on return_response/push_to_client,
    // fall back to the most recent prior data-producing step rather than leaving a broken stepId.
    if (
      (step.type === "return_response" || step.type === "push_to_client") &&
      isWholeObjectArgName(b.argName) &&
      lastDataStep?.id
    ) {
      const normalizedField = normalizeStepOutputField(
        b.argName,
        b.source.field,
        lastDataStep,
        nodes,
      );
      return {
        ...b,
        source: {
          ...b.source,
          stepId: lastDataStep.id,
          field: normalizedField,
        },
      };
    }

    // Do not leave a bogus/random stepId pointing to a non-existent or future step.
    return {
      ...b,
      source: {
        ...b.source,
        stepId: "",
      },
    };
  });
}

function configureAuthVerifyStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  headers: ParamFieldLike[],
): PipelineStepLike {
  const authNodes = nodes.filter((n) => n.type === "auth");
  const matchedAuth =
    (step.authVerifyAuthNodeId
      ? authNodes.find((n) => n.id === step.authVerifyAuthNodeId)
      : undefined) || authNodes[0];

  const bindings = [...(step.inputBindings || [])];
  const tokenIdx = bindings.findIndex((b) => {
    const lower = (b.argName || "").trim().toLowerCase();
    return lower === "token" || lower === "authtoken" || lower === "authorization";
  });

  if (tokenIdx === -1 || !isBindingConfigured(bindings[tokenIdx])) {
    const defaultTokenBinding: StepInputBindingLike = {
      argName: "token",
      source: { kind: "req_headers", field: "Authorization" },
    };
    if (tokenIdx === -1) {
      bindings.unshift(defaultTokenBinding);
    } else {
      bindings[tokenIdx] = defaultTokenBinding;
    }
    ensureHeaderField(headers, "Authorization", true);
  } else {
    const src = bindings[tokenIdx]?.source;
    if (src?.kind === "req_headers" && src.field?.trim()) {
      ensureHeaderField(headers, src.field.trim(), true);
    }
  }

  return {
    ...step,
    ...(matchedAuth ? { authVerifyAuthNodeId: matchedAuth.id } : {}),
    authVerifyMode: (step.authVerifyMode as string | undefined) || "auto",
    outputVariable: (step.outputVariable as string | undefined)?.trim() || "authUser",
    inputBindings: bindings,
  };
}

function configureTransformStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const candidates = nodes.filter(
    (n) => n.type === "transformer" || n.type === "transformer_ref",
  );
  const fnName = step.functionRef?.name || step.operationId || step.name;
  const fnNorm = normalizeIdentifier(fnName);

  const matchedNode = candidates.find(
    (n) =>
      (step.transformerNodeId && n.id === step.transformerNodeId) ||
      (fnNorm &&
        (normalizeIdentifier(String(n.data?.functionName || "")) === fnNorm ||
          normalizeIdentifier(String(n.data?.label || "")) === fnNorm)),
  );

  let masterNode = matchedNode;
  if (matchedNode?.type === "transformer_ref" && matchedNode.data?.transformerRef) {
    const master = nodes.find(
      (m) =>
        m.type === "transformer" && m.id === String(matchedNode.data?.transformerRef),
    );
    if (master) masterNode = master;
  }

  const inputSchema =
    (masterNode?.data?.inputSchema as
      | Array<{ name: string; type?: string; required?: boolean }>
      | undefined) ||
    (step.functionRef as { inputSchema?: Array<{ name: string; type?: string; required?: boolean }> } | undefined)
      ?.inputSchema ||
    [];

  const resolvedFnName =
    step.functionRef?.name ||
    (masterNode?.data?.functionName ? String(masterNode.data.functionName) : undefined) ||
    toVarName(step.name || "transform");

  const mappedBindings =
    inputSchema.length > 0
      ? autoMapArgsForStep(
          inputSchema,
          step.inputBindings || [],
          priorSteps,
          endpointData,
          nodes,
        )
      : step.inputBindings || [];

  return {
    ...step,
    ...(matchedNode ? { transformerNodeId: matchedNode.id } : {}),
    outputVariable:
      step.outputVariable?.trim() || toVarName(`${resolvedFnName}Result`) || "transformResult",
    functionRef: {
      ...(step.functionRef || {}),
      name: resolvedFnName,
      ...(masterNode?.data?.inputSchema
        ? { inputSchema: masterNode.data.inputSchema }
        : {}),
      ...(masterNode?.data?.returnSchema
        ? { returnSchema: masterNode.data.returnSchema }
        : {}),
    },
    inputBindings: mappedBindings,
  };
}

function configureRedisStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
): PipelineStepLike {
  const redisEntities = nodes.filter(
    (n) => n.type === "redis_schema" || n.type === "redis-cache",
  );
  const tableNorm = normalizeIdentifier(step.tableNodeId || step.name);
  const matched =
    (step.tableNodeId
      ? redisEntities.find((n) => n.id === step.tableNodeId)
      : undefined) ||
    redisEntities.find(
      (n) =>
        tableNorm &&
        (normalizeIdentifier(String(n.data?.tableName || "")) === tableNorm ||
          normalizeIdentifier(String(n.data?.label || "")) === tableNorm),
    );

  const redisInstance =
    (step.databaseId
      ? nodes.find((n) => n.id === step.databaseId && n.type === "redis_instance")
      : undefined) ||
    (matched?.data?.databaseId
      ? nodes.find((n) => n.id === String(matched.data?.databaseId))
      : undefined) ||
    nodes.find((n) => n.type === "redis_instance");

  return {
    ...step,
    ...(matched ? { tableNodeId: matched.id } : {}),
    ...(redisInstance ? { databaseId: redisInstance.id } : {}),
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(step.operationId || step.name || "redisResult"),
  };
}

function configureStorageStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
): PipelineStepLike {
  const storageNodes = nodes.filter((n) => n.type === "storage");
  const matchedStorage =
    (step.storageNodeId
      ? storageNodes.find((n) => n.id === step.storageNodeId)
      : undefined) || storageNodes[0];

  const buckets =
    (matchedStorage?.data?.buckets as Array<{ id?: string; name?: string }> | undefined) ||
    [];
  const matchedBucket =
    (step.bucketId
      ? buckets.find((b) => b.id === step.bucketId || b.name === step.bucketId)
      : undefined) || buckets[0];

  return {
    ...step,
    ...(matchedStorage ? { storageNodeId: matchedStorage.id } : {}),
    ...(matchedBucket?.id ? { bucketId: matchedBucket.id } : {}),
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(step.operationId || step.name || "storageResult"),
  };
}

function configureKafkaPublishStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
): PipelineStepLike {
  const brokerTypes = new Set([
    "kafka",
    "eventstream",
    "sqs",
    "redis-streams",
    "redis-pubsub",
    "queue",
    "pubsub",
  ]);
  const brokers = nodes.filter((n) => Boolean(n.type && brokerTypes.has(n.type)));
  const matchedBroker =
    (step.brokerNodeId
      ? brokers.find((n) => n.id === step.brokerNodeId)
      : undefined) || brokers[0];

  const resources: Array<{
    id?: string;
    name?: string;
    payloadSchema?: {
      fields?: Array<{ name?: string; type?: string; required?: boolean }>;
    };
  }> = [];

  if (matchedBroker?.data) {
    for (const key of ["topics", "streams", "queues", "channels"] as const) {
      const arr = matchedBroker.data[key];
      if (Array.isArray(arr)) {
        for (const r of arr) {
          if (r && typeof r === "object") resources.push(r as typeof resources[number]);
        }
      }
    }
  }

  const resNorm = normalizeIdentifier(
    String(step.messagingResourceId || step.operationId || step.name || ""),
  );
  const matchedResource =
    resources.find(
      (r) =>
        (step.messagingResourceId &&
          (r.id === step.messagingResourceId || r.name === step.messagingResourceId)) ||
        (resNorm &&
          (normalizeIdentifier(r.id) === resNorm ||
            normalizeIdentifier(r.name) === resNorm)),
    ) || (resources.length === 1 ? resources[0] : undefined);

  const schemaFields = (matchedResource?.payloadSchema?.fields || [])
    .filter((f): f is { name: string; type?: string; required?: boolean } =>
      Boolean(f.name?.trim()),
    )
    .map((f) => ({ name: f.name.trim(), type: f.type, required: f.required }));

  const mappedBindings =
    schemaFields.length > 0
      ? autoMapArgsForStep(
          schemaFields,
          step.inputBindings || [],
          priorSteps,
          endpointData,
          nodes,
        )
      : step.inputBindings || [];

  const fnName =
    step.functionRef?.name ||
    (matchedResource?.name ? `publish${toPascalCase(matchedResource.name)}` : undefined);

  return {
    ...step,
    ...(matchedBroker ? { brokerNodeId: matchedBroker.id } : {}),
    ...(matchedResource?.id ? { messagingResourceId: matchedResource.id } : {}),
    ...(fnName
      ? {
          functionRef: {
            ...(step.functionRef || {}),
            name: fnName,
          },
        }
      : {}),
    inputBindings: mappedBindings,
  };
}

function findMatchingEndpointSource(
  candidates: readonly string[],
  endpointData?: EndpointDataForBinding,
): string | undefined {
  if (!endpointData) return undefined;
  const normalizedCandidates = candidates.map((c) => normalizeIdentifier(c));
  const check = (
    fields: readonly ParamFieldLike[] | undefined,
    prefix: "body" | "params" | "query" | "headers",
  ): string | undefined => {
    for (const f of fields || []) {
      const norm = normalizeIdentifier(f.name);
      if (norm && normalizedCandidates.includes(norm)) {
        return `${prefix}.${f.name}`;
      }
    }
    return undefined;
  };
  return (
    check(endpointData.pathParams, "params") ||
    check(endpointData.requestBody?.fields, "body") ||
    check(endpointData.queryParams, "query") ||
    check(endpointData.headers, "headers")
  );
}

function configureLangGraphStep(
  step: PipelineStepLike,
  nodes: readonly NodeLike[],
  endpointData?: EndpointDataForBinding,
  serviceNode?: NodeLike,
): PipelineStepLike {
  const lgNodes = nodes.filter((n) => n.type === "langgraph");
  const nameNorm = normalizeIdentifier(step.name);
  const matched =
    (step.langGraphTargetNodeId
      ? lgNodes.find((n) => n.id === step.langGraphTargetNodeId)
      : undefined) ||
    lgNodes.find(
      (n) => nameNorm && normalizeIdentifier(String(n.data?.label || "")) === nameNorm,
    ) ||
    (lgNodes.length === 1 ? lgNodes[0] : undefined);

  const action = step.langGraphAction === "history" ? "history" : "invoke";
  const memoryCfg = matched?.data?.memoryConfig as
    | { enabled?: boolean; checkpointer?: string }
    | undefined;
  const hasMemory =
    memoryCfg?.enabled !== false && memoryCfg?.checkpointer !== "none";

  const inferredThreadIdSource =
    (typeof step.langGraphThreadIdSource === "string" &&
      step.langGraphThreadIdSource.trim()) ||
    findMatchingEndpointSource(
      ["threadId", "thread_id", "sessionId", "session_id", "conversationId", "conversation_id"],
      endpointData,
    ) ||
    (action === "history" ? "params.threadId" : undefined);

  if (action === "history") {
    return {
      ...step,
      ...(matched ? { langGraphTargetNodeId: matched.id } : {}),
      langGraphAction: "history",
      ...(inferredThreadIdSource
        ? { langGraphThreadIdSource: inferredThreadIdSource }
        : {}),
      langGraphHistoryFormat:
        step.langGraphHistoryFormat === "full_state"
          ? "full_state"
          : "chat_messages",
      outputVariable:
        step.outputVariable?.trim() ||
        toVarName(step.name || "chatHistory"),
    };
  }

  // Build state mapping from declared inputChannels / stateChannels if omitted
  const existingMapping =
    step.langGraphStateMapping &&
    typeof step.langGraphStateMapping === "object" &&
    !Array.isArray(step.langGraphStateMapping)
      ? { ...(step.langGraphStateMapping as Record<string, string>) }
      : {};

  const inputChannels =
    (matched?.data?.inputChannels as Array<{
      key?: string;
      type?: string;
      stateChannelKey?: string;
    }> | undefined) || [];

  for (const ch of inputChannels) {
    const channelKey = (ch.stateChannelKey || ch.key || "").trim();
    if (!channelKey || channelKey === "messages" || existingMapping[channelKey]) {
      continue;
    }
    const source = findMatchingEndpointSource(
      [ch.key || "", channelKey],
      endpointData,
    );
    if (source) {
      existingMapping[channelKey] = source;
    }
  }

  // Configure conversation messages if not explicitly set
  const existingMessagesCfg =
    step.langGraphMessagesConfig &&
    typeof step.langGraphMessagesConfig === "object"
      ? { ...(step.langGraphMessagesConfig as Record<string, unknown>) }
      : undefined;

  let resolvedMessagesConfig = existingMessagesCfg;
  if (!resolvedMessagesConfig) {
    const bulkSrc = findMatchingEndpointSource(["messages", "chatMessages"], endpointData);
    const userMsgSrc =
      findMatchingEndpointSource(
        ["message", "prompt", "query", "input", "content", "text", "userMessage"],
        endpointData,
      ) || existingMapping.message;
    const sysMsgSrc = findMatchingEndpointSource(
      ["systemPrompt", "systemMessage", "system_prompt"],
      endpointData,
    );
    if (bulkSrc) {
      resolvedMessagesConfig = {
        mode: "bulk",
        bulkMessagesSource: bulkSrc,
        operation: "append",
      };
    } else if (userMsgSrc) {
      resolvedMessagesConfig = {
        mode: "single",
        userMessageSource: userMsgSrc,
        ...(sysMsgSrc ? { systemMessageSource: sysMsgSrc } : {}),
        operation: "append",
      };
    }
  }

  const streamingEnabled = Boolean(step.langGraphStreamingEnabled);
  const defaultStreamProtocol = serviceNode?.data?.enableSse
    ? "sse"
    : serviceNode?.data?.enableWebSocket
      ? "websocket"
      : "sse";

  return {
    ...step,
    ...(matched ? { langGraphTargetNodeId: matched.id } : {}),
    langGraphAction: "invoke",
    ...(hasMemory && inferredThreadIdSource
      ? { langGraphThreadIdSource: inferredThreadIdSource }
      : typeof step.langGraphThreadIdSource === "string" && step.langGraphThreadIdSource.trim()
        ? { langGraphThreadIdSource: step.langGraphThreadIdSource.trim() }
        : {}),
    ...(Object.keys(existingMapping).length > 0
      ? { langGraphStateMapping: existingMapping }
      : {}),
    ...(resolvedMessagesConfig
      ? { langGraphMessagesConfig: resolvedMessagesConfig }
      : {}),
    ...(streamingEnabled
      ? {
          langGraphStreamingEnabled: true,
          langGraphStreamingProtocol:
            step.langGraphStreamingProtocol || defaultStreamProtocol,
          langGraphStreamModes:
            Array.isArray(step.langGraphStreamModes) &&
            step.langGraphStreamModes.length > 0
              ? step.langGraphStreamModes
              : ["messages"],
        }
      : {}),
    outputVariable:
      step.outputVariable?.trim() ||
      toVarName(
        (matched?.data?.label ? `${String(matched.data.label)}Result` : "") ||
          step.name ||
          "agentResult",
      ),
  };
}

function configurePushToClientStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  serviceNode?: NodeLike,
): PipelineStepLike {
  const defaultProtocol = serviceNode?.data?.enableWebSocket
    ? "WEBSOCKET"
    : serviceNode?.data?.enableSse
      ? "SSE"
      : "WEBSOCKET";

  const bindings = [...(step.inputBindings || [])];
  if (!bindings.some((b) => isBindingConfigured(b))) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      bindings.push({
        argName: "payload",
        source: { kind: "step_output", stepId: lastData.id },
      });
    }
  }

  return {
    ...step,
    clientDeliveryProtocol:
      (step.clientDeliveryProtocol as string | undefined) || defaultProtocol,
    inputBindings: bindings,
  };
}

function configureReturnResponseStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  endpointData: EndpointDataForBinding,
  nodes: readonly NodeLike[],
): PipelineStepLike {
  const method = String(endpointData.type || "GET").toUpperCase();
  const statusCode =
    typeof step.statusCode === "number"
      ? step.statusCode
      : method === "POST"
        ? 201
        : 200;

  let bindings = [...(step.inputBindings || [])];
  const hasConfiguredBinding = bindings.some((b) => isBindingConfigured(b));

  if (!hasConfiguredBinding) {
    const lastData = findLastDataStep(priorSteps);
    if (lastData?.id) {
      const responseFields = (
        endpointData as { responseBody?: { fields?: ParamFieldLike[] } }
      ).responseBody?.fields;
      const outputFields = getPriorStepOutputFields(lastData, nodes);
      if (
        Array.isArray(responseFields) &&
        responseFields.length > 0 &&
        outputFields.length > 0
      ) {
        const fieldBindings: StepInputBindingLike[] = [];
        for (const rf of responseFields) {
          if (!rf?.name?.trim() || isWholeObjectArgName(rf.name)) continue;
          const rfNorm = normalizeIdentifier(rf.name);
          const matchedOut = outputFields.find(
            (of) => normalizeIdentifier(of) === rfNorm,
          );
          if (matchedOut) {
            fieldBindings.push({
              argName: rf.name.trim(),
              source: {
                kind: "step_output",
                stepId: lastData.id,
                field: matchedOut,
              },
            });
          }
        }
        if (fieldBindings.length > 0) {
          bindings = fieldBindings;
        }
      }

      if (bindings.length === 0) {
        bindings = [
          {
            argName: "body",
            source: { kind: "step_output", stepId: lastData.id, field: "" },
          },
        ];
      }
    }
  }

  return {
    ...step,
    statusCode,
    responseMode: (step.responseMode as string | undefined) || "json",
    inputBindings: bindings,
  };
}

function processStepList(
  steps: PipelineStepLike[],
  outerScopeSteps: readonly PipelineStepLike[],
  nodes: readonly NodeLike[],
  endpointData: EndpointDataForBinding,
  headers: ParamFieldLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  serviceNode?: NodeLike,
): PipelineStepLike[] {
  const result: PipelineStepLike[] = [];

  for (const raw of steps) {
    const priorSteps = [...outerScopeSteps, ...result];
    let step: PipelineStepLike = {
      ...raw,
      inputBindings: resolveStepInputBindings(raw, priorSteps, legacyIdMap, nodes),
    };

    // Recursively process nested control-flow branches with outer scope
    const childOuter = [...priorSteps, step];
    if (Array.isArray(step.thenSteps)) {
      step.thenSteps = processStepList(
        step.thenSteps as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.elseSteps)) {
      step.elseSteps = processStepList(
        step.elseSteps as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.trySteps)) {
      step.trySteps = processStepList(
        step.trySteps as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.catchSteps)) {
      step.catchSteps = processStepList(
        step.catchSteps as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.loopBody)) {
      step.loopBody = processStepList(
        step.loopBody as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.cacheMissSteps)) {
      step.cacheMissSteps = processStepList(
        step.cacheMissSteps as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.switchDefault)) {
      step.switchDefault = processStepList(
        step.switchDefault as PipelineStepLike[],
        childOuter,
        nodes,
        endpointData,
        headers,
        legacyIdMap,
        serviceNode,
      );
    }
    if (Array.isArray(step.switchCases)) {
      step.switchCases = (
        step.switchCases as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
      ).map((c) => ({
        ...c,
        steps: Array.isArray(c.steps)
          ? processStepList(
              c.steps,
              childOuter,
              nodes,
              endpointData,
              headers,
              legacyIdMap,
              serviceNode,
            )
          : c.steps,
      }));
    }
    if (Array.isArray(step.parallelBranches)) {
      step.parallelBranches = (
        step.parallelBranches as Array<{ steps?: PipelineStepLike[]; [k: string]: unknown }>
      ).map((b) => ({
        ...b,
        steps: Array.isArray(b.steps)
          ? processStepList(
              b.steps,
              childOuter,
              nodes,
              endpointData,
              headers,
              legacyIdMap,
              serviceNode,
            )
          : b.steps,
      }));
    }

    switch (step.type) {
      case "auth_verify":
        step = configureAuthVerifyStep(step, nodes, headers);
        break;
      case "transform":
        step = configureTransformStep(step, nodes, priorSteps, endpointData);
        break;
      case "redis_operation":
        step = configureRedisStep(step, nodes);
        break;
      case "storage_operation":
        step = configureStorageStep(step, nodes);
        break;
      case "kafka_publish":
        step = configureKafkaPublishStep(step, nodes, priorSteps, endpointData);
        break;
      case "langgraph_invoke":
        step = configureLangGraphStep(step, nodes, endpointData, serviceNode);
        break;
      case "push_to_client":
        step = configurePushToClientStep(step, priorSteps, serviceNode);
        break;
      case "return_response":
        step = configureReturnResponseStep(step, priorSteps, endpointData, nodes);
        break;
      default:
        break;
    }

    for (const b of step.inputBindings || []) {
      if (b.source?.kind === "req_headers" && b.source.field?.trim()) {
        ensureHeaderField(headers, b.source.field.trim(), true);
      }
    }

    result.push(step);
  }

  return result;
}

/**
 * Normalizes, resolves, and enriches all `pipelineSteps` for an endpoint:
 * 1. Assigns stable step IDs (preserving existing step IDs on updates).
 * 2. Resolves `step_output.stepId` references against actual prior steps (supporting
 *    step names, `outputVariable`s, operation names, types, and 1-based indices) and
 *    prevents dangling/random `stepId` references.
 * 3. Determines and populates step-type-specific config (`auth_verify`, `db_operation`,
 *    `transform`, `redis_operation`, `storage_operation`, `kafka_publish`,
 *    `langgraph_invoke`, `push_to_client`, `return_response`) and syncs required headers.
 */
export function enrichEndpointPipelineSteps<T extends EndpointDataForBinding>(
  endpointData: T,
  nodes: readonly NodeLike[],
  options?: {
    existingSteps?: readonly PipelineStepLike[];
    serviceNode?: NodeLike;
  },
): T {
  const rawSteps = Array.isArray(endpointData.pipelineSteps)
    ? endpointData.pipelineSteps
    : [];
  if (rawSteps.length === 0) return endpointData;

  const usedIds = new Set<string>();
  const legacyIdMap = new Map<string, string>();
  const existingSteps = options?.existingSteps || [];

  const withIds = rawSteps.map((s) =>
    assignStepIdentity(s, existingSteps, usedIds, legacyIdMap),
  );

  const headers: ParamFieldLike[] = [...(endpointData.headers || [])];
  const configuredSteps = processStepList(
    withIds,
    [],
    nodes,
    endpointData,
    headers,
    legacyIdMap,
    options?.serviceNode,
  );

  return enrichEndpointDbOperationSteps(
    {
      ...endpointData,
      headers,
      pipelineSteps: configuredSteps,
    },
    nodes,
  );
}
