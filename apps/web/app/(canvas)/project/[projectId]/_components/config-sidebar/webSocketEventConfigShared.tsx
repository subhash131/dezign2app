"use client";

import React, { useState } from "react";
import { ArrowUpRight, Braces, Plus, Radio, Trash2 } from "lucide-react";
import { generateId } from "../backend-nodes/graph-nodes/common";
import { syncServiceWsListenerEdge } from "../backend-nodes/graph-nodes/nodes/compute/serviceWebSocketUtils";
import type { ActiveConfigItem } from "@/lib/stores/backendCanvas/types";
import {
  ServiceWebSocketListener,
  SocketIoEventDeliveryOptions,
  SocketIoStepConfig,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { formatWebSocketEventName } from "@workspace/canvas";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { PipelineStepEditor } from "./PipelineStepEditor";
import {
  AvailableSource,
  PipelineStepDraft,
  StepBinding,
} from "./pipeline-step-editor/types";
import {
  ProtocolBindingRow,
  accessorOrInlineToStepSource,
} from "./pipeline-step-editor/push-to-client/ProtocolBindingField";
import { stepSourceToAccessor } from "./pipeline-step-editor/langgraph-invoke/utils";
import type { BackendEdge, BackendNode } from "@/types/canvas";

export interface DedicatedWebSocketEventConfigProps {
  id: string;
  nodeId: string;
}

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

function formatListenerSignatureWithMeta(
  listener: WebSocketListenerItem,
  fields: ConfiguredInputField[],
  modeMeta: ClientListenerModeMeta,
): string {
  const evName =
    modeMeta.builtInEvent ||
    listener.eventName?.trim() ||
    listener.name?.trim() ||
    "event";
  const payloadArgs =
    fields.length > 0
      ? `{ ${fields
          .map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`)
          .join(", ")} }`
      : modeMeta.builtInArgSignature !== undefined
        ? modeMeta.builtInArgSignature
        : "payload";

  const receiver =
    modeMeta.target === "io"
      ? "socket.io"
      : modeMeta.target === "io_server"
        ? "io"
        : modeMeta.target === "wss"
          ? "wss"
          : modeMeta.target === "ws"
            ? "ws"
            : "socket";

  switch (modeMeta.value) {
    case "onAny":
    case "prependAny":
      return `${receiver}.${modeMeta.value}((event, ...args) => { ... })`;
    case "offAny":
      return `${receiver}.offAny()`;
    case "removeAllListeners":
    case "ioRemoveAllListeners":
      return listener.eventName?.trim()
        ? `${receiver}.removeAllListeners(${JSON.stringify(listener.eventName.trim())})`
        : `${receiver}.removeAllListeners()`;
    case "off":
    case "ioOff":
      return `${receiver}.off(${JSON.stringify(evName)})`;
    case "once":
    case "ioOnce":
      return `${receiver}.once(${JSON.stringify(evName)}, (${payloadArgs}) => { ... })`;
    default:
      return `${receiver}.on(${JSON.stringify(evName)}, (${payloadArgs}) => { ... })`;
  }
}

export function formatServerListenerSignature(
  listener: WebSocketListenerItem,
  fields: ConfiguredInputField[] = [],
  engine?: string,
): string {
  return formatListenerSignatureWithMeta(
    listener,
    fields,
    getServerListenerModeMeta(listener.listenerMode, engine),
  );
}

export function formatClientListenerSignature(
  listener: WebSocketListenerItem,
  fields: ConfiguredInputField[] = [],
  engine?: string,
): string {
  return formatListenerSignatureWithMeta(
    listener,
    fields,
    getClientListenerModeMeta(listener.listenerMode, engine),
  );
}

export interface ConfiguredInputField {
  name: string;
  type: string;
  required: boolean;
}

export function getConfiguredInputFields(
  schema?: WebSocketEmitterItem["payloadSchema"],
): ConfiguredInputField[] {
  if (!schema) return [];
  const seen = new Set<string>();
  const result: ConfiguredInputField[] = [];
  if (Array.isArray(schema.fields) && schema.fields.length > 0) {
    for (const f of schema.fields) {
      const name = f?.name?.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        result.push({
          name,
          type: f.type || "string",
          required: f.required !== false,
        });
      }
    }
  } else if (schema.rawJson) {
    const parsed = parseSchemaJson(schema.rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed)) {
        const name = k.trim();
        if (name && !seen.has(name)) {
          seen.add(name);
          const valType = Array.isArray(v)
            ? "array"
            : typeof v === "object" && v !== null
              ? "object"
              : typeof v;
          result.push({
            name,
            type: valType === "undefined" ? "string" : valType,
            required: true,
          });
        }
      }
    }
  }
  return result;
}

export function buildInputSources(
  fields: ConfiguredInputField[],
): AvailableSource[] {
  return [
    {
      id: "step:input",
      kind: "step_output",
      stepId: "input",
      variableName: "input",
      rootVariableName: "input",
      label: "Input Fields",
      paths: fields.map((f) => ({
        path: f.name,
        type: f.type,
        label: f.name,
      })),
    },
    {
      id: "env",
      kind: "env",
      label: "Environment Variables",
      rootVariableName: "process.env",
      paths: [],
    },
    {
      id: "inline",
      kind: "inline",
      label: "Inline Value",
      paths: [],
    },
  ];
}

export function buildBridgedEmitterStep(
  emitter: WebSocketEmitterItem,
  nodeId: string,
  scope: "io" | "client",
): PipelineStepDraft {
  const bridgedSocketIo: SocketIoStepConfig = {
    scope,
    action: emitter.action || "emit",
    ...(emitter.eventNames !== undefined
      ? {
          eventNames: emitter.eventNames,
          ...(emitter.eventNames[0]?.trim()
            ? { eventName: emitter.eventNames[0].trim() }
            : {}),
        }
      : {}),
    ...(emitter.namespace ? { namespace: emitter.namespace } : {}),
    ...(emitter.rooms !== undefined ? { rooms: emitter.rooms } : {}),
    ...(emitter.exceptRooms !== undefined
      ? { exceptRooms: emitter.exceptRooms }
      : {}),
    ...(emitter.deliveryOptions || {}),
    ...(emitter.socketIo || {}),
  };

  return {
    id: emitter.id,
    name: emitter.name || "Untitled Emitter",
    description: emitter.description,
    type: "websocket_emit",
    enabled: true,
    inputBindings: [],
    outputVariable: "payload",
    websocketNodeId: nodeId,
    websocketResourceId: emitter.id,
    clientDeliveryProtocol: "WEBSOCKET",
    clientDeliveryRoom: emitter.rooms?.[0],
    clientDeliverySocketIo: bridgedSocketIo,
    clientDeliveryTargetMappings: emitter.targetMappings,
  };
}

export function buildBridgedWebSocketListener(
  listener: WebSocketListenerItem,
  nodeId: string,
  engine?: string,
  role: "server" | "client" = "client",
): ServiceWebSocketListener {
  const modeMeta =
    role === "server"
      ? getServerListenerModeMeta(listener.listenerMode, engine)
      : getClientListenerModeMeta(listener.listenerMode, engine);
  return {
    id: listener.id,
    name:
      listener.eventName?.trim() ||
      modeMeta.builtInEvent ||
      listener.name ||
      "",
    description: listener.description,
    engine: engine === "ws" ? "ws" : "socket.io",
    listenerMode: listener.listenerMode as ServiceWebSocketListener["listenerMode"],
    namespace: listener.namespace,
    rooms: listener.rooms,
    ackEnabled: listener.ackEnabled,
    payloadSchema: listener.payloadSchema,
    ackSchema: listener.ackSchema,
    websocketNodeId: nodeId,
    websocketListenerId: listener.id,
  };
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

export function buildEmitterPatchFromStepUpdate(
  patch: Partial<PipelineStepDraft>,
): Partial<WebSocketEmitterItem> {
  const nextPatch: Partial<WebSocketEmitterItem> = {};

  if ("clientDeliveryTargetMappings" in patch) {
    nextPatch.targetMappings = patch.clientDeliveryTargetMappings;
  }

  if ("clientDeliverySocketIo" in patch && patch.clientDeliverySocketIo) {
    const sio = patch.clientDeliverySocketIo;

    const deliveryOptions: SocketIoEventDeliveryOptions = {};
    if (sio.exceptRooms !== undefined) {
      deliveryOptions.exceptRooms = sio.exceptRooms;
    }
    if (sio.exceptRoomsSource !== undefined) {
      deliveryOptions.exceptRoomsSource = sio.exceptRoomsSource;
    }
    if (sio.localOnly !== undefined) deliveryOptions.localOnly = sio.localOnly;
    if (sio.volatile !== undefined) deliveryOptions.volatile = sio.volatile;
    if (sio.compress !== undefined) deliveryOptions.compress = sio.compress;
    if (sio.timeoutMs !== undefined) deliveryOptions.timeoutMs = sio.timeoutMs;
    if (sio.ack !== undefined) deliveryOptions.ack = sio.ack;

    nextPatch.socketIo = sio;
    nextPatch.eventNames = sio.eventNames;
    nextPatch.action = sio.action;
    nextPatch.namespace = sio.namespace;
    nextPatch.rooms = sio.rooms;
    nextPatch.exceptRooms = sio.exceptRooms;
    nextPatch.deliveryOptions =
      Object.keys(deliveryOptions).length > 0 ? deliveryOptions : undefined;
  }

  return nextPatch;
}

export function formatEmitterSignature(
  action: string,
  eventNames: string[],
  _fallbackName: string | undefined,
  fields: ConfiguredInputField[],
): string {
  const nonEmptyEventNames = eventNames
    .map((ev) => ev.trim())
    .filter((ev) => ev.length > 0);
  const emitterEventExpr =
    nonEmptyEventNames.length > 1
      ? JSON.stringify(nonEmptyEventNames)
      : nonEmptyEventNames.length === 1
        ? JSON.stringify(nonEmptyEventNames[0])
        : '""';
  const argsPart =
    fields.length > 0
      ? `, { ${fields
          .map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`)
          .join(", ")} }`
      : "";
  if (action === "io" || action === "manager" || action === "managerSocket") {
    const ioArgs =
      fields.length > 0
        ? `{ ${fields
            .map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`)
            .join(", ")} }`
        : "";
    return `${action}(${ioArgs})`;
  }
  return `${action}(${emitterEventExpr}${argsPart})`;
}

export function hasAckEnabled(sio: SocketIoStepConfig, action: string): boolean {
  return (
    action === "emitWithAck" ||
    Boolean(sio.ack?.enabled) ||
    Object.values(sio.eventDeliveryOptions || {}).some((o) =>
      Boolean(o.ack?.enabled),
    ) ||
    Object.values(sio.roomDeliveryOptions || {}).some((o) =>
      Boolean(o.ack?.enabled),
    )
  );
}

interface EditableEventTitleProps {
  displayName: string;
  initialValue: string;
  formatAsEventName?: boolean;
  onCommit: (formattedName: string) => void;
}

export const EditableEventTitle: React.FC<EditableEventTitleProps> = ({
  displayName,
  initialValue,
  formatAsEventName = true,
  onCommit,
}) => {
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const normalizeTitle = (val: string) =>
    formatAsEventName ? formatWebSocketEventName(val) : val.trim();

  if (editingValue !== null) {
    return (
      <LocalInput
        value={editingValue}
        debounceMs={0}
        autoFocus
        className="h-7 text-sm font-mono w-48"
        onChange={(e) => setEditingValue(e.target.value)}
        onBlur={() => {
          const trimmed = normalizeTitle(editingValue);
          if (trimmed) {
            onCommit(trimmed);
          }
          setEditingValue(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const trimmed = normalizeTitle(e.currentTarget.value);
            if (trimmed) {
              onCommit(trimmed);
            }
            setEditingValue(null);
          } else if (e.key === "Escape") {
            setEditingValue(null);
          }
        }}
      />
    );
  }

  return (
    <span
      className="font-mono truncate cursor-text hover:underline"
      title="Click to rename"
      onClick={() => setEditingValue(initialValue)}
    >
      {displayName}
    </span>
  );
};

interface ListenerDefaultRoomsSectionProps {
  listener: WebSocketListenerItem;
  description: string;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onPatchListener: (patch: Partial<WebSocketListenerItem>) => void;
}

export const ListenerDefaultRoomsSection: React.FC<
  ListenerDefaultRoomsSectionProps
> = ({
  listener,
  description,
  availableSources,
  serviceNodeId,
  onPatchListener,
}) => {
  const rooms = listener.rooms || [];
  const defaultRoomsEnabled = listener.defaultRoomsEnabled ?? rooms.length > 0;

  const bindingToRoomValue = (updated: StepBinding): string => {
    if (updated.source.kind === "inline") {
      return String(updated.source.value ?? "");
    }
    return stepSourceToAccessor(updated.source, availableSources) || "";
  };

  return (
    <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className="text-xs font-medium">Default Rooms</Label>
          <p className="text-[11px] text-muted-foreground">{description}</p>
        </div>
        <Switch
          aria-label="Enable Default Rooms"
          checked={defaultRoomsEnabled}
          onCheckedChange={(checked) =>
            onPatchListener(
              checked
                ? { defaultRoomsEnabled: true }
                : { defaultRoomsEnabled: false, rooms: undefined },
            )
          }
        />
      </div>

      {defaultRoomsEnabled && (
        <div className="space-y-2 pt-1">
          {rooms.length === 0 ? (
            <p className="text-[11px] text-muted-foreground italic">
              No rooms mapped yet. Click <strong>+ Room</strong> to bind a
              payload field or enter a static room name.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {rooms.map((rm, idx) => (
                <div
                  key={`listener-room-${idx}`}
                  className="rounded-lg border border-border/50 bg-background/70 p-2"
                >
                  <ProtocolBindingRow
                    tag={rooms.length > 1 ? `room #${idx + 1}` : "room"}
                    valueTypeLabel="string"
                    binding={{
                      argName: `room_${idx}`,
                      source: accessorOrInlineToStepSource(
                        rm,
                        availableSources,
                      ),
                    }}
                    availableSources={availableSources}
                    serviceNodeId={serviceNodeId}
                    placeholder="e.g. room:${input.id}"
                    hasValue={true}
                    resetTitle="Remove room"
                    variant="sky"
                    onChange={(updated) => {
                      const nextVal = bindingToRoomValue(updated);
                      onPatchListener({
                        rooms: rooms.map((r, i) => (i === idx ? nextVal : r)),
                      });
                    }}
                    onReset={() => {
                      onPatchListener({
                        rooms: rooms.filter((_, i) => i !== idx),
                      });
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onPatchListener({
                defaultRoomsEnabled: true,
                rooms: [...rooms, ""],
              })
            }
            className="h-7 text-xs gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Room
          </Button>
        </div>
      )}
    </div>
  );
};

