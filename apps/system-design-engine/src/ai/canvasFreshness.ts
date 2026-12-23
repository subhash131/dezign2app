import type { CanvasContextReference } from "@workspace/types";
import { groupContextReferencesToQueryInput } from "@workspace/types";
import {
  fetchCanvasElements,
  fetchCanvasRevision,
  fetchTargetedCanvasElements,
  getConvexClient,
  type FetchedCanvasElements,
  type FreshCanvasSnapshotResult,
} from "./utils";

/**
 * Ensures `canvasSnapshot` is fresh against Convex by checking `getCanvasRevision` (O(1) read)
 * before falling back to a full or targeted `getBackendElements` fetch.
 * Detects both tool mutations and manual user UI edits mid-run.
 */
export async function ensureFreshCanvasSnapshot(
  state: {
    projectId?: string;
    convexUrl?: string;
    token?: string;
    referencedEntities?: readonly CanvasContextReference[];
    canvasSnapshot?: FetchedCanvasElements | null;
    canvasRevision?: number;
  },
  options?: { force?: boolean; ignoreTargetedRefs?: boolean },
): Promise<FreshCanvasSnapshotResult> {
  if (!state.projectId || !state.convexUrl) {
    return {
      snapshot: state.canvasSnapshot ?? undefined,
      revision: state.canvasRevision,
      refreshed: false,
    };
  }

  const convex = getConvexClient(state);
  const liveRevision = await fetchCanvasRevision(convex, state.projectId);

  if (
    !options?.force &&
    state.canvasSnapshot &&
    liveRevision !== null &&
    state.canvasRevision !== undefined &&
    liveRevision === state.canvasRevision
  ) {
    return {
      snapshot: state.canvasSnapshot,
      revision: liveRevision,
      refreshed: false,
    };
  }

  const hasTargetedRefs =
    !options?.ignoreTargetedRefs &&
    Array.isArray(state.referencedEntities) &&
    state.referencedEntities.length > 0;

  const snapshot = hasTargetedRefs
    ? await fetchTargetedCanvasElements(
        convex,
        state.projectId,
        groupContextReferencesToQueryInput(state.referencedEntities!),
      )
    : await fetchCanvasElements(convex, state.projectId);

  const resolvedRevision =
    liveRevision ?? (await fetchCanvasRevision(convex, state.projectId)) ?? undefined;

  return {
    snapshot,
    revision: resolvedRevision,
    refreshed: true,
  };
}
