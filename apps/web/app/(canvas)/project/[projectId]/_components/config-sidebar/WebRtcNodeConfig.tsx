"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Plus,
  Server,
  Settings,
  Shield,
  Trash2,
  Video,
} from "lucide-react";
import {
  WebRtcEmitterItem,
  WebRtcIceServer,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import {
  DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
  DEFAULT_WEBRTC_STUN_SERVER,
  WEBRTC_DEFAULT_PATHS,
  WEBRTC_MEDIA_CAPABILITIES,
} from "@workspace/canvas/constants";
import { computeMediaMode } from "@workspace/canvas/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ensureWsPackageInService } from "@/lib/stores/backendCanvas/packageTypesSync";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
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
  syncHostServiceWebRtcEdges,
  syncServiceWebRtcListenerEdge,
} from "../backend-nodes/architecture-nodes/nodes/compute/serviceWebRtcUtils";

export interface WebRtcNodeConfigProps {
  id: string;
  nodeId: string;
  initialTab?: string;
}

const SERVER_BUILTIN_EVENTS = [
  "offer",
  "answer",
  "ice-candidate",
  "room-join",
  "room-leave",
  "peer-disconnect",
] as const;

const CLIENT_BUILTIN_EVENTS = [
  "datachannel",
  "track",
  "icecandidate",
  "connectionstatechange",
  "iceconnectionstatechange",
  "negotiationneeded",
] as const;

