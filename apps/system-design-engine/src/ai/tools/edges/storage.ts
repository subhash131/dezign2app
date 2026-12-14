import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_STORAGE_REFERENCE,
  getStorageBucketOutHandle,
  STORAGE_REF_HEADER_HANDLE,
} from "@workspace/canvas";
import { storageEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const STORAGE_NODE_TYPES = [
  "storage",
  "storage_operation_ref",
  "storage_ref",
  "bucket_ref",
  "storage_bucket_ref",
  "StorageBucketRefNode",
  "StorageOperationRefNode",
] as const;

export const storageEdgeEntry = defineEdgeTool({
  kind: "storage",
  name: "connect_storage_edge",
  description:
    "Create or update an Object Storage / Bucket edge (`storage-reference` / `connection`): `storage` (`buckets:out:<bucketId>`) -> `storage_operation_ref` (`storage-ref-header`), or `storage_operation_ref` (`func-out-<op>`) / `webPage` (`events-<actId>`) -> `service` (`endpoint-in-<epId>`) / `storage_operation_ref`. Auto-binds bucket metadata onto the ref node.",
  edgeTypes: [BACKEND_EDGE_STORAGE_REFERENCE, BACKEND_EDGE_CONNECTION],
  requireAnyNodeTypes: STORAGE_NODE_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...storageEdgeDataSchema.shape,
  }),
  beforeConnect: ({ input, sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";
    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (
      sType === "storage" &&
      (tType === "storage_operation_ref" ||
        tType === "storage_ref" ||
        tType === "bucket_ref" ||
        tType === "storage_bucket_ref")
    ) {
      if (!effSourceHandle) {
        const buckets = Array.isArray(sourceNode.data?.buckets)
          ? (sourceNode.data.buckets as Array<{ id?: string; name?: string }>)
          : [];
        const matched = input.bucketId
          ? buckets.find((b) => b.id === input.bucketId || b.name === input.bucketId)
          : buckets[0];
        if (matched?.id) {
          effSourceHandle = getStorageBucketOutHandle(matched.id);
        }
      }
      if (!effTargetHandle) {
        effTargetHandle = STORAGE_REF_HEADER_HANDLE;
      }
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
      targetHandle: effTargetHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      sequenceOrder: input.sequenceOrder,
      isStorageOperationBinding: input.isStorageOperationBinding,
      actionId: input.actionId,
      operationName: input.operationName,
      bucketId: input.bucketId,
      storageNodeId: input.storageNodeId,
      refNodeId: input.refNodeId,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "storage";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Storage Wire: ${src} -> ${tgt}`;
  },
});

export const connectStorageEdgeTool = storageEdgeEntry.tool;
