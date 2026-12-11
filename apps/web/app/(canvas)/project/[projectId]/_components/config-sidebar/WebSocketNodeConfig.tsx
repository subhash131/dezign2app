"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Globe,
  Plus,
  Radio,
  Server,
  Settings,
  Trash2,
} from "lucide-react";
import {
  SocketIoStepConfig,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { generateId } from "../backend-nodes/graph-nodes/common";
import { LocalInput } from "../backend-nodes/graph-nodes/common/LocalInput";
import { SocketIoServerSection } from "./pipeline-step-editor/push-to-client/websocket/SocketIoServerSection";
import { SocketIoClientSection } from "./pipeline-step-editor/push-to-client/websocket/SocketIoClientSection";

export interface WebSocketNodeConfigProps {
  id: string;
  nodeId: string;
  initialTab?: string;
}

export const WebSocketNodeConfig: React.FC<WebSocketNodeConfigProps> = ({
  nodeId,
  initialTab,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const wsNode = nodes.find((n) => n.id === nodeId);
  const data = wsNode?.data;
  const serviceNodes = useMemo(
    () => nodes.filter((n) => n.type === "service"),
    [nodes],
  );

  const [activeTab, setActiveTab] = useState(
    initialTab === "client" || initialTab === "contracts" || initialTab === "server"
      ? initialTab
      : "server",
  );
  useEffect(() => {
    if (initialTab === "client" || initialTab === "contracts" || initialTab === "server") {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [newEmitterName, setNewEmitterName] = useState("");
  const [newClientEmitterName, setNewClientEmitterName] = useState("");
  const [newListenerName, setNewListenerName] = useState("");
  const [authKey, setAuthKey] = useState("");
  const [authVal, setAuthVal] = useState("");
  const [queryKey, setQueryKey] = useState("");
  const [queryVal, setQueryVal] = useState("");

  if (!wsNode || !data) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebSocket node not found.
      </div>
    );
  }

  const engine = data.engine === "socket.io" ? "socket.io" : "ws";
  const attachMode = data.attachMode === "standalone" ? "standalone" : "attach";
  const serverConfig = data.serverConfig || {};
  const clientConfig = data.clientConfig || {};
  const emitters: WebSocketEmitterItem[] = data.emitters || [];
  const clientEmitters: WebSocketEmitterItem[] = data.clientEmitters || [];
  const listeners: WebSocketListenerItem[] = data.listeners || [];

  const updateData = (patch: Partial<typeof data>) => {
    updateNode(nodeId, {
      data: {
        ...data,
        ...patch,
      },
    });
  };

  // Bridge SocketIoServerSection & SocketIoClientSection shapes onto data
  const serverSectionBridge: SocketIoStepConfig = {
    server: {
      ...serverConfig,
      enabled: serverConfig.enabled ?? false,
    },
  };

  const clientSectionBridge: SocketIoStepConfig = {
    client: {
      ...clientConfig,
      enabled: clientConfig.enabled ?? true,
    },
  };

  const handleServerSectionUpdate = (patch: Partial<SocketIoStepConfig>) => {
    if ("server" in patch) {
      updateData({
        serverConfig: patch.server
          ? {
            ...serverConfig,
            ...patch.server,
          }
          : undefined,
      });
    }
  };

  const handleClientSectionUpdate = (patch: Partial<SocketIoStepConfig>) => {
    if ("client" in patch) {
      updateData({
        clientConfig: patch.client
          ? {
            ...patch.client,
          }
          : undefined,
      });
    }
  };

  const handleAddEmitter = () => {
    const trimmed = newEmitterName.trim();
    if (!trimmed) return;
    const item: WebSocketEmitterItem = {
      id: `wse-${generateId()}`,
      name: trimmed,
      action: "emit",
    };
    updateData({ emitters: [...emitters, item] });
    setNewEmitterName("");
  };

  const handleAddClientEmitter = () => {
    const trimmed = newClientEmitterName.trim();
    if (!trimmed) return;
    const item: WebSocketEmitterItem = {
      id: `wsce-${generateId()}`,
      name: trimmed,
      action: "emit",
      socketIo: { scope: "client", action: "emit" },
    };
    updateData({ clientEmitters: [...clientEmitters, item] });
    setNewClientEmitterName("");
  };

  const handleAddListener = () => {
    const trimmed = newListenerName.trim();
    if (!trimmed) return;
    const item: WebSocketListenerItem = {
      id: `wsl-${generateId()}`,
      name: trimmed,
      listenerMode: "on",
    };
    updateData({ listeners: [...listeners, item] });
    setNewListenerName("");
  };

  const addClientRecord = (
    field: "authBindings" | "queryBindings",
    k: string,
    v: string,
    clear: () => void,
  ) => {
    const tk = k.trim();
    const tv = v.trim();
    if (!tk || !tv) return;
    updateData({
      clientConfig: {
        ...clientConfig,
        [field]: { ...(clientConfig[field] || {}), [tk]: tv },
      },
    });
    clear();
  };

  const removeClientRecord = (
    field: "authBindings" | "queryBindings",
    key: string,
  ) => {
    const next = { ...(clientConfig[field] || {}) };
    delete next[key];
    updateData({
      clientConfig: {
        ...clientConfig,
        [field]: Object.keys(next).length > 0 ? next : undefined,
      },
    });
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex items-center gap-3 pb-4 border-b border-border/50">
        <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-500">
          <Radio className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2 flex-wrap">
            <span className="truncate">{data.label || "WebSocket"}</span>
            <Badge variant="outline" className="text-[10px] font-mono uppercase">
              {engine === "ws" ? "WS" : "SOCKET.IO v4"}
            </Badge>
          </h2>
          <p className="text-xs text-muted-foreground">
            Single shared WebSocket server instance with reusable emitters &amp;
            listeners
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full grid grid-cols-3 p-1 bg-muted/50 rounded-lg">
          <TabsTrigger
            value="server"
            className="text-xs flex items-center gap-1.5 data-[state=active]:bg-background"
          >
            <Server className="w-3.5 h-3.5 text-cyan-500" />
            Server Init
          </TabsTrigger>
          <TabsTrigger
            value="contracts"
            className="text-xs flex items-center gap-1.5 data-[state=active]:bg-background"
          >
            <Radio className="w-3.5 h-3.5 text-emerald-500" />
            Events ({emitters.length + clientEmitters.length + listeners.length})
          </TabsTrigger>
          <TabsTrigger
            value="client"
            className="text-xs flex items-center gap-1.5 data-[state=active]:bg-background"
          >
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            {engine === "socket.io" ? "Socket.IO Client" : "Client Defaults"}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Server Instance Initialization */}
        <TabsContent value="server" className="space-y-4 pt-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Node Name</Label>
            <Input
              value={data.label || ""}
              onChange={(e) => updateData({ label: e.target.value })}
              placeholder="e.g. RealtimeSocket"
              className="text-xs font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Engine</Label>
              <Select
                value={engine}
                onValueChange={(val: "socket.io" | "ws") => {
                  const hasCustomPath =
                    serverConfig.path &&
                    serverConfig.path !== "/ws" &&
                    serverConfig.path !== "/socket.io";
                  updateData({
                    engine: val,
                    ...(hasCustomPath
                      ? {}
                      : serverConfig.path
                        ? {
                            serverConfig: {
                              ...serverConfig,
                              path: undefined,
                            },
                          }
                        : {}),
                  });
                }}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="socket.io" className="text-xs">
                    Socket.IO v4 (io)
                  </SelectItem>
                  <SelectItem value="ws" className="text-xs">
                    Native WebSocket (ws)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Deployment Mode</Label>
              <Select
                value={attachMode}
                onValueChange={(val: "attach" | "standalone") =>
                  updateData({ attachMode: val })
                }
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="attach" className="text-xs">
                    Attach to Host Service
                  </SelectItem>
                  <SelectItem value="standalone" className="text-xs">
                    Standalone WS Gateway
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {attachMode === "attach" ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Host Service Node</Label>
              <Select
                value={data.hostServiceNodeId || "__none__"}
                onValueChange={(val) => {
                  const hostId = val === "__none__" ? undefined : val;
                  updateData({ hostServiceNodeId: hostId });
                  if (hostId) {
                    ensureWsPackageInService({ serviceNodeId: hostId, engine });
                  }
                }}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select host service..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    Auto / Unassigned
                  </SelectItem>
                  {serviceNodes.map((srv) => (
                    <SelectItem key={srv.id} value={srv.id} className="text-xs">
                      {srv.data?.label || srv.id} (:{srv.data?.port || "8080"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Initializes one WebSocket server on the host service&apos;s HTTP
                server. Other services can still connect and emit via adapter.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-xs">Standalone Gateway Port</Label>
              <Input
                value={data.port || ""}
                onChange={(e) => updateData({ port: e.target.value })}
                placeholder="8085"
                className="text-xs font-mono"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">Description</Label>
            <Textarea
              value={data.description || ""}
              onChange={(e) => updateData({ description: e.target.value })}
              placeholder="Describe the responsibilities of this WebSocket hub..."
              rows={2}
              className="text-xs"
            />
          </div>

          <SocketIoServerSection
            config={serverSectionBridge}
            onUpdateConfig={handleServerSectionUpdate}
          />
        </TabsContent>

        {/* Tab 2: Emitters & Listeners */}
        <TabsContent value="contracts" className="space-y-5 pt-3">
          {/* Server Emitters */}
          <div className="space-y-2 p-3 rounded-xl border border-border/60 bg-card/50">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Server Emitters (Service → Client)
              </Label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {emitters.length} defined
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <LocalInput
                value={newEmitterName}
                onChange={(e) => setNewEmitterName(e.target.value)}
                placeholder="e.g. chat.message or order.updated"
                className="h-7 text-xs font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddEmitter();
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newEmitterName.trim()}
                onClick={handleAddEmitter}
                className="h-7 px-2.5 text-xs shrink-0 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </Button>
            </div>
            <div className="flex flex-col gap-1.5 pt-1">
              {emitters.map((em) => (
                <div
                  key={em.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/70 text-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActiveConfigItem({
                        type: "webSocketEvent",
                        id: em.id,
                        nodeId,
                        sectionId: "emitter",
                      })
                    }
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-primary"
                  >
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-500 uppercase shrink-0">
                      {em.action || "emit"}
                    </span>
                    <span className="font-mono truncate font-medium">
                      {em.name || "message"}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "webSocketEvent",
                          id: em.id,
                          nodeId,
                          sectionId: "emitter",
                        })
                      }
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        updateData({
                          emitters: emitters.filter((x) => x.id !== em.id),
                        })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Client Emitters */}
          <div className="space-y-2 p-3 rounded-xl border border-sky-500/30 bg-sky-500/5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                Client Emitters (WebPage → Server)
              </Label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {clientEmitters.length} defined
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <LocalInput
                value={newClientEmitterName}
                onChange={(e) => setNewClientEmitterName(e.target.value)}
                placeholder="e.g. room.join or chat.send"
                className="h-7 text-xs font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddClientEmitter();
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newClientEmitterName.trim()}
                onClick={handleAddClientEmitter}
                className="h-7 px-2.5 text-xs shrink-0 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </Button>
            </div>
            <div className="flex flex-col gap-1.5 pt-1">
              {clientEmitters.map((em) => (
                <div
                  key={em.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/70 text-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActiveConfigItem({
                        type: "webSocketEvent",
                        id: em.id,
                        nodeId,
                        sectionId: "clientEmitter",
                      })
                    }
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-primary"
                  >
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 uppercase shrink-0">
                      {em.action || "emit"}
                    </span>
                    <span className="font-mono truncate font-medium">
                      {em.name || "message"}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "webSocketEvent",
                          id: em.id,
                          nodeId,
                          sectionId: "clientEmitter",
                        })
                      }
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        updateData({
                          clientEmitters: clientEmitters.filter(
                            (x) => x.id !== em.id,
                          ),
                        })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Listeners */}
          <div className="space-y-2 p-3 rounded-xl border border-border/60 bg-card/50">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Listeners (Inbound Events)
              </Label>
              <span className="text-[10px] font-mono text-muted-foreground">
                {listeners.length} defined
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <LocalInput
                value={newListenerName}
                onChange={(e) => setNewListenerName(e.target.value)}
                placeholder="e.g. typing.start or room.subscribe"
                className="h-7 text-xs font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddListener();
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newListenerName.trim()}
                onClick={handleAddListener}
                className="h-7 px-2.5 text-xs shrink-0 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </Button>
            </div>
            <div className="flex flex-col gap-1.5 pt-1">
              {listeners.map((ls) => (
                <div
                  key={ls.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/70 text-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setActiveConfigItem({
                        type: "webSocketEvent",
                        id: ls.id,
                        nodeId,
                        sectionId: "listener",
                      })
                    }
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-primary"
                  >
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-400 uppercase shrink-0">
                      {ls.listenerMode || "on"}
                    </span>
                    <span className="font-mono truncate font-medium">
                      {ls.name || "message"}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "webSocketEvent",
                          id: ls.id,
                          nodeId,
                          sectionId: "listener",
                        })
                      }
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        updateData({
                          listeners: listeners.filter((x) => x.id !== ls.id),
                        })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Socket.IO Client & Client Emitters */}
        <TabsContent value="client" className="space-y-4 pt-3">
          <p className="text-xs text-muted-foreground">
            Shared client connection defaults &amp; client-side Socket.IO options
            used by <code className="font-mono">WebPage</code> /{" "}
            <code className="font-mono">WebApp</code> actions and subscriptions.
          </p>

          {engine === "socket.io" ? (
            <SocketIoClientSection
              config={clientSectionBridge}
              onUpdateConfig={handleClientSectionUpdate}
            />
          ) : (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Client URL Override (optional)</Label>
                <LocalInput
                  value={clientConfig.urlOverride || ""}
                  onChange={(e) =>
                    updateData({
                      clientConfig: {
                        ...clientConfig,
                        urlOverride: e.target.value || undefined,
                      },
                    })
                  }
                  placeholder="Auto-resolved from host service / standalone port"
                  className="text-xs font-mono"
                />
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border border-border/60 bg-muted/20">
                <div>
                  <Label className="text-xs font-medium">autoConnect</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Automatically establish the shared client socket on page mount
                  </p>
                </div>
                <Switch
                  checked={clientConfig.autoConnect !== false}
                  onCheckedChange={(checked) =>
                    updateData({
                      clientConfig: {
                        ...clientConfig,
                        autoConnect: checked ? undefined : false,
                      },
                    })
                  }
                />
              </div>

              {/* Auth Bindings */}
              <div className="space-y-1.5">
                <Label className="text-xs font-mono">options.auth</Label>
                {Object.entries(clientConfig.authBindings || {}).map(([k, v]) => (
                  <div
                    key={`client-auth-${k}`}
                    className="flex items-center justify-between px-2.5 py-1 rounded border border-border/50 bg-background/70 text-xs font-mono"
                  >
                    <span>
                      {k}: <span className="text-cyan-500">{v}</span>
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-5 w-5 text-muted-foreground hover:text-destructive"
                      onClick={() => removeClientRecord("authBindings", k)}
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
                    className="h-7 text-xs font-mono"
                  />
                  <LocalInput
                    value={authVal}
                    onChange={(e) => setAuthVal(e.target.value)}
                    placeholder="auth.accessToken"
                    className="h-7 text-xs font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!authKey.trim() || !authVal.trim()}
                    onClick={() =>
                      addClientRecord("authBindings", authKey, authVal, () => {
                        setAuthKey("");
                        setAuthVal("");
                      })
                    }
                    className="h-7 px-2"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {/* Query Bindings */}
              <div className="space-y-1.5">
                <Label className="text-xs font-mono">options.query</Label>
                {Object.entries(clientConfig.queryBindings || {}).map(([k, v]) => (
                  <div
                    key={`client-query-${k}`}
                    className="flex items-center justify-between px-2.5 py-1 rounded border border-border/50 bg-background/70 text-xs font-mono"
                  >
                    <span>
                      {k}: <span className="text-cyan-500">{v}</span>
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-5 w-5 text-muted-foreground hover:text-destructive"
                      onClick={() => removeClientRecord("queryBindings", k)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                ))}
                <div className="flex items-center gap-1.5">
                  <LocalInput
                    value={queryKey}
                    onChange={(e) => setQueryKey(e.target.value)}
                    placeholder="clientType"
                    className="h-7 text-xs font-mono"
                  />
                  <LocalInput
                    value={queryVal}
                    onChange={(e) => setQueryVal(e.target.value)}
                    placeholder="web"
                    className="h-7 text-xs font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!queryKey.trim() || !queryVal.trim()}
                    onClick={() =>
                      addClientRecord("queryBindings", queryKey, queryVal, () => {
                        setQueryKey("");
                        setQueryVal("");
                      })
                    }
                    className="h-7 px-2"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* Client Emitters quick management inside Client tab */}
          <div className="space-y-2 p-3 rounded-xl border border-sky-500/30 bg-sky-500/5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                Client Emitters ({clientEmitters.length})
              </Label>
              <span className="text-[10px] text-muted-foreground">
                Invoked by WebPage actions
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <LocalInput
                value={newClientEmitterName}
                onChange={(e) => setNewClientEmitterName(e.target.value)}
                placeholder="e.g. room.join or chat.send"
                className="h-7 text-xs font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAddClientEmitter();
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newClientEmitterName.trim()}
                onClick={handleAddClientEmitter}
                className="h-7 px-2.5 text-xs shrink-0 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </Button>
            </div>
            {clientEmitters.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-1">
                {clientEmitters.map((em) => (
                  <div
                    key={`tab-ce-${em.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/70 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "webSocketEvent",
                          id: em.id,
                          nodeId,
                          sectionId: "clientEmitter",
                        })
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-primary"
                    >
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 uppercase shrink-0">
                        {em.action || "emit"}
                      </span>
                      <span className="font-mono truncate font-medium">
                        {em.name || "message"}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() =>
                          setActiveConfigItem({
                            type: "webSocketEvent",
                            id: em.id,
                            nodeId,
                            sectionId: "clientEmitter",
                          })
                        }
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        onClick={() =>
                          updateData({
                            clientEmitters: clientEmitters.filter(
                              (x) => x.id !== em.id,
                            ),
                          })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};
