import type { ConvexHttpClient } from "convex/browser";
import {
  BACKEND_EDGE_CONNECTION,
  buildDbRefData,
  generateCanvasId,
  isValidConnection,
  type BackendNodeType,
  type NodeLike,
} from "@workspace/canvas";
import type { PipelineStepLike } from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  convexRemoveNode,
  convexUpsertEdge,
  convexUpsertNode,
} from "../utils";
import {
  normalizeIdentifier,
  resolveDbOperationForEntity,
  resolveDbOperationTargetEntity,
} from "./dbOperationBindings";
import type { CanvasEdgeRecord, CanvasNodeRecord } from "./shared";

function collectAllStepsRecursive(
  steps: readonly PipelineStepLike[],
): PipelineStepLike[] {
  const result: PipelineStepLike[] = [];
  for (const step of steps) {
    result.push(step);
    if (Array.isArray(step.thenSteps)) {
      result.push(...collectAllStepsRecursive(step.thenSteps as PipelineStepLike[]));
    }
    if (Array.isArray(step.elseSteps)) {
      result.push(...collectAllStepsRecursive(step.elseSteps as PipelineStepLike[]));
    }
    if (Array.isArray(step.trySteps)) {
      result.push(...collectAllStepsRecursive(step.trySteps as PipelineStepLike[]));
    }
    if (Array.isArray(step.catchSteps)) {
      result.push(...collectAllStepsRecursive(step.catchSteps as PipelineStepLike[]));
    }
    if (Array.isArray(step.loopBody)) {
      result.push(...collectAllStepsRecursive(step.loopBody as PipelineStepLike[]));
    }
    if (Array.isArray(step.cacheMissSteps)) {
      result.push(...collectAllStepsRecursive(step.cacheMissSteps as PipelineStepLike[]));
    }
    if (Array.isArray(step.switchDefault)) {
      result.push(...collectAllStepsRecursive(step.switchDefault as PipelineStepLike[]));
    }
    if (Array.isArray(step.switchCases)) {
      for (const c of step.switchCases as Array<{ steps?: PipelineStepLike[] }>) {
        if (Array.isArray(c?.steps)) {
          result.push(...collectAllStepsRecursive(c.steps));
        }
      }
    }
    if (Array.isArray(step.parallelBranches)) {
      for (const b of step.parallelBranches as Array<{ steps?: PipelineStepLike[] }>) {
        if (Array.isArray(b?.steps)) {
          result.push(...collectAllStepsRecursive(b.steps));
        }
      }
    }
  }
  return result;
}

async function mapStepsTreeAsync(
  steps: readonly PipelineStepLike[],
  visitor: (step: PipelineStepLike) => Promise<PipelineStepLike>,
): Promise<PipelineStepLike[]> {
  const next: PipelineStepLike[] = [];
  for (const raw of steps) {
    let step = await visitor(raw);
    const updated: PipelineStepLike = { ...step };

    if (Array.isArray(step.thenSteps)) {
      updated.thenSteps = await mapStepsTreeAsync(
        step.thenSteps as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.elseSteps)) {
      updated.elseSteps = await mapStepsTreeAsync(
        step.elseSteps as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.trySteps)) {
      updated.trySteps = await mapStepsTreeAsync(
        step.trySteps as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.catchSteps)) {
      updated.catchSteps = await mapStepsTreeAsync(
        step.catchSteps as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.loopBody)) {
      updated.loopBody = await mapStepsTreeAsync(
        step.loopBody as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.cacheMissSteps)) {
      updated.cacheMissSteps = await mapStepsTreeAsync(
        step.cacheMissSteps as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.switchDefault)) {
      updated.switchDefault = await mapStepsTreeAsync(
        step.switchDefault as PipelineStepLike[],
        visitor,
      );
    }
    if (Array.isArray(step.switchCases)) {
      const nextCases = [];
      for (const c of step.switchCases as Array<{
        steps?: PipelineStepLike[];
        [k: string]: unknown;
      }>) {
        nextCases.push({
          ...c,
          steps: Array.isArray(c?.steps)
            ? await mapStepsTreeAsync(c.steps, visitor)
            : c?.steps,
        });
      }
      updated.switchCases = nextCases;
    }
    if (Array.isArray(step.parallelBranches)) {
      const nextBranches = [];
      for (const b of step.parallelBranches as Array<{
        steps?: PipelineStepLike[];
        [k: string]: unknown;
      }>) {
        nextBranches.push({
          ...b,
          steps: Array.isArray(b?.steps)
            ? await mapStepsTreeAsync(b.steps, visitor)
            : b?.steps,
        });
      }
      updated.parallelBranches = nextBranches;
    }

    next.push(updated);
  }
  return next;
}

