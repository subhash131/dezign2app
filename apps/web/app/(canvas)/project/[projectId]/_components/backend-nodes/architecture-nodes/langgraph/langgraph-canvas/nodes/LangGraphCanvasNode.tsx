import React from "react";
import { NodeProps } from "@xyflow/react";
import type { CanvasNode, StepNode } from "@workspace/canvas";
import {
  useLangGraphCanvasNode,
  NodeHandles,
  NodeHeader,
  NodeResourceBadges,
} from "./langgraph-canvas-node";
import { useStudioInspector } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasNode = (props: NodeProps<CanvasNode | StepNode>) => {
  const { id, data, selected } = props;
  const openInspector = useStudioInspector();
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
        selected
          ? "border-sky-500 ring-2 ring-sky-500/20 shadow-sky-500/10"
          : "border-border hover:border-sky-500/50 hover:shadow-lg"
      }`}
    >
      <NodeHandles />

      <NodeHeader
        isEditingName={isEditingName}
        setIsEditingName={setIsEditingName}
        nameValue={nameValue}
        setNameValue={setNameValue}
        handleNameSave={handleNameSave}
        dataName={typeof data.name === "string" ? data.name : data.label}
        onConfigure={() => openInspector(id)}
        handleDelete={handleDelete}
      />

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
