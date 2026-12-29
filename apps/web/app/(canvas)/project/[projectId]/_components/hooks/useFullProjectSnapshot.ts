"use client";

import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Doc, Id } from "@workspace/backend/_generated/dataModel";
import {
  isBackendNode,
  isBackendEdgeType,
  type Endpoint,
  type AnyMessagingResource,
} from "@workspace/canvas";
import {
  endpointSchema,
  publishedEventSchema,
  consumedEventSchema,
  nodeDataSchemas,
} from "@workspace/canvas/schemas";
import {
  useBackendCanvasStore,
  parseResourceHandle,
  getCombinedCanvasNodes,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import type { BackendEdge, BackendNode, SimulationTestCase } from "@/types/canvas";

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

    const nodes: BackendNode[] = (fullElements.nodes ?? [])
      .filter(
        (
          row,
        ): row is (Doc<"canvas_architecture_nodes"> | Doc<"canvas_schema_nodes">) & {
          type: BackendNode["type"];
        } => isBackendNode(row.type),
      )
      .map((row): BackendNode => {
        const pos = row.data?.position ?? row.position;
        const schema = nodeDataSchemas[row.type];
        const parsed = schema?.safeParse({
          label: row.data?.label ?? row.nodeId,
          ...row.data,
          position: pos,
        });
        const data: BackendNode["data"] =
          parsed && parsed.success
            ? parsed.data
            : { label: row.data?.label ?? row.nodeId, position: pos };
        return {
          id: row.nodeId,
          type: row.type,
          position: pos,
          data,
          fractionalIndex: row.fractionalIndex,
          parentId: row.data?.parentId,
        };
      });
    const edges: BackendEdge[] = (fullElements.edges ?? [])
      .filter((row) => isBackendEdgeType(row.type))
      .map((row): BackendEdge => {
        const src = parseResourceHandle(row.sourceHandle);
        const tgt = parseResourceHandle(row.targetHandle);
        return {
          id: row.edgeId,
          source: row.source,
          target: row.target,
          type: isBackendEdgeType(row.type) ? row.type : "connection",
          sourceHandle: row.sourceHandle ?? undefined,
          targetHandle: row.targetHandle ?? undefined,
          sourceResourceId: src?.resourceId,
          targetResourceId: tgt?.resourceId,
          resourceType: tgt?.resourceType ?? src?.resourceType,
          data: row.data,
          fractionalIndex: row.fractionalIndex,
        };
      });

    const endpoints = (fullElements.endpoints ?? []).map((ep) => ({
      ...endpointSchema.parse(ep),
      nodeId: ep.nodeId,
    }));

    const events = (fullElements.events ?? []).map((ev) => {
      if (ev.variant === "consume") {
        return {
          ...consumedEventSchema.parse(ev),
          nodeId: ev.nodeId,
          variant: "consume" as const,
        };
      }
      return {
        ...publishedEventSchema.parse(ev),
        nodeId: ev.nodeId,
        variant: "publish" as const,
      };
    });

    return {
      nodes,
      edges,
      endpoints,
      events,
      testCases: fullElements.testCases ?? storeTestCases,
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
