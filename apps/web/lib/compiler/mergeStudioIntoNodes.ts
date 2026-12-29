import {
  buildStudioDocsMap,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";

export {
  buildStudioDocsMap,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
};

/**
 * Overlays dedicated webpage_studio_documents onto in-memory BackendNode projections
 * without mutating canvas_architecture_nodes.
 */
export function mergeStudioDocumentsIntoNodes(
  nodes: BackendNode[],
  studioDocsByNodeId: Record<string, StudioDocumentRecord>,
): BackendNode[] {
  return nodes.map((n) => {
    const doc = studioDocsByNodeId[n.id];
    if (!doc) return n;
    return {
      ...n,
      data: {
        ...n.data,
        ...(doc.studioSchemaVersion !== undefined
          ? { studioSchemaVersion: doc.studioSchemaVersion === 2 ? 2 : 1 }
          : {}),
        ...(doc.studioRoot !== undefined
          ? { studioRoot: doc.studioRoot, studioEnabled: true, separateUiAndCode: true }
          : {}),
        ...(doc.layoutScope !== undefined ? { layoutScope: doc.layoutScope } : {}),
        ...(doc.customComponents !== undefined
          ? { customComponents: doc.customComponents }
          : {}),
        ...(doc.themeTokens !== undefined ? { themeTokens: doc.themeTokens } : {}),
      },
    };
  });
}
