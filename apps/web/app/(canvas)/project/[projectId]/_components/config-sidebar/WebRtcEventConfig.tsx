"use client";

import React, { useMemo, useState } from "react";
import { Plus, Trash2, Video } from "lucide-react";
import {
  WebRtcEmitterItem,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import { WEBRTC_CHANNEL_KINDS } from "@workspace/canvas/constants";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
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
import { SchemaEditor } from "../backend-nodes/architecture-nodes/Editors";
import { LocalInput } from "../backend-nodes/architecture-nodes/common/LocalInput";
import { PipelineStepEditor } from "./PipelineStepEditor";
import {
  buildWebRtcSourceEmitterPatch,
  getGroupedWebRtcListenerModes,
  getWebRtcClientListenerModeMeta,
  getWebRtcServerListenerModeMeta,
} from "./webRtcListenerModes";
import { PipelineStepDraft } from "./pipeline-step-editor/types";

export interface WebRtcEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

/**
 * Configuration sidebar for WebRtcNode channels, emitters, and listeners
 * (`rtcEmitters`, `rtcListeners`, `rtcClientEmitters`, `rtcClientListeners`).
 */
export const WebRtcEventConfig: React.FC<WebRtcEventConfigProps> = ({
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

  const rtcNode = nodes.find((n) => n.id === nodeId);
  const data = rtcNode?.data;

  const resolvedSection: "emitter" | "listener" | "clientEmitter" | "clientListener" =
    sectionId === "emitter" ||
    sectionId === "listener" ||
    sectionId === "clientEmitter" ||
    sectionId === "clientListener"
      ? sectionId
      : data?.rtcEmitters?.some((e) => e.id === id)
        ? "emitter"
        : data?.rtcListeners?.some((l) => l.id === id)
          ? "listener"
          : data?.rtcClientEmitters?.some((e) => e.id === id)
            ? "clientEmitter"
            : "clientListener";

  const isEmitter =
    resolvedSection === "emitter" || resolvedSection === "clientEmitter";
  const isClient =
    resolvedSection === "clientEmitter" || resolvedSection === "clientListener";

  const emitters = (isClient ? data?.rtcClientEmitters : data?.rtcEmitters) || [];
  const listeners = (isClient ? data?.rtcClientListeners : data?.rtcListeners) || [];
  const counterpartyEmitters =
    (isClient ? data?.rtcEmitters : data?.rtcClientEmitters) || [];

  const emitterItem = isEmitter
    ? emitters.find((e) => e.id === id)
    : undefined;
  const listenerItem = !isEmitter
    ? listeners.find((l) => l.id === id)
    : undefined;

  const groupedModes = useMemo(
    () => getGroupedWebRtcListenerModes(isClient ? "client" : "server"),
    [isClient],
  );

  if (!rtcNode || !data || (!emitterItem && !listenerItem)) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebRTC contract item not found on this node.
      </div>
    );
  }

  const patchEmitter = (patch: Partial<WebRtcEmitterItem>) => {
    const key = isClient ? "rtcClientEmitters" : "rtcEmitters";
    updateNode(nodeId, {
      data: {
        ...data,
        [key]: emitters.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      },
    });
  };

  const patchListener = (patch: Partial<WebRtcListenerItem>) => {
    const key = isClient ? "rtcClientListeners" : "rtcListeners";
    updateNode(nodeId, {
      data: {
        ...data,
        [key]: listeners.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      },
    });
  };

  const handleDelete = () => {
    if (resolvedSection === "emitter") {
      updateNode(nodeId, {
        data: {
          ...data,
          rtcEmitters: (data.rtcEmitters || []).filter((x) => x.id !== id),
        },
      });
    } else if (resolvedSection === "clientEmitter") {
      updateNode(nodeId, {
        data: {
          ...data,
          rtcClientEmitters: (data.rtcClientEmitters || []).filter(
            (x) => x.id !== id,
          ),
        },
      });
    } else if (resolvedSection === "listener") {
      updateNode(nodeId, {
        data: {
          ...data,
          rtcListeners: (data.rtcListeners || []).filter((x) => x.id !== id),
        },
      });
    } else {
      updateNode(nodeId, {
        data: {
          ...data,
          rtcClientListeners: (data.rtcClientListeners || []).filter(
            (x) => x.id !== id,
          ),
        },
      });
    }
    setActiveConfigItem({
      type: "webrtc",
      id: nodeId,
      nodeId,
      sectionId: "contracts",
    });
  };

  const currentItem = (emitterItem || listenerItem)!;
  const rooms = currentItem.rooms || [];

  const handleAddRoom = () => {
    const trimmed = newRoom.trim();
    if (!trimmed || rooms.includes(trimmed)) {
      setNewRoom("");
      return;
    }
    if (isEmitter) {
      patchEmitter({ rooms: [...rooms, trimmed] });
    } else {
      patchListener({ rooms: [...rooms, trimmed] });
    }
    setNewRoom("");
  };

  const modeMeta = !isEmitter
    ? isClient
      ? getWebRtcClientListenerModeMeta(listenerItem?.listenerMode)
      : getWebRtcServerListenerModeMeta(listenerItem?.listenerMode)
    : undefined;

  return (
    <div className="space-y-5 pb-10">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-border/60">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/20 text-teal-500 shrink-0">
            <Video className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <LocalInput
              value={currentItem.name || ""}
              onChange={(e) => {
                const next = e.target.value;
                if (isEmitter) patchEmitter({ name: next });
                else patchListener({ name: next });
              }}
              placeholder="Channel / event name..."
              className="h-7 text-sm font-mono font-semibold"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge variant="outline" className="text-[10px] font-mono">
                {resolvedSection === "emitter"
                  ? "SERVER CHANNEL"
                  : resolvedSection === "clientEmitter"
                    ? "PEER EMITTER"
                    : resolvedSection === "listener"
                      ? "SERVER CONSUMER"
                      : "PEER CONSUMER"}
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                on <strong className="text-foreground">{data.label || "WebRTC"}</strong>
              </span>
            </div>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleDelete}
          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
          title="Delete contract"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Emitter Configuration */}
      {isEmitter && emitterItem && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Channel Kind</Label>
              <Select
                value={emitterItem.channelKind || "data_channel"}
                onValueChange={(val: (typeof WEBRTC_CHANNEL_KINDS)[number]) =>
                  patchEmitter({ channelKind: val })
                }
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="data_channel" className="text-xs">
                    RTCDataChannel
                  </SelectItem>
                  <SelectItem value="media_track" className="text-xs">
                    MediaStreamTrack
                  </SelectItem>
                  <SelectItem value="signaling" className="text-xs">
                    Signaling Relay
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">DataChannel Label</Label>
              <Input
                value={emitterItem.dataChannelLabel || ""}
                onChange={(e) =>
                  patchEmitter({ dataChannelLabel: e.target.value || undefined })
                }
                placeholder="data-channel"
                className="text-xs font-mono"
              />
            </div>
          </div>

          {emitterItem.channelKind !== "media_track" && (
            <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/20 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-xs">Ordered Delivery</Label>
                  <p className="text-[10.5px] text-muted-foreground">
                    Disable for low-latency unreliable game/cursor frames
                  </p>
                </div>
                <Switch
                  checked={emitterItem.ordered !== false}
                  onCheckedChange={(checked) =>
                    patchEmitter({ ordered: checked })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10.5px]">maxRetransmits</Label>
                  <Input
                    type="number"
                    min={0}
                    value={emitterItem.maxRetransmits ?? ""}
                    onChange={(e) =>
                      patchEmitter({
                        maxRetransmits: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                        ...(e.target.value ? { maxPacketLifeTime: undefined } : {}),
                      })
                    }
                    placeholder="reliable"
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10.5px]">maxPacketLifeTime (ms)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={emitterItem.maxPacketLifeTime ?? ""}
                    onChange={(e) =>
                      patchEmitter({
                        maxPacketLifeTime: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                        ...(e.target.value ? { maxRetransmits: undefined } : {}),
                      })
                    }
                    placeholder="unlimited"
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10.5px]">Protocol</Label>
                  <Input
                    value={emitterItem.protocol || ""}
                    onChange={(e) =>
                      patchEmitter({ protocol: e.target.value || undefined })
                    }
                    placeholder="json"
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10.5px]">Binary Type</Label>
                  <Select
                    value={emitterItem.binaryType || "arraybuffer"}
                    onValueChange={(val: "blob" | "arraybuffer") =>
                      patchEmitter({ binaryType: val })
                    }
                  >
                    <SelectTrigger className="h-7 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="arraybuffer" className="text-xs">
                        arraybuffer
                      </SelectItem>
                      <SelectItem value="blob" className="text-xs">
                        blob
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <div>
                  <Label className="text-xs">Negotiated</Label>
                  <p className="text-[10.5px] text-muted-foreground">
                    Manually negotiated channel with explicit ID
                  </p>
                </div>
                <Switch
                  checked={Boolean(emitterItem.negotiated)}
                  onCheckedChange={(checked) =>
                    patchEmitter({
                      negotiated: checked,
                      ...(checked ? {} : { channelId: undefined }),
                    })
                  }
                />
              </div>
              {emitterItem.negotiated && (
                <div className="space-y-1">
                  <Label className="text-[10.5px]">Channel ID (0–65534)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={65534}
                    value={emitterItem.channelId ?? ""}
                    onChange={(e) =>
                      patchEmitter({
                        channelId: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    placeholder="0"
                    className="h-7 text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          <SchemaEditor
            title="Payload Schema"
            schema={emitterItem.payloadSchema}
            onChange={(payloadSchema) => patchEmitter({ payloadSchema })}
          />
        </div>
      )}

      {/* Listener Configuration */}
      {!isEmitter && listenerItem && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Listener Mode</Label>
            <Select
              value={listenerItem.listenerMode || "message"}
              onValueChange={(val: NonNullable<WebRtcListenerItem["listenerMode"]>) => {
                const nextMeta = isClient
                  ? getWebRtcClientListenerModeMeta(val)
                  : getWebRtcServerListenerModeMeta(val);
                patchListener({
                  listenerMode: val,
                  ...(nextMeta.builtInEvent
                    ? { eventName: nextMeta.builtInEvent, sourceEmitterId: undefined }
                    : {}),
                });
              }}
            >
              <SelectTrigger className="text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groupedModes.map((grp) => (
                  <SelectGroup key={grp.group}>
                    <SelectLabel className="text-[10px]">
                      {grp.label}
                    </SelectLabel>
                    {grp.modes.map((m) => (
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
            {modeMeta && (
              <p className="text-[10.5px] text-muted-foreground">
                {modeMeta.description}
              </p>
            )}
          </div>

          {modeMeta?.needsEventName && !modeMeta.builtInEvent && (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <Label className="text-xs">Event Name</Label>
                <Input
                  value={listenerItem.eventName ?? listenerItem.name ?? ""}
                  onChange={(e) =>
                    patchListener({ eventName: e.target.value })
                  }
                  placeholder="e.g. chat.message"
                  className="text-xs font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Source Channel</Label>
                <Select
                  value={listenerItem.sourceEmitterId || "__custom__"}
                  onValueChange={(val) => {
                    if (val === "__custom__") {
                      patchListener({ sourceEmitterId: undefined });
                      return;
                    }
                    const em = counterpartyEmitters.find((x) => x.id === val);
                    if (!em) return;
                    patchListener(
                      buildWebRtcSourceEmitterPatch(
                        em,
                        listenerItem.eventName,
                        listenerItem.name,
                      ),
                    );
                  }}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Custom / Any" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__custom__" className="text-xs">
                      Custom Event
                    </SelectItem>
                    {counterpartyEmitters.map((em) => (
                      <SelectItem key={em.id} value={em.id} className="text-xs">
                        {em.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {isClient &&
            (listenerItem.channelKind === "data_channel" ||
              listenerItem.listenerMode === "message" ||
              listenerItem.listenerMode === "datachannel") && (
              <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/20 p-3">
                <Label className="text-xs font-medium">
                  DataChannel Consumer Options
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">DataChannel Label</Label>
                    <Input
                      value={listenerItem.dataChannelLabel || ""}
                      onChange={(e) =>
                        patchListener({
                          dataChannelLabel: e.target.value || undefined,
                        })
                      }
                      placeholder="data-channel"
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Protocol</Label>
                    <Input
                      value={listenerItem.protocol || ""}
                      onChange={(e) =>
                        patchListener({ protocol: e.target.value || undefined })
                      }
                      placeholder="json"
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Binary Type</Label>
                    <Select
                      value={listenerItem.binaryType || "arraybuffer"}
                      onValueChange={(val: "blob" | "arraybuffer") =>
                        patchListener({ binaryType: val })
                      }
                    >
                      <SelectTrigger className="h-7 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="arraybuffer" className="text-xs">
                          arraybuffer
                        </SelectItem>
                        <SelectItem value="blob" className="text-xs">
                          blob
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between pt-4">
                    <Label className="text-xs">Negotiated</Label>
                    <Switch
                      checked={Boolean(listenerItem.negotiated)}
                      onCheckedChange={(checked) =>
                        patchListener({
                          negotiated: checked,
                          ...(checked ? {} : { channelId: undefined }),
                        })
                      }
                    />
                  </div>
                </div>
                {listenerItem.negotiated && (
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Channel ID (0–65534)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={65534}
                      value={listenerItem.channelId ?? ""}
                      onChange={(e) =>
                        patchListener({
                          channelId: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      placeholder="0"
                      className="h-7 text-xs font-mono"
                    />
                  </div>
                )}
              </div>
            )}

          <SchemaEditor
            title="Expected Payload Schema"
            schema={listenerItem.payloadSchema}
            onChange={(payloadSchema) => patchListener({ payloadSchema })}
          />

          <div className="space-y-2 pt-2 border-t border-border/60">
            <Label className="text-xs font-semibold">
              Handler Pipeline Steps
            </Label>
            <PipelineStepEditor
              steps={(listenerItem.pipelineSteps || []) as PipelineStepDraft[]}
              allNodes={nodes}
              allEdges={edges}
              serviceNodeId={data.hostServiceNodeId}
              canvasTargetNodeId={nodeId}
              onChange={(pipelineSteps) =>
                patchListener({
                  pipelineSteps: pipelineSteps as WebRtcListenerItem["pipelineSteps"],
                })
              }
            />
          </div>
        </div>
      )}

      {/* Rooms / Channels */}
      <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
        <Label className="text-xs font-medium">Scoped Rooms</Label>
        <div className="flex flex-wrap gap-1.5">
          {rooms.map((rm) => (
            <span
              key={rm}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-500/15 text-teal-500 border border-teal-500/30 text-[11px] font-mono"
            >
              @{rm}
              <button
                type="button"
                onClick={() => {
                  const next = rooms.filter((x) => x !== rm);
                  if (isEmitter) {
                    patchEmitter({ rooms: next.length > 0 ? next : undefined });
                  } else {
                    patchListener({ rooms: next.length > 0 ? next : undefined });
                  }
                }}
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
            placeholder="e.g. room:${roomId}"
            className="h-7 text-xs font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddRoom();
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!newRoom.trim()}
            onClick={handleAddRoom}
            className="h-7 px-2.5 text-xs shrink-0 gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </Button>
        </div>
      </div>

      {/* Description */}
      <div className="space-y-1.5">
        <Label className="text-xs">Description</Label>
        <Textarea
          value={currentItem.description || ""}
          onChange={(e) => {
            const val = e.target.value || undefined;
            if (isEmitter) patchEmitter({ description: val });
            else patchListener({ description: val });
          }}
          placeholder="Optional contract description..."
          rows={2}
          className="text-xs"
        />
      </div>
    </div>
  );
};
