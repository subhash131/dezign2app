import { WebSocketEmitterItem, WebSocketListenerItem } from "@workspace/canvas/types";

export type ClientListenerMode = NonNullable<
  WebSocketListenerItem["listenerMode"]
>;

export type ListenerMode = ClientListenerMode;

export type ClientListenerGroupId =
  | "socket_methods"
  | "socket_events"
  | "io_methods"
  | "io_events"
  | "io_server_events"
  | "ws_methods"
  | "ws_server_events"
  | "ws_events";

export const CLIENT_LISTENER_GROUP_LABELS: Record<
  ClientListenerGroupId,
  string
> = {
  socket_methods: "Socket Listeners (socket.*)",
  socket_events: "Socket Events (socket.on)",
  io_methods: "IO / Manager Listeners (socket.io.*)",
  io_events: "IO / Manager Events (socket.io.on)",
  io_server_events: "Server Events (io.on)",
  ws_methods: "WebSocket Listeners (ws.*)",
  ws_server_events: "WebSocketServer Events (wss.on)",
  ws_events: "WebSocket Events (ws.on)",
};

const LISTENER_GROUP_ORDER: ClientListenerGroupId[] = [
  "socket_methods",
  "io_server_events",
  "socket_events",
  "io_methods",
  "io_events",
  "ws_methods",
  "ws_server_events",
  "ws_events",
];

export interface ClientListenerModeMeta {
  value: ClientListenerMode;
  label: string;
  group: ClientListenerGroupId;
  target: "socket" | "io" | "io_server" | "ws" | "wss";
  description: string;
  builtInEvent?: string;
  builtInArgSignature?: string;
  needsEventName: boolean;
}

const SOCKET_IO_SERVER_LISTENER_MODES: ClientListenerModeMeta[] = [
  {
    value: "on",
    label: "socket.on(event)",
    group: "socket_methods",
    target: "socket",
    description: "Register a persistent listener for a named event on each connected socket.",
    needsEventName: true,
  },
  {
    value: "once",
    label: "socket.once(event)",
    group: "socket_methods",
    target: "socket",
    description: "Register a one-time listener invoked at most once on each connected socket.",
    needsEventName: true,
  },
  {
    value: "off",
    label: "socket.off(event)",
    group: "socket_methods",
    target: "socket",
    description: "Remove listener(s) for a named event on this socket.",
    needsEventName: true,
  },
  {
    value: "onAny",
    label: "socket.onAny(*)",
    group: "socket_methods",
    target: "socket",
    description: "Catch-all listener invoked for any incoming socket event.",
    needsEventName: false,
  },
  {
    value: "prependAny",
    label: "socket.prependAny(*)",
    group: "socket_methods",
    target: "socket",
    description: "Catch-all listener prepended before other socket listeners.",
    needsEventName: false,
  },
  {
    value: "offAny",
    label: "socket.offAny()",
    group: "socket_methods",
    target: "socket",
    description: "Remove catch-all onAny/prependAny listeners from this socket.",
    needsEventName: false,
  },
  {
    value: "removeAllListeners",
    label: "socket.removeAllListeners()",
    group: "socket_methods",
    target: "socket",
    description: "Remove all listeners (or all listeners for an event) on this socket.",
    needsEventName: false,
  },
  {
    value: "connection",
    label: 'io.on("connection")',
    group: "io_server_events",
    target: "io_server",
    builtInEvent: "connection",
    builtInArgSignature: "socket: Socket",
    description: "Fired by the Server/Namespace upon a new incoming client connection.",
    needsEventName: false,
  },
  {
    value: "new_namespace",
    label: 'io.on("new_namespace")',
    group: "io_server_events",
    target: "io_server",
    builtInEvent: "new_namespace",
    builtInArgSignature: "namespace: Namespace",
    description: "Fired by the Server when a new namespace is created.",
    needsEventName: false,
  },
  {
    value: "disconnect",
    label: 'socket.on("disconnect")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "disconnect",
    builtInArgSignature: "reason: DisconnectReason",
    description: "Fired when the client socket disconnects from the server.",
    needsEventName: false,
  },
  {
    value: "disconnecting",
    label: 'socket.on("disconnecting")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "disconnecting",
    builtInArgSignature: "reason: DisconnectReason",
    description: "Fired just before disconnection while the socket is still in its rooms.",
    needsEventName: false,
  },
  {
    value: "error",
    label: 'socket.on("error")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "error",
    builtInArgSignature: "error: Error",
    description: "Fired when an error occurs on the server-side socket.",
    needsEventName: false,
  },
];

