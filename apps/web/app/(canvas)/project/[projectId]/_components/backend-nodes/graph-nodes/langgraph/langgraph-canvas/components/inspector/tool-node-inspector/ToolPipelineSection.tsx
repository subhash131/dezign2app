import React, { useMemo, useState, useCallback } from "react";
import { DragDropContext, Droppable, type DropResult } from "@hello-pangea/dnd";
import { Workflow, Code2, Sparkles, ChevronsUpDown } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import type {
  ToolNodeData,
  ToolImplementationMode,
  LangGraphNodePipelineStep,
  LangGraphNodeStepType,
  LangGraphStateChannel,
} from "@workspace/canvas";
import { BusinessLogicBlock } from "../../../../../../../shared/BusinessLogicBlock";
import {
  buildToolExtraSources,
  createDefaultToolStep,
  resolveEffectiveToolMode,
} from "./toolStepTypes";
import { ToolStepCard } from "./ToolStepCard";
import { ToolAddStepToolbar } from "./ToolAddStepToolbar";

interface ToolPipelineSectionProps {
  selectedToolData: ToolNodeData;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  stateChannels: LangGraphStateChannel[];
  bodyText: string;
  setBodyText: (val: string) => void;
}

export function ToolPipelineSection({
  selectedToolData,
  onUpdateTool,
  stateChannels,
  bodyText,
  setBodyText,
}: ToolPipelineSectionProps) {
  const effectiveMode = resolveEffectiveToolMode(selectedToolData);
  const steps = useMemo<LangGraphNodePipelineStep[]>(
    () => selectedToolData.pipelineSteps || [],
    [selectedToolData.pipelineSteps],
  );

  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    steps.forEach((s) => {
      initial[s.id] = true;
    });
    return initial;
  });

  const extraSources = useMemo(
    () =>
      buildToolExtraSources(
        selectedToolData.inputFields,
        selectedToolData.inputSchema,
        stateChannels,
      ),
    [selectedToolData.inputFields, selectedToolData.inputSchema, stateChannels],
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

  const handleModeSelect = (mode: ToolImplementationMode) => {
    onUpdateTool({ implementationMode: mode });
  };

  const handleAddStep = (type: LangGraphNodeStepType) => {
    const nextStep = createDefaultToolStep(type, steps);
    const nextSteps = [...steps, nextStep];
    setExpandedSteps((prev) => ({ ...prev, [nextStep.id]: true }));
    onUpdateTool({
      implementationMode: "pipeline",
      pipelineSteps: nextSteps,
    });
  };

  const handleUpdateStep = (index: number, updated: LangGraphNodePipelineStep) => {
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
    <div className="flex flex-col gap-3 p-3 bg-secondary/10 rounded-xl border border-border/50">
      {/* Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Workflow className="w-4 h-4 text-emerald-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Tool Execution
          </h3>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-muted/60 p-0.5 border border-border/50 text-[10px]">
          <button
            type="button"
            onClick={() => handleModeSelect("pipeline")}
            className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
              effectiveMode === "pipeline"
                ? "bg-background text-emerald-400 font-semibold shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Workflow className="w-3 h-3" />
            Pipeline
          </button>
          <button
            type="button"
            onClick={() => handleModeSelect("code")}
            className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
              effectiveMode === "code"
                ? "bg-background text-sky-400 font-semibold shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Code2 className="w-3 h-3" />
            Code
          </button>
          <button
            type="button"
            onClick={() => handleModeSelect("natural_language")}
            className={`flex items-center gap-1 px-2 py-1 rounded transition-colors ${
              effectiveMode === "natural_language"
                ? "bg-background text-purple-400 font-semibold shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="w-3 h-3" />
            Prompt
          </button>
        </div>
      </div>

      {effectiveMode === "pipeline" ? (
        <div className="flex flex-col gap-3">
          {steps.length > 0 ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">
                  Steps bind <code className="font-mono text-emerald-400">input.*</code> arguments and chain outputs sequentially.
                </span>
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
                <Droppable droppableId={`tool-pipeline-${selectedToolData.toolId}`}>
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
                          priorSteps={steps.slice(0, idx)}
                          allSteps={steps}
                          stateChannels={stateChannels}
                          extraSources={extraSources}
                          onToggle={() => toggleStep(step.id)}
                          onMoveUp={() => handleMoveStep(idx, idx - 1)}
                          onMoveDown={() => handleMoveStep(idx, idx + 1)}
                          onDelete={() => handleDeleteStep(idx)}
                          onUpdateStep={(updated) => handleUpdateStep(idx, updated)}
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
                No execution steps yet
              </p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Add real capabilities below — query databases, read/write Redis or S3, call external APIs, branch with conditions, or write custom TypeScript.
              </p>
            </div>
          )}

          <ToolAddStepToolbar
            stepCount={steps.length}
            steps={steps}
            onAddStep={handleAddStep}
          />
        </div>
      ) : (
        <BusinessLogicBlock
          mode={effectiveMode}
          onModeChange={(mode) => onUpdateTool({ implementationMode: mode })}
          prompt={selectedToolData.prompt || ""}
          onPromptChange={(prompt) => onUpdateTool({ prompt })}
          code={bodyText}
          onCodeChange={(val) => {
            setBodyText(val);
            onUpdateTool({ functionBody: val });
          }}
          title="Tool Business Logic"
          description="Define tool behavior in natural language or write a custom function"
          onGenerateCode={() => {
            const specText =
              selectedToolData.prompt || selectedToolData.description;
            if (specText && !selectedToolData.functionBody) {
              const generatedCode = `// Tool: ${selectedToolData.name}\n// Spec: ${specText.split("\n").join("\n// ")}\nreturn { success: true, result: "Tool executed successfully" };`;
              setBodyText(generatedCode);
              onUpdateTool({
                functionBody: generatedCode,
                implementationMode: "code",
              });
            }
          }}
        />
      )}
    </div>
  );
}
