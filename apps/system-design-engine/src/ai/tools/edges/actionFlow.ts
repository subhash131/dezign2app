import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_PAGE_REFERENCE,
  PAGE_REF_IN_HANDLE,
  PAGE_REF_OUT_HANDLE,
} from "@workspace/canvas";
import { actionFlowEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import {
  baseEdgeEndpointSchema,
  defineEdgeTool,
  pickDefinedEdgeData,
} from "./registry";

const ACTION_PARTICIPANT_TYPES = ["webPage", "page_ref"] as const;

export const actionFlowEdgeEntry = defineEdgeTool({
  kind: "action_flow",
  name: "connect_action_flow_edge",
  description:
    "Create or update a WebPage action, navigation, or realtime page-reference edge: `webPage` action (`events-<actId>`) -> `service` (`endpoint-in-<epId>`), `page_ref` (`page-ref-in`), `external`, or `transformer`; or `page_ref` (`ref-out`) -> `webPage` (`page-in`, `rtc-right-in-<rtcId>`, `page-reference`). Supports `sequenceOrder` for multi-step ordering. (Do NOT use for WebApp zone -> WebPage or WebSocket 4-section wires.)",
  edgeTypes: [BACKEND_EDGE_CONNECTION, BACKEND_EDGE_PAGE_REFERENCE],
  requireAnyNodeTypes: ACTION_PARTICIPANT_TYPES,
  schema: z.object({
    ...baseEdgeEndpointSchema,
    ...actionFlowEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";

    if (
      (sType === "webApp" && tType === "webPage") ||
      (sType === "webPage" && tType === "webApp")
    ) {
      return {
        valid: false,
        error: "use_connect_web_page_to_zone",
        message: "Use `connect_web_page_to_zone` to connect or move a WebPage to a WebApp zone.",
      };
    }

    if (sType === "websocket" || tType === "websocket") {
      return {
        valid: false,
        error: "use_connect_websocket_edge",
        message: "Use `connect_websocket_edge` for WebSocketNode connections.",
      };
    }

    let effSourceHandle = sourceHandle;
    let effTargetHandle = targetHandle;

    if (sType === "page_ref" && !effSourceHandle) {
      effSourceHandle = PAGE_REF_OUT_HANDLE;
    }
    if (tType === "page_ref" && !effTargetHandle) {
      effTargetHandle = PAGE_REF_IN_HANDLE;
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
      label:
        input.label ??
        (typeof input.sequenceOrder === "number" ? String(input.sequenceOrder) : undefined),
    }),
  formatLog: (args) => {
    const src = typeof args.sourceHandle === "string" ? args.sourceHandle : args.sourceNodeId || "action";
    const tgt = typeof args.targetHandle === "string" ? args.targetHandle : args.targetNodeId || "target";
    return `Action Wire: ${src} -> ${tgt}`;
  },
});

export const connectActionFlowEdgeTool = actionFlowEdgeEntry.tool;
