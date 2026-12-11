"use client";

import React, { useMemo, useState } from "react";
import { Check, Code2, Copy, Info, Plus, Radio, ShieldBan, Trash2 } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  SocketIoAction,
  SocketIoScope,
  SocketIoStepConfig,
} from "@workspace/canvas/types";
import { AvailableSource, PipelineStepDraft, StepBinding } from "../types";
import { LocalInput } from "../../../backend-nodes/graph-nodes/common/LocalInput";
import { stepSourceToAccessor } from "../langgraph-invoke/utils";
import { sanitizeEventName } from "../pushToClientUtils";
import { ProtocolBindingRow, accessorOrInlineToStepSource } from "./ProtocolBindingField";
import {
  DEFAULT_SOCKET_IO_CONFIG,
  SOCKET_IO_ACTION_OPTIONS,
  SOCKET_IO_PRESETS,
  SocketIoFlagsAndAckSection,
  SocketIoServerSection,
  SocketIoClientSection,
  formatSocketIoPreview,
  getActionMeta,
} from "./websocket";

export interface PushToClientWebSocketSectionProps {
  step: PipelineStepDraft;
  availableSources: AvailableSource[];
  serviceNodeId?: string;
  onUpdate: (patch: Partial<PipelineStepDraft>) => void;
}

/**
 * Full Socket.IO v4 delivery, room, server, client, and acknowledgement configuration section.
 */
