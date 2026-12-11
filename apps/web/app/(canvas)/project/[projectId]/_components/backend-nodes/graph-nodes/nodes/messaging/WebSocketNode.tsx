import React, { useState } from "react";
import { Handle, NodeProps, Position } from "@xyflow/react";
import {
  Check,
  ChevronDown,
  ChevronUp,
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
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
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
  NodeHeader,
  generateId,
  getSimulationNodeBorderClass,
  useSimulationNodeState,
} from "../../common";
import { LocalInput } from "../../common/LocalInput";

export const WebSocketNode = React.memo(
  ({ id, data, selected }: NodeProps<BackendNode>) => {
    const updateNode = useBackendCanvasStore((s) => s.updateNode);
    const setActiveConfigItem = useBackendCanvasStore(
      (s) => s.setActiveConfigItem,
    );
    const nodes = useBackendCanvasStore((s) => s.nodes);
    const simulation = useSimulationNodeState(id);
    const borderClass = getSimulationNodeBorderClass(
      simulation,
      Boolean(selected),
    );

    const [showServerConfig, setShowServerConfig] = useState(false);
    const [showClientConfig, setShowClientConfig] = useState(false);
    const [editingEmitterId, setEditingEmitterId] = useState<string | null>(
      null,
    );
    const [editingEmitterName, setEditingEmitterName] = useState("");
    const [editingClientEmitterId, setEditingClientEmitterId] = useState<
      string | null
    >(null);
    const [editingClientEmitterName, setEditingClientEmitterName] =
      useState("");
    const [editingListenerId, setEditingListenerId] = useState<string | null>(
      null,
    );
    const [editingListenerName, setEditingListenerName] = useState("");

    const engine = data.engine === "socket.io" ? "socket.io" : "ws";
    const attachMode =
      data.attachMode === "standalone" ? "standalone" : "attach";
    const emitters: WebSocketEmitterItem[] = data.emitters || [];
    const clientEmitters: WebSocketEmitterItem[] = data.clientEmitters || [];
    const listeners: WebSocketListenerItem[] = data.listeners || [];
    const serverConfig = data.serverConfig || {};
    const clientConfig = data.clientConfig || {};
    const defaultPath = engine === "ws" ? "/ws" : "/socket.io";
    const mountPath = serverConfig.path || defaultPath;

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

    const handleAddEmitter = () => {
      const newId = `wse-${generateId()}`;
      const created: WebSocketEmitterItem = {
        id: newId,
        name: "",
        action: "emit",
      };
      updateData({ emitters: [...emitters, created] });
      setEditingEmitterId(newId);
      setEditingEmitterName("");
    };

    const handleSaveEmitterName = (emitterId: string, rawName: string) => {
      const trimmed = rawName.trim();
      const target = emitters.find((e) => e.id === emitterId);
      if (!target) {
        setEditingEmitterId(null);
        return;
      }
      if (!trimmed) {
        if (!target.name) {
          updateData({
            emitters: emitters.filter((e) => e.id !== emitterId),
          });
        }
        setEditingEmitterId(null);
        return;
      }
      const wasEmpty = !target.name;
      updateData({
        emitters: emitters.map((e) =>
          e.id === emitterId ? { ...e, name: trimmed } : e,
        ),
      });
      setEditingEmitterId(null);
      if (wasEmpty) {
        setActiveConfigItem({
          type: "webSocketEvent",
          id: emitterId,
          nodeId: id,
          sectionId: "emitter",
        });
      }
    };

    const handleDeleteEmitter = (emitterId: string) => {
      const store = useBackendCanvasStore.getState();
      updateData({ emitters: emitters.filter((e) => e.id !== emitterId) });
      store.edges
        .filter(
          (e) =>
            (e.target === id && e.targetHandle === `ws-emit-in-${emitterId}`) ||
            (e.source === id && e.sourceHandle === `ws-emit-out-${emitterId}`),
        )
        .forEach((e) => store.deleteEdge(e.id));
    };

    const handleAddClientEmitter = () => {
      const newId = `wsce-${generateId()}`;
      const created: WebSocketEmitterItem = {
        id: newId,
        name: "",
        action: "emit",
        socketIo: { scope: "client", action: "emit" },
      };
      updateData({ clientEmitters: [...clientEmitters, created] });
      setEditingClientEmitterId(newId);
      setEditingClientEmitterName("");
    };

    const handleSaveClientEmitterName = (
      emitterId: string,
      rawName: string,
    ) => {
      const trimmed = rawName.trim();
      const target = clientEmitters.find((e) => e.id === emitterId);
      if (!target) {
        setEditingClientEmitterId(null);
        return;
      }
      if (!trimmed) {
        if (!target.name) {
          updateData({
            clientEmitters: clientEmitters.filter((e) => e.id !== emitterId),
          });
        }
        setEditingClientEmitterId(null);
        return;
      }
      const wasEmpty = !target.name;
      updateData({
        clientEmitters: clientEmitters.map((e) =>
          e.id === emitterId ? { ...e, name: trimmed } : e,
        ),
      });
      setEditingClientEmitterId(null);
      if (wasEmpty) {
        setActiveConfigItem({
          type: "webSocketEvent",
          id: emitterId,
          nodeId: id,
          sectionId: "clientEmitter",
        });
      }
    };

    const handleDeleteClientEmitter = (emitterId: string) => {
      const store = useBackendCanvasStore.getState();
      updateData({
        clientEmitters: clientEmitters.filter((e) => e.id !== emitterId),
      });
      store.edges
        .filter(
          (e) =>
            (e.target === id &&
              e.targetHandle === `ws-client-emit-in-${emitterId}`) ||
            (e.source === id &&
              e.sourceHandle === `ws-client-emit-out-${emitterId}`),
        )
        .forEach((e) => store.deleteEdge(e.id));
    };

    const handleAddListener = () => {
      const newId = `wsl-${generateId()}`;
      const created: WebSocketListenerItem = {
        id: newId,
        name: "",
        listenerMode: "on",
      };
      updateData({ listeners: [...listeners, created] });
      setEditingListenerId(newId);
      setEditingListenerName("");
    };

    const handleSaveListenerName = (listenerId: string, rawName: string) => {
      const trimmed = rawName.trim();
      const target = listeners.find((l) => l.id === listenerId);
      if (!target) {
        setEditingListenerId(null);
        return;
      }
      if (!trimmed) {
        if (!target.name) {
          updateData({
            listeners: listeners.filter((l) => l.id !== listenerId),
          });
        }
        setEditingListenerId(null);
        return;
      }
      const wasEmpty = !target.name;
      updateData({
        listeners: listeners.map((l) =>
          l.id === listenerId ? { ...l, name: trimmed } : l,
        ),
      });
      setEditingListenerId(null);
      if (wasEmpty) {
        setActiveConfigItem({
          type: "webSocketEvent",
          id: listenerId,
          nodeId: id,
          sectionId: "listener",
        });
      }
    };

    const handleDeleteListener = (listenerId: string) => {
      const store = useBackendCanvasStore.getState();
      updateData({ listeners: listeners.filter((l) => l.id !== listenerId) });
      store.edges
        .filter(
          (e) =>
            (e.target === id &&
              e.targetHandle === `ws-listen-in-${listenerId}`) ||
            (e.source === id &&
              e.sourceHandle === `ws-listen-out-${listenerId}`),
        )
        .forEach((e) => store.deleteEdge(e.id));
    };

    return (
      <div
        className={cn(
          "shadow-md rounded-xl bg-card border-2 min-w-[295px] max-w-[375px] flex flex-col transition-all duration-300 relative group",
          borderClass,
        )}
      >
        {/* Node-level Socket.IO Target Handle (for room/socket management ops) */}
        <Handle
          type="target"
          position={Position.Left}
          id="ws-node-in"
          className={cn(
            CANVAS_HANDLE_CLASS,
            CANVAS_HANDLE_LEFT_OFFSET_CLASS,
            "!bg-cyan-500 rounded-full border-2 border-background",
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
          className="px-3 py-1.5 bg-cyan-500/5 border-b border-border/50 flex items-center justify-between gap-2 text-[10px] cursor-pointer hover:bg-cyan-500/10 transition-colors"
          onClick={() =>
            setActiveConfigItem({ type: "websocket", id, nodeId: id })
          }
        >
          <span className="flex items-center gap-1 text-muted-foreground truncate">
            <Server size={10} className="text-cyan-500 shrink-0" />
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
          <span className="font-mono text-[9.5px] text-cyan-600 dark:text-cyan-400 shrink-0">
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

        {/* Server Emitters Section */}
        <div className="px-3 py-1 bg-secondary/40 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group/emit-hdr">
          <div className="flex items-center gap-1.5">
            <span>Server Emitters (Outbound)</span>
            {emitters.length > 0 && (
              <span className="text-[9px] bg-cyan-500/15 text-cyan-500 px-1 rounded-full font-mono">
                {emitters.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddEmitter}
            className="opacity-0 group-hover/emit-hdr:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
            title="Add Server WebSocket Emitter Event"
          >
            <Plus size={12} />
          </button>
        </div>
        <div className="flex flex-col">
          {emitters.length === 0 ? (
            <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic border-b">
              No emitter events defined. Click + to define reusable outbound
              events.
            </div>
          ) : (
            emitters.map((em) => {
              const isEditing = editingEmitterId === em.id;
              return (
                <div
                  key={em.id}
                  className="flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row hover:bg-secondary/20 transition-colors nodrag"
                >
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={`ws-emit-in-${em.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!bg-cyan-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Connect endpoint/event to emit "${em.name || "event"}"`}
                  />

                  {isEditing ? (
                    <div
                      className="flex items-center gap-1 w-full"
                      onBlur={(e) => {
                        const related = e.relatedTarget as HTMLElement | null;
                        if (!e.currentTarget.contains(related)) {
                          handleSaveEmitterName(em.id, editingEmitterName);
                        }
                      }}
                    >
                      <LocalInput
                        value={editingEmitterName}
                        debounceMs={0}
                        onChange={(e) => setEditingEmitterName(e.target.value)}
                        className="h-6 text-xs font-mono flex-1"
                        placeholder="e.g. chat.message"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            handleSaveEmitterName(em.id, e.currentTarget.value);
                          } else if (e.key === "Escape") {
                            if (!em.name) handleDeleteEmitter(em.id);
                            setEditingEmitterId(null);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0"
                        onClick={() =>
                          handleSaveEmitterName(em.id, editingEmitterName)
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
                            id: em.id,
                            nodeId: id,
                            sectionId: "emitter",
                          })
                        }
                      >
                        <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 font-mono uppercase shrink-0">
                          {em.action || "emit"}
                        </span>
                        <span className="font-mono text-xs truncate font-medium">
                          {em.name || "message"}
                        </span>
                        {em.rooms && em.rooms.length > 0 && (
                          <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-sky-500/15 text-sky-400 truncate max-w-[72px]">
                            @{em.rooms[0]}
                          </span>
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
                              id: em.id,
                              nodeId: id,
                              sectionId: "emitter",
                            });
                          }}
                          title="Configure emitter event & schema"
                        >
                          <Settings size={11} />
                        </button>
                        <button
                          type="button"
                          className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteEmitter(em.id);
                          }}
                          title="Delete emitter"
                        >
                          <Trash size={11} />
                        </button>
                      </div>
                    </>
                  )}

                  <Handle
                    type="source"
                    position={Position.Right}
                    id={`ws-emit-out-${em.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                      "!bg-emerald-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Subscribe WebPage or Service to "${em.name || "event"}"`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Listeners Section */}
        <div className="px-3 py-1 bg-secondary/40 border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group/listen-hdr">
          <div className="flex items-center gap-1.5">
            <span>Listeners (Inbound)</span>
            {listeners.length > 0 && (
              <span className="text-[9px] bg-violet-500/15 text-violet-400 px-1 rounded-full font-mono">
                {listeners.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddListener}
            className="opacity-0 group-hover/listen-hdr:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
            title="Add WebSocket Listener Event"
          >
            <Plus size={12} />
          </button>
        </div>
        <div className="flex flex-col">
          {listeners.length === 0 ? (
            <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic border-b">
              No inbound listeners defined. Click + to define client-to-server
              events.
            </div>
          ) : (
            listeners.map((ls) => {
              const isEditing = editingListenerId === ls.id;
              return (
                <div
                  key={ls.id}
                  className="flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row hover:bg-secondary/20 transition-colors nodrag"
                >
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={`ws-listen-in-${ls.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!bg-violet-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Inbound WebSocket event "${ls.name || "event"}"`}
                  />

                  {isEditing ? (
                    <div
                      className="flex items-center gap-1 w-full"
                      onBlur={(e) => {
                        const related = e.relatedTarget as HTMLElement | null;
                        if (!e.currentTarget.contains(related)) {
                          handleSaveListenerName(ls.id, editingListenerName);
                        }
                      }}
                    >
                      <LocalInput
                        value={editingListenerName}
                        debounceMs={0}
                        onChange={(e) => setEditingListenerName(e.target.value)}
                        className="h-6 text-xs font-mono flex-1"
                        placeholder="e.g. typing.start"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            handleSaveListenerName(
                              ls.id,
                              e.currentTarget.value,
                            );
                          } else if (e.key === "Escape") {
                            if (!ls.name) handleDeleteListener(ls.id);
                            setEditingListenerId(null);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0"
                        onClick={() =>
                          handleSaveListenerName(ls.id, editingListenerName)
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
                            id: ls.id,
                            nodeId: id,
                            sectionId: "listener",
                          })
                        }
                      >
                        <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-violet-500/15 text-violet-400 border border-violet-500/30 font-mono uppercase shrink-0">
                          {ls.listenerMode || "on"}
                        </span>
                        <span className="font-mono text-xs truncate font-medium">
                          {ls.name || "message"}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0 mr-1">
                        <button
                          type="button"
                          className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveConfigItem({
                              type: "webSocketEvent",
                              id: ls.id,
                              nodeId: id,
                              sectionId: "listener",
                            });
                          }}
                          title="Configure listener event & schema"
                        >
                          <Settings size={11} />
                        </button>
                        <button
                          type="button"
                          className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteListener(ls.id);
                          }}
                          title="Delete listener"
                        >
                          <Trash size={11} />
                        </button>
                      </div>
                    </>
                  )}

                  <Handle
                    type="source"
                    position={Position.Right}
                    id={`ws-listen-out-${ls.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                      "!bg-violet-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Connect to ServiceNode WebSocket Listeners to handle "${ls.name || "event"}"`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Socket.IO / WebSocket Client Section */}
        <div className="px-3 py-1 bg-sky-500/10 border-b text-[10px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider flex justify-between items-center group/cemit-hdr">
          <div className="flex items-center gap-1.5">
            <span>
              {engine === "socket.io" ? "Socket.IO Client" : "WS Client"} Emitters
            </span>
            {clientEmitters.length > 0 && (
              <span className="text-[9px] bg-sky-500/20 text-sky-400 px-1 rounded-full font-mono">
                {clientEmitters.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddClientEmitter}
            className="opacity-0 group-hover/cemit-hdr:opacity-100 cursor-pointer text-sky-500 hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
            title="Add Client WebSocket Emitter Event (invoked by WebPage)"
          >
            <Plus size={12} />
          </button>
        </div>
        <div className="flex flex-col">
          {clientEmitters.length === 0 ? (
            <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic border-b">
              No client emitters defined. Click + to define WebPage-to-server
              emits (e.g. join, chat.send).
            </div>
          ) : (
            clientEmitters.map((em) => {
              const isEditing = editingClientEmitterId === em.id;
              return (
                <div
                  key={em.id}
                  className="flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row hover:bg-secondary/20 transition-colors nodrag"
                >
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={`ws-client-emit-in-${em.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!bg-sky-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Connect WebPage action to emit "${em.name || "event"}"`}
                  />

                  {isEditing ? (
                    <div
                      className="flex items-center gap-1 w-full"
                      onBlur={(e) => {
                        const related = e.relatedTarget as HTMLElement | null;
                        if (!e.currentTarget.contains(related)) {
                          handleSaveClientEmitterName(
                            em.id,
                            editingClientEmitterName,
                          );
                        }
                      }}
                    >
                      <LocalInput
                        value={editingClientEmitterName}
                        debounceMs={0}
                        onChange={(e) =>
                          setEditingClientEmitterName(e.target.value)
                        }
                        className="h-6 text-xs font-mono flex-1"
                        placeholder="e.g. room.join"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            handleSaveClientEmitterName(
                              em.id,
                              e.currentTarget.value,
                            );
                          } else if (e.key === "Escape") {
                            if (!em.name) handleDeleteClientEmitter(em.id);
                            setEditingClientEmitterId(null);
                          }
                        }}
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 shrink-0"
                        onClick={() =>
                          handleSaveClientEmitterName(
                            em.id,
                            editingClientEmitterName,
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
                            id: em.id,
                            nodeId: id,
                            sectionId: "clientEmitter",
                          })
                        }
                      >
                        <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-mono uppercase shrink-0">
                          {em.action || "emit"}
                        </span>
                        <span className="font-mono text-xs truncate font-medium">
                          {em.name || "message"}
                        </span>
                        {em.rooms && em.rooms.length > 0 && (
                          <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-sky-500/15 text-sky-400 truncate max-w-[72px]">
                            @{em.rooms[0]}
                          </span>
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
                              id: em.id,
                              nodeId: id,
                              sectionId: "clientEmitter",
                            });
                          }}
                          title="Configure client emitter event & schema"
                        >
                          <Settings size={11} />
                        </button>
                        <button
                          type="button"
                          className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteClientEmitter(em.id);
                          }}
                          title="Delete client emitter"
                        >
                          <Trash size={11} />
                        </button>
                      </div>
                    </>
                  )}

                  <Handle
                    type="source"
                    position={Position.Right}
                    id={`ws-client-emit-out-${em.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                      "!bg-sky-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Route client emit "${em.name || "event"}" to listener or endpoint`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Collapsible Quick Client Config */}
        <div className="flex flex-col nodrag border-b">
          <div
            className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-sky-600 dark:text-sky-400 uppercase tracking-wider cursor-pointer hover:bg-secondary/40 transition-colors"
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
            <div className="px-3 py-2 flex flex-col gap-1.5 border-t bg-sky-500/5 text-[10.5px]">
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
                className="mt-0.5 text-left text-[10px] font-medium text-sky-500 hover:underline cursor-pointer"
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
