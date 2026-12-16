import {
  ClientDeliveryProtocol,
  RealtimeConnection,
  WebRtcCapabilities,
  WebRtcMediaMode,
  computeMediaMode,
  formatWebSocketEventName,
  resolveWebRtcCapabilitiesFromStep,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { PipelineStepDraft } from "./types";

export { computeMediaMode };

/**
 * Sanitizes an event or message name to dot-notation (no spaces).
 * e.g. "Order Created" -> "order.created"
 */
export function sanitizeEventName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, ".")
    .replace(/[^a-z0-9.-]/g, "")
    .replace(/\.+/g, ".")
    .replace(/^\.|\.$/g, "");
}

/**
 * Formats a single inline WebSocket event name token into dot-notation
 * while preserving `${...}` template interpolations.
 */
export function formatInlineEventToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.includes("${")) {
    return trimmed
      .replace(/\$\{[^}]+\}|(\s+)/g, (m, ws) => (ws ? "." : m))
      .replace(/\.{2,}/g, ".")
      .replace(/^\.+|\.+$/g, "");
  }
  return formatWebSocketEventName(trimmed);
}

/**
 * Parses and normalizes an inline event input (either a single event name
 * or a JSON string array like `["event.name1", "event.name2"]`).
 */
export function parseInlineEventInput(raw: string): {
  values: string[];
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { values: [""] };
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (
        !Array.isArray(parsed) ||
        parsed.some((item) => typeof item !== "string")
      ) {
        return {
          values: [trimmed],
          error:
            'Invalid event array. Use a valid JSON string array like ["event.name1", "event.name2"].',
        };
      }
      const formatted = parsed
        .map((item) => formatInlineEventToken(item))
        .filter((item) => item.length > 0);
      if (formatted.length === 0) {
        return {
          values: [""],
          error: "Event array cannot be empty.",
        };
      }
      return { values: formatted };
    } catch {
      return {
        values: [trimmed],
        error:
          'Invalid event array. Use a valid JSON string array like ["event.name1", "event.name2"].',
      };
    }
  }
  return { values: [formatInlineEventToken(trimmed)] };
}

/**
 * Resolves discrete WebRTC capabilities from a step draft, ensuring independent
 * control with backward compatibility for legacy mediaMode configurations.
 */
export const resolveCapabilitiesFromStep = resolveWebRtcCapabilitiesFromStep;

function isDerivedStepConnection(connId: string, stepId: string): boolean {
  return connId === stepId || connId.startsWith(`${stepId}::`);
}