interface WebSocketEventConfigHeaderProps {
  iconClassName: string;
  displayName: string;
  initialName: string;
  onRename: (trimmed: string) => void;
  badges: React.ReactNode;
  subtitle: React.ReactNode;
  signature?: string;
  signatureClassName?: string;
  onDelete: () => void;
}

export const WebSocketEventConfigHeader: React.FC<
  WebSocketEventConfigHeaderProps
> = ({
  iconClassName,
  displayName,
  initialName,
  onRename,
  badges,
  subtitle,
  signature,
  signatureClassName = "text-cyan-600 dark:text-cyan-400",
  onDelete,
}) => (
  <div className="flex flex-col gap-2.5 pb-4 border-b border-border/50">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className={`p-2.5 rounded-xl border ${iconClassName}`}>
          <Radio className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <EditableEventTitle
              displayName={displayName}
              initialValue={initialName}
              formatAsEventName={false}
              onCommit={onRename}
            />
            {badges}
          </h2>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onDelete}
        className="text-muted-foreground hover:text-destructive gap-1"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Delete
      </Button>
    </div>

    {signature !== undefined && (
      <div
        className={`px-2.5 py-1.5 rounded-md bg-muted/40 border border-border/50 font-mono text-[11px] truncate flex items-center gap-1.5 ${signatureClassName}`}
      >
        <Braces className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{signature}</span>
      </div>
    )}
  </div>
);

