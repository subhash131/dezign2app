"use client";

import React, { useMemo } from "react";
import { Braces, Radio, Trash2 } from "lucide-react";
import {
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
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
import { PipelineStepEditor } from "./PipelineStepEditor";
import { PipelineStepDraft } from "./pipeline-step-editor/types";
import { cleanupWebSocketListenerCanvasEffects } from "./pipeline-step-editor/pipelineStepCanvasCleanup";
import { PushToClientWebSocketSection } from "./pipeline-step-editor/push-to-client";
import { StepCombobox } from "./pipeline-step-editor/StepCombobox";
import { buildNamespaceComboboxOptions } from "./pipeline-step-editor/push-to-client/websocket";
import {
  DedicatedWebSocketEventConfigProps,
  EditableEventTitle,
  ListenerDefaultRoomsSection,
  buildBridgedEmitterStep,
  buildBridgedWebSocketListener,
  buildEmitterPatchFromStepUpdate,
  buildInputSources,
  buildSourceEmitterListenerPatch,
  formatClientListenerSignature,
  formatEmitterSignature,
  getClientListenerModeMeta,
  getConfiguredInputFields,
  getGroupedClientListenerModes,
  hasAckEnabled,
} from "./webSocketEventConfigShared";

const GROUPED_CLIENT_LISTENER_MODES = getGroupedClientListenerModes();

/**
 * Dedicated configuration sidebar for Client WebSocket events:
 * - Client Emitters (`data.clientEmitters`, scope `"client"`)
 * - Client Consumers / Listeners (`data.clientListeners`)
 */
export const WebSocketClientEventConfig: React.FC<
  DedicatedWebSocketEventConfigProps
> = ({ id, nodeId, sectionId }) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const emitters: WebSocketEmitterItem[] = data?.emitters || [];
  const clientEmitters: WebSocketEmitterItem[] = data?.clientEmitters || [];
  const clientListeners: WebSocketListenerItem[] = data?.clientListeners || [];

  const emitter = clientEmitters.find((e) => e.id === id);
  const listener = clientListeners.find((l) => l.id === id);
  const isListener =
    sectionId === "clientListener" || (!emitter && Boolean(listener));

  const configuredInputFields = useMemo(
    () => getConfiguredInputFields(emitter?.payloadSchema),
    [emitter?.payloadSchema],
  );

  const listenerInputFields = useMemo(
    () => getConfiguredInputFields(listener?.payloadSchema),
    [listener?.payloadSchema],
  );

  const emitterAvailableSources = useMemo(
    () => buildInputSources(configuredInputFields),
    [configuredInputFields],
  );

  const listenerAvailableSources = useMemo(
    () => buildInputSources(listenerInputFields),
    [listenerInputFields],
  );

  const bridgedStep = useMemo<PipelineStepDraft | null>(() => {
    if (!emitter) return null;
    return buildBridgedEmitterStep(emitter, nodeId, "client");
  }, [emitter, nodeId]);

  const bridgedWebSocketListener = useMemo(
    () =>
      listener
        ? buildBridgedWebSocketListener(listener, nodeId, data?.engine)
        : undefined,
    [listener, data?.engine, nodeId],
  );

  if (!wsNode || !data || (!emitter && !listener)) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Client WebSocket event not found on this node.
      </div>
    );
  }

  const updateData = (patch: Partial<typeof data>) => {
    updateNode(nodeId, { data: { ...data, ...patch } });
  };

  if (isListener && listener) {
    const modeMeta = getClientListenerModeMeta(listener.listenerMode);
    const isIoTarget = modeMeta.target === "io";
    const isCatchAllMode =
      modeMeta.value === "onAny" ||
      modeMeta.value === "prependAny" ||
      modeMeta.value === "offAny";
    const isRemoveMode =
      modeMeta.value === "removeAllListeners" ||
      modeMeta.value === "ioRemoveAllListeners" ||
      modeMeta.value === "off" ||
      modeMeta.value === "ioOff" ||
      modeMeta.value === "offAny";
    const canAck =
      !isIoTarget &&
      modeMeta.needsEventName &&
      modeMeta.value !== "off";
    const showSourceEmitter =
      !isIoTarget &&
      modeMeta.needsEventName &&
      modeMeta.value !== "off";
    const listenerSignature = formatClientListenerSignature(
      listener,
      listenerInputFields,
    );

    const selectedSourceEmitter = listener.sourceEmitterId
      ? emitters.find((e) => e.id === listener.sourceEmitterId)
      : undefined;

    const patchListener = (patch: Partial<WebSocketListenerItem>) => {
      updateData({
        clientListeners: clientListeners.map((l) =>
          l.id === listener.id ? { ...l, ...patch } : l,
        ),
      });
    };

    const handleListenerModeChange = (
      val: NonNullable<WebSocketListenerItem["listenerMode"]>,
    ) => {
      const nextMeta = getClientListenerModeMeta(val);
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

      if (nextMeta.target === "io" || !nextMeta.needsEventName || val === "off") {
        nextPatch.ackEnabled = undefined;
      }

      patchListener(nextPatch);
    };

    const handleSelectSourceEmitter = (val: string) => {
      if (val === "__custom__") {
        patchListener({ sourceEmitterId: undefined });
        return;
      }
      const em = emitters.find((e) => e.id === val);
      if (!em) return;
      patchListener(
        buildSourceEmitterListenerPatch(em, listener.eventName, listener.name),
      );
    };

    const handleDelete = () => {
      updateData({
        clientListeners: clientListeners.filter((l) => l.id !== listener.id),
      });
      cleanupWebSocketListenerCanvasEffects({
        wsNodeId: nodeId,
        listener,
        isClientListener: true,
        hostServiceNodeId: data.hostServiceNodeId,
      });
      setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
    };

    return (
      <div className="space-y-5 pb-10">
        <div className="flex flex-col gap-2.5 pb-4 border-b border-border/50">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-400">
                <Radio className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <EditableEventTitle
                    displayName={listener.name || "Untitled Consumer"}
                    initialValue={listener.name || ""}
                    formatAsEventName={false}
                    onCommit={(trimmed) => {
                      if (trimmed !== listener.name) {
                        patchListener({ name: trimmed });
                      }
                    }}
                  />
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-teal-500/40 text-teal-400"
                  >
                    CLIENT CONSUMER
                  </Badge>
                  {isIoTarget && (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-mono border-purple-500/40 text-purple-400"
                    >
                      socket.io
                    </Badge>
                  )}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {isIoTarget
                    ? "Socket.IO Manager (socket.io) listener on "
                    : "Reusable socket.io-client consumer contract on "}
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

          <div className="px-2.5 py-1.5 rounded-md bg-muted/40 border border-border/50 font-mono text-[11px] text-teal-600 dark:text-teal-400 truncate flex items-center gap-1.5">
            <Braces className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{listenerSignature}</span>
          </div>
        </div>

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
            <Label className="text-xs">Source Server Emitter (optional)</Label>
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
                {emitters.map((em) => {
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
              {emitters.length === 0
                ? "No Server Emitters configured on this node yet."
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
                  modeMeta.value === "removeAllListeners" ||
                  modeMeta.value === "ioRemoveAllListeners"
                    ? "Optional event (blank = all)"
                    : isIoTarget
                      ? "e.g. reconnect_attempt"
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
                  {GROUPED_CLIENT_LISTENER_MODES.map((group) => (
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
                {isIoTarget
                  ? "Manager event on socket.io"
                  : modeMeta.builtInEvent
                    ? "Built-in socket lifecycle event"
                    : isRemoveMode
                      ? "Removes registered listener(s)"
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
          description="Auto-join rooms on connect using static names or dynamic payload/env bindings."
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
            onChange={(pipelineSteps) => patchListener({ pipelineSteps })}
            webSocketListener={bridgedWebSocketListener}
            allNodes={nodes}
            allEdges={edges}
            serviceNodeId={data.hostServiceNodeId}
            canvasTargetNodeId={nodeId}
            canvasTargetHandle={`ws-client-listen-in-${listener.id}`}
            canvasSourceHandle={`ws-client-listen-out-${listener.id}`}
            droppableId={`ws-listener-steps-${listener.id}`}
          />
        </div>
      </div>
    );
  }

  // Client Emitter Config
  const em = emitter!;
  const stepDraft = bridgedStep!;
  const currentSio = stepDraft.clientDeliverySocketIo || {};
  const currentAction = currentSio.action || em.action || "emit";
  const eventsList =
    currentSio.eventNames !== undefined
      ? currentSio.eventNames
      : currentSio.eventName
        ? [currentSio.eventName]
        : [];

  const patchEmitter = (patch: Partial<WebSocketEmitterItem>) => {
    updateData({
      clientEmitters: clientEmitters.map((e) =>
        e.id === em.id ? { ...e, ...patch } : e,
      ),
    });
  };

  const handleDeleteEmitter = () => {
    updateData({
      clientEmitters: clientEmitters.filter((e) => e.id !== em.id),
    });
    setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
  };

  const handleWebSocketStepUpdate = (patch: Partial<PipelineStepDraft>) => {
    patchEmitter(buildEmitterPatchFromStepUpdate(patch));
  };

  const nonEmptyEventNames = eventsList
    .map((ev) => ev.trim())
    .filter((ev) => ev.length > 0);
  const primaryEventName = nonEmptyEventNames[0] || em.name || "message";
  const emitterSignature = formatEmitterSignature(
    currentAction,
    eventsList,
    em.name,
    configuredInputFields,
  );
  const showAckSchema = hasAckEnabled(currentSio, currentAction);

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
                <EditableEventTitle
                  displayName={em.name || "Untitled Emitter"}
                  initialValue={em.name || ""}
                  formatAsEventName={false}
                  onCommit={(trimmed) => {
                    if (trimmed !== em.name) {
                      patchEmitter({ name: trimmed });
                    }
                  }}
                />
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono border-sky-500/40 text-sky-400"
                >
                  CLIENT EMITTER
                </Badge>
              </h2>
              <p className="text-xs text-muted-foreground">
                Reusable client-to-server emitter contract on{" "}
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

      <PushToClientWebSocketSection
        step={stepDraft}
        nodes={nodes}
        edges={edges}
        availableSources={emitterAvailableSources}
        serviceNodeId={data.hostServiceNodeId}
        onUpdate={handleWebSocketStepUpdate}
      />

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
