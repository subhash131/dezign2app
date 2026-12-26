import {
  generateCanvasId,
  getPriorStepDeclaredOutputPaths,
  type PipelineStepDraft,
} from "@workspace/canvas";
import type {
  EndpointDataForBinding,
  NodeLike,
  ParamFieldLike,
  PipelineStepLike,
  SourceRefLike,
  StepInputBindingLike,
} from "@workspace/types";
import { normalizeIdentifier } from "../dbOperationBindings";

export const DATA_PRODUCING_STEP_TYPES = new Set([
  "db_operation",
  "transform",
  "redis_operation",
  "storage_operation",
  "external_call",
  "service_call",
  "langgraph_invoke",
  "payments_operation",
  "email_send",
  "variable",
]);

const WHOLE_OBJECT_ARG_NAMES = new Set([
  "",
  "body",
  "payload",
  "data",
  "_spread",
]);

export function isWholeObjectArgName(argName: string | undefined): boolean {
  return WHOLE_OBJECT_ARG_NAMES.has((argName || "").trim().toLowerCase());
}

export function ensureHeaderField(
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

  const exactId = priorSteps.find((s) => s.id === cleaned);
  if (exactId?.id) return exactId.id;

  const remapped = legacyIdMap?.get(cleaned);
  if (remapped) {
    const byRemapped = priorSteps.find((s) => s.id === remapped);
    if (byRemapped?.id) return byRemapped.id;
  }

  const norm = normalizeIdentifier(cleaned);

  const byVar =
    priorSteps.find((s) => s.outputVariable === cleaned) ||
    priorSteps.find((s) => norm && normalizeIdentifier(s.outputVariable) === norm);
  if (byVar?.id) return byVar.id;

  const byName =
    priorSteps.find((s) => s.name === cleaned) ||
    priorSteps.find((s) => norm && normalizeIdentifier(s.name) === norm);
  if (byName?.id) return byName.id;

  const byOp = priorSteps.find(
    (s) =>
      norm &&
      (normalizeIdentifier(s.operationId) === norm ||
        normalizeIdentifier(s.functionRef?.name) === norm),
  );
  if (byOp?.id) return byOp.id;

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

  return undefined;
}

export function findLastDataStep(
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

export function autoMapArgsForStep(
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

    let matchedPriorStep: { stepId: string; field: string } | undefined;
    for (let i = priorSteps.length - 1; i >= 0; i--) {
      const candidate = priorSteps[i]!;
      if (candidate.enabled === false || !candidate.id) continue;
      if (
        !DATA_PRODUCING_STEP_TYPES.has(candidate.type) &&
        candidate.type !== "auth_verify"
      ) {
        continue;
      }
      const outFields = getPriorStepOutputFields(candidate, nodes);
      const found = outFields.find((f) => normalizeIdentifier(f) === argNorm);
      if (found) {
        matchedPriorStep = { stepId: candidate.id, field: found };
        break;
      }
    }
    if (matchedPriorStep) {
      mapped.push({
        argName: arg.name,
        source: {
          kind: "step_output",
          stepId: matchedPriorStep.stepId,
          field: matchedPriorStep.field,
        },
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

    if (lastDataStep?.id && arg.required !== false && isWholeObjectArgName(arg.name)) {
      mapped.push({
        argName: arg.name,
        source: { kind: "step_output", stepId: lastDataStep.id },
      });
    }
  }

  return mapped;
}

export function getPriorStepOutputFields(
  priorStep: PipelineStepLike,
  nodes: readonly NodeLike[],
): string[] {
  const declared = getPriorStepDeclaredOutputPaths(
    priorStep as unknown as PipelineStepDraft,
    nodes,
  );
  return declared.paths.map((p) => p.path);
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

  if (isWholeObjectArgName(argName)) {
    const matched = findMatchingOutputField(trimmed);
    return matched || "";
  }

  return findMatchingOutputField(trimmed) || trimmed;
}

export function resolveSourceRefStepId(
  src: SourceRefLike | undefined,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[] = [],
  argName?: string,
): SourceRefLike | undefined {
  if (!src || src.kind !== "step_output") return src;
  const resolvedStepId = resolvePriorStepId(src.stepId, priorSteps, legacyIdMap);
  if (!resolvedStepId) {
    return {
      ...src,
      stepId: "",
    };
  }
  const targetStep = priorSteps.find((s) => s.id === resolvedStepId);
  const normalizedField = targetStep
    ? normalizeStepOutputField(argName, src.field, targetStep, nodes)
    : (src.field ?? "");
  return {
    ...src,
    stepId: resolvedStepId,
    field: normalizedField,
  };
}

export function resolveBindingList(
  rawBindings: unknown,
  stepType: string,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[],
): StepInputBindingLike[] {
  const list = Array.isArray(rawBindings)
    ? (rawBindings as StepInputBindingLike[])
    : [];
  const lastDataStep = findLastDataStep(priorSteps);

  return list.map((b) => {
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

    if (
      (stepType === "return_response" ||
        stepType === "early_return" ||
        stepType === "sse" ||
        stepType === "webhook_push" ||
        stepType === "websocket_emit" ||
        stepType === "webrtc_emit") &&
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

    return {
      ...b,
      source: {
        ...b.source,
        stepId: "",
      },
    };
  });
}

export function resolveStepInputBindings(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
  legacyIdMap: ReadonlyMap<string, string>,
  nodes: readonly NodeLike[],
): StepInputBindingLike[] {
  return resolveBindingList(
    step.inputBindings,
    step.type,
    priorSteps,
    legacyIdMap,
    nodes,
  );
}

export function findMatchingEndpointSource(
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
