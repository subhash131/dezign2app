import type { ConvexHttpClient } from "convex/browser";
import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_TRANSFORMER_REFERENCE,
  generateCanvasId,
  type NodeLike,
} from "@workspace/canvas";
import type { PipelineStepLike } from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexPatchNodeData,
  convexUpsertEdge,
  convexUpsertNode,
} from "../utils";
import type { CanvasEdgeRecord, CanvasNodeRecord } from "./shared";

function collectStepsRecursive(
  steps: readonly PipelineStepLike[],
): PipelineStepLike[] {
  const out: PipelineStepLike[] = [];
  for (const step of steps) {
    out.push(step);
    for (const key of [
      "thenSteps",
      "elseSteps",
      "trySteps",
      "catchSteps",
      "loopBody",
      "cacheMissSteps",
      "switchDefault",
    ] as const) {
      const branch = step[key];
      if (Array.isArray(branch)) {
        out.push(...collectStepsRecursive(branch as PipelineStepLike[]));
      }
    }
    if (Array.isArray(step.switchCases)) {
      for (const c of step.switchCases as Array<{ steps?: PipelineStepLike[] }>) {
        if (Array.isArray(c?.steps)) out.push(...collectStepsRecursive(c.steps));
      }
    }
    if (Array.isArray(step.parallelBranches)) {
      for (const b of step.parallelBranches as Array<{ steps?: PipelineStepLike[] }>) {
        if (Array.isArray(b?.steps)) out.push(...collectStepsRecursive(b.steps));
      }
    }
  }
  return out;
}

/**
 * Synchronizes canvas ref nodes (`redis-cache`, `storage_operation_ref`,
 * `transformer_ref`) and ingress/egress edges (`langgraph_invoke`, `service_call`,
 * `redis_operation`, `storage_operation`, `transform`) immediately when an
 * endpoint's `pipelineSteps[]` are persisted via MCP tools, so the canvas
 * reflects all step connections without needing to open EndpointConfig first.
 */
