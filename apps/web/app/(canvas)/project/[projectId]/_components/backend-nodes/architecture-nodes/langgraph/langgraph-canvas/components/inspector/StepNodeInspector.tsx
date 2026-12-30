import React from "react";
import { Trash } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { LocalInput } from "../../../../common";
import type { LangGraphStateChannel } from "@/types/canvas";
import type {
  StepNodeData,
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
} from "@workspace/canvas";
import { RouterNodeInspector } from "./RouterNodeInspector";

interface StepNodeInspectorProps {
  selectedStepData: StepNodeData;
  onDeleteStep: () => void;
  onUpdateStep: (changes: Partial<StepNodeData>) => void;
  stateChannels: LangGraphStateChannel[];
  selectedNodeId?: string | null;
  nodes?: LangGraphCanvasNode[];
  edges?: LangGraphCanvasEdge[];
  onSyncRouterBranchEdge?: (
    branchId: string,
    targetCanvasNodeId: string | null | undefined,
    edgeLabel?: string,
  ) => void;
}

export function StepNodeInspector({
  selectedStepData,
  onDeleteStep,
  onUpdateStep,
  stateChannels,
  selectedNodeId,
  nodes,
  edges,
  onSyncRouterBranchEdge,
}: StepNodeInspectorProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/50 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="text-base font-semibold tracking-tight text-foreground">
            Router Config
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
          onClick={onDeleteStep}
        >
          <Trash className="w-3.5 h-3.5 mr-1" /> Delete Step
        </Button>
      </div>

      {/* Label */}
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium">Step Label</Label>
        <LocalInput
          className="h-8 text-xs bg-background/50"
          value={selectedStepData.label}
          onChange={(e) => onUpdateStep({ label: e.target.value })}
        />
      </div>

      {/* Router Node Specific Configuration */}
      <RouterNodeInspector
        selectedStepData={selectedStepData}
        onUpdateStep={onUpdateStep}
        stateChannels={stateChannels}
        selectedNodeId={selectedNodeId}
        nodes={nodes}
        edges={edges}
        onSyncRouterBranchEdge={onSyncRouterBranchEdge}
      />
    </div>
  );
}
