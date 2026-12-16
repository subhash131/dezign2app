"use client";

import React from "react";
import {
  PipelineStepInputBinding,
  PipelineStepInputSource,
  SocketIoAction,
  SocketIoEventDeliveryOptions,
  SocketIoScope,
  SocketIoStepConfig,
} from "@workspace/canvas/types";
import {
  isSocketIoDeliveryOptionConfigured,
  resolveSocketIoEventAction,
  resolveSocketIoEventDeliveryOptions,
} from "@workspace/canvas/utils";

export const DEFAULT_SOCKET_IO_CONFIG: SocketIoStepConfig = {
  scope: "io",
  action: "emit",
};

export type SocketIoContext = "client" | "server";

export type SocketIoFunctionCategory =
  | "connection"
  | "events"
  | "rooms"
  | "broadcast";

export const SOCKET_IO_FUNCTION_CATEGORY_LABELS: Record<
  SocketIoFunctionCategory,
  string
> = {
  connection: "Connection Management",
  events: "Event Communication",
  rooms: "Room Management",
  broadcast: "Broadcasting",
};

export interface SocketIoActionMeta {
  value: SocketIoAction;
  category: SocketIoFunctionCategory;
  label: string;
  description: string;
  needsEventName: boolean;
  supportsRooms: boolean;
  supportsExcept: boolean;
  supportsFlags: boolean;
  supportsAck: boolean;
  supportsCloseFlag: boolean;
  defaultScope?: SocketIoScope;
  shared?: boolean;
}

/**
 * Common definitions for functions shared between Socket.IO Client and Server.
 * Each registry references these and overrides context-specific capabilities.
 */
const SHARED_SOCKET_IO_ACTION_DEFS = {
  emit: {
    value: "emit",
    category: "events",
    label: "emit(event, data)",
    description: "Emit an event with payload",
    needsEventName: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
    shared: true,
  },
  emitWithAck: {
    value: "emitWithAck",
    category: "events",
    label: "emitWithAck(event, data)",
    description: "Emit an event and await acknowledgement promise",
    needsEventName: true,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
    shared: true,
  },
  send: {
    value: "send",
    category: "events",
    label: 'send(data) ["message"]',
    description: 'Shorthand to emit the built-in "message" event',
    needsEventName: false,
    supportsFlags: true,
    supportsAck: true,
    supportsCloseFlag: false,
    shared: true,
  },
  disconnect: {
    value: "disconnect",
    category: "connection",
    label: "socket.disconnect()",
    description: "Disconnect the socket",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    shared: true,
  },
} as const;

/**
 * Socket.IO Client function registry (browser / client-side socket).
 * Excludes server-only operations (join, leave, to/in, broadcast, fetchSockets, etc.).
 */
export const SOCKET_IO_CLIENT_FUNCTIONS: SocketIoActionMeta[] = [
  {
    value: "io",
    category: "connection",
    label: "io(url, options)",
    description: "Initialize a new client socket connection to the server URL and namespace",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "manager",
    category: "connection",
    label: "new Manager(url, options)",
    description: "Create a shared Socket.IO Manager to multiplex namespaces over one connection",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "managerSocket",
    category: "connection",
    label: "manager.socket(nsp, options)",
    description: "Create a client Socket for a specific namespace from an existing Manager",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "managerOpen",
    category: "connection",
    label: "socket.io.open()",
    description: "Open or reconnect the underlying Socket.IO Manager connection",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "open",
    category: "connection",
    label: "socket.open()",
    description: "Open or manually reconnect the client socket (alias for connect)",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "connect",
    category: "connection",
    label: "socket.connect()",
    description: "Connect or manually reconnect the client socket to the server",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.disconnect,
    description: "Disconnect the client socket from the server",
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    value: "close",
    category: "connection",
    label: "socket.close()",
    description: "Close the client socket connection (alias for disconnect)",
    needsEventName: false,
    supportsRooms: false,
    supportsExcept: false,
    supportsFlags: false,
    supportsAck: false,
    supportsCloseFlag: false,
    defaultScope: "client",
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.emit,
    label: "socket.emit(event, data)",
    description: "Send an event from the client to the server",
    supportsRooms: false,
    supportsExcept: false,
    defaultScope: "client",
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.emitWithAck,
    label: "socket.emitWithAck(event, data)",
    description: "Send an event to the server and await acknowledgement",
    supportsRooms: false,
    supportsExcept: false,
    defaultScope: "client",
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.send,
    label: 'socket.send(data) ["message"]',
    description: 'Shorthand to send a "message" event to the server',
    supportsRooms: false,
    supportsExcept: false,
    defaultScope: "client",
  },
];

