import React, { useEffect, useMemo, useRef } from "react";
import { Handle, Position } from "@xyflow/react";
import {
  AlertCircle,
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
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  getEndpointPipelineValidationIssues,
  isEndpointPipelineUnconfigured,
} from "@/lib/utils/pipelineValidation";
import {
  deleteServiceWebSocketListener,
  MergedServerWsListener,
  resolveServiceWebSocketListeners,
  syncServiceWsListenerEdge,
} from "./serviceWebSocketUtils";
import { generateId } from "../../common";

export interface ServiceWebSocketListProps {
  nodeId: string;
  listeners?: ServiceWebSocketListener[];
  data: BackendNode["data"];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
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

  // Merge derived incoming streams, attached WebSocketNode server listeners, and stored listener configs
  const allListeners = useMemo<MergedServerWsListener[]>(
    () =>
      resolveServiceWebSocketListeners({
        nodeId,
        storedListeners: listeners,
        nodes,
        edges,
        events,
        endpoints,
      }),
    [nodeId, listeners, nodes, edges, events, endpoints],
  );

  const reconciledEdgeKeysRef = useRef<Set<string>>(new Set());

  // Ensure a visual canvas edge connects mapped WebSocketNode listeners to this ServiceNode row
  useEffect(() => {
    for (const item of allListeners) {
      if (!item.websocketNodeId || !item.websocketListenerId) continue;
      const key = `${item.websocketNodeId}::${item.websocketListenerId}::${nodeId}::${item.id}`;
      if (reconciledEdgeKeysRef.current.has(key)) continue;
      reconciledEdgeKeysRef.current.add(key);
      syncServiceWsListenerEdge({
        serviceNodeId: nodeId,
        serviceListenerId: item.id,
        websocketNodeId: item.websocketNodeId,
        websocketListenerId: item.websocketListenerId,
      });
    }
  }, [allListeners, nodeId]);

  const handleAdd = () => {
    const newId = `wsl-${generateId()}`;
    const newListener: ServiceWebSocketListener = {
      id: newId,
      name: "",
      engine: "socket.io",
      listenerMode: "on",
      pipelineSteps: [],
    };
    updateNode(nodeId, {
      data: {
        ...data,
        webSocketListeners: [...listeners, newListener],
      },
    });
    setActiveConfigItem({
      type: "serviceWebSocket",
      id: newId,
      nodeId,
    });
  };

  const handleDelete = (
    listener: Pick<
      MergedServerWsListener,
      "id" | "isDerived" | "derivedSource" | "websocketNodeId" | "websocketListenerId"
    >,
  ) => {
    deleteServiceWebSocketListener({
      nodeId,
      listener,
      fallbackListeners: listeners,
    });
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
          title="Import WebSocket Listener"
        >
          <Plus size={12} />
        </button>
      </div>

      <div className="flex flex-col">
        {allListeners.length === 0 ? (
          <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic">
            No WebSocket listeners. Import a listener from a WebSocket node or target this server from an upstream Push to Client step.
          </div>
        ) : (
          allListeners.map((item) => {
            const hasSource = Boolean(
              item.isDerived ||
                item.websocketNodeId ||
                item.sourceServiceNodeId ||
                item.sourceUrl?.trim(),
            );
            const consumerLike = {
              ...item,
              variant: "consume",
            } as unknown as Parameters<typeof isEndpointPipelineUnconfigured>[0];
            const isUnconfigured = isEndpointPipelineUnconfigured(
              consumerLike,
              nodeId,
              nodes,
              edges,
            );
            const validationIssues = isUnconfigured
              ? getEndpointPipelineValidationIssues(
                  consumerLike,
                  nodeId,
                  nodes,
                  edges,
                )
              : [];
            const errorTooltip =
              validationIssues.length > 0
                ? validationIssues.join("\n")
                : "Server pipeline has unconfigured input variables";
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
                            : !item.name
                              ? "text-amber-500 italic"
                              : "font-medium text-foreground",
                        )}
                        title={`Listen: ${item.listenerMode || "on"}("${item.name || "Select listener"}")`}
                      >
                        {item.name || "Select listener..."}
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
                          title={errorTooltip}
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
                        title="Select or view imported WebSocket listener"
                      >
                        <Settings size={11} />
                      </button>
                      <button
                        type="button"
                        className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(item);
                        }}
                        title="Delete WebSocket listener"
                      >
                        <Trash size={11} />
                      </button>
                    </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
};
