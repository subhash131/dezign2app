import React from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { AlertCircle, AlertTriangle, GitBranch } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_COMPACT_HANDLE_CLASS,
  CANVAS_COMPACT_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { StepNode } from "@workspace/canvas";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";
import type { GraphNodeError } from "../utils/graphValidation";

export function LangGraphCanvasRouterNode({
  id,
  data,
  selected,
}: NodeProps<StepNode>) {
  const openInspector = useStudioInspector();
  const branches = data.routerConfig?.branches || [];
  const graphError = (data as { graphError?: GraphNodeError }).graphError;
  const hasError = Boolean(graphError);

  return (
    <StudioNodeCard
      accent="sky"
      selected={selected}
      hasError={hasError}
      className="min-w-[260px] max-w-[340px]"
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 !border-background hover:!scale-125 transition-transform z-10",
          graphError?.missingIn ? "!bg-destructive animate-pulse" : "!bg-sky-500",
        )}
        title={graphError?.missingIn ? "Missing incoming flow from START" : "Router input"}
      />

      <StudioNodeHeader
        accent="sky"
        hasError={hasError}
        icon={GitBranch}
        eyebrow="Conditional Router"
        label={data.label || "Conditional Router"}
        badges={
          graphError ? (
            <span
              className="text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold bg-destructive/20 text-destructive border border-destructive/30 flex items-center gap-0.5 shrink-0"
              title={graphError.message}
            >
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
              {graphError.type === "disconnected"
                ? "DISCONNECTED"
                : graphError.type === "unreachable_from_start"
                  ? "UNREACHABLE"
                  : "DEAD END"}
            </span>
          ) : undefined
        }
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Router"
        onDelete={data.onDeleteStep}
        deleteTitle="Delete router"
      />

      {graphError && (
        <div className="px-3 py-1.5 bg-destructive/10 border-b border-destructive/25 flex items-center gap-1.5 text-[10px] text-destructive font-medium leading-tight nodrag">
          <AlertCircle size={12} className="shrink-0 text-destructive animate-pulse" />
          <span>{graphError.message}</span>
        </div>
      )}

      <div className="flex flex-col gap-1.5 p-3">
        {branches.length === 0 ? (
          <div className="rounded-md border border-dashed border-border/60 px-2 py-3 text-center text-[10px] text-muted-foreground">
            No conditions configured
          </div>
        ) : (
          branches.map((branch, index) => {
            const branchId = branch.id || `branch_${index}`;
            const description = branch.isDefault
              ? "default"
              : `${branch.field || "state"} ${branch.operator} ${branch.value ?? ""}`;
            return (
              <div
                key={branchId}
                className="relative flex items-center gap-2 rounded-md border border-border/50 bg-secondary/30 px-2 py-1.5 pr-3"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-foreground">
                  {branch.label || `Route ${index + 1}`}
                </span>
                <span
                  className="max-w-[105px] truncate text-[9px] font-mono text-muted-foreground"
                  title={description}
                >
                  {description}
                </span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={branchId}
                  className={cn(
                    CANVAS_COMPACT_HANDLE_CLASS,
                    CANVAS_COMPACT_HANDLE_RIGHT_OFFSET_CLASS,
                    "!bg-sky-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
                  )}
                  title={`Connect ${branch.label || branchId}`}
                />
              </div>
            );
          })
        )}
      </div>
    </StudioNodeCard>
  );
}
