import {
  CustomStudioComponent,
  StudioComponentRecord,
  StudioFrameNode,
  StudioFrameRecord,
  StudioNodeRecord,
  ThemeDesignTokens,
  hydrateStudioTreeFromRecords,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";

export interface StudioDocumentRecord {
  nodeId: string;
  docType?: "page" | "webapp";
  studioSchemaVersion: number;
  studioRoot?: StudioFrameNode;
  layoutScope?: "root" | "route-group" | "segment";
  customComponents?: CustomStudioComponent[];
  themeTokens?: ThemeDesignTokens;
  updatedAt?: number;
}

export interface StudioNodeRowLike {
  pageNodeId: string;
  nodeId: string;
  nodeType: string;
  frameLayout?: StudioFrameRecord["frameLayout"];
  componentType?: StudioComponentRecord["componentType"];
}

/**
 * Hydrates raw `webpage_studio_documents` and `webpage_studio_nodes` rows
 * into a nodeId-indexed map of StudioDocumentRecord.
 */
export function buildStudioDocsMap(
  dbStudioDocs?: StudioDocumentRecord[] | null,
  dbStudioNodes?: StudioNodeRowLike[] | null,
): Record<string, StudioDocumentRecord> {
  const nodesByPage = new Map<string, StudioNodeRecord[]>();
  if (Array.isArray(dbStudioNodes)) {
    for (const row of dbStudioNodes) {
      const record: StudioNodeRecord | null =
        row.nodeType === "frame" && row.frameLayout
          ? ({
              ...row,
              nodeType: "frame",
              frameLayout: row.frameLayout,
            } as unknown as StudioNodeRecord)
          : row.nodeType === "children-slot"
            ? ({
                ...row,
                nodeType: "children-slot",
              } as unknown as StudioNodeRecord)
            : row.nodeType === "component" && row.componentType
              ? ({
                  ...row,
                  nodeType: "component",
                  componentType: row.componentType,
                } as unknown as StudioNodeRecord)
              : null;
      if (!record) continue;
      const list = nodesByPage.get(row.pageNodeId) ?? [];
      list.push(record);
      nodesByPage.set(row.pageNodeId, list);
    }
  }

  const merged: Record<string, StudioDocumentRecord> = {};
  if (Array.isArray(dbStudioDocs)) {
    for (const doc of dbStudioDocs) {
      const pageRecords = nodesByPage.get(doc.nodeId) ?? [];
      const hydratedRoot =
        pageRecords.length > 0
          ? (hydrateStudioTreeFromRecords(pageRecords) ?? undefined)
          : undefined;
      merged[doc.nodeId] = {
        nodeId: doc.nodeId,
        docType: doc.docType,
        studioSchemaVersion: doc.studioSchemaVersion,
        studioRoot: hydratedRoot ?? doc.studioRoot,
        layoutScope: doc.layoutScope,
        customComponents: doc.customComponents,
        themeTokens: doc.themeTokens,
        updatedAt: doc.updatedAt,
      };
    }
  }

  for (const [pageId, pageRecords] of nodesByPage.entries()) {
    if (!merged[pageId] && pageRecords.length > 0) {
      const hydratedRoot = hydrateStudioTreeFromRecords(pageRecords);
      if (hydratedRoot) {
        merged[pageId] = {
          nodeId: pageId,
          docType: "page",
          studioSchemaVersion: 2,
          studioRoot: hydratedRoot,
          updatedAt: 0,
        };
      }
    }
  }

  return merged;
}

/**
 * Overlays dedicated webpage_studio_documents onto in-memory BackendNode projections
 * without mutating canvas_backend_nodes.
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
