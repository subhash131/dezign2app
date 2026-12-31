import { describe, it, expect, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { syncEndpointCanvasConnections } from "../tools/endpointStepCanvasSync";
import type { ConvexHttpClient } from "convex/browser";
import type { CanvasEdgeRecord, CanvasNodeRecord } from "../tools/shared";

function createMockConvex() {
  const upsertedNodes: Array<Record<string, unknown>> = [];
  const patchedNodes: Array<Record<string, unknown>> = [];
  const upsertedEdges: Array<Record<string, unknown>> = [];

  const convex = {
    mutation: vi.fn(async (ref: unknown, args: Record<string, unknown>) => {
      const name = getFunctionName(ref as Parameters<typeof getFunctionName>[0]);
      if (name === "canvas:upsertBackendNode") upsertedNodes.push(args);
      else if (name === "canvas:patchNodeData") patchedNodes.push(args);
      else if (name === "canvas:upsertBackendEdge") upsertedEdges.push(args);
      return { ok: true };
    }),
  } as unknown as ConvexHttpClient;

  return { convex, upsertedNodes, patchedNodes, upsertedEdges };
}

describe("syncEndpointCanvasConnections", () => {
  it("creates redis-cache, storage_operation_ref, transformer_ref, langgraph, and service_call nodes/edges immediately", async () => {
    const { convex, upsertedNodes, upsertedEdges } = createMockConvex();

    const serviceNode: CanvasNodeRecord = {
      id: "svc-1",
      type: "service",
      position: { x: 500, y: 200 },
      data: { label: "API Service" },
    } as CanvasNodeRecord;

    const targetServiceNode: CanvasNodeRecord = {
      id: "svc-2",
      type: "service",
      position: { x: 900, y: 200 },
      data: { label: "Billing Service" },
    } as CanvasNodeRecord;

    const redisSchemaNode: CanvasNodeRecord = {
      id: "redis-schema-1",
      type: "redis-schema",
      position: { x: 100, y: 100 },
      data: { label: "SessionCache", databaseId: "redis-inst-1" },
    } as CanvasNodeRecord;

    const storageNode: CanvasNodeRecord = {
      id: "storage-1",
      type: "storage",
      position: { x: 100, y: 300 },
      data: {
        label: "Uploads",
        storageProvider: "s3",
        buckets: [{ id: "bucket-uploads", name: "uploads" }],
      },
    } as CanvasNodeRecord;

    const transformerNode: CanvasNodeRecord = {
      id: "tr-global-1",
      type: "transformer",
      position: { x: 100, y: 500 },
      data: {
        label: "formatOrder",
        functionName: "formatOrder",
        scope: "global",
      },
    } as CanvasNodeRecord;

    const langgraphNode: CanvasNodeRecord = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 100, y: 700 },
      data: { label: "Support Agent" },
    } as CanvasNodeRecord;

    const nodes: CanvasNodeRecord[] = [
      serviceNode,
      targetServiceNode,
      redisSchemaNode,
      storageNode,
      transformerNode,
      langgraphNode,
    ];
    const edges: CanvasEdgeRecord[] = [];

    await syncEndpointCanvasConnections({
      convex,
      projectId: "proj-1",
      serviceNode,
      endpointId: "ep-1",
      nodes,
      edges,
      steps: [
        {
          id: "step-redis",
          name: "getSession",
          type: "redis_operation",
          tableNodeId: "redis-schema-1",
          databaseId: "redis-inst-1",
        },
        {
          id: "step-storage",
          name: "uploadFile",
          type: "storage_operation",
          storageNodeId: "storage-1",
          bucketId: "bucket-uploads",
          operationId: "uploadObject",
        },
        {
          id: "step-tr",
          name: "formatOrder",
          type: "transform",
          transformerNodeId: "tr-global-1",
          functionRef: { name: "formatOrder" },
        },
        {
          id: "step-lg",
          name: "runAgent",
          type: "langgraph_invoke",
          langGraphTargetNodeId: "lg-1",
        },
        {
          id: "step-svc",
          name: "callBilling",
          type: "service_call",
          databaseId: "svc-2",
          tableNodeId: "ep-billing",
        },
      ],
    });

    // Created ref nodes: redis-cache, storage_operation_ref, transformer_ref
    expect(upsertedNodes.map((n) => n.type)).toEqual([
      "redis-cache",
      "storage_operation_ref",
      "transformer_ref",
    ]);

    // Created edges:
    // 1. redis-cache -> svc-1
    // 2. storage-1 -> storage_operation_ref (storage-reference)
    // 3. storage_operation_ref -> svc-1
    // 4. tr-global-1 -> transformer_ref (transformer-reference)
    // 5. transformer_ref -> svc-1
    // 6. lg-1 -> svc-1
    // 7. svc-1 -> svc-2 (isServiceCall)
    expect(upsertedEdges).toHaveLength(7);
    expect(
      upsertedEdges.some(
        (e) => e.source === "lg-1" && e.target === "svc-1" && e.targetHandle === "endpoint-in-ep-1",
      ),
    ).toBe(true);
    expect(
      upsertedEdges.some(
        (e) =>
          e.source === "svc-1" &&
          e.target === "svc-2" &&
          e.sourceHandle === "endpoint-out-ep-1" &&
          e.targetHandle === "endpoint-in-ep-billing",
      ),
    ).toBe(true);
  });
});
