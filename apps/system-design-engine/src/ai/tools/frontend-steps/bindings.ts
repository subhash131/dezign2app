import { generateCanvasId, type HookItem, type SectionHookRef } from "@workspace/canvas";
import type {
  EndpointLikeRecord,
  EventTargetRef,
  FrontendActionStepLike,
  FrontendFieldSource,
  FrontendStepContext,
} from "@workspace/types";
import { normalizeIdentifier } from "../dbOperationBindings";
import { findMatchingServiceEndpointForApiCall } from "../shared";

export interface EnrichFrontendStepContext extends FrontendStepContext {
  pageNodeId?: string;
  sectionId?: string;
  sectionLocalHooks?: ReadonlyArray<HookItem>;
  pageLocalHooks?: ReadonlyArray<HookItem>;
  sectionHookRefs?: ReadonlyArray<SectionHookRef>;
  actionEvent?: string;
  defaultTargetRef?: EventTargetRef;
  priorSteps?: readonly FrontendActionStepLike[];
}

export const DATA_PRODUCING_FRONTEND_STEP_TYPES = new Set([
  "api_call",
  "transform",
  "auth",
  "storage_put",
  "websocket_emit",
  "webrtc_emit",
  "variable",
]);

/**
 * Resolves a `prev_response.stepId` (or `presignedUrlSource.stepId` / `responseSource.stepId`)
 * against available prior steps in the same action.
 */
export function resolvePriorFrontendStepId(
  rawRef: string | undefined,
  priorSteps: readonly FrontendActionStepLike[],
): string | undefined {
  if (priorSteps.length === 0) return undefined;
  const cleaned = (rawRef || "").trim().replace(/^step:/i, "");

  if (!cleaned) {
    const lastProducer = [...priorSteps]
      .reverse()
      .find((s) => DATA_PRODUCING_FRONTEND_STEP_TYPES.has(s.type) && s.id);
    return lastProducer?.id || priorSteps[priorSteps.length - 1]?.id;
  }

  const exactId = priorSteps.find((s) => s.id === cleaned);
  if (exactId?.id) return exactId.id;

  const norm = normalizeIdentifier(cleaned);

  const byVar =
    priorSteps.find(
      (s) => s.outputVariable === cleaned || s.authOutputVariable === cleaned,
    ) ||
    priorSteps.find(
      (s) =>
        norm &&
        (normalizeIdentifier(s.outputVariable) === norm ||
          normalizeIdentifier(s.authOutputVariable as string | undefined) === norm),
    );
  if (byVar?.id) return byVar.id;

  const byName =
    priorSteps.find((s) => s.name === cleaned) ||
    priorSteps.find((s) => norm && normalizeIdentifier(s.name) === norm);
  if (byName?.id) return byName.id;

  const byTarget = priorSteps.find(
    (s) =>
      norm &&
      (normalizeIdentifier(s.endpointId as string | undefined) === norm ||
        normalizeIdentifier(s.route) === norm ||
        normalizeIdentifier(s.transformerName as string | undefined) === norm ||
        normalizeIdentifier(s.functionRef?.name) === norm ||
        normalizeIdentifier(s.authOperation as string | undefined) === norm),
  );
  if (byTarget?.id) return byTarget.id;

  const reversed = [...priorSteps].reverse();
  const byType = reversed.find((s) => normalizeIdentifier(s.type) === norm);
  if (byType?.id) return byType.id;

  const idxMatch = cleaned.match(/^(?:step[-_]?)?(\d+)$/i);
  if (idxMatch?.[1]) {
    const oneBased = Number.parseInt(idxMatch[1], 10);
    if (oneBased >= 1 && oneBased <= priorSteps.length) {
      return priorSteps[oneBased - 1]?.id;
    }
  }

  // Token-overlap match for descriptive LLM step IDs (e.g. "step-create-channel-api" -> POST /api/channels)
  const GENERIC_REF_TOKENS = new Set([
    "step",
    "prev",
    "previous",
    "prior",
    "response",
    "res",
    "result",
    "output",
    "data",
  ]);
  const tokenize = (val: unknown): string[] =>
    typeof val === "string"
      ? val
          .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 2 && !GENERIC_REF_TOKENS.has(t))
      : [];

  const refTokens = new Set(tokenize(cleaned));
  const dataProducers = priorSteps.filter(
    (s) => DATA_PRODUCING_FRONTEND_STEP_TYPES.has(s.type) && s.id,
  );
  const pool = dataProducers.length > 0 ? dataProducers : priorSteps.filter((s) => s.id);

  if (refTokens.size > 0 && pool.length > 0) {
    let bestScore = 0;
    let bestStep: FrontendActionStepLike | undefined;
    let tie = false;

    for (const candidate of pool) {
      const candidateTokens = new Set<string>([
        ...tokenize(candidate.id),
        ...tokenize(candidate.name),
        ...tokenize(candidate.outputVariable),
        ...tokenize(candidate.authOutputVariable),
        ...tokenize(candidate.route),
        ...tokenize(candidate.method),
        ...tokenize(candidate.transformerName),
        ...tokenize(candidate.functionRef?.name),
        ...tokenize(candidate.authOperation),
        ...tokenize(candidate.type),
        ...(candidate.type === "api_call" ? ["api", "request", "fetch"] : []),
      ]);
      let score = 0;
      for (const rt of refTokens) {
        if (
          candidateTokens.has(rt) ||
          (rt.endsWith("s") && candidateTokens.has(rt.slice(0, -1))) ||
          candidateTokens.has(`${rt}s`)
        ) {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestStep = candidate;
        tie = false;
      } else if (score > 0 && score === bestScore) {
        tie = true;
      }
    }

    if (bestStep?.id && !tie) {
      return bestStep.id;
    }
  }

  // If there is a single data-producing prior step, any unresolved descriptive ref maps to it.
  if (dataProducers.length === 1 && dataProducers[0]?.id) {
    return dataProducers[0].id;
  }

  return undefined;
}

