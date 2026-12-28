import React, { useState, useEffect } from "react";
import { NodeProps, Handle, Position, useReactFlow } from "@xyflow/react";
import {
  Wrench,
  Box,
  Server,
  Globe,
  Zap,
  Code2,
  Sparkles,
  FileText,
} from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { ToolNode, LangGraphCanvasNode } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  HANDLE_TOOL_OUT,
  TOOL_SOURCE_INLINE,
  TOOL_SOURCE_MCP_SERVER,
  TOOL_SOURCE_API_ENDPOINT,
} from "../constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasToolNode = ({
  id,
  data,
  selected,
}: NodeProps<ToolNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.name || "my_tool");

  useEffect(() => {
    setNameValue(data.name || "my_tool");
  }, [data.name]);

  const updateToolData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TOOL
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    let trimmed = nameValue
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    if (!trimmed) trimmed = "my_tool";
    setNameValue(trimmed);
    if (trimmed !== data.name) {
      updateToolData({ name: trimmed });
    }
  };

  const getSourceIcon = () => {
    switch (data.source) {
      case TOOL_SOURCE_MCP_SERVER:
        return <Server className="w-3.5 h-3.5 text-orange-400" />;
      case TOOL_SOURCE_API_ENDPOINT:
        return <Globe className="w-3.5 h-3.5 text-blue-400" />;
      case TOOL_SOURCE_INLINE:
      default:
        return <Box className="w-3.5 h-3.5 text-emerald-400" />;
    }
  };

  const getSourceLabel = () => {
    switch (data.source) {
      case TOOL_SOURCE_MCP_SERVER:
        return "MCP Server";
      case TOOL_SOURCE_API_ENDPOINT:
        return "API Endpoint";
      case TOOL_SOURCE_INLINE:
      default:
        return "Inline Code";
    }
  };

  const returnType = data.returnType || "string";

  return (
    <StudioNodeCard
      accent="emerald"
      selected={selected}
      className="min-w-[240px] max-w-[320px]"
    >
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_TOOL_OUT}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-emerald-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Step, Agent, or Tool Ref node"
      />

      <StudioNodeHeader
        accent="emerald"
        icon={Wrench}
        eyebrow="Tool Node"
        label={data.name || "my_tool"}
        monoLabel
        badges={
          <>
            {data.returnDirect && (
              <span
                className="text-[8px] font-semibold px-1.5 py-0.2 rounded font-mono bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 flex items-center gap-0.5"
                title="Return Direct enabled"
              >
                <Zap className="w-2.5 h-2.5" /> Direct
              </span>
            )}
            {data.headless && (
              <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded font-mono bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/25">
                Headless
              </span>
            )}
          </>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.name || "my_tool");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Tool"
        onDelete={data.onDeleteTool}
        deleteTitle="Delete Tool"
        editTitle="Click to rename tool"
      />

      {/* Body: Configuration Summary */}
      <div className="p-3 flex flex-col gap-2 text-xs">
        {/* Description Summary */}
        <div className="flex flex-col gap-1 bg-secondary/20 p-2 rounded border border-border/50 font-mono">
          <span className="text-[9px] text-muted-foreground uppercase font-sans font-bold flex items-center gap-1">
            <FileText className="w-3 h-3 text-emerald-600 dark:text-emerald-500" /> Description / Spec
          </span>
          <span className="text-[10.5px] text-foreground leading-snug line-clamp-2 italic">
            {data.description ? (
              `"${data.description}"`
            ) : (
              <span className="text-muted-foreground/60 not-italic">
                No description provided
              </span>
            )}
          </span>
        </div>

        {/* Configuration Specs Row */}
        <div className="flex items-center justify-between gap-1 text-[10px]">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-secondary/30 border border-border/50 font-medium text-foreground">
            {getSourceIcon()}
            <span>{getSourceLabel()}</span>
          </div>

          <div className="flex items-center gap-1 px-2 py-1 rounded bg-secondary/30 border border-border/50 font-medium font-mono text-muted-foreground uppercase">
            <span>Returns:</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">{returnType}</span>
          </div>
        </div>

        {/* Implementation Mode badge */}
        <div className="flex items-center justify-between text-[9px] font-mono text-muted-foreground bg-secondary/10 px-2 py-1 rounded border border-border/40">
          <span className="flex items-center gap-1">
            {data.implementationMode === "code" || data.functionBody ? (
              <>
                <Code2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span className="text-foreground">Custom Code</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                <span className="text-foreground">AI Natural Spec</span>
              </>
            )}
          </span>
          {data.functionBody && (
            <span className="text-emerald-600 dark:text-emerald-500 font-semibold">
              {data.functionBody.split("\n").length} lines
            </span>
          )}
        </div>
      </div>
    </StudioNodeCard>
  );
};
