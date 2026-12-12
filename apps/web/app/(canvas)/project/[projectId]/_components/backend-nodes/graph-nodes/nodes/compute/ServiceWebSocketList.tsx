import React, { useMemo, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import {
  AlertCircle,
  Check,
  Lock,
  Plus,
  Radio,
  Settings,
  Trash,
} from "lucide-react";
import {
  BackendNode,
  ServiceWebSocketListener,
} from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { isEndpointPipelineUnconfigured } from "@/lib/utils/pipelineValidation";
import {
  deleteRealtimeConnection,
  derivePageRealtimeConnections,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-realtime-config";
import { generateId } from "../../common";
import { LocalInput } from "../../common/LocalInput";

export interface ServiceWebSocketListProps {
  nodeId: string;
  listeners?: ServiceWebSocketListener[];
  data: BackendNode["data"];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
}

interface MergedServerWsListener extends ServiceWebSocketListener {
  isDerived?: boolean;
}

export const ServiceWebSocketList: React.FC<ServiceWebSocketListProps> = ({
  nodeId,
  listeners = [],
  data,
  updateNode,
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  // Derive incoming WebSocket streams pushed to this server via push_to_client / langgraph_invoke
  const derivedIncoming = useMemo(
    () =>
      derivePageRealtimeConnections({
        nodeId,
        nodes,
        edges,
        events,
        endpoints,
        dedupeEmbeddedServiceItems: true,
      }).filter((c) => {
        const proto = String(c.protocol || "").toUpperCase();
        return (
          c.sourceServiceNodeId !== nodeId &&
          (proto === "WEBSOCKET" || proto === "WS" || proto === "WEBRTC")
        );
      }),
    [nodeId, nodes, edges, events, endpoints],
  );

  // Merge derived incoming streams with stored server listener configs (preserving pipelineSteps & schemas)
  const allListeners = useMemo<MergedServerWsListener[]>(() => {
    const storedMap = new Map((listeners || []).map((l) => [l.id, l]));
    const derivedIds = new Set(derivedIncoming.map((d) => d.id));

    const fromDerived: MergedServerWsListener[] = derivedIncoming.map((d) => {
      const stored = storedMap.get(d.id);
      return {
        ...stored,
        id: d.id,
        name: stored?.name || d.eventName || d.sourceItemName || "message",
        engine: stored?.engine || "socket.io",
        listenerMode: stored?.listenerMode || "on",
        sourceServiceNodeId: d.sourceServiceNodeId,
        sourceServiceLabel: d.sourceServiceLabel,
        sourceItemId: d.sourceEventId,
        sourceItemName: d.sourceItemName,
        sourceItemType: d.sourceItemType,
        rooms: stored?.rooms?.length ? stored.rooms : d.room ? [d.room] : undefined,
        description: stored?.description || d.description,
        isDerived: true,
      };
    });

    const manualOnly: MergedServerWsListener[] = (listeners || [])
      .filter((l) => !derivedIds.has(l.id))
      .map((l) => {
        const srcNode = l.sourceServiceNodeId
          ? nodes.find((n) => n.id === l.sourceServiceNodeId)
          : undefined;
        return {
          ...l,
          sourceServiceLabel: srcNode?.data?.label || l.sourceServiceLabel,
          isDerived: false,
        };
      });

    return [...fromDerived, ...manualOnly];
  }, [derivedIncoming, listeners, nodes]);

  const handleAdd = () => {
    const newId = `wsl-${generateId()}`;
    const newListener: ServiceWebSocketListener = {
      id: newId,
      name: "",
      engine: "socket.io",
      listenerMode: "on",
      reconnect: true,
      pipelineSteps: [],
    };
    updateNode(nodeId, {
      data: {
        ...data,
        webSocketListeners: [...listeners, newListener],
      },
    });
    setEditingId(newId);
    setEditingName("");
  };

  const handleSaveInline = (listenerId: string, rawName: string) => {
    const trimmed = rawName.trim();
    const target = listeners.find((l) => l.id === listenerId);
    if (!target) {
      setEditingId(null);
      return;
    }
    if (!trimmed) {
      if (!target.name && (!target.pipelineSteps || target.pipelineSteps.length === 0)) {
        handleDelete(listenerId, false);
      }
      setEditingId(null);
      return;
    }
    const wasEmpty = !target.name;
    const nextListeners = listeners.map((l) =>
      l.id === listenerId ? { ...l, name: trimmed } : l,
    );
    updateNode(nodeId, {
      data: {
        ...data,
        webSocketListeners: nextListeners,
      },
    });
    setEditingId(null);
    if (wasEmpty) {
      setActiveConfigItem({
        type: "serviceWebSocket",
        id: listenerId,
        nodeId,
      });
    }
  };

  const handleDelete = (listenerId: string, isDerived?: boolean) => {
    const store = useBackendCanvasStore.getState();
    if (isDerived) {
      deleteRealtimeConnection({
        connId: listenerId,
        nodeId,
        store,
      });
    }

    const latestNode = store.nodes.find((n) => n.id === nodeId);
    const latestListeners: ServiceWebSocketListener[] =
      latestNode?.data?.webSocketListeners || listeners;
    if (latestListeners.some((l) => l.id === listenerId)) {
      store.updateNode(nodeId, {
        data: {
          ...(latestNode?.data || data),
          webSocketListeners: latestListeners.filter((l) => l.id !== listenerId),
        },
      });
    }

    store.edges
      .filter((e) => e.target === nodeId && e.targetHandle === `rtc-in-${listenerId}`)
      .forEach((e) => store.deleteEdge(e.id));

    if (
      store.activeConfigItem?.type === "serviceWebSocket" &&
      store.activeConfigItem.id === listenerId
    ) {
      store.setActiveConfigItem(null);
    }
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group">
        <div className="flex items-center gap-1.5">
          <Radio size={11} className="text-cyan-500 shrink-0" />
          <span>WebSocket Listeners</span>
          {allListeners.length > 0 && (
            <span className="text-[9px] bg-cyan-500/15 text-cyan-500 px-1 rounded-full font-mono">
              {allListeners.length}
            </span>
          )}
        </div>
        <button
          type="button"
          className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
          onClick={handleAdd}
          title="Add Server WebSocket Event Listener"
        >
          <Plus size={12} />
        </button>
      </div>

      <div className="flex flex-col">
        {allListeners.length === 0 ? (
          <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic">
            No WebSocket listeners. Add a listener or target this server from an upstream Push to Client step.
          </div>
        ) : (
          allListeners.map((item) => {
            const isEditing = !item.isDerived && editingId === item.id;
            const hasSource = Boolean(
              item.isDerived ||
                item.websocketNodeId ||
                item.sourceServiceNodeId ||
                item.sourceUrl?.trim(),
            );
            const isUnconfigured = isEndpointPipelineUnconfigured(
              item as unknown as Parameters<typeof isEndpointPipelineUnconfigured>[0],
              nodeId,
              nodes,
              edges,
            );
            const stepCount = item.pipelineSteps?.length || 0;
            const primaryRoom = item.rooms?.[0];
            const hasAuth = Boolean(
              item.authBindings && Object.keys(item.authBindings).length > 0,
            );

            return (
              <div
                key={item.id}
                className={cn(
                  "flex items-center justify-between px-3 py-1.5 border-b last:border-b-0 text-xs relative group/row transition-colors nodrag",
                  hasSource
                    ? "border-border/40 hover:bg-secondary/20"
                    : "border-amber-500/30 bg-amber-500/5 hover:bg-amber-500/10",
                )}
              >
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`rtc-in-${item.id}`}
                  className={cn(
                    CANVAS_ROW_HANDLE_CLASS,
                    CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                    "!border-2 !border-background transition-colors",
                    hasSource ? "!bg-cyan-500" : "!bg-amber-500",
                  )}
                  style={{ top: "50%" }}
                  title={`Listen for WebSocket event "${item.name || "message"}"`}
                />

                {isEditing ? (
                  <div
                    className="flex items-center gap-1 w-full"
                    onBlur={(e) => {
                      const related = e.relatedTarget as HTMLElement | null;
                      if (!e.currentTarget.contains(related)) {
                        handleSaveInline(item.id, editingName);
                      }
                    }}
                  >
                    <span className="text-[8px] font-bold px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 font-mono uppercase shrink-0">
                      WS
                    </span>
                    <LocalInput
                      value={editingName}
                      debounceMs={0}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="h-6 text-xs font-mono flex-1 nodrag"
                      placeholder="e.g. order.created"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          handleSaveInline(item.id, e.currentTarget.value);
                        } else if (e.key === "Escape") {
                          if (!item.name) handleDelete(item.id, false);
                          setEditingId(null);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                      onClick={() => handleSaveInline(item.id, editingName)}
                    >
                      <Check size={13} />
                    </Button>
                  </div>
                ) : (
                  <>
                    <div
                      className="flex items-center gap-1.5 overflow-hidden flex-1 cursor-pointer"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "serviceWebSocket",
                          id: item.id,
                          nodeId,
                        })
                      }
                    >
                      <span className="text-[8px] font-semibold px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-500 border border-cyan-500/30 font-mono shrink-0">
                        {item.engine === "ws" ? "WS" : "IO"}
                      </span>
                      {item.listenerMode && item.listenerMode !== "on" && (
                        <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-secondary text-muted-foreground uppercase shrink-0">
                          {item.listenerMode}
                        </span>
                      )}
                      <span
                        className={cn(
                          "text-xs font-mono truncate",
                          isUnconfigured
                            ? "text-destructive font-semibold"
                            : "font-medium text-foreground",
                        )}
                        title={`Listen: ${item.listenerMode || "on"}("${item.name || "message"}")`}
                      >
                        {item.name || "message"}
                      </span>
                      {primaryRoom && (
                        <span
                          className="text-[9px] font-mono px-1 py-0.2 rounded bg-sky-500/15 text-sky-400 truncate max-w-[76px]"
                          title={`Joined room: ${primaryRoom}`}
                        >
                          @{primaryRoom}
                        </span>
                      )}
                      {hasAuth && (
                        <span
                          className="inline-flex items-center shrink-0"
                          title="Handshake auth credentials configured"
                        >
                          <Lock size={9} className="text-amber-500" />
                        </span>
                      )}
                      {item.sourceServiceLabel ? (
                        <span
                          className="text-[9px] px-1 py-0.2 rounded bg-secondary/80 text-muted-foreground font-mono truncate max-w-[96px]"
                          title={`Listening to ${item.sourceServiceLabel}${item.sourceItemName ? ` (${item.sourceItemName})` : ""}`}
                        >
                          ← {item.sourceServiceLabel}
                        </span>
                      ) : item.sourceUrl?.trim() ? (
                        <span
                          className="text-[9px] px-1 py-0.2 rounded bg-secondary/80 text-muted-foreground font-mono truncate max-w-[100px]"
                          title={`Listening to ${item.sourceUrl}`}
                        >
                          ← {item.sourceUrl}
                        </span>
                      ) : (
                        <span
                          className="text-[8px] font-bold px-1 py-0.2 rounded font-mono uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center gap-0.5 shrink-0"
                          title="No upstream WebSocket server or URL configured"
                        >
                          <AlertCircle size={8} /> NO SOURCE
                        </span>
                      )}
                      {stepCount > 0 && (
                        <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-primary/15 text-primary border border-primary/30 font-semibold shrink-0">
                          {stepCount} {stepCount === 1 ? "step" : "steps"}
                        </span>
                      )}
                      {isUnconfigured && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-destructive animate-pulse shrink-0"
                          title="Server pipeline has unconfigured input variables"
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
                      <button
                        type="button"
                        className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveConfigItem({
                            type: "serviceWebSocket",
                            id: item.id,
                            nodeId,
                          });
                        }}
                        title="Configure server WebSocket listener & pipeline"
                      >
                        <Settings size={11} />
                      </button>
                      <button
                        type="button"
                        className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(item.id, item.isDerived);
                        }}
                        title="Delete WebSocket listener"
                      >
                        <Trash size={11} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
};