/**
 * Socket.IO Server function registry (io / server-side socket).
 * Includes room management, broadcasting, and server-wide socket operations.
 */
export const SOCKET_IO_SERVER_FUNCTIONS: SocketIoActionMeta[] = [
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.disconnect,
    label: "socket.disconnect(close?)",
    description: "Disconnect the current client socket",
    supportsCloseFlag: true,
    defaultScope: "socket",
  },
  {
    value: "disconnectSockets",
    category: "connection",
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
  {
    value: "fetchSockets",
    category: "connection",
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
    ...SHARED_SOCKET_IO_ACTION_DEFS.emit,
    description: "Emit an event to all matched clients or rooms",
    supportsRooms: true,
    supportsExcept: true,
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.emitWithAck,
    description: "Emit and await acknowledgement promise",
    supportsRooms: true,
    supportsExcept: true,
  },
  {
    ...SHARED_SOCKET_IO_ACTION_DEFS.send,
    supportsRooms: true,
    supportsExcept: true,
  },
  {
    value: "serverSideEmit",
    category: "events",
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
    category: "rooms",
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
    category: "rooms",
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
    category: "rooms",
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
    category: "rooms",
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
    value: "broadcast",
    category: "broadcast",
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
];

export const SOCKET_IO_ACTION_OPTIONS: SocketIoActionMeta[] =
  SOCKET_IO_SERVER_FUNCTIONS;

export function getSocketIoFunctions(
  context: SocketIoContext = "server",
): SocketIoActionMeta[] {
  return context === "client"
    ? SOCKET_IO_CLIENT_FUNCTIONS
    : SOCKET_IO_SERVER_FUNCTIONS;
}

const CATEGORY_ORDER: SocketIoFunctionCategory[] = [
  "connection",
  "events",
  "rooms",
  "broadcast",
];

export function getGroupedSocketIoFunctions(
  context: SocketIoContext = "server",
): Array<{
  category: SocketIoFunctionCategory;
  label: string;
  items: SocketIoActionMeta[];
}> {
  const fns = getSocketIoFunctions(context);
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: SOCKET_IO_FUNCTION_CATEGORY_LABELS[category],
    items: fns.filter((fn) => fn.category === category),
  })).filter((group) => group.items.length > 0);
}

export function getActionMeta(
  action?: SocketIoAction,
  context: SocketIoContext = "server",
): SocketIoActionMeta {
  const registry = getSocketIoFunctions(context);
  return (
    registry.find((opt) => opt.value === action) ||
    SOCKET_IO_SERVER_FUNCTIONS.find((opt) => opt.value === action) ||
    SOCKET_IO_CLIENT_FUNCTIONS.find((opt) => opt.value === action) ||
    registry[0]!
  );
}

export interface SocketIoPreset {
  id: string;
  label: string;
  description: string;
  apply: (current: SocketIoStepConfig) => SocketIoStepConfig;
}

function cleanEventDeliveryOptionsMap(
  map: Record<string, SocketIoEventDeliveryOptions> | undefined,
  transform: (opts: SocketIoEventDeliveryOptions) => SocketIoEventDeliveryOptions,
): Record<string, SocketIoEventDeliveryOptions> | undefined {
  if (!map) return undefined;
  const next: Record<string, SocketIoEventDeliveryOptions> = {};
  for (const [k, v] of Object.entries(map)) {
    const updated = transform(v);
    const hasFields =
      (updated.namespace !== undefined && updated.namespace !== "") ||
      updated.exceptRooms !== undefined ||
      (updated.exceptRoomsSource !== undefined && updated.exceptRoomsSource !== "") ||
      updated.localOnly !== undefined ||
      updated.volatile !== undefined ||
      updated.compress !== undefined ||
      (updated.timeoutMs !== undefined && updated.timeoutMs !== "") ||
      updated.ack !== undefined;
    if (hasFields) {
      next[k] = updated;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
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
      eventDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.eventDeliveryOptions,
        (opts) => ({ ...opts, volatile: undefined, ack: undefined }),
      ),
      roomDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.roomDeliveryOptions,
        (opts) => ({ ...opts, volatile: undefined, ack: undefined }),
      ),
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
      eventDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.eventDeliveryOptions,
        (opts) => ({
          ...opts,
          timeoutMs: opts.timeoutMs === "" ? undefined : opts.timeoutMs,
          ack: opts.ack?.enabled === false ? undefined : opts.ack,
        }),
      ),
      roomDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.roomDeliveryOptions,
        (opts) => ({
          ...opts,
          timeoutMs: opts.timeoutMs === "" ? undefined : opts.timeoutMs,
          ack: opts.ack?.enabled === false ? undefined : opts.ack,
        }),
      ),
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
      eventDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.eventDeliveryOptions,
        (opts) => ({
          ...opts,
          volatile: opts.volatile === false ? undefined : opts.volatile,
          compress: opts.compress === true ? undefined : opts.compress,
        }),
      ),
      roomDeliveryOptions: cleanEventDeliveryOptionsMap(
        current.roomDeliveryOptions,
        (opts) => ({
          ...opts,
          volatile: opts.volatile === false ? undefined : opts.volatile,
          compress: opts.compress === true ? undefined : opts.compress,
        }),
      ),
    }),
  },
];