const WS_SERVER_LISTENER_MODES: ClientListenerModeMeta[] = [
  {
    value: "on",
    label: "ws.on(event)",
    group: "ws_methods",
    target: "ws",
    description: "Register a persistent JSON message event listener on connected client sockets.",
    needsEventName: true,
  },
  {
    value: "once",
    label: "ws.once(event)",
    group: "ws_methods",
    target: "ws",
    description: "Register a one-time JSON message event listener on connected client sockets.",
    needsEventName: true,
  },
  {
    value: "off",
    label: "ws.off(event)",
    group: "ws_methods",
    target: "ws",
    description: "Remove listener(s) for a named event on this WebSocket.",
    needsEventName: true,
  },
  {
    value: "removeAllListeners",
    label: "ws.removeAllListeners()",
    group: "ws_methods",
    target: "ws",
    description: "Remove all listeners (or all listeners for an event) on this WebSocket.",
    needsEventName: false,
  },
  {
    value: "connection",
    label: 'wss.on("connection")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "connection",
    builtInArgSignature: "ws: WebSocket, request: IncomingMessage",
    description: "Emitted by WebSocketServer when the handshake is complete.",
    needsEventName: false,
  },
  {
    value: "listening",
    label: 'wss.on("listening")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "listening",
    builtInArgSignature: "",
    description: "Emitted when the underlying WebSocketServer has been bound.",
    needsEventName: false,
  },
  {
    value: "headers",
    label: 'wss.on("headers")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "headers",
    builtInArgSignature: "headers: string[], request: IncomingMessage",
    description: "Emitted before response headers are written to the socket during the handshake.",
    needsEventName: false,
  },
  {
    value: "wssClose",
    label: 'wss.on("close")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "close",
    builtInArgSignature: "",
    description: "Emitted when the WebSocketServer closes.",
    needsEventName: false,
  },
  {
    value: "wssError",
    label: 'wss.on("error")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "error",
    builtInArgSignature: "error: Error",
    description: "Emitted when an error occurs on the underlying WebSocketServer.",
    needsEventName: false,
  },
  {
    value: "wsClientError",
    label: 'wss.on("wsClientError")',
    group: "ws_server_events",
    target: "wss",
    builtInEvent: "wsClientError",
    builtInArgSignature: "error: Error, socket: Duplex, request: IncomingMessage",
    description: "Emitted when an error occurs before a WebSocket connection is established.",
    needsEventName: false,
  },
  {
    value: "message",
    label: 'ws.on("message")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "message",
    builtInArgSignature: "data: RawData, isBinary: boolean",
    description: "Emitted when a raw message is received from the client WebSocket.",
    needsEventName: false,
  },
  {
    value: "close",
    label: 'ws.on("close")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "close",
    builtInArgSignature: "code: number, reason: Buffer",
    description: "Emitted when the client WebSocket connection is closed.",
    needsEventName: false,
  },
  {
    value: "error",
    label: 'ws.on("error")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "error",
    builtInArgSignature: "error: Error",
    description: "Emitted when an error occurs on a connected client WebSocket.",
    needsEventName: false,
  },
  {
    value: "ping",
    label: 'ws.on("ping")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "ping",
    builtInArgSignature: "data: Buffer",
    description: "Emitted when a ping frame is received from the client.",
    needsEventName: false,
  },
  {
    value: "pong",
    label: 'ws.on("pong")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "pong",
    builtInArgSignature: "data: Buffer",
    description: "Emitted when a pong frame is received from the client.",
    needsEventName: false,
  },
];

