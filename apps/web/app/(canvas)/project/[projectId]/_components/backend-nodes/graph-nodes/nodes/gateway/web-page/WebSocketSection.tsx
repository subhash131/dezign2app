import React from "react";
import { Handle, Position } from "@xyflow/react";
import { AlertCircle, Plus, Radio, Settings, Trash } from "lucide-react";
import {
  BackendNode,
  WebPageWebSocketListener,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { Switch } from "@workspace/ui/components/switch";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { generateId } from "../../../common";
import { syncWebPageWebSocketListenerEdge } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-event-config/action-flow/actionStepCanvasSync";

export interface WebSocketSectionProps {
  nodeId: string;
  enabled?: boolean;
  listeners?: WebPageWebSocketListener[];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
  data: BackendNode["data"];
}

export const WebSocketSection: React.FC<WebSocketSectionProps> = ({
  nodeId,
  enabled = false,
  listeners = [],
  updateNode,
  data,
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const nodes = useBackendCanvasStore((s) => s.nodes);

  // Auto-sync canvas edges for all mapped WebSocket client listeners
  React.useEffect(() => {
    listeners.forEach((item) => {
      const wsNode = item.websocketNodeId
        ? nodes.find(
            (n) => n.id === item.websocketNodeId && n.type === "websocket",
          )
        : undefined;
      const clientListener =
        wsNode && item.websocketListenerId
          ? (wsNode.data?.clientListeners || []).find(
              (l: WebSocketListenerItem) => l.id === item.websocketListenerId,
            )
          : undefined;

      if (enabled && wsNode && clientListener) {
        syncWebPageWebSocketListenerEdge({
          webPageNodeId: nodeId,
          listenerMappingId: item.id,
          websocketNodeId: wsNode.id,
          websocketListenerId: clientListener.id,
          eventName: clientListener.name || item.eventName,
        });
      } else {
        syncWebPageWebSocketListenerEdge({
          webPageNodeId: nodeId,
          listenerMappingId: item.id,
        });
      }
    });
  }, [enabled, listeners, nodes, nodeId]);

  const handleToggle = (nextEnabled: boolean) => {
    updateNode(nodeId, {
      data: {
        ...data,
        websocketEnabled: nextEnabled,
      },
    });
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newId = `wscl-${generateId()}`;
    const newListener: WebPageWebSocketListener = {
      id: newId,
    };
    updateNode(nodeId, {
      data: {
        ...data,
        websocketEnabled: true,
        websocketListeners: [...listeners, newListener],
      },
    });
    setActiveConfigItem({
      type: "webPageWebSocketListener",
      id: newId,
      nodeId,
    });
  };

  const handleDelete = (listenerId: string) => {
    syncWebPageWebSocketListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: listenerId,
    });
    updateNode(nodeId, {
      data: {
        ...data,
        websocketListeners: listeners.filter((l) => l.id !== listenerId),
      },
    });
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group nodrag">
        <div className="flex items-center gap-1.5">
          <Radio
            size={11}
            className={cn(
              enabled ? "text-cyan-500" : "text-muted-foreground/60",
            )}
          />
          <span>WebSockets</span>
          {listeners.length > 0 && (
            <span className="text-[9px] bg-cyan-500/10 text-cyan-500 px-1 rounded-full font-mono">
              {listeners.length}
            </span>
          )}
          {!enabled && listeners.length > 0 && (
            <span className="text-[8px] font-medium normal-case px-1 py-0.2 rounded bg-muted text-muted-foreground">
              Paused
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Switch
            checked={Boolean(enabled)}
            onCheckedChange={handleToggle}
            onClick={(e) => e.stopPropagation()}
            className="scale-75 data-[state=checked]:bg-cyan-500"
            title={
              enabled
                ? "Disable WebSocket connections on this page"
                : "Enable WebSocket connections on this page"
            }
          />
          <button
            type="button"
            className="p-0.5 rounded cursor-pointer text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
            onClick={handleAdd}
            title="Map WebSocket Client Listener"
          >
            <Plus size={12} />
          </button>
        </div>
      </div>

      <div className={cn("flex flex-col", !enabled && listeners.length > 0 && "opacity-60")}>
        {listeners.length === 0 ? (
          <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic">
            {enabled
              ? "No WebSocket listeners mapped. Click + to select a WebSocket node & client listener."
              : "WebSockets disabled. Toggle on or click + to map a client listener."}
          </div>
        ) : (
          listeners.map((item) => {
            const wsNode = item.websocketNodeId
              ? nodes.find(
                  (n) => n.id === item.websocketNodeId && n.type === "websocket",
                )
              : undefined;
            const clientListener: WebSocketListenerItem | undefined =
              wsNode && item.websocketListenerId
                ? (wsNode.data?.clientListeners || []).find(
                    (l: WebSocketListenerItem) => l.id === item.websocketListenerId,
                  )
                : undefined;
            const isLinked = Boolean(wsNode && clientListener);
            const displayName =
              clientListener?.name || item.eventName || "Select listener...";

            return (
              <div
                key={item.id}
                className={cn(
                  "flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row transition-colors nodrag",
                  isLinked
                    ? "border-border/40 hover:bg-secondary/20"
                    : "border-destructive/30 bg-destructive/10 hover:bg-destructive/15",
                )}
              >
                <Handle
                  type="source"
                  position={Position.Left}
                  id={`ws-client-listen-out-${item.id}`}
                  className={cn(
                    CANVAS_ROW_HANDLE_CLASS,
                    CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                    "!border-2 !border-background !bg-cyan-500",
                  )}
                  style={{ top: "50%" }}
                  title="Wire WebSocket listener to State Store or action target"
                />

                <div
                  className="flex items-center gap-1.5 overflow-hidden flex-1 cursor-pointer"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "webPageWebSocketListener",
                      id: item.id,
                      nodeId,
                    })
                  }
                >
                  <span
                    className={cn(
                      "text-[8px] font-semibold px-1 py-0.2 rounded border shrink-0",
                      isLinked
                        ? "bg-cyan-500/15 text-cyan-500 border-cyan-500/30"
                        : "font-bold bg-destructive/15 text-destructive border-destructive/30",
                    )}
                  >
                    WS
                  </span>

                  <span
                    className={cn(
                      "text-xs truncate",
                      isLinked
                        ? "font-medium text-foreground"
                        : "font-semibold text-destructive",
                    )}
                    title={displayName}
                  >
                    {displayName}
                  </span>

                  {isLinked && wsNode ? (
                    <span
                      className="text-[9px] px-1 py-0.2 rounded bg-secondary/80 text-muted-foreground font-mono truncate max-w-[100px]"
                      title={`Client listener on ${wsNode.data?.label || "WebSocket"}`}
                    >
                      ← {wsNode.data?.label || "WebSocket"}
                    </span>
                  ) : (
                    <span
                      className="text-[8px] font-bold px-1.5 py-0.5 rounded font-mono uppercase bg-destructive/20 text-destructive border border-destructive/40 flex items-center gap-0.5 shrink-0"
                      title="Click to select a WebSocket node and client listener"
                    >
                      <AlertCircle size={8} /> UNMAPPED
                    </span>
                  )}
                </div>

                <Handle
                  type="target"
                  position={Position.Right}
                  id={`ws-client-listen-in-${item.id}`}
                  className={cn(
                    CANVAS_ROW_HANDLE_CLASS,
                    CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                    "!border-2 !border-background transition-colors",
                    isLinked
                      ? "!bg-cyan-500"
                      : "!bg-destructive ring-2 ring-destructive/50 shadow-xs",
                  )}
                  style={{ top: "50%" }}
                  title={
                    isLinked
                      ? `Connected from ${wsNode?.data?.label || "WebSocket"} → ${displayName}`
                      : "Unmapped WebSocket listener"
                  }
                />

                <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
                  <button
                    type="button"
                    className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveConfigItem({
                        type: "webPageWebSocketListener",
                        id: item.id,
                        nodeId,
                      });
                    }}
                    title="Configure WebSocket listener"
                  >
                    <Settings size={11} />
                  </button>
                  <button
                    type="button"
                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(item.id);
                    }}
                    title="Remove WebSocket listener"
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
