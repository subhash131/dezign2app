import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_MESSAGE,
  WEBRTC_HANDLE_PREFIXES,
} from "@workspace/canvas";
import { webrtcEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import type { CanvasNodeRecord } from "../shared";
import { defineEdgeTool, pickDefinedEdgeData } from "./registry";

type RtcSectionKey =
  | "rtcEmitters"
  | "rtcClientEmitters"
  | "rtcListeners"
  | "rtcClientListeners";

function readRtcIds(
  nodeData: CanvasNodeRecord["data"] | undefined,
  key: RtcSectionKey,
): Set<string> {
  const raw = nodeData?.[key];
  const ids = new Set<string>();
  if (!Array.isArray(raw)) return ids;
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      "id" in item &&
      typeof item.id === "string"
    ) {
      ids.add(item.id);
    }
  }
  return ids;
}

function isWebRtcHandle(handle: string | undefined): boolean {
  if (!handle) return false;
  return (
    handle === WEBRTC_HANDLE_PREFIXES.NODE_IN ||
    handle.startsWith("webrtc-emit-") ||
    handle.startsWith("webrtc-listen-") ||
    handle.startsWith("webrtc-client-emit-") ||
    handle.startsWith("webrtc-client-listen-")
  );
}

export const webrtcEdgeEntry = defineEdgeTool({
  kind: "webrtc",
  name: "connect_webrtc_edge",
  description:
    "Create or update a 4-section WebRTC edge (`webrtc-client-emit-in/out-*`, `webrtc-client-listen-in/out-*`, `webrtc-emit-in/out-*`, `webrtc-listen-in/out-*`, `webrtc-listen-in-rtcl-*`, `webrtc-node-in`). Validates that target items exist on `WebRtcNode` and rejects invalid `service-out` handles.",
  edgeTypes: [BACKEND_EDGE_CONNECTION, BACKEND_EDGE_MESSAGE],
  schema: z.object({
    sourceNodeId: z.string().describe("Source node ID"),
    targetNodeId: z.string().describe("Target node ID"),
    sourceHandle: z
      .string()
      .describe(
        "Exact source handle ID (e.g. 'events-<actId>', 'webrtc-client-listen-out-<rtcclId>', 'webrtc-client-emit-out-<rtcceId>', 'webrtc-emit-out-<rtceId>', 'webrtc-listen-out-<rtclId>', 'endpoint-out-<epId>'). NEVER 'service-out'.",
      ),
    targetHandle: z
      .string()
      .describe(
        "Exact target handle ID (e.g. 'webrtc-client-emit-in-<rtcceId>', 'webrtc-client-listen-in-<rtcclId>', 'webrtc-listen-in-<rtclId>', 'webrtc-listen-in-rtcl-<rtcId>-<rtclId>', 'webrtc-emit-in-<rtceId>', 'webrtc-node-in').",
      ),
    ...webrtcEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";

    if (
      sType !== "webrtc" &&
      tType !== "webrtc" &&
      !isWebRtcHandle(sourceHandle) &&
      !isWebRtcHandle(targetHandle)
    ) {
      return {
        valid: false,
        error: "invalid_webrtc_edge",
        message: `connect_webrtc_edge requires a 'webrtc' node or 'webrtc-*' handles (got "${sType}" -> "${tType}").`,
      };
    }

    if (sourceHandle === "service-out" || targetHandle === "service-out") {
      return {
        valid: false,
        error: "invalid_service_out_handle",
        message:
          "ServiceNode has NO 'service-out' handle. Use 'endpoint-out-<epId>' -> 'webrtc-emit-in-<rtceId>', 'webrtc-listen-out-<rtclId>' -> 'webrtc-listen-in-rtcl-<rtcId>-<rtclId>', or upsert_webrtc(attachMode: 'attach', hostServiceNodeId).",
      };
    }

    const checkRtcItemExists = (
      rtcNodeData: CanvasNodeRecord["data"] | undefined,
      handle: string | undefined,
    ): string | undefined => {
      if (!handle) return undefined;
      if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_IN)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_IN.length);
        if (!readRtcIds(rtcNodeData, "rtcClientEmitters").has(id)) {
          return `Client emitter "${id}" not found in WebRtcNode.rtcClientEmitters[]`;
        }
      } else if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_OUT)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_OUT.length);
        if (!readRtcIds(rtcNodeData, "rtcClientEmitters").has(id)) {
          return `Client emitter "${id}" not found in WebRtcNode.rtcClientEmitters[]`;
        }
      } else if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.CLIENT_LISTEN_IN)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.CLIENT_LISTEN_IN.length);
        if (!readRtcIds(rtcNodeData, "rtcClientListeners").has(id)) {
          return `Client listener "${id}" not found in WebRtcNode.rtcClientListeners[]`;
        }
      } else if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.EMIT_IN)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.EMIT_IN.length);
        if (!readRtcIds(rtcNodeData, "rtcEmitters").has(id)) {
          return `Server emitter "${id}" not found in WebRtcNode.rtcEmitters[]`;
        }
      } else if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.EMIT_OUT)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.EMIT_OUT.length);
        if (!readRtcIds(rtcNodeData, "rtcEmitters").has(id)) {
          return `Server emitter "${id}" not found in WebRtcNode.rtcEmitters[]`;
        }
      } else if (
        handle.startsWith(WEBRTC_HANDLE_PREFIXES.LISTEN_IN) &&
        !handle.startsWith(WEBRTC_HANDLE_PREFIXES.SERVICE_WEBRTC_LISTENER_IN)
      ) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.LISTEN_IN.length);
        if (!readRtcIds(rtcNodeData, "rtcListeners").has(id)) {
          return `Server listener "${id}" not found in WebRtcNode.rtcListeners[]`;
        }
      } else if (handle.startsWith(WEBRTC_HANDLE_PREFIXES.LISTEN_OUT)) {
        const id = handle.slice(WEBRTC_HANDLE_PREFIXES.LISTEN_OUT.length);
        if (!readRtcIds(rtcNodeData, "rtcListeners").has(id)) {
          return `Server listener "${id}" not found in WebRtcNode.rtcListeners[]`;
        }
      }
      return undefined;
    };

    if (sType === "webrtc") {
      const err = checkRtcItemExists(sourceNode.data, sourceHandle);
      if (err) {
        return { valid: false, error: "missing_webrtc_item", message: err };
      }
    }
    if (tType === "webrtc") {
      const err = checkRtcItemExists(targetNode.data, targetHandle);
      if (err) {
        return { valid: false, error: "missing_webrtc_item", message: err };
      }
    }

    return { valid: true };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      sequenceOrder: input.sequenceOrder,
      label: input.label,
    }),
  formatLog: (args) => {
    const src =
      typeof args.sourceHandle === "string"
        ? args.sourceHandle
        : args.sourceNodeId || "webrtc";
    const tgt =
      typeof args.targetHandle === "string"
        ? args.targetHandle
        : args.targetNodeId || "webrtc";
    return `WebRTC Wire: ${src} -> ${tgt}`;
  },
});

export const connectWebRtcEdgeTool = webrtcEdgeEntry.tool;
