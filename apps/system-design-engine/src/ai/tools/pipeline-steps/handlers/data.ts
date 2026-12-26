import { toVarName } from "@workspace/canvas";
import type { NodeLike, PipelineStepLike, SourceRefLike } from "@workspace/types";
import { normalizeIdentifier } from "../../dbOperationBindings";
import { resolveSourceRefStepId } from "../bindings";

export function configureRedisStep(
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

export function configureStorageStep(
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

export function configureVariableStep(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[] = [],
  legacyIdMap: ReadonlyMap<string, string> = new Map(),
  nodes: readonly NodeLike[] = [],
): PipelineStepLike {
  const variableOperation =
    step.variableOperation === "assign" || step.variableOperation === "mutate"
      ? "assign"
      : "declare";
  const declarationKind =
    step.declarationKind === "const"
      ? "const"
      : step.declarationKind === "reassign"
        ? "reassign"
        : "let";
  const outputVariable =
    step.outputVariable?.trim() || toVarName(step.name || "myVar") || "myVar";

  const rawVarSource = step.variableSource as SourceRefLike | undefined;
  const resolvedVarSource = rawVarSource
    ? resolveSourceRefStepId(rawVarSource, priorSteps, legacyIdMap, nodes, outputVariable)
    : undefined;

  return {
    ...step,
    variableOperation,
    ...(variableOperation === "declare" ? { declarationKind } : {}),
    variableOperator: (step.variableOperator as string | undefined) || "=",
    ...(resolvedVarSource ? { variableSource: resolvedVarSource } : {}),
    outputVariable,
  };
}
