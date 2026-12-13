"use client";

import React, { useMemo } from "react";
import { Radio, Trash2, ExternalLink } from "lucide-react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  WebPageWebSocketListener,
  WebSocketListenerItem,
} from "@workspace/canvas/types";
import { syncWebPageWebSocketListenerEdge } from "./web-page-event-config/action-flow/actionStepCanvasSync";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";

export interface WebPageWebSocketListenerConfigProps {
  id: string;
  nodeId: string;
}

export const WebPageWebSocketListenerConfig: React.FC<
  WebPageWebSocketListenerConfigProps
> = ({ id, nodeId }) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const pageNode = nodes.find((n) => n.id === nodeId);
  const listeners: WebPageWebSocketListener[] =
    pageNode?.data?.websocketListeners ?? [];
  const item = listeners.find((l) => l.id === id);

  const wsNodes = useMemo(
    () => nodes.filter((n) => n.type === "websocket"),
    [nodes],
  );

  const selectedWsNode = useMemo(
    () => wsNodes.find((n) => n.id === item?.websocketNodeId),
    [wsNodes, item?.websocketNodeId],
  );

  const clientListeners: WebSocketListenerItem[] = useMemo(
    () => selectedWsNode?.data?.clientListeners || [],
    [selectedWsNode],
  );

  const selectedClientListener = useMemo(
    () => clientListeners.find((l) => l.id === item?.websocketListenerId),
    [clientListeners, item?.websocketListenerId],
  );

  if (!pageNode || !item) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebSocket listener mapping not found on this page.
      </div>
    );
  }

  const updateItem = (patch: Partial<WebPageWebSocketListener>) => {
    const nextListeners = listeners.map((l) =>
      l.id === id ? { ...l, ...patch } : l,
    );
    updateNode(nodeId, {
      data: {
        ...pageNode.data,
        websocketEnabled: true,
        websocketListeners: nextListeners,
      },
    });
  };

  const handleWsNodeChange = (nextWsNodeId: string) => {
    const nextWsNode = wsNodes.find((n) => n.id === nextWsNodeId);
    const nextClientListeners: WebSocketListenerItem[] =
      nextWsNode?.data?.clientListeners || [];
    const singleListener =
      nextClientListeners.length === 1 ? nextClientListeners[0] : undefined;

    updateItem({
      websocketNodeId: nextWsNodeId,
      websocketListenerId: singleListener?.id,
      eventName: singleListener?.name,
    });

    syncWebPageWebSocketListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: id,
      websocketNodeId: nextWsNodeId,
      websocketListenerId: singleListener?.id,
    });
  };

  const handleClientListenerChange = (nextListenerId: string) => {
    const listener = clientListeners.find((l) => l.id === nextListenerId);
    updateItem({
      websocketListenerId: nextListenerId,
      eventName: listener?.name,
    });

    syncWebPageWebSocketListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: id,
      websocketNodeId: item.websocketNodeId,
      websocketListenerId: nextListenerId,
    });
  };

  const handleDelete = () => {
    syncWebPageWebSocketListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: id,
    });
    updateNode(nodeId, {
      data: {
        ...pageNode.data,
        websocketListeners: listeners.filter((l) => l.id !== id),
      },
    });
    setActiveConfigItem(null);
  };

  const displayName =
    selectedClientListener?.name || item.eventName || "Unmapped Listener";

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <Radio size={14} className="text-cyan-500 shrink-0" />
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 font-mono bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/30"
            >
              WS CLIENT LISTENER
            </Badge>
          </div>
          <h3 className="text-sm font-semibold truncate">{displayName}</h3>
          <p className="text-[11px] text-muted-foreground truncate">
            {selectedWsNode
              ? `From ${selectedWsNode.data?.label || "WebSocket"}`
              : "Select a WebSocket node and client listener below"}
          </p>
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
          onClick={handleDelete}
          title="Remove WebSocket listener"
        >
          <Trash2 size={14} />
        </Button>
      </div>

      {/* 2-Selector Mapping Card */}
      <div className="flex flex-col gap-3 p-3 rounded-xl border bg-card">
        <div className="flex flex-col gap-1.5">
          <Label className="text-[11px] font-semibold">1. WebSocket Node</Label>
          {wsNodes.length === 0 ? (
            <div className="text-[11px] text-muted-foreground italic p-2 rounded border border-dashed">
              No WebSocket nodes on canvas yet. Add a WebSocket node first.
            </div>
          ) : (
            <Select
              value={item.websocketNodeId || ""}
              onValueChange={handleWsNodeChange}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Select a WebSocket node..." />
              </SelectTrigger>
              <SelectContent>
                {wsNodes.map((ws) => {
                  const eng = ws.data?.engine === "ws" ? "WS" : "IO";
                  const path =
                    ws.data?.serverConfig?.path ||
                    (eng === "WS" ? "/ws" : "/socket.io");
                  const count = (ws.data?.clientListeners || []).length;
                  return (
                    <SelectItem key={ws.id} value={ws.id} className="text-xs">
                      <span className="flex items-center gap-2">
                        <span className="font-medium">
                          {ws.data?.label || "WebSocket"}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {eng} · {path} ({count}C)
                        </span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-[11px] font-semibold">
              2. Client Listener
            </Label>
            {selectedWsNode && (
              <button
                type="button"
                className="text-[10px] text-cyan-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                onClick={() =>
                  setActiveConfigItem({
                    type: "websocket",
                    id: selectedWsNode.id,
                    nodeId: selectedWsNode.id,
                    sectionId: "client",
                  })
                }
              >
                Open WebSocket Node <ExternalLink size={10} />
              </button>
            )}
          </div>

          {!selectedWsNode ? (
            <Select disabled value="">
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Select a WebSocket node first..." />
              </SelectTrigger>
              <SelectContent />
            </Select>
          ) : clientListeners.length === 0 ? (
            <div className="text-[11px] text-amber-500 p-2 rounded border border-amber-500/30 bg-amber-500/5">
              No client consumers (listeners) defined on{" "}
              <strong>{selectedWsNode.data?.label || "WebSocket"}</strong>. Add
              one under <em>Consumers (Inbound)</em> in its client section.
            </div>
          ) : (
            <Select
              value={item.websocketListenerId || ""}
              onValueChange={handleClientListenerChange}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Select a client listener..." />
              </SelectTrigger>
              <SelectContent>
                {clientListeners.map((cl) => (
                  <SelectItem key={cl.id} value={cl.id} className="text-xs">
                    <span className="flex items-center gap-2">
                      <span className="font-mono font-medium">
                        {cl.name || "message"}
                      </span>
                      {cl.rooms && cl.rooms.length > 0 && (
                        <span className="text-[10px] font-mono text-muted-foreground">
                          @{cl.rooms.join(", ")}
                        </span>
                      )}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {selectedClientListener && (
          <div className="pt-2 border-t flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Handler &amp; payload schema are configured on the WebSocket node.</span>
            <button
              type="button"
              className="text-cyan-500 hover:underline font-medium shrink-0 ml-2 cursor-pointer"
              onClick={() =>
                setActiveConfigItem({
                  type: "webSocketEvent",
                  id: selectedClientListener.id,
                  nodeId: selectedWsNode!.id,
                  sectionId: "clientListener",
                })
              }
            >
              Configure Listener →
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
