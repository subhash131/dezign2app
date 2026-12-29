import React from "react";
import { Handle, Position } from "@xyflow/react";
import {
  Brain,
  Trash,
  Wrench,
  Code2,
  Database,
  GitBranch,
  Shuffle,
} from "lucide-react";
import { BackendNode } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "@workspace/ui/components/button";
import { LocalInput } from "../../common";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  STEP_TYPE_LLM_CALL,
  STEP_TYPE_TOOL_NODE,
  STEP_TYPE_CUSTOM_CODE,
  STEP_TYPE_TRANSFORMER,
  STEP_TYPE_VECTOR_SEARCH,
  STEP_TYPE_ROUTER,
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";

const DEFAULT_STEP_LABEL = "Graph Step";

interface LangGraphStepHeaderProps {
  id: string;
  data: BackendNode["data"];
  stepType: string;
  isEditingName: boolean;
  setIsEditingName: (editing: boolean) => void;
  nameValue: string;
  setNameValue: (val: string) => void;
  onSaveName: (rawValue?: string) => void;
  onDelete: (e: React.MouseEvent) => void;
}

export const LangGraphStepHeader: React.FC<LangGraphStepHeaderProps> = ({
  id,
  data,
  stepType,
  isEditingName,
  setIsEditingName,
  nameValue,
  setNameValue,
  onSaveName,
  onDelete,
}) => {
  const isRouter = stepType === STEP_TYPE_ROUTER;
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 px-3 py-2 border-b border-border/60 rounded-t-[10px] relative transition-colors duration-200",
        isRouter
          ? "bg-sky-500/10 text-sky-700 dark:text-sky-400"
          : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="input"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          isRouter ? "!bg-sky-500" : "!bg-emerald-500",
          "!border-2 !border-background hover:!scale-125 transition-transform",
        )}
        style={{ top: "24px" }}
        title="Incoming connection"
      />
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <div
          className={cn(
            "p-1 rounded-md border shrink-0",
            isRouter
              ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/25"
              : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
          )}
        >
          {stepType === STEP_TYPE_LLM_CALL && <Brain className="w-3.5 h-3.5" />}
          {stepType === STEP_TYPE_TOOL_NODE && (
            <Wrench className="w-3.5 h-3.5" />
          )}
          {(stepType === STEP_TYPE_TRANSFORMER || stepType === STEP_TYPE_CUSTOM_CODE) && (
            <Shuffle className="w-3.5 h-3.5" />
          )}
          {stepType === STEP_TYPE_VECTOR_SEARCH && (
            <Database className="w-3.5 h-3.5" />
          )}
          {isRouter && <GitBranch className="w-3.5 h-3.5" />}
          {stepType !== STEP_TYPE_LLM_CALL &&
            stepType !== STEP_TYPE_TOOL_NODE &&
            stepType !== STEP_TYPE_TRANSFORMER &&
            stepType !== STEP_TYPE_CUSTOM_CODE &&
            stepType !== STEP_TYPE_VECTOR_SEARCH &&
            !isRouter && <Brain className="w-3.5 h-3.5" />}
        </div>

        <div className="flex flex-col min-w-0 flex-1">
          <span
            className={cn(
              "text-[9px] uppercase font-bold tracking-wider truncate",
              isRouter
                ? "text-sky-600 dark:text-sky-400"
                : "text-emerald-600 dark:text-emerald-400",
            )}
          >
            {isRouter ? "Conditional Router" : "Graph Step"}
          </span>

          {isEditingName ? (
            <div
              className="nodrag flex-1 min-w-0 mt-0.5"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <LocalInput
                autoFocus
                placeholder="Enter step name..."
                className="h-5 text-xs bg-background/80 px-1.5 py-0 font-semibold text-foreground flex-1 nodrag"
                value={nameValue}
                debounceMs={0}
                onChange={(e) => setNameValue(e.target.value)}
                onBlur={(e) => onSaveName(e.currentTarget.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") onSaveName(e.currentTarget.value);
                  if (e.key === "Escape") {
                    if (!data.label || data.label.trim() === "") {
                      useBackendCanvasStore.getState().deleteNode(id);
                      return;
                    }
                    setNameValue(data.label);
                    setIsEditingName(false);
                  }
                }}
              />
            </div>
          ) : (
            <span
              className="font-semibold text-xs text-foreground truncate cursor-pointer hover:opacity-80 transition-opacity flex-1 min-w-0 nodrag"
              onClick={(e) => {
                e.stopPropagation();
                setIsEditingName(true);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setIsEditingName(true);
              }}
              title="Click or double click to rename step"
            >
              {data.label || "Step"}
            </span>
          )}
        </div>
      </div>

      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-all nodrag shrink-0"
        onClick={onDelete}
        title="Delete step node"
      >
        <Trash className="w-3.5 h-3.5" />
      </Button>
    </div>
  );
};
