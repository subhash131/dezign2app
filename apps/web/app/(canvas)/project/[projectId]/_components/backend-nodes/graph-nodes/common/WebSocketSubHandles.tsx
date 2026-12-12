import React from "react";
import { Handle, Position } from "@xyflow/react";
import { Settings } from "lucide-react";
import { PipelineStep } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export interface WebSocketSubHandlesProps {
  pipelineSteps?: PipelineStep[];
  nodeId: string;
  itemType: "endpoint" | "event" | "webSocketEvent";
  itemId: string;
  sectionId?: string;
  indentClass?: string;
}

export function getWebSocketEmittingSteps(
  pipelineSteps?: PipelineStep[],
): PipelineStep[] {
  if (!pipelineSteps || pipelineSteps.length === 0) return [];
  return pipelineSteps.filter(
    (s) =>
      s.type === "websocket" ||
      s.type === "websocket_emit" ||
      (s.type === "push_to_client" && s.clientDeliveryProtocol === "WEBSOCKET") ||
      (s.type === "langgraph_invoke" &&
        Boolean(s.langGraphStreamingEnabled) &&
        s.langGraphStreamingProtocol === "websocket"),
  );
}

export const WebSocketSubHandles: React.FC<WebSocketSubHandlesProps> = ({
  pipelineSteps,
  nodeId,
  itemType,
  itemId,
  sectionId,
  indentClass = "pl-6",
}) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const wsSteps = getWebSocketEmittingSteps(pipelineSteps);
  if (wsSteps.length === 0) return null;

  return (
    <div className={cn("flex flex-col gap-1 w-full mt-0.5", indentClass)}>
      {wsSteps.map((step) => {
        const targetWsNode = step.websocketNodeId
          ? nodes.find((n) => n.id === step.websocketNodeId && n.type === "websocket")
          : undefined;
        const matchedEmitter = step.websocketResourceId
          ? (targetWsNode?.data?.emitters || []).find(
              (em) => em.id === step.websocketResourceId,
            )
          : undefined;
        const eventName =
          step.clientDeliverySocketIo?.eventName ||
          step.clientDeliverySocketIo?.eventNames?.find((e) => e.trim().length > 0) ||
          step.clientDeliveryEventName ||
          matchedEmitter?.eventNames?.find((e) => e.trim().length > 0) ||
          matchedEmitter?.name ||
          (step.type === "websocket_emit" && step.name
            ? step.name.replace(/^Emit\s+/i, "")
            : undefined) ||
          (step.type === "langgraph_invoke" ? "agent_stream" : "message");
        const roomName =
          step.clientDeliverySocketIo?.rooms?.[0] ||
          step.clientDeliveryRoom ||
          matchedEmitter?.rooms?.[0] ||
          (step.type === "langgraph_invoke"
            ? step.langGraphStreamingRoom
            : undefined);

        return (
          <div
            key={step.id}
            className="relative flex items-center justify-between w-full group/ws cursor-default"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-[9px] font-medium text-muted-foreground truncate opacity-80 group-hover/ws:opacity-100 transition-opacity flex items-center gap-1 min-w-0 pr-2">
              <span className="text-[8px] opacity-50">↳</span>
              <span className="px-1 py-0.5 bg-cyan-500/15 text-cyan-500 rounded-sm font-mono shrink-0">
                emit ws
              </span>
              <span
                className="truncate font-mono"
                title={`WebSocket Event: ${eventName}`}
              >
                {eventName}
              </span>
              {roomName && (
                <span
                  className="px-1 py-0.5 bg-sky-500/15 text-sky-400 rounded-sm font-mono truncate max-w-[96px]"
                  title={`Room / Channel: ${roomName}`}
                >
                  @{roomName}
                </span>
              )}
            </span>

            <div className="flex items-center gap-1 opacity-0 group-hover/ws:opacity-100 transition-all mr-2 shrink-0">
              <div
                className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveConfigItem({
                    type: itemType,
                    id: itemId,
                    nodeId,
                    ...(sectionId ? { sectionId } : {}),
                  });
                }}
                title="Configure WebSocket event & room"
              >
                <Settings size={12} />
              </div>
            </div>

            <Handle
              type="source"
              position={Position.Right}
              id={`ws-out-${step.id}`}
              className={cn(
                CANVAS_ROW_HANDLE_CLASS,
                CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                "!bg-cyan-500 border-2 border-background transition-all hover:scale-125",
              )}
              style={{ top: "50%" }}
              title={`Connect client to WebSocket event "${eventName}"${roomName ? ` (room: ${roomName})` : ""}`}
            />
          </div>
        );
      })}
    </div>
  );
};
