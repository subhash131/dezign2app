import { BackendCanvasState } from "../types";
import { cleanupDeletedNodesState } from "../stateCleanup";
import { computeNodeDeletionDiff } from "@/lib/compiler/nodeDeletionDiff";
import { handleNodeDeletionSync } from "@/lib/compiler/nodeDeletionSync";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useSectionCollapseStore } from "@/lib/stores/sectionCollapseStore";
import { isSchemaNodeType } from "./types";
import { resolveCascadeDeletedNodeIds } from "./nodeEntitySync";
import { syncPackageToDiskPackageJson } from "../packageTypesSync";

/**
 * Handles node deletion by recording a history snapshot, cleaning up UI collapse states,
 * computing a deletion diff for monorepo disk synchronization, and cleaning up canvas state.
 */
export function executeNodeDeletion(
  currentState: BackendCanvasState,
  nodeIds: string[],
): Partial<BackendCanvasState> {
  if (!nodeIds || nodeIds.length === 0) return {};

  const allNodeIdsToDelete = resolveCascadeDeletedNodeIds(
    currentState.nodes,
    currentState.edges,
    nodeIds,
  );
  if (allNodeIdsToDelete.length === 0) return {};

  useSectionCollapseStore.getState().deleteNodeCollapseState(allNodeIdsToDelete);

  const isSchema = currentState.nodes.some(
    (n) => allNodeIdsToDelete.includes(n.id) && isSchemaNodeType(n.type),
  );
  currentState.pushHistorySnapshot(isSchema ? "schema" : "architecture");

  try {
    const testCases = useSimulationStore.getState().testCases || [];
    const diff = computeNodeDeletionDiff(
      currentState.nodes,
      currentState.endpoints,
      currentState.events,
      currentState.edges,
      testCases,
      "Dezign2App Monorepo",
      allNodeIdsToDelete,
    );
    void handleNodeDeletionSync(currentState.projectId || "", diff);
  } catch (e) {
    console.error("[executeNodeDeletion] Failed to compute deletion diff:", e);
  }

  // Remove deleted package types nodes' packages from disk package.json
  const deletedSet = new Set(allNodeIdsToDelete);
  currentState.nodes.forEach((n) => {
    if (n && n.type === "types" && deletedSet.has(n.id) && n.data?.isPackageNode && n.data?.packageName) {
      const targetId =
        n.data.targetWebAppId ||
        n.data.targetServiceId ||
        n.data.targetTransformerId ||
        currentState.edges.find((e) => e.source === n.id && e.type === "type-reference")?.target;
      const targetNode = targetId
        ? currentState.nodes.find((t) => t.id === targetId && !deletedSet.has(t.id))
        : undefined;
      if (targetNode) {
        void syncPackageToDiskPackageJson({
          action: "remove",
          name: n.data.packageName,
          nodeType:
            targetNode.type === "webApp"
              ? "webApp"
              : targetNode.type === "transformer"
                ? "transformer"
                : "service",
          serviceName: targetNode.data?.label,
          projectId: currentState.projectId || undefined,
        });
      }
    }
  });

  return cleanupDeletedNodesState(currentState, allNodeIdsToDelete);
}
