import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { GitMerge, Zap } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { StudioNodeCard, StudioNodeHeader } from "./shared/StudioNodePrimitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Badge } from "@workspace/ui/components/badge";
import type {
  LangGraphStateReducerRefNode,
  LangGraphCanvasNode,
  StateGlobalNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_STATE_GLOBAL,
  LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF,
  HANDLE_STATE_IN,
  HANDLE_STATE_OUT,
} from "../constants";
import { useStudioInspector } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasStateReducerRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphStateReducerRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "State Reducer Ref");

  useEffect(() => {
    setNameValue(data.label || "State Reducer Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const stateGlobalNode = useMemo(() => {
    return allNodes.find(
      (n): n is StateGlobalNode => n.type === LANGGRAPH_CANVAS_NODE_STATE_GLOBAL,
    );
  }, [allNodes]);

  const availableChannels = useMemo(() => {
    return stateGlobalNode?.data?.stateChannels || [
      { key: "messages", type: "messages", reducer: "add_messages" },
    ];
  }, [stateGlobalNode]);

  const currentChannel = useMemo(() => {
    return availableChannels.find((c) => c.key === data.targetChannelKey) || availableChannels[0];
  }, [availableChannels, data.targetChannelKey]);

  const updateRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_STATE_REDUCER_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "State Reducer Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateRefData({ label: trimmed });
    }
  };

  const handleSelectChannel = (channelKey: string) => {
    updateRefData({
      targetChannelKey: channelKey,
      label: `Mutate: ${channelKey}`,
    });
    setNameValue(`Mutate: ${channelKey}`);
  };

  const handleSelectMode = (mode: "append" | "set" | "overwrite" | "untracked") => {
    updateRefData({ mode });
  };

  const handleDelete = () => {
    if (data.onDeleteStateReducerRef) {
      data.onDeleteStateReducerRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  // Color mappings based on reducer mode
  const mode = data.mode || "append";
  const modeBadgeColor =
    mode === "append"
      ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
      : mode === "overwrite"
        ? "bg-red-500/15 text-red-600 dark:text-red-300 border-red-500/30"
        : mode === "untracked"
          ? "bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/30"
          : "bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30";

  return (
    <StudioNodeCard
      accent="amber"
      selected={selected}
      className="w-[260px]"
    >
      <StudioNodeHeader
        accent="amber"
        icon={GitMerge}
        eyebrow="State Reducer"
        label={nameValue}
        monoLabel
        badges={
          <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 text-[8px] font-mono uppercase font-semibold">
            REF
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "State Reducer Ref");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector("STATE_GLOBAL", "state")}
        configureTitle="Configure State Schema"
        onDelete={handleDelete}
        deleteTitle="Delete Reducer Ref Node"
        editTitle="Click to rename"
      />

      <div className="p-3 flex flex-col gap-2">
        {/* Target State Channel Selector */}
        <div className="flex flex-col gap-1 nodrag">
          <span className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider">
            Target Channel
          </span>
          <Select
            value={data.targetChannelKey || availableChannels[0]?.key || "messages"}
            onValueChange={handleSelectChannel}
          >
            <SelectTrigger className="h-7 text-xs font-mono bg-secondary/50 border-border/50">
              <SelectValue placeholder="Select channel" />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              {availableChannels.map((c) => (
                <SelectItem key={c.key} value={c.key} className="text-xs">
                  {c.key} ({c.type})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Mutation Mode */}
        <div className="flex items-center justify-between nodrag bg-secondary/30 p-1.5 rounded-lg border border-border/40">
          <div className="flex flex-col">
            <span className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider">
              Mutation Mode
            </span>
            <span className="text-[9px] text-muted-foreground font-mono">
              {mode === "append"
                ? "ReducedValue (concat)"
                : mode === "overwrite"
                  ? "Overwrite(...) bypass"
                  : mode === "untracked"
                    ? "UntrackedValue"
                    : "Direct replacement"}
            </span>
          </div>
          <Select
            value={mode}
            onValueChange={(val) => handleSelectMode(val as "append" | "set" | "overwrite" | "untracked")}
          >
            <SelectTrigger className={`h-6 text-[10px] font-mono font-bold w-24 border ${modeBadgeColor}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              <SelectItem value="append">append</SelectItem>
              <SelectItem value="set">set</SelectItem>
              <SelectItem value="overwrite">overwrite</SelectItem>
              <SelectItem value="untracked">untracked</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Connection Info */}
        <div className="text-[9px] text-muted-foreground flex items-center justify-between px-0.5">
          <span className="flex items-center gap-1 font-mono">
            <Zap className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
            Reducer: <span className="font-bold text-foreground">{currentChannel?.reducer || "add_messages"}</span>
          </span>
          <span className="italic text-[8px]">Connect to Node</span>
        </div>
      </div>

      {/* Source Handle (connects into LangGraphCanvasNode HANDLE_STATE_IN) */}
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_STATE_OUT}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-amber-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to LangGraph Node (state_out)"
      />
    </StudioNodeCard>
  );
};
