"use client";

import React, { useState } from "react";
import { Plus, Radio, Trash2 } from "lucide-react";
import {
  SocketIoAction,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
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
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { SchemaEditor } from "../backend-nodes/graph-nodes/Editors";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";

export interface WebSocketEventConfigProps {
  id: string;
  nodeId: string;
  sectionId?: string;
}

const EMITTER_ACTIONS: Array<{ value: SocketIoAction; label: string }> = [
  { value: "emit", label: "emit(event, data)" },
  { value: "emitWithAck", label: "emitWithAck(event, data)" },
  { value: "broadcast", label: "socket.broadcast.emit()" },
  { value: "send", label: 'send(data) ["message"]' },
  { value: "serverSideEmit", label: "io.serverSideEmit()" },
];

const LISTENER_MODES: Array<{
  value: NonNullable<WebSocketListenerItem["listenerMode"]>;
  label: string;
}> = [
  { value: "on", label: "socket.on(event)" },
  { value: "once", label: "socket.once(event)" },
  { value: "onAny", label: "socket.onAny(*)" },
  { value: "prependAny", label: "socket.prependAny(*)" },
];

export const WebSocketEventConfig: React.FC<WebSocketEventConfigProps> = ({
  id,
  nodeId,
  sectionId,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const [newRoom, setNewRoom] = useState("");
  const [newExceptRoom, setNewExceptRoom] = useState("");

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const emitters: WebSocketEmitterItem[] = data?.emitters || [];
  const listeners: WebSocketListenerItem[] = data?.listeners || [];

  const emitter = emitters.find((e) => e.id === id);
  const listener = listeners.find((l) => l.id === id);
  const isListener = sectionId === "listener" || (!emitter && Boolean(listener));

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
    const patchListener = (patch: Partial<WebSocketListenerItem>) => {
      updateData({
        listeners: listeners.map((l) =>
          l.id === listener.id ? { ...l, ...patch } : l,
        ),
      });
    };

    const handleDelete = () => {
      updateData({ listeners: listeners.filter((l) => l.id !== listener.id) });
      setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
    };

    return (
      <div className="space-y-5 pb-10">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2.5 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-400">
              <Radio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <span className="font-mono truncate">
                  {listener.name || "message"}
                </span>
                <Badge variant="outline" className="text-[10px] font-mono">
                  LISTENER
                </Badge>
              </h2>
              <p className="text-xs text-muted-foreground">
                Reusable inbound event on{" "}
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

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Event Name</Label>
            <LocalInput
              value={listener.name || ""}
              onChange={(e) => patchListener({ name: e.target.value })}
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
                {LISTENER_MODES.map((m) => (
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
      </div>
    );
  }

  // Emitter Config
  const em = emitter!;
  const rooms = em.rooms || [];
  const exceptRooms = em.exceptRooms || [];

  const patchEmitter = (patch: Partial<WebSocketEmitterItem>) => {
    updateData({
      emitters: emitters.map((e) => (e.id === em.id ? { ...e, ...patch } : e)),
    });
  };

  const handleDeleteEmitter = () => {
    updateData({ emitters: emitters.filter((e) => e.id !== em.id) });
    setActiveConfigItem({ type: "websocket", id: nodeId, nodeId });
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
            <Radio className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <span className="font-mono truncate">{em.name || "message"}</span>
              <Badge variant="outline" className="text-[10px] font-mono">
                EMITTER
              </Badge>
            </h2>
            <p className="text-xs text-muted-foreground">
              Reusable outbound event contract on{" "}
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

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Event Name</Label>
          <LocalInput
            value={em.name || ""}
            onChange={(e) => patchEmitter({ name: e.target.value })}
            placeholder="e.g. chat.message"
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Default Operation</Label>
          <Select
            value={em.action || "emit"}
            onValueChange={(val: SocketIoAction) =>
              patchEmitter({ action: val })
            }
          >
            <SelectTrigger className="h-8 text-xs font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EMITTER_ACTIONS.map((a) => (
                <SelectItem
                  key={a.value}
                  value={a.value}
                  className="text-xs font-mono"
                >
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Namespace</Label>
          <LocalInput
            value={em.namespace || ""}
            onChange={(e) =>
              patchEmitter({ namespace: e.target.value || undefined })
            }
            placeholder="/ (root)"
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Ack Timeout (ms)</Label>
          <LocalInput
            type="number"
            value={em.deliveryOptions?.timeoutMs ?? ""}
            onChange={(e) =>
              patchEmitter({
                deliveryOptions: {
                  ...(em.deliveryOptions || {}),
                  timeoutMs: e.target.value ? Number(e.target.value) : undefined,
                },
              })
            }
            placeholder="5000"
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>

      {/* Default Rooms */}
      <div className="space-y-1.5">
        <Label className="text-xs">Default Target Rooms</Label>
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
                  patchEmitter({ rooms: rooms.filter((r) => r !== rm) })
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
            placeholder="e.g. room:${params.id} or global"
            className="h-7 text-xs font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newRoom.trim()) {
                patchEmitter({ rooms: [...rooms, newRoom.trim()] });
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
              patchEmitter({ rooms: [...rooms, newRoom.trim()] });
              setNewRoom("");
            }}
            className="h-7 px-2"
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Default Excluded Rooms */}
      <div className="space-y-1.5">
        <Label className="text-xs">Default Excluded Rooms (.except)</Label>
        <div className="flex flex-wrap gap-1">
          {exceptRooms.map((ex) => (
            <span
              key={ex}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 text-[11px] font-mono"
            >
              !{ex}
              <button
                type="button"
                onClick={() =>
                  patchEmitter({
                    exceptRooms: exceptRooms.filter((r) => r !== ex),
                  })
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
            value={newExceptRoom}
            onChange={(e) => setNewExceptRoom(e.target.value)}
            placeholder="e.g. muted"
            className="h-7 text-xs font-mono"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newExceptRoom.trim()) {
                patchEmitter({
                  exceptRooms: [...exceptRooms, newExceptRoom.trim()],
                });
                setNewExceptRoom("");
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!newExceptRoom.trim()}
            onClick={() => {
              if (!newExceptRoom.trim()) return;
              patchEmitter({
                exceptRooms: [...exceptRooms, newExceptRoom.trim()],
              });
              setNewExceptRoom("");
            }}
            className="h-7 px-2"
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Delivery Flags */}
      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg border border-border/50 bg-muted/20">
        <div className="flex items-center justify-between gap-1.5">
          <Label className="text-[11px]">volatile</Label>
          <Switch
            checked={Boolean(em.deliveryOptions?.volatile)}
            onCheckedChange={(checked) =>
              patchEmitter({
                deliveryOptions: {
                  ...(em.deliveryOptions || {}),
                  volatile: checked ? true : undefined,
                },
              })
            }
          />
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <Label className="text-[11px]">localOnly</Label>
          <Switch
            checked={Boolean(em.deliveryOptions?.localOnly)}
            onCheckedChange={(checked) =>
              patchEmitter({
                deliveryOptions: {
                  ...(em.deliveryOptions || {}),
                  localOnly: checked ? true : undefined,
                },
              })
            }
          />
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <Label className="text-[11px]">noCompress</Label>
          <Switch
            checked={em.deliveryOptions?.compress === false}
            onCheckedChange={(checked) =>
              patchEmitter({
                deliveryOptions: {
                  ...(em.deliveryOptions || {}),
                  compress: checked ? false : undefined,
                },
              })
            }
          />
        </div>
      </div>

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

      <SchemaEditor
        title="Payload Schema (Mapped by connected endpoints)"
        schema={em.payloadSchema}
        onChange={(payloadSchema) => patchEmitter({ payloadSchema })}
      />

      {em.action === "emitWithAck" && (
        <SchemaEditor
          title="Expected Ack Response Schema"
          schema={em.ackSchema}
          onChange={(ackSchema) => patchEmitter({ ackSchema })}
        />
      )}
    </div>
  );
};
