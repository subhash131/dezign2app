import { generateCanvasId } from "@workspace/canvas";
import type { PipelineStepLike } from "@workspace/types";
import { normalizeIdentifier } from "../dbOperationBindings";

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
    if (rawType === "return_response" || rawType === "auth_verify") {
      return true;
    }
    return false;
  });
}

/**
 * Assigns stable IDs and default metadata to a step and all nested control-flow branches.
 */
export function assignStepIdentity(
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