export async function syncEndpointCanvasConnections(params: {
  convex: ConvexHttpClient;
  projectId: string;
  serviceNode: NodeLike;
  endpointId: string;
  steps: readonly PipelineStepLike[];
  nodes: CanvasNodeRecord[];
  edges: CanvasEdgeRecord[];
}): Promise<void> {
  const { convex, projectId, serviceNode, endpointId, steps } = params;
  const liveNodes: CanvasNodeRecord[] = [...params.nodes];
  const liveEdges: CanvasEdgeRecord[] = [...params.edges];
  const flatSteps = collectStepsRecursive(steps);
  const endpointInHandle = `endpoint-in-${endpointId}`;
  const endpointOutHandle = `endpoint-out-${endpointId}`;
  const basePos = serviceNode.position || { x: 300, y: 200 };

  const upsertEdgeIfMissing = async (edge: {
    id: string;
    source: string;
    target: string;
    sourceHandle?: string;
    targetHandle?: string;
    type: string;
    data?: Record<string, unknown>;
  }) => {
    const exists = liveEdges.some(
      (e) =>
        e.source === edge.source &&
        e.target === edge.target &&
        (!edge.sourceHandle || !e.sourceHandle || e.sourceHandle === edge.sourceHandle) &&
        (!edge.targetHandle || !e.targetHandle || e.targetHandle === edge.targetHandle),
    );
    if (exists) return;
    await convexUpsertEdge(convex, projectId, {
      edgeId: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
      type: edge.type,
      data: edge.data,
    });
    liveEdges.push(edge as CanvasEdgeRecord);
  };

  for (const s of flatSteps) {
    // 1. redis_operation -> redis-cache node + connection edge
    if (s.type === "redis_operation" && s.tableNodeId && s.tableNodeId !== "__none__") {
      const schemaId = String(s.tableNodeId);
      const instanceId = s.databaseId ? String(s.databaseId) : undefined;
      let cacheNode = liveNodes.find(
        (n) =>
          n.type === "redis-cache" &&
          ((schemaId !== "__direct__" &&
            (n.data?.schemaRef === schemaId || n.id === schemaId)) ||
            (schemaId === "__direct__" &&
              (n.data?.databaseId === instanceId || n.id === instanceId))),
      );
      if (!cacheNode && schemaId !== "__direct__") {
        cacheNode = liveNodes.find(
          (n) => n.type === "redis-cache" && n.data?.schemaRef === schemaId,
        );
      }

      if (!cacheNode) {
        const targetSchemaNode = liveNodes.find((n) => n.id === schemaId);
        const resolvedDbId =
          instanceId ||
          (typeof targetSchemaNode?.data?.databaseId === "string"
            ? targetSchemaNode.data.databaseId
            : undefined);
        const targetInstanceNode = liveNodes.find((n) => n.id === resolvedDbId);
        const schemaLabel =
          (typeof targetSchemaNode?.data?.label === "string" && targetSchemaNode.data.label) ||
          (schemaId === "__direct__"
            ? `${(typeof targetInstanceNode?.data?.label === "string" && targetInstanceNode.data.label) || "Redis"} Direct`
            : "Redis Cache");

        const newCacheId = generateCanvasId("redis_cache");
        const existingCacheCount = liveNodes.filter((n) => n.type === "redis-cache").length;
        const pos = {
          x: basePos.x - 340,
          y: basePos.y + existingCacheCount * 90,
        };
        const data: Record<string, unknown> = {
          label: schemaLabel,
          ...(schemaId !== "__direct__" ? { schemaRef: schemaId } : {}),
          ...(resolvedDbId ? { databaseId: resolvedDbId } : {}),
          description: `Reference to ${schemaLabel}`,
        };
        await convexUpsertNode(convex, projectId, newCacheId, "redis-cache", pos, data);
        cacheNode = {
          id: newCacheId,
          type: "redis-cache",
          position: pos,
          data,
        } as CanvasNodeRecord;
        liveNodes.push(cacheNode);
      }

      await upsertEdgeIfMissing({
        id: `edge-rediscache-${cacheNode.id}-${serviceNode.id}-${endpointId}`,
        source: cacheNode.id,
        target: serviceNode.id,
        sourceHandle: "database-source",
        targetHandle: endpointInHandle,
        type: BACKEND_EDGE_CONNECTION,
      });
    }

    // 2. storage_operation -> storage_operation_ref node + reference & connection edges
    if (s.type === "storage_operation" && (s.storageNodeId || s.bucketId)) {
      const storageNodeId = s.storageNodeId ? String(s.storageNodeId) : undefined;
      const bucketId = s.bucketId ? String(s.bucketId) : undefined;
      const storageRefTypes = new Set([
        "storage_operation_ref",
        "storage_ref",
        "bucket_ref",
        "storage_bucket_ref",
        "StorageBucketRefNode",
      ]);

      let refNode = liveNodes.find((n) => {
        if (!n.type || !storageRefTypes.has(n.type)) return false;
        const matchesStorage = !storageNodeId || n.data?.storageNodeId === storageNodeId;
        const matchesBucket =
          !bucketId || n.data?.bucketId === bucketId || n.data?.bucketName === bucketId;
        if (!matchesStorage || !matchesBucket) return false;
        return (
          n.data?.targetServiceId === serviceNode.id ||
          liveEdges.some(
            (e) =>
              (e.source === serviceNode.id && e.target === n.id) ||
              (e.target === serviceNode.id && e.source === n.id),
          )
        );
      });

      const targetStorageNode =
        liveNodes.find((n) => n.type === "storage" && n.id === storageNodeId) ||
        liveNodes.find((n) => n.type === "storage");
      const resolvedStorageId = targetStorageNode?.id || storageNodeId;
      const targetBuckets = Array.isArray(targetStorageNode?.data?.buckets)
        ? (targetStorageNode.data.buckets as Array<{ id?: string; name?: string }>)
        : [];
      const resolvedBucket = bucketId || targetBuckets[0]?.name || "default-bucket";
      const fnName = s.functionRef?.name || s.operationId || "uploadObject";

      if (!refNode) {
        const newRefId = generateCanvasId("storage_ref");
        const existingRefCount = liveNodes.filter(
          (n) => (n.type && storageRefTypes.has(n.type)) || n.type === "db_ref" || n.type === "redis-cache",
        ).length;
        const pos = {
          x: basePos.x - 340,
          y: basePos.y + existingRefCount * 110,
        };
        const data: Record<string, unknown> = {
          label: resolvedBucket,
          ...(resolvedStorageId ? { storageNodeId: resolvedStorageId } : {}),
          storageProvider:
            (typeof targetStorageNode?.data?.storageProvider === "string" &&
              targetStorageNode.data.storageProvider) ||
            "s3",
          bucketId: resolvedBucket,
          bucketName: resolvedBucket,
          targetServiceId: serviceNode.id,
          description: `Reference to ${resolvedBucket}`,
        };
        await convexUpsertNode(
          convex,
          projectId,
          newRefId,
          "storage_operation_ref",
          pos,
          data,
        );
        refNode = {
          id: newRefId,
          type: "storage_operation_ref",
          position: pos,
          data,
        } as CanvasNodeRecord;
        liveNodes.push(refNode);
      }

      if (resolvedStorageId && resolvedBucket) {
        const bucketObj = targetBuckets.find(
          (b) => b.id === resolvedBucket || b.name === resolvedBucket,
        );
        const resolvedBucketId = bucketObj?.id || resolvedBucket;
        await upsertEdgeIfMissing({
          id: `edge-storage-ref-${resolvedStorageId}-${resolvedBucketId}-${refNode.id}`,
          source: resolvedStorageId,
          target: refNode.id,
          sourceHandle: `buckets:out:${resolvedBucketId}`,
          targetHandle: "storage-ref-header",
          type: "storage-reference",
        });
      }

      await upsertEdgeIfMissing({
        id: `edge-storage-op-${refNode.id}-${serviceNode.id}-${endpointId}-${fnName}`,
        source: refNode.id,
        target: serviceNode.id,
        sourceHandle: `func-out-${fnName}`,
        targetHandle: endpointInHandle,
        type: BACKEND_EDGE_CONNECTION,
      });
    }

    // 3. transform -> transformer_ref (global) or direct edge (local)
    if (s.type === "transform" && (s.transformerNodeId || s.functionRef?.name)) {
      const trId = s.transformerNodeId ? String(s.transformerNodeId) : undefined;
      const fnName = s.functionRef?.name ? String(s.functionRef.name) : undefined;
      const masterNode = liveNodes.find(
        (n) =>
          (n.type === "transformer" || n.type === "transformer_ref") &&
          ((trId &&
            (n.id === trId ||
              (n.type === "transformer_ref" && n.data?.transformerRef === trId))) ||
            (fnName &&
              (n.data?.functionName === fnName ||
                n.data?.label === fnName ||
                n.id === fnName))),
      );

      const isGlobal =
        masterNode?.type === "transformer_ref" ||
        masterNode?.data?.scope === "global" ||
        masterNode?.data?.isGlobal === true;
      const masterId =
        masterNode?.type === "transformer_ref"
          ? (typeof masterNode.data?.transformerRef === "string"
              ? masterNode.data.transformerRef
              : masterNode.id)
          : masterNode?.id || trId;

      if (isGlobal && masterId) {
        let refNode = liveNodes.find(
          (n) =>
            n.type === "transformer_ref" &&
            (n.data?.targetServiceId === serviceNode.id ||
              liveEdges.some((e) => e.source === n.id && e.target === serviceNode.id)),
        );

        if (!refNode) {
          const newRefId = generateCanvasId("transformer_ref");
          const pos = computeNextTierPosition(liveNodes, "transformer_ref", {
            anchorNodeId: serviceNode.id,
            offsetX: -300,
          });
          const label = `${fnName || (typeof masterNode?.data?.label === "string" ? masterNode.data.label : "Transformer")} (Ref)`;
          const data: Record<string, unknown> = {
            label,
            transformerRef: masterId,
            targetServiceId: serviceNode.id,
            targetEndpointId: endpointId,
            targetEndpointIds: [endpointId],
          };
          await convexUpsertNode(
            convex,
            projectId,
            newRefId,
            "transformer_ref",
            pos,
            data,
          );
          refNode = {
            id: newRefId,
            type: "transformer_ref",
            position: pos,
            data,
          } as CanvasNodeRecord;
          liveNodes.push(refNode);
        } else {
          const curEpIds = Array.isArray(refNode.data?.targetEndpointIds)
            ? (refNode.data.targetEndpointIds as string[])
            : [];
          if (!curEpIds.includes(endpointId)) {
            const nextEpIds = [...curEpIds, endpointId];
            await convexPatchNodeData(convex, projectId, refNode.id, {
              targetServiceId: serviceNode.id,
              targetEndpointIds: nextEpIds,
              targetEndpointId: nextEpIds[0],
            });
            refNode.data = {
              ...refNode.data,
              label: refNode.data?.label || "Transformer (Ref)",
              targetServiceId: serviceNode.id,
              targetEndpointIds: nextEpIds,
              targetEndpointId: nextEpIds[0],
            } as CanvasNodeRecord["data"];
          }
        }

        const actualMaster = liveNodes.find((n) => n.id === masterId);
        if (actualMaster) {
          await upsertEdgeIfMissing({
            id: `edge-ref-link-${actualMaster.id}-${refNode.id}`,
            source: actualMaster.id,
            target: refNode.id,
            sourceHandle: "transformer-out",
            targetHandle: "transformer-in",
            type: BACKEND_EDGE_TRANSFORMER_REFERENCE,
          });
        }

        await upsertEdgeIfMissing({
          id: `edge-ref-${refNode.id}-${endpointId}`,
          source: refNode.id,
          target: serviceNode.id,
          sourceHandle: "transformer-out",
          targetHandle: endpointInHandle,
          type: BACKEND_EDGE_CONNECTION,
        });
      } else if (masterNode) {
        await upsertEdgeIfMissing({
          id: `edge-local-tr-${masterNode.id}-${endpointId}`,
          source: masterNode.id,
          target: serviceNode.id,
          sourceHandle: "transformer-out",
          targetHandle: endpointInHandle,
          type: BACKEND_EDGE_CONNECTION,
        });
      }
    }

    // 4. langgraph_invoke -> langgraph node connection edge
    if (s.type === "langgraph_invoke") {
      const targetLgId = s.langGraphTargetNodeId
        ? String(s.langGraphTargetNodeId)
        : undefined;
      const lgNode = liveNodes.find(
        (n) => n.type === "langgraph" && (targetLgId ? n.id === targetLgId : true),
      );
      if (lgNode) {
        await upsertEdgeIfMissing({
          id: `edge-lg-${lgNode.id}-${serviceNode.id}-${endpointId}`,
          source: lgNode.id,
          target: serviceNode.id,
          sourceHandle: "langgraph-out",
          targetHandle: endpointInHandle,
          type: BACKEND_EDGE_CONNECTION,
        });
      }
    }

    // 5. service_call -> inter-service connection edge
    if (s.type === "service_call" && s.databaseId && s.databaseId !== serviceNode.id) {
      const targetServiceId = String(s.databaseId);
      const targetEndpointId = s.tableNodeId ? String(s.tableNodeId) : undefined;
      const targetNode = liveNodes.find((n) => n.id === targetServiceId);
      if (targetNode) {
        await upsertEdgeIfMissing({
          id: `edge-service-${serviceNode.id}-${targetServiceId}-${endpointId}`,
          source: serviceNode.id,
          target: targetServiceId,
          sourceHandle: endpointOutHandle,
          targetHandle: targetEndpointId
            ? `endpoint-in-${targetEndpointId}`
            : `endpoint-in-${targetServiceId}`,
          type: BACKEND_EDGE_CONNECTION,
          data: {
            isServiceCall: true,
            targetServiceId,
            ...(targetEndpointId ? { targetEndpointId } : {}),
            sourceEndpointId: endpointId,
          },
        });
      }
    }
  }
}
