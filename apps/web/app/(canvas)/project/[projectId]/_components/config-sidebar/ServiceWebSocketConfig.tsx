"use client";

import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Lock,
  Plus,
  Radio,
  Server,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  resolveServerProtocolUrl,
  resolveServerTargets,
} from "@workspace/canvas";
import { ServiceWebSocketListener } from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { isEndpointPipelineUnconfigured } from "@/lib/utils/pipelineValidation";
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
import { cn } from "@workspace/ui/lib/utils";
import { SchemaEditor } from "../backend-nodes/graph-nodes/Editors";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { PipelineStepEditor, type PipelineStepDraft } from "./PipelineStepEditor";
import {
  deleteRealtimeConnection,
  derivePageRealtimeConnections,
} from "./web-page-realtime-config";

export interface ServiceWebSocketConfigProps {
  id: string;
  nodeId: string;
}

const LISTENER_MODE_OPTIONS: Array<{
  value: NonNullable<ServiceWebSocketListener["listenerMode"]>;
  label: string;
  description: string;
}> = [
  { value: "on", label: "socket.on(event)", description: "Listen on every occurrence of this event" },
  { value: "once", label: "socket.once(event)", description: "Listen once and unsubscribe after first delivery" },
  { value: "onAny", label: "socket.onAny(*)", description: "Catch-all listener for any incoming event" },
  { value: "prependAny", label: "socket.prependAny(*)", description: "Run before other listeners on any event" },
  { value: "connect", label: "connect", description: "Run when server client connects to upstream WS" },
  { value: "disconnect", label: "disconnect", description: "Run when upstream WS connection closes" },
  { value: "connect_error", label: "connect_error", description: "Handle connection / handshake errors" },
  { value: "reconnect", label: "reconnect", description: "Run after automatic reconnection succeeds" },
];