interface WebSocketListenerPipelineSectionProps {
  listener: WebSocketListenerItem;
  bridgedWebSocketListener?: ServiceWebSocketListener;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  serviceNodeId?: string;
  nodeId: string;
  canvasTargetHandle: string;
  canvasSourceHandle: string;
  onChange: (pipelineSteps: PipelineStepDraft[]) => void;
}

export const WebSocketListenerPipelineSection: React.FC<
  WebSocketListenerPipelineSectionProps
> = ({
  listener,
  bridgedWebSocketListener,
  allNodes,
  allEdges,
  serviceNodeId,
  nodeId,
  canvasTargetHandle,
  canvasSourceHandle,
  onChange,
}) => (
  <div className="space-y-2 pt-2 border-t border-border/50">
    <div className="flex items-center justify-between gap-2">
      <div>
        <Label className="text-xs font-semibold">
          On Event Handling (Pipeline Steps)
        </Label>
        <p className="text-[11px] text-muted-foreground">
          Handle incoming payload: transform data, join/leave rooms, call
          DB/services, or emit events.
        </p>
      </div>
      {(listener.pipelineSteps?.length ?? 0) > 0 && (
        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
          {listener.pipelineSteps!.length} step
          {listener.pipelineSteps!.length === 1 ? "" : "s"}
        </Badge>
      )}
    </div>
    <PipelineStepEditor
      steps={(listener.pipelineSteps || []) as PipelineStepDraft[]}
      onChange={onChange}
      webSocketListener={bridgedWebSocketListener}
      allNodes={allNodes}
      allEdges={allEdges}
      serviceNodeId={serviceNodeId}
      canvasTargetNodeId={nodeId}
      canvasTargetHandle={canvasTargetHandle}
      canvasSourceHandle={canvasSourceHandle}
      droppableId={`ws-listener-steps-${listener.id}`}
    />
  </div>
);

