import type { RealtimeProtocol, WebSocketAction } from "../types/realtime";

export const REALTIME_PROTOCOLS = {
  SSE: "SSE",
  WEBSOCKET: "WEBSOCKET",
  WEBRTC: "WEBRTC",
  POLLING: "POLLING",
  API_PUSH: "API_PUSH",
} as const satisfies Record<string, RealtimeProtocol>;

export const ALL_REALTIME_PROTOCOLS: readonly RealtimeProtocol[] = [
  REALTIME_PROTOCOLS.SSE,
  REALTIME_PROTOCOLS.WEBSOCKET,
  REALTIME_PROTOCOLS.WEBRTC,
  REALTIME_PROTOCOLS.POLLING,
  REALTIME_PROTOCOLS.API_PUSH,
] as const;

export const DEFAULT_REALTIME_PROTOCOL: RealtimeProtocol = REALTIME_PROTOCOLS.SSE;

export const DEFAULT_WEBSOCKET_PATH = "/ws" as const;
export const DEFAULT_SSE_PATH = "/events" as const;

export const WEBSOCKET_ACTIONS = {
  JOIN: "join",
  LEAVE: "leave",
  PING: "ping",
  PONG: "pong",
  MESSAGE: "message",
  SUBSCRIBE: "subscribe",
  UNSUBSCRIBE: "unsubscribe",
} as const satisfies Record<string, WebSocketAction>;

export const ALL_WEBSOCKET_ACTIONS: readonly WebSocketAction[] = [
  WEBSOCKET_ACTIONS.JOIN,
  WEBSOCKET_ACTIONS.LEAVE,
  WEBSOCKET_ACTIONS.PING,
  WEBSOCKET_ACTIONS.PONG,
  WEBSOCKET_ACTIONS.MESSAGE,
  WEBSOCKET_ACTIONS.SUBSCRIBE,
  WEBSOCKET_ACTIONS.UNSUBSCRIBE,
] as const;

export const WEBSOCKET_RECONNECT_INTERVAL_MS = 3000 as const;
export const WEBSOCKET_ERROR_RETRY_INTERVAL_MS = 5000 as const;
export const SSE_HEARTBEAT_INTERVAL_MS = 25000 as const;
export const PROTECTED_ROOM_PREFIX = "private:" as const;

export const DEFAULT_WEBRTC_STUN_SERVER = "stun:stun.l.google.com:19302" as const;
export const DEFAULT_WEBRTC_DATA_CHANNEL_LABEL = "data-channel" as const;
export const WEBRTC_RECONNECT_INTERVAL_MS = 3000 as const;
export const WEBRTC_ACTIONS = {
  SIGNAL: "signal",
  WEBRTC_SIGNAL: "webrtc-signal",
  WEBRTC_DATA: "webrtc-data",
} as const;

export const WEBRTC_MEDIA_MODES = {
  DATA: "data",
  AUDIO: "audio",
  VIDEO: "video",
  AUDIO_VIDEO: "audio-video",
} as const;

export const ALL_WEBRTC_MEDIA_MODES = [
  WEBRTC_MEDIA_MODES.DATA,
  WEBRTC_MEDIA_MODES.AUDIO,
  WEBRTC_MEDIA_MODES.VIDEO,
  WEBRTC_MEDIA_MODES.AUDIO_VIDEO,
] as const;

export const WEBRTC_PEER_ROLES = {
  PEER: "peer",
  INITIATOR: "initiator",
  RESPONDER: "responder",
} as const;

export const WEBRTC_MEDIA_CAPABILITIES = [
  { id: "enableDataChannel", label: "Data Channel", desc: "Low-latency JSON & events", default: true },
  { id: "enableMic", label: "Microphone (Send Audio)", desc: "Capture & stream user microphone", default: false },
  { id: "enableSpeaker", label: "Speaker (Receive Audio)", desc: "Receive & playback remote audio", default: false },
  { id: "enableCamera", label: "Camera (Send Video)", desc: "Capture & stream user webcam", default: false },
  { id: "enableScreenShare", label: "Screen Share (Send Display)", desc: "Stream screen or application window", default: false },
  { id: "enableRemoteVideo", label: "Remote Video (Receive Video)", desc: "Display inbound peer video stream", default: false },
] as const;