function collectJsonFieldPaths(
  obj: unknown,
  prefix = "",
  out: string[] = [],
): string[] {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (!out.includes(full)) out.push(full);
    if (val && typeof val === "object" && !Array.isArray(val)) {
      collectJsonFieldPaths(val, full, out);
    }
  }
  return out;
}

export function getPriorFrontendStepOutputFields(
  priorStep: FrontendActionStepLike,
  ctx: Pick<EnrichFrontendStepContext, "nodes" | "endpoints">,
): string[] {
  const fields: string[] = [];
  const push = (f?: string) => {
    const t = f?.trim();
    if (t && !fields.includes(t)) fields.push(t);
  };

  if (priorStep.type === "api_call") {
    const ep = findMatchingServiceEndpointForApiCall(
      priorStep as Record<string, unknown>,
      ctx.nodes,
      ctx.endpoints,
    ) as (EndpointLikeRecord & {
      responseBody?: { fields?: Array<{ name?: string }>; rawJson?: string };
      responseFields?: Array<{ name?: string }>;
    }) | undefined;
    if (ep) {
      for (const f of ep.responseBody?.fields || []) push(f?.name);
      for (const rf of ep.responseFields || []) push(rf?.name);
      if (typeof ep.responseBody?.rawJson === "string" && ep.responseBody.rawJson.trim()) {
        try {
          const parsed = JSON.parse(ep.responseBody.rawJson);
          for (const p of collectJsonFieldPaths(parsed)) push(p);
        } catch {
          // ignore invalid rawJson
        }
      }
    }
  } else if (priorStep.type === "transform") {
    const trId =
      typeof priorStep.transformerNodeId === "string"
        ? priorStep.transformerNodeId
        : undefined;
    const fnName = priorStep.functionRef?.name;
    const trNode = ctx.nodes.find(
      (n) =>
        n.type === "transformer" &&
        ((trId && n.id === trId) ||
          (fnName && (n.data?.functionName === fnName || n.data?.label === fnName))),
    );
    if (
      trNode?.data?.returnSchemaMode === "raw_json" &&
      typeof trNode.data?.returnSchemaRawJson === "string"
    ) {
      try {
        const parsed = JSON.parse(trNode.data.returnSchemaRawJson);
        for (const p of collectJsonFieldPaths(parsed)) push(p);
      } catch {
        // ignore invalid rawJson
      }
    }
    const returnSchema = Array.isArray(trNode?.data?.returnSchema)
      ? (trNode.data.returnSchema as Array<{ name?: string }>)
      : priorStep.functionRef?.returnSchema;
    if (Array.isArray(returnSchema)) {
      for (const f of returnSchema) push((f as { name?: string })?.name);
    }
  } else if (priorStep.type === "auth") {
    for (const f of [
      "data",
      "data.user",
      "data.user.id",
      "data.user.email",
      "data.user.name",
      "data.session",
      "data.session.id",
      "data.session.token",
      "data.session.userId",
      "data.session.activeOrganizationId",
      "user",
      "session",
      "error",
      "error.message",
      "error.code",
    ]) {
      push(f);
    }
  } else if (priorStep.type === "storage_put") {
    for (const f of [
      "presignedUrl",
      "signedUrl",
      "uploadUrl",
      "downloadUrl",
      "url",
      "fileUrl",
      "data.presignedUrl",
      "data.url",
      "key",
      "fileKey",
      "id",
    ]) {
      push(f);
    }
  } else if (priorStep.type === "websocket_emit" || priorStep.type === "webrtc_emit") {
    const fnReturn = priorStep.functionRef?.returnSchema;
    if (Array.isArray(fnReturn) && fnReturn.length > 0) {
      for (const f of fnReturn) push((f as { name?: string })?.name);
    } else {
      push("emitted");
      push("event");
    }
  }

  return fields;
}

