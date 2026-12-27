import {
  BACKEND_EDGE_CONNECTION,
  BACKEND_EDGE_MESSAGE,
  WEBSOCKET_HANDLE_PREFIXES,
} from "@workspace/canvas";
import { websocketEdgeDataSchema } from "@workspace/canvas/schemas";
import { z } from "zod";
import { defineEdgeTool, pickDefinedEdgeData } from "./registry";

interface WsItemLike {
  id?: string;
}

function readWsIds(nodeData: Record<string, unknown> | undefined, key: string): Set<string> {
  const list = Array.isArray(nodeData?.[key]) ? (nodeData[key] as WsItemLike[]) : [];
  return new Set(list.map((x) => x?.id).filter((id): id is string => Boolean(id)));
}

function isWebSocketHandle(handle: string | undefined): boolean {
  if (!handle) return false;
  return (
    handle === WEBSOCKET_HANDLE_PREFIXES.NODE_IN ||
    handle.startsWith("ws-emit-") ||
    handle.startsWith("ws-listen-") ||
    handle.startsWith("ws-client-emit-") ||
    handle.startsWith("ws-client-listen-")
  );
}

export const websocketEdgeEntry = defineEdgeTool({
  kind: "websocket",
  name: "connect_websocket_edge",
  description:
    "Create or update a 4-section WebSocket edge (`ws-client-emit-in/out-*`, `ws-client-listen-in/out-*`, `ws-emit-in/out-*`, `ws-listen-in/out-*`, `ws-listen-in-wsl-*`, `ws-node-in`). Strictly enforces: NO `service-out` handle (ServiceNode has none; use `endpoint-out-<epId>` or `ws-listen-out-<lsId>` -> `ws-listen-in-wsl-<wsId>-<lsId>`), NO legacy `rtc-in-wsl-*` / `rtc-out-` handles for WebSockets, and validates target items exist on `WebSocketNode`.",
  edgeTypes: [BACKEND_EDGE_CONNECTION, BACKEND_EDGE_MESSAGE],
  schema: z.object({
    sourceNodeId: z.string().describe("Source node ID"),
    targetNodeId: z.string().describe("Target node ID"),
    sourceHandle: z
      .string()
      .describe(
        "Exact source handle ID (e.g. 'events-<actId>', 'ws-client-listen-out-<clId>', 'ws-client-emit-out-<ceId>', 'ws-emit-out-<emId>', 'ws-listen-out-<lsId>', 'endpoint-out-<epId>'). NEVER 'service-out'.",
      ),
    targetHandle: z
      .string()
      .describe(
        "Exact target handle ID (e.g. 'ws-client-emit-in-<ceId>', 'ws-client-listen-in-<wlId>', 'ws-client-listen-in-<clId>', 'ws-listen-in-<lsId>', 'ws-listen-in-wsl-<wsId>-<lsId>', 'ws-emit-in-<emId>', 'ws-node-in'). NEVER 'rtc-in-wsl-*'.",
      ),
    ...websocketEdgeDataSchema.shape,
  }),
  beforeConnect: ({ sourceNode, targetNode, sourceHandle, targetHandle }) => {
    const sType = sourceNode.type || "";
    const tType = targetNode.type || "";

    if (
      sType !== "websocket" &&
      tType !== "websocket" &&
      !isWebSocketHandle(sourceHandle) &&
      !isWebSocketHandle(targetHandle)
    ) {
      return {
        valid: false,
        error: "invalid_websocket_edge",
        message: `connect_websocket_edge requires a 'websocket' node or 'ws-*' handles (got "${sType}" -> "${tType}").`,
      };
    }

    if (sourceHandle === "service-out" || targetHandle === "service-out") {
      return {
        valid: false,
        error: "invalid_service_out_handle",
        message:
          "ServiceNode has NO 'service-out' handle. Use 'endpoint-out-<epId>' -> 'ws-emit-in-<emId>', 'ws-listen-out-<lsId>' -> 'ws-listen-in-wsl-<wsId>-<lsId>', or upsert_websocket(attachMode: 'attach', hostServiceNodeId).",
      };
    }

    if (
      sourceHandle?.startsWith("rtc-") ||
      targetHandle?.startsWith("rtc-in-wsl-")
    ) {
      return {
        valid: false,
        error: "legacy_rtc_handle_forbidden",
        message:
          "Legacy 'rtc-out-' / 'rtc-in-wsl-' handles are forbidden on WebSocket edges. Use 'ws-client-listen-out-<clId>' -> 'ws-client-listen-in-<wlId>' / 'ws-listen-in-wsl-<wsId>-<lsId>' instead.",
      };
    }

    const checkWsItemExists = (
      wsNodeData: Record<string, unknown> | undefined,
      handle: string | undefined,
    ): string | undefined => {
      if (!handle) return undefined;
      if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN.length);
        if (!readWsIds(wsNodeData, "clientEmitters").has(id)) {
          return `Client emitter "${id}" not found in WebSocketNode.clientEmitters[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_OUT)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_OUT.length);
        if (!readWsIds(wsNodeData, "clientEmitters").has(id)) {
          return `Client emitter "${id}" not found in WebSocketNode.clientEmitters[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_IN)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_IN.length);
        if (!readWsIds(wsNodeData, "clientListeners").has(id)) {
          return `Client listener "${id}" not found in WebSocketNode.clientListeners[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT.length);
        if (!readWsIds(wsNodeData, "clientListeners").has(id)) {
          return `Client listener "${id}" not found in WebSocketNode.clientListeners[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.EMIT_IN)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.EMIT_IN.length);
        if (!readWsIds(wsNodeData, "emitters").has(id)) {
          return `Server emitter "${id}" not found in WebSocketNode.emitters[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.EMIT_OUT)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.EMIT_OUT.length);
        if (!readWsIds(wsNodeData, "emitters").has(id)) {
          return `Server emitter "${id}" not found in WebSocketNode.emitters[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.LISTEN_IN) && !handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.SERVICE_WS_LISTENER_IN)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.LISTEN_IN.length);
        if (!readWsIds(wsNodeData, "listeners").has(id)) {
          return `Server listener "${id}" not found in WebSocketNode.listeners[]`;
        }
      } else if (handle.startsWith(WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT)) {
        const id = handle.slice(WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT.length);
        if (!readWsIds(wsNodeData, "listeners").has(id)) {
          return `Server listener "${id}" not found in WebSocketNode.listeners[]`;
        }
      }
      return undefined;
    };

    if (sType === "websocket") {
      const err = checkWsItemExists(sourceNode.data, sourceHandle);
      if (err) {
        return { valid: false, error: "missing_ws_item", message: err };
      }
    }
    if (tType === "websocket") {
      const err = checkWsItemExists(targetNode.data, targetHandle);
      if (err) {
        return { valid: false, error: "missing_ws_item", message: err };
      }
    }

    return { valid: true };
  },
  extractEdgeData: (input) =>
    pickDefinedEdgeData({
      isPushToClient: input.isPushToClient,
      sequenceOrder: input.sequenceOrder,
      label: input.label,
    }),
  formatLog: (args) => {
    const src = typeof args.sourceHandle === "string" ? args.sourceHandle : args.sourceNodeId || "ws";
    const tgt = typeof args.targetHandle === "string" ? args.targetHandle : args.targetNodeId || "ws";
    return `WebSocket Wire: ${src} -> ${tgt}`;
  },
});

export const connectWebSocketEdgeTool = websocketEdgeEntry.tool;