function buildDerivedConnection(
  connId: string,
  page: ReturnType<typeof useBackendCanvasStore.getState>["nodes"][number],
  step: PipelineStepDraft,
  serviceNodeId?: string,
  sourceItemName?: string,
  sourceItemId?: string,
  sourceItemType?: "endpoint" | "event",
  overrides?: { eventName?: string; room?: string; transformerId?: string },
): RealtimeConnection {
  const existing = page.data?.realtimeConnections ?? [];
  const serviceNode = serviceNodeId
    ? useBackendCanvasStore.getState().nodes.find((n) => n.id === serviceNodeId)
    : undefined;

  const isLangGraph = step.type === "langgraph_invoke";
  const isRtc =
    !isLangGraph &&
    (step.type === "webrtc_emit" || step.clientDeliveryProtocol === "WEBRTC");
  const caps = isRtc ? resolveWebRtcCapabilitiesFromStep(step) : undefined;
  const derivedMediaMode = isRtc
    ? caps
      ? computeMediaMode(caps)
      : step.clientDeliveryMediaMode || "data"
    : undefined;

  const protocol: ClientDeliveryProtocol = isLangGraph
    ? step.langGraphStreamingProtocol
      ? step.langGraphStreamingProtocol === "websocket"
        ? "WEBSOCKET"
        : "SSE"
      : step.clientDeliveryProtocol === "WEBSOCKET"
        ? "WEBSOCKET"
        : "SSE"
    : step.type === "sse"
      ? "SSE"
      : step.type === "websocket_emit"
        ? "WEBSOCKET"
        : step.type === "webhook_push"
          ? "API_PUSH"
          : step.type === "webrtc_emit"
            ? "WEBRTC"
            : (step.clientDeliveryProtocol ?? "SSE");

  const wsCfg = protocol === "WEBSOCKET" ? step.clientDeliverySocketIo : undefined;

  const eventName =
    overrides?.eventName ||
    wsCfg?.eventName ||
    step.clientDeliveryEventName ||
    (isLangGraph
      ? protocol === "WEBSOCKET"
        ? "agent_stream"
        : "message"
      : sourceItemName || "message");

  const room =
    overrides?.room !== undefined
      ? overrides.room
      : wsCfg?.rooms?.[0] ||
        step.clientDeliveryRoom ||
        (isLangGraph ? step.langGraphStreamingRoom : undefined);

  // Preserve existing storeActionBinding / actionSteps if this connection was already configured
  const existingConn = existing.find((c) => c.id === connId);

  return {
    id: connId,
    protocol,
    eventName,
    room,
    mediaMode: derivedMediaMode,
    enableDataChannel: isRtc
      ? caps
        ? caps.enableDataChannel
        : step.clientDeliveryEnableDataChannel !== false
      : undefined,
    enableMic: isRtc ? (caps ? caps.enableMic : false) : undefined,
    enableSpeaker: isRtc ? (caps ? caps.enableSpeaker : false) : undefined,
    enableCamera: isRtc ? (caps ? caps.enableCamera : false) : undefined,
    enableScreenShare: isRtc ? (caps ? caps.enableScreenShare : false) : undefined,
    enableRemoteVideo: isRtc ? (caps ? caps.enableRemoteVideo : false) : undefined,
    iceServerUrl: isRtc ? step.clientDeliveryIceServer : undefined,
    description: sourceItemName || step.name || undefined,
    sourceStepName: step.name || (isLangGraph ? "LangGraph Agent" : "Push to Client"),
    sourceStepType: step.type,
    sourceServiceNodeId: serviceNodeId,
    sourceServiceLabel: serviceNode?.data?.label,
    sourceEventId: sourceItemId,
    sourceItemName,
    sourceItemType,
    storeActionBinding: existingConn?.storeActionBinding,
    storeActionBindings: existingConn?.storeActionBindings,
    actionSteps: existingConn?.actionSteps,
    transformerId: overrides?.transformerId,
    isLangGraph,
    langGraphStreamModes: isLangGraph ? step.langGraphStreamModes : undefined,
    langGraphStreamingFields: isLangGraph ? step.langGraphStreamingFields : undefined,
    langGraphStreamIncludeReasoning: isLangGraph ? step.langGraphStreamIncludeReasoning : undefined,
    langGraphTargetNodeId: isLangGraph ? step.langGraphTargetNodeId : undefined,
    pathParamBindings: step.clientDeliveryPathParamBindings,
    queryParamBindings: step.clientDeliveryQueryParamBindings,
    socketIo: wsCfg,
    websocketNodeId: step.websocketNodeId,
    websocketEmitterId: step.websocketResourceId,
    webrtcNodeId: step.webrtcNodeId,
    webrtcEmitterId: step.webrtcResourceId,
  };
}

/**
 * Syncs all derived RealtimeConnections for an `sse` / `webhook_push` step across target WebPage and Service nodes.
 * Supports both single-target steps and per-event/per-room `clientDeliveryTargetMappings`.
 */
export function syncDerivedConnectionsForStep(
  store: ReturnType<typeof useBackendCanvasStore.getState>,
  step: PipelineStepDraft,
  serviceNodeId?: string,
  sourceItemName?: string,
  sourceItemId?: string,
  sourceItemType?: "endpoint" | "event",
) {
  const isApiPush =
    step.type === "webhook_push" || step.clientDeliveryProtocol === "API_PUSH";
  const mappings = step.clientDeliveryTargetMappings ?? [];
  const desiredByTargetId = new Map<
    string,
    Array<{ connId: string; eventName?: string; room?: string; transformerId?: string }>
  >();

  if (mappings.length > 0) {
    for (const m of mappings) {
      const targetId =
        m.targetServerId ||
        m.targetPageId ||
        step.clientDeliveryTargetServerId ||
        step.clientDeliveryTargetPageId;
      if (!targetId) continue;
      const list = desiredByTargetId.get(targetId) ?? [];
      list.push({
        connId: `${step.id}::${m.id}`,
        eventName: m.eventName,
        room: m.room,
        transformerId: m.transformerId,
      });
      desiredByTargetId.set(targetId, list);
    }
  } else {
    const singleTargetId = step.clientDeliveryTargetServerId || (!isApiPush ? step.clientDeliveryTargetPageId : undefined);
    if (singleTargetId) {
      desiredByTargetId.set(singleTargetId, [{ connId: step.id }]);
    }
  }

  for (const node of store.nodes) {
    if (node.type !== "webPage" && node.type !== "service") continue;
    const existing = node.data?.realtimeConnections ?? [];
    const hasExistingDerived = existing.some((c) => isDerivedStepConnection(c.id, step.id));
    const desiredSpecs = desiredByTargetId.get(node.id) ?? [];

    if (!hasExistingDerived && desiredSpecs.length === 0) continue;

    const unrelated = existing.filter((c) => !isDerivedStepConnection(c.id, step.id));
    const built = desiredSpecs.map((spec) =>
      buildDerivedConnection(
        spec.connId,
        node,
        step,
        serviceNodeId,
        sourceItemName,
        sourceItemId,
        sourceItemType,
        spec,
      ),
    );
    const nextConnections = [...unrelated, ...built];

    const isUnchanged =
      existing.length === nextConnections.length &&
      existing.every((c, idx) => isRealtimeConnectionEqual(c, nextConnections[idx]));

    if (isUnchanged) continue;

    store.updateNode(node.id, {
      data: {
        ...node.data,
        label: node.data?.label || "",
        realtimeConnections: nextConnections,
      },
    });
  }
}