export function normalizePrevResponseFieldPath(
  rawFieldPath: string | undefined,
  priorStep: FrontendActionStepLike | undefined,
  ctx: Pick<EnrichFrontendStepContext, "nodes" | "endpoints">,
): string {
  const trimmed = (rawFieldPath || "").trim();
  if (!trimmed || !priorStep) return trimmed;

  const knownFields = getPriorFrontendStepOutputFields(priorStep, ctx);
  const findMatch = (candidate: string): string | undefined => {
    const lower = candidate.trim().toLowerCase();
    return knownFields.find((f) => f.toLowerCase() === lower);
  };

  const directMatch = findMatch(trimmed);
  if (directMatch) return directMatch;

  // Strip redundant step prefix (e.g. `step.id`, `response.data`, `<outputVariable>.id`)
  const prefixes = [
    "step.",
    "response.",
    "res.",
    "result.",
    ...(priorStep.outputVariable ? [`${priorStep.outputVariable}.`] : []),
    ...(priorStep.authOutputVariable ? [`${String(priorStep.authOutputVariable)}.`] : []),
  ];
  for (const prefix of prefixes) {
    if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
      const rest = trimmed.slice(prefix.length).trim();
      const restMatch = findMatch(rest);
      if (restMatch) return restMatch;
    }
  }

  return trimmed;
}

export function resolveFrontendPrevResponseSource(
  source: { kind: string; stepId?: unknown; fieldPath?: unknown; field?: unknown },
  ctx: EnrichFrontendStepContext,
): FrontendFieldSource {
  const priorSteps = ctx.priorSteps ?? [];
  const rawStepId =
    typeof source.stepId === "string" ? source.stepId : undefined;
  const resolvedStepId =
    resolvePriorFrontendStepId(rawStepId, priorSteps) ??
    (rawStepId || "");
  const matchedPrior = resolvedStepId
    ? priorSteps.find((s) => s.id === resolvedStepId)
    : undefined;
  const rawFieldPath =
    typeof source.fieldPath === "string"
      ? source.fieldPath
      : typeof source.field === "string"
        ? source.field
        : "";
  const normalizedFieldPath = normalizePrevResponseFieldPath(
    rawFieldPath,
    matchedPrior,
    ctx,
  );
  return {
    kind: "prev_response",
    stepId: resolvedStepId,
    fieldPath: normalizedFieldPath,
  };
}