/**
 * Finds an existing `db_ref` node for `(entityId, serviceNodeId)` following the
 * max-1-db_ref-per-table-per-service invariant.
 */
export function findReusableDbRefNode(
  nodes: readonly NodeLike[],
  edges: readonly CanvasEdgeRecord[],
  entityId: string | undefined,
  serviceNodeId: string,
  preferredDbRefId?: string,
): NodeLike | undefined {
  if (preferredDbRefId) {
    const byId = nodes.find(
      (n) => n.id === preferredDbRefId && n.type === "db_ref",
    );
    if (
      byId &&
      (!entityId ||
        !byId.data?.tableRef ||
        byId.data.tableRef === entityId)
    ) {
      return byId;
    }
  }

  if (!entityId) return undefined;

  // 1. Owned by or connected to this serviceNode
  const ownedOrConnected = nodes.find((n) => {
    if (n.type !== "db_ref" || n.data?.tableRef !== entityId) return false;
    if (n.data?.targetServiceId === serviceNodeId) return true;
    return edges.some(
      (e) =>
        (e.source === serviceNodeId && e.target === n.id) ||
        (e.target === serviceNodeId && e.source === n.id),
    );
  });
  if (ownedOrConnected) return ownedOrConnected;

  // 2. Unclaimed db_ref for this table
  return nodes.find((n) => {
    if (n.type !== "db_ref" || n.data?.tableRef !== entityId) return false;
    const claimedByOther =
      Boolean(n.data?.targetServiceId && n.data.targetServiceId !== serviceNodeId) ||
      edges.some(
        (e) =>
          (e.source === n.id && e.target !== serviceNodeId) ||
          (e.target === n.id && e.source !== serviceNodeId),
      );
    return !claimedByOther;
  });
}

function resolveStepOperationName(
  step: PipelineStepLike,
  entity?: NodeLike,
): string {
  const resolvedOp = entity ? resolveDbOperationForEntity(step, entity) : undefined;
  return (
    resolvedOp?.name ||
    step.functionRef?.name ||
    step.operationId ||
    step.name ||
    "queryRecords"
  ).trim();
}

export interface SyncDbRefConnectionsResult {
  steps: PipelineStepLike[];
  dbRefNodeIds: string[];
  removedDbRefNodeIds: string[];
  createdDbRefNodeIds: string[];
  wiredEdgeIds: string[];
}

/**
 * Ensures every `db_operation` step (top-level and nested) has a `db_ref` node
 * (max 1 per entity per service) and a `connection` edge from `db_ref` (`func-out-<opName>`)
 * to the target handle on `serviceNode` (e.g. `endpoint-in-<epId>`).
 * Optionally cleans up stale `db_ref` edges for `db_operation` steps that were removed.
 */
