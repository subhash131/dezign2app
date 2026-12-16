import {
  PipelineStep,
  RealtimeConnection,
  ServiceWebRtcListener,
  WebRtcEmitterItem,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import {
  DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
  DEFAULT_WEBRTC_STUN_SERVER,
  getWebRtcEmitterFunctionName,
} from "@workspace/canvas";
import { toast } from "sonner";
import { ConnectionContext } from "../types";
import { ensureWsPackageInService } from "../../packageTypesSync";
import {
  insertStepBeforeReturnResponse,
  nextUniqueOutputVariable,
  resolveServiceInvokerTarget,
} from "./invokerTargetUtils";

function parseRtcEmitterHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^webrtc-emit-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function parseRtcListenerHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^webrtc-listen-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function parseRtcClientEmitterHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^webrtc-client-emit-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function parseRtcClientListenerHandle(handle?: string | null): string | null {
  if (!handle) return null;
  const m = handle.match(/^webrtc-client-listen-(?:in|out)-(.+)$/);
  return m?.[1] || null;
}

function buildStepFromWebRtcEmitter(params: {
  rtcNodeId: string;
  rtcNodeLabel: string;
  emitter?: WebRtcEmitterItem;
  existingSteps: PipelineStep[];
}): PipelineStep {
  const { rtcNodeId, rtcNodeLabel, emitter, existingSteps } = params;
  const stepId = `step-rtc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const outputVariable = nextUniqueOutputVariable("rtcEmitResult", existingSteps);
  const emitterEvents =
    emitter?.eventNames && emitter.eventNames.length > 0
      ? emitter.eventNames
      : emitter?.name?.trim()
        ? [emitter.name.trim()]
        : [];
  const eventName =
    emitterEvents.find((e) => e.trim().length > 0)?.trim() || undefined;
  const fnName = emitter
    ? getWebRtcEmitterFunctionName(emitter.name, "server")
    : undefined;
  const fields = emitter?.payloadSchema?.fields || [];

  return {
    id: stepId,
    name: eventName ? `RTC Emit ${eventName}` : `WebRTC Emit (${rtcNodeLabel})`,
    type: "webrtc_emit",
    enabled: true,
    outputVariable,
    webrtcNodeId: rtcNodeId,
    webrtcResourceId: emitter?.id,
    functionRef: fnName
      ? {
          name: fnName,
          importPath: "../lib/rtcEmitters",
          inputSchema: fields
            .filter((f) => Boolean(f.name?.trim()))
            .map((f) => ({
              name: f.name.trim(),
              type: f.type || "string",
              required: f.required !== false,
            })),
          returnSchema: emitter?.ackSchema?.fields?.map((f) => ({
            name: f.name,
            type: f.type || "string",
            required: f.required !== false,
          })),
        }
      : undefined,
    inputBindings: fields
      .filter((f) => Boolean(f.name?.trim()))
      .map((f) => ({
        argName: f.name.trim(),
        source: { kind: "req_body" as const, field: f.name.trim() },
      })),
  };
}

/**
 * Handles connections involving a dedicated `WebRtcNode` (`type: "webrtc"`).
 */
export function handleWebRtcNodeConnect({
  set,
  get,
  connection,
  sourceNode,
  targetNode,
  newEdge,
}: ConnectionContext): boolean {
  const isSourceRtc = sourceNode.type === "webrtc";
  const isTargetRtc = targetNode.type === "webrtc";
  if (!isSourceRtc && !isTargetRtc) {
    return false;
  }

  // Case 0: WebRtcNode <-> WebRtcNode mapping
  if (isSourceRtc && isTargetRtc) {
    const srcHandle = connection.sourceHandle;
    const tgtHandle = connection.targetHandle;
    const srcEmitterId = parseRtcEmitterHandle(srcHandle);
    const srcClientEmitterId = parseRtcClientEmitterHandle(srcHandle);
    const tgtClientListenerId = parseRtcClientListenerHandle(tgtHandle);
    const tgtListenerId = parseRtcListenerHandle(tgtHandle);

    if (srcEmitterId && tgtClientListenerId) {
      const srcEmitter = (sourceNode.data?.rtcEmitters || []).find(
        (e) => e.id === srcEmitterId,
      );
      const tgtClientListeners: WebRtcListenerItem[] =
        targetNode.data?.rtcClientListeners || [];
      const tgtListener = tgtClientListeners.find(
        (l) => l.id === tgtClientListenerId,
      );
      if (srcEmitter && tgtListener) {
        const syncedEventName =
          srcEmitter.eventNames?.[0]?.trim() || srcEmitter.name?.trim();
        const shouldSyncName =
          !tgtListener.name || tgtListener.name === "stream";
        const shouldSyncEventName = !tgtListener.eventName?.trim();
        if ((shouldSyncName || shouldSyncEventName) && syncedEventName) {
          get().updateNode(targetNode.id, {
            data: {
              ...targetNode.data,
              rtcClientListeners: tgtClientListeners.map((l) =>
                l.id === tgtListener.id
                  ? {
                      ...l,
                      ...(shouldSyncName ? { name: syncedEventName } : {}),
                      ...(shouldSyncEventName
                        ? { eventName: syncedEventName }
                        : {}),
                      ...(srcEmitter.dataChannelLabel && !l.dataChannelLabel
                        ? { dataChannelLabel: srcEmitter.dataChannelLabel }
                        : {}),
                      ...(srcEmitter.rooms?.length && !l.rooms?.length
                        ? { rooms: srcEmitter.rooms }
                        : {}),
                      ...(srcEmitter.payloadSchema && !l.payloadSchema
                        ? { payloadSchema: srcEmitter.payloadSchema }
                        : {}),
                    }
                  : l,
              ),
            },
          });
        }
        toast.success(
          `Mapped WebRTC channel "${srcEmitter.name || "stream"}" to peer consumer`,
        );
      }
    } else if (srcClientEmitterId && tgtListenerId) {
      const srcClientEmitter = (sourceNode.data?.rtcClientEmitters || []).find(
        (e) => e.id === srcClientEmitterId,
      );
      const tgtListeners: WebRtcListenerItem[] =
        targetNode.data?.rtcListeners || [];
      const tgtListener = tgtListeners.find((l) => l.id === tgtListenerId);
      if (srcClientEmitter && tgtListener) {
        const shouldSyncName =
          !tgtListener.name || tgtListener.name === "stream";
        if (shouldSyncName && srcClientEmitter.name) {
          get().updateNode(targetNode.id, {
            data: {
              ...targetNode.data,
              rtcListeners: tgtListeners.map((l) =>
                l.id === tgtListener.id
                  ? {
                      ...l,
                      name: srcClientEmitter.name,
                      ...(srcClientEmitter.rooms?.length && !l.rooms?.length
                        ? { rooms: srcClientEmitter.rooms }
                        : {}),
                      ...(srcClientEmitter.payloadSchema && !l.payloadSchema
                        ? { payloadSchema: srcClientEmitter.payloadSchema }
                        : {}),
                    }
                  : l,
              ),
            },
          });
        }
        toast.success(
          `Mapped peer emitter "${srcClientEmitter.name || "stream"}" to server listener`,
        );
      }
    }
    return false;
  }

  const rtcNode = isSourceRtc ? sourceNode : targetNode;
  const otherNode = isSourceRtc ? targetNode : sourceNode;
  const rtcHandle = isSourceRtc
    ? connection.sourceHandle
    : connection.targetHandle;
  const otherHandle = isSourceRtc
    ? connection.targetHandle
    : connection.sourceHandle;

  const emitters: WebRtcEmitterItem[] = rtcNode.data?.rtcEmitters || [];
  const clientEmitters: WebRtcEmitterItem[] =
    rtcNode.data?.rtcClientEmitters || [];
  const listeners: WebRtcListenerItem[] = rtcNode.data?.rtcListeners || [];
  const clientListeners: WebRtcListenerItem[] =
    rtcNode.data?.rtcClientListeners || [];

  const emitterId = parseRtcEmitterHandle(rtcHandle);
  const clientEmitterId = parseRtcClientEmitterHandle(rtcHandle);
  const listenerId = parseRtcListenerHandle(rtcHandle);
  const clientListenerId = parseRtcClientListenerHandle(rtcHandle);

  const matchedEmitter = emitterId
    ? emitters.find((e) => e.id === emitterId)
    : clientEmitterId
      ? clientEmitters.find((e) => e.id === clientEmitterId)
      : undefined;
  const matchedListener = listenerId
    ? listeners.find((l) => l.id === listenerId)
    : undefined;
  const matchedClientListener = clientListenerId
    ? clientListeners.find((l) => l.id === clientListenerId)
    : undefined;

  // Case 1: WebRtcNode -> WebPage or PageRef
  if (
    isSourceRtc &&
    (otherNode.type === "webPage" || otherNode.type === "page_ref")
  ) {
    const targetPageId =
      otherNode.type === "webPage"
        ? otherNode.id
        : otherNode.data?.targetPageId || otherNode.data?.pageRefId;

    const targetPage = targetPageId
      ? get().nodes.find((n) => n.id === targetPageId && n.type === "webPage")
      : undefined;

    if (targetPage) {
      const existingConns: RealtimeConnection[] =
        targetPage.data?.realtimeConnections || [];
      const activeContract = matchedClientListener || matchedEmitter;
      const connId = activeContract
        ? `rtcconn-${rtcNode.id}-${activeContract.id}`
        : `rtcconn-${rtcNode.id}`;

      const hostService = rtcNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === rtcNode.data?.hostServiceNodeId)
        : undefined;
      const clientCfg = rtcNode.data?.rtcClientConfig || {};
      const firstIce =
        rtcNode.data?.rtcServerConfig?.iceServers?.[0]?.urls ||
        DEFAULT_WEBRTC_STUN_SERVER;

      const derivedConn: RealtimeConnection = {
        id: connId,
        protocol: "WEBRTC",
        eventName:
          matchedClientListener?.eventName?.trim() ||
          matchedClientListener?.name ||
          matchedEmitter?.name ||
          clientCfg.dataChannelLabel ||
          DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
        room:
          matchedClientListener?.rooms?.[0] ||
          matchedEmitter?.rooms?.[0] ||
          rtcNode.data?.rtcServerConfig?.rooms?.[0],
        mediaMode: clientCfg.mediaMode || "data",
        enableDataChannel: clientCfg.enableDataChannel !== false,
        enableMic: Boolean(clientCfg.enableMic),
        enableSpeaker: Boolean(clientCfg.enableSpeaker),
        enableCamera: Boolean(clientCfg.enableCamera),
        enableScreenShare: Boolean(clientCfg.enableScreenShare),
        enableRemoteVideo: Boolean(clientCfg.enableRemoteVideo),
        peerRole: clientCfg.peerRole || "peer",
        iceServerUrl: firstIce,
        description:
          activeContract?.description ||
          `${rtcNode.data?.label || "WebRTC"} stream`,
        sourceServiceNodeId: hostService?.id,
        sourceServiceLabel:
          hostService?.data?.label || rtcNode.data?.label || "WebRTC",
        webrtcNodeId: rtcNode.id,
        webrtcEmitterId: activeContract?.id,
      };

      const filtered = existingConns.filter((c) => c.id !== connId);
      get().updateNode(targetPage.id, {
        data: {
          ...targetPage.data,
          realtimeConnections: [...filtered, derivedConn],
        },
      });
      toast.success(
        `Subscribed ${targetPage.data?.label || "page"} to WebRTC channel "${derivedConn.eventName}"`,
      );
    }

    set((state) => ({
      edges: state.edges.map((e) =>
        e.id === newEdge.id
          ? {
              ...e,
              data: {
                ...e.data,
                isPushToClient: true,
              },
            }
          : e,
      ),
    }));
    return false;
  }

  // Case 2: WebRtcNode Listener -> ServiceNode (ServiceWebRtcList)
  const isTargetingSpecificServiceItem = Boolean(
    otherHandle?.startsWith("endpoint-in-") ||
      otherHandle?.startsWith("consumedEvents-in-"),
  );
  if (
    isSourceRtc &&
    otherNode.type === "service" &&
    !isTargetingSpecificServiceItem &&
    (matchedClientListener ||
      matchedListener ||
      rtcHandle?.startsWith("webrtc-client-listen-out-") ||
      rtcHandle?.startsWith("webrtc-listen-out-"))
  ) {
    const existingListeners: ServiceWebRtcListener[] =
      otherNode.data?.webRtcListeners || [];
    const listenerItem =
      matchedClientListener ||
      matchedListener ||
      (rtcHandle?.startsWith("webrtc-client-listen-out-")
        ? clientListeners[0]
        : listeners[0]);
    if (listenerItem) {
      const explicitTargetId = otherHandle?.startsWith("webrtc-listen-in-")
        ? otherHandle.slice("webrtc-listen-in-".length)
        : undefined;
      const explicitTargetEntry = explicitTargetId
        ? existingListeners.find((l) => l.id === explicitTargetId)
        : undefined;
      const entryId = explicitTargetEntry
        ? explicitTargetEntry.id
        : `rtcl-${rtcNode.id}-${listenerItem.id}`;
      const existingEntry =
        explicitTargetEntry || existingListeners.find((l) => l.id === entryId);
      const hostService = rtcNode.data?.hostServiceNodeId
        ? get().nodes.find((n) => n.id === rtcNode.data?.hostServiceNodeId)
        : undefined;

      const nextEntry: ServiceWebRtcListener = {
        ...existingEntry,
        id: entryId,
        name: listenerItem.eventName?.trim() || listenerItem.name || "stream",
        description: listenerItem.description,
        signalingTransport:
          rtcNode.data?.signalingTransport === "http-sse"
            ? "http-sse"
            : "websocket",
        listenerMode: listenerItem.listenerMode || "message",
        rooms: listenerItem.rooms,
        dataChannelLabel: listenerItem.dataChannelLabel,
        payloadSchema: listenerItem.payloadSchema,
        ackSchema: listenerItem.ackSchema,
        sourceServiceNodeId: hostService?.id,
        sourceServiceLabel:
          rtcNode.data?.label || hostService?.data?.label || "WebRTC",
        webrtcNodeId: rtcNode.id,
        webrtcListenerId: listenerItem.id,
        pipelineSteps: existingEntry?.pipelineSteps || [],
      };

      const nextList = existingEntry
        ? existingListeners.map((l) => (l.id === entryId ? nextEntry : l))
        : [...existingListeners, nextEntry];

      get().updateNode(otherNode.id, {
        data: {
          ...otherNode.data,
          webRtcListeners: nextList,
        },
      });
      toast.success(
        `Added WebRTC listener "${nextEntry.name}" to ${otherNode.data?.label || "Service"}`,
      );
    }
    return false;
  }

  // Case 2b: Outbound listener/emitter handles from WebRtcNode into endpoint/event should not add an emit step
  if (
    isSourceRtc &&
    (rtcHandle?.startsWith("webrtc-listen-out-") ||
      rtcHandle?.startsWith("webrtc-client-emit-out-") ||
      rtcHandle?.startsWith("webrtc-client-listen-out-") ||
      rtcHandle?.startsWith("webrtc-emit-out-"))
  ) {
    return false;
  }

  // Case 2c: WebPage subscription (`webrtc-client-listen-out-*`) -> WebRtcNode client listener (`webrtc-client-listen-in-*`)
  if (
    !isSourceRtc &&
    otherNode.type === "webPage" &&
    otherHandle?.startsWith("webrtc-client-listen-out-") &&
    rtcHandle?.startsWith("webrtc-client-listen-in-") &&
    matchedClientListener
  ) {
    const rtcMappingId = otherHandle.slice("webrtc-client-listen-out-".length);
    const existingListeners = otherNode.data?.webrtcListeners || [];
    const hasExisting = existingListeners.some((l) => l.id === rtcMappingId);
    const nextListeners = hasExisting
      ? existingListeners.map((l) =>
          l.id === rtcMappingId
            ? {
                ...l,
                webrtcNodeId: rtcNode.id,
                webrtcListenerId: matchedClientListener.id,
                eventName: matchedClientListener.name || l.eventName,
              }
            : l,
        )
      : [
          ...existingListeners,
          {
            id: rtcMappingId,
            webrtcNodeId: rtcNode.id,
            webrtcListenerId: matchedClientListener.id,
            eventName: matchedClientListener.name,
          },
        ];

    get().updateNode(otherNode.id, {
      data: {
        ...otherNode.data,
        webrtcEnabled: true,
        webrtcListeners: nextListeners,
      },
    });
    toast.success(
      `Subscribed ${otherNode.data?.label || "page"} to "${matchedClientListener.name || "WebRTC"}"`,
    );
    return false;
  }

  // Case 3: Service / Serverless / Worker endpoint or event -> WebRtcNode (add `webrtc_emit` step)
  const isServiceInvoker =
    otherNode.type === "service" ||
    otherNode.type === "serverless" ||
    otherNode.type === "worker";

  if (!isServiceInvoker) {
    return false;
  }

  const isClientEmitTarget = Boolean(
    rtcHandle?.startsWith("webrtc-client-emit-in-"),
  );

  if (
    !isClientEmitTarget &&
    rtcNode.data?.attachMode !== "standalone" &&
    !rtcNode.data?.hostServiceNodeId &&
    otherNode.type === "service"
  ) {
    get().updateNode(rtcNode.id, {
      data: {
        ...rtcNode.data,
        hostServiceNodeId: otherNode.id,
      },
    });
  }

  if (
    otherNode.type === "service" &&
    rtcNode.data?.signalingTransport !== "http-sse"
  ) {
    ensureWsPackageInService({
      serviceNodeId: otherNode.id,
      engine: "ws",
    });
  }

  const { endpointId, consumedEventId } = resolveServiceInvokerTarget(
    otherNode.id,
    otherHandle,
    get(),
  );

  const buildNextSteps = (existingSteps: PipelineStep[]): PipelineStep[] | null => {
    const alreadyExists = existingSteps.some(
      (s) =>
        s.type === "webrtc_emit" &&
        s.webrtcNodeId === rtcNode.id &&
        (!matchedEmitter || s.webrtcResourceId === matchedEmitter.id),
    );
    if (alreadyExists) return null;

    const newStep = buildStepFromWebRtcEmitter({
      rtcNodeId: rtcNode.id,
      rtcNodeLabel: rtcNode.data?.label || "WebRTC",
      emitter: matchedEmitter,
      existingSteps,
    });

    return insertStepBeforeReturnResponse(existingSteps, newStep);
  };

  if (endpointId) {
    const endpoint = get().endpoints.find((e) => e.id === endpointId);
    if (!endpoint) return false;
    const nextSteps = buildNextSteps(endpoint.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEndpoint(endpointId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebRTC step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to ${endpoint.name || endpoint.type || "endpoint"}`,
      );
    }
  } else if (consumedEventId) {
    const event = (get().events || []).find((e) => e.id === consumedEventId);
    if (!event) return false;
    const nextSteps = buildNextSteps(event.pipelineSteps ?? []);
    if (nextSteps) {
      get().updateEvent(consumedEventId, { pipelineSteps: nextSteps });
      toast.success(
        `Added WebRTC step${matchedEmitter?.name ? ` (${matchedEmitter.name})` : ""} to event "${event.name || consumedEventId}"`,
      );
    }
  }

  return false;
}
