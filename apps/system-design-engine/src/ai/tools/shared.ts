import type { ConvexHttpClient } from "convex/browser";
import {
  buildTypesNodeData,
  generateCanvasId,
  resolveConnectionSideEffects,
  type CustomTypeItem,
  type EdgeLike,
  type EndpointLikeRecord,
  type EventLikeRecord,
  type NodeLike,
} from "@workspace/canvas";
import { computeNextTierPosition } from "../layout/tierLayout";
import { GraphAnnotation } from "../state";
import {
  convexPatchNodeData,
  convexUpsertEdge,
  convexUpsertEndpoint,
  convexUpsertEvent,
  convexUpsertNode,
  fetchCanvasElements,
  getConvexClient,
} from "../utils";
import {
  enrichEndpointDbOperationSteps,
  type EndpointDataForBinding,
} from "./dbOperationBindings";

export function resolveToolContext(config: { configurable?: Record<string, unknown> }) {
  const state = config.configurable?.state as typeof GraphAnnotation.State | undefined;
  if (!state?.projectId) {
    throw new Error("projectId missing from configurable state");
  }
  const convex = getConvexClient(state);
  return { state, projectId: state.projectId, convex };
}

export function snapshotToCanvasRecords(
  snapshot: Awaited<ReturnType<typeof fetchCanvasElements>>,
): {
  nodes: NodeLike[];
  edges: EdgeLike[];
  endpoints: EndpointLikeRecord[];
  events: EventLikeRecord[];
} {
  return {
    nodes: snapshot.rawNodes.map((n) => ({
      id: n.nodeId,
      type: n.type,
      position: n.position,
      data: n.data || {},
    })),
    edges: snapshot.rawEdges.map((e) => ({
      id: e.edgeId,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      type: e.type,
      data: e.data,
    })),
    endpoints: snapshot.endpoints,
    events: snapshot.events,
  };
}

/**
 * Validates and persists a connection edge along with ALL declarative
 * `@workspace/canvas` side-effects (created bridge nodes, node data patches,
 * normalized endpoint/event patches, orphan-safe state objects, and envVars).
 */
