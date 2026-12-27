import type {
  BindingCheckItem,
  BindingCheckSource,
  Endpoint,
  PipelineStepDraft,
  StepBinding,
} from "../types";
import {
  extractEndpointPathParams,
  extractEndpointQueryParams,
} from "../utils";
import {
  collectSourcesFromConditionExpr,
  collectStepBindingSources,
  flattenAllPipelineSteps,
  isWholeObjectBindingArg,
  parseSchemaJsonObject,
} from "./bindingsAndTree";
import type {
  DeclaredSchemaPath,
  ValidationEndpointLike,
  ValidationStepLike,
} from "./types";

export const AUTH_USER_FIELD_CONTRACTS: Readonly<
  Record<string, { tsType: string; isArray: boolean; isOptional: boolean }>
> = {
  id: { tsType: "string", isArray: false, isOptional: false },
  userId: { tsType: "string", isArray: false, isOptional: false },
  username: { tsType: "string", isArray: false, isOptional: false },
  role: { tsType: "string", isArray: false, isOptional: false },
  activeOrganizationId: { tsType: "string", isArray: false, isOptional: true },
  orgRole: { tsType: "string", isArray: false, isOptional: true },
  email: { tsType: "string", isArray: false, isOptional: true },
  name: { tsType: "string", isArray: false, isOptional: true },
  sessionToken: { tsType: "string", isArray: false, isOptional: true },
  expiresAt: { tsType: "number", isArray: false, isOptional: true },
};

export function isHttpEndpointTarget(
  endpoint?: ValidationEndpointLike,
): endpoint is Endpoint {
  if (!endpoint) return false;
  if (
    "variant" in endpoint &&
    (endpoint as { variant?: string }).variant === "consume"
  ) {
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
    return {
      kind: "req_body",
      field: trimmed === "body" ? "" : trimmed.slice(5),
    };
  }
  if (trimmed === "event" || trimmed.startsWith("event.")) {
    return {
      kind: "req_body",
      field: trimmed === "event" ? "" : trimmed.slice(6),
    };
  }
  if (trimmed === "params" || trimmed.startsWith("params.")) {
    return {
      kind: "req_params",
      field: trimmed === "params" ? "" : trimmed.slice(7),
    };
  }
  if (trimmed === "query" || trimmed.startsWith("query.")) {
    return {
      kind: "req_query",
      field: trimmed === "query" ? "" : trimmed.slice(6),
    };
  }
  if (trimmed === "headers" || trimmed.startsWith("headers.")) {
    return {
      kind: "req_headers",
      field: trimmed === "headers" ? "" : trimmed.slice(8),
    };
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
    const val = trimmed.startsWith("inline:")
      ? trimmed.slice(7).trim()
      : trimmed;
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
      if (
        src.kind === "req_headers" &&
        (src.field || "").trim().toLowerCase() === target
      ) {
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

export function isObjectContainerType(typeName?: string): boolean {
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

export function collectObjectPathsRecursive(
  obj: object,
  prefix: string,
  out: DeclaredSchemaPath[],
): void {
  for (const [key, val] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const isNestedObj =
      val !== null && typeof val === "object" && !Array.isArray(val);
    out.push({ path: fullPath, isObjectContainer: isNestedObj });
    if (isNestedObj) {
      collectObjectPathsRecursive(val, fullPath, out);
    }
  }
}

export function getDeclaredBodySchemaPaths(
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
    if (parsed) {
      collectObjectPathsRecursive(parsed, "", paths);
    }
  }
  return paths;
}

export function matchesDeclaredPath(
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

  if (src.kind === "auth") {
    if (!field || !isHttpEndpointTarget(endpoint)) return null;
    if (!Object.prototype.hasOwnProperty.call(AUTH_USER_FIELD_CONTRACTS, field)) {
      return `AuthUser field "${field}" is not declared on AuthUser (typed as string | number | boolean | null | undefined).`;
    }
    return null;
  }

  return null;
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
    const err = getEndpointSourceFieldError(b.source, endpoint, {
      allowWholeBody,
    });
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
  if (Array.isArray(s.cacheMiss?.writeBackInputBindings)) {
    for (const b of s.cacheMiss.writeBackInputBindings) {
      checkBinding(b);
    }
  }

  if (s.variableSource) {
    const err = getEndpointSourceFieldError(s.variableSource, endpoint, {
      allowWholeBody: true,
    });
    if (err) {
      pushIssue(
        s.outputVariable?.trim() ? `${s.outputVariable.trim()}: ${err}` : err,
      );
    }
  }
  if (s.switchSource) {
    const err = getEndpointSourceFieldError(s.switchSource, endpoint, {
      allowWholeBody: false,
    });
    if (err) pushIssue(err);
  }
  if (s.loopSource) {
    const err = getEndpointSourceFieldError(s.loopSource, endpoint, {
      allowWholeBody: true,
    });
    if (err) pushIssue(err);
  }

  const exprSources: BindingCheckSource[] = [];
  if (s.conditionExpr) collectSourcesFromConditionExpr(s.conditionExpr, exprSources);
  if (s.runIf) collectSourcesFromConditionExpr(s.runIf, exprSources);
  if (s.loopConditionExpr) {
    collectSourcesFromConditionExpr(s.loopConditionExpr, exprSources);
  }
  for (const src of exprSources) {
    const err = getEndpointSourceFieldError(src, endpoint, {
      allowWholeBody: true,
    });
    if (err) pushIssue(err);
  }

  return issues;
}
