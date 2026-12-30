"use client";

import { useEffect, useMemo } from "react";
import { useQuery } from "convex/react";
import { z } from "zod";
import { api } from "@workspace/backend/_generated/api";
import type { Doc, Id } from "@workspace/backend/_generated/dataModel";
import {
  isBackendEdgeType,
  isBackendNode,
  mergeLangGraphBundleIntoData,
  type LangGraphBundleRecord,
} from "@workspace/canvas";
import {
  consumedEventSchema,
  endpointSchema,
  nodeDataSchemas,
  publishedEventSchema,
} from "@workspace/canvas/schemas";
import {
  parseResourceHandle,
  useBackendCanvasStore,
  type EndpointWithNode,
  type EventWithNode,
} from "@/lib/stores/backendCanvasStore";
import { useSimulationStore } from "@/lib/stores/simulationStore";
import { useDiskSyncStore } from "@/lib/stores/diskSyncStore";
import type {
  BackendEdge,
  BackendNode,
  SimulationTestCase,
} from "@/types/canvas";

const fullEndpointSchema = endpointSchema.extend({ nodeId: z.string() });
const fullEventSchema = z.union([
  publishedEventSchema.extend({
    nodeId: z.string(),
    variant: z.literal("publish"),
  }),
  consumedEventSchema.extend({
    nodeId: z.string(),
    variant: z.literal("consume"),
  }),
]);

function docToBackendNode(
  doc: Doc<"canvas_architecture_nodes"> | Doc<"canvas_schema_nodes">,
): BackendNode | null {
  if (!isBackendNode(doc.type)) return null;
  const pos = doc.data?.position ?? doc.position;
  const schema = nodeDataSchemas[doc.type];
  const parsed = schema?.safeParse({
    label: doc.data?.label ?? doc.nodeId,
    ...doc.data,
    position: pos,
  });
  const data: BackendNode["data"] =
    parsed && parsed.success
      ? parsed.data
      : { label: doc.data?.label ?? doc.nodeId, position: pos };

  return {
    id: doc.nodeId,
    type: doc.type,
    position: pos,
    data: {
      ...data,
      position: pos,
    },
    fractionalIndex: doc.fractionalIndex,
    parentId: doc.data?.parentId,
    width: typeof doc.data?.width === "number" ? doc.data.width : undefined,
    height: typeof doc.data?.height === "number" ? doc.data.height : undefined,
  };
}

function docToBackendEdge(
  doc: Doc<"canvas_architecture_edges"> | Doc<"canvas_schema_edges">,
): BackendEdge | null {
  if (!isBackendEdgeType(doc.type)) return null;
  const src = parseResourceHandle(doc.sourceHandle);
  const tgt = parseResourceHandle(doc.targetHandle);
  return {
    id: doc.edgeId,
    source: doc.source,
    target: doc.target,
    type: doc.type,
    sourceHandle: doc.sourceHandle ?? undefined,
    targetHandle: doc.targetHandle ?? undefined,
    sourceResourceId: src?.resourceId,
    targetResourceId: tgt?.resourceId,
    resourceType: tgt?.resourceType ?? src?.resourceType,
    data: doc.data,
    fractionalIndex: doc.fractionalIndex,
  };
}

export interface UseLangGraphStudioSyncResult {
  node: BackendNode | undefined;
  isLoading: boolean;
}

/**
 * View-scoped Convex sync hook for `/project/[projectId]/langgraph/[nodeId]`.
 * Fetches ONLY the target LangGraph node bundle (`getLangGraphStudioState`) and
 * the lightweight project resource catalog (`getLangGraphResourceCatalog`),
 * keeping `useBackendCanvasStore` populated for inspector/resource pickers.
 */
export function useLangGraphStudioSync(
  projectId: string,
  nodeId: string,
): UseLangGraphStudioSyncResult {
  const convexProjectId = projectId as Id<"projects">;

  const studioState = useQuery(api.langgraph.getLangGraphStudioState, {
    projectId: convexProjectId,
    nodeId,
  });

  const catalog = useQuery(api.langgraph.getLangGraphResourceCatalog, {
    projectId: convexProjectId,
  });

  useEffect(() => {
    const store = useBackendCanvasStore.getState();
    store.setPreviewMode(true);
    useDiskSyncStore.getState().setHydratedScope(null);
    return () => {
      useBackendCanvasStore.getState().setPreviewMode(false);
      useDiskSyncStore.getState().setHydratedScope(null);
    };
  }, [projectId, nodeId]);

  const hydratedParentNode = useMemo<BackendNode | undefined>(() => {
    if (!studioState?.parentNode || studioState.parentNode.type !== "langgraph") {
      return undefined;
    }
    const baseNode = docToBackendNode(studioState.parentNode);
    if (!baseNode) return undefined;

    const bundle: LangGraphBundleRecord = studioState.bundle;
    const mergedData = mergeLangGraphBundleIntoData(baseNode.data, bundle);
    return {
      ...baseNode,
      data: {
        ...baseNode.data,
        ...mergedData,
        label: baseNode.data.label,
        description: baseNode.data.description,
      },
    };
  }, [studioState]);

  useEffect(() => {
    if (!studioState || !catalog) return;

    const nodeMap = new Map<string, BackendNode>();
    for (const doc of [...catalog.nodes, ...studioState.peerNodes]) {
      const converted = docToBackendNode(doc);
      if (converted) {
        nodeMap.set(converted.id, converted);
      }
    }
    if (hydratedParentNode) {
      nodeMap.set(hydratedParentNode.id, hydratedParentNode);
    }

    const edgeMap = new Map<string, BackendEdge>();
    for (const doc of [...catalog.edges, ...studioState.connectedEdges]) {
      const converted = docToBackendEdge(doc);
      if (converted && nodeMap.has(converted.source) && nodeMap.has(converted.target)) {
        edgeMap.set(converted.id, converted);
      }
    }

    const endpointsMap = new Map<string, EndpointWithNode>();
    const rawEndpoints = [...catalog.endpoints, ...studioState.callerEndpoints];
    for (const rawEp of rawEndpoints) {
      const parsed = fullEndpointSchema.safeParse(rawEp);
      if (parsed.success) {
        endpointsMap.set(parsed.data.id, parsed.data);
      }
    }

    const eventsMap = new Map<string, EventWithNode>();
    const rawEvents = [...catalog.events, ...studioState.callerEvents];
    for (const rawEv of rawEvents) {
      const parsed = fullEventSchema.safeParse(rawEv);
      if (parsed.success) {
        eventsMap.set(`${parsed.data.variant}:${parsed.data.id}`, parsed.data);
      }
    }

    const store = useBackendCanvasStore.getState();
    store.setPreviewMode(true);
    store.setNodesAndEdges(
      Array.from(nodeMap.values()),
      Array.from(edgeMap.values()),
      Array.from(endpointsMap.values()),
      Array.from(eventsMap.values()),
      undefined,
      projectId,
    );

    const testCases: SimulationTestCase[] = studioState.testCases.map((tc) => ({
      ...tc,
    }));
    useSimulationStore.setState({ testCases });
    useDiskSyncStore.getState().setHydratedScope(`${projectId}:langgraph:${nodeId}`);
  }, [studioState, catalog, hydratedParentNode, projectId, nodeId]);

  const isLoading = studioState === undefined || catalog === undefined;

  return {
    node: hydratedParentNode,
    isLoading,
  };
}
