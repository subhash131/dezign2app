import React from "react";
import { NodeProps } from "@xyflow/react";
import { AlertCircle } from "lucide-react";
import type { CanvasNode, StepNode } from "@workspace/canvas";
import {
  useLangGraphCanvasNode,
  NodeHandles,
  NodeHeader,
  NodeResourceBadges,
} from "./langgraph-canvas-node";
import { useStudioInspector } from "./shared/StudioNodePrimitives";
import type { GraphNodeError } from "../utils/graphValidation";

function getGraphErrorBadgeLabel(type: GraphNodeError["type"]): string {
  switch (type) {
    case "disconnected":
      return "DISCONNECTED";
    case "unreachable_from_start":
      return "UNREACHABLE";
    case "cannot_reach_end":
      return "DEAD END";
  }
}

export const LangGraphCanvasNode = (props: NodeProps<CanvasNode | StepNode>) => {
  const { id, data, selected } = props;
  const openInspector = useStudioInspector();
  const graphError = (data as { graphError?: GraphNodeError }).graphError;
  const hasError = Boolean(graphError);
  const {
    isEditingName,
    setIsEditingName,
    nameValue,
    setNameValue,
    handleDelete,
    handleNameSave,
    boundLLMs,
    boundTools,
    boundToolCount,
    boundMiddlewares,
    boundMiddlewareCount,
    boundStateReducers,
    llmConfig,
    middlewareConfig,
  } = useLangGraphCanvasNode(props);

  return (
    <div
      className={`rounded-xl bg-card border-2 min-w-[320px] max-w-[400px] flex flex-col transition-all duration-200 shadow-md relative group ${
        hasError
          ? selected
            ? "border-destructive ring-2 ring-destructive/40 shadow-destructive/15"
            : "border-destructive/80 ring-1 ring-destructive/30 shadow-destructive/5"
          : selected
            ? "border-sky-500 ring-2 ring-sky-500/20 shadow-sky-500/10"
            : "border-border hover:border-sky-500/50 hover:shadow-lg"
      }`}
    >
      <NodeHandles
        missingIn={graphError?.missingIn}
        missingOut={graphError?.missingOut}
      />

      <NodeHeader
        isEditingName={isEditingName}
        setIsEditingName={setIsEditingName}
        nameValue={nameValue}
        setNameValue={setNameValue}
        handleNameSave={handleNameSave}
        dataName={typeof data.name === "string" ? data.name : data.label}
        onConfigure={() => openInspector(id)}
        handleDelete={handleDelete}
        hasError={hasError}
        errorBadgeLabel={
          graphError ? getGraphErrorBadgeLabel(graphError.type) : undefined
        }
        errorTitle={graphError?.message}
      />

      {graphError && (
        <div className="px-3 py-1.5 bg-destructive/10 border-b border-destructive/25 flex items-center gap-1.5 text-[10px] text-destructive font-medium leading-tight nodrag">
          <AlertCircle size={12} className="shrink-0 text-destructive animate-pulse" />
          <span>{graphError.message}</span>
        </div>
      )}

      {/* Body */}
      <div className="p-3 flex flex-col gap-3">
        <NodeResourceBadges
          boundLLMs={boundLLMs}
          boundTools={boundTools}
          boundToolCount={boundToolCount}
          boundMiddlewares={boundMiddlewares}
          boundMiddlewareCount={boundMiddlewareCount}
          boundStateReducers={boundStateReducers}
          llmConfig={llmConfig}
          middlewareConfig={middlewareConfig}
        />
      </div>
    </div>
  );
};