export const ServiceWebSocketConfig: React.FC<ServiceWebSocketConfigProps> = ({
  id,
  nodeId,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const serviceNode = nodes.find((n) => n.id === nodeId);
  const data = serviceNode?.data;
  const serviceLabel = data?.label || "Service";
  const storedListeners: ServiceWebSocketListener[] = data?.webSocketListeners || [];

  const [pipelineExpanded, setPipelineExpanded] = useState(true);
  const [handshakeExpanded, setHandshakeExpanded] = useState(false);
  const [schemaTab, setSchemaTab] = useState<"payload" | "ack">("payload");
  const [newRoom, setNewRoom] = useState("");
  const [authKey, setAuthKey] = useState("");
  const [authVal, setAuthVal] = useState("");
  const [queryKey, setQueryKey] = useState("");
  const [queryVal, setQueryVal] = useState("");

  // Check if this ID is derived from an upstream service's push_to_client / langgraph_invoke step
  const derivedConn = useMemo(
    () =>
      derivePageRealtimeConnections({
        nodeId,
        nodes,
        edges,
        events,
        endpoints,
        dedupeEmbeddedServiceItems: true,
      }).find((c) => c.id === id && c.sourceServiceNodeId !== nodeId),
    [id, nodeId, nodes, edges, events, endpoints],
  );

  const stored = useMemo(
    () => storedListeners.find((l) => l.id === id),
    [storedListeners, id],
  );

  const listener: ServiceWebSocketListener | undefined = useMemo(() => {
    if (derivedConn) {
      return {
        ...stored,
        id: derivedConn.id,
        name: stored?.name || derivedConn.eventName || derivedConn.sourceItemName || "message",
        engine: stored?.engine || "socket.io",
        listenerMode: stored?.listenerMode || "on",
        sourceServiceNodeId: derivedConn.sourceServiceNodeId,
        sourceServiceLabel: derivedConn.sourceServiceLabel,
        sourceItemId: derivedConn.sourceEventId,
        sourceItemName: derivedConn.sourceItemName,
        sourceItemType: derivedConn.sourceItemType,
        rooms: stored?.rooms?.length
          ? stored.rooms
          : derivedConn.room
            ? [derivedConn.room]
            : undefined,
        description: stored?.description || derivedConn.description,
      };
    }
    return stored;
  }, [derivedConn, stored]);

  const upstreamServers = useMemo(
    () => resolveServerTargets(nodes, nodeId),
    [nodes, nodeId],
  );

  const resolvedSourceNode = useMemo(
    () =>
      listener?.sourceServiceNodeId
        ? nodes.find((n) => n.id === listener.sourceServiceNodeId)
        : undefined,
    [nodes, listener?.sourceServiceNodeId],
  );

  const resolvedWsUrl = useMemo(() => {
    if (listener?.sourceUrl?.trim()) return listener.sourceUrl.trim();
    if (resolvedSourceNode) {
      return resolveServerProtocolUrl(resolvedSourceNode, "WEBSOCKET", {
        namespace: listener?.namespace,
      });
    }
    return undefined;
  }, [listener?.sourceUrl, listener?.namespace, resolvedSourceNode]);

  if (!serviceNode || !listener) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebSocket listener not found on this service.
      </div>
    );
  }

  const isDerived = Boolean(derivedConn);
  const linkedWsNode = listener.websocketNodeId
    ? nodes.find((n) => n.id === listener.websocketNodeId && n.type === "websocket")
    : undefined;
  const hasSource = Boolean(
    isDerived ||
      listener.websocketNodeId ||
      listener.sourceServiceNodeId ||
      listener.sourceUrl?.trim(),
  );
  const isPipelineRed = isEndpointPipelineUnconfigured(
    listener as unknown as Parameters<typeof isEndpointPipelineUnconfigured>[0],
    nodeId,
    nodes,
    edges,
  );

  const upsertListener = (patch: Partial<ServiceWebSocketListener>) => {
    const nextMerged: ServiceWebSocketListener = {
      ...listener,
      ...patch,
    };
    const exists = storedListeners.some((l) => l.id === listener.id);
    const nextList = exists
      ? storedListeners.map((l) => (l.id === listener.id ? nextMerged : l))
      : [...storedListeners, nextMerged];

    updateNode(nodeId, {
      data: {
        ...serviceNode.data,
        webSocketListeners: nextList,
      },
    });
  };

  const handleDelete = () => {
    const store = useBackendCanvasStore.getState();
    if (isDerived) {
      deleteRealtimeConnection({
        connId: listener.id,
        nodeId,
        store,
      });
    }
    const latestNode = store.nodes.find((n) => n.id === nodeId);
    const latestListeners: ServiceWebSocketListener[] =
      latestNode?.data?.webSocketListeners || storedListeners;
    if (latestListeners.some((l) => l.id === listener.id)) {
      store.updateNode(nodeId, {
        data: {
          ...(latestNode?.data || serviceNode.data),
          webSocketListeners: latestListeners.filter((l) => l.id !== listener.id),
        },
      });
    }
    store.edges
      .filter((e) => e.target === nodeId && e.targetHandle === `rtc-in-${listener.id}`)
      .forEach((e) => store.deleteEdge(e.id));

    setActiveConfigItem({
      type: "service",
      id: nodeId,
      nodeId,
    });
  };

  const roomsList = listener.rooms || [];
  const addRoom = () => {
    const trimmed = newRoom.trim();
    if (!trimmed) return;
    if (!roomsList.includes(trimmed)) {
      upsertListener({ rooms: [...roomsList, trimmed] });
    }
    setNewRoom("");
  };

  const addRecordEntry = (
    field: "authBindings" | "queryBindings",
    k: string,
    v: string,
    clear: () => void,
  ) => {
    const tk = k.trim();
    const tv = v.trim();
    if (!tk || !tv) return;
    upsertListener({
      [field]: { ...(listener[field] || {}), [tk]: tv },
    });
    clear();
  };

  const removeRecordEntry = (field: "authBindings" | "queryBindings", key: string) => {
    const next = { ...(listener[field] || {}) };
    delete next[key];
    upsertListener({ [field]: Object.keys(next).length > 0 ? next : undefined });
  };

  const handshakeEntryCount =
    Object.keys(listener.authBindings || {}).length +
    Object.keys(listener.queryBindings || {}).length +
    (listener.reconnect === false ? 1 : 0) +
    (listener.ackEnabled ? 1 : 0);

  return (
    <div className="flex flex-col gap-5 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={cn(
              "p-2.5 rounded-xl border shrink-0",
              hasSource
                ? "bg-cyan-500/10 text-cyan-500 border-cyan-500/20"
                : "bg-amber-500/10 text-amber-500 border-amber-500/25",
            )}
          >
            {hasSource ? <Radio size={18} /> : <AlertCircle size={18} />}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2 flex-wrap">
              <span className="font-mono truncate">{listener.name || "message"}</span>
              <Badge variant="outline" className="text-[10px] font-mono uppercase">
                {listener.engine === "ws" ? "WS" : "SOCKET.IO"}
              </Badge>
              {listener.listenerMode && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary text-muted-foreground">
                  {listener.listenerMode}
                </span>
              )}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Server WebSocket Listener on{" "}
              <span className="font-mono text-foreground font-medium">{serviceLabel}</span>
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-xs px-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1.5 shrink-0"
          onClick={handleDelete}
          title="Delete WebSocket listener"
        >
          <Trash2 size={13} />
          <span>Delete</span>
        </Button>
      </div>

      {/* Derived Upstream Push Banner or Missing Source Banner */}
      {isDerived ? (
        <div className="p-3.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-cyan-600 dark:text-cyan-400 font-medium">
              <Sparkles size={14} className="shrink-0" />
              <span>Upstream Server Push Listener</span>
            </div>
            {listener.sourceServiceNodeId && listener.sourceItemId && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 text-[11px] px-2 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 font-semibold"
                onClick={() =>
                  setActiveConfigItem({
                    type: listener.sourceItemType === "endpoint" ? "endpoint" : "event",
                    id: listener.sourceItemId!,
                    nodeId: listener.sourceServiceNodeId!,
                  })
                }
              >
                <ExternalLink size={11} /> Edit Emitter Step
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Receiving <code className="font-mono text-foreground">{listener.name}</code> emitted by{" "}
            <strong className="text-foreground">{listener.sourceServiceLabel || "Upstream Service"}</strong>
            {listener.sourceItemName ? (
              <>
                {" "}
                in <code className="font-mono">{listener.sourceItemName}</code>
              </>
            ) : null}
            .
          </p>
          {resolvedWsUrl && (
            <div className="text-[11px] font-mono text-cyan-500 bg-background/60 px-2 py-1 rounded border border-border/50 truncate">
              {resolvedWsUrl}
            </div>
          )}
        </div>
      ) : listener.websocketNodeId ? (
        <div className="p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/20 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-600 dark:text-cyan-400">
              <Radio size={13} /> Linked to WebSocket Node
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 text-[11px] px-2 text-cyan-600 dark:text-cyan-400 hover:bg-cyan-500/10 gap-1 font-semibold"
              onClick={() =>
                setActiveConfigItem({
                  type: "websocket",
                  id: listener.websocketNodeId!,
                  nodeId: listener.websocketNodeId!,
                })
              }
            >
              <ExternalLink size={11} /> Open WebSocket Node
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Listening for{" "}
            <code className="font-mono text-foreground">{listener.name}</code> via{" "}
            <strong className="text-foreground">
              {linkedWsNode?.data?.label || listener.sourceServiceLabel || "WebSocket Node"}
            </strong>
            .
          </p>
        </div>
      ) : !hasSource ? (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col gap-1 text-amber-600 dark:text-amber-400">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <AlertCircle size={14} className="shrink-0" />
            <span>Select Upstream WebSocket Source</span>
          </div>
          <p className="text-[11px] leading-relaxed">
            Choose an upstream canvas server or enter a WebSocket server URL below so{" "}
            <strong>{serviceLabel}</strong> knows where to connect and listen for events.
          </p>
        </div>
      ) : null}

      {/* Upstream Source & Listener Configuration */}
      <div className="p-3.5 rounded-xl border border-border/60 bg-card/60 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Server className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
          <span className="text-xs font-semibold text-foreground">
            Upstream Connection &amp; Listener
          </span>
        </div>

        {!isDerived && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">Upstream Server (Canvas)</Label>
              <Select
                value={listener.sourceServiceNodeId || "__custom__"}
                onValueChange={(val) =>
                  upsertListener({
                    sourceServiceNodeId: val === "__custom__" ? undefined : val,
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Select server or custom URL" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__custom__" className="text-xs">
                    Custom WebSocket URL
                  </SelectItem>
                  {upstreamServers.map((srv) => (
                    <SelectItem key={srv.id} value={srv.id} className="text-xs">
                      {srv.label} ({srv.typeLabel})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <Label className="text-[11px] text-muted-foreground">
                WebSocket URL {listener.sourceServiceNodeId ? "(Override)" : ""}
              </Label>
              <LocalInput
                value={listener.sourceUrl || ""}
                onChange={(e) => upsertListener({ sourceUrl: e.target.value || undefined })}
                placeholder={resolvedWsUrl || "wss://api.example.com/ws"}
                className="h-8 text-xs font-mono bg-background"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground">Emitted Event Name</Label>
            <LocalInput
              value={listener.name || ""}
              onChange={(e) => upsertListener({ name: e.target.value })}
              placeholder="e.g. order.created"
              className="h-8 text-xs font-mono bg-background"
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground">Client Engine</Label>
            <Select
              value={listener.engine || "socket.io"}
              onValueChange={(val: "ws" | "socket.io") => upsertListener({ engine: val })}
            >
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="socket.io" className="text-xs">
                  Socket.IO Client (io)
                </SelectItem>
                <SelectItem value="ws" className="text-xs">
                  Native WebSocket (ws)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground">Listener Mode</Label>
            <Select
              value={listener.listenerMode || "on"}
              onValueChange={(val: NonNullable<ServiceWebSocketListener["listenerMode"]>) =>
                upsertListener({ listenerMode: val })
              }
            >
              <SelectTrigger className="h-8 text-xs font-mono bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LISTENER_MODE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs font-mono">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground">Namespace</Label>
            <LocalInput
              value={listener.namespace || ""}
              onChange={(e) => upsertListener({ namespace: e.target.value || undefined })}
              placeholder="/"
              className="h-8 text-xs font-mono bg-background"
            />
          </div>
        </div>

        {/* Rooms / Channels to join on connect */}
        <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
          <Label className="text-[11px] text-muted-foreground">
            Rooms / Channels to Join on Connect
          </Label>
          {roomsList.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {roomsList.map((room) => (
                <span
                  key={room}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-400 border border-sky-500/30 text-[11px] font-mono"
                >
                  @{room}
                  <button
                    type="button"
                    onClick={() =>
                      upsertListener({
                        rooms: roomsList.filter((r) => r !== room),
                      })
                    }
                    className="hover:text-destructive cursor-pointer ml-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Input
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="e.g. billing-sync or private:orders"
              className="h-7 text-xs font-mono bg-background"
              onKeyDown={(e) => {
                if (e.key === "Enter") addRoom();
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs shrink-0"
              disabled={!newRoom.trim()}
              onClick={addRoom}
            >
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Label className="text-[11px] text-muted-foreground">Description</Label>
          <Textarea
            value={listener.description || ""}
            onChange={(e) => upsertListener({ description: e.target.value })}
            placeholder="Describe what this server does when it receives this WebSocket event..."
            rows={2}
            className="text-xs bg-background"
          />
        </div>
      </div>

      {/* Server-to-Server Handshake Auth, Query & Reconnect */}
      <div className="rounded-xl border border-border/60 bg-muted/20 overflow-hidden">
        <button
          type="button"
          onClick={() => setHandshakeExpanded((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 hover:bg-muted/30 transition-colors text-left"
        >
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <span>Handshake Auth, Reconnect &amp; Ack</span>
                {handshakeEntryCount > 0 && (
                  <span className="text-[9px] font-mono px-1.5 py-0.2 rounded-full bg-amber-500/15 text-amber-500">
                    {handshakeEntryCount}
                  </span>
                )}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Service token credentials, query params, auto-reconnect &amp; ack callback
              </p>
            </div>
          </div>
          {handshakeExpanded ? (
            <ChevronDown size={14} className="text-muted-foreground shrink-0" />
          ) : (
            <ChevronRight size={14} className="text-muted-foreground shrink-0" />
          )}
        </button>

        {handshakeExpanded && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-border/40 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Auto Reconnect</Label>
                <Switch
                  checked={listener.reconnect !== false}
                  onCheckedChange={(checked) =>
                    upsertListener({ reconnect: checked ? true : false })
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Send Ack Reply</Label>
                <Switch
                  checked={Boolean(listener.ackEnabled)}
                  onCheckedChange={(checked) =>
                    upsertListener({ ackEnabled: checked ? true : undefined })
                  }
                />
              </div>
            </div>

            {listener.reconnect !== false && (
              <div className="flex items-center justify-between gap-3">
                <Label className="text-[11px] text-muted-foreground">
                  Reconnect Interval (ms)
                </Label>
                <LocalInput
                  type="number"
                  value={listener.reconnectIntervalMs ?? ""}
                  onChange={(e) =>
                    upsertListener({
                      reconnectIntervalMs: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  placeholder="3000"
                  className="h-7 w-28 text-xs text-right font-mono bg-background"
                />
              </div>
            )}

            {/* Handshake Auth Bindings */}
            <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
              <Label className="text-[10.5px] text-muted-foreground font-mono">
                options.auth (e.g. token: process.env.SERVICE_WS_TOKEN)
              </Label>
              {Object.entries(listener.authBindings || {}).map(([k, v]) => (
                <div
                  key={`auth-${k}`}
                  className="flex items-center justify-between gap-2 text-xs bg-background/70 px-2 py-1 rounded border border-border/50 font-mono text-[11px]"
                >
                  <span className="truncate">
                    {k}: <span className="text-cyan-500">{v}</span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 text-muted-foreground hover:text-destructive"
                    onClick={() => removeRecordEntry("authBindings", k)}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <LocalInput
                  value={authKey}
                  onChange={(e) => setAuthKey(e.target.value)}
                  placeholder="token"
                  className="h-6 text-[11px] font-mono bg-background"
                />
                <LocalInput
                  value={authVal}
                  onChange={(e) => setAuthVal(e.target.value)}
                  placeholder="process.env.WS_SECRET"
                  className="h-6 text-[11px] font-mono bg-background"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      addRecordEntry("authBindings", authKey, authVal, () => {
                        setAuthKey("");
                        setAuthVal("");
                      });
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px] shrink-0"
                  disabled={!authKey.trim() || !authVal.trim()}
                  onClick={() =>
                    addRecordEntry("authBindings", authKey, authVal, () => {
                      setAuthKey("");
                      setAuthVal("");
                    })
                  }
                >
                  <Plus className="w-3 h-3" />
                </Button>
              </div>
            </div>

            {/* Handshake Query Bindings */}
            <div className="flex flex-col gap-1.5 pt-1 border-t border-border/40">
              <Label className="text-[10.5px] text-muted-foreground font-mono">
                options.query (upgrade query parameters)
              </Label>
              {Object.entries(listener.queryBindings || {}).map(([k, v]) => (
                <div
                  key={`query-${k}`}
                  className="flex items-center justify-between gap-2 text-xs bg-background/70 px-2 py-1 rounded border border-border/50 font-mono text-[11px]"
                >
                  <span className="truncate">
                    {k}: <span className="text-cyan-500">{v}</span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 text-muted-foreground hover:text-destructive"
                    onClick={() => removeRecordEntry("queryBindings", k)}
                  >
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center gap-1.5">
                <LocalInput
                  value={queryKey}
                  onChange={(e) => setQueryKey(e.target.value)}
                  placeholder="service"
                  className="h-6 text-[11px] font-mono bg-background"
                />
                <LocalInput
                  value={queryVal}
                  onChange={(e) => setQueryVal(e.target.value)}
                  placeholder={serviceLabel}
                  className="h-6 text-[11px] font-mono bg-background"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      addRecordEntry("queryBindings", queryKey, queryVal, () => {
                        setQueryKey("");
                        setQueryVal("");
                      });
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-[10px] shrink-0"
                  disabled={!queryKey.trim() || !queryVal.trim()}
                  onClick={() =>
                    addRecordEntry("queryBindings", queryKey, queryVal, () => {
                      setQueryKey("");
                      setQueryVal("");
                    })
                  }
                >
                  <Plus className="w-3 h-3" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Expected Received Payload & Optional Ack Schemas */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/50 w-fit">
          <button
            type="button"
            onClick={() => setSchemaTab("payload")}
            className={cn(
              "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
              schemaTab === "payload"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Received Payload Schema
          </button>
          {listener.ackEnabled && (
            <button
              type="button"
              onClick={() => setSchemaTab("ack")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                schemaTab === "ack"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Ack Reply Schema
            </button>
          )}
        </div>

        {schemaTab === "payload" || !listener.ackEnabled ? (
          <SchemaEditor
            title="Expected Event Payload (payload)"
            schema={listener.payloadSchema}
            onChange={(payloadSchema) => upsertListener({ payloadSchema })}
          />
        ) : (
          <SchemaEditor
            title="Acknowledgement Reply Payload"
            schema={listener.ackSchema}
            onChange={(ackSchema) => upsertListener({ ackSchema })}
          />
        )}
      </div>

      {/* Server Pipeline Steps (Backend Steps — DB, Redis, Kafka, Transform, Service Call) */}
      <div className="flex flex-col gap-2 border border-border/40 rounded-xl overflow-hidden transition-colors">
        <button
          type="button"
          className="flex items-center justify-between px-3 py-2.5 hover:bg-muted/20 transition-colors text-left"
          onClick={() => setPipelineExpanded((v) => !v)}
        >
          <div>
            <p className="text-[11px] font-semibold text-foreground/90 flex items-center gap-1.5 flex-wrap">
              <span>Server Pipeline Steps</span>
              {listener.pipelineSteps && listener.pipelineSteps.length > 0 && (
                <span className="text-[9px] text-cyan-500 font-mono bg-cyan-500/10 px-1.5 py-0.5 rounded-full">
                  {listener.pipelineSteps.length} step{listener.pipelineSteps.length !== 1 ? "s" : ""}
                </span>
              )}
              {isPipelineRed && (
                <span className="text-[9px] font-bold text-destructive font-mono bg-destructive/15 border border-destructive/30 px-1.5 py-0.5 rounded-full">
                  Unconfigured Inputs
                </span>
              )}
            </p>
            <p className="text-[9.5px] text-muted-foreground/70 mt-0.5">
              Backend steps executed when this server receives the emitted WebSocket event.
            </p>
          </div>
          {pipelineExpanded ? (
            <ChevronDown size={13} className="text-muted-foreground/50 shrink-0" />
          ) : (
            <ChevronRight size={13} className="text-muted-foreground/50 shrink-0" />
          )}
        </button>

        {pipelineExpanded && (
          <div className="px-3 pb-3">
            <PipelineStepEditor
              steps={(listener.pipelineSteps || []) as PipelineStepDraft[]}
              onChange={(steps) => upsertListener({ pipelineSteps: steps })}
              webSocketListener={listener}
              allNodes={nodes}
              allEdges={edges}
              serviceNodeId={nodeId}
            />
          </div>
        )}
      </div>
    </div>
  );
};