/**
 * Upserts a derived RealtimeConnection on a target WebPage node when pushed by a service pipeline step.
 */
export function upsertDerivedConnection(
  store: ReturnType<typeof useBackendCanvasStore.getState>,
  targetPageId: string,
  step: PipelineStepDraft,
  serviceNodeId?: string,
  sourceItemName?: string,
  sourceItemId?: string,
  sourceItemType?: "endpoint" | "event",
) {
  const page = store.nodes.find((n) => n.id === targetPageId);
  if (!page) return;

  const existing = page.data?.realtimeConnections ?? [];
  const existingConn = existing.find((c) => c.id === step.id);
  const derived = buildDerivedConnection(
    step.id,
    page,
    step,
    serviceNodeId,
    sourceItemName,
    sourceItemId,
    sourceItemType,
  );
  const without = existing.filter((c) => c.id !== step.id);

  // If connection already exists with identical properties and no other connections were affected, skip store mutation to prevent render loops
  if (
    existingConn &&
    without.length === existing.length - 1 &&
    isRealtimeConnectionEqual(existingConn, derived)
  ) {
    return;
  }

  store.updateNode(targetPageId, {
    data: {
      ...page.data,
      label: page.data?.label || "",
      realtimeConnections: [...without, derived],
    },
  });
}

function isRealtimeConnectionEqual(a?: RealtimeConnection, b?: RealtimeConnection): boolean {
  if (!a || !b) return a === b;
  return (
    a.id === b.id &&
    a.protocol === b.protocol &&
    a.eventName === b.eventName &&
    a.room === b.room &&
    a.mediaMode === b.mediaMode &&
    a.enableDataChannel === b.enableDataChannel &&
    a.enableMic === b.enableMic &&
    a.enableSpeaker === b.enableSpeaker &&
    a.enableCamera === b.enableCamera &&
    a.enableScreenShare === b.enableScreenShare &&
    a.enableRemoteVideo === b.enableRemoteVideo &&
    a.iceServerUrl === b.iceServerUrl &&
    a.description === b.description &&
    a.sourceServiceNodeId === b.sourceServiceNodeId &&
    a.sourceServiceLabel === b.sourceServiceLabel &&
    a.sourceEventId === b.sourceEventId &&
    a.sourceItemName === b.sourceItemName &&
    a.sourceItemType === b.sourceItemType &&
    a.sourceStepName === b.sourceStepName &&
    a.sourceStepType === b.sourceStepType &&
    a.sourceStepIndex === b.sourceStepIndex &&
    a.storeActionBinding === b.storeActionBinding &&
    a.transformerId === b.transformerId &&
    a.isLangGraph === b.isLangGraph &&
    JSON.stringify(a.langGraphStreamModes) === JSON.stringify(b.langGraphStreamModes) &&
    JSON.stringify(a.langGraphStreamingFields) === JSON.stringify(b.langGraphStreamingFields) &&
    a.langGraphStreamIncludeReasoning === b.langGraphStreamIncludeReasoning &&
    a.langGraphTargetNodeId === b.langGraphTargetNodeId &&
    JSON.stringify(a.pathParamBindings) === JSON.stringify(b.pathParamBindings) &&
    JSON.stringify(a.queryParamBindings) === JSON.stringify(b.queryParamBindings) &&
    JSON.stringify(a.socketIo) === JSON.stringify(b.socketIo)
  );
}

/**
 * Removes a derived RealtimeConnection from a target WebPage node.
 */
export function removeDerivedConnection(
  store: ReturnType<typeof useBackendCanvasStore.getState>,
  oldTargetPageId: string,
  stepId: string,
) {
  const page = store.nodes.find((n) => n.id === oldTargetPageId);
  if (!page) return;
  const existing = page.data?.realtimeConnections ?? [];
  const nextConnections = existing.filter((c) => !isDerivedStepConnection(c.id, stepId));
  if (nextConnections.length === existing.length) {
    return;
  }
  store.updateNode(oldTargetPageId, {
    data: {
      ...page.data,
      label: page.data?.label || "",
      realtimeConnections: nextConnections,
    },
  });
}