export const WebRtcNodeConfig: React.FC<WebRtcNodeConfigProps> = ({
  nodeId,
  initialTab,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );

  const rtcNode = nodes.find((n) => n.id === nodeId);
  const data = rtcNode?.data;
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
    if (
      initialTab === "client" ||
      initialTab === "contracts" ||
      initialTab === "server"
    ) {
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
  const [newRoom, setNewRoom] = useState("");
  const [iceUrl, setIceUrl] = useState("");
  const [iceUser, setIceUser] = useState("");
  const [iceCred, setIceCred] = useState("");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    media: false,
    dataChannelDefaults: false,
    signalingAdvanced: false,
    peerAdvanced: false,
    rtp: false,
    diagnostics: false,
  });
  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  if (!rtcNode || !data) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebRTC node not found.
      </div>
    );
  }

  const topology = data.topology === "sfu" ? "sfu" : "mesh";
  const signalingTransport =
    data.signalingTransport === "http-sse" ? "http-sse" : "websocket";
  const attachMode = data.attachMode === "standalone" ? "standalone" : "attach";
  const serverConfig = data.rtcServerConfig || {};
  const clientConfig = data.rtcClientConfig || {};
  const emitters: WebRtcEmitterItem[] = data.rtcEmitters || [];
  const listeners: WebRtcListenerItem[] = data.rtcListeners || [];
  const clientEmitters: WebRtcEmitterItem[] = data.rtcClientEmitters || [];
  const clientListeners: WebRtcListenerItem[] = data.rtcClientListeners || [];
  const iceServers: WebRtcIceServer[] = serverConfig.iceServers || [
    { urls: DEFAULT_WEBRTC_STUN_SERVER },
  ];

  const updateData = (patch: Partial<typeof data>) => {
    updateNode(nodeId, {
      data: {
        ...data,
        ...patch,
      },
    });
  };

  const updateServerConfig = (patch: Partial<typeof serverConfig>) => {
    updateData({
      rtcServerConfig: {
        ...serverConfig,
        ...patch,
      },
    });
  };

  const updateClientConfig = (patch: Partial<typeof clientConfig>) => {
    const merged = {
      ...clientConfig,
      ...patch,
    };
    merged.mediaMode = computeMediaMode({
      enableMic: Boolean(merged.enableMic),
      enableSpeaker: Boolean(merged.enableSpeaker),
      enableCamera: Boolean(merged.enableCamera),
      enableScreenShare: Boolean(merged.enableScreenShare),
      enableRemoteVideo: Boolean(merged.enableRemoteVideo),
    });
    updateData({
      rtcClientConfig: merged,
    });
  };

  const handleAddRoom = () => {
    const trimmed = newRoom.trim();
    if (!trimmed) return;
    const current = serverConfig.rooms || [];
    if (!current.includes(trimmed)) {
      updateServerConfig({ rooms: [...current, trimmed] });
    }
    setNewRoom("");
  };

  const handleAddIceServer = () => {
    const urls = iceUrl.trim();
    if (!urls) return;
    const entry: WebRtcIceServer = {
      urls,
      ...(iceUser.trim() ? { username: iceUser.trim() } : {}),
      ...(iceCred.trim() ? { credential: iceCred.trim() } : {}),
    };
    updateServerConfig({
      iceServers: [...iceServers, entry],
    });
    setIceUrl("");
    setIceUser("");
    setIceCred("");
  };

  const handleAddEmitter = () => {
    const trimmed = newEmitterName.trim();
    if (!trimmed) return;
    const item: WebRtcEmitterItem = {
      id: `rtce-${generateId()}`,
      name: trimmed,
      channelKind: "data_channel",
      dataChannelLabel:
        clientConfig.dataChannelLabel || DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
      ordered: true,
    };
    updateData({ rtcEmitters: [...emitters, item] });
    setNewEmitterName("");
  };

  const handleAddClientEmitter = () => {
    const trimmed = newClientEmitterName.trim();
    if (!trimmed) return;
    const item: WebRtcEmitterItem = {
      id: `rtcce-${generateId()}`,
      name: trimmed,
      channelKind: "data_channel",
      dataChannelLabel:
        clientConfig.dataChannelLabel || DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
      ordered: true,
    };
    updateData({ rtcClientEmitters: [...clientEmitters, item] });
    setNewClientEmitterName("");
  };

  const handleAddListener = () => {
    const trimmed = newListenerName.trim();
    if (!trimmed) return;
    const item: WebRtcListenerItem = {
      id: `rtcl-${generateId()}`,
      name: trimmed,
      listenerMode: "message",
      channelKind: "signaling",
    };
    updateData({ rtcListeners: [...listeners, item] });
    setNewListenerName("");
    if (attachMode !== "standalone" && data.hostServiceNodeId) {
      syncServiceWebRtcListenerEdge({
        serviceNodeId: data.hostServiceNodeId,
        serviceListenerId: `rtcl-${nodeId}-${item.id}`,
        webrtcNodeId: nodeId,
        webrtcListenerId: item.id,
        isClientListener: false,
      });
    }
  };

  const handleAddClientListener = () => {
    const trimmed = newClientListenerName.trim();
    if (!trimmed) return;
    const item: WebRtcListenerItem = {
      id: `rtccl-${generateId()}`,
      name: trimmed,
      listenerMode: "message",
      channelKind: "data_channel",
    };
    updateData({ rtcClientListeners: [...clientListeners, item] });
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
        rtcEmitters: emitters.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else if (sectionId === "clientEmitter") {
      updateData({
        rtcClientEmitters: clientEmitters.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else if (sectionId === "listener") {
      updateData({
        rtcListeners: listeners.map((x) =>
          x.id === itemId ? { ...x, name: trimmed } : x,
        ),
      });
    } else {
      updateData({
        rtcClientListeners: clientListeners.map((x) =>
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
    items: Array<{
      id: string;
      name?: string;
      channelKind?: string;
      listenerMode?: string;
    }>;
    kind: "emitter" | "consumer";
    sectionId: "emitter" | "listener" | "clientEmitter" | "clientListener";
    onDelete: (id: string) => void;
    containerClass?: string;
    titleClass?: string;
    badgeClass?: string;
  }) => (
    <div
      className={
        opts.containerClass ||
        "space-y-2 p-3 rounded-xl border border-border/60 bg-card/50"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <Label className={`text-xs font-semibold ${opts.titleClass || ""}`}>
            {opts.title}
          </Label>
          {opts.subtitle && (
            <p className="text-[10.5px] text-muted-foreground">
              {opts.subtitle}
            </p>
          )}
        </div>
        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
          {opts.items.length}
        </Badge>
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          value={opts.inputValue}
          onChange={(e) => opts.onInputChange(e.target.value)}
          placeholder={opts.placeholder}
          className="h-7 text-xs font-mono"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              opts.onAdd();
            }
          }}
        />
        <Button
          type="button"
          size="sm"
          onClick={opts.onAdd}
          disabled={!opts.inputValue.trim()}
          className="h-7 px-2.5 text-xs shrink-0 gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </Button>
      </div>
      <div className="space-y-1">
        {opts.items.map((item) => {
          const isEditingThis =
            editingContract?.sectionId === opts.sectionId &&
            editingContract.id === item.id;
          return (
            <div
              key={item.id}
              onClick={() => {
                if (isEditingThis) return;
                setActiveConfigItem({
                  type: "webRtcEvent",
                  id: item.id,
                  nodeId,
                  sectionId: opts.sectionId,
                });
              }}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/60 hover:bg-accent/50 cursor-pointer transition-colors"
            >
              {isEditingThis ? (
                <div
                  className="flex items-center gap-1 flex-1 min-w-0"
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    const related = e.relatedTarget as HTMLElement | null;
                    if (!e.currentTarget.contains(related)) {
                      handleRenameContract(
                        opts.sectionId,
                        item.id,
                        editingContract?.name || "",
                      );
                    }
                  }}
                >
                  <LocalInput
                    value={editingContract?.name || ""}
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
                        e.preventDefault();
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
                        editingContract?.name || "",
                      )
                    }
                  >
                    <Check className="w-3 h-3" />
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <Badge
                    variant="secondary"
                    className={`text-[9px] font-mono uppercase shrink-0 ${opts.badgeClass || ""}`}
                  >
                    {opts.kind === "emitter"
                      ? item.channelKind || "data_channel"
                      : item.listenerMode || "message"}
                  </Badge>
                  <span
                    className="text-xs font-mono truncate hover:underline cursor-text"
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
                    {item.name || "stream"}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1 shrink-0">
                <Settings className="w-3 h-3 text-muted-foreground" />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    opts.onDelete(item.id);
                  }}
                  className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive"
                  title="Delete"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-4 pb-10">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/60">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/20 text-teal-500">
            <Video className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold truncate">
              {data.label || "WebRTC"}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Decoupled WebRTC peer signaling, STUN/TURN ICE & channels
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="text-[10px] font-mono border-teal-500/30 text-teal-500"
        >
          {topology.toUpperCase()} · {signalingTransport}
        </Badge>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="grid w-full grid-cols-3 h-8">
          <TabsTrigger value="server" className="text-xs">
            Signaling & ICE
          </TabsTrigger>
          <TabsTrigger value="contracts" className="text-xs">
            Channels ({emitters.length + listeners.length + clientEmitters.length + clientListeners.length})
          </TabsTrigger>
          <TabsTrigger value="client" className="text-xs">
            Peer Client
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Signaling Server & ICE */}
        <TabsContent value="server" className="space-y-4 pt-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Node Label</Label>
            <Input
              value={data.label || ""}
              onChange={(e) => updateData({ label: e.target.value })}
              placeholder="WebRTC"
              className="text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Topology</Label>
              <Select
                value={topology}
                onValueChange={(val: "mesh" | "sfu") =>
                  updateData({ topology: val })
                }
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="mesh" className="text-xs">
                    P2P Mesh
                  </SelectItem>
                  <SelectItem value="sfu" className="text-xs">
                    SFU Relay
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Signaling Transport</Label>
              <Select
                value={signalingTransport}
                onValueChange={(val: "websocket" | "http-sse") => {
                  updateData({ signalingTransport: val });
                  updateServerConfig({
                    signalingTransport: val,
                    path: serverConfig.path || WEBRTC_DEFAULT_PATHS[val],
                  });
                }}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="websocket" className="text-xs">
                    WebSocket Signaling
                  </SelectItem>
                  <SelectItem value="http-sse" className="text-xs">
                    HTTP POST + SSE
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Hosting Mode</Label>
              <Select
                value={attachMode}
                onValueChange={(val: "attach" | "standalone") => {
                  updateData({ attachMode: val });
                  syncHostServiceWebRtcEdges({
                    webrtcNodeId: nodeId,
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
                    Standalone Signaling
                  </SelectItem>
                </SelectContent>
              </Select>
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
                    if (hostId && signalingTransport !== "http-sse") {
                      ensureWsPackageInService({
                        serviceNodeId: hostId,
                        engine: "ws",
                      });
                    }
                    syncHostServiceWebRtcEdges({
                      webrtcNodeId: nodeId,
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
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-xs">Standalone Port</Label>
                <Input
                  value={data.port || ""}
                  onChange={(e) => updateData({ port: e.target.value })}
                  placeholder="8086"
                  className="text-xs font-mono"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Signaling Path</Label>
              <Input
                value={serverConfig.path || ""}
                onChange={(e) =>
                  updateServerConfig({ path: e.target.value || undefined })
                }
                placeholder={WEBRTC_DEFAULT_PATHS[signalingTransport]}
                className="text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">CORS Origin</Label>
              <Input
                value={serverConfig.corsOrigin || ""}
                onChange={(e) =>
                  updateServerConfig({ corsOrigin: e.target.value || undefined })
                }
                placeholder="*"
                className="text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Description</Label>
            <Textarea
              value={data.description || ""}
              onChange={(e) => updateData({ description: e.target.value })}
              placeholder="Describe rooms, signaling, and peer media responsibilities..."
              rows={2}
              className="text-xs"
            />
          </div>

          {/* ICE / STUN / TURN Servers */}
          <div className="space-y-2.5 rounded-lg border border-teal-500/30 bg-teal-500/5 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-teal-500" />
                <Label className="text-xs font-semibold">
                  ICE Servers (STUN / TURN)
                </Label>
              </div>
              <Badge variant="outline" className="text-[10px] font-mono">
                {iceServers.length}
              </Badge>
            </div>
            <div className="space-y-1.5">
              {iceServers.map((srv, idx) => (
                <div
                  key={`${srv.urls}-${idx}`}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded border border-border/60 bg-background/80 text-[11px] font-mono"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <span>{srv.urls}</span>
                    {srv.username && (
                      <span className="text-[10px] text-muted-foreground ml-1.5">
                        ({srv.username})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = iceServers.filter((_, i) => i !== idx);
                      updateServerConfig({
                        iceServers: next.length > 0 ? next : undefined,
                      });
                    }}
                    className="p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                    title="Remove ICE server"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              <Input
                value={iceUrl}
                onChange={(e) => setIceUrl(e.target.value)}
                placeholder="stun:stun.l.google.com:19302 or turn:turn.example.com:3478"
                className="h-7 text-xs font-mono"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <Input
                  value={iceUser}
                  onChange={(e) => setIceUser(e.target.value)}
                  placeholder="TURN username (optional)"
                  className="h-7 text-xs font-mono"
                />
                <Input
                  value={iceCred}
                  onChange={(e) => setIceCred(e.target.value)}
                  placeholder="TURN credential (optional)"
                  className="h-7 text-xs font-mono"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!iceUrl.trim()}
                onClick={handleAddIceServer}
                className="h-7 text-xs gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add ICE Server
              </Button>
            </div>
          </div>

          {/* ICE Policies & Room Controls */}
          <div className="space-y-2.5 rounded-lg border border-border/60 bg-muted/20 p-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[10.5px]">ICE Policy</Label>
                <Select
                  value={serverConfig.iceTransportPolicy || "all"}
                  onValueChange={(val: "all" | "relay") =>
                    updateServerConfig({ iceTransportPolicy: val })
                  }
                >
                  <SelectTrigger className="h-7 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all" className="text-xs">
                      all
                    </SelectItem>
                    <SelectItem value="relay" className="text-xs">
                      relay (TURN)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[10.5px]">Bundle Policy</Label>
                <Select
                  value={serverConfig.bundlePolicy || "balanced"}
                  onValueChange={(val: "balanced" | "max-bundle" | "max-compat") =>
                    updateServerConfig({ bundlePolicy: val })
                  }
                >
                  <SelectTrigger className="h-7 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="balanced" className="text-xs">
                      balanced
                    </SelectItem>
                    <SelectItem value="max-bundle" className="text-xs">
                      max-bundle
                    </SelectItem>
                    <SelectItem value="max-compat" className="text-xs">
                      max-compat
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[10.5px]">RTCP Mux Policy</Label>
                <Select
                  value={serverConfig.rtcpMuxPolicy || "require"}
                  onValueChange={(val: "require" | "negotiate") =>
                    updateServerConfig({ rtcpMuxPolicy: val })
                  }
                >
                  <SelectTrigger className="h-7 text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="require" className="text-xs">
                      require
                    </SelectItem>
                    <SelectItem value="negotiate" className="text-xs">
                      negotiate
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[10.5px]">Max Peers / Room</Label>
                <Input
                  type="number"
                  min={2}
                  value={serverConfig.maxPeersPerRoom ?? ""}
                  onChange={(e) =>
                    updateServerConfig({
                      maxPeersPerRoom: e.target.value
                        ? Number(e.target.value)
                        : undefined,
                    })
                  }
                  placeholder="8"
                  className="h-7 text-[11px] font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <Label className="text-xs">Trickle ICE</Label>
                <p className="text-[10.5px] text-muted-foreground">
                  Stream ICE candidates incrementally as gathered
                </p>
              </div>
              <Switch
                checked={serverConfig.trickleIce !== false}
                onCheckedChange={(checked) =>
                  updateServerConfig({ trickleIce: checked })
                }
              />
            </div>
          </div>

          {/* Signaling Auth, Reconnection & Heartbeat */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("signalingAdvanced")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>Signaling Auth, Reconnection & Heartbeat</span>
              {openSections.signalingAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.signalingAdvanced && (
              <div className="px-3 pb-3 pt-1 space-y-3 border-t border-border/50">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Auth Mode</Label>
                    <Select
                      value={serverConfig.auth?.mode || "none"}
                      onValueChange={(val: "none" | "bearer" | "query" | "cookie") =>
                        updateServerConfig({
                          auth: { ...serverConfig.auth, mode: val },
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="text-xs">
                          None
                        </SelectItem>
                        <SelectItem value="bearer" className="text-xs">
                          Bearer Token
                        </SelectItem>
                        <SelectItem value="query" className="text-xs">
                          Query Token
                        </SelectItem>
                        <SelectItem value="cookie" className="text-xs">
                          Session Cookie
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Connection Timeout (ms)</Label>
                    <Input
                      type="number"
                      min={1000}
                      value={serverConfig.connectionTimeoutMs ?? ""}
                      onChange={(e) =>
                        updateServerConfig({
                          connectionTimeoutMs: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      placeholder="15000"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                </div>

                {serverConfig.auth?.mode === "bearer" && (
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Token Header</Label>
                    <Input
                      value={serverConfig.auth?.tokenHeader || ""}
                      onChange={(e) =>
                        updateServerConfig({
                          auth: {
                            ...serverConfig.auth,
                            tokenHeader: e.target.value || undefined,
                          },
                        })
                      }
                      placeholder="Authorization"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                )}

                <div className="space-y-2 pt-1 border-t border-border/40">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Reconnection Policy</Label>
                    <Switch
                      checked={serverConfig.reconnection?.enabled !== false}
                      onCheckedChange={(checked) =>
                        updateServerConfig({
                          reconnection: {
                            ...serverConfig.reconnection,
                            enabled: checked,
                          },
                        })
                      }
                    />
                  </div>
                  {serverConfig.reconnection?.enabled !== false && (
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="space-y-1">
                        <Label className="text-[10px]">Max Attempts</Label>
                        <Input
                          type="number"
                          min={1}
                          value={serverConfig.reconnection?.maxAttempts ?? ""}
                          onChange={(e) =>
                            updateServerConfig({
                              reconnection: {
                                ...serverConfig.reconnection,
                                maxAttempts: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="5"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px]">Backoff (ms)</Label>
                        <Input
                          type="number"
                          min={100}
                          value={serverConfig.reconnection?.backoffMs ?? ""}
                          onChange={(e) =>
                            updateServerConfig({
                              reconnection: {
                                ...serverConfig.reconnection,
                                backoffMs: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="1000"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px]">Max Backoff</Label>
                        <Input
                          type="number"
                          min={500}
                          value={serverConfig.reconnection?.maxBackoffMs ?? ""}
                          onChange={(e) =>
                            updateServerConfig({
                              reconnection: {
                                ...serverConfig.reconnection,
                                maxBackoffMs: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="15000"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1 border-t border-border/40">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Heartbeat / Ping</Label>
                    <Switch
                      checked={Boolean(serverConfig.heartbeat?.enabled)}
                      onCheckedChange={(checked) =>
                        updateServerConfig({
                          heartbeat: {
                            ...serverConfig.heartbeat,
                            enabled: checked,
                          },
                        })
                      }
                    />
                  </div>
                  {serverConfig.heartbeat?.enabled && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="space-y-1">
                        <Label className="text-[10px]">Interval (ms)</Label>
                        <Input
                          type="number"
                          min={1000}
                          value={serverConfig.heartbeat?.intervalMs ?? ""}
                          onChange={(e) =>
                            updateServerConfig({
                              heartbeat: {
                                ...serverConfig.heartbeat,
                                intervalMs: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="25000"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px]">Timeout (ms)</Label>
                        <Input
                          type="number"
                          min={1000}
                          value={serverConfig.heartbeat?.timeoutMs ?? ""}
                          onChange={(e) =>
                            updateServerConfig({
                              heartbeat: {
                                ...serverConfig.heartbeat,
                                timeoutMs: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="5000"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Predefined Rooms */}
          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Label className="text-xs font-medium">Signaling Rooms</Label>
            <div className="flex flex-wrap gap-1.5">
              {(serverConfig.rooms || []).map((rm) => (
                <span
                  key={rm}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-500/15 text-teal-500 border border-teal-500/30 text-[11px] font-mono"
                >
                  @{rm}
                  <button
                    type="button"
                    onClick={() => {
                      const next = (serverConfig.rooms || []).filter(
                        (x) => x !== rm,
                      );
                      updateServerConfig({
                        rooms: next.length > 0 ? next : undefined,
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
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
                placeholder="e.g. lobby or room:conference"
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

          {/* Built-in Signaling Events */}
          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Label className="text-xs font-medium">
              Signaling Relay Handlers
            </Label>
            <div className="grid grid-cols-2 gap-1.5">
              {SERVER_BUILTIN_EVENTS.map((ev) => {
                const active = (serverConfig.builtInEvents || [
                  "offer",
                  "answer",
                  "ice-candidate",
                  "room-join",
                  "room-leave",
                  "peer-disconnect",
                ]).includes(ev);
                return (
                  <label
                    key={ev}
                    className="flex items-center gap-2 text-[11px] font-mono cursor-pointer"
                  >
                    <Checkbox
                      checked={active}
                      onCheckedChange={(checked) => {
                        const base = serverConfig.builtInEvents || [
                          ...SERVER_BUILTIN_EVENTS,
                        ];
                        const next = checked
                          ? Array.from(new Set([...base, ev]))
                          : base.filter((x) => x !== ev);
                        updateServerConfig({ builtInEvents: next });
                      }}
                    />
                    {ev}
                  </label>
                );
              })}
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Channels & Events */}
        <TabsContent value="contracts" className="space-y-5 pt-3">
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Server className="w-3.5 h-3.5 text-teal-500" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                Signaling & Media Server
              </span>
            </div>
            {renderContractCard({
              title: "Server Channels / Emitters (Outbound)",
              subtitle: "Service → Peer broadcasts (webrtcBroadcast / signaling)",
              placeholder: "e.g. stream.frame or room.state",
              inputValue: newEmitterName,
              onInputChange: setNewEmitterName,
              onAdd: handleAddEmitter,
              items: emitters,
              kind: "emitter",
              sectionId: "emitter",
              onDelete: (itemId) =>
                updateData({
                  rtcEmitters: emitters.filter((x) => x.id !== itemId),
                }),
              badgeClass: "bg-teal-500/15 text-teal-500",
            })}
            {renderContractCard({
              title: "Signaling & Server Consumers (Inbound)",
              subtitle: "Server handlers for offers, room joins, and data messages",
              placeholder: "e.g. room.join or offer",
              inputValue: newListenerName,
              onInputChange: setNewListenerName,
              onAdd: handleAddListener,
              items: listeners,
              kind: "consumer",
              sectionId: "listener",
              onDelete: (itemId) =>
                updateData({
                  rtcListeners: listeners.filter((x) => x.id !== itemId),
                }),
              badgeClass: "bg-violet-500/15 text-violet-400",
            })}
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                RTCPeerConnection (Client)
              </span>
            </div>
            {renderContractCard({
              title: "Peer Client Emitters (Outbound)",
              subtitle: "Client DataChannel sends & media actions wired from WebPage",
              placeholder: "e.g. chat.send or cursor.move",
              inputValue: newClientEmitterName,
              onInputChange: setNewClientEmitterName,
              onAdd: handleAddClientEmitter,
              items: clientEmitters,
              kind: "emitter",
              sectionId: "clientEmitter",
              onDelete: (itemId) =>
                updateData({
                  rtcClientEmitters: clientEmitters.filter(
                    (x) => x.id !== itemId,
                  ),
                }),
              badgeClass: "bg-sky-500/15 text-sky-400",
            })}
            {renderContractCard({
              title: "Peer Client Consumers (Inbound)",
              subtitle: "Client DataChannel, remote MediaTrack & peer lifecycle listeners",
              placeholder: "e.g. onRemoteTrack or chat.receive",
              inputValue: newClientListenerName,
              onInputChange: setNewClientListenerName,
              onAdd: handleAddClientListener,
              items: clientListeners,
              kind: "consumer",
              sectionId: "clientListener",
              onDelete: (itemId) =>
                updateData({
                  rtcClientListeners: clientListeners.filter(
                    (x) => x.id !== itemId,
                  ),
                }),
              badgeClass: "bg-emerald-500/15 text-emerald-400",
            })}
          </div>
        </TabsContent>

        {/* Tab 3: Peer Client & Media */}
        <TabsContent value="client" className="space-y-4 pt-3">
          <div className="flex items-center justify-between p-3 rounded-lg border border-border/60 bg-card/50">
            <div>
              <Label className="text-xs font-medium">Auto-Connect Peer</Label>
              <p className="text-[10.5px] text-muted-foreground">
                Join signaling & negotiate peer connection on page mount
              </p>
            </div>
            <Switch
              checked={clientConfig.autoConnect !== false}
              onCheckedChange={(checked) =>
                updateClientConfig({ autoConnect: checked })
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Peer Role</Label>
              <Select
                value={clientConfig.peerRole || "peer"}
                onValueChange={(val: "peer" | "initiator" | "responder") =>
                  updateClientConfig({ peerRole: val })
                }
              >
                <SelectTrigger className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="peer" className="text-xs">
                    Symmetric Peer
                  </SelectItem>
                  <SelectItem value="initiator" className="text-xs">
                    Initiator (Caller)
                  </SelectItem>
                  <SelectItem value="responder" className="text-xs">
                    Responder (Callee)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">DataChannel Label</Label>
              <Input
                value={clientConfig.dataChannelLabel || ""}
                onChange={(e) =>
                  updateClientConfig({
                    dataChannelLabel: e.target.value || undefined,
                  })
                }
                placeholder={DEFAULT_WEBRTC_DATA_CHANNEL_LABEL}
                className="text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">Signaling URL Override</Label>
              <Input
                value={clientConfig.urlOverride || ""}
                onChange={(e) =>
                  updateClientConfig({
                    urlOverride: e.target.value || undefined,
                  })
                }
                placeholder="wss://rtc.example.com"
                className="text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">ICE Candidate Pool Size</Label>
              <Input
                type="number"
                min={0}
                max={64}
                value={clientConfig.iceCandidatePoolSize ?? ""}
                onChange={(e) =>
                  updateClientConfig({
                    iceCandidatePoolSize: e.target.value
                      ? Number(e.target.value)
                      : undefined,
                  })
                }
                placeholder="4"
                className="text-xs font-mono"
              />
            </div>
          </div>

          {/* Peer Identity, Certificates & Security */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("peerAdvanced")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>Peer Identity, Certificates & DTLS</span>
              {openSections.peerAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.peerAdvanced && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border/50">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Peer ID Mode</Label>
                    <Select
                      value={clientConfig.peerIdMode || "auto"}
                      onValueChange={(val: "auto" | "auth-user" | "custom") =>
                        updateClientConfig({ peerIdMode: val })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto" className="text-xs">
                          Auto UUID
                        </SelectItem>
                        <SelectItem value="auth-user" className="text-xs">
                          Auth User ID
                        </SelectItem>
                        <SelectItem value="custom" className="text-xs">
                          Custom Prefix
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Peer Identity</Label>
                    <Input
                      value={clientConfig.peerIdentity || ""}
                      onChange={(e) =>
                        updateClientConfig({
                          peerIdentity: e.target.value || undefined,
                        })
                      }
                      placeholder="optional peerIdentity"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">DTLS Certificate</Label>
                    <Select
                      value={clientConfig.certificates?.[0]?.algorithm || "__default__"}
                      onValueChange={(val) =>
                        updateClientConfig({
                          certificates:
                            val === "__default__"
                              ? undefined
                              : [{ algorithm: val as "ECDSA" | "RSA" }],
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__default__" className="text-xs">
                          Browser Default
                        </SelectItem>
                        <SelectItem value="ECDSA" className="text-xs">
                          ECDSA (P-256)
                        </SelectItem>
                        <SelectItem value="RSA" className="text-xs">
                          RSA-2048
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">DTLS Role</Label>
                    <Select
                      value={clientConfig.encryption?.dtlsRole || "auto"}
                      onValueChange={(val: "auto" | "client" | "server") =>
                        updateClientConfig({
                          encryption: {
                            ...clientConfig.encryption,
                            dtlsRole: val,
                          },
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto" className="text-xs">
                          auto
                        </SelectItem>
                        <SelectItem value="client" className="text-xs">
                          client
                        </SelectItem>
                        <SelectItem value="server" className="text-xs">
                          server
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <Label className="text-xs">Require SRTP Encryption</Label>
                  <Switch
                    checked={clientConfig.encryption?.srtpRequired !== false}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        encryption: {
                          ...clientConfig.encryption,
                          srtpRequired: checked,
                        },
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* DataChannel Defaults */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("dataChannelDefaults")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>DataChannel Defaults</span>
              {openSections.dataChannelDefaults ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.dataChannelDefaults && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border/50">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Protocol</Label>
                    <Input
                      value={clientConfig.dataChannelDefaults?.protocol || ""}
                      onChange={(e) =>
                        updateClientConfig({
                          dataChannelDefaults: {
                            ...clientConfig.dataChannelDefaults,
                            protocol: e.target.value || undefined,
                          },
                        })
                      }
                      placeholder="json"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Binary Type</Label>
                    <Select
                      value={clientConfig.dataChannelDefaults?.binaryType || "arraybuffer"}
                      onValueChange={(val: "blob" | "arraybuffer") =>
                        updateClientConfig({
                          dataChannelDefaults: {
                            ...clientConfig.dataChannelDefaults,
                            binaryType: val,
                          },
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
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
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs">Negotiated</Label>
                    <p className="text-[10px] text-muted-foreground">
                      Manually negotiated channel with explicit ID
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(clientConfig.dataChannelDefaults?.negotiated)}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        dataChannelDefaults: {
                          ...clientConfig.dataChannelDefaults,
                          negotiated: checked,
                        },
                      })
                    }
                  />
                </div>
                {clientConfig.dataChannelDefaults?.negotiated && (
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Channel ID (0–65534)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={65534}
                      value={clientConfig.dataChannelDefaults?.id ?? ""}
                      onChange={(e) =>
                        updateClientConfig({
                          dataChannelDefaults: {
                            ...clientConfig.dataChannelDefaults,
                            id: e.target.value ? Number(e.target.value) : undefined,
                          },
                        })
                      }
                      placeholder="0"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Media & Data Capabilities */}
          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">
                Media & Data Capabilities
              </Label>
              <Badge variant="outline" className="text-[10px] font-mono">
                {clientConfig.mediaMode || "data"}
              </Badge>
            </div>
            <div className="space-y-2">
              {WEBRTC_MEDIA_CAPABILITIES.map((cap) => {
                const checked =
                  cap.id === "enableDataChannel"
                    ? clientConfig.enableDataChannel !== false
                    : Boolean(clientConfig[cap.id]);
                return (
                  <label
                    key={cap.id}
                    className="flex items-start gap-2 cursor-pointer"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(val) =>
                        updateClientConfig({ [cap.id]: Boolean(val) })
                      }
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium">{cap.label}</div>
                      <div className="text-[10.5px] text-muted-foreground">
                        {cap.desc}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Media Constraints, Devices & Screen Capture */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("media")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>Media Constraints, Devices & Tracks</span>
              {openSections.media ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.media && (
              <div className="px-3 pb-3 pt-1 space-y-3 border-t border-border/50">
                {/* Audio Constraints */}
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Audio Constraints
                  </Label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ["echoCancellation", "Echo Cancel"],
                        ["noiseSuppression", "Noise Supp."],
                        ["autoGainControl", "Auto Gain"],
                      ] as const
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                      >
                        <Checkbox
                          checked={clientConfig.audioConstraints?.[key] !== false}
                          onCheckedChange={(val) =>
                            updateClientConfig({
                              audioConstraints: {
                                ...clientConfig.audioConstraints,
                                [key]: Boolean(val),
                              },
                            })
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <Input
                    value={clientConfig.audioDeviceId || ""}
                    onChange={(e) =>
                      updateClientConfig({
                        audioDeviceId: e.target.value || undefined,
                      })
                    }
                    placeholder="Audio deviceId (default)"
                    className="h-7 text-[11px] font-mono"
                  />
                </div>

                {/* Video Constraints */}
                <div className="space-y-1.5 pt-1 border-t border-border/40">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Video Constraints
                  </Label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="space-y-1">
                      <Label className="text-[10px]">Width</Label>
                      <Input
                        type="number"
                        min={160}
                        value={clientConfig.videoConstraints?.width ?? ""}
                        onChange={(e) =>
                          updateClientConfig({
                            videoConstraints: {
                              ...clientConfig.videoConstraints,
                              width: e.target.value ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        placeholder="1280"
                        className="h-7 text-[11px] font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px]">Height</Label>
                      <Input
                        type="number"
                        min={120}
                        value={clientConfig.videoConstraints?.height ?? ""}
                        onChange={(e) =>
                          updateClientConfig({
                            videoConstraints: {
                              ...clientConfig.videoConstraints,
                              height: e.target.value ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        placeholder="720"
                        className="h-7 text-[11px] font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px]">FPS</Label>
                      <Input
                        type="number"
                        min={1}
                        max={120}
                        value={clientConfig.videoConstraints?.frameRate ?? ""}
                        onChange={(e) =>
                          updateClientConfig({
                            videoConstraints: {
                              ...clientConfig.videoConstraints,
                              frameRate: e.target.value ? Number(e.target.value) : undefined,
                            },
                          })
                        }
                        placeholder="30"
                        className="h-7 text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-1">
                      <Label className="text-[10px]">Facing Mode</Label>
                      <Select
                        value={clientConfig.videoConstraints?.facingMode || "user"}
                        onValueChange={(val: "user" | "environment") =>
                          updateClientConfig({
                            videoConstraints: {
                              ...clientConfig.videoConstraints,
                              facingMode: val,
                            },
                          })
                        }
                      >
                        <SelectTrigger className="h-7 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="user" className="text-xs">
                            user (front)
                          </SelectItem>
                          <SelectItem value="environment" className="text-xs">
                            environment (rear)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px]">Aspect Ratio</Label>
                      <Input
                        type="number"
                        step="0.01"
                        value={clientConfig.videoConstraints?.aspectRatio ?? ""}
                        onChange={(e) =>
                          updateClientConfig({
                            videoConstraints: {
                              ...clientConfig.videoConstraints,
                              aspectRatio: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            },
                          })
                        }
                        placeholder="1.77"
                        className="h-7 text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <Input
                    value={clientConfig.videoDeviceId || ""}
                    onChange={(e) =>
                      updateClientConfig({
                        videoDeviceId: e.target.value || undefined,
                      })
                    }
                    placeholder="Video deviceId (default)"
                    className="h-7 text-[11px] font-mono"
                  />
                </div>

                {/* Screen Capture */}
                <div className="space-y-1.5 pt-1 border-t border-border/40">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Screen Capture (getDisplayMedia)
                  </Label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-1">
                      <Label className="text-[10px]">Cursor</Label>
                      <Select
                        value={clientConfig.screenShareConstraints?.cursor || "always"}
                        onValueChange={(val: "always" | "motion" | "never") =>
                          updateClientConfig({
                            screenShareConstraints: {
                              ...clientConfig.screenShareConstraints,
                              cursor: val,
                            },
                          })
                        }
                      >
                        <SelectTrigger className="h-7 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="always" className="text-xs">
                            always
                          </SelectItem>
                          <SelectItem value="motion" className="text-xs">
                            motion
                          </SelectItem>
                          <SelectItem value="never" className="text-xs">
                            never
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px]">Screen FPS</Label>
                      <Input
                        type="number"
                        min={1}
                        max={60}
                        value={clientConfig.screenShareConstraints?.frameRate ?? ""}
                        onChange={(e) =>
                          updateClientConfig({
                            screenShareConstraints: {
                              ...clientConfig.screenShareConstraints,
                              frameRate: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            },
                          })
                        }
                        placeholder="30"
                        className="h-7 text-[11px] font-mono"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                    <Checkbox
                      checked={Boolean(clientConfig.screenShareConstraints?.audio)}
                      onCheckedChange={(val) =>
                        updateClientConfig({
                          screenShareConstraints: {
                            ...clientConfig.screenShareConstraints,
                            audio: Boolean(val),
                          },
                        })
                      }
                    />
                    Capture tab/system audio
                  </label>
                </div>

                {/* Track Handling & Permissions */}
                <div className="space-y-1.5 pt-1 border-t border-border/40">
                  <Label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Tracks & Permissions
                  </Label>
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                    <Checkbox
                      checked={clientConfig.trackHandling?.replaceTrackOnSwitch !== false}
                      onCheckedChange={(val) =>
                        updateClientConfig({
                          trackHandling: {
                            ...clientConfig.trackHandling,
                            replaceTrackOnSwitch: Boolean(val),
                          },
                        })
                      }
                    />
                    Use replaceTrack() when switching devices
                  </label>
                  <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                    <Checkbox
                      checked={clientConfig.permissions?.fallbackToDataOnly !== false}
                      onCheckedChange={(val) =>
                        updateClientConfig({
                          permissions: {
                            ...clientConfig.permissions,
                            fallbackToDataOnly: Boolean(val),
                          },
                        })
                      }
                    />
                    Fallback to DataChannel if mic/cam denied
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* RTP / Media Transmission */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("rtp")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>RTP / Media Transmission</span>
              {openSections.rtp ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.rtp && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border/50">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Transceiver Direction</Label>
                    <Select
                      value={clientConfig.rtpConfig?.transceiverDirection || "sendrecv"}
                      onValueChange={(
                        val: "sendrecv" | "sendonly" | "recvonly" | "inactive",
                      ) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            transceiverDirection: val,
                          },
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sendrecv" className="text-xs">
                          sendrecv
                        </SelectItem>
                        <SelectItem value="sendonly" className="text-xs">
                          sendonly
                        </SelectItem>
                        <SelectItem value="recvonly" className="text-xs">
                          recvonly
                        </SelectItem>
                        <SelectItem value="inactive" className="text-xs">
                          inactive
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10.5px]">Degradation</Label>
                    <Select
                      value={clientConfig.rtpConfig?.degradationPreference || "balanced"}
                      onValueChange={(
                        val: "maintain-framerate" | "maintain-resolution" | "balanced",
                      ) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            degradationPreference: val,
                          },
                        })
                      }
                    >
                      <SelectTrigger className="h-7 text-[11px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="balanced" className="text-xs">
                          balanced
                        </SelectItem>
                        <SelectItem value="maintain-framerate" className="text-xs">
                          maintain-framerate
                        </SelectItem>
                        <SelectItem value="maintain-resolution" className="text-xs">
                          maintain-resolution
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="space-y-1">
                    <Label className="text-[10px]">Max Bitrate (kbps)</Label>
                    <Input
                      type="number"
                      min={32}
                      value={clientConfig.rtpConfig?.maxBitrateKbps ?? ""}
                      onChange={(e) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            maxBitrateKbps: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          },
                        })
                      }
                      placeholder="1500"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px]">Max FPS</Label>
                    <Input
                      type="number"
                      min={1}
                      value={clientConfig.rtpConfig?.maxFramerate ?? ""}
                      onChange={(e) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            maxFramerate: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          },
                        })
                      }
                      placeholder="30"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px]">Scale Down</Label>
                    <Input
                      type="number"
                      min={1}
                      step="0.5"
                      value={clientConfig.rtpConfig?.scaleResolutionDownBy ?? ""}
                      onChange={(e) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            scaleResolutionDownBy: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          },
                        })
                      }
                      placeholder="1"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="space-y-1">
                    <Label className="text-[10px]">Audio Codecs</Label>
                    <Input
                      value={(clientConfig.rtpConfig?.preferredAudioCodecs || []).join(", ")}
                      onChange={(e) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            preferredAudioCodecs: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      placeholder="opus, G722"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px]">Video Codecs</Label>
                    <Input
                      value={(clientConfig.rtpConfig?.preferredVideoCodecs || []).join(", ")}
                      onChange={(e) =>
                        updateClientConfig({
                          rtpConfig: {
                            ...clientConfig.rtpConfig,
                            preferredVideoCodecs: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      placeholder="VP9, H264, AV1"
                      className="h-7 text-[11px] font-mono"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <Label className="text-xs">Enable Simulcast</Label>
                  <Switch
                    checked={Boolean(clientConfig.rtpConfig?.simulcast?.enabled)}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        rtpConfig: {
                          ...clientConfig.rtpConfig,
                          simulcast: {
                            ...clientConfig.rtpConfig?.simulcast,
                            enabled: checked,
                          },
                        },
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* Diagnostics & Recovery */}
          <div className="rounded-lg border border-border/60 bg-muted/20">
            <button
              type="button"
              onClick={() => toggleSection("diagnostics")}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-muted/40 rounded-lg"
            >
              <span>Diagnostics & Connection Recovery</span>
              {openSections.diagnostics ? (
                <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </button>
            {openSections.diagnostics && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border/50">
                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-xs">Stats Collection (getStats)</Label>
                    <p className="text-[10px] text-muted-foreground">
                      Collect RTT, packet loss, jitter & bitrate
                    </p>
                  </div>
                  <Switch
                    checked={Boolean(clientConfig.diagnostics?.statsEnabled)}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        diagnostics: {
                          ...clientConfig.diagnostics,
                          statsEnabled: checked,
                        },
                      })
                    }
                  />
                </div>
                {clientConfig.diagnostics?.statsEnabled && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px]">Interval (ms)</Label>
                        <Input
                          type="number"
                          min={250}
                          value={clientConfig.diagnostics?.statsIntervalMs ?? ""}
                          onChange={(e) =>
                            updateClientConfig({
                              diagnostics: {
                                ...clientConfig.diagnostics,
                                statsIntervalMs: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              },
                            })
                          }
                          placeholder="2000"
                          className="h-7 text-[11px] font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px]">Log Level</Label>
                        <Select
                          value={clientConfig.diagnostics?.logLevel || "info"}
                          onValueChange={(val: "debug" | "info" | "warn" | "error") =>
                            updateClientConfig({
                              diagnostics: {
                                ...clientConfig.diagnostics,
                                logLevel: val,
                              },
                            })
                          }
                        >
                          <SelectTrigger className="h-7 text-[11px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="debug" className="text-xs">
                              debug
                            </SelectItem>
                            <SelectItem value="info" className="text-xs">
                              info
                            </SelectItem>
                            <SelectItem value="warn" className="text-xs">
                              warn
                            </SelectItem>
                            <SelectItem value="error" className="text-xs">
                              error
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(["rtt", "packetLoss", "jitter", "bitrate"] as const).map(
                        (metric) => {
                          const list = clientConfig.diagnostics?.metrics || [
                            "rtt",
                            "packetLoss",
                            "jitter",
                            "bitrate",
                          ];
                          const checked = list.includes(metric);
                          return (
                            <label
                              key={metric}
                              className="flex items-center gap-1.5 text-[11px] font-mono cursor-pointer"
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(val) => {
                                  const next = val
                                    ? Array.from(new Set([...list, metric]))
                                    : list.filter((m) => m !== metric);
                                  updateClientConfig({
                                    diagnostics: {
                                      ...clientConfig.diagnostics,
                                      metrics: next,
                                    },
                                  });
                                }}
                              />
                              {metric}
                            </label>
                          );
                        },
                      )}
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-border/40">
                  <Label className="text-xs">ICE Restart on Failure</Label>
                  <Switch
                    checked={clientConfig.recovery?.iceRestartOnFail !== false}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        recovery: {
                          ...clientConfig.recovery,
                          iceRestartOnFail: checked,
                        },
                      })
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Auto-Reconnect on Disconnect</Label>
                  <Switch
                    checked={clientConfig.recovery?.reconnectOnDisconnect !== false}
                    onCheckedChange={(checked) =>
                      updateClientConfig({
                        recovery: {
                          ...clientConfig.recovery,
                          reconnectOnDisconnect: checked,
                        },
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          {/* PeerConnection Built-in Events */}
          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Label className="text-xs font-medium">
              RTCPeerConnection Lifecycle Events
            </Label>
            <div className="grid grid-cols-2 gap-1.5">
              {CLIENT_BUILTIN_EVENTS.map((ev) => {
                const active = (clientConfig.events || [
                  "datachannel",
                  "track",
                  "icecandidate",
                  "connectionstatechange",
                ]).includes(ev);
                return (
                  <label
                    key={ev}
                    className="flex items-center gap-2 text-[11px] font-mono cursor-pointer"
                  >
                    <Checkbox
                      checked={active}
                      onCheckedChange={(checked) => {
                        const base = clientConfig.events || [
                          "datachannel",
                          "track",
                          "icecandidate",
                          "connectionstatechange",
                        ];
                        const next = checked
                          ? Array.from(new Set([...base, ev]))
                          : base.filter((x) => x !== ev);
                        updateClientConfig({ events: next });
                      }}
                    />
                    {ev}
                  </label>
                );
              })}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};
