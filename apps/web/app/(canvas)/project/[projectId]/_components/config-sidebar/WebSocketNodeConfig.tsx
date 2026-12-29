"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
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
import { generateId } from "../backend-nodes/architecture-nodes/common";
import { LocalInput } from "../backend-nodes/architecture-nodes/common/LocalInput";
import {
  syncHostServiceWsEdges,
  syncServiceWsListenerEdge,
} from "../backend-nodes/architecture-nodes/nodes/compute/serviceWebSocketUtils";
import { SocketIoServerSection } from "./pipeline-step-editor/websocket/SocketIoServerSection";
import { cleanupWebSocketListenerCanvasEffects } from "./pipeline-step-editor/pipelineStepCanvasCleanup";
import { SocketIoClientSection } from "./pipeline-step-editor/websocket/SocketIoClientSection";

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

  const [activeTab, setActiveTab] = useState<"client" | "contracts" | "server">(
    initialTab === "client" || initialTab === "contracts" || initialTab === "server"
      ? initialTab
      : "server",
  );
  const handleTabChange = (value: string) => {
    if (value === "client" || value === "contracts" || value === "server") {
      setActiveTab(value);
    }
  };
  useEffect(() => {
    if (initialTab === "client" || initialTab === "contracts" || initialTab === "server") {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [newEmitterName, setNewEmitterName] = useState("");
  const [newListenerName, setNewListenerName] = useState("");
  const [newClientEmitterName, setNewClientEmitterName] = useState("");
  const [newClientListenerName, setNewClientListenerName] = useState("");
  const [editingContract, setEditingContract] = useState<{
    sectionId: "emitter" | "listener" | "clientEmitter" | "clientListener";
    id: string;
    name: string;
  } | null>(null);
  const [authKey, setAuthKey] = useState("");
  const [authVal, setAuthVal] = useState("");
  const [queryKey, setQueryKey] = useState("");
  const [queryVal, setQueryVal] = useState("");
  const [newNamespace, setNewNamespace] = useState("");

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
  const listeners: WebSocketListenerItem[] = data.listeners || [];
  const clientEmitters: WebSocketEmitterItem[] = data.clientEmitters || [];
  const clientListeners: WebSocketListenerItem[] = data.clientListeners || [];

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

  const handleAddNamespace = () => {
    const trimmed = newNamespace.trim();
    if (!trimmed) return;
    const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    if (normalized === "/") {
      setNewNamespace("");
      return;
    }
    const current = serverConfig.namespaces || [];
    if (!current.includes(normalized)) {
      updateData({
        serverConfig: {
          ...serverConfig,
          namespaces: [...current, normalized],
        },
      });
    }
    setNewNamespace("");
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
    if (attachMode !== "standalone" && data.hostServiceNodeId) {
      syncServiceWsListenerEdge({
        serviceNodeId: data.hostServiceNodeId,
        serviceListenerId: `wsl-${nodeId}-${item.id}`,
        websocketNodeId: nodeId,
        websocketListenerId: item.id,
        isClientListener: false,
      });
    }
  };

  const handleAddClientListener = () => {
    const trimmed = newClientListenerName.trim();
    if (!trimmed) return;
    const item: WebSocketListenerItem = {
      id: `wscl-${generateId()}`,
      name: trimmed,
      listenerMode: "on",
    };
    updateData({ clientListeners: [...clientListeners, item] });
    setNewClientListenerName("");
  };

  const handleRenameContract = (
    sectionId: "emitter" | "listener" | "clientEmitter" | "clientListener",
    itemId: string,
    rawName: string,
  ) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      setEditingContract(null);
      return;
    }
    if (sectionId === "emitter") {
      updateData({
        emitters: emitters.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else if (sectionId === "clientEmitter") {
      updateData({
        clientEmitters: clientEmitters.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else if (sectionId === "listener") {
      updateData({
        listeners: listeners.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else {
      updateData({
        clientListeners: clientListeners.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    }
    setEditingContract(null);
  };

  const renderContractCard = (opts: {
    title: string;
    subtitle?: string;
    placeholder: string;
    inputValue: string;
    onInputChange: (val: string) => void;
    onAdd: () => void;
    items: Array<{ id: string; name?: string; action?: string; listenerMode?: string }>;
    kind: "emitter" | "consumer";
    sectionId: "emitter" | "listener" | "clientEmitter" | "clientListener";
    onDelete: (id: string) => void;
    containerClass?: string;
    titleClass?: string;
    badgeClass?: string;
  }) => (
    <div className={opts.containerClass || "space-y-2 p-3 rounded-xl border border-border/60 bg-card/50"}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <Label className={`text-xs font-semibold ${opts.titleClass || ""}`}>
            {opts.title}
          </Label>
          {opts.subtitle && (
            <p className="text-[10px] text-muted-foreground">{opts.subtitle}</p>
          )}
        </div>
        <span className="text-[10px] font-mono text-muted-foreground shrink-0">
          {opts.items.length} defined
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <LocalInput
          value={opts.inputValue}
          onChange={(e) => opts.onInputChange(e.target.value)}
          placeholder={opts.placeholder}
          className="h-7 text-xs font-mono"
          onKeyDown={(e) => {
            if (e.key === "Enter") opts.onAdd();
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!opts.inputValue.trim()}
          onClick={opts.onAdd}
          className="h-7 px-2.5 text-xs shrink-0 gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </Button>
      </div>
      {opts.items.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-1">
          {opts.items.map((item) => {
            const isEditing =
              editingContract?.sectionId === opts.sectionId &&
              editingContract.id === item.id;
            return (
              <div
                key={`${opts.sectionId}-${item.id}`}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/70 text-xs"
              >
                {isEditing ? (
                  <div
                    className="flex items-center gap-1.5 flex-1"
                    onBlur={(e) => {
                      const related = e.relatedTarget as HTMLElement | null;
                      if (!e.currentTarget.contains(related)) {
                        handleRenameContract(
                          opts.sectionId,
                          item.id,
                          editingContract.name,
                        );
                      }
                    }}
                  >
                    <LocalInput
                      value={editingContract.name}
                      debounceMs={0}
                      onChange={(e) =>
                        setEditingContract({
                          sectionId: opts.sectionId,
                          id: item.id,
                          name: e.target.value,
                        })
                      }
                      className="h-6 text-xs font-mono flex-1"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          handleRenameContract(
                            opts.sectionId,
                            item.id,
                            e.currentTarget.value,
                          );
                        } else if (e.key === "Escape") {
                          setEditingContract(null);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 shrink-0"
                      onClick={() =>
                        handleRenameContract(
                          opts.sectionId,
                          item.id,
                          editingContract.name,
                        )
                      }
                    >
                      <Check className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "webSocketEvent",
                          id: item.id,
                          nodeId,
                          sectionId: opts.sectionId,
                        })
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-primary"
                    >
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase shrink-0 ${opts.badgeClass || "bg-cyan-500/15 text-cyan-500"}`}
                      >
                        {opts.kind === "emitter"
                          ? item.action || "emit"
                          : item.listenerMode || "on"}
                      </span>
                      <span
                        className="font-mono truncate font-medium cursor-text hover:underline"
                        title="Click to rename"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingContract({
                            sectionId: opts.sectionId,
                            id: item.id,
                            name: item.name || "",
                          });
                        }}
                      >
                        {item.name || "message"}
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
                            id: item.id,
                            nodeId,
                            sectionId: opts.sectionId,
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
                        onClick={() => opts.onDelete(item.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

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

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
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
            Events ({emitters.length + listeners.length + clientEmitters.length + clientListeners.length})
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
                onValueChange={(val: "attach" | "standalone") => {
                  updateData({ attachMode: val });
                  syncHostServiceWsEdges({
                    websocketNodeId: nodeId,
                    previousHostServiceNodeId: data.hostServiceNodeId,
                    nextHostServiceNodeId: data.hostServiceNodeId,
                    attachMode: val,
                    listeners,
                  });
                }}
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
                  const prevHostId = data.hostServiceNodeId;
                  const hostId = val === "__none__" ? undefined : val;
                  updateData({ hostServiceNodeId: hostId });
                  if (hostId) {
                    ensureWsPackageInService({ serviceNodeId: hostId, engine });
                  }
                  syncHostServiceWsEdges({
                    websocketNodeId: nodeId,
                    previousHostServiceNodeId: prevHostId,
                    nextHostServiceNodeId: hostId,
                    attachMode,
                    listeners,
                  });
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

          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <div>
              <Label className="text-xs font-medium">Namespaces</Label>
              <p className="text-[11px] text-muted-foreground">
                Define Socket.IO namespaces (<code className="font-mono">/chat</code>,{" "}
                <code className="font-mono">/admin</code>) to select from in event
                emitters and listeners without typos.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border/50 text-[11px] font-mono">
                / (root)
              </span>
              {(serverConfig.namespaces || []).map((ns) => (
                <span
                  key={ns}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 text-[11px] font-mono"
                >
                  {ns}
                  <button
                    type="button"
                    aria-label={`Remove namespace ${ns}`}
                    onClick={() => {
                      const next = (serverConfig.namespaces || []).filter(
                        (item) => item !== ns,
                      );
                      updateData({
                        serverConfig: {
                          ...serverConfig,
                          namespaces: next.length > 0 ? next : undefined,
                        },
                      });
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
                value={newNamespace}
                onChange={(e) => setNewNamespace(e.target.value)}
                placeholder="/chat or /notifications"
                className="h-7 text-xs font-mono"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddNamespace();
                  }
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!newNamespace.trim()}
                onClick={handleAddNamespace}
                className="h-7 px-2.5 text-xs shrink-0 gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </Button>
            </div>
          </div>

          <SocketIoServerSection
            config={serverSectionBridge}
            onUpdateConfig={handleServerSectionUpdate}
          />
        </TabsContent>

        {/* Tab 2: socket.io (Server) & socket.io-client (Client) Emitters & Consumers */}
        <TabsContent value="contracts" className="space-y-5 pt-3">
          {/* Group 1: socket.io (Server) */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Server className="w-3.5 h-3.5 text-cyan-500" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                {engine === "socket.io" ? "socket.io (Server)" : "WS Server"}
              </span>
            </div>
            {renderContractCard({
              title: "Server Emitters (Outbound)",
              subtitle: "Service → Client broadcasts (io.emit / toRoom)",
              placeholder: "e.g. chat.message or order.updated",
              inputValue: newEmitterName,
              onInputChange: setNewEmitterName,
              onAdd: handleAddEmitter,
              items: emitters,
              kind: "emitter",
              sectionId: "emitter",
              onDelete: (id) =>
                updateData({ emitters: emitters.filter((x) => x.id !== id) }),
              badgeClass: "bg-cyan-500/15 text-cyan-500",
            })}
            {renderContractCard({
              title: "Server Consumers / Listeners (Inbound)",
              subtitle: "Server socket.on(...) handlers wired to Service endpoints",
              placeholder: "e.g. typing.start or room.subscribe",
              inputValue: newListenerName,
              onInputChange: setNewListenerName,
              onAdd: handleAddListener,
              items: listeners,
              kind: "consumer",
              sectionId: "listener",
              onDelete: (listenerId) => {
                const targetListener = listeners.find((x) => x.id === listenerId);
                updateData({
                  listeners: listeners.filter((x) => x.id !== listenerId),
                });
                if (targetListener) {
                  cleanupWebSocketListenerCanvasEffects({
                    wsNodeId: nodeId,
                    listener: targetListener,
                    isClientListener: false,
                    hostServiceNodeId: data.hostServiceNodeId,
                  });
                }
              },
              badgeClass: "bg-violet-500/15 text-violet-400",
            })}
          </div>

          {/* Group 2: socket.io-client (Client) */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                {engine === "socket.io" ? "socket.io-client" : "WS Client"}
              </span>
            </div>
            {renderContractCard({
              title: "Client Emitters (Outbound)",
              subtitle: "WebPage / remote Service → Server emits",
              placeholder: "e.g. room.join or chat.send",
              inputValue: newClientEmitterName,
              onInputChange: setNewClientEmitterName,
              onAdd: handleAddClientEmitter,
              items: clientEmitters,
              kind: "emitter",
              sectionId: "clientEmitter",
              onDelete: (id) =>
                updateData({
                  clientEmitters: clientEmitters.filter((x) => x.id !== id),
                }),
              containerClass: "space-y-2 p-3 rounded-xl border border-sky-500/30 bg-sky-500/5",
              titleClass: "text-sky-600 dark:text-sky-400",
              badgeClass: "bg-sky-500/15 text-sky-400",
            })}
            {renderContractCard({
              title: "Client Consumers / Listeners (Inbound)",
              subtitle: "Client socket.on(...) subscriptions mapped to WebPage / Store / Service",
              placeholder: "e.g. notification.new or chat.message",
              inputValue: newClientListenerName,
              onInputChange: setNewClientListenerName,
              onAdd: handleAddClientListener,
              items: clientListeners,
              kind: "consumer",
              sectionId: "clientListener",
              onDelete: (id) => {
                const targetListener = clientListeners.find((x) => x.id === id);
                updateData({
                  clientListeners: clientListeners.filter((x) => x.id !== id),
                });
                if (targetListener) {
                  cleanupWebSocketListenerCanvasEffects({
                    wsNodeId: nodeId,
                    listener: targetListener,
                    isClientListener: true,
                    hostServiceNodeId: data.hostServiceNodeId,
                  });
                }
              },
              containerClass: "space-y-2 p-3 rounded-xl border border-teal-500/30 bg-teal-500/5",
              titleClass: "text-teal-600 dark:text-teal-400",
              badgeClass: "bg-teal-500/15 text-teal-400",
            })}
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

          {/* Client Emitters & Consumers quick management inside Client tab */}
          {renderContractCard({
            title: "Client Emitters (Outbound)",
            subtitle: "Invoked by WebPage actions or remote Services",
            placeholder: "e.g. room.join or chat.send",
            inputValue: newClientEmitterName,
            onInputChange: setNewClientEmitterName,
            onAdd: handleAddClientEmitter,
            items: clientEmitters,
            kind: "emitter",
            sectionId: "clientEmitter",
            onDelete: (id) =>
              updateData({
                clientEmitters: clientEmitters.filter((x) => x.id !== id),
              }),
            containerClass: "space-y-2 p-3 rounded-xl border border-sky-500/30 bg-sky-500/5",
            titleClass: "text-sky-600 dark:text-sky-400",
            badgeClass: "bg-sky-500/15 text-sky-400",
          })}
          {renderContractCard({
            title: "Client Consumers / Listeners (Inbound)",
            subtitle: "Mapped to WebPage Realtime Connections or Service listeners",
            placeholder: "e.g. notification.new or chat.message",
            inputValue: newClientListenerName,
            onInputChange: setNewClientListenerName,
            onAdd: handleAddClientListener,
            items: clientListeners,
            kind: "consumer",
            sectionId: "clientListener",
            onDelete: (id) => {
              const targetListener = clientListeners.find((x) => x.id === id);
              updateData({
                clientListeners: clientListeners.filter((x) => x.id !== id),
              });
              if (targetListener) {
                cleanupWebSocketListenerCanvasEffects({
                  wsNodeId: nodeId,
                  listener: targetListener,
                  isClientListener: true,
                  hostServiceNodeId: data.hostServiceNodeId,
                });
              }
            },
            containerClass: "space-y-2 p-3 rounded-xl border border-teal-500/30 bg-teal-500/5",
            titleClass: "text-teal-600 dark:text-teal-400",
            badgeClass: "bg-teal-500/15 text-teal-400",
          })}
        </TabsContent>
      </Tabs>
    </div>
  );
};
