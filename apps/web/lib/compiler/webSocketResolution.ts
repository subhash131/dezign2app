import {
  BackendNode,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";

export const WS_LIFECYCLE_ONLY_ACTIONS = new Set([
  "io",
  "manager",
  "managerSocket",
  "managerOpen",
  "open",
  "connect",
  "disconnect",
  "close",
  "disconnectSockets",
]);

const SOCKET_IO_EXCLUSIVE_ACTIONS = new Set([
  "io",
  "manager",
  "managerSocket",
  "managerOpen",
  "emitWithAck",
  "serverSideEmit",
  "socketsJoin",
  "socketsLeave",
  "disconnectSockets",
  "broadcast",
]);

const SOCKET_IO_EXCLUSIVE_LISTENER_MODES = new Set([
  "connect",
  "connect_error",
  "disconnect",
  "disconnecting",
  "new_namespace",
  "onAny",
  "prependAny",
  "offAny",
  "ioOn",
  "ioOnce",
  "ioOff",
  "ioRemoveAllListeners",
  "reconnect",
  "reconnect_attempt",
  "reconnect_error",
  "reconnect_failed",
  "packet",
]);

function hasNonEmptyRecord(rec?: Record<string, string>): boolean {
  return Boolean(rec && Object.keys(rec).length > 0);
}

function hasSocketIoClientConfig(
  c?: NonNullable<WebSocketEmitterItem["socketIo"]>["client"],
): boolean {
  if (!c) return false;
  return Boolean(
    c.urlOverride?.trim() ||
      c.path?.trim() ||
      c.autoConnect === false ||
      (c.lifecycleAction && c.lifecycleAction !== "auto") ||
      hasNonEmptyRecord(c.authBindings) ||
      hasNonEmptyRecord(c.queryBindings) ||
      (c.events && c.events.length > 0) ||
      (c.managerEvents && c.managerEvents.length > 0) ||
      (c.listeners && c.listeners.length > 0) ||
      (c.exposedProps && c.exposedProps.length > 0) ||
      c.flags?.volatile ||
      c.flags?.compress === false ||
      c.flags?.timeoutMs !== undefined,
  );
}

/**
 * Resolves the effective WebSocket engine ("socket.io" | "ws") for a WebSocketNode.
 * Honors explicit `"socket.io"` and promotes `"ws"` / unset when Socket.IO-exclusive
 * actions (e.g. `io`, `manager`, `emitWithAck`) or Socket.IO configs are configured.
 */
export function resolveWebSocketEngine(
  wsNode?: BackendNode,
): "socket.io" | "ws" {
  if (!wsNode) return "ws";
  if (wsNode.data?.engine === "socket.io") return "socket.io";

  const emitters: WebSocketEmitterItem[] = [
    ...(wsNode.data?.clientEmitters || []),
    ...(wsNode.data?.emitters || []),
  ];
  for (const em of emitters) {
    const action = em.action || em.socketIo?.action;
    if (action && SOCKET_IO_EXCLUSIVE_ACTIONS.has(action)) {
      return "socket.io";
    }
    if (hasSocketIoClientConfig(em.socketIo?.client)) {
      return "socket.io";
    }
    if (
      em.socketIo?.ack?.enabled ||
      em.deliveryOptions?.ack?.enabled ||
      em.deliveryOptions?.volatile ||
      em.deliveryOptions?.localOnly ||
      em.deliveryOptions?.compress === false ||
      (em.deliveryOptions?.exceptRooms?.length ?? 0) > 0
    ) {
      return "socket.io";
    }
  }

  if (hasSocketIoClientConfig(wsNode.data?.clientConfig)) {
    return "socket.io";
  }

  const serverCfg = wsNode.data?.serverConfig;
  if (
    serverCfg &&
    (serverCfg.adapter === "redis" ||
      (serverCfg.namespaces && serverCfg.namespaces.length > 0) ||
      serverCfg.connectionStateRecovery ||
      (serverCfg.middlewares && serverCfg.middlewares.length > 0) ||
      (serverCfg.builtInEvents && serverCfg.builtInEvents.length > 0) ||
      (serverCfg.exposedProps && serverCfg.exposedProps.length > 0))
  ) {
    return "socket.io";
  }

  const listeners: WebSocketListenerItem[] = [
    ...(wsNode.data?.clientListeners || []),
    ...(wsNode.data?.listeners || []),
  ];
  for (const ls of listeners) {
    if (ls.listenerMode && SOCKET_IO_EXCLUSIVE_LISTENER_MODES.has(ls.listenerMode)) {
      return "socket.io";
    }
  }

  return "ws";
}

export function resolveEmitterAction(em?: Partial<WebSocketEmitterItem>): string {
  return em?.action || em?.socketIo?.action || "emit";
}

/**
 * Resolves the wire event name(s) for a WebSocket emitter, keeping the display
 * title (`em.name`) decoupled from actual event names (`em.eventNames`,
 * `em.socketIo.eventNames`, `em.socketIo.eventName`).
 *
 * Returns `[]` for connection/lifecycle actions (`io`, `connect`, `disconnect`, etc.).
 */
export function resolveEmitterEventNames(
  em?: Partial<WebSocketEmitterItem>,
): string[] {
  if (!em) return ["message"];
  const action = resolveEmitterAction(em);
  if (WS_LIFECYCLE_ONLY_ACTIONS.has(action)) {
    return [];
  }
  if (action === "send") {
    return ["message"];
  }

  const hasExplicitEventConfig =
    em.eventNames !== undefined ||
    em.socketIo?.eventNames !== undefined ||
    em.socketIo?.eventName !== undefined;
  const rawList =
    em.eventNames !== undefined
      ? em.eventNames
      : em.socketIo?.eventNames !== undefined
        ? em.socketIo.eventNames
        : em.socketIo?.eventName
          ? [em.socketIo.eventName]
          : [];
  const cleaned = rawList.map((e) => e.trim()).filter((e) => e.length > 0);
  if (cleaned.length > 0) {
    return cleaned;
  }

  if (action === "join") return ["room.join"];
  if (action === "leave") return ["room.leave"];

  // Legacy fallback only when decoupled eventNames fields were never set
  if (!hasExplicitEventConfig) {
    const legacyTitle = (em.name || "").trim();
    if (legacyTitle) return [legacyTitle];
  }

  return ["message"];
}