export function countFlagsAndAckActive(
  cfg: SocketIoEventDeliveryOptions & { action?: SocketIoAction },
): number {
  let count = 0;
  if (cfg.volatile) count++;
  if (cfg.compress === false) count++;
  if (cfg.localOnly) count++;
  if (cfg.timeoutMs !== undefined && cfg.timeoutMs !== "") count++;
  if (cfg.ack?.enabled === true || (cfg.ack?.enabled !== false && cfg.action === "emitWithAck")) {
    count++;
  }
  return count;
}

export function countServerActive(cfg: SocketIoStepConfig): number {
  const s = cfg.server;
  if (!s || s.enabled === false) return 0;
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
  if (!c || c.enabled === false) return 0;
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
    case "ws_event_meta":
      return source.field?.trim() ? `eventMeta.${source.field.trim()}` : "eventMeta";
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

const KNOWN_ROOM_ACCESSOR_ROOTS = new Set([
  "input",
  "body",
  "event",
  "params",
  "query",
  "headers",
  "auth",
  "state",
  "env",
  "process.env",
]);

const DOTTED_IDENTIFIER_PATH_RE =
  /^[a-zA-Z_$][a-zA-Z0-9_$]*(\??\.[a-zA-Z_$][a-zA-Z0-9_$]*)+$/;

/**
 * Formats a room or exceptRoom value as either a dynamic code expression /
 * template literal or a quoted static string literal for the Socket.IO preview.
 */
function formatRoomArgPreview(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return JSON.stringify(raw);

  if (trimmed.startsWith("inline:")) {
    return JSON.stringify(trimmed.slice("inline:".length).trim());
  }

  const standaloneTemplateMatch = /^\$\{([^}]+)\}$/.exec(trimmed);
  if (standaloneTemplateMatch?.[1]) {
    return standaloneTemplateMatch[1].trim();
  }

  if (/\$\{[^}]+\}/.test(trimmed)) {
    const escaped = trimmed.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
    return `\`${escaped}\``;
  }

  if (KNOWN_ROOM_ACCESSOR_ROOTS.has(trimmed)) {
    return trimmed;
  }
  for (const root of KNOWN_ROOM_ACCESSOR_ROOTS) {
    if (
      trimmed.startsWith(`${root}.`) ||
      trimmed.startsWith(`${root}?.`) ||
      trimmed.startsWith(`${root}[`)
    ) {
      return trimmed;
    }
  }

  if (DOTTED_IDENTIFIER_PATH_RE.test(trimmed)) {
    return trimmed;
  }

  return JSON.stringify(trimmed);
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

  const baseTarget = scope === "client" ? "socket" : scope;

  const meta = getActionMeta(action, scope === "client" ? "client" : "server");
  const buildTarget = (selectedRooms: string[], evOpts?: SocketIoEventDeliveryOptions): string => {
    let t = baseTarget;
    const rawNs =
      evOpts?.namespace !== undefined ? evOpts.namespace.trim() : cfg.namespace?.trim();
    if (scope === "io" && rawNs && rawNs !== "/") {
      const ns = rawNs.startsWith("/") ? rawNs : `/${rawNs}`;
      t += `.of(${JSON.stringify(ns)})`;
    }
    if (scope === "io" && evOpts?.localOnly) {
      t += ".local";
    }
    if (action === "broadcast") {
      t += ".broadcast";
    }
    if (meta.supportsRooms && action !== "join" && action !== "leave") {
      if (bulkRoomsSource) {
        t += `.${roomMethod}(...${bulkRoomsSource})`;
      } else {
        for (const r of selectedRooms) {
          t += `.${roomMethod}(${formatRoomArgPreview(r)})`;
        }
      }
    }
    if (meta.supportsExcept) {
      const effectiveExceptSource =
        evOpts?.exceptRoomsSource !== undefined
          ? evOpts.exceptRoomsSource.trim()
          : bulkExceptRoomsSource;
      const effectiveExceptRooms =
        evOpts?.exceptRooms !== undefined
          ? evOpts.exceptRooms.map((r) => r.trim()).filter((r) => r.length > 0)
          : exceptRooms;
      if (effectiveExceptSource) {
        t += `.except(...${effectiveExceptSource})`;
      } else {
        for (const ex of effectiveExceptRooms) {
          t += `.except(${formatRoomArgPreview(ex)})`;
        }
      }
    }
    if (meta.supportsFlags && evOpts) {
      if (evOpts.volatile) t += ".volatile";
      if (evOpts.compress === false) t += ".compress(false)";
      if (evOpts.timeoutMs !== undefined && evOpts.timeoutMs !== "") {
        t += `.timeout(${evOpts.timeoutMs})`;
      }
    }
    return t;
  };

  const stepLevelOpts = resolveSocketIoEventDeliveryOptions(cfg);
  const target = buildTarget(rooms, stepLevelOpts);

  if (action === "join" || action === "leave" || action === "socketsJoin" || action === "socketsLeave") {
    const arg = bulkRoomsSource
      ? `...${bulkRoomsSource}`
      : rooms.length > 1
        ? `[${rooms.map(formatRoomArgPreview).join(", ")}]`
        : rooms.length === 1
          ? formatRoomArgPreview(rooms[0]!)
          : JSON.stringify("room");
    return `${target}.${action}(${arg})`;
  }
  if (action === "fetchSockets") {
    return `const sockets = await ${target}.fetchSockets()`;
  }
  if (action === "io" || action === "manager" || action === "managerSocket") {
    const rawUrl = cfg.client?.urlOverride?.trim();
    const rawNs = cfg.namespace?.trim();
    const ns = rawNs && rawNs !== "/" ? (rawNs.startsWith("/") ? rawNs : `/${rawNs}`) : "/";
    const nsSuffix = ns !== "/" ? ns : "";
    const urlExpr = rawUrl
      ? JSON.stringify(`${rawUrl.replace(/\/+$/, "")}${nsSuffix}`)
      : nsSuffix
        ? JSON.stringify(nsSuffix)
        : "SERVER_URL";

    const optionLines: string[] = [];
    const customPath = cfg.client?.path?.trim();
    if (customPath && action !== "managerSocket") {
      optionLines.push(`  path: ${JSON.stringify(customPath)},`);
    }
    if (cfg.client?.autoConnect === false && action !== "managerSocket") {
      optionLines.push("  autoConnect: false,");
    }
    const authEntries = Object.entries(cfg.client?.authBindings || {}).filter(([k]) =>
      Boolean(k.trim()),
    );
    if (authEntries.length > 0) {
      const pairs = authEntries
        .map(([k, v]) => `${JSON.stringify(k.trim())}: ${v?.trim() ? JSON.stringify(v.trim()) : '""'}`)
        .join(", ");
      optionLines.push(`  auth: { ${pairs} },`);
    }
    const queryEntries = Object.entries(cfg.client?.queryBindings || {}).filter(([k]) =>
      Boolean(k.trim()),
    );
    if (queryEntries.length > 0 && action !== "managerSocket") {
      const pairs = queryEntries
        .map(([k, v]) => `${JSON.stringify(k.trim())}: ${v?.trim() ? JSON.stringify(v.trim()) : '""'}`)
        .join(", ");
      optionLines.push(`  query: { ${pairs} },`);
    }

    const optsSuffix =
      optionLines.length === 0 ? "" : `, {\n${optionLines.join("\n")}\n}`;

    if (action === "manager") {
      const managerUrl = rawUrl ? JSON.stringify(rawUrl.replace(/\/+$/, "")) : "SERVER_URL";
      return `const manager = new Manager(${managerUrl}${optsSuffix})`;
    }
    if (action === "managerSocket") {
      return `const socket = manager.socket(${JSON.stringify(ns)}${optsSuffix})`;
    }
    return `const socket = io(${urlExpr}${optsSuffix})`;
  }
  if (action === "managerOpen") {
    return `${target}.io.open()`;
  }
  if (action === "connect" || action === "open" || action === "close") {
    return `${target}.${action}()`;
  }
  if (action === "disconnect" || action === "disconnectSockets") {
    return `${target}.${action}(${cfg.closeConnection ? "true" : ""})`;
  }

  const hasPerRoomPayloads =
    !bulkRoomsSource &&
    meta.supportsRooms &&
    rooms.some((r) => (cfg.roomPayloads?.[r]?.length ?? 0) > 0);
  const hasPerRoomDeliveryOptions =
    !bulkRoomsSource &&
    meta.supportsRooms &&
    (meta.supportsFlags || meta.supportsAck) &&
    rooms.some((r) => isSocketIoDeliveryOptionConfigured(cfg.roomDeliveryOptions?.[r]));

  const formatSingleCall = (
    callTarget: string,
    evExpr: string,
    evPayloadExpr: string,
    evOpts: SocketIoEventDeliveryOptions,
  ): string => {
    const effectiveAction = resolveSocketIoEventAction(cfg, evOpts);
    const ackEnabled = Boolean(
      evOpts.ack?.enabled === true ||
        (evOpts.ack?.enabled !== false && effectiveAction === "emitWithAck"),
    );
    const isEmitWithAck =
      ackEnabled &&
      (evOpts.ack?.mode === "emitWithAck" ||
        (!evOpts.ack?.mode && effectiveAction === "emitWithAck"));

    if (action === "send") {
      if (ackEnabled && evOpts.ack?.mode === "callback") {
        return `${callTarget}.send(${evPayloadExpr}, (res) => { /* ack */ })`;
      }
      return `${callTarget}.send(${evPayloadExpr})`;
    }
    if (isEmitWithAck) {
      const varName = evOpts.ack?.resultVariable?.trim() || "ackResponse";
      const methodName = action === "serverSideEmit" ? "serverSideEmitWithAck" : "emitWithAck";
      return `const ${varName} = await ${callTarget}.${methodName}(${evExpr}, ${evPayloadExpr})`;
    }
    if (ackEnabled) {
      const methodName = action === "serverSideEmit" ? "serverSideEmit" : "emit";
      return `${callTarget}.${methodName}(${evExpr}, ${evPayloadExpr}, (res) => { /* ack */ })`;
    }
    if (action === "serverSideEmit") {
      return `${callTarget}.serverSideEmit(${evExpr}, ${evPayloadExpr})`;
    }
    return `${callTarget}.emit(${evExpr}, ${evPayloadExpr})`;
  };

  const payloadForEvent = (evKey: string): string =>
    formatPayloadBindingsPreview(cfg.eventPayloads?.[evKey], payloadLabel);

  const expandRooms = (
    evExpr: string,
    basePayload: string,
    evKey?: string,
  ): string[] => {
    if (!hasPerRoomPayloads && !hasPerRoomDeliveryOptions) {
      const evOpts = resolveSocketIoEventDeliveryOptions(cfg, evKey);
      return [formatSingleCall(buildTarget(rooms, evOpts), evExpr, basePayload, evOpts)];
    }
    return rooms.map((r) => {
      const rmPayload = formatPayloadBindingsPreview(cfg.roomPayloads?.[r], basePayload);
      const rmOpts = resolveSocketIoEventDeliveryOptions(cfg, evKey, r);
      return formatSingleCall(buildTarget([r], rmOpts), evExpr, rmPayload, rmOpts);
    });
  };

  if (action === "send") {
    return expandRooms('"message"', payloadLabel).join(";\n");
  }
  if (bulkEventsSource) {
    const bodyCalls = expandRooms("ev", payloadLabel, bulkEventsSource)
      .map((line) => `  ${line};`)
      .join("\n");
    return `for (const ev of ${bulkEventsSource}) {\n${bodyCalls}\n}`;
  }
  if (nonEmptyEvents.length > 1) {
    return nonEmptyEvents
      .flatMap((ev) => expandRooms(JSON.stringify(ev), payloadForEvent(ev), ev))
      .join(";\n");
  }
  const singleEv = nonEmptyEvents[0] || "message";
  return expandRooms(JSON.stringify(singleEv), payloadForEvent(singleEv), nonEmptyEvents[0]).join(";\n");
}

export interface NamespaceComboboxOption {
  value: string;
  label: string;
  description?: string;
}

/**
 * Builds deduplicated namespace options for a combobox from a WebSocket node's
 * configured server namespaces, always including root ("/").
 */
export function buildNamespaceComboboxOptions(
  configuredNamespaces?: readonly string[],
  currentValue?: string,
): NamespaceComboboxOption[] {
  const seen = new Set<string>(["/"]);
  const options: NamespaceComboboxOption[] = [
    { value: "/", label: "/ (root)", description: "Default root namespace" },
  ];

  for (const raw of configuredNamespaces || []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    options.push({ value: normalized, label: normalized });
  }

  const cur = currentValue?.trim();
  if (cur && !seen.has(cur)) {
    options.push({ value: cur, label: cur, description: "Custom" });
  }

  return options;
}
