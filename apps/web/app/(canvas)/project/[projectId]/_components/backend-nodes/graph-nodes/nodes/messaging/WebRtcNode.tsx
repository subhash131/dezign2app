import React, { useState } from "react";
import { Handle, NodeProps, Position } from "@xyflow/react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Plus,
  Server,
  Settings,
  Shield,
  Trash,
  Video,
} from "lucide-react";
import {
  BackendNode,
  WebRtcEmitterItem,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
import type {
  WebRtcSectionDataKey,
  WebRtcSectionDescriptor,
  WebRtcSectionId,
  WebRtcSectionItemLike,
} from "@workspace/types";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
  DEFAULT_WEBRTC_STUN_SERVER,
  WEBRTC_DEFAULT_PATHS,
  WEBRTC_SECTION_METADATA,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  getWebRtcEmitterValidationIssues,
  getWebRtcListenerValidationIssues,
  useNodePipelineError,
} from "@/lib/utils/pipelineValidation";
import {
  NodeHeader,
  WebSocketSubHandles,
  generateId,
  getSimulationNodeBorderClass,
  useSimulationNodeState,
} from "../../common";
import { LocalInput } from "../../common/LocalInput";
import { syncServiceWebRtcListenerEdge } from "../compute/serviceWebRtcUtils";

type SectionItemLike = WebRtcSectionItemLike<
  NonNullable<WebRtcListenerItem["pipelineSteps"]>[number]
>;
type SectionDescriptor = WebRtcSectionDescriptor<SectionItemLike>;

