import React, { useCallback } from "react";
import { Sparkles, X } from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { STEP_TYPE_ROUTER } from "../../constants";
import type {
  LangGraphStateChannel,
  LangGraphCustomReducer,
  StepNodeData,
  LangGraphLLMNodeData,
  ToolNodeData,
  MiddlewareNodeData,
  AgentNodeData,
  MemoryNodeData,
  OutputNodeData,
  LangGraphLLMNode,
  LangGraphLLMRefNode,
  ToolNode,
  LangGraphToolRefNode,
  MiddlewareNode,
  LangGraphMiddlewareRefNode,
  MemoryNode,
  LangGraphMemoryRefNode,
  OutputNode,
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  TransformerCanvasNodeData,
  LangGraphTypesNodeData,
  LangGraphTypesRefNodeData,
} from "@workspace/canvas";
import { LLMNodeInspector } from "./LLMNodeInspector";
import { StepNodeInspector } from "./StepNodeInspector";
import { ToolNodeInspector } from "./ToolNodeInspector";
import { MiddlewareNodeInspector } from "./MiddlewareNodeInspector";
import { AgentNodeInspector } from "./AgentNodeInspector";
import { MemoryNodeInspector } from "./MemoryNodeInspector";
import { OutputNodeInspector } from "./OutputNodeInspector";
import { TransformerNodeInspector } from "./TransformerNodeInspector";
import { TypesNodeInspector } from "./TypesNodeInspector";
import type { ConnectedRouteInfo } from "../../../LangGraphNode";

interface InspectorTabContentProps {
  selectedStepData: StepNodeData | null;
  selectedLLMData?: LangGraphLLMNodeData | null;
  selectedToolData?: ToolNodeData | null;
  selectedMiddlewareData?: MiddlewareNodeData | null;
  selectedAgentData?: AgentNodeData | null;
  selectedMemoryData?: MemoryNodeData | null;
  selectedOutputData?: OutputNodeData | null;
  selectedTransformerData?: TransformerCanvasNodeData | null;
  selectedTransformerRefData?: TransformerCanvasNodeData | null;
  selectedTypesData?: LangGraphTypesNodeData | null;
  selectedTypesRefData?: LangGraphTypesRefNodeData | null;
  availableLLMNodes?: (LangGraphLLMNode | LangGraphLLMRefNode)[];
  availableToolNodes?: (ToolNode | LangGraphToolRefNode)[];
  availableMiddlewareNodes?: (MiddlewareNode | LangGraphMiddlewareRefNode)[];
  availableMemoryNodes?: (MemoryNode | LangGraphMemoryRefNode)[];
  masterToolNodes?: ToolNode[];
  masterMiddlewareNodes?: MiddlewareNode[];
  nodes?: LangGraphCanvasNode[];
  connectedRoutes?: ConnectedRouteInfo[];
  edges?: LangGraphCanvasEdge[];
  selectedNodeId?: string | null;
  onAddToolRef?: (masterToolId: string) => void;
  onRemoveToolRef?: (toolRefId: string, masterToolId?: string) => void;
  onAddMiddlewareRef?: (masterMwId: string) => void;
  onRemoveMiddlewareRef?: (mwRefId: string, masterMwId?: string) => void;
  onSelectLLM?: (llmId: string | null) => void;
  onToggleTool?: (toolId: string, connect: boolean) => void;
  onToggleMiddleware?: (mwId: string, connect: boolean) => void;
  onToggleMemory?: (memId: string, connect: boolean) => void;
  onDeleteStep: () => void;
  onUpdateStep: (changes: Partial<StepNodeData>) => void;
  onSyncRouterBranchEdge?: (
    branchId: string,
    targetCanvasNodeId: string | null | undefined,
    edgeLabel?: string,
  ) => void;
  onUpdateLLM?: (changes: Partial<LangGraphLLMNodeData>) => void;
  onUpdateTool?: (changes: Partial<ToolNodeData>) => void;
  onUpdateMiddleware?: (changes: Partial<MiddlewareNodeData>) => void;
  onUpdateAgent?: (changes: Partial<AgentNodeData>) => void;
  onUpdateMemory?: (changes: Partial<MemoryNodeData>) => void;
  onUpdateOutput?: (changes: Partial<OutputNodeData>) => void;
  onUpdateTransformer?: (changes: Partial<TransformerCanvasNodeData>) => void;
  onUpdateTypes?: (changes: Partial<LangGraphTypesNodeData>) => void;
  onUpdateTypesRef?: (changes: Partial<LangGraphTypesRefNodeData>) => void;
  onSelectNode?: (nodeId: string) => void;
  stateChannels: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  onClose?: () => void;
}

