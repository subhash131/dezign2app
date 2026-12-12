"use client";

import React, { useState } from "react";
import { Plus } from "lucide-react";
import {
  ServiceWebSocketListener,
  SocketIoEventDeliveryOptions,
  SocketIoStepConfig,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { formatWebSocketEventName } from "@workspace/canvas";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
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

export interface DedicatedWebSocketEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

export const SERVER_LISTENER_MODES: Array<{
  value: NonNullable<WebSocketListenerItem["listenerMode"]>;
  label: string;
}> = [
  { value: "on", label: "socket.on(event)" },
  { value: "once", label: "socket.once(event)" },
  { value: "off", label: "socket.off(event)" },
  { value: "onAny", label: "socket.onAny(*)" },
  { value: "prependAny", label: "socket.prependAny(*)" },
];

export const CLIENT_LISTENER_MODES: Array<{
  value: NonNullable<WebSocketListenerItem["listenerMode"]>;
  label: string;
}> = [
  ...SERVER_LISTENER_MODES,
  { value: "removeAllListeners", label: "socket.removeAllListeners()" },
  { value: "connect", label: "connect" },
  { value: "disconnect", label: "disconnect" },
  { value: "connect_error", label: "connect_error" },
  { value: "reconnect", label: "reconnect" },
];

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
): ServiceWebSocketListener {
  return {
    id: listener.id,
    name: listener.eventName?.trim() || listener.name || "",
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
    em.name?.trim() ||
    (em.action === "join" || em.action === "socketsJoin"
      ? "room.join"
      : em.action === "leave" || em.action === "socketsLeave"
        ? "room.leave"
        : currentEventName);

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
