"use client";

import React from "react";
import {
  PipelineStepInputBinding,
  PipelineStepInputSource,
  SocketIoAction,
  SocketIoScope,
  SocketIoStepConfig,
} from "@workspace/canvas/types";

export const DEFAULT_SOCKET_IO_CONFIG: SocketIoStepConfig = {
  scope: "io",
  action: "emit",
};

export interface SocketIoActionMeta {
  value: SocketIoAction;
  label: string;
  description: string;
  needsEventName: boolean;
  supportsRooms: boolean;
  supportsExcept: boolean;
  supportsFlags: boolean;
  supportsAck: boolean;
  supportsCloseFlag: boolean;
  defaultScope?: SocketIoScope;
}

export const SOCKET_IO_ACTION_OPTIONS: SocketIoActionMeta[] = [
  {
    value: "emit",
    label: "emit(event, data)",
    description: "Emit an event to all matched clients",
    needsEventName: true,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
  },
  {
    value: "emitWithAck",
    label: "emitWithAck(event, data)",
    description: "Emit and await acknowledgement promise",
    needsEventName: true,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
  },
  {
    value: "broadcast",
    label: "socket.broadcast.emit()",
    description: "Send to everyone except the sender socket",
    needsEventName: true,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
    defaultScope: "socket",
  },
  {
    value: "send",
    label: 'send(data) ["message"]',
    description: 'Shorthand to emit the built-in "message" event',
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
  },
  {
    value: "serverSideEmit",
    label: "io.serverSideEmit()",
    description: "Emit between Socket.IO server nodes (adapter)",
    needsEventName: true,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: true,
    supportsCloseFlag: false,
    defaultScope: "io",
  },
  {
    value: "join",
    label: "socket.join(room)",
    description: "Subscribe the current socket to room(s)",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "socket",
  },
  {
    value: "leave",
    label: "socket.leave(room)",
    description: "Unsubscribe the current socket from room(s)",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "socket",
  },
  {
    value: "socketsJoin",
    label: "io.socketsJoin(room)",
    description: "Make matching sockets join target room(s)",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "io",
  },
  {
    value: "socketsLeave",
    label: "io.socketsLeave(room)",
    description: "Make matching sockets leave target room(s)",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "io",
  },
  {
    value: "fetchSockets",
    label: "io.fetchSockets()",
    description: "List matching Socket instances into step output",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "io",
  },
  {
    value: "disconnect",
    label: "socket.disconnect(close?)",
    description: "Disconnect the current socket",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: true,
    defaultScope: "socket",
  },
  {
    value: "disconnectSockets",
    label: "io.disconnectSockets(close?)",
    description: "Disconnect all matching sockets",
    needsEventName: false,
    supportsRooms: true,
    supportsExcept: true,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: true,
    defaultScope: "io",
  },
];

export function getActionMeta(action?: SocketIoAction): SocketIoActionMeta {
  return (
    SOCKET_IO_ACTION_OPTIONS.find((opt) => opt.value === action) ||
    SOCKET_IO_ACTION_OPTIONS[0]!
  );
}

export interface SocketIoPreset {
  id: string;
  label: string;
  description: string;
  apply: (current: SocketIoStepConfig) => SocketIoStepConfig;
}

export const SOCKET_IO_PRESETS: SocketIoPreset[] = [
  {
    id: "broadcast_all",
    label: "Broadcast All",
    description: "io.emit(event, data) to all connected clients",
    apply: (current) => ({
      ...current,
      scope: "io",
      action: "emit",
      rooms: undefined,
      exceptRooms: undefined,
      volatile: undefined,
      ack: undefined,
    }),
  },
  {
    id: "room_emit",
    label: "Room Emit",
    description: "io.to(room).emit(event, data)",
    apply: (current) => ({
      ...current,
      scope: "io",
      action: "emit",
      roomMethod: "to",
      rooms: current.rooms?.length ? current.rooms : ["room:${params.id}"],
    }),
  },
  {
    id: "except_sender",
    label: "Except Sender",
    description: "socket.broadcast.emit(event, data)",
    apply: (current) => ({
      ...current,
      scope: "socket",
      action: "broadcast",
    }),
  },
  {
    id: "rpc_ack",
    label: "RPC / Ack",
    description: "io.timeout(5000).emitWithAck(event, data)",
    apply: (current) => ({
      ...current,
      scope: "io",
      action: "emitWithAck",
      timeoutMs: current.timeoutMs ?? 5000,
      ack: {
        enabled: true,
        mode: "emitWithAck",
        resultVariable: current.ack?.resultVariable || "ackResponse",
        receiverCallbackExpr: current.ack?.receiverCallbackExpr,
      },
    }),
  },
  {
    id: "volatile_stream",
    label: "Volatile",
    description: "Drop packets if client is not ready (high-frequency updates)",
    apply: (current) => ({
      ...current,
      scope: "io",
      action: "emit",
      volatile: true,
      compress: false,
    }),
  },
];