export async function syncDbRefConnectionsForPipelineSteps(params: {
  convex: ConvexHttpClient;
  projectId: string;
  serviceNode: NodeLike;
  targetHandle: string;
  endpointId?: string;
  consumedEventId?: string;
  steps: readonly PipelineStepLike[];
  existingSteps?: readonly PipelineStepLike[];
  cleanupRemovedEdges?: boolean;
  nodes: NodeLike[];
  edges: CanvasEdgeRecord[];
}): Promise<SyncDbRefConnectionsResult> {
  const {
    convex,
    projectId,
    serviceNode,
    targetHandle,
    endpointId,
    consumedEventId,
    steps,
    existingSteps = [],
    cleanupRemovedEdges = false,
    nodes,
    edges,
  } = params;

  const dbRefNodeIds: string[] = [];
  const createdDbRefNodeIds: string[] = [];
  const wiredEdgeIds: string[] = [];
  const desiredEdgeKeys = new Set<string>();

  const updatedSteps = await mapStepsTreeAsync(steps, async (step) => {
    if (step.type !== "db_operation") return step;

    const { entity, databaseId } = resolveDbOperationTargetEntity(step, nodes);
    const fallbackDbRef =
      !entity && step.dbRefNodeId
        ? nodes.find((n) => n.id === step.dbRefNodeId && n.type === "db_ref")
        : undefined;

    if (!entity && !fallbackDbRef) {
      return step;
    }

    const entityId =
      entity?.id ??
      (typeof fallbackDbRef?.data?.tableRef === "string"
        ? fallbackDbRef.data.tableRef
        : undefined);
    const opName = resolveStepOperationName(step, entity);
    const sourceHandle = `func-out-${opName}`;

    let dbRefNode = findReusableDbRefNode(
      nodes,
      edges,
      entityId,
      serviceNode.id,
      step.dbRefNodeId,
    );

    const resolvedDbId =
      databaseId ||
      step.databaseId ||
      (typeof entity?.data?.databaseId === "string"
        ? entity.data.databaseId
        : undefined);
    const tableLabel = String(
      entity?.data?.label || fallbackDbRef?.data?.label || "Table Ref",
    );

    if (!dbRefNode && entityId) {
      const dbRefId = generateCanvasId("dbref");
      const built = buildDbRefData({
        label: tableLabel,
        tableRef: entityId,
        ...(resolvedDbId ? { databaseId: resolvedDbId } : {}),
        targetServiceId: serviceNode.id,
        ...(endpointId ? { endpointId } : {}),
        ...(consumedEventId ? { consumedEventId } : {}),
        ...(step.id ? { stepId: step.id } : {}),
        description: `Reference to ${tableLabel}`,
      });
      const position = computeNextTierPosition(nodes, "db_ref", {
        anchorNodeId: serviceNode.id,
        offsetX: 430,
      });
      await convexUpsertNode(
        convex,
        projectId,
        dbRefId,
        "db_ref",
        position,
        built,
      );
      dbRefNode = {
        id: dbRefId,
        type: "db_ref",
        position,
        data: built,
      };
      nodes.push(dbRefNode);
      createdDbRefNodeIds.push(dbRefId);
    } else if (dbRefNode) {
      const patch: Record<string, unknown> = {};
      if (!dbRefNode.data?.targetServiceId) {
        patch.targetServiceId = serviceNode.id;
      }
      if (entityId && !dbRefNode.data?.tableRef) {
        patch.tableRef = entityId;
      }
      if (resolvedDbId && !dbRefNode.data?.databaseId) {
        patch.databaseId = resolvedDbId;
      }
      if (Object.keys(patch).length > 0) {
        await convexPatchNodeData(convex, projectId, dbRefNode.id, patch);
        dbRefNode.data = {
          ...(dbRefNode.data || {}),
          ...patch,
          label:
            typeof dbRefNode.data?.label === "string"
              ? dbRefNode.data.label
              : tableLabel,
        };
      }
    }

    if (!dbRefNode) {
      return step;
    }

    if (!dbRefNodeIds.includes(dbRefNode.id)) {
      dbRefNodeIds.push(dbRefNode.id);
    }
    desiredEdgeKeys.add(`${dbRefNode.id}::${normalizeIdentifier(opName)}`);

    const opNorm = normalizeIdentifier(opName);
    const resolvedOpId = entity
      ? resolveDbOperationForEntity(step, entity)?.id
      : undefined;
    const edgeAlreadyExists = edges.some((e) => {
      const forward =
        e.source === dbRefNode!.id &&
        e.target === serviceNode.id &&
        e.targetHandle === targetHandle;
      const reverse =
        e.source === serviceNode.id &&
        e.target === dbRefNode!.id &&
        e.sourceHandle === targetHandle;
      if (!forward && !reverse) return false;
      const dbHandle = forward ? e.sourceHandle : e.targetHandle;
      if (!dbHandle) return false;
      if (dbHandle === sourceHandle || dbHandle === `func-${opName}`) return true;
      if (
        resolvedOpId &&
        (dbHandle === `func-out-${resolvedOpId}` ||
          dbHandle === `func-${resolvedOpId}`)
      ) {
        return true;
      }
      const strippedNorm = normalizeIdentifier(
        dbHandle.replace(/^(?:func-out-|func-)/, ""),
      );
      return Boolean(opNorm && strippedNorm === opNorm);
    });

    if (!edgeAlreadyExists) {
      const validation = isValidConnection(
        "db_ref",
        sourceHandle,
        (serviceNode.type || "service") as BackendNodeType,
        targetHandle,
        {
          sourceNodeId: dbRefNode.id,
          targetNodeId: serviceNode.id,
          existingEdges: edges,
        },
      );
      if (validation.valid) {
        const edgeId = generateCanvasId("edge");
        await convexUpsertEdge(convex, projectId, {
          edgeId,
          source: dbRefNode.id,
          target: serviceNode.id,
          type: validation.edgeType || BACKEND_EDGE_CONNECTION,
          sourceHandle,
          targetHandle,
        });
        edges.push({
          id: edgeId,
          source: dbRefNode.id,
          target: serviceNode.id,
          sourceHandle,
          targetHandle,
          type: validation.edgeType || BACKEND_EDGE_CONNECTION,
        });
        wiredEdgeIds.push(edgeId);
      }
    }

    return {
      ...step,
      dbRefNodeId: dbRefNode.id,
      ...(entityId ? { tableNodeId: entityId } : {}),
      ...(resolvedDbId ? { databaseId: resolvedDbId } : {}),
    };
  });

  const removedDbRefNodeIds: string[] = [];
  if (cleanupRemovedEdges && existingSteps.length > 0) {
    const prevStepsFlat = collectAllStepsRecursive(existingSteps).filter(
      (s) => s.type === "db_operation",
    );
    const prevPairs: Array<{ dbRefId?: string; entityId?: string; opNorm: string }> = [];
    for (const prev of prevStepsFlat) {
      const { entity } = resolveDbOperationTargetEntity(prev, nodes);
      const opName = resolveStepOperationName(prev, entity);
      const opNorm = normalizeIdentifier(opName);
      if (!opNorm) continue;
      prevPairs.push({
        dbRefId: prev.dbRefNodeId,
        entityId: entity?.id,
        opNorm,
      });
    }

    const touchedDbRefIds = new Set<string>();
    const edgesToRemove: CanvasEdgeRecord[] = [];
    for (const edge of edges) {
      const isIngress =
        edge.target === serviceNode.id && edge.targetHandle === targetHandle;
      const isEgress =
        edge.source === serviceNode.id && edge.sourceHandle === targetHandle;
      if (!isIngress && !isEgress) continue;

      const otherId = isIngress ? edge.source : edge.target;
      const otherNode = nodes.find((n) => n.id === otherId && n.type === "db_ref");
      if (!otherNode) continue;

      const dbHandle = (isIngress ? edge.sourceHandle : edge.targetHandle) || "";
      if (!dbHandle.startsWith("func-")) continue;
      const edgeOpNorm = normalizeIdentifier(
        dbHandle.replace(/^(?:func-out-|func-)/, ""),
      );
      if (!edgeOpNorm) continue;

      if (desiredEdgeKeys.has(`${otherNode.id}::${edgeOpNorm}`)) continue;

      const wasFromPrevStep = prevPairs.some(
        (p) =>
          p.opNorm === edgeOpNorm &&
          (p.dbRefId === otherNode.id ||
            (p.entityId && otherNode.data?.tableRef === p.entityId)),
      );
      if (wasFromPrevStep) {
        edgesToRemove.push(edge);
        touchedDbRefIds.add(otherNode.id);
      }
    }

    for (const edge of edgesToRemove) {
      await convexRemoveEdge(convex, projectId, edge.id);
      const idx = edges.findIndex((e) => e.id === edge.id);
      if (idx >= 0) edges.splice(idx, 1);
    }

    for (const dbRefId of touchedDbRefIds) {
      const hasAnyEdgeLeft = edges.some(
        (e) => e.source === dbRefId || e.target === dbRefId,
      );
      if (!hasAnyEdgeLeft && !dbRefNodeIds.includes(dbRefId)) {
        await convexRemoveNode(convex, projectId, dbRefId);
        const nIdx = nodes.findIndex((n) => n.id === dbRefId);
        if (nIdx >= 0) nodes.splice(nIdx, 1);
        removedDbRefNodeIds.push(dbRefId);
      }
    }
  }

  return {
    steps: updatedSteps,
    dbRefNodeIds,
    removedDbRefNodeIds,
    createdDbRefNodeIds,
    wiredEdgeIds,
  };
}
