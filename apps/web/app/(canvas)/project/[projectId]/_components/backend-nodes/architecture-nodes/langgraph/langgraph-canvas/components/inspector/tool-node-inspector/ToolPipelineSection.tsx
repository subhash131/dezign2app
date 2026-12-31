import React, { useMemo, useState, useCallback } from "react";
import { DragDropContext, Droppable, type DropResult } from "@hello-pangea/dnd";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Workflow,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import type {
  ToolNodeData,
  LangGraphNodePipelineStep,
  LangGraphNodeStepType,
  LangGraphStateChannel,
  LangGraphCanvasNode,
  ValidationNodeLike,
} from "@workspace/canvas";
import { isStepInputUnconfigured } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  buildToolExtraSources,
  createDefaultToolStep,
  toPipelineStepDrafts,
} from "./toolStepTypes";
import { ToolStepCard } from "./ToolStepCard";
import { ToolAddStepToolbar } from "./ToolAddStepToolbar";

interface ToolPipelineSectionProps {
  selectedToolData: ToolNodeData;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  stateChannels: LangGraphStateChannel[];
  nodes?: LangGraphCanvasNode[];
}

export function ToolPipelineSection({
  selectedToolData,
  onUpdateTool,
  stateChannels,
  nodes = [],
}: ToolPipelineSectionProps) {
  const [pipelineExpanded, setPipelineExpanded] = useState(true);
  const backendNodes = useBackendCanvasStore((s) => s.nodes) || [];
  const steps = useMemo<LangGraphNodePipelineStep[]>(
    () => selectedToolData.pipelineSteps || [],
    [selectedToolData.pipelineSteps],
  );

  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>(
    () => {
      const initial: Record<string, boolean> = {};
      steps.forEach((s) => {
        initial[s.id] = true;
      });
      return initial;
    },
  );

  const extraSources = useMemo(
    () =>
      buildToolExtraSources(
        selectedToolData.inputFields,
        selectedToolData.inputSchema,
        stateChannels,
      ),
    [selectedToolData.inputFields, selectedToolData.inputSchema, stateChannels],
  );

  const validationNodes = useMemo<ValidationNodeLike[]>(
    () => [
      ...(backendNodes as unknown as ValidationNodeLike[]),
      ...(nodes as unknown as ValidationNodeLike[]),
    ],
    [backendNodes, nodes],
  );

  const unconfiguredByStepId = useMemo(() => {
    const map = new Map<string, boolean>();
    const drafts = toPipelineStepDrafts(steps);
    let draftIdx = 0;
    for (const step of steps) {
      if (step.enabled === false) {
        map.set(step.id, false);
        continue;
      }
      if (step.type === "transformer" || step.type === "transform" || drafts[draftIdx]?.id === step.id) {
        const draft =
          drafts.find((d) => d.id === step.id) ??
          (step.type === "transformer" ? { ...step, type: "transform" as const } : undefined);
        if (draft) {
          map.set(step.id, isStepInputUnconfigured(draft, validationNodes));
          draftIdx++;
          continue;
        }
      }
      map.set(step.id, false);
    }
    return map;
  }, [steps, validationNodes]);

  const hasUnconfiguredInputs = useMemo(
    () => Array.from(unconfiguredByStepId.values()).some(Boolean),
    [unconfiguredByStepId],
  );

  const toggleStep = useCallback((stepId: string) => {
    setExpandedSteps((prev) => ({
      ...prev,
      [stepId]: !(prev[stepId] ?? true),
    }));
  }, []);

  const allExpanded =
    steps.length > 0 && steps.every((s) => expandedSteps[s.id] ?? true);

  const handleToggleAll = () => {
    const nextState = !allExpanded;
    const next: Record<string, boolean> = {};
    steps.forEach((s) => {
      next[s.id] = nextState;
    });
    setExpandedSteps(next);
  };

  const handleAddStep = (type: LangGraphNodeStepType) => {
    const nextStep = createDefaultToolStep(type, steps);
    const nextSteps = [...steps, nextStep];
    setPipelineExpanded(true);
    setExpandedSteps((prev) => ({ ...prev, [nextStep.id]: true }));
    onUpdateTool({ pipelineSteps: nextSteps });
  };

  const handleUpdateStep = (
    index: number,
    updated: LangGraphNodePipelineStep,
  ) => {
    const nextSteps = [...steps];
    nextSteps[index] = updated;
    onUpdateTool({ pipelineSteps: nextSteps });
  };

  const handleDeleteStep = (index: number) => {
    const nextSteps = [...steps];
    nextSteps.splice(index, 1);
    onUpdateTool({ pipelineSteps: nextSteps });
  };

  const handleMoveStep = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= steps.length) return;
    const nextSteps = [...steps];
    const [moved] = nextSteps.splice(fromIndex, 1);
    if (!moved) return;
    nextSteps.splice(toIndex, 0, moved);
    onUpdateTool({ pipelineSteps: nextSteps });
  };

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    if (result.destination.index === result.source.index) return;
    handleMoveStep(result.source.index, result.destination.index);
  };

  return (
    <div
      className={`flex flex-col gap-2 border rounded-xl overflow-hidden bg-secondary/10 transition-colors ${
        hasUnconfiguredInputs ? "border-destructive/50" : "border-border/50"
      }`}
    >
      {/* Collapsible header matching EndpointConfig */}
      <button
        type="button"
        className="flex items-center justify-between px-3 py-2.5 hover:bg-muted/20 transition-colors text-left"
        onClick={() => setPipelineExpanded((v) => !v)}
      >
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 flex-wrap">
            <Workflow className="w-4 h-4 text-emerald-500" />
            <span>Pipeline Steps</span>
            {steps.length > 0 && (
              <span className="text-[9px] text-emerald-400 font-mono bg-emerald-500/10 px-1.5 py-0.5 rounded-full lowercase">
                {steps.length} step{steps.length !== 1 ? "s" : ""}
              </span>
            )}
            {hasUnconfiguredInputs && (
              <span className="text-[9px] font-bold text-destructive font-mono bg-destructive/15 border border-destructive/30 px-1.5 py-0.5 rounded-full flex items-center gap-1 normal-case">
                <AlertTriangle className="w-2.5 h-2.5" />
                Unconfigured Inputs
              </span>
            )}
          </p>
          <p className="text-[10px] text-muted-foreground/70 mt-0.5">
            Explicit field-level bindings per step using{" "}
            <code className="font-mono text-emerald-400">input.*</code> arguments.
          </p>
        </div>
        {pipelineExpanded ? (
          <ChevronDown size={14} className="text-muted-foreground/60 shrink-0" />
        ) : (
          <ChevronRight size={14} className="text-muted-foreground/60 shrink-0" />
        )}
      </button>

      {pipelineExpanded && (
        <div className="px-3 pb-3 flex flex-col gap-3">
          {hasUnconfiguredInputs && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs">
              <AlertTriangle size={14} className="shrink-0 text-destructive" />
              <span className="font-medium text-[11px] leading-tight">
                Pipeline has steps with unconfigured input variables. Map all required inputs below.
              </span>
            </div>
          )}

          {steps.length > 0 ? (
            <>
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground"
                  onClick={handleToggleAll}
                >
                  <ChevronsUpDown className="w-3 h-3 mr-1" />
                  {allExpanded ? "Collapse All" : "Expand All"}
                </Button>
              </div>

              <DragDropContext onDragEnd={handleDragEnd}>
                <Droppable
                  droppableId={`tool-pipeline-${selectedToolData.toolId}`}
                >
                  {(provided) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className="flex flex-col gap-2.5"
                    >
                      {steps.map((step, idx) => (
                        <ToolStepCard
                          key={step.id}
                          step={step}
                          index={idx}
                          isFirst={idx === 0}
                          isLast={idx === steps.length - 1}
                          isExpanded={expandedSteps[step.id] ?? true}
                          isUnconfigured={Boolean(unconfiguredByStepId.get(step.id))}
                          priorSteps={steps.slice(0, idx)}
                          allSteps={steps}
                          stateChannels={stateChannels}
                          extraSources={extraSources}
                          nodes={nodes}
                          onToggle={() => toggleStep(step.id)}
                          onMoveUp={() => handleMoveStep(idx, idx - 1)}
                          onMoveDown={() => handleMoveStep(idx, idx + 1)}
                          onDelete={() => handleDeleteStep(idx)}
                          onUpdateStep={(updated) =>
                            handleUpdateStep(idx, updated)
                          }
                        />
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </DragDropContext>
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-border/60 bg-background/40 px-3 py-4 text-center">
              <p className="text-xs font-medium text-foreground/90">
                No pipeline steps configured
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Add DB operations, Redis, S3 storage, external API calls, conditionals, or transforms below.
              </p>
            </div>
          )}

          <ToolAddStepToolbar
            stepCount={steps.length}
            steps={steps}
            onAddStep={handleAddStep}
          />
        </div>
      )}
    </div>
  );
}