export const PushToClientWebSocketSection: React.FC<PushToClientWebSocketSectionProps> = ({
  step,
  availableSources,
  serviceNodeId,
  onUpdate,
}) => {
  const [exceptRoomInput, setExceptRoomInput] = useState("");
  const [copiedPreview, setCopiedPreview] = useState(false);

  const config: SocketIoStepConfig = useMemo(
    () => ({
      ...DEFAULT_SOCKET_IO_CONFIG,
      ...(step.clientDeliverySocketIo || {}),
    }),
    [step.clientDeliverySocketIo],
  );

  const [eventsMode, setEventsMode] = useState<"list" | "bulk">(() =>
    config.eventNamesSource !== undefined ? "bulk" : "list",
  );
  const [roomsMode, setRoomsMode] = useState<"list" | "bulk">(() =>
    config.roomsSource !== undefined ? "bulk" : "list",
  );

  const effectiveEventsMode = config.eventNamesSource !== undefined ? "bulk" : eventsMode;
  const effectiveRoomsMode = config.roomsSource !== undefined ? "bulk" : roomsMode;

  const actionMeta = useMemo(() => getActionMeta(config.action), [config.action]);

  const eventsList: string[] = useMemo(() => {
    if (config.eventNames !== undefined) return config.eventNames;
    if (config.eventName) return [config.eventName];
    return [];
  }, [config.eventNames, config.eventName]);

  const roomsList: string[] = useMemo(() => config.rooms ?? [], [config.rooms]);
  const exceptRooms = config.exceptRooms || [];

  const updateSocketIo = (patch: Partial<SocketIoStepConfig>) => {
    const next: SocketIoStepConfig = { ...config, ...patch };
    const nonEmptyEvents = (
      next.eventNames !== undefined
        ? next.eventNames
        : next.eventName
          ? [next.eventName]
          : []
    ).filter((e) => e.trim().length > 0);
    const nonEmptyRooms = (next.rooms || []).filter((r) => r.trim().length > 0);

    const cleaned: SocketIoStepConfig = {
      ...next,
      eventName: nonEmptyEvents[0],
      eventNames: next.eventNames,
      rooms: next.rooms,
    };

    onUpdate({
      clientDeliverySocketIo: cleaned,
      clientDeliveryEventName: nonEmptyEvents[0],
      clientDeliveryRoom: nonEmptyRooms[0],
    });
  };

  const bindingToValue = (updated: StepBinding, sanitizeInlineEvent: boolean): string => {
    if (updated.source.kind === "inline") {
      const raw = String(updated.source.value ?? "");
      if (!sanitizeInlineEvent) return raw;
      return !raw ? "" : raw.includes("${") ? raw : sanitizeEventName(raw);
    }
    return stepSourceToAccessor(updated.source, availableSources) || "";
  };

  const handleAddEvent = () => {
    setEventsMode("list");
    updateSocketIo({
      eventNamesSource: undefined,
      eventNames: [...eventsList, ""],
    });
  };

  const handleUpdateEventAt = (idx: number, updated: StepBinding) => {
    const nextVal = bindingToValue(updated, true);
    const nextEvents = eventsList.map((ev, i) => (i === idx ? nextVal : ev));
    updateSocketIo({ eventNames: nextEvents });
  };

  const handleRemoveEventAt = (idx: number) => {
    const nextEvents = eventsList.filter((_, i) => i !== idx);
    updateSocketIo({ eventNames: nextEvents });
  };

  const handleEventsModeChange = (mode: "list" | "bulk") => {
    setEventsMode(mode);
    if (mode === "list") {
      updateSocketIo({ eventNamesSource: undefined });
    } else {
      updateSocketIo({ eventNamesSource: config.eventNamesSource ?? "" });
    }
  };

  const handleBulkEventsChange = (updated: StepBinding) => {
    const nextVal = bindingToValue(updated, false);
    updateSocketIo({ eventNamesSource: nextVal });
  };

  const handleAddRoom = () => {
    setRoomsMode("list");
    updateSocketIo({
      roomsSource: undefined,
      rooms: [...roomsList, ""],
    });
  };

  const handleUpdateRoomAt = (idx: number, updated: StepBinding) => {
    const nextVal = bindingToValue(updated, false);
    const nextRooms = roomsList.map((rm, i) => (i === idx ? nextVal : rm));
    updateSocketIo({ rooms: nextRooms });
  };

  const handleRemoveRoomAt = (idx: number) => {
    const nextRooms = roomsList.filter((_, i) => i !== idx);
    updateSocketIo({ rooms: nextRooms });
  };

  const handleRoomsModeChange = (mode: "list" | "bulk") => {
    setRoomsMode(mode);
    if (mode === "list") {
      updateSocketIo({ roomsSource: undefined });
    } else {
      updateSocketIo({ roomsSource: config.roomsSource ?? "" });
    }
  };

  const handleBulkRoomsChange = (updated: StepBinding) => {
    const nextVal = bindingToValue(updated, false);
    updateSocketIo({ roomsSource: nextVal });
  };

  const handleAddExceptRoom = () => {
    const trimmed = exceptRoomInput.trim();
    if (!trimmed) return;
    if (!exceptRooms.includes(trimmed)) {
      updateSocketIo({ exceptRooms: [...exceptRooms, trimmed] });
    }
    setExceptRoomInput("");
  };

  const handleRemoveExceptRoom = (idx: number) => {
    const next = exceptRooms.filter((_, i) => i !== idx);
    updateSocketIo({ exceptRooms: next.length > 0 ? next : undefined });
  };

  const previewCode = useMemo(
    () => formatSocketIoPreview(config, step.outputVariable || "payload"),
    [config, step.outputVariable],
  );

  const handleCopyPreview = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(previewCode);
      setCopiedPreview(true);
      setTimeout(() => setCopiedPreview(false), 1500);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Quick Presets Bar */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            <Radio className="w-3 h-3 text-emerald-400" />
            Socket.IO v4 Presets
          </span>
        </div>
        <div className="flex flex-wrap gap-1 nodrag">
          {SOCKET_IO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              onClick={() => {
                const applied = preset.apply(config);
                updateSocketIo(applied);
              }}
              className="px-2 py-0.5 rounded-md text-[10px] font-medium border border-border/60 bg-background/60 text-muted-foreground hover:text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Execution Scope & Socket.IO Action */}
      <div className="grid grid-cols-[125px_1fr] gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Target
            </span>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Explain Socket.IO targets"
                  title="When to use each target"
                  className="inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-foreground transition-colors cursor-pointer nodrag"
                >
                  <Info className="w-3 h-3" />
                </button>
              </PopoverTrigger>
              <PopoverContent side="right" align="start" className="w-72 p-3 gap-2 text-xs">
                <div className="font-semibold text-foreground text-[11px]">
                  When to use each Socket.IO target
                </div>
                <div>
                  <span className="font-mono font-semibold text-foreground">io (server instance)</span>
                  {" — "}Use outside connection handlers (HTTP endpoints, Kafka/event consumers, background jobs) to push to <strong>all clients</strong>, specific <strong>rooms</strong> (<code>io.to()</code>), or namespaces, and to manage sockets globally (<code>socketsJoin</code>, <code>fetchSockets</code>).
                </div>
                <div>
                  <span className="font-mono font-semibold text-foreground">socket (server)</span>
                  {" — "}Use inside a connection handler to act on <strong>one connected client</strong>: reply to just that client, broadcast to everyone <em>except</em> it (<code>socket.broadcast</code>), or call <code>join()</code> / <code>leave()</code> / <code>disconnect()</code>.
                </div>
                <div>
                  <span className="font-mono font-semibold text-foreground">socket (client)</span>
                  {" — "}Use in the client app (browser or Node) to <strong>send events to the server and listen for its events</strong> (<code>emit</code>, <code>on</code>/<code>once</code>). Handshake options like <code>auth</code>/<code>query</code> are set in <code>io(url, options)</code>, and reconnect events come from <code>socket.io.on(...)</code>.
                </div>
              </PopoverContent>
            </Popover>
          </div>
          <Select
            value={config.scope || "io"}
            onValueChange={(val: SocketIoScope) => updateSocketIo({ scope: val })}
          >
            <SelectTrigger className="h-7 text-xs font-mono bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="io" className="text-xs font-mono">
                io (Server)
              </SelectItem>
              <SelectItem value="socket" className="text-xs font-mono">
                socket (Server)
              </SelectItem>
              <SelectItem value="client" className="text-xs font-mono">
                socket (Client)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
            Socket.IO Operation
          </span>
          <Select
            value={config.action || "emit"}
            onValueChange={(val: SocketIoAction) => {
              const nextMeta = getActionMeta(val);
              updateSocketIo({
                action: val,
                ...(nextMeta.defaultScope ? { scope: nextMeta.defaultScope } : {}),
                ...(val === "emitWithAck"
                  ? {
                    ack: {
                      enabled: true,
                      mode: "emitWithAck",
                      resultVariable: config.ack?.resultVariable || "ackResponse",
                      receiverCallbackExpr: config.ack?.receiverCallbackExpr,
                    },
                  }
                  : {}),
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono bg-background nodrag">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SOCKET_IO_ACTION_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <span className="text-[9.5px] text-muted-foreground -mt-1">
        {actionMeta.description}
      </span>

      {/* Event Names (0 or multiple, or bulk array) */}
      {actionMeta.needsEventName && (
        <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40 nodrag">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Events ({effectiveEventsMode === "bulk" ? "Array" : eventsList.length})
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center bg-background/80 rounded-md p-0.5 border border-border/50 text-[9.5px]">
                {(["list", "bulk"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleEventsModeChange(m)}
                    className={cn(
                      "px-1.5 py-0.5 rounded font-medium cursor-pointer transition-colors",
                      effectiveEventsMode === m
                        ? "bg-primary/20 text-primary font-semibold"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m === "list" ? "List" : "Bulk Array"}
                  </button>
                ))}
              </div>
              {effectiveEventsMode === "list" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddEvent}
                  className="h-6 px-2 text-[10px] gap-1 shrink-0"
                  title="Add event"
                >
                  <Plus className="w-3 h-3" />
                  Event
                </Button>
              )}
            </div>
          </div>

          {effectiveEventsMode === "bulk" ? (
            <>
              <ProtocolBindingRow
                tag="events[]"
                valueTypeLabel="string[]"
                binding={{
                  argName: "events",
                  source: accessorOrInlineToStepSource(config.eventNamesSource, availableSources),
                }}
                availableSources={availableSources}
                serviceNodeId={serviceNodeId}
                placeholder="e.g. body.events or step1.eventNames"
                hasValue={Boolean(config.eventNamesSource)}
                resetTitle="Clear bulk events array"
                variant="primary"
                onChange={handleBulkEventsChange}
                onReset={() => updateSocketIo({ eventNamesSource: "" })}
              />
              <span className="text-[9px] text-muted-foreground/70">
                Directly map an array of event names (<code>string[]</code>) to emit to all matched clients.
              </span>
            </>
          ) : (
            <>
              {eventsList.length === 0 ? (
                <span className="text-[9.5px] text-muted-foreground/70 italic">
                  0 events configured (defaults to &quot;message&quot;). Click <strong>+ Event</strong> to add one or more events.
                </span>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {eventsList.map((ev, idx) => (
                    <ProtocolBindingRow
                      key={`event-row-${idx}`}
                      tag={eventsList.length > 1 ? `event #${idx + 1}` : "event"}
                      binding={{
                        argName: `event_${idx}`,
                        source: accessorOrInlineToStepSource(ev, availableSources),
                      }}
                      availableSources={availableSources}
                      serviceNodeId={serviceNodeId}
                      placeholder="e.g. chat.message or body.eventType"
                      hasValue={true}
                      resetTitle="Remove event"
                      variant="primary"
                      onChange={(updated) => handleUpdateEventAt(idx, updated)}
                      onReset={() => handleRemoveEventAt(idx)}
                    />
                  ))}
                </div>
              )}
              <span className="text-[9px] text-muted-foreground/70">
                Emit 0, 1, or multiple Socket.IO events with the same payload.
              </span>
            </>
          )}
        </div>
      )}

      {/* Namespace io.of("/ns") */}
      {config.scope === "io" && (
        <div className="flex flex-col gap-1 p-2 rounded-lg bg-background/50 border border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Namespace — <code>io.of(&quot;/ns&quot;)</code>
            </span>
            <span className="text-[9px] text-muted-foreground/60">Optional (defaults to &quot;/&quot;)</span>
          </div>
          <LocalInput
            value={config.namespace || ""}
            onChange={(e) => updateSocketIo({ namespace: e.target.value || undefined })}
            placeholder="/ (default root namespace) or /chat"
            className="h-7 text-xs font-mono bg-background/60"
          />
        </div>
      )}

      {/* Rooms (.to / .in) & Exclusions (.except) */}
      {(actionMeta.supportsRooms || actionMeta.supportsExcept) && (
        <div className="flex flex-col gap-2">
          {actionMeta.supportsRooms && (
            <div className="flex flex-col gap-2 p-2.5 rounded-lg bg-background/50 border border-border/40 nodrag">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                  {actionMeta.value === "join" || actionMeta.value === "socketsJoin"
                    ? `Rooms to Join (${effectiveRoomsMode === "bulk" ? "Array" : roomsList.length})`
                    : actionMeta.value === "leave" || actionMeta.value === "socketsLeave"
                      ? `Rooms to Leave (${effectiveRoomsMode === "bulk" ? "Array" : roomsList.length})`
                      : `Target Rooms (${effectiveRoomsMode === "bulk" ? "Array" : roomsList.length})`}
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center bg-background/80 rounded-md p-0.5 border border-border/50 text-[9.5px]">
                    {(["list", "bulk"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleRoomsModeChange(m)}
                        className={cn(
                          "px-1.5 py-0.5 rounded font-medium cursor-pointer transition-colors",
                          effectiveRoomsMode === m
                            ? "bg-sky-500/20 text-sky-400 font-semibold"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {m === "list" ? "List" : "Bulk Array"}
                      </button>
                    ))}
                  </div>
                  {effectiveRoomsMode === "list" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddRoom}
                      className="h-6 px-2 text-[10px] gap-1 shrink-0"
                      title="Add room"
                    >
                      <Plus className="w-3 h-3" />
                      Room
                    </Button>
                  )}
                </div>
              </div>

              {actionMeta.value !== "join" &&
                actionMeta.value !== "leave" &&
                actionMeta.value !== "socketsJoin" &&
                actionMeta.value !== "socketsLeave" && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-muted-foreground">Room Selector Method</span>
                    <div className="flex items-center gap-1 rounded border border-border/50 p-0.5 bg-background/60">
                      {(["to", "in"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => updateSocketIo({ roomMethod: m })}
                          className={cn(
                            "px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors",
                            (config.roomMethod || "to") === m
                              ? "bg-sky-500/20 text-sky-400 font-semibold"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          .{m}()
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {effectiveRoomsMode === "bulk" ? (
                <>
                  <ProtocolBindingRow
                    tag="rooms[]"
                    valueTypeLabel="string[]"
                    binding={{
                      argName: "rooms",
                      source: accessorOrInlineToStepSource(config.roomsSource, availableSources),
                    }}
                    availableSources={availableSources}
                    serviceNodeId={serviceNodeId}
                    placeholder="e.g. body.rooms or step1.roomIds"
                    hasValue={Boolean(config.roomsSource)}
                    resetTitle="Clear bulk rooms array"
                    variant="sky"
                    onChange={handleBulkRoomsChange}
                    onReset={() => updateSocketIo({ roomsSource: "" })}
                  />
                  <span className="text-[9px] text-muted-foreground/70">
                    Directly map an array of room names (<code>string[]</code>) from a request or step output.
                  </span>
                </>
              ) : (
                <>
                  {roomsList.length === 0 ? (
                    <span className="text-[9.5px] text-muted-foreground/70 italic">
                      0 rooms configured (broadcasts to all clients). Click <strong>+ Room</strong> to target specific rooms.
                    </span>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {roomsList.map((rm, idx) => (
                        <ProtocolBindingRow
                          key={`room-row-${idx}`}
                          tag={roomsList.length > 1 ? `room #${idx + 1}` : "room"}
                          binding={{
                            argName: `room_${idx}`,
                            source: accessorOrInlineToStepSource(rm, availableSources),
                          }}
                          availableSources={availableSources}
                          serviceNodeId={serviceNodeId}
                          placeholder="e.g. global or room:${params.id}"
                          hasValue={true}
                          resetTitle="Remove room"
                          variant="sky"
                          onChange={(updated) => handleUpdateRoomAt(idx, updated)}
                          onReset={() => handleRemoveRoomAt(idx)}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* Excluded Rooms (.except) */}
              {actionMeta.supportsExcept && (
                <div className="flex flex-col gap-1.5 pt-1.5 border-t border-border/40">
                  <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <ShieldBan className="w-3 h-3 text-rose-400" />
                    Exclude Rooms — <code>.except(room)</code>
                  </span>
                  {exceptRooms.map((ex, idx) => (
                    <div
                      key={`except-room-${ex}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs bg-background/60 px-2 py-1 rounded border border-rose-500/20 font-mono text-[10.5px]"
                    >
                      <span className="truncate text-rose-400">
                        .except({JSON.stringify(ex)})
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 text-muted-foreground hover:text-destructive"
                        onClick={() => handleRemoveExceptRoom(idx)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <LocalInput
                      value={exceptRoomInput}
                      onChange={(e) => setExceptRoomInput(e.target.value)}
                      placeholder="e.g. muted or user:${auth.userId}"
                      className="h-6 text-[10px] font-mono bg-background/60"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleAddExceptRoom();
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!exceptRoomInput.trim()}
                      onClick={handleAddExceptRoom}
                      className="h-6 px-2 text-[10px] gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      Except
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Close underlying connection flag for disconnect / disconnectSockets */}
      {actionMeta.supportsCloseFlag && (
        <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-background/50 border border-border/40">
          <div className="flex flex-col">
            <Label className="text-[11px] font-medium">Close Underlying Connection</Label>
            <span className="text-[9px] text-muted-foreground">
              Pass <code>true</code> to force-close the transport immediately
            </span>
          </div>
          <Switch
            checked={Boolean(config.closeConnection)}
            onCheckedChange={(checked) =>
              updateSocketIo({ closeConnection: checked ? true : undefined })
            }
          />
        </div>
      )}

      {/* Progressive Disclosure Accordions */}
      <SocketIoFlagsAndAckSection config={config} onUpdateConfig={updateSocketIo} />
      <SocketIoServerSection config={config} onUpdateConfig={updateSocketIo} />
      <SocketIoClientSection config={config} onUpdateConfig={updateSocketIo} />

      {/* Live Socket.IO v4 Call Preview */}
      <div className="flex flex-col gap-1 p-2 rounded-lg bg-muted/30 border border-border/60 nodrag">
        <div className="flex items-center justify-between">
          <span className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
            <Code2 className="w-3 h-3 text-primary" />
            Socket.IO Call Preview
          </span>
          <button
            type="button"
            onClick={handleCopyPreview}
            className="inline-flex items-center gap-1 text-[9.5px] text-muted-foreground hover:text-foreground cursor-pointer"
            title="Copy preview snippet"
          >
            {copiedPreview ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                Copy
              </>
            )}
          </button>
        </div>
        <pre className="text-[10.5px] font-mono text-foreground/90 whitespace-pre-wrap break-all leading-relaxed">
          {previewCode}
        </pre>
      </div>
    </div>
  );
};
