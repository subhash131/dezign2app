import React from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { CheckCircle2 } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { EndNode } from "@workspace/canvas";
import { StudioNodeCard } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasEndNode = ({
  selected,
}: NodeProps<EndNode>) => {
  return (
    <StudioNodeCard
      accent="emerald"
      selected={selected}
      className="px-3 py-2 flex-row items-center gap-2.5 cursor-pointer bg-emerald-500/10"
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!bg-emerald-500 !border-2 !border-background hover:!scale-125 transition-transform",
        )}
        title="Connect execution output to END"
      />
      <div className="p-1 rounded-md border border-emerald-500/25 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5" />
      </div>
      <div className="flex flex-col min-w-0">
        <span className="text-[9px] uppercase font-bold tracking-wider text-emerald-600 dark:text-emerald-400 leading-tight">
          Terminal
        </span>
        <span className="text-xs font-semibold text-foreground tracking-wide leading-tight">
          END
        </span>
      </div>
      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 ml-1">
        __end__
      </span>
    </StudioNodeCard>
  );
};
