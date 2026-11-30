import { BackendNode, BackendEdge } from "@/types/canvas";
import { findAndRemoveOrphanedGraphEdges } from "@workspace/canvas/effects";

/**
 * Self-heals any orphaned edges connected to WebPage, StateStore, or Types nodes
 * whose target or source handles no longer exist on the node.
 */
export function healOrphanedWebPageEdges({
  nodes,
  edges,
  pendingEdgeRemovals = [],
  pendingEdgeUpserts = [],
  pendingNodeUpserts = [],
}: {
  nodes: BackendNode[];
  edges: BackendEdge[];
  pendingEdgeRemovals?: string[];
  pendingEdgeUpserts?: BackendEdge[];
  pendingNodeUpserts?: BackendNode[];
}): {
  changed: boolean;
  nodes: BackendNode[];
  edges: BackendEdge[];
  pendingEdgeRemovals: string[];
  pendingEdgeUpserts: BackendEdge[];
  pendingNodeUpserts: BackendNode[];
} {
  const { changed, edges: nextEdges, orphanedEdgeIds } =
    findAndRemoveOrphanedGraphEdges({ nodes, edges });

  if (!changed) {
    return {
      changed: false,
      nodes,
      edges,
      pendingEdgeRemovals,
      pendingEdgeUpserts,
      pendingNodeUpserts,
    };
  }

  const orphanedSet = new Set(orphanedEdgeIds);
  const nextRemovals = new Set(pendingEdgeRemovals);
  orphanedEdgeIds.forEach((id) => nextRemovals.add(id));

  return {
    changed: true,
    nodes,
    edges: nextEdges,
    pendingEdgeRemovals: Array.from(nextRemovals),
    pendingEdgeUpserts: (pendingEdgeUpserts || []).filter(
      (e) => !orphanedSet.has(e.id),
    ),
    pendingNodeUpserts,
  };
}