export const SERVER_LISTENER_MODES: ClientListenerModeMeta[] =
  SOCKET_IO_SERVER_LISTENER_MODES;

const WS_CLIENT_LISTENER_MODES: ClientListenerModeMeta[] = [
  {
    value: "on",
    label: "ws.on(event)",
    group: "ws_methods",
    target: "ws",
    description: "Register a persistent JSON message event listener on this WebSocket client.",
    needsEventName: true,
  },
  {
    value: "once",
    label: "ws.once(event)",
    group: "ws_methods",
    target: "ws",
    description: "Register a one-time JSON message event listener on this WebSocket client.",
    needsEventName: true,
  },
  {
    value: "off",
    label: "ws.off(event)",
    group: "ws_methods",
    target: "ws",
    description: "Remove listener(s) for a named event on this WebSocket client.",
    needsEventName: true,
  },
  {
    value: "removeAllListeners",
    label: "ws.removeAllListeners()",
    group: "ws_methods",
    target: "ws",
    description: "Remove all listeners (or all listeners for an event) on this WebSocket client.",
    needsEventName: false,
  },
  {
    value: "open",
    label: 'ws.on("open")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "open",
    builtInArgSignature: "",
    description: "Emitted when the WebSocket connection is established.",
    needsEventName: false,
  },
  {
    value: "message",
    label: 'ws.on("message")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "message",
    builtInArgSignature: "data: RawData, isBinary: boolean",
    description: "Emitted when a message is received from the server.",
    needsEventName: false,
  },
  {
    value: "close",
    label: 'ws.on("close")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "close",
    builtInArgSignature: "code: number, reason: Buffer",
    description: "Emitted when the WebSocket connection is closed.",
    needsEventName: false,
  },
  {
    value: "error",
    label: 'ws.on("error")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "error",
    builtInArgSignature: "error: Error",
    description: "Emitted when an error occurs on the WebSocket.",
    needsEventName: false,
  },
  {
    value: "ping",
    label: 'ws.on("ping")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "ping",
    builtInArgSignature: "data: Buffer",
    description: "Emitted when a ping frame is received from the server.",
    needsEventName: false,
  },
  {
    value: "pong",
    label: 'ws.on("pong")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "pong",
    builtInArgSignature: "data: Buffer",
    description: "Emitted when a pong frame is received from the server.",
    needsEventName: false,
  },
  {
    value: "upgrade",
    label: 'ws.on("upgrade")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "upgrade",
    builtInArgSignature: "response: IncomingMessage",
    description: "Emitted when response headers are received from the server as part of the handshake.",
    needsEventName: false,
  },
  {
    value: "unexpected-response",
    label: 'ws.on("unexpected-response")',
    group: "ws_events",
    target: "ws",
    builtInEvent: "unexpected-response",
    builtInArgSignature: "request: ClientRequest, response: IncomingMessage",
    description: "Emitted when the server response is not the expected upgrade response (e.g. 401).",
    needsEventName: false,
  },
];

