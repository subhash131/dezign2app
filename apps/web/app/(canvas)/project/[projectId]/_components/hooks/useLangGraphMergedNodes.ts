"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import type { BackendNode } from "@/types/canvas";
import { mergeLangGraphBundlesIntoNodes } from "@/lib/compiler/mergeLangGraphIntoNodes";

/**
 * Queries normalized LangGraph Studio tables for a project and overlays them
 * onto in-memory BackendNode projections for compilation and deletion diffs.
 */
export function useLangGraphMergedNodes(
  projectId: string | undefined,
  nodes: BackendNode[],
): BackendNode[] {
  const hasLangGraphNodes = useMemo(
    () => nodes.some((n) => n.type === "langgraph"),
    [nodes],
  );
  const skip = !projectId || !hasLangGraphNodes;
  const bundlesByNodeId = useQuery(
    api.langgraph.getLangGraphBundleByProject,
    skip ? "skip" : { projectId: projectId as Id<"projects"> },
  );

  return useMemo(() => {
    if (!bundlesByNodeId || Object.keys(bundlesByNodeId).length === 0) {
      return nodes;
    }
    return mergeLangGraphBundlesIntoNodes(nodes, bundlesByNodeId);
  }, [nodes, bundlesByNodeId]);
}
