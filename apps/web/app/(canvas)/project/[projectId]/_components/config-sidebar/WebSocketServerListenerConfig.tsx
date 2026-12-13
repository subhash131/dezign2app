"use client";

import React, { useMemo } from "react";
import {
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { SchemaEditor } from "../backend-nodes/graph-nodes/Editors";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { cleanupWebSocketListenerCanvasEffects } from "./pipeline-step-editor/pipelineStepCanvasCleanup";
import { StepCombobox } from "./pipeline-step-editor/StepCombobox";
import { buildNamespaceComboboxOptions } from "./pipeline-step-editor/push-to-client/websocket";
import {
  DedicatedWebSocketEventConfigProps,
  ListenerDefaultRoomsSection,
  WebSocketEventConfigHeader,
  WebSocketListenerPipelineSection,
  buildBridgedWebSocketListener,
  buildInputSources,
  buildSourceEmitterListenerPatch,
  formatServerListenerSignature,
  getConfiguredInputFields,
  getGroupedServerListenerModes,
  getServerListenerModeMeta,
} from "./webSocketEventConfigShared";

/**
 * Dedicated configuration sidebar for Server WebSocket Listeners / Consumers (`socket.io`, `data.listeners`).
 */
export const WebSocketServerListenerConfig: React.FC<
  DedicatedWebSocketEventConfigProps
> = ({ id, nodeId }) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const clientEmitters: WebSocketEmitterItem[] = data?.clientEmitters || [];
  const listeners: WebSocketListenerItem[] = data?.listeners || [];
  const listener = listeners.find((l) => l.id === id);

  const listenerInputFields = useMemo(
    () => getConfiguredInputFields(listener?.payloadSchema),
    [listener?.payloadSchema],
  );

  const listenerAvailableSources = useMemo(
    () => buildInputSources(listenerInputFields),
    [listenerInputFields],
  );

  const bridgedWebSocketListener = useMemo(
    () =>
      listener
        ? buildBridgedWebSocketListener(listener, nodeId, data?.engine, "server")
        : undefined,
    [listener, data?.engine, nodeId],
  );

  const engine = data?.engine === "ws" ? "ws" : "socket.io";
  const groupedServerListenerModes = useMemo(
    () => getGroupedServerListenerModes(engine),
    [engine],
  );

  if (!wsNode || !data || !listener) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Server WebSocket listener not found on this node.
      </div>
    );
  }

  const modeMeta = getServerListenerModeMeta(listener.listenerMode, engine);
  const isServerInstanceTarget =
    modeMeta.target === "io_server" || modeMeta.target === "wss";
  const isCatchAllMode =
    modeMeta.value === "onAny" ||
    modeMeta.value === "prependAny" ||
    modeMeta.value === "offAny";
  const isRemoveMode =
    modeMeta.value === "removeAllListeners" ||
    modeMeta.value === "off" ||
    modeMeta.value === "offAny";
  const canAck =
    engine !== "ws" &&
    !isServerInstanceTarget &&
    modeMeta.needsEventName &&
    modeMeta.value !== "off";
  const showSourceEmitter =
    !isServerInstanceTarget && modeMeta.needsEventName && modeMeta.value !== "off";
  const listenerSignature = formatServerListenerSignature(
    listener,
    listenerInputFields,
    engine,
  );

  const selectedSourceEmitter = listener.sourceEmitterId
    ? clientEmitters.find((e) => e.id === listener.sourceEmitterId)
    : undefined;

  const patchListener = (patch: Partial<WebSocketListenerItem>) => {
    updateNode(nodeId, {
      data: {
        ...data,
        listeners: listeners.map((l) =>
          l.id === listener.id ? { ...l, ...patch } : l,
        ),
      },
    });
  };

  const handleListenerModeChange = (
    val: NonNullable<WebSocketListenerItem["listenerMode"]>,
  ) => {
    const nextMeta = getServerListenerModeMeta(val, engine);
    const nextPatch: Partial<WebSocketListenerItem> = { listenerMode: val };

    if (nextMeta.builtInEvent) {
      nextPatch.eventName = nextMeta.builtInEvent;
      nextPatch.sourceEmitterId = undefined;
    } else if (
      modeMeta.builtInEvent &&
      listener.eventName?.trim() === modeMeta.builtInEvent
    ) {
      nextPatch.eventName = "";
    }

    if (
      engine === "ws" ||
      nextMeta.target === "io_server" ||
      nextMeta.target === "wss" ||
      !nextMeta.needsEventName ||
      val === "off"
    ) {
      nextPatch.ackEnabled = undefined;
    }

    patchListener(nextPatch);
  };

  const handleSelectSourceEmitter = (val: string) => {
    if (val === "__custom__") {
      patchListener({ sourceEmitterId: undefined });
      return;
    }
    const em = clientEmitters.find((e) => e.id === val);
    if (!em) return;
    patchListener(
      buildSourceEmitterListenerPatch(em, listener.eventName, listener.name),
    );
  };

  const handleDelete = () => {
    updateNode(nodeId, {
      data: {
        ...data,
        listeners: listeners.filter((l) => l.id !== listener.id),
      },
    });
    cleanupWebSocketListenerCanvasEffects({
      wsNodeId: nodeId,
      listener,
      isClientListener: false,
      hostServiceNodeId: data.hostServiceNodeId,
    });
    setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
  };

  return (
    <div className="space-y-5 pb-10">
      <WebSocketEventConfigHeader
        iconClassName="bg-violet-500/10 border-violet-500/20 text-violet-400"
        displayName={listener.name || "Untitled Consumer"}
        initialName={listener.name || ""}
        onRename={(trimmed) => {
          if (trimmed !== listener.name) {
            patchListener({ name: trimmed });
          }
        }}
        badges={
          <>
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-violet-500/40 text-violet-400"
            >
              SERVER CONSUMER
            </Badge>
            {isServerInstanceTarget && (
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-purple-500/40 text-purple-400"
              >
                {modeMeta.target === "wss" ? "wss" : "io"}
              </Badge>
            )}
          </>
        }
        subtitle={
          <>
            {modeMeta.target === "wss"
              ? "WebSocketServer (wss) lifecycle listener on "
              : modeMeta.target === "io_server"
                ? "Socket.IO Server (io) lifecycle listener on "
                : `Reusable server-side ${engine === "ws" ? "ws" : "socket.io"} consumer contract on `}
            <strong className="text-foreground">
              {data.label || "WebSocket"}
            </strong>
          </>
        }
        signature={listenerSignature}
        signatureClassName="text-violet-600 dark:text-violet-400"
        onDelete={handleDelete}
      />

      <div className="space-y-1.5">
        <Textarea
          value={listener.description || ""}
          onChange={(e) => patchListener({ description: e.target.value })}
          rows={2}
          className="text-xs"
          placeholder="Describe this inbound WebSocket event..."
        />
      </div>

      {showSourceEmitter && (
        <div className="space-y-1.5">
          <Label className="text-xs">Source Client Emitter (optional)</Label>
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
              {clientEmitters.map((em) => {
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
            {clientEmitters.length === 0
              ? "No Client Emitters configured on this node yet."
              : "Selecting an emitter syncs its event name, rooms, and payload schema."}
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Event Name</Label>
            <LocalInput
              value={
                modeMeta.builtInEvent
                  ? modeMeta.builtInEvent
                  : isCatchAllMode
                    ? "*"
                    : (listener.eventName ?? "")
              }
              disabled={Boolean(modeMeta.builtInEvent) || isCatchAllMode}
              onChange={(e) => patchListener({ eventName: e.target.value })}
              onBlur={(e) => {
                if (modeMeta.builtInEvent || isCatchAllMode) return;
                const trimmed = e.target.value.trim();
                if (trimmed !== (listener.eventName || "")) {
                  patchListener({ eventName: trimmed });
                }
              }}
              placeholder={
                modeMeta.value === "removeAllListeners"
                  ? "Optional event (blank = all)"
                  : "e.g. typing.start"
              }
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Listener Mode</Label>
            <Select
              value={listener.listenerMode || "on"}
              onValueChange={handleListenerModeChange}
            >
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groupedServerListenerModes.map((group) => (
                  <SelectGroup key={group.group}>
                    <SelectLabel className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1">
                      {group.label}
                    </SelectLabel>
                    {group.items.map((m) => (
                      <SelectItem
                        key={m.value}
                        value={m.value}
                        className="text-xs font-mono"
                      >
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          {engine !== "ws" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Namespace</Label>
              <StepCombobox
                value={listener.namespace || "/"}
                onValueChange={(val) =>
                  patchListener({
                    namespace: !val || val === "/" ? undefined : val,
                  })
                }
                options={buildNamespaceComboboxOptions(
                  data.serverConfig?.namespaces,
                  listener.namespace,
                )}
                placeholder="/ (root)"
                showClear={Boolean(listener.namespace && listener.namespace !== "/")}
                emptyText="No namespaces configured on this WebSocket node"
              />
            </div>
          )}
          {canAck ? (
            <div className="flex items-center justify-between pt-5 px-2">
              <Label className="text-xs">Acknowledgement Reply</Label>
              <Switch
                checked={Boolean(listener.ackEnabled)}
                onCheckedChange={(checked) =>
                  patchListener({ ackEnabled: checked ? true : undefined })
                }
              />
            </div>
          ) : (
            <div className="flex items-center pt-5 px-1 text-[11px] text-muted-foreground">
              {modeMeta.target === "wss"
                ? "WebSocketServer event on wss"
                : modeMeta.target === "io_server"
                  ? "Server event on io"
                  : modeMeta.builtInEvent
                    ? `Built-in ${engine === "ws" ? "ws" : "socket"} lifecycle event`
                    : isRemoveMode
                      ? "Removes registered listener(s)"
                      : engine === "ws"
                        ? "ws JSON message listener"
                        : "Catch-all socket listener"}
            </div>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground px-0.5">
          {modeMeta.description}
        </p>
      </div>

      <div className="space-y-1.5">
        <SchemaEditor
          title={`Expected Payload Schema (${listenerInputFields.length})`}
          schema={listener.payloadSchema}
          onChange={(payloadSchema) => patchListener({ payloadSchema })}
        />
        <p className="text-[11px] text-muted-foreground px-1">
          Define inbound payload fields here. You can map them to{" "}
          <strong className="text-foreground">Default Rooms</strong> below (
          <code className="font-mono">input.&lt;field&gt;</code>) or use them
          inside Pipeline Steps.
        </p>
      </div>

      <ListenerDefaultRoomsSection
        listener={listener}
        description="Optional room scope/guard for this server listener, mapped from payload fields or static names."
        availableSources={listenerAvailableSources}
        serviceNodeId={data.hostServiceNodeId}
        onPatchListener={patchListener}
      />

      {canAck && listener.ackEnabled && (
        <SchemaEditor
          title="Acknowledgement Reply Schema"
          schema={listener.ackSchema}
          onChange={(ackSchema) => patchListener({ ackSchema })}
        />
      )}

      <WebSocketListenerPipelineSection
        listener={listener}
        bridgedWebSocketListener={bridgedWebSocketListener}
        allNodes={nodes}
        allEdges={edges}
        serviceNodeId={data.hostServiceNodeId}
        nodeId={nodeId}
        canvasTargetHandle={`ws-listen-in-${listener.id}`}
        canvasSourceHandle={`ws-listen-out-${listener.id}`}
        onChange={(pipelineSteps) => patchListener({ pipelineSteps })}
      />
    </div>
  );
};