export const WEBRTC_TOPOLOGIES = ["mesh", "sfu"] as const;
export const WEBRTC_ATTACH_MODES = ["attach", "standalone"] as const;
export const WEBRTC_SIGNALING_TRANSPORTS = ["websocket", "http-sse"] as const;
export const WEBRTC_DEFAULT_PATHS = {
  websocket: "/webrtc-signal",
  "http-sse": "/webrtc-events",
} as const;

export const WEBRTC_CHANNEL_KINDS = [
  "data_channel",
  "media_track",
  "signaling",
] as const;

export const WEBRTC_LISTENER_MODES = [
  "datachannel",
  "message",
  "open",
  "close",
  "error",
  "track",
  "icecandidate",
  "connectionstatechange",
  "iceconnectionstatechange",
  "signalingstatechange",
  "negotiationneeded",
  "peer_joined",
  "peer_left",
  "offer",
  "answer",
  "room_join",
  "room_leave",
] as const;

export const WEBRTC_HANDLE_PREFIXES = {
  NODE_IN: "webrtc-node-in",
  EMIT_IN: "webrtc-emit-in-",
  EMIT_OUT: "webrtc-emit-out-",
  LISTEN_IN: "webrtc-listen-in-",
  LISTEN_OUT: "webrtc-listen-out-",
  CLIENT_EMIT_IN: "webrtc-client-emit-in-",
  CLIENT_EMIT_OUT: "webrtc-client-emit-out-",
  CLIENT_LISTEN_IN: "webrtc-client-listen-in-",
  CLIENT_LISTEN_OUT: "webrtc-client-listen-out-",
  SERVICE_WEBRTC_LISTENER_IN: "webrtc-listen-in-rtcl-",
  PAGE_WEBRTC_LISTENER_IN: "webrtc-client-listen-in-",
  PAGE_WEBRTC_LISTENER_OUT: "webrtc-client-listen-out-",
} as const;

export const WEBRTC_SECTION_METADATA = {
  emitter: {
    sectionId: "emitter",
    dataKey: "rtcEmitters",
    idPrefix: "rtce-",
    inHandlePrefix: WEBRTC_HANDLE_PREFIXES.EMIT_IN,
    outHandlePrefix: WEBRTC_HANDLE_PREFIXES.EMIT_OUT,
    rowKindLabel: "emitter",
  },
  listener: {
    sectionId: "listener",
    dataKey: "rtcListeners",
    idPrefix: "rtcl-",
    inHandlePrefix: WEBRTC_HANDLE_PREFIXES.LISTEN_IN,
    outHandlePrefix: WEBRTC_HANDLE_PREFIXES.LISTEN_OUT,
    rowKindLabel: "consumer",
  },
  clientEmitter: {
    sectionId: "clientEmitter",
    dataKey: "rtcClientEmitters",
    idPrefix: "rtcce-",
    inHandlePrefix: WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_IN,
    outHandlePrefix: WEBRTC_HANDLE_PREFIXES.CLIENT_EMIT_OUT,
    rowKindLabel: "emitter",
  },
  clientListener: {
    sectionId: "clientListener",
    dataKey: "rtcClientListeners",
    idPrefix: "rtccl-",
    inHandlePrefix: WEBRTC_HANDLE_PREFIXES.CLIENT_LISTEN_IN,
    outHandlePrefix: WEBRTC_HANDLE_PREFIXES.CLIENT_LISTEN_OUT,
    rowKindLabel: "consumer",
  },
} as const;

export const PUSH_TO_CLIENT_PROTOCOL_OPTIONS = [
  { value: "SSE", label: "Server-Sent Events (SSE)" },
  { value: "WEBRTC", label: "WebRTC Data Channel" },
  { value: "API_PUSH", label: "Outbound Webhook" },
] as const satisfies readonly { value: import("../types/messaging").ClientDeliveryProtocol; label: string }[];

export const CLIENT_DELIVERY_PROTOCOL_OPTIONS = [
  { value: "SSE", label: "Server-Sent Events (SSE)" },
  { value: "WEBSOCKET", label: "WebSocket" },
  { value: "WEBRTC", label: "WebRTC Data Channel" },
  { value: "API_PUSH", label: "Outbound Webhook" },
] as const satisfies readonly { value: import("../types/messaging").ClientDeliveryProtocol; label: string }[];

export const PROTOCOL_OPTIONS = CLIENT_DELIVERY_PROTOCOL_OPTIONS;

export const CLIENT_DELIVERY_WEBHOOK_METHODS = ["POST", "PUT", "PATCH"] as const;
export type ClientDeliveryWebhookMethod = (typeof CLIENT_DELIVERY_WEBHOOK_METHODS)[number];

