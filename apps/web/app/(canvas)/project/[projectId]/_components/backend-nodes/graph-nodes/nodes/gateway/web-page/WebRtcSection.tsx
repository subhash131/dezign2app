import React from "react";
import { Handle, Position } from "@xyflow/react";
import { Plus, Settings, Trash, Video } from "lucide-react";
import {
  BackendNode,
  WebPageWebRtcListener,
  WebRtcListenerItem,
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
import { syncWebPageWebRtcListenerEdge } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-event-config/action-flow/actionStepCanvasSync";

export interface WebRtcSectionProps {
  nodeId: string;
  enabled?: boolean;
  listeners?: WebPageWebRtcListener[];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
  data: BackendNode["data"];
}

export const WebRtcSection: React.FC<WebRtcSectionProps> = ({
  nodeId,
  enabled = false,
  listeners = [],
  updateNode,
  data,
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const nodes = useBackendCanvasStore((s) => s.nodes);

  React.useEffect(() => {
    listeners.forEach((item) => {
      const rtcNode = item.webrtcNodeId
        ? nodes.find((n) => n.id === item.webrtcNodeId && n.type === "webrtc")
        : undefined;
      const clientListener =
        rtcNode && item.webrtcListenerId
          ? (rtcNode.data?.rtcClientListeners || []).find(
              (l: WebRtcListenerItem) => l.id === item.webrtcListenerId,
            )
          : undefined;

      if (enabled && rtcNode && clientListener) {
        syncWebPageWebRtcListenerEdge({
          webPageNodeId: nodeId,
          listenerMappingId: item.id,
          webrtcNodeId: rtcNode.id,
          webrtcListenerId: clientListener.id,
          eventName: clientListener.name || item.eventName,
        });
      } else {
        syncWebPageWebRtcListenerEdge({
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
        webrtcEnabled: nextEnabled,
      },
    });
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newId = `rtccl-${generateId()}`;
    const newListener: WebPageWebRtcListener = {
      id: newId,
    };
    updateNode(nodeId, {
      data: {
        ...data,
        webrtcEnabled: true,
        webrtcListeners: [...listeners, newListener],
      },
    });
    setActiveConfigItem({
      type: "webPageWebRtcListener",
      id: newId,
      nodeId,
    });
  };

  const handleDelete = (listenerId: string) => {
    syncWebPageWebRtcListenerEdge({
      webPageNodeId: nodeId,
      listenerMappingId: listenerId,
    });
    updateNode(nodeId, {
      data: {
        ...data,
        webrtcListeners: listeners.filter((l) => l.id !== listenerId),
      },
    });
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group nodrag">
        <div className="flex items-center gap-1.5">
          <Video
            size={11}
            className={cn(
              enabled ? "text-teal-500" : "text-muted-foreground/60",
            )}
          />
          <span>WebRTC Peers</span>
          {listeners.length > 0 && (
            <span className="text-[9px] px-1 rounded-full font-mono bg-secondary text-muted-foreground">
              {listeners.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Switch
            checked={Boolean(enabled)}
            onCheckedChange={handleToggle}
            className="scale-75 data-[state=checked]:bg-teal-500"
            title={
              enabled
                ? "Disable WebRTC peer connections on this page"
                : "Enable WebRTC peer connections on this page"
            }
          />
          <button
            type="button"
            onClick={handleAdd}
            className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
            title="Subscribe to a WebRtcNode Peer Consumer"
          >
            <Plus size={12} />
          </button>
        </div>
      </div>

      {enabled && (
        <div className="flex flex-col">
          {listeners.length === 0 ? (
            <div className="px-3 py-2 text-[10px] text-muted-foreground/60 italic border-b">
              WebRTC enabled. Click + to map a{" "}
              <code className="font-mono">WebRtcNode</code> peer consumer.
            </div>
          ) : (
            listeners.map((item) => {
              const rtcNode = item.webrtcNodeId
                ? nodes.find(
                    (n) => n.id === item.webrtcNodeId && n.type === "webrtc",
                  )
                : undefined;
              const clientListener =
                rtcNode && item.webrtcListenerId
                  ? (rtcNode.data?.rtcClientListeners || []).find(
                      (l: WebRtcListenerItem) => l.id === item.webrtcListenerId,
                    )
                  : undefined;
              const displayName =
                clientListener?.name || item.eventName || "Unmapped listener";
              const modeLabel = clientListener?.listenerMode || "msg";

              return (
                <div
                  key={item.id}
                  onClick={() =>
                    setActiveConfigItem({
                      type: "webPageWebRtcListener",
                      id: item.id,
                      nodeId,
                    })
                  }
                  className="flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row hover:bg-secondary/20 transition-colors cursor-pointer nodrag"
                >
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={`webrtc-client-listen-in-${item.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!bg-teal-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`WebRTC peer listener "${displayName}"`}
                  />
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span className="text-[8px] font-bold px-1 py-0.2 rounded border font-mono uppercase bg-teal-500/15 text-teal-500 border-teal-500/30 shrink-0">
                      {modeLabel}
                    </span>
                    <span className="font-mono text-xs truncate font-medium">
                      {displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0 mr-1">
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveConfigItem({
                          type: "webPageWebRtcListener",
                          id: item.id,
                          nodeId,
                        });
                      }}
                      title="Configure WebRTC Listener"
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
                      title="Remove WebRTC Listener"
                    >
                      <Trash size={11} />
                    </button>
                  </div>
                  <Handle
                    type="source"
                    position={Position.Right}
                    id={`webrtc-client-listen-out-${item.id}`}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                      "!bg-teal-500 !border-2 !border-background",
                    )}
                    style={{ top: "50%" }}
                    title={`Map "${displayName}" to WebRtcNode consumer`}
                  />
                </div>
              );
            })
          )}
        </div>
      )}
    </>
  );
};