export function countFlagsAndAckActive(cfg: SocketIoStepConfig): number {
  let count = 0;
  if (cfg.volatile) count++;
  if (cfg.compress === false) count++;
  if (cfg.localOnly) count++;
  if (cfg.timeoutMs !== undefined && cfg.timeoutMs !== "") count++;
  if (cfg.ack?.enabled || cfg.action === "emitWithAck") count++;
  return count;
}

export function countServerActive(cfg: SocketIoStepConfig): number {
  const s = cfg.server;
  if (!s) return 0;
  let count = 0;
  if (s.adapter && s.adapter !== "memory") count++;
  if (s.attachMode && s.attachMode !== "attach") count++;
  if (s.corsOrigin || s.path || s.pingIntervalMs || s.pingTimeoutMs || s.connectionStateRecovery) {
    count++;
  }
  count += s.middlewares?.length ?? 0;
  count += s.listeners?.length ?? 0;
  count += s.builtInEvents?.length ?? 0;
  count += s.exposedProps?.length ?? 0;
  return count;
}

export function countClientActive(cfg: SocketIoStepConfig): number {
  const c = cfg.client;
  if (!c) return 0;
  let count = 0;
  if (c.urlOverride) count++;
  if (c.autoConnect === false) count++;
  if (c.lifecycleAction && c.lifecycleAction !== "auto") count++;
  count += Object.keys(c.authBindings || {}).length;
  count += Object.keys(c.queryBindings || {}).length;
  count += c.listeners?.length ?? 0;
  count += c.events?.length ?? 0;
  count += c.managerEvents?.length ?? 0;
  count += c.exposedProps?.length ?? 0;
  if (c.flags?.volatile || c.flags?.compress === false || c.flags?.timeoutMs) count++;
  return count;
}

function formatSourcePreview(source: PipelineStepInputSource, fallbackLabel: string): string {
  switch (source.kind) {
    case "req_body":
      return source.field?.trim() ? `body.${source.field.trim()}` : "body";
    case "req_params":
      return source.field?.trim() ? `params.${source.field.trim()}` : "params";
    case "req_query":
      return source.field?.trim() ? `query.${source.field.trim()}` : "query";
    case "req_headers":
    case "event_headers":
      return source.field?.trim() ? `headers.${source.field.trim()}` : "headers";
    case "auth":
      return source.field?.trim() ? `auth.${source.field.trim()}` : "auth";
    case "env":
      return source.field?.trim() ? `process.env.${source.field.trim()}` : "process.env";
    case "state":
      return source.field?.trim() ? `state.${source.field.trim()}` : "state";
    case "step_output":
      return source.field?.trim()
        ? `${source.stepId}.${source.field.trim()}`
        : source.stepId || fallbackLabel;
    case "inline": {
      const raw = String(source.value ?? "").trim();
      return raw || fallbackLabel;
    }
    default:
      return fallbackLabel;
  }
}

export function formatPayloadBindingsPreview(
  bindings: PipelineStepInputBinding[] | undefined,
  fallbackLabel = "payload",
): string {
  if (!bindings || bindings.length === 0) return fallbackLabel;
  const first = bindings[0];
  if (
    bindings.length === 1 &&
    first &&
    (first.argName === "payload" ||
      first.argName === "data" ||
      first.argName === "message" ||
      first.argName === "_spread")
  ) {
    return formatSourcePreview(first.source, fallbackLabel);
  }
  const parts = bindings
    .filter((b) => b.argName.trim().length > 0)
    .map((b) =>
      b.argName === "_spread" || b.argName === "..."
        ? `...${formatSourcePreview(b.source, fallbackLabel)}`
        : `${b.argName.trim()}: ${formatSourcePreview(b.source, "undefined")}`,
    );
  return parts.length > 0 ? `{ ${parts.join(", ")} }` : fallbackLabel;
}