export const WebRtcNode = React.memo(
  ({ id, data, selected }: NodeProps<BackendNode>) => {
    const updateNode = useBackendCanvasStore((s) => s.updateNode);
    const setActiveConfigItem = useBackendCanvasStore(
      (s) => s.setActiveConfigItem,
    );
    const nodes = useBackendCanvasStore((s) => s.nodes);
    const edges = useBackendCanvasStore((s) => s.edges);
    const simulation = useSimulationNodeState(id);
    const hasNodePipelineError = useNodePipelineError(id);
    const borderClass = getSimulationNodeBorderClass(
      simulation,
      Boolean(selected),
    );

    const [showServerConfig, setShowServerConfig] = useState(false);
    const [showClientConfig, setShowClientConfig] = useState(false);
    const [editingItem, setEditingItem] = useState<{
      sectionId: WebRtcSectionId;
      id: string;
      name: string;
    } | null>(null);

    const topology = data.topology === "sfu" ? "sfu" : "mesh";
    const signalingTransport =
      data.signalingTransport === "http-sse" ? "http-sse" : "websocket";
    const attachMode =
      data.attachMode === "standalone" ? "standalone" : "attach";
    const emitters: WebRtcEmitterItem[] = data.rtcEmitters || [];
    const listeners: WebRtcListenerItem[] = data.rtcListeners || [];
    const clientEmitters: WebRtcEmitterItem[] = data.rtcClientEmitters || [];
    const clientListeners: WebRtcListenerItem[] = data.rtcClientListeners || [];
    const serverConfig = data.rtcServerConfig || {};
    const clientConfig = data.rtcClientConfig || {};
    const defaultPath = WEBRTC_DEFAULT_PATHS[signalingTransport];
    const mountPath = serverConfig.path || defaultPath;
    const iceServers =
      serverConfig.iceServers && serverConfig.iceServers.length > 0
        ? serverConfig.iceServers
        : [{ urls: DEFAULT_WEBRTC_STUN_SERVER }];

    const getItemValidationIssues = (
      desc: SectionDescriptor,
      item: SectionItemLike,
    ): string[] => {
      if (desc.rowKindLabel === "consumer") {
        const isClient = desc.sectionId === "clientListener";
        return getWebRtcListenerValidationIssues(
          item as WebRtcListenerItem,
          {
            nodeId: id,
            role: isClient ? "client" : "server",
            allNodes: nodes,
            allEdges: edges,
            counterpartyEmitters: isClient ? emitters : clientEmitters,
          },
        );
      }
      return getWebRtcEmitterValidationIssues(
        item as WebRtcEmitterItem,
        {
          role: desc.sectionId === "clientEmitter" ? "client" : "server",
        },
      );
    };

    const hasItemValidationError =
      emitters.some((em) =>
        getWebRtcEmitterValidationIssues(em, { role: "server" }).length > 0,
      ) ||
      clientEmitters.some((em) =>
        getWebRtcEmitterValidationIssues(em, { role: "client" }).length > 0,
      ) ||
      listeners.some((ls) =>
        getWebRtcListenerValidationIssues(ls, {
          nodeId: id,
          role: "server",
          allNodes: nodes,
          allEdges: edges,
          counterpartyEmitters: clientEmitters,
        }).length > 0,
      ) ||
      clientListeners.some((ls) =>
        getWebRtcListenerValidationIssues(ls, {
          nodeId: id,
          role: "client",
          allNodes: nodes,
          allEdges: edges,
          counterpartyEmitters: emitters,
        }).length > 0,
      );

    const hasAnyError = hasNodePipelineError || hasItemValidationError;

    const serviceNodes = nodes.filter((n) => n.type === "service");
    const hostService = data.hostServiceNodeId
      ? serviceNodes.find((s) => s.id === data.hostServiceNodeId)
      : undefined;

    const updateData = (patch: Partial<BackendNode["data"]>) => {
      updateNode(id, {
        data: {
          ...data,
          ...patch,
        },
      });
    };

    const serverSections: SectionDescriptor[] = [
      {
        ...WEBRTC_SECTION_METADATA.emitter,
        title: "Channels / Emitters (Outbound)",
        placeholder: "e.g. stream.frame",
        emptyText:
          "No server channels. Click + to define outbound DataChannel / signaling emits.",
        addTitle: "Add Server WebRTC Channel",
        inHandleTitle: (name) =>
          `Connect endpoint/event to emit "${name || "channel"}" over WebRTC`,
        outHandleTitle: (name) =>
          `Map server WebRTC emit "${name || "channel"}" to client consumer or WebPage`,
      },
      {
        ...WEBRTC_SECTION_METADATA.listener,
        title: "Signaling & Consumers (Inbound)",
        placeholder: "e.g. room.join or offer",
        emptyText:
          "No server signaling listeners. Click + to handle offers, rooms, or messages.",
        addTitle: "Add Server WebRTC Listener",
        inHandleTitle: (name) =>
          `Map client channel to server WebRTC listener "${name || "event"}"`,
        outHandleTitle: (name) =>
          `Connect server WebRTC listener "${name || "event"}" to Service handler`,
      },
    ];

    const clientSections: SectionDescriptor[] = [
      {
        ...WEBRTC_SECTION_METADATA.clientEmitter,
        title: "Peer Emitters (Outbound)",
        placeholder: "e.g. chat.send or shareScreen",
        emptyText:
          "No peer emitters. Click + to define client DataChannel / media triggers.",
        addTitle: "Add Peer Client Emitter",
        inHandleTitle: (name) =>
          `Connect WebPage action to peer emit "${name || "channel"}"`,
        outHandleTitle: (name) =>
          `Map peer emit "${name || "channel"}" to server listener or handler`,
      },
      {
        ...WEBRTC_SECTION_METADATA.clientListener,
        title: "Peer Consumers (Inbound)",
        placeholder: "e.g. remoteStream or data.message",
        emptyText:
          "No peer consumers. Click + to handle incoming tracks, channels, or peer events.",
        addTitle: "Add Peer Client Consumer",
        inHandleTitle: (name) =>
          `Map server channel to peer consumer "${name || "event"}"`,
        outHandleTitle: (name) =>
          `Connect peer consumer "${name || "event"}" to WebPage, Store, or Service`,
      },
    ];

    const getItemsForKey = (
      dataKey: WebRtcSectionDataKey,
    ): SectionItemLike[] => {
      switch (dataKey) {
        case "rtcEmitters":
          return emitters;
        case "rtcListeners":
          return listeners;
        case "rtcClientEmitters":
          return clientEmitters;
        case "rtcClientListeners":
          return clientListeners;
      }
    };

    const handleAddItem = (desc: SectionDescriptor) => {
      const newId = `${desc.idPrefix}${generateId()}`;
      if (desc.dataKey === "rtcEmitters") {
        const created: WebRtcEmitterItem = {
          id: newId,
          name: "",
          channelKind: "data_channel",
          dataChannelLabel:
            clientConfig.dataChannelLabel || DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
          ordered: true,
        };
        updateData({ rtcEmitters: [...emitters, created] });
      } else if (desc.dataKey === "rtcClientEmitters") {
        const created: WebRtcEmitterItem = {
          id: newId,
          name: "",
          channelKind: "data_channel",
          dataChannelLabel:
            clientConfig.dataChannelLabel || DEFAULT_WEBRTC_DATA_CHANNEL_LABEL,
          ordered: true,
        };
        updateData({ rtcClientEmitters: [...clientEmitters, created] });
      } else if (desc.dataKey === "rtcListeners") {
        const created: WebRtcListenerItem = {
          id: newId,
          name: "",
          listenerMode: "message",
          channelKind: "signaling",
        };
        updateData({ rtcListeners: [...listeners, created] });
      } else {
        const created: WebRtcListenerItem = {
          id: newId,
          name: "",
          listenerMode: "message",
          channelKind: "data_channel",
        };
        updateData({ rtcClientListeners: [...clientListeners, created] });
      }
      setEditingItem({ sectionId: desc.sectionId, id: newId, name: "" });
    };

    const handleSaveItemName = (
      desc: SectionDescriptor,
      itemId: string,
      rawName: string,
    ) => {
      const trimmed = rawName.trim();
      const list = getItemsForKey(desc.dataKey);
      const target = list.find((item) => item.id === itemId);
      if (!target) {
        setEditingItem(null);
        return;
      }
      if (!trimmed) {
        if (!target.name) {
          updateData({
            [desc.dataKey]: list.filter((item) => item.id !== itemId),
          });
        }
        setEditingItem(null);
        return;
      }
      const wasEmpty = !target.name;
      updateData({
        [desc.dataKey]: list.map((item) =>
          item.id === itemId ? { ...item, name: trimmed } : item,
        ),
      });
      setEditingItem(null);
      if (
        wasEmpty &&
        desc.dataKey === "rtcListeners" &&
        attachMode !== "standalone" &&
        data.hostServiceNodeId
      ) {
        syncServiceWebRtcListenerEdge({
          serviceNodeId: data.hostServiceNodeId,
          serviceListenerId: `rtcl-${id}-${itemId}`,
          webrtcNodeId: id,
          webrtcListenerId: itemId,
          isClientListener: false,
        });
      }
      if (wasEmpty) {
        setActiveConfigItem({
          type: "webRtcEvent",
          id: itemId,
          nodeId: id,
          sectionId: desc.sectionId,
        });
      }
    };

    const handleDeleteItem = (desc: SectionDescriptor, itemId: string) => {
      const store = useBackendCanvasStore.getState();
      const list = getItemsForKey(desc.dataKey);
      updateData({
        [desc.dataKey]: list.filter((item) => item.id !== itemId),
      });
      store.edges
        .filter(
          (e) =>
            (e.target === id &&
              e.targetHandle === `${desc.inHandlePrefix}${itemId}`) ||
            (e.source === id &&
              e.sourceHandle === `${desc.outHandlePrefix}${itemId}`),
        )
        .forEach((e) => store.deleteEdge(e.id));
    };

    const renderSection = (desc: SectionDescriptor) => {
      const items = getItemsForKey(desc.dataKey);
      return (
        <div key={desc.sectionId} className="flex flex-col">
          <div className="px-3 py-1 border-b text-[10px] font-bold uppercase tracking-wider flex justify-between items-center group/rtc-hdr bg-secondary/40 text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <span>{desc.title}</span>
              {items.length > 0 && (
                <span className="text-[9px] px-1 rounded-full font-mono bg-secondary text-muted-foreground">
                  {items.length}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleAddItem(desc)}
              className="opacity-0 group-hover/rtc-hdr:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
              title={desc.addTitle}
            >
              <Plus size={12} />
            </button>
          </div>
          <div className="flex flex-col">
            {items.length === 0 ? (
              <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic border-b">
                {desc.emptyText}
              </div>
            ) : (
              items.map((item) => {
                const isEditing =
                  editingItem?.sectionId === desc.sectionId &&
                  editingItem.id === item.id;
                const badgeText =
                  desc.rowKindLabel === "emitter"
                    ? item.channelKind === "media_track"
                      ? "media"
                      : item.channelKind === "signaling"
                        ? "sig"
                        : "dc"
                    : item.listenerMode || "msg";
                const validationIssues = getItemValidationIssues(desc, item);
                const hasItemError = validationIssues.length > 0;
                const errorTooltip = validationIssues.join("\n");
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-col border-b text-xs relative group/row transition-colors nodrag",
                      hasItemError
                        ? "bg-destructive/5 hover:bg-destructive/10"
                        : "hover:bg-secondary/20",
                    )}
                  >
                    <div className="flex items-center justify-between px-3 py-1.5 relative">
                      <Handle
                        type="target"
                        position={Position.Left}
                        id={`${desc.inHandlePrefix}${item.id}`}
                        className={cn(
                          CANVAS_ROW_HANDLE_CLASS,
                          CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                          "!border-2 !border-background",
                          hasItemError ? "!bg-destructive" : "!bg-teal-500",
                        )}
                        style={{ top: "50%" }}
                        title={desc.inHandleTitle(item.name || "")}
                      />

                      {isEditing ? (
                        <div
                          className="flex items-center gap-1 w-full"
                          onBlur={(e) => {
                            const related = e.relatedTarget as HTMLElement | null;
                            if (!e.currentTarget.contains(related)) {
                              handleSaveItemName(
                                desc,
                                item.id,
                                editingItem?.name || "",
                              );
                            }
                          }}
                        >
                          <LocalInput
                            value={editingItem?.name || ""}
                            debounceMs={0}
                            onChange={(e) =>
                              setEditingItem({
                                sectionId: desc.sectionId,
                                id: item.id,
                                name: e.target.value,
                              })
                            }
                            className="h-6 text-xs font-mono flex-1"
                            placeholder={desc.placeholder}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                handleSaveItemName(
                                  desc,
                                  item.id,
                                  e.currentTarget.value,
                                );
                              } else if (e.key === "Escape") {
                                if (!item.name) handleDeleteItem(desc, item.id);
                                setEditingItem(null);
                              }
                            }}
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-6 w-6 shrink-0"
                            onClick={() =>
                              handleSaveItemName(
                                desc,
                                item.id,
                                editingItem?.name || "",
                              )
                            }
                          >
                            <Check size={12} />
                          </Button>
                        </div>
                      ) : (
                        <>
                          <div
                            className="flex items-center gap-1.5 overflow-hidden flex-1 cursor-pointer"
                            onClick={() =>
                              setActiveConfigItem({
                                type: "webRtcEvent",
                                id: item.id,
                                nodeId: id,
                                sectionId: desc.sectionId,
                              })
                            }
                          >
                            <span
                              className={cn(
                                "text-[8px] font-bold px-1 py-0.2 rounded border font-mono uppercase shrink-0 transition-colors",
                                hasItemError
                                  ? "bg-destructive/20 text-destructive border-destructive/40 shadow-sm"
                                  : "bg-secondary/60 text-muted-foreground border-border",
                              )}
                            >
                              {badgeText}
                            </span>
                            <span
                              className={cn(
                                "font-mono text-xs truncate font-medium cursor-text hover:underline transition-colors",
                                hasItemError && "text-destructive font-semibold",
                              )}
                              title={
                                hasItemError ? errorTooltip : "Click to rename"
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingItem({
                                  sectionId: desc.sectionId,
                                  id: item.id,
                                  name: item.name || "",
                                });
                              }}
                            >
                              {item.name || "stream"}
                            </span>
                            {item.rooms && item.rooms.length > 0 && (
                              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-secondary text-muted-foreground truncate max-w-[72px]">
                                @{item.rooms[0]}
                              </span>
                            )}
                            {hasItemError && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse shrink-0"
                                title={errorTooltip}
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0 mr-1">
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveConfigItem({
                                  type: "webRtcEvent",
                                  id: item.id,
                                  nodeId: id,
                                  sectionId: desc.sectionId,
                                });
                              }}
                              title={`Configure WebRTC ${desc.rowKindLabel}`}
                            >
                              <Settings size={11} />
                            </button>
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteItem(desc, item.id);
                              }}
                              title={`Delete ${desc.rowKindLabel}`}
                            >
                              <Trash size={11} />
                            </button>
                          </div>
                        </>
                      )}

                      <Handle
                        type="source"
                        position={Position.Right}
                        id={`${desc.outHandlePrefix}${item.id}`}
                        className={cn(
                          CANVAS_ROW_HANDLE_CLASS,
                          CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                          "!border-2 !border-background",
                          hasItemError ? "!bg-destructive" : "!bg-teal-500",
                        )}
                        style={{ top: "50%" }}
                        title={desc.outHandleTitle(item.name || "")}
                      />
                    </div>

                    {desc.rowKindLabel === "consumer" &&
                      item.pipelineSteps &&
                      item.pipelineSteps.length > 0 && (
                        <div className="pb-1.5 pr-3">
                          <WebSocketSubHandles
                            pipelineSteps={item.pipelineSteps}
                            nodeId={id}
                            itemType="webRtcEvent"
                            itemId={item.id}
                            sectionId={desc.sectionId}
                          />
                        </div>
                      )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      );
    };

    return (
      <div
        className={cn(
          "shadow-md rounded-xl bg-card border-2 min-w-[295px] max-w-[375px] flex flex-col transition-all duration-300 relative group",
          !simulation.hasRun && hasAnyError
            ? cn(
                "border-destructive/80 ring-1 ring-destructive/30 shadow-destructive/5",
                selected && "ring-2 ring-destructive/60 border-destructive",
              )
            : borderClass,
        )}
      >
        <Handle
          type="target"
          position={Position.Left}
          id="webrtc-node-in"
          className={cn(
            CANVAS_HANDLE_CLASS,
            CANVAS_HANDLE_LEFT_OFFSET_CLASS,
            "!bg-teal-500 rounded-full !border-2 !border-background",
          )}
          style={{ top: "20px" }}
          title="Connect endpoint for WebRTC signaling, ICE, and peer room operations"
        />

        <NodeHeader
          id={id}
          data={data}
          nodeType="webrtc"
          icon={Video}
          title="WebRTC"
          colorClass="bg-teal-500/10 text-teal-600 dark:text-teal-400"
          selected={selected}
          badges={
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 font-mono font-medium bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-500/30"
              title={`Topology: ${topology.toUpperCase()}, Signaling: ${signalingTransport}, Path: ${mountPath}`}
            >
              {topology.toUpperCase()} ·{" "}
              {attachMode === "standalone"
                ? `:${data.port || "8086"}`
                : hostService?.data?.label || "Attach"}
            </Badge>
          }
          rightElement={
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveConfigItem({
                  type: "webrtc",
                  id,
                  nodeId: id,
                });
              }}
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all cursor-pointer flex items-center justify-center text-[10px]"
              title="Configure WebRTC Signaling, ICE Servers & Peer Media"
            >
              <Settings size={13} />
            </button>
          }
        />

        {/* Host / Signaling Strip */}
        <div
          className="px-3 py-1.5 bg-secondary/20 border-b border-border/50 flex items-center justify-between gap-2 text-[10px] cursor-pointer hover:bg-secondary/40 transition-colors"
          onClick={() =>
            setActiveConfigItem({ type: "webrtc", id, nodeId: id })
          }
        >
          <span className="flex items-center gap-1 text-muted-foreground truncate">
            <Server size={10} className="text-muted-foreground shrink-0" />
            {attachMode === "standalone" ? (
              <span>
                Standalone{" "}
                <strong className="font-mono text-foreground">
                  :{data.port || "8086"}
                </strong>
              </span>
            ) : hostService ? (
              <span>
                Signaling on{" "}
                <strong className="text-foreground">
                  {hostService.data?.label || "Service"}
                </strong>
              </span>
            ) : (
              <span className="text-amber-500 font-medium">
                Select host Service or wire an endpoint
              </span>
            )}
          </span>
          <span className="font-mono text-[9.5px] text-muted-foreground shrink-0">
            {mountPath}
          </span>
        </div>

        {/* ICE & Media Capabilities Strip */}
        <div
          className="px-3 py-1 bg-teal-500/5 border-b border-border/50 flex items-center justify-between gap-2 text-[9.5px] cursor-pointer hover:bg-teal-500/10 transition-colors"
          onClick={() =>
            setActiveConfigItem({
              type: "webrtc",
              id,
              nodeId: id,
              sectionId: "server",
            })
          }
        >
          <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400 font-mono truncate">
            <Shield size={9} className="shrink-0" />
            {iceServers.length} ICE ({iceServers.some((s) => s.urls.startsWith("turn")) ? "STUN+TURN" : "STUN"})
          </span>
          <span className="font-mono text-muted-foreground uppercase">
            {clientConfig.mediaMode || "data"} · {clientConfig.peerRole || "peer"}
          </span>
        </div>

        {/* Description */}
        <div className="px-3 py-2 bg-secondary/5 border-b nodrag">
          <Textarea
            className="min-h-[20px] text-xs bg-transparent border-none shadow-none p-1 resize-none focus-visible:ring-0 placeholder:text-muted-foreground/50"
            placeholder="description"
            value={data.description || ""}
            onChange={(e) => updateData({ description: e.target.value })}
          />
        </div>

        {/* Group 1: WebRTC Peer Client */}
        <div className="px-3 py-1 bg-secondary/60 border-b flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-foreground">
            <Globe size={10} className="shrink-0 text-muted-foreground" />
            RTCPeerConnection (Client)
          </span>
          <span className="text-[9px] font-mono text-muted-foreground">
            {clientEmitters.length}E · {clientListeners.length}C
          </span>
        </div>
        {clientSections.map(renderSection)}

        {/* Group 2: Signaling & Server Relay */}
        <div className="px-3 py-1 bg-secondary/60 border-b flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-foreground">
            <Server size={10} className="shrink-0 text-muted-foreground" />
            Signaling & Media Server
          </span>
          <span className="text-[9px] font-mono text-muted-foreground">
            {emitters.length}E · {listeners.length}C
          </span>
        </div>
        {serverSections.map(renderSection)}

        {/* Collapsible Quick Client Config */}
        <div className="flex flex-col nodrag border-b">
          <div
            className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-secondary/40 transition-colors"
            onClick={() => setShowClientConfig(!showClientConfig)}
          >
            <span>Peer Client Config</span>
            {showClientConfig ? (
              <ChevronUp size={12} />
            ) : (
              <ChevronDown size={12} />
            )}
          </div>
          {showClientConfig && (
            <div className="px-3 py-2 flex flex-col gap-1.5 border-t bg-secondary/5 text-[10.5px]">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Peer Role</span>
                <span className="font-mono text-foreground">
                  {clientConfig.peerRole || "peer"}
                </span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>DataChannel</span>
                <span className="font-mono text-foreground">
                  {clientConfig.enableDataChannel === false
                    ? "disabled"
                    : clientConfig.dataChannelLabel ||
                      DEFAULT_WEBRTC_DATA_CHANNEL_LABEL}
                </span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Media / Video</span>
                <span className="font-mono text-foreground">
                  {clientConfig.videoConstraints?.width || 1280}×
                  {clientConfig.videoConstraints?.height || 720} @{" "}
                  {clientConfig.videoConstraints?.frameRate || 30}fps
                </span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>ICE Policy / Stats</span>
                <span className="font-mono text-foreground">
                  {serverConfig.iceTransportPolicy || "all"} ·{" "}
                  {clientConfig.diagnostics?.statsEnabled ? "getStats" : "no-stats"}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setActiveConfigItem({
                    type: "webrtc",
                    id,
                    nodeId: id,
                    sectionId: "client",
                  })
                }
                className="mt-0.5 text-left text-[10px] font-medium text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
              >
                Open Peer Client & Media Settings →
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Quick Signaling & ICE Config */}
        <div className="flex flex-col nodrag rounded-b-xl">
          <div
            className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-secondary/40 transition-colors rounded-b-xl"
            onClick={() => setShowServerConfig(!showServerConfig)}
          >
            <span>Signaling & ICE Config</span>
            {showServerConfig ? (
              <ChevronUp size={12} />
            ) : (
              <ChevronDown size={12} />
            )}
          </div>
          {showServerConfig && (
            <div className="px-3 py-2 flex flex-col gap-2 border-t bg-secondary/5 rounded-b-xl">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Topology
                </span>
                <Select
                  value={topology}
                  onValueChange={(val: "mesh" | "sfu") =>
                    updateData({ topology: val })
                  }
                >
                  <SelectTrigger className="h-6 w-32 text-[11px] bg-background">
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
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Signaling Path
                </span>
                <Input
                  className="h-6 w-32 text-[11px] text-right font-mono bg-background"
                  value={serverConfig.path || ""}
                  placeholder={defaultPath}
                  onChange={(e) =>
                    updateData({
                      rtcServerConfig: {
                        ...serverConfig,
                        path: e.target.value || undefined,
                      },
                    })
                  }
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                <span>Auth / Trickle ICE</span>
                <span className="font-mono text-foreground">
                  {serverConfig.auth?.mode || "none"} ·{" "}
                  {serverConfig.trickleIce !== false ? "trickle" : "non-trickle"}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  },
);
WebRtcNode.displayName = "WebRtcNode";