export const CLIENT_LISTENER_MODES: ClientListenerModeMeta[] = [
  {
    value: "on",
    label: "socket.on(event)",
    group: "socket_methods",
    target: "socket",
    description: "Register a persistent listener for a named event on this socket.",
    needsEventName: true,
  },
  {
    value: "once",
    label: "socket.once(event)",
    group: "socket_methods",
    target: "socket",
    description: "Register a one-time listener invoked at most once on this socket.",
    needsEventName: true,
  },
  {
    value: "off",
    label: "socket.off(event)",
    group: "socket_methods",
    target: "socket",
    description: "Remove listener(s) for a named event on this socket.",
    needsEventName: true,
  },
  {
    value: "onAny",
    label: "socket.onAny(*)",
    group: "socket_methods",
    target: "socket",
    description: "Catch-all listener invoked for any incoming socket event.",
    needsEventName: false,
  },
  {
    value: "prependAny",
    label: "socket.prependAny(*)",
    group: "socket_methods",
    target: "socket",
    description: "Catch-all listener prepended before other socket listeners.",
    needsEventName: false,
  },
  {
    value: "offAny",
    label: "socket.offAny()",
    group: "socket_methods",
    target: "socket",
    description: "Remove catch-all onAny/prependAny listeners from this socket.",
    needsEventName: false,
  },
  {
    value: "removeAllListeners",
    label: "socket.removeAllListeners()",
    group: "socket_methods",
    target: "socket",
    description: "Remove all listeners (or all listeners for an event) on this socket.",
    needsEventName: false,
  },
  {
    value: "connect",
    label: 'socket.on("connect")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "connect",
    builtInArgSignature: "",
    description: "Fired upon connection and reconnection to the namespace.",
    needsEventName: false,
  },
  {
    value: "disconnect",
    label: 'socket.on("disconnect")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "disconnect",
    builtInArgSignature: "reason: Socket.DisconnectReason",
    description: "Fired upon disconnection from the server.",
    needsEventName: false,
  },
  {
    value: "connect_error",
    label: 'socket.on("connect_error")',
    group: "socket_events",
    target: "socket",
    builtInEvent: "connect_error",
    builtInArgSignature: "error: Error",
    description: "Fired upon a namespace connection or middleware error.",
    needsEventName: false,
  },
  {
    value: "ioOn",
    label: "socket.io.on(event)",
    group: "io_methods",
    target: "io",
    description: "Register a persistent listener on the underlying Socket.IO Manager (socket.io).",
    needsEventName: true,
  },
  {
    value: "ioOnce",
    label: "socket.io.once(event)",
    group: "io_methods",
    target: "io",
    description: "Register a one-time listener on the underlying Socket.IO Manager (socket.io).",
    needsEventName: true,
  },
  {
    value: "ioOff",
    label: "socket.io.off(event)",
    group: "io_methods",
    target: "io",
    description: "Remove listener(s) for a Manager event on socket.io.",
    needsEventName: true,
  },
  {
    value: "ioRemoveAllListeners",
    label: "socket.io.removeAllListeners()",
    group: "io_methods",
    target: "io",
    description: "Remove all Manager listeners (or all for a Manager event) on socket.io.",
    needsEventName: false,
  },
  {
    value: "open",
    label: 'socket.io.on("open")',
    group: "io_events",
    target: "io",
    builtInEvent: "open",
    builtInArgSignature: "",
    description: "Fired by Manager when the underlying transport connection opens.",
    needsEventName: false,
  },
  {
    value: "error",
    label: 'socket.io.on("error")',
    group: "io_events",
    target: "io",
    builtInEvent: "error",
    builtInArgSignature: "error: Error",
    description: "Fired by Manager upon a low-level connection error.",
    needsEventName: false,
  },
  {
    value: "close",
    label: 'socket.io.on("close")',
    group: "io_events",
    target: "io",
    builtInEvent: "close",
    builtInArgSignature: "reason: string",
    description: "Fired by Manager when the underlying transport connection closes.",
    needsEventName: false,
  },
  {
    value: "ping",
    label: 'socket.io.on("ping")',
    group: "io_events",
    target: "io",
    builtInEvent: "ping",
    builtInArgSignature: "",
    description: "Fired by Manager when a ping packet is received from the server.",
    needsEventName: false,
  },
  {
    value: "packet",
    label: 'socket.io.on("packet")',
    group: "io_events",
    target: "io",
    builtInEvent: "packet",
    builtInArgSignature: "packet: Packet",
    description: "Fired by Manager when a packet is received from the server.",
    needsEventName: false,
  },
  {
    value: "reconnect",
    label: 'socket.io.on("reconnect")',
    group: "io_events",
    target: "io",
    builtInEvent: "reconnect",
    builtInArgSignature: "attempt: number",
    description: "Fired by Manager upon a successful reconnection.",
    needsEventName: false,
  },
  {
    value: "reconnect_attempt",
    label: 'socket.io.on("reconnect_attempt")',
    group: "io_events",
    target: "io",
    builtInEvent: "reconnect_attempt",
    builtInArgSignature: "attempt: number",
    description: "Fired by Manager upon each attempt to reconnect.",
    needsEventName: false,
  },
  {
    value: "reconnect_error",
    label: 'socket.io.on("reconnect_error")',
    group: "io_events",
    target: "io",
    builtInEvent: "reconnect_error",
    builtInArgSignature: "error: Error",
    description: "Fired by Manager upon a reconnection attempt error.",
    needsEventName: false,
  },
  {
    value: "reconnect_failed",
    label: 'socket.io.on("reconnect_failed")',
    group: "io_events",
    target: "io",
    builtInEvent: "reconnect_failed",
    builtInArgSignature: "",
    description: "Fired by Manager when reconnection fails after max attempts.",
    needsEventName: false,
  },
];