export function formatSocketIoPreview(
  cfg: SocketIoStepConfig,
  payloadLabel = "payload",
): string {
  const scope = cfg.scope || "io";
  const action = cfg.action || "emit";
  const rawEvents =
    cfg.eventNames !== undefined
      ? cfg.eventNames
      : cfg.eventName
        ? [cfg.eventName]
        : [];
  const nonEmptyEvents = rawEvents.map((e) => e.trim()).filter((e) => e.length > 0);
  const bulkEventsSource = cfg.eventNamesSource?.trim();
  const roomMethod = cfg.roomMethod || "to";
  const rooms = (cfg.rooms || []).map((r) => r.trim()).filter((r) => r.length > 0);
  const bulkRoomsSource = cfg.roomsSource?.trim();
  const exceptRooms = (cfg.exceptRooms || []).map((r) => r.trim()).filter((r) => r.length > 0);
  const bulkExceptRoomsSource = cfg.exceptRoomsSource?.trim();

  let baseTarget = scope === "client" ? "socket" : scope;
  if (scope === "io" && cfg.namespace && cfg.namespace.trim() && cfg.namespace.trim() !== "/") {
    const ns = cfg.namespace.trim().startsWith("/")
      ? cfg.namespace.trim()
      : `/${cfg.namespace.trim()}`;
    baseTarget += `.of(${JSON.stringify(ns)})`;
  }

  if (scope === "io" && cfg.localOnly) {
    baseTarget += ".local";
  }

  if (action === "broadcast") {
    baseTarget += ".broadcast";
  }

  const meta = getActionMeta(action);
  const buildTarget = (selectedRooms: string[]): string => {
    let t = baseTarget;
    if (meta.supportsRooms && action !== "join" && action !== "leave") {
      if (bulkRoomsSource) {
        t += `.${roomMethod}(...${bulkRoomsSource})`;
      } else {
        for (const r of selectedRooms) {
          t += `.${roomMethod}(${JSON.stringify(r)})`;
        }
      }
    }
    if (meta.supportsExcept) {
      if (bulkExceptRoomsSource) {
        t += `.except(...${bulkExceptRoomsSource})`;
      } else {
        for (const ex of exceptRooms) {
          t += `.except(${JSON.stringify(ex)})`;
        }
      }
    }
    if (meta.supportsFlags) {
      if (cfg.volatile) t += ".volatile";
      if (cfg.compress === false) t += ".compress(false)";
      if (cfg.timeoutMs !== undefined && cfg.timeoutMs !== "") {
        t += `.timeout(${cfg.timeoutMs})`;
      }
    }
    return t;
  };

  const target = buildTarget(rooms);

  if (action === "join" || action === "leave" || action === "socketsJoin" || action === "socketsLeave") {
    const arg = bulkRoomsSource
      ? `...${bulkRoomsSource}`
      : rooms.length > 1
        ? JSON.stringify(rooms)
        : JSON.stringify(rooms[0] || "room");
    return `${target}.${action}(${arg})`;
  }
  if (action === "fetchSockets") {
    return `const sockets = await ${target}.fetchSockets()`;
  }
  if (action === "disconnect" || action === "disconnectSockets") {
    return `${target}.${action}(${cfg.closeConnection ? "true" : ""})`;
  }

  const hasPerRoomPayloads =
    !bulkRoomsSource &&
    meta.supportsRooms &&
    rooms.some((r) => (cfg.roomPayloads?.[r]?.length ?? 0) > 0);

  const formatSingleCall = (callTarget: string, evExpr: string, evPayloadExpr: string): string => {
    if (action === "send") {
      return `${callTarget}.send(${evPayloadExpr})`;
    }
    if (action === "emitWithAck") {
      const varName = cfg.ack?.resultVariable?.trim() || "ackResponse";
      return `const ${varName} = await ${callTarget}.emitWithAck(${evExpr}, ${evPayloadExpr})`;
    }
    if (cfg.ack?.enabled && cfg.ack.mode === "callback") {
      return `${callTarget}.${action}(${evExpr}, ${evPayloadExpr}, (res) => { /* ack */ })`;
    }
    if (action === "serverSideEmit") {
      return `${callTarget}.serverSideEmit(${evExpr}, ${evPayloadExpr})`;
    }
    return `${callTarget}.emit(${evExpr}, ${evPayloadExpr})`;
  };

  const payloadForEvent = (evKey: string): string =>
    formatPayloadBindingsPreview(cfg.eventPayloads?.[evKey], payloadLabel);

  const expandRooms = (evExpr: string, basePayload: string): string[] => {
    if (!hasPerRoomPayloads) {
      return [formatSingleCall(target, evExpr, basePayload)];
    }
    return rooms.map((r) => {
      const rmPayload = formatPayloadBindingsPreview(cfg.roomPayloads?.[r], basePayload);
      return formatSingleCall(buildTarget([r]), evExpr, rmPayload);
    });
  };

  if (action === "send") {
    return expandRooms('"message"', payloadLabel).join(";\n");
  }
  if (bulkEventsSource) {
    const bodyCalls = expandRooms("ev", payloadLabel).map((line) => `  ${line};`).join("\n");
    return `for (const ev of ${bulkEventsSource}) {\n${bodyCalls}\n}`;
  }
  if (nonEmptyEvents.length > 1) {
    return nonEmptyEvents
      .flatMap((ev) => expandRooms(JSON.stringify(ev), payloadForEvent(ev)))
      .join(";\n");
  }
  const singleEv = nonEmptyEvents[0] || "message";
  return expandRooms(JSON.stringify(singleEv), payloadForEvent(singleEv)).join(";\n");
}
