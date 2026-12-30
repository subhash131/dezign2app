import React, { useEffect } from "react";
import { Handle, Position, useUpdateNodeInternals } from "@xyflow/react";
import { Settings } from "lucide-react";
import { PipelineStep } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

export interface WebSocketSubHandlesProps {
  pipelineSteps?: PipelineStep[];
  nodeId: string;
  itemType: "endpoint" | "event" | "webSocketEvent" | "webRtcEvent";
  itemId: string;
  sectionId?: string;
  indentClass?: string;
  handlePosition?: React.ComponentProps<typeof Handle>["position"];
  leftOffsetClass?: string;
}

export function getWebSocketEmittingSteps(
  pipelineSteps?: PipelineStep[],
): PipelineStep[] {
  if (!pipelineSteps || pipelineSteps.length === 0) return [];
  return pipelineSteps.filter(
    (s) =>
      s.type === "websocket_emit" ||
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
  handlePosition,
  leftOffsetClass,
}) => {
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNodeInternals = useUpdateNodeInternals();
  const wsSteps = getWebSocketEmittingSteps(pipelineSteps);
  const wsStepsKey = wsSteps.map((s) => s.id).join("|");

  useEffect(() => {
    if (wsStepsKey && typeof updateNodeInternals === "function") {
      updateNodeInternals(nodeId);
    }
  }, [nodeId, wsStepsKey, updateNodeInternals]);

  if (wsSteps.length === 0) return null;

  const resolvedPosition =
    handlePosition ??
    (itemType === "endpoint" || itemType === "event"
      ? Position.Left
      : Position.Right);
  const isLeftHandle = resolvedPosition === Position.Left;
  const resolvedLeftOffsetClass =
    leftOffsetClass ??
    (itemType === "endpoint" || itemType === "event"
      ? "-left-[19px]"
      : CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS);

  return (
    <div className="flex flex-col gap-1 w-full mt-0.5">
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
            <span
              className={cn(
                "text-[9px] font-medium text-muted-foreground truncate opacity-80 group-hover/ws:opacity-100 transition-opacity flex items-center gap-1 min-w-0 pr-2",
                indentClass,
              )}
            >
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
              position={resolvedPosition}
              id={`ws-out-${step.id}`}
              className={cn(
                CANVAS_ROW_HANDLE_CLASS,
                isLeftHandle
                  ? resolvedLeftOffsetClass
                  : CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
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
