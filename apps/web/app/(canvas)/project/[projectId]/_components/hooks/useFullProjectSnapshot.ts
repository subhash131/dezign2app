"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  useBackendCanvasStore,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";
import { hydrateBackendElementsResult } from "../terminal/utils/hydrateProjectElements";
import type { Endpoint, AnyMessagingResource } from "@workspace/canvas";

export interface HydratedProjectCanvasSlice {
  nodes: BackendNode[];
  edges: BackendEdge[];
  endpoints: Array<Endpoint & { nodeId: string }>;
  events: Array<
    AnyMessagingResource & {
      nodeId: string;
      variant: "publish" | "consume";
    }
  >;
  testCases: SimulationTestCase[];
  isLoadingFullProject: boolean;
}

/**
 * Returns full-project nodes/edges/endpoints/events/testCases for dialogs
 * (Compiler, NodeDeletionDialog) even when the active canvas view is `"schema"`
 * and `useBackendSync` only hydrated schema nodes.
 */
export function useFullProjectSnapshot(
  projectId: string | undefined,
  enabled = true,
): HydratedProjectCanvasSlice {
  const canvasView = useBackendCanvasStore((s) => s.canvasView);
  const storeNodes = useBackendCanvasStore(getCombinedCanvasNodes);
  const storeEdges = useBackendCanvasStore((s) => s.edges);
  const storeEndpoints = useBackendCanvasStore((s) => s.endpoints);
  const storeEvents = useBackendCanvasStore((s) => s.events);
  const storeTestCases = useSimulationStore((s) => s.testCases);

  const needsFullFetch = Boolean(projectId) && enabled && canvasView === "schema";
  const fullElements = useQuery(
    api.canvas.getBackendElements,
    needsFullFetch
      ? { projectId: projectId as Id<"projects">, view: "all" }
      : "skip",
  );

  return useMemo<HydratedProjectCanvasSlice>(() => {
    if (!needsFullFetch) {
      return {
        nodes: storeNodes,
        edges: storeEdges,
        endpoints: storeEndpoints,
        events: storeEvents,
        testCases: storeTestCases,
        isLoadingFullProject: false,
      };
    }

    if (fullElements === undefined) {
      return {
        nodes: storeNodes,
        edges: storeEdges,
        endpoints: storeEndpoints,
        events: storeEvents,
        testCases: storeTestCases,
        isLoadingFullProject: true,
      };
    }

    const hydrated = hydrateBackendElementsResult(fullElements, storeTestCases);

    return {
      nodes: hydrated.nodes,
      edges: hydrated.edges,
      endpoints: hydrated.endpoints,
      events: hydrated.events,
      testCases: hydrated.testCases,
      isLoadingFullProject: false,
    };
  }, [
    needsFullFetch,
    fullElements,
    storeNodes,
    storeEdges,
    storeEndpoints,
    storeEvents,
    storeTestCases,
  ]);
}
