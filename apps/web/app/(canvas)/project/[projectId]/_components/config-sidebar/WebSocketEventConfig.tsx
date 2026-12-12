"use client";

import React, { useMemo, useState } from "react";
import { Braces, Plus, Radio, Trash2 } from "lucide-react";
import {
  ServiceWebSocketListener,
  SocketIoEventDeliveryOptions,
  SocketIoStepConfig,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { formatWebSocketEventName } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { parseSchemaJson } from "@/lib/compiler/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { SchemaEditor } from "../backend-nodes/graph-nodes/Editors";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { PipelineStepEditor } from "./PipelineStepEditor";
import { AvailableSource, PipelineStepDraft } from "./pipeline-step-editor/types";
import {
  PushToClientEventRoomMappings,
  PushToClientWebSocketSection,
} from "./pipeline-step-editor/push-to-client";
import { getActionMeta } from "./pipeline-step-editor/push-to-client/websocket";

export interface WebSocketEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

const SERVER_LISTENER_MODES: Array<{
  value: NonNullable<WebSocketListenerItem["listenerMode"]>;
  label: string;
}> = [
    { value: "on", label: "socket.on(event)" },
    { value: "once", label: "socket.once(event)" },
    { value: "onAny", label: "socket.onAny(*)" },
    { value: "prependAny", label: "socket.prependAny(*)" },
  ];

const CLIENT_LISTENER_MODES: Array<{
  value: NonNullable<WebSocketListenerItem["listenerMode"]>;
  label: string;
}> = [
    ...SERVER_LISTENER_MODES,
    { value: "connect", label: "connect" },
    { value: "disconnect", label: "disconnect" },
    { value: "connect_error", label: "connect_error" },
    { value: "reconnect", label: "reconnect" },
  ];

interface ConfiguredInputField {
  name: string;
  type: string;
  required: boolean;
}

function getConfiguredInputFields(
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

export const WebSocketEventConfig: React.FC<WebSocketEventConfigProps> = ({
  id,
  nodeId,
  sectionId,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const [newRoom, setNewRoom] = useState("");
  const [editingTitleName, setEditingTitleName] = useState<string | null>(null);

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const emitters: WebSocketEmitterItem[] = data?.emitters || [];
  const clientEmitters: WebSocketEmitterItem[] = data?.clientEmitters || [];
  const listeners: WebSocketListenerItem[] = data?.listeners || [];
  const clientListeners: WebSocketListenerItem[] = data?.clientListeners || [];

  const serverEmitter = emitters.find((e) => e.id === id);
  const clientEmitter = clientEmitters.find((e) => e.id === id);
  const isClientEmitter =
    sectionId === "clientEmitter" || (!serverEmitter && Boolean(clientEmitter));
  const emitter = isClientEmitter ? clientEmitter : serverEmitter;

  const serverListener = listeners.find((l) => l.id === id);
  const clientListener = clientListeners.find((l) => l.id === id);
  const isClientListener =
    sectionId === "clientListener" || (!serverListener && Boolean(clientListener));
  const listener = isClientListener ? clientListener : serverListener;
  const isListener =
    sectionId === "listener" ||
    sectionId === "clientListener" ||
    (!emitter && Boolean(listener));

  const configuredInputFields = useMemo(
    () => getConfiguredInputFields(emitter?.payloadSchema),
    [emitter?.payloadSchema],
  );

  const emitterAvailableSources = useMemo<AvailableSource[]>(
    () => [
      {
        id: "step:input",
        kind: "step_output",
        stepId: "input",
        variableName: "input",
        rootVariableName: "input",
        label: "Input Fields",
        paths: configuredInputFields.map((f) => ({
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
    ],
    [configuredInputFields],
  );

  const bridgedStep = useMemo<PipelineStepDraft | null>(() => {
    if (!emitter) return null;
    const bridgedSocketIo: SocketIoStepConfig = {
      scope: isClientEmitter ? "client" : "io",
      action: emitter.action || "emit",
      ...(emitter.name ? { eventName: emitter.name } : {}),
      ...(emitter.eventNames !== undefined
        ? { eventNames: emitter.eventNames }
        : emitter.name
          ? { eventNames: [emitter.name] }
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
      name: emitter.name || "message",
      description: emitter.description,
      type: "websocket",
      enabled: true,
      inputBindings: [],
      outputVariable: "payload",
      websocketNodeId: nodeId,
      websocketResourceId: emitter.id,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: emitter.name || undefined,
      clientDeliveryRoom: emitter.rooms?.[0],
      clientDeliverySocketIo: bridgedSocketIo,
      clientDeliveryTargetMappings: emitter.targetMappings,
    };
  }, [emitter, nodeId]);

  const bridgedWebSocketListener = useMemo<
    ServiceWebSocketListener | undefined
  >(() => {
    if (!listener) return undefined;
    return {
      id: listener.id,
      name: listener.name || "",
      description: listener.description,
      engine: data?.engine === "ws" ? "ws" : "socket.io",
      listenerMode: listener.listenerMode,
      namespace: listener.namespace,
      rooms: listener.rooms,
      ackEnabled: listener.ackEnabled,
      payloadSchema: listener.payloadSchema,
      ackSchema: listener.ackSchema,
      websocketNodeId: nodeId,
      websocketListenerId: listener.id,
    };
  }, [listener, data?.engine, nodeId]);

  if (!wsNode || !data || (!emitter && !listener)) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebSocket event not found on this node.
      </div>
    );
  }

  const updateData = (patch: Partial<typeof data>) => {
    updateNode(nodeId, { data: { ...data, ...patch } });
  };

  if (isListener && listener) {
    const rooms = listener.rooms || [];
    const listenerModes = isClientListener
      ? CLIENT_LISTENER_MODES
      : SERVER_LISTENER_MODES;
    const availableEmitters = isClientListener ? emitters : clientEmitters;
    const selectedSourceEmitter = listener.sourceEmitterId
      ? availableEmitters.find((e) => e.id === listener.sourceEmitterId)
      : undefined;

    const patchListener = (patch: Partial<WebSocketListenerItem>) => {
      if (isClientListener) {
        updateData({
          clientListeners: clientListeners.map((l) =>
            l.id === listener.id ? { ...l, ...patch } : l,
          ),
        });
        return;
      }
      updateData({
        listeners: listeners.map((l) =>
          l.id === listener.id ? { ...l, ...patch } : l,
        ),
      });
    };

    const handleSelectSourceEmitter = (val: string) => {
      if (val === "__custom__") {
        patchListener({ sourceEmitterId: undefined });
        return;
      }
      const em = availableEmitters.find((e) => e.id === val);
      if (!em) return;

      const resolvedName =
        em.name?.trim() ||
        em.eventNames?.[0]?.trim() ||
        (em.action === "join" || em.action === "socketsJoin"
          ? "room.join"
          : em.action === "leave" || em.action === "socketsLeave"
            ? "room.leave"
            : listener.name);

      const nextPatch: Partial<WebSocketListenerItem> = {
        sourceEmitterId: em.id,
        name: resolvedName,
        ...(em.namespace ? { namespace: em.namespace } : {}),
        ...(em.rooms && em.rooms.length > 0 ? { rooms: [...em.rooms] } : {}),
        ...(em.payloadSchema
          ? { payloadSchema: structuredClone(em.payloadSchema) }
          : {}),
        ...(em.action === "emitWithAck" || em.deliveryOptions?.ack?.enabled
          ? {
              ackEnabled: true,
              ...(em.ackSchema
                ? { ackSchema: structuredClone(em.ackSchema) }
                : {}),
            }
          : {}),
      };

      patchListener(nextPatch);
    };

    const handleDelete = () => {
      if (isClientListener) {
        updateData({
          clientListeners: clientListeners.filter((l) => l.id !== listener.id),
        });
      } else {
        updateData({ listeners: listeners.filter((l) => l.id !== listener.id) });
      }
      setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
    };

    return (
      <div className="space-y-5 pb-10">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={
                isClientListener
                  ? "p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-400"
                  : "p-2.5 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-400"
              }
            >
              <Radio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold flex items-center gap-2">
                {editingTitleName !== null ? (
                  <LocalInput
                    value={editingTitleName}
                    debounceMs={0}
                    autoFocus
                    className="h-7 text-sm font-mono w-48"
                    onChange={(e) => setEditingTitleName(e.target.value)}
                    onBlur={() => {
                      const trimmed = formatWebSocketEventName(editingTitleName);
                      if (trimmed && trimmed !== listener.name) {
                        patchListener({ name: trimmed });
                      }
                      setEditingTitleName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const trimmed = formatWebSocketEventName(
                          e.currentTarget.value,
                        );
                        if (trimmed && trimmed !== listener.name) {
                          patchListener({ name: trimmed });
                        }
                        setEditingTitleName(null);
                      } else if (e.key === "Escape") {
                        setEditingTitleName(null);
                      }
                    }}
                  />
                ) : (
                  <span
                    className="font-mono truncate cursor-text hover:underline"
                    title="Click to rename"
                    onClick={() => setEditingTitleName(listener.name || "")}
                  >
                    {listener.name || "message"}
                  </span>
                )}
                <Badge
                  variant="outline"
                  className={
                    isClientListener
                      ? "text-[10px] font-mono border-teal-500/40 text-teal-400"
                      : "text-[10px] font-mono border-violet-500/40 text-violet-400"
                  }
                >
                  {isClientListener ? "CLIENT CONSUMER" : "SERVER CONSUMER"}
                </Badge>
              </h2>
              <p className="text-xs text-muted-foreground">
                {isClientListener
                  ? "Reusable socket.io-client consumer contract on "
                  : "Reusable server-side socket.on consumer contract on "}
                <strong className="text-foreground">
                  {data.label || "WebSocket"}
                </strong>
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDelete}
            className="text-muted-foreground hover:text-destructive gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">
            {isClientListener
              ? "Source Server Emitter (optional)"
              : "Source Client Emitter (optional)"}
          </Label>
          <Select
            value={selectedSourceEmitter?.id || "__custom__"}
            onValueChange={handleSelectSourceEmitter}
          >
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue placeholder="Select an emitter or enter custom event..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__custom__" className="text-xs">
                Custom / Manual Event
              </SelectItem>
              {availableEmitters.map((em) => {
                const displayName =
                  em.name?.trim() ||
                  em.eventNames?.[0]?.trim() ||
                  em.action ||
                  "message";
                const roomsHint =
                  em.rooms && em.rooms.length > 0
                    ? ` @${em.rooms.join(", ")}`
                    : "";
                return (
                  <SelectItem
                    key={em.id}
                    value={em.id}
                    className="text-xs font-mono"
                  >
                    {displayName} ({em.action || "emit"}){roomsHint}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <p className="text-[11px] text-muted-foreground">
            {availableEmitters.length === 0
              ? isClientListener
                ? "No Server Emitters configured on this node yet."
                : "No Client Emitters configured on this node yet."
              : "Selecting an emitter syncs its event name, rooms, and payload schema."}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Event Name</Label>
            <LocalInput
              value={listener.name || ""}
              onChange={(e) => patchListener({ name: e.target.value })}
              onBlur={(e) => {
                const formatted = formatWebSocketEventName(e.target.value);
                if (formatted !== (listener.name || "")) {
                  patchListener({ name: formatted });
                }
              }}
              placeholder="e.g. typing.start"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Listener Mode</Label>
            <Select
              value={listener.listenerMode || "on"}
              onValueChange={(
                val: NonNullable<WebSocketListenerItem["listenerMode"]>,
              ) => patchListener({ listenerMode: val })}
            >
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {listenerModes.map((m) => (
                  <SelectItem
                    key={m.value}
                    value={m.value}
                    className="text-xs font-mono"
                  >
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Namespace</Label>
            <LocalInput
              value={listener.namespace || ""}
              onChange={(e) =>
                patchListener({ namespace: e.target.value || undefined })
              }
              placeholder="/ (root)"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="flex items-center justify-between pt-5 px-2">
            <Label className="text-xs">Acknowledgement Reply</Label>
            <Switch
              checked={Boolean(listener.ackEnabled)}
              onCheckedChange={(checked) =>
                patchListener({ ackEnabled: checked ? true : undefined })
              }
            />
          </div>
        </div>

        {/* Rooms */}
        <div className="space-y-1.5">
          <Label className="text-xs">Default Rooms</Label>
          <div className="flex flex-wrap gap-1">
            {rooms.map((rm) => (
              <span
                key={rm}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 text-[11px] font-mono"
              >
                @{rm}
                <button
                  type="button"
                  onClick={() =>
                    patchListener({ rooms: rooms.filter((r) => r !== rm) })
                  }
                  className="hover:text-destructive cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="Add room name..."
              className="h-7 text-xs font-mono"
              onKeyDown={(e) => {
                if (e.key === "Enter" && newRoom.trim()) {
                  patchListener({ rooms: [...rooms, newRoom.trim()] });
                  setNewRoom("");
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!newRoom.trim()}
              onClick={() => {
                if (!newRoom.trim()) return;
                patchListener({ rooms: [...rooms, newRoom.trim()] });
                setNewRoom("");
              }}
              className="h-7 px-2"
            >
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Description</Label>
          <Textarea
            value={listener.description || ""}
            onChange={(e) => patchListener({ description: e.target.value })}
            rows={2}
            className="text-xs"
            placeholder="Describe this inbound WebSocket event..."
          />
        </div>

        <SchemaEditor
          title="Expected Payload Schema"
          schema={listener.payloadSchema}
          onChange={(payloadSchema) => patchListener({ payloadSchema })}
        />

        {listener.ackEnabled && (
          <SchemaEditor
            title="Acknowledgement Reply Schema"
            schema={listener.ackSchema}
            onChange={(ackSchema) => patchListener({ ackSchema })}
          />
        )}

        <div className="space-y-2 pt-2 border-t border-border/50">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Label className="text-xs font-semibold">
                On Event Handling (Pipeline Steps)
              </Label>
              <p className="text-[11px] text-muted-foreground">
                Handle incoming payload: transform data, join/leave rooms, call DB/services, or emit events.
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
            onChange={(pipelineSteps) => patchListener({ pipelineSteps })}
            webSocketListener={bridgedWebSocketListener}
            allNodes={nodes}
            allEdges={edges}
            serviceNodeId={data.hostServiceNodeId}
            droppableId={`ws-listener-steps-${listener.id}`}
          />
        </div>
      </div>
    );
  }

  // Emitter Config
  const em = emitter!;
  const stepDraft = bridgedStep!;
  const currentSio = stepDraft.clientDeliverySocketIo || {};
  const currentAction = currentSio.action || em.action || "emit";
  const eventsList =
    currentSio.eventNames !== undefined
      ? currentSio.eventNames
      : currentSio.eventName
        ? [currentSio.eventName]
        : em.name
          ? [em.name]
          : [];

  const patchEmitter = (patch: Partial<WebSocketEmitterItem>) => {
    if (isClientEmitter) {
      updateData({
        clientEmitters: clientEmitters.map((e) =>
          e.id === em.id ? { ...e, ...patch } : e,
        ),
      });
      return;
    }
    updateData({
      emitters: emitters.map((e) => (e.id === em.id ? { ...e, ...patch } : e)),
    });
  };

  const handleDeleteEmitter = () => {
    if (isClientEmitter) {
      updateData({
        clientEmitters: clientEmitters.filter((e) => e.id !== em.id),
      });
    } else {
      updateData({ emitters: emitters.filter((e) => e.id !== em.id) });
    }
    setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
  };

  const handleWebSocketStepUpdate = (patch: Partial<PipelineStepDraft>) => {
    const nextPatch: Partial<WebSocketEmitterItem> = {};

    if ("clientDeliveryTargetMappings" in patch) {
      nextPatch.targetMappings = patch.clientDeliveryTargetMappings;
    }

    if ("clientDeliverySocketIo" in patch && patch.clientDeliverySocketIo) {
      const sio = patch.clientDeliverySocketIo;
      const nonEmptyEvents = (
        sio.eventNames !== undefined
          ? sio.eventNames
          : sio.eventName
            ? [sio.eventName]
            : []
      )
        .map((e) => e.trim())
        .filter((e) => e.length > 0);
      const primaryName =
        nonEmptyEvents[0] || patch.clientDeliveryEventName?.trim() || "";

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
      nextPatch.name = primaryName;
      nextPatch.eventNames = sio.eventNames;
      nextPatch.action = sio.action;
      nextPatch.namespace = sio.namespace;
      nextPatch.rooms = sio.rooms;
      nextPatch.exceptRooms = sio.exceptRooms;
      nextPatch.deliveryOptions =
        Object.keys(deliveryOptions).length > 0 ? deliveryOptions : undefined;
    }

    patchEmitter(nextPatch);
  };

  const nonEmptyEventNames = eventsList
    .map((ev) => ev.trim())
    .filter((ev) => ev.length > 0);
  const primaryEventName = nonEmptyEventNames[0] || em.name || "message";
  const emitterEventExpr =
    nonEmptyEventNames.length > 1
      ? JSON.stringify(nonEmptyEventNames)
      : JSON.stringify(primaryEventName);
  const emitterSignature = `${currentAction}(${emitterEventExpr}${configuredInputFields.length > 0
    ? `, { ${configuredInputFields
      .map((f) => `${f.name}${f.required ? "" : "?"}: ${f.type}`)
      .join(", ")} }`
    : ""
    })`;

  const showAckSchema =
    currentAction === "emitWithAck" ||
    Boolean(currentSio.ack?.enabled) ||
    Object.values(currentSio.eventDeliveryOptions || {}).some((o) =>
      Boolean(o.ack?.enabled),
    ) ||
    Object.values(currentSio.roomDeliveryOptions || {}).some((o) =>
      Boolean(o.ack?.enabled),
    );

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col gap-2.5 pb-4 border-b border-border/50">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
              <Radio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold flex items-center gap-2">
                {editingTitleName !== null ? (
                  <LocalInput
                    value={editingTitleName}
                    debounceMs={0}
                    autoFocus
                    className="h-7 text-sm font-mono w-48"
                    onChange={(e) => setEditingTitleName(e.target.value)}
                    onBlur={() => {
                      const trimmed = formatWebSocketEventName(editingTitleName);
                      if (trimmed) {
                        const nextEvents = [trimmed, ...nonEmptyEventNames.slice(1)];
                        patchEmitter({
                          name: trimmed,
                          eventNames: nextEvents,
                          ...(em.socketIo
                            ? {
                                socketIo: {
                                  ...em.socketIo,
                                  eventName: trimmed,
                                  eventNames: nextEvents,
                                },
                              }
                            : {}),
                        });
                      }
                      setEditingTitleName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        const trimmed = formatWebSocketEventName(
                          e.currentTarget.value,
                        );
                        if (trimmed) {
                          const nextEvents = [trimmed, ...nonEmptyEventNames.slice(1)];
                          patchEmitter({
                            name: trimmed,
                            eventNames: nextEvents,
                            ...(em.socketIo
                              ? {
                                  socketIo: {
                                    ...em.socketIo,
                                    eventName: trimmed,
                                    eventNames: nextEvents,
                                  },
                                }
                              : {}),
                          });
                        }
                        setEditingTitleName(null);
                      } else if (e.key === "Escape") {
                        setEditingTitleName(null);
                      }
                    }}
                  />
                ) : (
                  <span
                    className="font-mono truncate cursor-text hover:underline"
                    title="Click to rename"
                    onClick={() => setEditingTitleName(em.name || primaryEventName || "")}
                  >
                    {primaryEventName}
                  </span>
                )}
                <Badge
                  variant="outline"
                  className={
                    isClientEmitter
                      ? "text-[10px] font-mono border-sky-500/40 text-sky-400"
                      : "text-[10px] font-mono"
                  }
                >
                  {isClientEmitter ? "CLIENT EMITTER" : "SERVER EMITTER"}
                </Badge>
              </h2>
              <p className="text-xs text-muted-foreground">
                {isClientEmitter
                  ? "Reusable client-to-server emitter contract on "
                  : "Reusable outbound event contract on "}
                <strong className="text-foreground">
                  {data.label || "WebSocket"}
                </strong>
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDeleteEmitter}
            className="text-muted-foreground hover:text-destructive gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </Button>
        </div>

        <div className="px-2.5 py-1.5 rounded-md bg-muted/40 border border-border/50 font-mono text-[11px] text-cyan-600 dark:text-cyan-400 truncate flex items-center gap-1.5">
          <Braces className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{emitterSignature}</span>
        </div>
      </div>

      {/* Input Section (Above — configured input fields available for mapping below) */}
      <div className="space-y-2">
        <SchemaEditor
          title={`Input Fields (${configuredInputFields.length})`}
          schema={em.payloadSchema}
          onChange={(payloadSchema) => patchEmitter({ payloadSchema })}
        />
        <p className="text-[11px] text-muted-foreground px-1">
          Configure input fields for this emitter. Below, map events, rooms,
          exclusions, and payloads from{" "}
          <strong className="text-foreground">Configured Input Fields</strong> (
          <code className="font-mono">input.&lt;field&gt;</code>) or enter{" "}
          <strong className="text-foreground">Inline</strong> values.
        </p>
      </div>

      {/* Full Socket.IO v4 Operation, Events, Rooms, Payloads, Flags & Ack, Preview */}
      <PushToClientWebSocketSection
        step={stepDraft}
        nodes={nodes}
        edges={edges}
        availableSources={emitterAvailableSources}
        serviceNodeId={data.hostServiceNodeId}
        onUpdate={handleWebSocketStepUpdate}
      />

      {/* Per-Event & Room Client Mappings */}
      {!isClientEmitter && getActionMeta(currentAction).needsEventName && (
        <PushToClientEventRoomMappings
          step={stepDraft}
          nodes={nodes}
          edges={edges}
          serviceNodeId={data.hostServiceNodeId}
          onUpdate={handleWebSocketStepUpdate}
        />
      )}

      <div className="space-y-1.5">
        <Label className="text-xs">Description</Label>
        <Textarea
          value={em.description || ""}
          onChange={(e) => patchEmitter({ description: e.target.value })}
          rows={2}
          className="text-xs"
          placeholder="Describe when this event is emitted..."
        />
      </div>

      {showAckSchema && (
        <SchemaEditor
          title="Expected Ack Response Schema"
          schema={em.ackSchema}
          onChange={(ackSchema) => patchEmitter({ ackSchema })}
        />
      )}
    </div>
  );
};
