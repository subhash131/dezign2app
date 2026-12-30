import React, { useMemo, useState, useCallback } from "react";
import { DragDropContext, Droppable, type DropResult } from "@hello-pangea/dnd";
import {
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Globe,
  Server,
  Workflow,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import type {
  ToolNodeData,
  LangGraphNodePipelineStep,
  LangGraphNodeStepType,
  LangGraphStateChannel,
  LangGraphCanvasNode,
} from "@workspace/canvas";
import {
  TOOL_SOURCE_API_ENDPOINT,
  TOOL_SOURCE_MCP_SERVER,
} from "../../../constants";
import {
  buildToolExtraSources,
  createDefaultToolStep,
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
    onUpdateTool({
      implementationMode: "pipeline",
      pipelineSteps: nextSteps,
    });
  };

  const handleUpdateStep = (
    index: number,
    updated: LangGraphNodePipelineStep,
  ) => {
    const nextSteps = [...steps];
    nextSteps[index] = updated;
    onUpdateTool({ implementationMode: "pipeline", pipelineSteps: nextSteps });
  };

  const handleDeleteStep = (index: number) => {
    const nextSteps = [...steps];
    nextSteps.splice(index, 1);
    onUpdateTool({ implementationMode: "pipeline", pipelineSteps: nextSteps });
  };

  const handleMoveStep = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= steps.length) return;
    const nextSteps = [...steps];
    const [moved] = nextSteps.splice(fromIndex, 1);
    if (!moved) return;
    nextSteps.splice(toIndex, 0, moved);
    onUpdateTool({ implementationMode: "pipeline", pipelineSteps: nextSteps });
  };

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    if (result.destination.index === result.source.index) return;
    handleMoveStep(result.source.index, result.destination.index);
  };

  // External HTTP / MCP Server tools delegate execution externally (matching EndpointConfig external contract view)
  if (selectedToolData.source === TOOL_SOURCE_API_ENDPOINT) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-border/80 bg-muted/20 text-xs text-muted-foreground flex flex-col gap-1.5">
        <span className="font-semibold text-foreground text-xs flex items-center gap-1.5">
          <Globe size={14} className="text-blue-400" />
          External API Endpoint Tool
        </span>
        <span className="text-[11px] leading-relaxed">
          Requests are sent directly to{" "}
          <code className="font-mono text-foreground">
            {selectedToolData.endpointUrl || "https://api.example.com"}
          </code>{" "}
          with the validated input payload. Switch source to{" "}
          <strong>Inline Code</strong> to configure multi-step Pipeline Steps.
        </span>
      </div>
    );
  }

  if (selectedToolData.source === TOOL_SOURCE_MCP_SERVER) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-border/80 bg-muted/20 text-xs text-muted-foreground flex flex-col gap-1.5">
        <span className="font-semibold text-foreground text-xs flex items-center gap-1.5">
          <Server size={14} className="text-orange-400" />
          Remote MCP Server Tool
        </span>
        <span className="text-[11px] leading-relaxed">
          Executed on MCP connection{" "}
          <code className="font-mono text-foreground">
            {selectedToolData.mcpConnectionId || "unassigned"}
          </code>{" "}
          via remote tool{" "}
          <code className="font-mono text-foreground">
            {selectedToolData.remoteToolName || "unnamed"}
          </code>
          .
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 border border-border/50 rounded-xl overflow-hidden bg-secondary/10">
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