const LIFECYCLE_EMITTER_ACTIONS = new Set([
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

const EVENT_EMITTER_ACTIONS = new Set([
  "emit",
  "emitWithAck",
  "send",
  "broadcast",
]);

export interface EmitterLinkedListenersSectionProps {
  emitter: WebSocketEmitterItem;
  emitterRole: "server" | "client";
  action: string;
  eventsList: string[];
  nodeId: string;
  data: NonNullable<BackendNode["data"]>;
  updateNode: (id: string, patch: Partial<BackendNode>) => void;
  setActiveConfigItem: (item: ActiveConfigItem | null) => void;
}

export const EmitterLinkedListenersSection: React.FC<
  EmitterLinkedListenersSectionProps
> = ({
  emitter,
  emitterRole,
  action,
  eventsList,
  nodeId,
  data,
  updateNode,
  setActiveConfigItem,
}) => {
  const engine = data.engine;
  const isWs = engine === "ws";
  const serverListeners: WebSocketListenerItem[] = data.listeners || [];
  const clientListeners: WebSocketListenerItem[] = data.clientListeners || [];

  const createServerListener = (item: WebSocketListenerItem) => {
    updateNode(nodeId, {
      data: {
        ...data,
        listeners: [...serverListeners, item],
      },
    });
    if (data.attachMode !== "standalone" && data.hostServiceNodeId) {
      syncServiceWsListenerEdge({
        serviceNodeId: data.hostServiceNodeId,
        serviceListenerId: `wsl-${nodeId}-${item.id}`,
        websocketNodeId: nodeId,
        websocketListenerId: item.id,
        isClientListener: false,
      });
    }
  };

  const createClientListener = (item: WebSocketListenerItem) => {
    updateNode(nodeId, {
      data: {
        ...data,
        clientListeners: [...clientListeners, item],
      },
    });
  };

  const openListener = (
    listenerId: string,
    sectionId: "listener" | "clientListener",
  ) => {
    setActiveConfigItem({
      type: "webSocketEvent",
      id: listenerId,
      nodeId,
      sectionId,
    });
  };

  if (LIFECYCLE_EMITTER_ACTIONS.has(action)) {
    const shortcuts: Array<{
      side: "client" | "server";
      mode: ClientListenerMode;
    }> =
      action === "disconnect" ||
      action === "close" ||
      action === "disconnectSockets"
        ? [
            { side: "client", mode: isWs ? "close" : "disconnect" },
            { side: "server", mode: isWs ? "close" : "disconnect" },
            ...(!isWs
              ? [{ side: "server" as const, mode: "disconnecting" as const }]
              : []),
          ]
        : action === "manager"
          ? [
              { side: "client", mode: "open" },
              { side: "client", mode: "error" },
              { side: "client", mode: "reconnect_attempt" },
              { side: "client", mode: "reconnect_failed" },
              { side: "server", mode: "connection" },
            ]
          : [
              { side: "client", mode: isWs ? "open" : "connect" },
              { side: "client", mode: isWs ? "error" : "connect_error" },
              { side: "client", mode: isWs ? "close" : "disconnect" },
              ...(!isWs
                ? [{ side: "client" as const, mode: "reconnect_attempt" as const }]
                : []),
              { side: "server", mode: "connection" },
              { side: "server", mode: isWs ? "close" : "disconnect" },
            ];

    return (
      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
        <div>
          <Label className="text-xs font-medium">Lifecycle Event Handlers</Label>
          <p className="text-[11px] text-muted-foreground">
            Create or open client and server listeners triggered by this{" "}
            <code className="font-mono">{action}()</code> call.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {shortcuts.map(({ side, mode }) => {
            const list = side === "client" ? clientListeners : serverListeners;
            const sectionId =
              side === "client" ? "clientListener" : "listener";
            const meta =
              side === "client"
                ? getClientListenerModeMeta(mode, engine)
                : getServerListenerModeMeta(mode, engine);
            const eventName = meta.builtInEvent || mode;
            const existing = list.find(
              (l) =>
                l.listenerMode === mode ||
                (l.eventName || "").trim() === eventName,
            );
            const prefix = side === "client" ? "Client" : "Server";

            if (existing) {
              return (
                <Button
                  key={`${side}-${mode}`}
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-[11px] font-mono gap-1"
                  onClick={() => openListener(existing.id, sectionId)}
                >
                  <span>
                    {prefix}: {eventName}
                  </span>
                  <ArrowUpRight className="w-3 h-3 text-muted-foreground" />
                </Button>
              );
            }

            return (
              <Button
                key={`${side}-${mode}`}
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-[11px] font-mono gap-1"
                onClick={() => {
                  const created: WebSocketListenerItem = {
                    id: `${side === "client" ? "wscl" : "wsl"}-${generateId()}`,
                    name: `Handle ${eventName}`,
                    eventName,
                    listenerMode: mode,
                    ...(emitter.namespace ? { namespace: emitter.namespace } : {}),
                  };
                  if (side === "client") {
                    createClientListener(created);
                  } else {
                    createServerListener(created);
                  }
                  openListener(created.id, sectionId);
                }}
              >
                <Plus className="w-3 h-3" />
                <span>
                  {prefix}: {eventName}
                </span>
              </Button>
            );
          })}
        </div>
      </div>
    );
  }

  if (!EVENT_EMITTER_ACTIONS.has(action)) {
    return null;
  }

  const targetSide = emitterRole === "server" ? "client" : "server";
  const targetSectionId =
    targetSide === "client" ? "clientListener" : "listener";
  const targetList = targetSide === "client" ? clientListeners : serverListeners;
  const effectiveEvents = new Set(
    (action === "send" ? ["message"] : eventsList)
      .map((e) => e.trim())
      .filter((e) => e.length > 0),
  );
  const linkedListeners = targetList.filter(
    (l) =>
      l.sourceEmitterId === emitter.id ||
      (l.eventName ? effectiveEvents.has(l.eventName.trim()) : false),
  );

  const createLabel =
    targetSide === "client" ? "Create Client Listener" : "Create Server Listener";

  const handleCreate = () => {
    const patch = buildSourceEmitterListenerPatch(emitter);
    const eventLabel = patch.eventName || (action === "send" ? "message" : "");
    const titleBase = emitter.name?.trim() || eventLabel || "Event";
    const created: WebSocketListenerItem = {
      id: `${targetSide === "client" ? "wscl" : "wsl"}-${generateId()}`,
      listenerMode: "on",
      ...patch,
      name: `Handle ${titleBase}`,
    };
    if (targetSide === "client") {
      createClientListener(created);
    } else {
      createServerListener(created);
    }
    openListener(created.id, targetSectionId);
  };

  return (
    <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className="text-xs font-medium">
            {targetSide === "client"
              ? "Client Event Handlers"
              : "Server Event Handlers"}
          </Label>
          <p className="text-[11px] text-muted-foreground">
            {targetSide === "client"
              ? "Create or open a client listener subscribed to this server emit."
              : "Create or open a server listener handling this client emit."}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleCreate}
          className="h-7 px-2.5 text-xs gap-1 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {createLabel}
        </Button>
      </div>

      {linkedListeners.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {linkedListeners.map((l) => (
            <Button
              key={l.id}
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => openListener(l.id, targetSectionId)}
              className="h-7 px-2.5 text-[11px] font-mono gap-1"
            >
              <span>{l.name || l.eventName || "Listener"}</span>
              {l.eventName && (
                <span className="text-muted-foreground">({l.eventName})</span>
              )}
              <ArrowUpRight className="w-3 h-3 text-muted-foreground" />
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