export const WEBRTC_CAPABILITIES_DEBOUNCE_MS = 150 as const;

export function isClientDeliveryProtocol(val: string): val is import("../types/messaging").ClientDeliveryProtocol {
  return val === "SSE" || val === "WEBSOCKET" || val === "WEBRTC" || val === "API_PUSH";
}

export function isClientDeliveryWebhookMethod(val: string): val is ClientDeliveryWebhookMethod {
  return val === "POST" || val === "PUT" || val === "PATCH";
}

export function isRealtimeProtocol(val: string): val is import("../types/realtime").RealtimeProtocol {
  return val === "SSE" || val === "WEBSOCKET" || val === "WEBRTC" || val === "POLLING" || val === "API_PUSH";
}

export function isWebRtcPeerRole(val: string): val is "peer" | "initiator" | "responder" {
  return val === "peer" || val === "initiator" || val === "responder";
}

export const SOCKET_IO_ACTIONS = [
  "emit",
  "send",
  "emitWithAck",
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
  "fetchSockets",
  "disconnect",
  "disconnectSockets",
  "serverSideEmit",
] as const;

export const SOCKET_IO_ROOM_ACTIONS = [
  "join",
  "leave",
  "socketsJoin",
  "socketsLeave",
] as const;

export const SOCKET_IO_SCOPES = ["io", "socket", "client"] as const;

export const WEBSOCKET_LISTENER_MODES = [
  "on",
  "once",
  "off",
  "removeAllListeners",
  "onAny",
  "prependAny",
  "offAny",
  "connection",
  "disconnecting",
  "new_namespace",
  "connect",
  "disconnect",
  "connect_error",
  "ioOn",
  "ioOnce",
  "ioOff",
  "ioRemoveAllListeners",
  "open",
  "error",
  "close",
  "ping",
  "packet",
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
  "listening",
  "headers",
  "wsClientError",
  "wssClose",
  "wssError",
  "message",
  "pong",
  "upgrade",
  "unexpected-response",
] as const;

export const WEBSOCKET_ENGINES = ["socket.io", "ws"] as const;
export const WEBSOCKET_ATTACH_MODES = ["attach", "standalone"] as const;
export const WEBSOCKET_DEFAULT_PATHS = {
  "socket.io": "/socket.io",
  ws: "/ws",
} as const;

export const WEBSOCKET_HANDLE_PREFIXES = {
  NODE_IN: "ws-node-in",
  EMIT_IN: "ws-emit-in-",
  EMIT_OUT: "ws-emit-out-",
  LISTEN_IN: "ws-listen-in-",
  LISTEN_OUT: "ws-listen-out-",
  CLIENT_EMIT_IN: "ws-client-emit-in-",
  CLIENT_EMIT_OUT: "ws-client-emit-out-",
  CLIENT_LISTEN_IN: "ws-client-listen-in-",
  CLIENT_LISTEN_OUT: "ws-client-listen-out-",
  SERVICE_LISTENER_IN: "ws-listen-in-",
  SERVICE_WS_LISTENER_IN: "ws-listen-in-wsl-",
  PAGE_WS_LISTENER_IN: "ws-client-listen-in-",
  PAGE_WS_LISTENER_OUT: "ws-client-listen-out-",
} as const;

export const WEBSOCKET_SECTION_METADATA = {
  emitter: {
    sectionId: "emitter",
    dataKey: "emitters",
    idPrefix: "wse-",
    inHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.EMIT_IN,
    outHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.EMIT_OUT,
    rowKindLabel: "emitter",
  },
  listener: {
    sectionId: "listener",
    dataKey: "listeners",
    idPrefix: "wsl-",
    inHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.LISTEN_IN,
    outHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.LISTEN_OUT,
    rowKindLabel: "consumer",
  },
  clientEmitter: {
    sectionId: "clientEmitter",
    dataKey: "clientEmitters",
    idPrefix: "wsce-",
    inHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_IN,
    outHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.CLIENT_EMIT_OUT,
    rowKindLabel: "emitter",
  },
  clientListener: {
    sectionId: "clientListener",
    dataKey: "clientListeners",
    idPrefix: "wscl-",
    inHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_IN,
    outHandlePrefix: WEBSOCKET_HANDLE_PREFIXES.CLIENT_LISTEN_OUT,
    rowKindLabel: "consumer",
  },
} as const;



