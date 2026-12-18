"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import type { BackendNode } from "@/types/canvas";
import {
  buildStudioDocsMap,
  mergeStudioDocumentsIntoNodes,
  type StudioDocumentRecord,
  type StudioNodeRowLike,
} from "@/lib/compiler/mergeStudioIntoNodes";

/**
 * Queries Studio documents and Studio node trees for a project and overlays
 * them onto the canvas BackendNode[] projection for compilation.
 */
export function useStudioMergedNodes(
  projectId: string | undefined,
  nodes: BackendNode[],
): BackendNode[] {
  const skip = !projectId;
  const dbStudioDocs = useQuery(
    api.canvas.getStudioDocumentsByProject,
    skip ? "skip" : { projectId: projectId as Id<"projects"> },
  );
  const dbStudioNodes = useQuery(
    api.canvas.getStudioNodesByProject,
    skip ? "skip" : { projectId: projectId as Id<"projects"> },
  );

  return useMemo(() => {
    const docsMap = buildStudioDocsMap(
      dbStudioDocs as StudioDocumentRecord[] | undefined,
      dbStudioNodes as StudioNodeRowLike[] | undefined,
    );
    if (Object.keys(docsMap).length === 0) return nodes;
    return mergeStudioDocumentsIntoNodes(nodes, docsMap);
  }, [nodes, dbStudioDocs, dbStudioNodes]);
}
