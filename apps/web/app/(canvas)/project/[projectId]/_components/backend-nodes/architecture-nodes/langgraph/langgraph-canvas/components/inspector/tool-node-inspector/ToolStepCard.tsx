import React, { useMemo } from "react";
import { Draggable } from "@hello-pangea/dnd";
import {
  AlertTriangle,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Trash2,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import type {
  AvailableSource,
  LangGraphCanvasNode,
  LangGraphNodePipelineStep,
  LangGraphStateChannel,
  PipelineStepDraft,
} from "@workspace/canvas";
import { LANGGRAPH_STEP_META } from "../agent-inspector/stepTypes";
import { AgentGenericPipelineStepContent } from "../agent-inspector/AgentGenericPipelineStepContent";
import {
  isGenericToolPipelineStep,
  toPipelineStepDrafts,
} from "./toolStepTypes";

interface ToolStepCardProps {
  step: LangGraphNodePipelineStep;
  index: number;
  isFirst: boolean;
  isLast: boolean;
  isExpanded: boolean;
  isUnconfigured?: boolean;
  priorSteps: LangGraphNodePipelineStep[];
  allSteps: LangGraphNodePipelineStep[];
  stateChannels: LangGraphStateChannel[];
  extraSources: AvailableSource[];
  nodes?: LangGraphCanvasNode[];
  onToggle: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
  onUpdateStep: (updatedStep: LangGraphNodePipelineStep) => void;
}

export function ToolStepCard({
  step,
  index,
  isFirst,
  isLast,
  isExpanded,
  isUnconfigured = false,
  priorSteps,
  allSteps,
  stateChannels,
  extraSources,
  nodes = [],
  onToggle,
  onMoveUp,
  onMoveDown,
  onDelete,
  onUpdateStep,
}: ToolStepCardProps) {
  const meta = LANGGRAPH_STEP_META[step.type];
  const Icon = meta?.icon;

  const priorDrafts = useMemo(
    () => toPipelineStepDrafts(priorSteps),
    [priorSteps],
  );
  const allDrafts = useMemo(
    () => toPipelineStepDrafts(allSteps),
    [allSteps],
  );

  const summary = useMemo(() => {
    const outVar = step.outputVariable?.trim()
      ? `→ ${step.outputVariable.trim()}`
      : "";
    if (step.type === "db_operation") {
      return `${step.operationId || "DB Query"} ${outVar}`.trim();
    }
    if (step.type === "external_call") {
      const urlBinding = step.inputBindings?.find((b) => b.argName === "url");
      const urlLabel =
        urlBinding?.source.kind === "inline"
          ? String(urlBinding.source.value || "")
          : step.functionRef?.name || step.externalEndpointId || "HTTP API";
      return `${urlLabel} ${outVar}`.trim();
    }
    if (step.type === "transformer" || step.type === "transform") {
      const fnName = step.functionRef?.name || step.transformerName;
      const count = step.inputBindings?.length || 0;
      const label = fnName
        ? `${fnName} (${count} in)`
        : `${count} mapped inputs`;
      return `${label} ${outVar}`.trim();
    }
    return outVar || step.description || meta?.description || step.type;
  }, [step, meta?.description]);

  const genericStep = useMemo<PipelineStepDraft | null>(() => {
    if (isGenericToolPipelineStep(step)) return step;
    if (step.type === "transform" || step.type === "transformer") {
      return { ...step, type: "transform" };
    }
    return null;
  }, [step]);

  return (
    <Draggable draggableId={step.id} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={`flex flex-col rounded-xl border transition-colors ${
            snapshot.isDragging
              ? "border-emerald-500/60 shadow-lg ring-1 ring-emerald-500/20 bg-background"
              : isUnconfigured
                ? "border-destructive/70 ring-1 ring-destructive/25 bg-destructive/[0.03]"
                : `bg-background/80 ${meta?.borderColor || "border-border/60"}`
          }`}
        >
          {/* Step Header */}
          <div className="flex items-center gap-1.5 px-2.5 py-2 border-b border-border/30 bg-secondary/20 rounded-t-xl">
            <div
              {...provided.dragHandleProps}
              className="p-0.5 text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing"
              title="Drag to reorder"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </div>

            <button
              type="button"
              onClick={onToggle}
              className="flex items-center gap-1.5 flex-1 min-w-0 text-left"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              )}
              {Icon && (
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${meta?.color || "text-emerald-400"}`}
                />
              )}
              <span className="text-[11px] font-semibold text-foreground shrink-0">
                {index + 1}. {step.label || meta?.label || step.type}
              </span>
              {isUnconfigured && (
                <AlertTriangle
                  className="w-3 h-3 text-destructive shrink-0"
                  aria-label="Unconfigured inputs"
                />
              )}
              <span className="text-[10px] font-mono text-muted-foreground/80 truncate ml-1">
                {summary}
              </span>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                disabled={isFirst}
                onClick={onMoveUp}
                title="Move up"
              >
                <ArrowUp className="w-3 h-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                disabled={isLast}
                onClick={onMoveDown}
                title="Move down"
              >
                <ArrowDown className="w-3 h-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
                onClick={onDelete}
                title="Remove step"
              >
                <Trash2 className="w-3 h-3" />
              </Button>
            </div>
          </div>

          {/* Step Body */}
          {isExpanded && genericStep && (
            <div className="p-3 flex flex-col gap-3">
              <AgentGenericPipelineStepContent
                step={genericStep}
                index={index}
                priorSteps={priorDrafts}
                allSteps={allDrafts}
                stateChannels={stateChannels}
                extraSources={extraSources}
                langGraphNodes={nodes}
                onUpdateStep={onUpdateStep}
              />
            </div>
          )}
        </div>
      )}
    </Draggable>
  );
}
