import React from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { Layers } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { PortNode } from "@workspace/canvas";
import { StudioNodeCard } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasPortNode = ({
  data,
  selected,
}: NodeProps<PortNode>) => (
  <StudioNodeCard
    accent="primary"
    selected={selected}
    className="px-3 py-2 flex-row items-center gap-2"
  >
    <Handle
      type="target"
      position={Position.Left}
      id="in"
      className={cn(
        CANVAS_HANDLE_CLASS,
        CANVAS_HANDLE_LEFT_OFFSET_CLASS,
        "!bg-primary !border-2 !border-background hover:!scale-125 transition-transform",
      )}
    />
    <div className="p-1 rounded-md border border-border bg-muted text-muted-foreground shrink-0">
      <Layers className="w-3.5 h-3.5" />
    </div>
    <div className="flex flex-col min-w-0">
      <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground leading-tight">
        Port
      </span>
      <span className="font-semibold text-xs text-foreground truncate leading-tight">
        {data.label}
      </span>
    </div>
  </StudioNodeCard>
);