function findMatchingFrontendStateVar(
  fieldName: string,
  ctx: EnrichFrontendStepContext,
): FrontendFieldSource | undefined {
  const norm = normalizeIdentifier(fieldName);
  if (!norm) return undefined;

  const localHooks = [
    ...(ctx.sectionLocalHooks ?? []),
    ...(ctx.pageLocalHooks ?? []),
  ];
  const matchedHook = localHooks.find((h) => {
    const clean = h.name.trim().replace(/^use(?=[A-Z_])/, "");
    return (
      normalizeIdentifier(h.name) === norm ||
      (clean && normalizeIdentifier(clean) === norm)
    );
  });
  if (matchedHook) {
    const cleanKey = matchedHook.name.trim().replace(/^use(?=[A-Z_])/, "");
    const stateKey =
      cleanKey && cleanKey !== matchedHook.name.trim()
        ? cleanKey.charAt(0).toLowerCase() + cleanKey.slice(1)
        : matchedHook.name.trim();
    return { kind: "state_var", sourceType: "local", stateKey };
  }

  const matchedSectionState = (ctx.sectionStates ?? []).find(
    (s) => s.name && normalizeIdentifier(s.name) === norm,
  ) as
    | { name?: string; storeNodeId?: string; storeId?: string; storeName?: string }
    | undefined;
  if (matchedSectionState?.name) {
    const storeNodeId = matchedSectionState.storeNodeId || matchedSectionState.storeId;
    return {
      kind: "state_var",
      stateKey: matchedSectionState.name,
      sourceType: storeNodeId || matchedSectionState.storeName ? "store" : "local",
      ...(storeNodeId ? { storeNodeId } : {}),
      ...(matchedSectionState.storeName ? { storeName: matchedSectionState.storeName } : {}),
    };
  }

  for (const node of ctx.nodes) {
    if (node.type !== "state_store") continue;
    const fields = Array.isArray(node.data?.fields)
      ? (node.data.fields as Array<{ name?: string }>)
      : [];
    const matchedField = fields.find((f) => f.name && normalizeIdentifier(f.name) === norm);
    if (matchedField?.name) {
      const storeName = String(node.data?.storeName || node.data?.label || "").trim();
      return {
        kind: "state_var",
        stateKey: matchedField.name,
        sourceType: "store",
        storeNodeId: node.id,
        ...(storeName ? { storeName } : {}),
      };
    }
  }

  return undefined;
}

export function autoMatchFrontendRequestFieldSource(
  fieldName: string,
  slot: string,
  ctx: EnrichFrontendStepContext,
): FrontendFieldSource | undefined {
  const norm = normalizeIdentifier(fieldName);
  if (!norm) return undefined;

  if (slot === "header") {
    if (
      norm === "authorization" ||
      norm === "authbearerheader" ||
      norm === "authtoken"
    ) {
      return { kind: "auth_token", tokenType: "session" };
    }
    return undefined;
  }

  const pageNode = ctx.pageNodeId
    ? ctx.nodes.find((n) => n.id === ctx.pageNodeId && n.type === "webPage")
    : undefined;
  const pagePathParams = Array.isArray(pageNode?.data?.pathParams)
    ? (pageNode.data.pathParams as Array<{ name?: string }>)
    : [];
  const pageQueryParams = Array.isArray(pageNode?.data?.queryParams)
    ? (pageNode.data.queryParams as Array<{ name?: string }>)
    : [];

  if (slot === "path_param") {
    const matchedRouteParam = pagePathParams.find(
      (p) => p?.name && normalizeIdentifier(p.name) === norm,
    );
    if (matchedRouteParam?.name) {
      return { kind: "route_param", paramName: matchedRouteParam.name };
    }
  }

  if (slot === "query_param") {
    const matchedQueryParam = pageQueryParams.find(
      (q) => q?.name && normalizeIdentifier(q.name) === norm,
    );
    if (matchedQueryParam?.name) {
      return { kind: "query_param", paramName: matchedQueryParam.name };
    }
  }

  const matchedState = findMatchingFrontendStateVar(fieldName, ctx);
  if (matchedState) return matchedState;

  // Check prior producer steps for a matching output field
  const priorSteps = [...(ctx.priorSteps ?? [])].reverse();
  for (const ps of priorSteps) {
    if (!ps.id) continue;
    const outputFields = getPriorFrontendStepOutputFields(ps, ctx);
    const matchedOut = outputFields.find((f) => normalizeIdentifier(f) === norm);
    if (matchedOut) {
      return {
        kind: "prev_response",
        stepId: ps.id,
        fieldPath: matchedOut,
      };
    }
  }

  return undefined;
}