export function InspectorTabContent({
  selectedStepData,
  selectedLLMData,
  selectedToolData,
  selectedMiddlewareData,
  selectedAgentData,
  selectedMemoryData,
  selectedOutputData,
  selectedTransformerData,
  selectedTransformerRefData,
  selectedTypesData,
  selectedTypesRefData,
  availableLLMNodes,
  availableToolNodes,
  availableMiddlewareNodes,
  availableMemoryNodes,
  masterToolNodes,
  masterMiddlewareNodes,
  nodes,
  edges = [],
  selectedNodeId,
  connectedRoutes = [],
  onAddToolRef,
  onRemoveToolRef,
  onAddMiddlewareRef,
  onRemoveMiddlewareRef,
  onSelectLLM,
  onToggleTool,
  onToggleMiddleware,
  onToggleMemory,
  onDeleteStep,
  onUpdateStep,
  onSyncRouterBranchEdge,
  onUpdateLLM,
  onUpdateTool,
  onUpdateMiddleware,
  onUpdateAgent,
  onUpdateMemory,
  onUpdateOutput,
  onUpdateTransformer,
  onUpdateTypes,
  onUpdateTypesRef,
  onSelectNode,
  stateChannels,
  customReducers,
  onClose,
}: InspectorTabContentProps) {
  const isNonRouterStep = Boolean(
    selectedStepData && selectedStepData.stepType !== STEP_TYPE_ROUTER,
  );

  const effectiveAgentData: AgentNodeData | null = selectedAgentData
    ? selectedAgentData
    : isNonRouterStep && selectedStepData
      ? {
          ...(selectedStepData as unknown as AgentNodeData),
          id: selectedNodeId || selectedStepData.stepId,
          agentId: selectedNodeId || selectedStepData.stepId,
          name: selectedStepData.label,
          label: selectedStepData.label,
        }
      : null;

  const effectiveOnUpdateAgent = useCallback(
    (changes: Partial<AgentNodeData>) => {
      if (selectedAgentData) {
        onUpdateAgent?.(changes);
        return;
      }
      if (isNonRouterStep) {
        const stepChanges: Partial<StepNodeData> = {
          ...(changes as Partial<StepNodeData>),
        };
        if (typeof changes.name === "string" && !("label" in changes)) {
          stepChanges.label = changes.name;
        }
        onUpdateStep(stepChanges);
      }
    },
    [selectedAgentData, isNonRouterStep, onUpdateAgent, onUpdateStep],
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-4 pb-100">
      {onClose && (
        <div className="flex items-center justify-between pb-2.5 border-b border-border/40 shrink-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Node Configuration
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-foreground rounded-md"
            onClick={onClose}
            onMouseDown={(e) => e.stopPropagation()}
            title="Close inspector (Esc)"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      )}
      {selectedLLMData ? (
        <LLMNodeInspector
          selectedLLMData={selectedLLMData}
          onDeleteStep={onDeleteStep}
          onUpdateLLM={onUpdateLLM}
        />
      ) : selectedToolData ? (
        <ToolNodeInspector
          selectedToolData={selectedToolData}
          onDeleteTool={onDeleteStep}
          onUpdateTool={onUpdateTool || (() => {})}
          stateChannels={stateChannels}
          nodes={nodes}
          selectedNodeId={selectedNodeId}
        />
      ) : selectedMiddlewareData ? (
        <MiddlewareNodeInspector
          selectedMiddlewareData={selectedMiddlewareData}
          onDeleteMiddleware={onDeleteStep}
          onUpdateMiddleware={onUpdateMiddleware || (() => {})}
          nodes={nodes}
          selectedNodeId={selectedNodeId}
        />
      ) : selectedMemoryData ? (
        <MemoryNodeInspector
          selectedMemoryData={selectedMemoryData}
          onDeleteMemory={onDeleteStep}
          onUpdateMemory={onUpdateMemory || (() => {})}
        />
      ) : selectedOutputData ? (
        <OutputNodeInspector
          selectedOutputData={selectedOutputData}
          onDeleteOutput={onDeleteStep}
          onUpdateOutput={onUpdateOutput || (() => {})}
          stateChannels={stateChannels}
          availableLLMNodes={availableLLMNodes}
          connectedRoutes={connectedRoutes}
          nodes={nodes}
        />
      ) : effectiveAgentData ? (
        <AgentNodeInspector
          selectedAgentData={effectiveAgentData}
          onDeleteAgent={onDeleteStep}
          onUpdateAgent={effectiveOnUpdateAgent}
          availableLLMNodes={availableLLMNodes}
          availableToolNodes={availableToolNodes}
          availableMiddlewareNodes={availableMiddlewareNodes}
          masterToolNodes={masterToolNodes}
          masterMiddlewareNodes={masterMiddlewareNodes}
          nodes={nodes}
          edges={edges}
          selectedNodeId={selectedNodeId}
          onSelectLLM={onSelectLLM}
          onToggleTool={onToggleTool}
          onAddToolRef={onAddToolRef}
          onRemoveToolRef={onRemoveToolRef}
          onToggleMiddleware={onToggleMiddleware}
          onAddMiddlewareRef={onAddMiddlewareRef}
          onRemoveMiddlewareRef={onRemoveMiddlewareRef}
          stateChannels={stateChannels}
          customReducers={customReducers}
        />
      ) : selectedTransformerData || selectedTransformerRefData ? (
        <TransformerNodeInspector
          selectedNodeId={selectedNodeId}
          selectedTransformerData={selectedTransformerData}
          selectedTransformerRefData={selectedTransformerRefData}
          onDeleteTransformer={onDeleteStep}
          onUpdateTransformer={onUpdateTransformer || (() => {})}
          nodes={nodes}
          onSelectNode={onSelectNode}
        />
      ) : selectedTypesData || selectedTypesRefData ? (
        <TypesNodeInspector
          selectedTypesData={selectedTypesData}
          selectedTypesRefData={selectedTypesRefData}
          onDeleteTypes={onDeleteStep}
          onUpdateTypes={onUpdateTypes || (() => {})}
          onUpdateTypesRef={onUpdateTypesRef}
          nodes={nodes}
          onSelectNode={onSelectNode}
        />
      ) : selectedStepData ? (
        <StepNodeInspector
          selectedStepData={selectedStepData}
          onDeleteStep={onDeleteStep}
          onUpdateStep={onUpdateStep}
          stateChannels={stateChannels}
          selectedNodeId={selectedNodeId}
          nodes={nodes}
          edges={edges}
          onSyncRouterBranchEdge={onSyncRouterBranchEdge}
        />
      ) : (
        <div className="flex flex-col items-center justify-center h-full text-center gap-2 p-6 text-muted-foreground">
          <Sparkles className="w-8 h-8 text-muted-foreground/40 stroke-[1.5]" />
          <span className="text-sm font-semibold text-foreground">
            Select a node
          </span>
          <span className="text-xs text-muted-foreground">
            Click any step on the canvas to configure it
          </span>
        </div>
      )}
    </div>
  );
}
