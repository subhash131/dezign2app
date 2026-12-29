import React, { useState, useEffect, useRef } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  useStore,
  type Connection,
} from "@xyflow/react";
import {
  AlertCircle,
  AlertTriangle,
  Wrench,
  Settings,
  Trash,
  Zap,
} from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { ToolNode, LangGraphCanvasNode } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  TOOL_SOURCE_MCP_SERVER,
  TOOL_SOURCE_API_ENDPOINT,
  getToolRefIds,
} from "../constants";
import { LocalInput } from "../../../common";
import { useStudioInspector } from "./shared/StudioNodePrimitives";
import {
  isDuplicateToolName,
  removeToolIdFromToolRefNodes,
} from "../hooks/utils/toolRefHelpers";

export const LangGraphCanvasToolNode = ({
  id,
  data,
  selected,
}: NodeProps<ToolNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const storeNodes = useStore((s) => s.nodes) as LangGraphCanvasNode[];
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.name || "my_tool");
  const inputRef = useRef<HTMLInputElement>(null);
  const skipBlurSaveRef = useRef(false);

  useEffect(() => {
    setNameValue(data.name || "my_tool");
  }, [data.name]);

  useEffect(() => {
    if (isEditingName) {
      const focus = () => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      };
      const raf = requestAnimationFrame(focus);
      const timer = setTimeout(focus, 50);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      };
    }
  }, [isEditingName]);

  const updateToolData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TOOL
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = (rawValue?: string) => {
    setIsEditingName(false);
    let trimmed = (rawValue ?? inputRef.current?.value ?? nameValue)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    if (!trimmed) trimmed = "my_tool";
    setNameValue(trimmed);
    if (trimmed !== data.name || trimmed !== data.label) {
      updateToolData({ name: trimmed, label: trimmed });
    }
  };

  const handleOpenConfig = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (data.onOpenInspector) {
      data.onOpenInspector();
    } else {
      openInspector(id);
    }
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (data.onDeleteTool) {
      data.onDeleteTool();
    } else {
      setNodes((nds) =>
        removeToolIdFromToolRefNodes(
          nds.filter((n) => n.id !== id),
          id,
        ),
      );
      setEdges((eds) => eds.filter((edge) => edge.source !== id && edge.target !== id));
    }
  };

  const sourceBadge =
    data.source === TOOL_SOURCE_MCP_SERVER
      ? {
          label: "MCP",
          cls: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
        }
      : data.source === TOOL_SOURCE_API_ENDPOINT
        ? {
            label: "API",
            cls: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
          }
        : {
            label: "INLINE",
            cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
          };

  const returnType = data.returnType || "string";
  const displayName = data.name || "my_tool";
  const activeName = isEditingName
    ? nameValue
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, "_") || "my_tool"
    : displayName;
  const isDuplicateName = isDuplicateToolName(activeName, storeNodes, id);
  const activeStepCount =
    (data.source || "inline") === "inline" &&
    !data.headless &&
    Array.isArray(data.pipelineSteps)
      ? data.pipelineSteps.filter((s) => s.enabled !== false).length
      : 0;

  return (
    <div
      className={cn(
        "group relative flex flex-col rounded-xl bg-card/95 backdrop-blur border-2 min-w-[220px] max-w-[280px] shadow-md transition-all duration-150 cursor-pointer select-none",
        isDuplicateName
          ? "border-destructive ring-2 ring-destructive/30 shadow-destructive/10"
          : selected
            ? "border-emerald-500 shadow-emerald-500/15 ring-1 ring-emerald-500/20"
            : "border-border/80 hover:border-emerald-500/50 hover:shadow-lg",
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-1.5 px-3 py-2.5 w-full rounded-[10px] transition-colors duration-150",
          isDuplicateName && "bg-destructive/10",
        )}
      >
        <div className="flex items-center justify-between gap-3 w-full">
          {/* Icon + Label */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div
              className={cn(
                "p-1.5 rounded-lg border shrink-0 transition-colors",
                isDuplicateName
                  ? "bg-destructive/15 text-destructive border-destructive/30"
                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
              )}
            >
              <Wrench size={14} />
            </div>

            <div className="flex flex-col min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={cn(
                    "text-[8px] uppercase font-bold tracking-wider",
                    isDuplicateName
                      ? "text-destructive"
                      : "text-emerald-600 dark:text-emerald-400",
                  )}
                >
                  Tool
                </span>
                {isDuplicateName && (
                  <span className="text-[7px] font-mono px-1 py-0.2 rounded font-semibold bg-destructive/20 text-destructive border border-destructive/30 flex items-center gap-0.5 shrink-0">
                    <AlertTriangle size={7} />
                    DUPLICATE NAME
                  </span>
                )}
                <span
                  className={cn(
                    "text-[7px] font-mono px-1 py-0.2 rounded font-medium uppercase",
                    sourceBadge.cls,
                  )}
                >
                  {sourceBadge.label}
                </span>
                <span className="text-[7px] font-mono px-1 py-0.2 rounded font-medium bg-secondary text-muted-foreground border border-border/50">
                  {returnType}
                </span>
                {activeStepCount > 0 && (
                  <span className="text-[7px] font-mono px-1 py-0.2 rounded font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    {activeStepCount} {activeStepCount === 1 ? "STEP" : "STEPS"}
                  </span>
                )}
                {data.returnDirect && (
                  <span
                    className="text-[7px] font-mono px-1 py-0.2 rounded font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center gap-0.5"
                    title="Return Direct enabled"
                  >
                    <Zap size={7} />
                    DIRECT
                  </span>
                )}
                {data.headless && (
                  <span className="text-[7px] font-mono px-1 py-0.2 rounded font-medium bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/20 uppercase">
                    HEADLESS
                  </span>
                )}
              </div>

              {isEditingName ? (
                <div
                  className="nodrag nowheel nopan relative flex-1 min-w-0"
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDragStart={(e) => e.stopPropagation()}
                >
                  <LocalInput
                    ref={inputRef}
                    value={nameValue}
                    debounceMs={0}
                    placeholder="Enter tool name..."
                    onChange={(e) => setNameValue(e.target.value)}
                    className={cn(
                      "h-5 text-xs font-semibold font-mono px-1 py-0 bg-background/80 w-full nodrag nokey nowheel nopan",
                      isDuplicateName
                        ? "border-destructive focus-visible:ring-destructive"
                        : "border-border/80",
                    )}
                    autoFocus
                    onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                      if (e.key === "Backspace" || e.key === "Delete") {
                        e.stopPropagation();
                        e.nativeEvent?.stopImmediatePropagation?.();
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        skipBlurSaveRef.current = true;
                        handleNameSave(e.currentTarget.value);
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        skipBlurSaveRef.current = true;
                        setNameValue(displayName);
                        setIsEditingName(false);
                      }
                    }}
                    onBlur={(e) => {
                      if (skipBlurSaveRef.current) {
                        skipBlurSaveRef.current = false;
                        return;
                      }
                      handleNameSave(e.currentTarget.value);
                    }}
                  />
                </div>
              ) : (
                <span
                  className="text-xs font-semibold font-mono text-foreground truncate hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors nodrag"
                  onClick={(e) => {
                    e.stopPropagation();
                    skipBlurSaveRef.current = false;
                    setIsEditingName(true);
                  }}
                  title={displayName}
                >
                  {displayName}
                </span>
              )}
            </div>
          </div>

          {/* Action Buttons: Gear (Settings) + Delete */}
          <div
            className="flex items-center gap-1 shrink-0 nodrag"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="p-1 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted/40 transition-colors cursor-pointer"
              onClick={handleOpenConfig}
              title="Configure Tool"
            >
              <Settings size={13} />
            </button>
            <button
              type="button"
              className="p-1 rounded-md text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
              onClick={handleDelete}
              title="Delete Tool"
            >
              <Trash size={13} />
            </button>
          </div>
        </div>

        {isDuplicateName && (
          <div
            className="flex items-center gap-1.5 px-2 py-1 rounded bg-destructive/15 border border-destructive/30 text-[10px] text-destructive font-medium"
            role="alert"
          >
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span className="truncate">
              Name &quot;{activeName}&quot; must be unique
            </span>
          </div>
        )}
      </div>

      {/* Single outgoing handle on the right - strictly connects only to Tool Ref nodes */}
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_TOOL_OUT}
        isValidConnection={(connection: Connection) => {
          if (!connection.target || connection.targetHandle !== HANDLE_TOOL_IN) {
            return false;
          }
          const targetNode = getNodes().find((n) => n.id === connection.target);
          if (targetNode?.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) {
            return false;
          }
          return !getToolRefIds(targetNode.data).includes(id);
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-emerald-500 border-2 border-background hover:scale-125 transition-all",
        )}
        title="Connect to Tool Ref node (tool_in)"
      />
    </div>
  );
};