export function resolveApiCallRequestBindings(
  step: FrontendActionStepLike,
  matchedEp:
    | (EndpointLikeRecord & {
        headers?: Array<{ name?: string }>;
        pathParams?: Array<{ name?: string; required?: boolean }>;
        queryParams?: Array<{ name?: string; required?: boolean }>;
        requestBody?: {
          fields?: Array<{ name?: string; required?: boolean }>;
          rawJson?: string;
        };
        requireAuth?: boolean;
      })
    | undefined,
  ctx: EnrichFrontendStepContext,
  normalizeSource: (
    src: FrontendFieldSource | { kind: string; [k: string]: unknown } | undefined,
    ctx: EnrichFrontendStepContext,
  ) => FrontendFieldSource | undefined,
): Array<{
  id: string;
  slot: string;
  targetField: string;
  source: { kind: string; [k: string]: unknown };
}> {
  const endpointHeaders = matchedEp?.headers || [];
  const endpointPathParams = matchedEp?.pathParams || [];
  const endpointQueryParams = matchedEp?.queryParams || [];
  const endpointBodyFields = matchedEp?.requestBody?.fields || [];

  const canonicalizeTargetField = (slot: string, rawField: string): string => {
    const trimmed = rawField.trim();
    const norm = normalizeIdentifier(trimmed);
    if (!norm) return trimmed;
    const pool =
      slot === "header"
        ? endpointHeaders
        : slot === "path_param"
          ? endpointPathParams
          : slot === "query_param"
            ? endpointQueryParams
            : endpointBodyFields;
    const match = pool.find((p) => p?.name && normalizeIdentifier(p.name) === norm);
    if (match?.name) return match.name;

    if (slot === "body" && typeof matchedEp?.requestBody?.rawJson === "string") {
      try {
        const parsed = JSON.parse(matchedEp.requestBody.rawJson);
        const paths = collectJsonFieldPaths(parsed);
        const jsonMatch = paths.find((p) => normalizeIdentifier(p) === norm);
        if (jsonMatch) return jsonMatch;
      } catch {
        // ignore invalid rawJson
      }
    }
    return trimmed;
  };

  if (Array.isArray(step.requestBindings)) {
    return step.requestBindings.map((b) => {
      const slot = b.slot || "body";
      const targetField = canonicalizeTargetField(slot, b.targetField || "");
      const source = normalizeSource(b.source, ctx) || b.source;
      return {
        ...b,
        id: b.id || generateCanvasId("bind"),
        slot,
        targetField,
        source,
      };
    });
  }

  if (!matchedEp) return [];

  // Auto-populate missing slot bindings when requestBindings was omitted
  const autoBindings: Array<{
    id: string;
    slot: string;
    targetField: string;
    source: { kind: string; [k: string]: unknown };
  }> = [];

  if (matchedEp.requireAuth === true) {
    autoBindings.push({
      id: generateCanvasId("bind"),
      slot: "header",
      targetField: "Authorization",
      source: { kind: "auth_token", tokenType: "session" },
    });
  }
  for (const p of endpointPathParams) {
    if (!p?.name) continue;
    const matched = autoMatchFrontendRequestFieldSource(p.name, "path_param", ctx);
    if (matched) {
      autoBindings.push({
        id: generateCanvasId("bind"),
        slot: "path_param",
        targetField: p.name,
        source: matched,
      });
    }
  }
  for (const q of endpointQueryParams) {
    if (!q?.name) continue;
    const matched = autoMatchFrontendRequestFieldSource(q.name, "query_param", ctx);
    if (matched) {
      autoBindings.push({
        id: generateCanvasId("bind"),
        slot: "query_param",
        targetField: q.name,
        source: matched,
      });
    }
  }
  for (const f of endpointBodyFields) {
    if (!f?.name) continue;
    const matched = autoMatchFrontendRequestFieldSource(f.name, "body", ctx);
    if (matched) {
      autoBindings.push({
        id: generateCanvasId("bind"),
        slot: "body",
        targetField: f.name,
        source: matched,
      });
    }
  }

  return autoBindings;
}
