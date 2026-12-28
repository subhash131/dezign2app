import React, { useState, useEffect } from "react";
import { NodeProps, Handle, Position, useReactFlow } from "@xyflow/react";
import { Radio, Zap, Plug, Globe } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { OutputNode, LangGraphCanvasNode } from "@workspace/canvas";
import { LANGGRAPH_CANVAS_NODE_OUTPUT } from "../constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

const TRANSPORT_BADGES = {
  sse: {
    label: "SSE Stream",
    color: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    icon: Radio,
  },
  websocket: {
    label: "WebSocket Push",
    color: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    icon: Plug,
  },
  event: {
    label: "Event Publisher",
    color: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    icon: Zap,
  },
  webhook: {
    label: "Webhook Dispatcher",
    color: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    icon: Globe,
  },
  rest: {
    label: "REST Response",
    color: "bg-secondary text-foreground border-border/50",
    icon: Radio,
  },
};

export const LangGraphCanvasOutputNode = ({
  id,
  data,
  selected,
}: NodeProps<OutputNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(
    data.name || data.label || "Output Channel",
  );

  useEffect(() => {
    setNameValue(data.name || data.label || "Output Channel");
  }, [data.name, data.label]);

  const updateOutputData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_OUTPUT
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    let trimmed = nameValue.trim();
    if (!trimmed) trimmed = "Output Channel";
    setNameValue(trimmed);
    if (trimmed !== data.name) {
      updateOutputData({ name: trimmed, label: trimmed });
    }
  };

  const channelType = data.type || "sse";
  const badgeInfo = TRANSPORT_BADGES[channelType] || TRANSPORT_BADGES.sse;
  const TransportIcon = badgeInfo.icon;

  return (
    <StudioNodeCard
      accent="primary"
      selected={selected}
      className="min-w-[260px] max-w-[340px]"
    >
      {/* Target handle from step nodes */}
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!bg-primary !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect execution step output to this channel"
      />

      <StudioNodeHeader
        accent="primary"
        icon={TransportIcon}
        eyebrow="Output Channel"
        label={data.name || data.label || "Output Channel"}
        subtitle="Yields to Invoking Route"
        badges={
          <span
            className={cn(
              "text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold uppercase border",
              badgeInfo.color,
            )}
          >
            {badgeInfo.label}
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.name || data.label || "Output Channel");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Output Channel"
        onDelete={data.onDeleteOutput}
        deleteTitle="Delete Output Channel"
        editTitle="Click to rename output channel"
      />

      {/* Content */}
      <div className="p-3 flex flex-col gap-2 nodrag text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
            Stream Exit
          </span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded border font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 flex items-center gap-1">
            <Radio className="w-2.5 h-2.5" /> Yields to Endpoint
          </span>
        </div>
        <p className="text-[10px] text-muted-foreground leading-relaxed">
          Yields event stream directly back to the invoking API route in PipelineStepEditor.
        </p>
      </div>
    </StudioNodeCard>
  );
};
