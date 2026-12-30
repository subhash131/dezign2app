import React, { useMemo } from "react";
import { Draggable } from "@hello-pangea/dnd";
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  Trash2,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Label } from "@workspace/ui/components/label";
import { LocalTextarea } from "../../../../../common";
import {
  ArgumentBindingsSection,
  BufferedInput,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor";
import type {
  AvailableSource,
  LangGraphCanvasNode,
  LangGraphNodePipelineStep,
  LangGraphStateChannel,
  PipelineStepDraft,
  PipelineStepInputBinding,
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

  // Build availableSources for transformer / inline steps by combining prior step outputs + tool extraSources
  const stepAvailableSources = useMemo<AvailableSource[]>(() => {
    const stepSources: AvailableSource[] = priorSteps
      .filter((s) => s.enabled !== false && (s.outputVariable || s.label))
      .map((s) => {
        const outVar = s.outputVariable?.trim() || s.label || s.id;
        return {
          id: `step:${s.id}`,
          label: `${s.label || s.type} (${outVar})`,
          kind: "step_output" as const,
          stepId: s.id,
          variableName: outVar,
          rootVariableName: outVar,
          paths: [{ path: "", type: "any", description: `Output of ${outVar}` }],
        };
      });

    return [
      ...stepSources,
      ...extraSources,
      {
        id: "env",
        label: "Environment Variables (process.env)",
        kind: "env",
        rootVariableName: "process.env",
        paths: [],
      },
      {
        id: "inline",
        label: "Static / Inline Value",
        kind: "inline",
        paths: [],
      },
    ];
  }, [priorSteps, extraSources]);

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
    if (step.type === "custom_code") {
      const code = (step.customCode || "").trim().replace(/\s+/g, " ");
      return code ? `${code.slice(0, 36)}${code.length > 36 ? "..." : ""}` : "Custom TS snippet";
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

  const handleUpdateBindings = (nextBindings: PipelineStepInputBinding[]) => {
    onUpdateStep({ ...step, inputBindings: nextBindings });
  };

  const genericStep = useMemo<PipelineStepDraft | null>(() => {
    if (isGenericToolPipelineStep(step)) return step;
    if (step.type === "transform") return { ...step, type: "transform" };
    if (
      step.type === "transformer" &&
      (!step.customCode?.trim() ||
        Boolean(
          step.transformerNodeId ||
            step.transformerRef ||
            step.functionRef,
        ))
    ) {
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
          className={`flex flex-col rounded-xl border bg-background/80 transition-colors ${
            snapshot.isDragging
              ? "border-emerald-500/60 shadow-lg ring-1 ring-emerald-500/20"
              : meta?.borderColor || "border-border/60"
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
          {isExpanded && (
            <div className="p-3 flex flex-col gap-3">
              {genericStep ? (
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
              ) : step.type === "custom_code" ? (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-muted-foreground font-medium">
                      Step Label
                    </Label>
                    <BufferedInput
                      className="h-7 text-xs font-mono bg-background/60"
                      value={step.label ?? ""}
                      onCommit={(val) =>
                        onUpdateStep({ ...step, label: val, name: val })
                      }
                      placeholder="customStep"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-muted-foreground font-medium">
                      TypeScript Code (available: <code className="font-mono">input</code> &amp; prior step variables)
                    </Label>
                    <LocalTextarea
                      className="text-[11px] font-mono min-h-[110px] resize-y bg-background"
                      value={step.customCode || ""}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                        onUpdateStep({ ...step, customCode: e.target.value })
                      }
                      placeholder="const normalized = input.query.trim();"
                    />
                  </div>
                </div>
              ) : (
                /* transformer / transform step inside tool */
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-muted-foreground font-medium">
                      Output Variable
                    </Label>
                    <BufferedInput
                      className="h-7 text-xs font-mono bg-background/60"
                      value={step.outputVariable ?? ""}
                      onCommit={(val) =>
                        onUpdateStep({ ...step, outputVariable: val })
                      }
                      placeholder="transformedData"
                    />
                  </div>

                  <ArgumentBindingsSection
                    bindings={step.inputBindings || []}
                    availableSources={stepAvailableSources}
                    onAddBinding={() =>
                      handleUpdateBindings([
                        ...(step.inputBindings || []),
                        {
                          argName: `field${(step.inputBindings?.length || 0) + 1}`,
                          source: { kind: "inline", value: "" },
                        },
                      ])
                    }
                    onUpdateBinding={(idx, updated) => {
                      const next = [...(step.inputBindings || [])];
                      next[idx] = updated;
                      handleUpdateBindings(next);
                    }}
                    onRemoveBinding={(idx) => {
                      const next = [...(step.inputBindings || [])];
                      next.splice(idx, 1);
                      handleUpdateBindings(next);
                    }}
                    onAutoMapArguments={() => {}}
                  />

                  <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-muted-foreground font-medium">
                      Custom Transform Body{" "}
                      <span className="text-muted-foreground/60 font-normal">
                        (optional — leave empty to output mapped object above)
                      </span>
                    </Label>
                    <LocalTextarea
                      className="text-[11px] font-mono min-h-[75px] resize-y bg-background"
                      value={step.customCode || ""}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                        onUpdateStep({ ...step, customCode: e.target.value })
                      }
                      placeholder="return { formatted: String(input.query).toUpperCase() };"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Draggable>
  );
}
