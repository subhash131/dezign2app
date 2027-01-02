import { tool } from "@langchain/core/tools";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { toConvexRealtimeConnection } from "@workspace/backend/canvas/webPageSyncPayload";
import {
  generateCanvasId,
  WEBRTC_HANDLE_PREFIXES,
  WEBSOCKET_HANDLE_PREFIXES,
  type NodeLike,
} from "@workspace/canvas";
import { z } from "zod";
import {
  convexPatchNodeData,
  convexRemoveEdge,
  fetchCanvasElements,
} from "../../../utils";
import {
  applyConnectionWithEffects,
  resolveToolContext,
  snapshotToCanvasRecords,
} from "../../shared";
import { isPlainObject, readOptionalString, readPlainObjectArray } from "../helpers";
import { hydrateTargetWebPageNode, resolveTargetWebPage } from "./sectionHelpers";
import {
  normalizeActionStepItem,
  sanitizeFrontendActionStepForConvex,
} from "./sectionInputNormalization";

const wsListenerInputSchema = z.object({
  id: z.string().optional(),
  websocketNodeId: z.string().optional(),
  websocketListenerId: z
    .string()
    .optional()
    .describe("Client listener ID from WebSocketNode.data.clientListeners[]"),
  eventName: z.string().optional(),
  description: z.string().optional(),
});

const rtcListenerInputSchema = z.object({
  id: z.string().optional(),
  webrtcNodeId: z.string().optional(),
  webrtcListenerId: z
    .string()
    .optional()
    .describe("Client listener ID from WebRtcNode.data.rtcClientListeners[]"),
  eventName: z.string().optional(),
  description: z.string().optional(),
});

const realtimeConnInputSchema = z.object({
  id: z.string().optional(),
  protocol: z.enum(["SSE", "WEBSOCKET", "WEBRTC", "POLLING", "API_PUSH"]),
  eventName: z.string().optional(),
  room: z.string().optional(),
  pollingIntervalMs: z.number().optional(),
  streamUrl: z.string().optional(),
  description: z.string().optional(),
  websocketNodeId: z.string().optional(),
  webrtcNodeId: z.string().optional(),
  mediaMode: z.enum(["audio", "video", "audio_video", "data"]).optional(),
  enableDataChannel: z.boolean().optional(),
  enableMic: z.boolean().optional(),
  enableSpeaker: z.boolean().optional(),
  enableCamera: z.boolean().optional(),
  enableScreenShare: z.boolean().optional(),
  enableRemoteVideo: z.boolean().optional(),
  iceServerUrl: z.string().optional(),
  isLangGraph: z.boolean().optional(),
  langGraphStreamModes: z.array(z.string()).optional(),
  langGraphStreamingFields: z.array(z.string()).optional(),
  langGraphStreamIncludeReasoning: z.boolean().optional(),
  langGraphTargetNodeId: z.string().optional(),
  subscriptionBindings: z.array(z.any()).optional(),
  actionSteps: z.array(z.any()).optional(),
});

const resetFieldInputSchema = z.object({
  storeId: z.string().optional(),
  storeName: z.string().optional(),
  fieldId: z.string().optional(),
  fieldName: z.string(),
});

const unmountCleanupInputSchema = z.object({
  enabled: z.boolean().optional().default(true),
  resetStoreIds: z.array(z.string()).optional(),
  resetStoreNames: z
    .array(z.string())
    .optional()
    .describe("StateStore names (e.g. 'useChatStore') resolved to store node IDs"),
  resetFields: z.array(resetFieldInputSchema).optional(),
  actionSteps: z.array(z.any()).optional(),
  keepalive: z.boolean().optional(),
});

export const configureWebPageRealtimeAndCleanupBaseSchema = z.object({
  webPageNodeId: z
    .string()
    .describe("Target WebPage node ID, label, or route (e.g. '/chat' or 'page-...')"),
  websocketEnabled: z.boolean().optional(),
  websocketListeners: z.array(wsListenerInputSchema).optional(),
  clearWebsocketListeners: z.boolean().optional(),
  webrtcEnabled: z.boolean().optional(),
  webrtcListeners: z.array(rtcListenerInputSchema).optional(),
  clearWebrtcListeners: z.boolean().optional(),
  realtimeConnections: z.array(realtimeConnInputSchema).optional(),
  clearRealtimeConnections: z.boolean().optional(),
  unmountCleanup: unmountCleanupInputSchema.optional(),
});

export type ConfigureWebPageRealtimeAndCleanupInput = z.infer<
  typeof configureWebPageRealtimeAndCleanupBaseSchema
>;

