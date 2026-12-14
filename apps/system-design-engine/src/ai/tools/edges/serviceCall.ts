import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_REFERENCE,
  BACKEND_EDGE_TRANSFORMER_REFERENCE,
  TRANSFORMER_OUT_HANDLE,
} from "@workspace/canvas";
import { serviceCallEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const SERVICE_CALL_PARTICIPANT_TYPES = [
  "service",
  "serverless",
  "worker",
  "external",
  "transformer",
  "transformer_ref",
  "hook",
  "hook_ref",
] as const;

export const serviceCallEdgeEntry = defineEdgeTool({
  kind: "service_call",
  name: "connect_service_call_edge",
  description:
    "Create or update a Service-to-Service / External / Transformer / Hook edge (`connection`, `transformer-reference`, `reference`). Supports `isServiceCall`, `isPushToClient`, `targetServiceId`, `targetEndpointId`, `sourceEndpointId`, `sequenceOrder`. Auto-bridges global `transformer` nodes via `transformer_ref`.",
  edgeTypes: [
    BACKEND_EDGE_CONNECTION,
    BACKEND_EDGE_TRANSFORMER_REFERENCE,
    BACKEND_EDGE_REFERENCE,
  ],
  requireAnyNodeTypes: SERVICE_CALL_PARTICIPANT_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...serviceCallEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";

    if (sType === "websocket" || tType === "websocket") {
      return {
        valid: false,
        error: "use_connect_websocket_edge",
        message: "Use `connect_websocket_edge` for WebSocketNode connections.",
      };
    }

    let effSourceHandle = sourceHandle;
    if ((sType === "transformer" || sType === "transformer_ref") && !effSourceHandle) {
      effSourceHandle = TRANSFORMER_OUT_HANDLE;
    }

    return {
      valid: true,
      sourceHandle: effSourceHandle,
    };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      isServiceCall: input.isServiceCall,
      isPushToClient: input.isPushToClient,
      targetServiceId: input.targetServiceId,
      targetEndpointId: input.targetEndpointId,
      sourceEndpointId: input.sourceEndpointId,
      sequenceOrder: input.sequenceOrder,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceNodeId === "string" ? args.sourceNodeId : "service";
    const tgt = typeof args.targetNodeId === "string" ? args.targetNodeId : "target";
    return `Service/Ref Wire: ${src} -> ${tgt}`;
  },
});

export const connectServiceCallEdgeTool = serviceCallEdgeEntry.tool;
