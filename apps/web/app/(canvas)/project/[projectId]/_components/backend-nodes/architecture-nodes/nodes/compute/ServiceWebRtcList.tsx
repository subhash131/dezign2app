import React, { useEffect, useMemo, useRef } from "react";
import { Handle, Position } from "@xyflow/react";
import { Plus, Settings, Trash, Video } from "lucide-react";
import { BackendNode, ServiceWebRtcListener } from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { generateId } from "../../common";
import {
  MergedServerWebRtcListener,
  deleteServiceWebRtcListener,
  resolveServiceWebRtcListeners,
  syncServiceWebRtcListenerEdge,
} from "./serviceWebRtcUtils";

export interface ServiceWebRtcListProps {
  nodeId: string;
  listeners?: ServiceWebRtcListener[];
  data: BackendNode["data"];
  updateNode: (id: string, changes: Partial<BackendNode>) => void;
}

export const ServiceWebRtcList: React.FC<ServiceWebRtcListProps> = ({
  nodeId,
  listeners = [],
  data,
  updateNode,
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);

  const allListeners = useMemo<MergedServerWebRtcListener[]>(
    () =>
      resolveServiceWebRtcListeners({
        nodeId,
        storedListeners: listeners,
        nodes,
        edges,
      }),
    [nodeId, listeners, nodes, edges],
  );

  const reconciledEdgeKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const item of allListeners) {
      if (!item.webrtcNodeId || !item.webrtcListenerId) continue;
      const key = `${item.webrtcNodeId}::${item.webrtcListenerId}::${nodeId}::${item.id}`;
      if (reconciledEdgeKeysRef.current.has(key)) continue;
      reconciledEdgeKeysRef.current.add(key);
      syncServiceWebRtcListenerEdge({
        serviceNodeId: nodeId,
        serviceListenerId: item.id,
        webrtcNodeId: item.webrtcNodeId,
        webrtcListenerId: item.webrtcListenerId,
      });
    }
  }, [allListeners, nodeId]);

  if (allListeners.length === 0) {
    return null;
  }

  const handleAdd = () => {
    const newId = `rtcl-${generateId()}`;
    const newListener: ServiceWebRtcListener = {
      id: newId,
      name: "",
      signalingTransport: "websocket",
      listenerMode: "message",
      pipelineSteps: [],
    };
    updateNode(nodeId, {
      data: {
        ...data,
        webRtcListeners: [...listeners, newListener],
      },
    });
    setActiveConfigItem({
      type: "serviceWebRtc",
      id: newId,
      nodeId,
    });
  };

  return (
    <>
      <div className="px-3 py-1 bg-secondary/40 border-t border-b text-[10px] font-bold text-muted-foreground uppercase tracking-wider flex justify-between items-center group">
        <div className="flex items-center gap-1.5">
          <Video size={11} className="text-teal-500 shrink-0" />
          <span>WebRTC Listeners</span>
        </div>
        <button
          type="button"
          onClick={handleAdd}
          className="opacity-0 group-hover:opacity-100 cursor-pointer text-muted-foreground hover:text-foreground transition-all p-0.5 rounded hover:bg-secondary"
          title="Add WebRTC Signaling / DataChannel Listener"
        >
          <Plus size={12} />
        </button>
      </div>
      <div className="flex flex-col">
        {allListeners.map((listener) => (
          <div
            key={listener.id}
            onClick={() =>
              setActiveConfigItem({
                type: "serviceWebRtc",
                id: listener.id,
                nodeId,
              })
            }
            className={cn(
              "flex items-center justify-between px-3 py-1.5 border-b text-xs relative group/row hover:bg-secondary/20 transition-colors cursor-pointer nodrag",
            )}
          >
            <Handle
              type="target"
              position={Position.Left}
              id={`webrtc-listen-in-${listener.id}`}
              className={cn(
                CANVAS_ROW_HANDLE_CLASS,
                CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                "!bg-teal-500 !border-2 !border-background",
              )}
              style={{ top: "50%" }}
              title={`Incoming WebRTC event "${listener.name || "message"}"`}
            />

            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="text-[8px] font-bold px-1 py-0.2 rounded border font-mono uppercase bg-teal-500/15 text-teal-500 border-teal-500/30 shrink-0">
                {listener.listenerMode || "msg"}
              </span>
              <span className="font-mono text-xs truncate font-medium">
                {listener.name || "stream"}
              </span>
            </div>

            <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-all shrink-0">
              <button
                type="button"
                className="p-1 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveConfigItem({
                    type: "serviceWebRtc",
                    id: listener.id,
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
                  deleteServiceWebRtcListener({
                    nodeId,
                    listener,
                    fallbackListeners: listeners,
                  });
                }}
                title="Delete WebRTC Listener"
              >
                <Trash size={11} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
};
