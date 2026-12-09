import type { LayoutNodeLike } from "./types";

export interface AutoLayoutFitViewFn {
  (options?: {
    duration?: number;
    padding?: number;
    maxZoom?: number;
    nodes?: { id: string }[];
  }): void;
}

/**
 * Resolves the target nodes to pan/zoom to from `focusNodeIds`.
 * Prefers primary content nodes over auxiliary container/definition nodes (`types`, `group`)
 * whenever both are present in the same batch.
 */
export function resolveFocusTargetNodes<TNode extends LayoutNodeLike>(
  nodes: readonly TNode[],
  focusNodeIds?: readonly string[],
): TNode[] {
  if (!focusNodeIds || focusNodeIds.length === 0) return [];
  const focusIdSet = new Set(focusNodeIds);
  const matched = nodes.filter((node) => focusIdSet.has(node.id));
  if (matched.length === 0) return [];

  const primary = matched.filter(
    (node) => node.type !== "types" && node.type !== "group",
  );
  return primary.length > 0 ? primary : matched;
}

/**
 * Builds the `fitView` options for panning onto specific focus nodes.
 */
export function buildFocusNodesFitViewOptions<TNode extends LayoutNodeLike>(
  focusTargets: readonly TNode[],
): {
  nodes: { id: string }[];
  duration: number;
  padding: number;
  maxZoom: number;
} {
  const isSingleNode = focusTargets.length === 1;
  return {
    nodes: focusTargets.map((node) => ({ id: node.id })),
    duration: 380,
    padding: isSingleNode ? 0.75 : 0.35,
    maxZoom: isSingleNode ? 1.15 : 0.95,
  };
}

export function panToTargetNodes<TNode extends LayoutNodeLike>(params: {
  fitView: AutoLayoutFitViewFn;
  nodes: readonly TNode[];
  nodeIds: readonly string[];
  fitOptions?: { duration?: number; padding?: number; maxZoom?: number };
}): boolean {
  const { fitView, nodes, nodeIds, fitOptions } = params;
  const targets = resolveFocusTargetNodes(nodes, nodeIds);
  if (targets.length === 0) return false;

  const defaults = buildFocusNodesFitViewOptions(targets);
  fitView({
    nodes: defaults.nodes,
    duration: fitOptions?.duration ?? defaults.duration,
    padding: fitOptions?.padding ?? defaults.padding,
    maxZoom: fitOptions?.maxZoom ?? defaults.maxZoom,
  });
  return true;
}

/**
 * Schedules viewport panning after layout positions are applied.
 * When `focusNodeIds` resolves to one or more nodes, pans directly onto those nodes;
 * otherwise runs the provided `fallbackFit` for full-flow auto-layout.
 */
export function scheduleAutoLayoutViewportFit<TNode extends LayoutNodeLike>(params: {
  fitView: AutoLayoutFitViewFn;
  nodes: readonly TNode[];
  focusNodeIds?: readonly string[];
  fallbackFit: () => void;
  delayMs?: number;
}): void {
  const { fitView, nodes, focusNodeIds, fallbackFit, delayMs = 50 } = params;
  const focusTargets = resolveFocusTargetNodes(nodes, focusNodeIds);

  setTimeout(() => {
    if (focusTargets.length > 0) {
      fitView(buildFocusNodesFitViewOptions(focusTargets));
      return;
    }
    fallbackFit();
  }, delayMs);
}
