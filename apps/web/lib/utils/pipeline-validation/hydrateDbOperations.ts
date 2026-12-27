import { BackendNode } from "@/types/canvas";
import { PipelineStepDraft } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/types";
import { getEntityDbOperations } from "@/lib/utils/entityOperationsHelper";
import { normalizeDbEngine } from "@/lib/compiler/utils";

function resolveEntityDbEngine(
  entityNode: BackendNode,
  allNodes: BackendNode[],
): string {
  const dbId = entityNode.data?.databaseId;
  const dbNode = dbId
    ? allNodes.find(
        (n) => n.type === "database" && (n.id === dbId || n.nodeId === dbId),
      )
    : allNodes.find(
        (n) => n.type === "database" && n.data?.dbEngine !== "redis",
      );
  return dbNode
    ? normalizeDbEngine(
        dbNode.data?.dbEngine || dbNode.data?.provider || dbNode.data?.dbType,
      )
    : "sqlite";
}

function resolveEntityNodeIdForTableRef(
  targetId: string,
  allNodes: BackendNode[],
): string | undefined {
  let node = allNodes.find(
    (n) =>
      (n.type === "entity" || n.type === "db_ref") &&
      (n.id === targetId || n.data?.tableRef === targetId),
  );
  if (node?.type === "db_ref" && node.data?.tableRef) {
    const master = allNodes.find((n) => n.id === node!.data!.tableRef);
    if (master) node = master;
  }
  if (!node || node.type !== "entity") return undefined;
  if (node.data?.dbType === "redis") return undefined;
  return node.id;
}

/**
 * Returns a shallow-copied `allNodes` array where entity nodes referenced by
 * enabled `db_operation` steps have their synced `dbOperations` computed via
 * `getEntityDbOperations` without mutating the live canvas store nodes.
 */
export function hydrateEntityDbOperationsForSteps(
  allNodes: BackendNode[],
  steps: readonly PipelineStepDraft[],
): BackendNode[] {
  if (allNodes.length === 0 || steps.length === 0) return allNodes;

  const targetEntityIds = new Set<string>();
  for (const step of steps) {
    if (step.enabled === false || step.type !== "db_operation") continue;
    const tableId = step.tableNodeId || step.databaseId;
    if (!tableId) continue;
    const entityId = resolveEntityNodeIdForTableRef(tableId, allNodes);
    if (entityId) {
      targetEntityIds.add(entityId);
    }
  }

  if (targetEntityIds.size === 0) return allNodes;

  return allNodes.map((node) => {
    if (!targetEntityIds.has(node.id)) return node;
    const clone: BackendNode = {
      ...node,
      data: {
        ...node.data,
        dbOperations: Array.isArray(node.data?.dbOperations)
          ? node.data.dbOperations.map((op) => ({ ...op }))
          : undefined,
      },
    };
    const engine = resolveEntityDbEngine(clone, allNodes);
    const resolvedOps = getEntityDbOperations(clone, allNodes, engine);
    return {
      ...clone,
      data: {
        ...clone.data,
        dbOperations: resolvedOps,
      },
    };
  });
}