function groupListenerModes(
  modes: ClientListenerModeMeta[],
): Array<{
  group: ClientListenerGroupId;
  label: string;
  items: ClientListenerModeMeta[];
}> {
  return LISTENER_GROUP_ORDER.map((group) => ({
    group,
    label: CLIENT_LISTENER_GROUP_LABELS[group],
    items: modes.filter((m) => m.group === group),
  })).filter((g) => g.items.length > 0);
}

export function getServerListenerModes(engine?: string): ClientListenerModeMeta[] {
  return engine === "ws" ? WS_SERVER_LISTENER_MODES : SOCKET_IO_SERVER_LISTENER_MODES;
}

export function getClientListenerModes(engine?: string): ClientListenerModeMeta[] {
  return engine === "ws" ? WS_CLIENT_LISTENER_MODES : CLIENT_LISTENER_MODES;
}

export function getServerListenerModeMeta(
  mode?: WebSocketListenerItem["listenerMode"] | string,
  engine?: string,
): ClientListenerModeMeta {
  const modes = getServerListenerModes(engine);
  return modes.find((m) => m.value === mode) || modes[0]!;
}

export function getClientListenerModeMeta(
  mode?: WebSocketListenerItem["listenerMode"] | string,
  engine?: string,
): ClientListenerModeMeta {
  const modes = getClientListenerModes(engine);
  return modes.find((m) => m.value === mode) || modes[0]!;
}

export function getGroupedServerListenerModes(engine?: string): Array<{
  group: ClientListenerGroupId;
  label: string;
  items: ClientListenerModeMeta[];
}> {
  return groupListenerModes(getServerListenerModes(engine));
}

export function getGroupedClientListenerModes(engine?: string): Array<{
  group: ClientListenerGroupId;
  label: string;
  items: ClientListenerModeMeta[];
}> {
  return groupListenerModes(getClientListenerModes(engine));
}

export function buildSourceEmitterListenerPatch(
  em: WebSocketEmitterItem,
  currentEventName?: string,
  currentTitle?: string,
): Partial<WebSocketListenerItem> {
  const resolvedEventName =
    em.eventNames?.[0]?.trim() ||
    (em.action === "send"
      ? "message"
      : em.action === "join" || em.action === "socketsJoin"
        ? "room.join"
        : em.action === "leave" || em.action === "socketsLeave"
          ? "room.leave"
          : em.name?.trim() || currentEventName);

  return {
    sourceEmitterId: em.id,
    ...(resolvedEventName !== undefined ? { eventName: resolvedEventName } : {}),
    ...(!currentTitle?.trim() && resolvedEventName
      ? { name: resolvedEventName }
      : {}),
    ...(em.namespace ? { namespace: em.namespace } : {}),
    ...(em.rooms && em.rooms.length > 0
      ? { defaultRoomsEnabled: true, rooms: [...em.rooms] }
      : {}),
    ...(em.payloadSchema
      ? { payloadSchema: structuredClone(em.payloadSchema) }
      : {}),
    ...(em.action === "emitWithAck" || em.deliveryOptions?.ack?.enabled
      ? {
          ackEnabled: true,
          ...(em.ackSchema ? { ackSchema: structuredClone(em.ackSchema) } : {}),
        }
      : {}),
  };
}