export async function applyConnectionWithEffects({
  convex,
  projectId,
  sourceNodeId,
  targetNodeId,
  sourceHandle,
  targetHandle,
  edgeId,
  extraEdgeData,
}: {
  convex: ConvexHttpClient;
  projectId: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceHandle?: string;
  targetHandle?: string;
  edgeId?: string;
  extraEdgeData?: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  message: string;
  edgeId?: string;
  edgeType?: string;
  sourceHandle?: string;
  targetHandle?: string;
  createdNodeIds: string[];
}> {
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges, endpoints, events } = snapshotToCanvasRecords(snapshot);

  const sourceNode = nodes.find((n) => n.id === sourceNodeId);
  const targetNode = nodes.find((n) => n.id === targetNodeId);
  if (!sourceNode || !targetNode) {
    return {
      ok: false,
      message: `Cannot connect: missing node (${!sourceNode ? sourceNodeId : targetNodeId}).`,
      createdNodeIds: [],
    };
  }

  const effects = resolveConnectionSideEffects({
    nodes,
    edges,
    endpoints,
    events,
    sourceNode,
    targetNode,
    sourceHandle,
    targetHandle,
  });

  if (!effects.valid) {
    return {
      ok: false,
      message: `Invalid connection (${sourceNodeId} -> ${targetNodeId}): ${effects.reason || "Rule rejected"}`,
      createdNodeIds: [],
    };
  }

  // 1. Create any automatically synthesized nodes (e.g. transformer_ref)
  const createdNodeIds: string[] = [];
  for (const cn of effects.createdNodes) {
    await convexUpsertNode(convex, projectId, cn.id, cn.type, cn.position, cn.data);
    createdNodeIds.push(cn.id);
  }

  // 2. Patch node data on affected nodes (coalesced per nodeId)
  const mergedNodePatches = new Map<string, Record<string, unknown>>();
  for (const np of effects.nodePatches) {
    const prev = mergedNodePatches.get(np.nodeId) || {};
    mergedNodePatches.set(np.nodeId, { ...prev, ...np.dataPatch });
  }
  for (const [nodeId, dataPatch] of mergedNodePatches.entries()) {
    await convexPatchNodeData(convex, projectId, nodeId, dataPatch);
  }

  // 3. Patch normalized endpoints (strip runtime nodeId field before upsert)
  for (const epPatch of effects.endpointPatches) {
    const existingEp = snapshot.endpoints.find(
      (e) => e.id === epPatch.endpointId && e.nodeId === epPatch.nodeId,
    );
    if (existingEp) {
      const { nodeId: _drop, ...cleanBase } = existingEp;
      const mergedEndpoint = {
        ...cleanBase,
        ...epPatch.patch,
      };
      const enrichedEndpoint = Array.isArray(mergedEndpoint.pipelineSteps)
        ? enrichEndpointDbOperationSteps(
            mergedEndpoint as EndpointDataForBinding,
            nodes,
          )
        : mergedEndpoint;
      await convexUpsertEndpoint(
        convex,
        projectId,
        epPatch.nodeId,
        epPatch.endpointId,
        enrichedEndpoint,
      );
    }
  }

  // 4. Patch normalized events (strip runtime nodeId & variant before upsert)
  for (const evPatch of effects.eventPatches) {
    const existingEv = snapshot.events.find(
      (e) => e.id === evPatch.eventId && e.nodeId === evPatch.nodeId,
    );
    if (existingEv) {
      const { nodeId: _n, variant: _v, ...cleanBase } = existingEv;
      await convexUpsertEvent(
        convex,
        projectId,
        evPatch.nodeId,
        evPatch.eventId,
        evPatch.variant,
        { ...cleanBase, ...evPatch.patch },
      );
    }
  }

  // 5. Persist created edges (e.g. reference + connection around transformer_ref)
  for (const ce of effects.createdEdges) {
    await convexUpsertEdge(convex, projectId, {
      edgeId: ce.id,
      source: ce.source,
      target: ce.target,
      type: ce.type,
      sourceHandle: ce.sourceHandle,
      targetHandle: ce.targetHandle,
      data: ce.data,
      label: ce.label,
    });
  }

  // 6. Persist original edge unless replaced by bridge
  const finalEdgeId = edgeId || generateCanvasId("edge");
  if (!effects.skipOriginalEdge) {
    const mergedData =
      effects.edgeData || extraEdgeData
        ? { ...(effects.edgeData || {}), ...(extraEdgeData || {}) }
        : undefined;
    await convexUpsertEdge(convex, projectId, {
      edgeId: finalEdgeId,
      source: sourceNodeId,
      target: targetNodeId,
      type: effects.edgeType,
      sourceHandle: effects.sourceHandle,
      targetHandle: effects.targetHandle,
      data: mergedData,
      label: effects.edgeLabel,
    });
  }

  return {
    ok: true,
    message: effects.skipOriginalEdge
      ? `Bridged ${sourceNodeId} -> ${targetNodeId} via created ref node(s) [${createdNodeIds.join(", ")}].`
      : `Connected ${sourceNodeId} (${effects.sourceHandle ?? "default"}) -> ${targetNodeId} (${effects.targetHandle ?? "default"}) [${effects.edgeType}].`,
    edgeId: effects.skipOriginalEdge ? effects.createdEdges[0]?.id : finalEdgeId,
    edgeType: effects.edgeType,
    sourceHandle: effects.sourceHandle,
    targetHandle: effects.targetHandle,
    createdNodeIds,
  };
}

/**
 * Ensures built-in or custom types exist on a global `types` node so WebPages,
 * StateStores, or Services can reference them cleanly without duplicate nodes.
 */
export async function ensureCustomTypesOnGlobalNode({
  convex,
  projectId,
  items,
}: {
  convex: ConvexHttpClient;
  projectId: string;
  items: CustomTypeItem[];
}): Promise<string> {
  if (items.length === 0) return "";
  const snapshot = await fetchCanvasElements(convex, projectId);
  const nodes = snapshotToCanvasRecords(snapshot).nodes;

  const targetNode =
    nodes.find(
      (n) =>
        n.type === "types" &&
        !n.data?.isPackageNode &&
        !n.data?.isServiceEndpointSchemas &&
        !n.data?.isLangGraphPackage &&
        n.id !== "types-entity-schemas",
    ) || nodes.find((n) => n.type === "types");

  if (targetNode) {
    const existingTypes = (targetNode.data?.types as CustomTypeItem[] | undefined) || [];
    const nextTypes = [...existingTypes];
    let changed = false;
    for (const item of items) {
      if (!nextTypes.some((t) => t.name === item.name || t.id === item.id)) {
        nextTypes.push(item);
        changed = true;
      }
    }
    if (changed) {
      await convexPatchNodeData(convex, projectId, targetNode.id, { types: nextTypes });
    }
    return targetNode.id;
  }

  const typesId = generateCanvasId("types");
  const pos = computeNextTierPosition(nodes, "types");
  const data = buildTypesNodeData({
    label: "Shared Types",
    scope: "global",
    types: items,
  });
  await convexUpsertNode(convex, projectId, typesId, "types", pos, data);
  return typesId;
}
