import React, { useState } from "react";
import { Handle, NodeProps, Position } from "@xyflow/react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Plus,
  Radio,
  Server,
  Settings,
  Trash,
} from "lucide-react";
import {
  BackendNode,
  WebSocketEmitterItem,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import type {
  WebSocketSectionDataKey,
  WebSocketSectionDescriptor,
  WebSocketSectionId,
  WebSocketSectionItemLike,
} from "@workspace/types";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  WEBSOCKET_SECTION_METADATA,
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
  getWebSocketEmitterValidationIssues,
  getWebSocketListenerValidationIssues,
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
import { syncServiceWsListenerEdge } from "../compute/serviceWebSocketUtils";
import { cleanupWebSocketListenerCanvasEffects } from "../../../../config-sidebar/pipeline-step-editor/pipelineStepCanvasCleanup";

type SectionItemLike = WebSocketSectionItemLike<
  NonNullable<WebSocketListenerItem["pipelineSteps"]>[number]
> & {
  eventName?: string;
  eventNames?: string[];
  sourceEmitterId?: string;
};
type SectionDescriptor = WebSocketSectionDescriptor<SectionItemLike>;

export const WebSocketNode = React.memo(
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
      sectionId: WebSocketSectionId;
      id: string;
      name: string;
    } | null>(null);

    const engine = data.engine === "socket.io" ? "socket.io" : "ws";
    const attachMode =
      data.attachMode === "standalone" ? "standalone" : "attach";
    const emitters: WebSocketEmitterItem[] = data.emitters || [];
    const listeners: WebSocketListenerItem[] = data.listeners || [];
    const clientEmitters: WebSocketEmitterItem[] = data.clientEmitters || [];
    const clientListeners: WebSocketListenerItem[] = data.clientListeners || [];
    const serverConfig = data.serverConfig || {};
    const clientConfig = data.clientConfig || {};
    const defaultPath = engine === "ws" ? "/ws" : "/socket.io";
    const mountPath = serverConfig.path || defaultPath;

    const getItemValidationIssues = (
      desc: SectionDescriptor,
      item: SectionItemLike,
    ): string[] => {
      if (desc.rowKindLabel === "consumer") {
        const isClient = desc.sectionId === "clientListener";
        return getWebSocketListenerValidationIssues(
          item as WebSocketListenerItem,
          {
            nodeId: id,
            role: isClient ? "client" : "server",
            engine,
            allNodes: nodes,
            allEdges: edges,
            counterpartyEmitters: isClient ? emitters : clientEmitters,
          },
        );
      }
      return getWebSocketEmitterValidationIssues(
        item as WebSocketEmitterItem,
        {
          role: desc.sectionId === "clientEmitter" ? "client" : "server",
        },
      );
    };

    const hasItemValidationError =
      emitters.some((em) =>
        getWebSocketEmitterValidationIssues(em, { role: "server" }).length > 0,
      ) ||
      clientEmitters.some((em) =>
        getWebSocketEmitterValidationIssues(em, { role: "client" }).length > 0,
      ) ||
      listeners.some((ls) =>
        getWebSocketListenerValidationIssues(ls, {
          nodeId: id,
          role: "server",
          engine,
          allNodes: nodes,
          allEdges: edges,
          counterpartyEmitters: clientEmitters,
        }).length > 0,
      ) ||
      clientListeners.some((ls) =>
        getWebSocketListenerValidationIssues(ls, {
          nodeId: id,
          role: "client",
          engine,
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
        ...WEBSOCKET_SECTION_METADATA.emitter,
        title: "Emitters (Outbound)",
        placeholder: "e.g. chat.message",
        emptyText:
          "No server emitters. Click + to define outbound server events.",
        addTitle: "Add Server Emitter Event",
        inHandleTitle: (name) =>
          `Connect endpoint/event to emit "${name || "event"}" from server`,
        outHandleTitle: (name) =>
          `Map server emit "${name || "event"}" to client consumer or WebPage`,
      },
      {
        ...WEBSOCKET_SECTION_METADATA.listener,
        title: "Consumers (Inbound)",
        placeholder: "e.g. typing.start",
        emptyText:
          "No server consumers. Click + to define inbound server listeners.",
        addTitle: "Add Server Consumer (Listener)",
        inHandleTitle: (name) =>
          `Map client emitter to server listener "${name || "event"}"`,
        outHandleTitle: (name) =>
          `Connect server listener "${name || "event"}" to handler endpoint/service`,
      },
    ];

    const clientSections: SectionDescriptor[] = [
      {
        ...WEBSOCKET_SECTION_METADATA.clientEmitter,
        title: "Emitters (Outbound)",
        placeholder: "e.g. room.join",
        emptyText:
          "No client emitters. Click + to define client-to-server emits.",
        addTitle: "Add Client Emitter Event",
        inHandleTitle: (name) =>
          `Connect WebPage action or Service to client emit "${name || "event"}"`,
        outHandleTitle: (name) =>
          `Map client emit "${name || "event"}" to server consumer or endpoint`,
      },
      {
        ...WEBSOCKET_SECTION_METADATA.clientListener,
        title: "Consumers (Inbound)",
        placeholder: "e.g. notification.new",
        emptyText:
          "No client consumers. Click + to define client-side listeners.",
        addTitle: "Add Client Consumer (Listener)",
        inHandleTitle: (name) =>
          `Map server emitter to client consumer "${name || "event"}"`,
        outHandleTitle: (name) =>
          `Connect client consumer "${name || "event"}" to WebPage, Store, or Service`,
      },
    ];

    const getItemsForKey = (
      dataKey: WebSocketSectionDataKey,
    ): SectionItemLike[] => {
      switch (dataKey) {
        case "emitters":
          return emitters;
        case "listeners":
          return listeners;
        case "clientEmitters":
          return clientEmitters;
        case "clientListeners":
          return clientListeners;
      }
    };

    const handleAddItem = (desc: SectionDescriptor) => {
      const newId = `${desc.idPrefix}${generateId()}`;
      if (desc.dataKey === "emitters") {
        const created: WebSocketEmitterItem = {
          id: newId,
          name: "",
          action: "emit",
        };
        updateData({ emitters: [...emitters, created] });
      } else if (desc.dataKey === "clientEmitters") {
        const created: WebSocketEmitterItem = {
          id: newId,
          name: "",
          action: "emit",
          socketIo: { scope: "client", action: "emit" },
        };
        updateData({ clientEmitters: [...clientEmitters, created] });
      } else if (desc.dataKey === "listeners") {
        const created: WebSocketListenerItem = {
          id: newId,
          name: "",
          listenerMode: "on",
        };
        updateData({ listeners: [...listeners, created] });
      } else {
        const created: WebSocketListenerItem = {
          id: newId,
          name: "",
          listenerMode: "on",
        };
        updateData({ clientListeners: [...clientListeners, created] });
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
        desc.dataKey === "listeners" &&
        attachMode !== "standalone" &&
        data.hostServiceNodeId
      ) {
        syncServiceWsListenerEdge({
          serviceNodeId: data.hostServiceNodeId,
          serviceListenerId: `wsl-${id}-${itemId}`,
          websocketNodeId: id,
          websocketListenerId: itemId,
          isClientListener: false,
        });
      }
      if (wasEmpty) {
        setActiveConfigItem({
          type: "webSocketEvent",
          id: itemId,
          nodeId: id,
          sectionId: desc.sectionId,
        });
      }
    };

    const handleDeleteItem = (desc: SectionDescriptor, itemId: string) => {
      const store = useBackendCanvasStore.getState();
      const list = getItemsForKey(desc.dataKey);
      const targetItem = list.find((item) => item.id === itemId);
      updateData({
        [desc.dataKey]: list.filter((item) => item.id !== itemId),
      });
      if (desc.sectionId === "listener" || desc.sectionId === "clientListener") {
        if (targetItem) {
          cleanupWebSocketListenerCanvasEffects({
            wsNodeId: id,
            listener: targetItem as WebSocketListenerItem,
            isClientListener: desc.sectionId === "clientListener",
            hostServiceNodeId: data.hostServiceNodeId,
          });
        }
        return;
      }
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
      const isClientSection =
        desc.sectionId === "clientEmitter" ||
        desc.sectionId === "clientListener";
      const isEmitter = desc.rowKindLabel === "emitter";

      const findPairedPartner = (
        item: SectionItemLike,
      ): { sectionId: WebSocketSectionId; id: string; label: string } | null => {
        const normalizeName = (raw?: string) => (raw || "").trim().toLowerCase();
        const itemNames = new Set(
          [item.name, item.eventName, ...(item.eventNames || [])]
            .map(normalizeName)
            .filter(Boolean),
        );
        if (desc.sectionId === "clientEmitter") {
          const match = listeners.find(
            (l) =>
              l.sourceEmitterId === item.id ||
              itemNames.has(normalizeName(l.eventName || l.name)),
          );
          return match
            ? { sectionId: "listener", id: match.id, label: "→ srv" }
            : null;
        }
        if (desc.sectionId === "listener") {
          const match = clientEmitters.find(
            (ce) =>
              item.sourceEmitterId === ce.id ||
              itemNames.has(normalizeName(ce.eventNames?.[0] || ce.name)),
          );
          return match
            ? { sectionId: "clientEmitter", id: match.id, label: "← cli" }
            : null;
        }
        if (desc.sectionId === "emitter") {
          const match = clientListeners.find(
            (cl) =>
              cl.sourceEmitterId === item.id ||
              itemNames.has(normalizeName(cl.eventName || cl.name)),
          );
          return match
            ? { sectionId: "clientListener", id: match.id, label: "→ cli" }
            : null;
        }
        const match = emitters.find(
          (em) =>
            item.sourceEmitterId === em.id ||
            itemNames.has(normalizeName(em.eventNames?.[0] || em.name)),
        );
        return match
          ? { sectionId: "emitter", id: match.id, label: "← srv" }
          : null;
      };

      return (
        <div key={desc.sectionId} className="flex flex-col">
          <div
            className="px-3 py-1 border-b text-[10px] font-bold uppercase tracking-wider flex justify-between items-center group/ws-hdr bg-secondary/40 text-muted-foreground"
          >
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
              className="opacity-0 group-hover/ws-hdr:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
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
                    ? item.action || "emit"
                    : item.listenerMode || "on";
                const validationIssues = getItemValidationIssues(desc, item);
                const hasItemError = validationIssues.length > 0;
                const errorTooltip = validationIssues.join("\n");
                const pairedPartner = findPairedPartner(item);
                const hasLegacyStepInEdge =
                  !isEmitter &&
                  edges.some(
                    (e) =>
                      e.target === id &&
                      e.targetHandle === `${desc.inHandlePrefix}${item.id}`,
                  );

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
                      {/* Client side: handles on LEFT ONLY (emitters = target, consumers = source) */}
                      {isClientSection && (
                        <Handle
                          type={isEmitter ? "target" : "source"}
                          position={Position.Left}
                          id={
                            isEmitter
                              ? `${desc.inHandlePrefix}${item.id}`
                              : `${desc.outHandlePrefix}${item.id}`
                          }
                          className={cn(
                            CANVAS_ROW_HANDLE_CLASS,
                            CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                            "!border-2 !border-background",
                            hasItemError ? "!bg-destructive" : "!bg-cyan-500",
                          )}
                          style={{ top: "50%" }}
                          title={
                            isEmitter
                              ? desc.inHandleTitle(item.name || "")
                              : desc.outHandleTitle(item.name || "")
                          }
                        />
                      )}

                      {/* Invisible fallback target handle ONLY if a legacy/pipeline-step edge already targets inHandle */}
                      {hasLegacyStepInEdge && !(isClientSection && isEmitter) && (
                        <Handle
                          type="target"
                          position={Position.Left}
                          id={`${desc.inHandlePrefix}${item.id}`}
                          className="opacity-0 pointer-events-none"
                          style={{ top: "50%" }}
                        />
                      )}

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
                                type: "webSocketEvent",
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
                                hasItemError
                                  ? errorTooltip
                                  : "Click to rename"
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
                              {item.name || "message"}
                            </span>
                            {item.rooms && item.rooms.length > 0 && (
                              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-secondary text-muted-foreground truncate max-w-[72px]">
                                @{item.rooms[0]}
                              </span>
                            )}
                            {pairedPartner && (
                              <button
                                type="button"
                                className="text-[8.5px] font-mono px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25 hover:bg-cyan-500/20 shrink-0 cursor-pointer"
                                title="Jump to paired event handler"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveConfigItem({
                                    type: "webSocketEvent",
                                    id: pairedPartner.id,
                                    nodeId: id,
                                    sectionId: pairedPartner.sectionId,
                                  });
                                }}
                              >
                                {pairedPartner.label}
                              </button>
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
                                  type: "webSocketEvent",
                                  id: item.id,
                                  nodeId: id,
                                  sectionId: desc.sectionId,
                                });
                              }}
                              title={`Configure ${desc.rowKindLabel} event & schema`}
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

                      {/* Server side: handles on RIGHT ONLY (emitters = target, consumers = source) */}
                      {!isClientSection && (
                        <Handle
                          type={isEmitter ? "target" : "source"}
                          position={Position.Right}
                          id={
                            isEmitter
                              ? `${desc.inHandlePrefix}${item.id}`
                              : `${desc.outHandlePrefix}${item.id}`
                          }
                          className={cn(
                            CANVAS_ROW_HANDLE_CLASS,
                            CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                            "!border-2 !border-background",
                            hasItemError ? "!bg-destructive" : "!bg-cyan-500",
                          )}
                          style={{ top: "50%" }}
                          title={
                            isEmitter
                              ? desc.inHandleTitle(item.name || "")
                              : desc.outHandleTitle(item.name || "")
                          }
                        />
                      )}
                    </div>

                    {desc.rowKindLabel === "consumer" && item.pipelineSteps && item.pipelineSteps.length > 0 && (
                      <div className="pb-1.5 pr-3">
                        <WebSocketSubHandles
                          pipelineSteps={item.pipelineSteps}
                          nodeId={id}
                          itemType="webSocketEvent"
                          itemId={item.id}
                          sectionId={desc.sectionId}
                          handlePosition={isClientSection ? Position.Left : Position.Right}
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
        {/* Node-level Socket.IO Target Handle (server side, for room/socket management ops) */}
        <Handle
          type="target"
          position={Position.Right}
          id="ws-node-in"
          className={cn(
            CANVAS_HANDLE_CLASS,
            CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
            "!bg-cyan-500 rounded-full !border-2 !border-background",
          )}
          style={{ top: "20px" }}
          title="Connect endpoint for node-level WebSocket operations (socketsJoin, fetchSockets, disconnectSockets)"
        />

        <NodeHeader
          id={id}
          data={data}
          nodeType="websocket"
          icon={Radio}
          title="WebSocket"
          colorClass="bg-cyan-500/10 text-cyan-600 dark:text-cyan-400"
          selected={selected}
          badges={
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 font-mono font-medium bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30"
              title={`Engine: ${engine}, Path: ${mountPath}`}
            >
              {engine === "ws" ? "WS" : "IO"} ·{" "}
              {attachMode === "standalone"
                ? `:${data.port || "8085"}`
                : hostService?.data?.label || "Attach"}
            </Badge>
          }
          rightElement={
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveConfigItem({
                  type: "websocket",
                  id,
                  nodeId: id,
                });
              }}
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all cursor-pointer flex items-center justify-center text-[10px]"
              title="Configure WebSocket Server & Shared Client Options"
            >
              <Settings size={13} />
            </button>
          }
        />

        {/* Host / Mount Strip */}
        <div
          className="px-3 py-1.5 bg-secondary/20 border-b border-border/50 flex items-center justify-between gap-2 text-[10px] cursor-pointer hover:bg-secondary/40 transition-colors"
          onClick={() =>
            setActiveConfigItem({ type: "websocket", id, nodeId: id })
          }
        >
          <span className="flex items-center gap-1 text-muted-foreground truncate">
            <Server size={10} className="text-muted-foreground shrink-0" />
            {attachMode === "standalone" ? (
              <span>
                Standalone{" "}
                <strong className="font-mono text-foreground">
                  :{data.port || "8085"}
                </strong>
              </span>
            ) : hostService ? (
              <span>
                Attached to{" "}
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

        {/* Description */}
        <div className="px-3 py-2 bg-secondary/5 border-b nodrag">
          <Textarea
            className="min-h-[20px] text-xs bg-transparent border-none shadow-none p-1 resize-none focus-visible:ring-0 placeholder:text-muted-foreground/50"
            placeholder="description"
            value={data.description || ""}
            onChange={(e) => updateData({ description: e.target.value })}
          />
        </div>

        {/* Group 1: socket.io-client (Client Emitters + Client Consumers) */}
        <div className="px-3 py-1 bg-secondary/60 border-b flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-foreground">
            <Globe size={10} className="shrink-0 text-muted-foreground" />
            {engine === "socket.io" ? "socket.io-client" : "WS Client"}
          </span>
          <span className="text-[9px] font-mono text-muted-foreground">
            {clientEmitters.length}E · {clientListeners.length}C
          </span>
        </div>
        {clientSections.map(renderSection)}

        {/* Group 2: socket.io (Server Emitters + Server Consumers) */}
        <div className="px-3 py-1 bg-secondary/60 border-b flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-foreground">
            <Server size={10} className="shrink-0 text-muted-foreground" />
            {engine === "socket.io" ? "socket.io (Server)" : "WS Server"}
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
            <span>
              {engine === "socket.io"
                ? "Socket.IO Client Config"
                : "WS Client Config"}
            </span>
            {showClientConfig ? (
              <ChevronUp size={12} />
            ) : (
              <ChevronDown size={12} />
            )}
          </div>
          {showClientConfig && (
            <div className="px-3 py-2 flex flex-col gap-1.5 border-t bg-secondary/5 text-[10.5px]">
              <div className="flex items-center justify-between text-muted-foreground">
                <span>autoConnect</span>
                <span className="font-mono text-foreground">
                  {clientConfig.autoConnect === false ? "false" : "true"}
                </span>
              </div>
              {clientConfig.urlOverride && (
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>URL</span>
                  <span className="font-mono text-foreground truncate max-w-[160px]">
                    {clientConfig.urlOverride}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() =>
                  setActiveConfigItem({
                    type: "websocket",
                    id,
                    nodeId: id,
                    sectionId: "client",
                  })
                }
                className="mt-0.5 text-left text-[10px] font-medium text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
              >
                Open {engine === "socket.io" ? "Socket.IO" : "WS"} Client Settings →
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Quick Server Config */}
        <div className="flex flex-col nodrag rounded-b-xl">
          <div
            className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-secondary/40 transition-colors rounded-b-xl"
            onClick={() => setShowServerConfig(!showServerConfig)}
          >
            <span>Socket Instance Config</span>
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
                  Engine
                </span>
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
                  <SelectTrigger className="h-6 w-32 text-[11px] bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="socket.io" className="text-xs">
                      Socket.IO v4
                    </SelectItem>
                    <SelectItem value="ws" className="text-xs">
                      Native WS
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Mount Path
                </span>
                <Input
                  className="h-6 w-32 text-[11px] text-right font-mono bg-background"
                  value={serverConfig.path || ""}
                  placeholder={defaultPath}
                  onChange={(e) =>
                    updateData({
                      serverConfig: {
                        ...serverConfig,
                        path: e.target.value || undefined,
                      },
                    })
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  },
);
WebSocketNode.displayName = "WebSocketNode";
