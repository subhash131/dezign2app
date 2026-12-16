"use client";

import React, { useMemo } from "react";
import { ExternalLink, Trash2, Video } from "lucide-react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  WebPageWebRtcListener,
  WebRtcListenerItem,
} from "@workspace/canvas/types";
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
import { syncWebPageWebRtcListenerEdge } from "./web-page-event-config/action-flow/actionStepCanvasSync";

export interface WebPageWebRtcListenerConfigProps {
  id: string;
  nodeId: string;
}

export const WebPageWebRtcListenerConfig: React.FC<
  WebPageWebRtcListenerConfigProps
> = ({ id, nodeId }) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const pageNode = nodes.find((n) => n.id === nodeId);
  const listeners: WebPageWebRtcListener[] =
    pageNode?.data?.webrtcListeners ?? [];
  const item = listeners.find((l) => l.id === id);

  const rtcNodes = useMemo(
    () => nodes.filter((n) => n.type === "webrtc"),
    [nodes],
  );

  const selectedRtcNode = useMemo(
    () => rtcNodes.find((n) => n.id === item?.webrtcNodeId),
    [rtcNodes, item?.webrtcNodeId],
  );

  const clientListeners: WebRtcListenerItem[] = useMemo(
    () => selectedRtcNode?.data?.rtcClientListeners || [],
    [selectedRtcNode],
  );

  const selectedClientListener = useMemo(
    () => clientListeners.find((l) => l.id === item?.webrtcListenerId),
    [clientListeners, item?.webrtcListenerId],
  );

  if (!pageNode || !item) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        WebRTC listener mapping not found on this page.
      </div>
    );
  }

  const updateItem = (patch: Partial<WebPageWebRtcListener>) => {
    const nextListeners = listeners.map((l) =>
      l.id === id ? { ...l, ...patch } : l,
    );
    updateNode(nodeId, {
      data: {
        ...pageNode.data,
        webrtcEnabled: true,
        webrtcListeners: nextListeners,
      },
    });
  };

  const handleRtcNodeChange = (nextRtcNodeId: string) => {
    const nextRtcNode = rtcNodes.find((n) => n.id === nextRtcNodeId);
    const nextClientListeners: WebRtcListenerItem[] =
      nextRtcNode?.data?.rtcClientListeners || [];
    const singleListener =
      nextClientListeners.length === 1 ? nextClientListeners[0] : undefined;

    updateItem({
      webrtcNodeId: nextRtcNodeId,
      webrtcListenerId: singleListener?.id,
      eventName: singleListener?.name,
    });

    syncWebPageWebRtcListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: id,
      webrtcNodeId: nextRtcNodeId,
      webrtcListenerId: singleListener?.id,
      eventName: singleListener?.name,
    });
  };

  const handleListenerChange = (listenerId: string) => {
    const matched = clientListeners.find((l) => l.id === listenerId);
    updateItem({
      webrtcListenerId: listenerId,
      eventName: matched?.name || item.eventName,
    });
    if (selectedRtcNode) {
      syncWebPageWebRtcListenerEdge({
        webPageNodeId: nodeId,
        listenerMappingId: id,
        webrtcNodeId: selectedRtcNode.id,
        webrtcListenerId: listenerId,
        eventName: matched?.name,
      });
    }
  };

  const handleDelete = () => {
    syncWebPageWebRtcListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: id,
    });
    updateNode(nodeId, {
      data: {
        ...pageNode.data,
        webrtcListeners: listeners.filter((l) => l.id !== id),
      },
    });
    setActiveConfigItem(null);
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-border/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-lg bg-teal-500/10 border border-teal-500/20 text-teal-500">
            <Video className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold truncate">
              {selectedClientListener?.name || item.eventName || "WebRTC Listener"}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Subscribe <strong className="text-foreground">{pageNode.data?.label}</strong> to a{" "}
              <code className="font-mono">WebRtcNode</code> peer consumer
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleDelete}
          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">WebRTC Node</Label>
        <Select
          value={item.webrtcNodeId || ""}
          onValueChange={handleRtcNodeChange}
        >
          <SelectTrigger className="text-xs">
            <SelectValue placeholder="Select WebRTC node..." />
          </SelectTrigger>
          <SelectContent>
            {rtcNodes.map((n) => (
              <SelectItem key={n.id} value={n.id} className="text-xs">
                {n.data?.label || "WebRTC"} (
                {n.data?.rtcServerConfig?.path || "/webrtc-signal"})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Peer Consumer (rtcClientListeners)</Label>
          {selectedRtcNode && selectedClientListener && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 px-1.5 text-[10px] text-teal-500 gap-1"
              onClick={() =>
                setActiveConfigItem({
                  type: "webRtcEvent",
                  id: selectedClientListener.id,
                  nodeId: selectedRtcNode.id,
                  sectionId: "clientListener",
                })
              }
            >
              <ExternalLink className="w-2.5 h-2.5" />
              Edit Consumer
            </Button>
          )}
        </div>
        <Select
          value={item.webrtcListenerId || ""}
          onValueChange={handleListenerChange}
          disabled={!selectedRtcNode}
        >
          <SelectTrigger className="text-xs font-mono">
            <SelectValue placeholder="Select client consumer..." />
          </SelectTrigger>
          <SelectContent>
            {clientListeners.map((cl) => (
              <SelectItem key={cl.id} value={cl.id} className="text-xs font-mono">
                {cl.name || "stream"} ({cl.listenerMode || "message"})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedClientListener && (
        <div className="p-3 rounded-lg border border-teal-500/30 bg-teal-500/5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Mode</span>
            <Badge variant="outline" className="text-[10px] font-mono">
              {selectedClientListener.listenerMode || "message"}
            </Badge>
          </div>
          {selectedClientListener.rooms && selectedClientListener.rooms.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Rooms</span>
              <span className="font-mono text-[11px]">
                {selectedClientListener.rooms.join(", ")}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