function findStateStoreByIdOrName(
  stores: readonly NodeLike[],
  idOrName: string,
): NodeLike | undefined {
  const needle = idOrName.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    stores.find((s) => s.id === idOrName.trim()) ??
    stores.find(
      (s) =>
        String(s.data?.storeName || s.data?.label || "")
          .trim()
          .toLowerCase() === needle,
    )
  );
}

/**
 * Configures WebPage realtime subscriptions (`websocketListeners`, `webrtcListeners`,
 * `realtimeConnections`) and `unmountCleanup` (`resetStoreIds`, `resetFields`, `actionSteps`)
 * with automatic edge wiring.
 */
export const configureWebPageRealtimeAndCleanupTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes, edges } = snapshotToCanvasRecords(snapshot);

    const webPages = nodes.filter((n) => n.type === "webPage");
    const page = await hydrateTargetWebPageNode({
      convex,
      projectId,
      nodes,
      page: resolveTargetWebPage(webPages, input.webPageNodeId),
    });
    if (!page) {
      const available = webPages
        .slice(0, 12)
        .map((n) => `${n.id} (${String(n.data?.label || n.data?.route || "Page")})`)
        .join(", ");
      return `Error: webPage "${input.webPageNodeId}" not found.${available ? ` Available webPage nodeIds: ${available}` : ""}`;
    }

    const patch: Record<string, unknown> = {};
    const notes: string[] = [];

    // 1. WebSocket client listeners
    const prevWsListeners = readPlainObjectArray(page.data?.websocketListeners);
    let nextWsListeners = input.clearWebsocketListeners ? [] : [...prevWsListeners];
    if (input.clearWebsocketListeners) {
      for (const e of edges) {
        if (
          (e.target === page.id &&
            e.targetHandle?.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN)) ||
          (e.source === page.id &&
            e.sourceHandle?.startsWith(WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_OUT))
        ) {
          await convexRemoveEdge(convex, projectId, e.id);
        }
      }
    }
    if (input.websocketListeners && input.websocketListeners.length > 0) {
      for (const wl of input.websocketListeners) {
        const wsNode = wl.websocketNodeId
          ? nodes.find((n) => n.id === wl.websocketNodeId && n.type === "websocket")
          : nodes.find((n) => n.type === "websocket");
        const clientListeners = readPlainObjectArray(wsNode?.data?.clientListeners);
        const matchedCl =
          (wl.websocketListenerId
            ? clientListeners.find(
                (c) => readOptionalString(c, "id") === wl.websocketListenerId,
              )
            : undefined) ??
          (wl.eventName
            ? clientListeners.find(
                (c) =>
                  String(readOptionalString(c, "name") || "").trim().toLowerCase() ===
                  wl.eventName!.trim().toLowerCase(),
              )
            : undefined);
        const resolvedListenerId =
          readOptionalString(matchedCl, "id") || wl.websocketListenerId;
        const resolvedEventName =
          wl.eventName || readOptionalString(matchedCl, "name") || undefined;

        const existingMatch = nextWsListeners.find(
          (prev) =>
            (wl.id && prev.id === wl.id) ||
            (resolvedListenerId && prev.websocketListenerId === resolvedListenerId) ||
            (resolvedEventName &&
              String(prev.eventName || "").trim().toLowerCase() ===
                resolvedEventName.trim().toLowerCase()),
        );
        const entry = {
          id:
            wl.id ||
            (typeof existingMatch?.id === "string" ? existingMatch.id : undefined) ||
            generateCanvasId("wscl"),
          ...(wsNode?.id || wl.websocketNodeId
            ? { websocketNodeId: wsNode?.id || wl.websocketNodeId }
            : {}),
          ...(resolvedListenerId ? { websocketListenerId: resolvedListenerId } : {}),
          ...(resolvedEventName ? { eventName: resolvedEventName } : {}),
          ...(wl.description ? { description: wl.description } : {}),
        };
        nextWsListeners = existingMatch
          ? nextWsListeners.map((p) => (p.id === existingMatch.id ? entry : p))
          : [...nextWsListeners, entry];

        if (wsNode && resolvedListenerId && input.websocketEnabled !== false) {
          const wireRes = await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: wsNode.id,
            targetNodeId: page.id,
            sourceHandle: `${WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT}${resolvedListenerId}`,
            targetHandle: `${WEBSOCKET_HANDLE_PREFIXES.PAGE_WS_LISTENER_IN}${entry.id}`,
            extraEdgeData: resolvedEventName ? { label: resolvedEventName } : undefined,
          });
          if (wireRes.ok) {
            notes.push(`wired WS listener "${resolvedEventName || resolvedListenerId}"`);
          }
        }
      }
    }
    if (
      input.websocketListeners !== undefined ||
      input.clearWebsocketListeners ||
      input.websocketEnabled !== undefined
    ) {
      patch.websocketListeners = nextWsListeners;
      patch.websocketEnabled =
        input.websocketEnabled ??
        (nextWsListeners.length > 0
          ? true
          : Boolean(page.data?.websocketEnabled));
    }

    // 2. WebRTC client listeners
    const prevRtcListeners = readPlainObjectArray(page.data?.webrtcListeners);
    let nextRtcListeners = input.clearWebrtcListeners ? [] : [...prevRtcListeners];
    if (input.clearWebrtcListeners) {
      for (const e of edges) {
        if (
          e.source === page.id &&
          e.sourceHandle?.startsWith(WEBRTC_HANDLE_PREFIXES.PAGE_WEBRTC_LISTENER_OUT)
        ) {
          await convexRemoveEdge(convex, projectId, e.id);
        }
      }
    }
    if (input.webrtcListeners && input.webrtcListeners.length > 0) {
      for (const rl of input.webrtcListeners) {
        const rtcNode = rl.webrtcNodeId
          ? nodes.find((n) => n.id === rl.webrtcNodeId && n.type === "webrtc")
          : nodes.find((n) => n.type === "webrtc");
        const clientListeners = readPlainObjectArray(rtcNode?.data?.rtcClientListeners);
        const matchedCl =
          (rl.webrtcListenerId
            ? clientListeners.find(
                (c) => readOptionalString(c, "id") === rl.webrtcListenerId,
              )
            : undefined) ??
          (rl.eventName
            ? clientListeners.find(
                (c) =>
                  String(readOptionalString(c, "name") || "").trim().toLowerCase() ===
                  rl.eventName!.trim().toLowerCase(),
              )
            : undefined);
        const resolvedListenerId =
          readOptionalString(matchedCl, "id") || rl.webrtcListenerId;
        const resolvedEventName =
          rl.eventName || readOptionalString(matchedCl, "name") || undefined;

        const existingMatch = nextRtcListeners.find(
          (prev) =>
            (rl.id && prev.id === rl.id) ||
            (resolvedListenerId && prev.webrtcListenerId === resolvedListenerId) ||
            (resolvedEventName &&
              String(prev.eventName || "").trim().toLowerCase() ===
                resolvedEventName.trim().toLowerCase()),
        );
        const entry = {
          id:
            rl.id ||
            (typeof existingMatch?.id === "string" ? existingMatch.id : undefined) ||
            generateCanvasId("rtccl"),
          ...(rtcNode?.id || rl.webrtcNodeId
            ? { webrtcNodeId: rtcNode?.id || rl.webrtcNodeId }
            : {}),
          ...(resolvedListenerId ? { webrtcListenerId: resolvedListenerId } : {}),
          ...(resolvedEventName ? { eventName: resolvedEventName } : {}),
          ...(rl.description ? { description: rl.description } : {}),
        };
        nextRtcListeners = existingMatch
          ? nextRtcListeners.map((p) => (p.id === existingMatch.id ? entry : p))
          : [...nextRtcListeners, entry];

        if (rtcNode && resolvedListenerId && input.webrtcEnabled !== false) {
          const wireRes = await applyConnectionWithEffects({
            convex,
            projectId,
            sourceNodeId: page.id,
            targetNodeId: rtcNode.id,
            sourceHandle: `${WEBRTC_HANDLE_PREFIXES.PAGE_WEBRTC_LISTENER_OUT}${entry.id}`,
            targetHandle: `${WEBRTC_HANDLE_PREFIXES.CLIENT_LISTEN_IN}${resolvedListenerId}`,
            extraEdgeData: resolvedEventName ? { label: resolvedEventName } : undefined,
          });
          if (wireRes.ok) {
            notes.push(`wired WebRTC listener "${resolvedEventName || resolvedListenerId}"`);
          }
        }
      }
    }
    if (
      input.webrtcListeners !== undefined ||
      input.clearWebrtcListeners ||
      input.webrtcEnabled !== undefined
    ) {
      patch.webrtcListeners = nextRtcListeners;
      patch.webrtcEnabled =
        input.webrtcEnabled ??
        (nextRtcListeners.length > 0
          ? true
          : Boolean(page.data?.webrtcEnabled));
    }

    // 3. Realtime Connections (SSE / Polling / WS / WebRTC / API_PUSH)
    const prevConns = readPlainObjectArray(page.data?.realtimeConnections);
    let nextConns = input.clearRealtimeConnections ? [] : [...prevConns];
    if (input.realtimeConnections && input.realtimeConnections.length > 0) {
      for (const conn of input.realtimeConnections) {
        const existingMatch = nextConns.find(
          (prev) =>
            (conn.id && prev.id === conn.id) ||
            (conn.eventName &&
              String(prev.protocol || "").toUpperCase() === conn.protocol &&
              String(prev.eventName || "").trim().toLowerCase() ===
                conn.eventName.trim().toLowerCase()),
        );
        const builtConn = {
          ...(existingMatch || {}),
          id:
            conn.id ||
            (typeof existingMatch?.id === "string" ? existingMatch.id : undefined) ||
            generateCanvasId("rtc"),
          protocol: conn.protocol,
          ...(conn.eventName !== undefined ? { eventName: conn.eventName } : {}),
          ...(conn.room !== undefined ? { room: conn.room } : {}),
          ...(conn.pollingIntervalMs !== undefined
            ? { pollingIntervalMs: conn.pollingIntervalMs }
            : {}),
          ...(conn.streamUrl !== undefined ? { streamUrl: conn.streamUrl } : {}),
          ...(conn.description !== undefined ? { description: conn.description } : {}),
          ...(conn.websocketNodeId !== undefined ? { websocketNodeId: conn.websocketNodeId } : {}),
          ...(conn.webrtcNodeId !== undefined ? { webrtcNodeId: conn.webrtcNodeId } : {}),
          ...(conn.mediaMode !== undefined ? { mediaMode: conn.mediaMode } : {}),
          ...(conn.enableDataChannel !== undefined ? { enableDataChannel: conn.enableDataChannel } : {}),
          ...(conn.enableMic !== undefined ? { enableMic: conn.enableMic } : {}),
          ...(conn.enableSpeaker !== undefined ? { enableSpeaker: conn.enableSpeaker } : {}),
          ...(conn.enableCamera !== undefined ? { enableCamera: conn.enableCamera } : {}),
          ...(conn.enableScreenShare !== undefined ? { enableScreenShare: conn.enableScreenShare } : {}),
          ...(conn.enableRemoteVideo !== undefined ? { enableRemoteVideo: conn.enableRemoteVideo } : {}),
          ...(conn.iceServerUrl !== undefined ? { iceServerUrl: conn.iceServerUrl } : {}),
          ...(conn.isLangGraph !== undefined ? { isLangGraph: conn.isLangGraph } : {}),
          ...(conn.langGraphStreamModes !== undefined ? { langGraphStreamModes: conn.langGraphStreamModes } : {}),
          ...(conn.langGraphStreamingFields !== undefined ? { langGraphStreamingFields: conn.langGraphStreamingFields } : {}),
          ...(conn.langGraphStreamIncludeReasoning !== undefined
            ? { langGraphStreamIncludeReasoning: conn.langGraphStreamIncludeReasoning }
            : {}),
          ...(conn.langGraphTargetNodeId !== undefined ? { langGraphTargetNodeId: conn.langGraphTargetNodeId } : {}),
          ...(conn.subscriptionBindings !== undefined ? { subscriptionBindings: conn.subscriptionBindings } : {}),
          ...(conn.actionSteps !== undefined
            ? {
                actionSteps: (Array.isArray(conn.actionSteps) ? conn.actionSteps : []).map(
                  (st, idx) =>
                    sanitizeFrontendActionStepForConvex(normalizeActionStepItem(st), idx),
                ),
              }
            : {}),
        };
        nextConns = existingMatch
          ? nextConns.map((p) => (p.id === existingMatch.id ? builtConn : p))
          : [...nextConns, builtConn];
        notes.push(`configured ${conn.protocol} listener "${conn.eventName || builtConn.id}"`);
      }
    }
    if (input.realtimeConnections !== undefined || input.clearRealtimeConnections) {
      patch.realtimeConnections = nextConns;
    }

    // 4. Page Unmount Cleanup
    if (input.unmountCleanup) {
      const stateStores = nodes.filter((n) => n.type === "state_store");
      const prevCleanup = isPlainObject(page.data?.unmountCleanup)
        ? page.data.unmountCleanup
        : {};

      const resolvedStoreIds = new Set<string>(
        Array.isArray(input.unmountCleanup.resetStoreIds)
          ? input.unmountCleanup.resetStoreIds
          : Array.isArray(prevCleanup.resetStoreIds)
            ? (prevCleanup.resetStoreIds as string[])
            : [],
      );
      for (const storeRef of input.unmountCleanup.resetStoreNames ?? []) {
        const found = findStateStoreByIdOrName(stateStores, storeRef);
        if (found) resolvedStoreIds.add(found.id);
      }

      const resolvedFields: Array<{
        storeId: string;
        storeName: string;
        fieldId?: string;
        fieldName: string;
      }> = [];
      for (const rf of input.unmountCleanup.resetFields ?? []) {
        const store =
          (rf.storeId ? findStateStoreByIdOrName(stateStores, rf.storeId) : undefined) ??
          (rf.storeName ? findStateStoreByIdOrName(stateStores, rf.storeName) : undefined) ??
          stateStores.find((s) =>
            readPlainObjectArray(s.data?.fields).some(
              (f) =>
                String(readOptionalString(f, "name") || "").trim().toLowerCase() ===
                rf.fieldName.trim().toLowerCase(),
            ),
          );
        const storeFields = readPlainObjectArray(store?.data?.fields);
        const matchedField =
          (rf.fieldId
            ? storeFields.find((f) => readOptionalString(f, "id") === rf.fieldId)
            : undefined) ??
          storeFields.find(
            (f) =>
              String(readOptionalString(f, "name") || "").trim().toLowerCase() ===
              rf.fieldName.trim().toLowerCase(),
          );
        const storeId = store?.id || rf.storeId || "";
        const storeName =
          readOptionalString(store?.data, "storeName") ||
          readOptionalString(store?.data, "label") ||
          rf.storeName ||
          storeId;
        if (!storeId) continue;
        resolvedFields.push({
          storeId,
          storeName,
          ...(readOptionalString(matchedField, "id") || rf.fieldId
            ? { fieldId: readOptionalString(matchedField, "id") || rf.fieldId }
            : {}),
          fieldName: readOptionalString(matchedField, "name") || rf.fieldName,
        });
      }

      const nextCleanup = {
        enabled: input.unmountCleanup.enabled ?? true,
        resetStoreIds: Array.from(resolvedStoreIds),
        resetFields:
          input.unmountCleanup.resetFields !== undefined
            ? resolvedFields
            : Array.isArray(prevCleanup.resetFields)
              ? prevCleanup.resetFields
              : [],
        ...(input.unmountCleanup.actionSteps !== undefined
          ? {
              actionSteps: (Array.isArray(input.unmountCleanup.actionSteps)
                ? input.unmountCleanup.actionSteps
                : []
              ).map((st, idx) =>
                sanitizeFrontendActionStepForConvex(normalizeActionStepItem(st), idx),
              ),
            }
          : Array.isArray(prevCleanup.actionSteps)
            ? { actionSteps: prevCleanup.actionSteps }
            : {}),
        ...(input.unmountCleanup.keepalive !== undefined
          ? { keepalive: input.unmountCleanup.keepalive }
          : typeof prevCleanup.keepalive === "boolean"
            ? { keepalive: prevCleanup.keepalive }
            : {}),
      };
      patch.unmountCleanup = nextCleanup;
      notes.push(
        `unmountCleanup(enabled=${nextCleanup.enabled}, stores=${nextCleanup.resetStoreIds.length}, fields=${nextCleanup.resetFields.length})`,
      );
    }

    if (Object.keys(patch).length === 0) {
      return JSON.stringify({
        ok: true,
        webPageNodeId: page.id,
        message: `No realtime or unmount cleanup changes specified for WebPage "${String(page.data?.label || page.id)}".`,
      });
    }

    await convexPatchNodeData(convex, projectId, page.id, patch);

    if (Array.isArray(patch.realtimeConnections)) {
      await convex.mutation(api.canvas.syncWebPageSubResources, {
        projectId: projectId as Id<"projects">,
        nodeId: page.id,
        realtimeConnections: patch.realtimeConnections.map(
          toConvexRealtimeConnection,
        ),
      });
    }

    const pageLabel = String(page.data?.label || page.data?.route || page.id);
    return JSON.stringify({
      ok: true,
      webPageNodeId: page.id,
      webPageLabel: pageLabel,
      ...patch,
      message: `Updated realtime/unmount config on WebPage "${pageLabel}" (${page.id}): ${notes.join("; ") || "applied"}.`,
    });
  },
  {
    name: "configure_web_page_realtime_and_cleanup",
    description:
      "Configure a WebPage node's realtime subscriptions (WebSocketNode clientListeners, WebRtcNode clientListeners, SSE/Polling realtimeConnections) and Page Unmount State Cleanup (resetStoreIds/resetStoreNames, resetFields, actionSteps, keepalive).",
    schema: configureWebPageRealtimeAndCleanupBaseSchema,
  },
);
