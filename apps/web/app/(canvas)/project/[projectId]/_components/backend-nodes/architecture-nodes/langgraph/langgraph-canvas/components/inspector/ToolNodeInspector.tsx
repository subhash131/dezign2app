import React, { useState, useEffect } from "react";
import type { LangGraphCanvasNode, ToolNodeData } from "@workspace/canvas";
import type { LangGraphStateChannel } from "@/types/canvas";
import {
  ToolNodeHeader,
  ToolCoreConfigSection,
  ToolInputSection,
  ToolPipelineSection,
  ToolReturnBehaviorSection,
  ToolTestCasesSection,
  ToolHeadlessConfigSection,
  ToolAdvancedServerSection,
  ToolErrorHandlingSection,
} from "./tool-node-inspector";

interface ToolNodeInspectorProps {
  selectedToolData: ToolNodeData;
  onDeleteTool: () => void;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  stateChannels: LangGraphStateChannel[];
  nodes?: LangGraphCanvasNode[];
  selectedNodeId?: string | null;
}

export function ToolNodeInspector({
  selectedToolData,
  onDeleteTool,
  onUpdateTool,
  stateChannels,
  nodes = [],
  selectedNodeId,
}: ToolNodeInspectorProps) {
  const [schemaText, setSchemaText] = useState(
    selectedToolData.inputSchema || "",
  );

  // Reset local schema draft when selecting a different Tool node
  useEffect(() => {
    setSchemaText(selectedToolData.inputSchema || "");
  }, [selectedToolData.toolId, selectedToolData.inputSchema]);

  const isHeadless = !!selectedToolData.headless;

  const handleUpdateCommandConfig = (
    updates: Partial<NonNullable<ToolNodeData["commandConfig"]>>,
  ) => {
    onUpdateTool({
      commandConfig: {
        stateUpdates: selectedToolData.commandConfig?.stateUpdates || [],
        ...updates,
      },
    });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* ─── Header & Core Identity ──────────────────────────────────────────── */}
      <ToolNodeHeader
        name={selectedToolData.name}
        toolId={selectedToolData.toolId}
        onDeleteTool={onDeleteTool}
      />

      <ToolCoreConfigSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
        nodes={nodes}
        nodeId={selectedNodeId || selectedToolData.toolId}
      />

      {/* ─── 1. Input Section ────────────────────────────────────────────────── */}
      <ToolInputSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
        schemaText={schemaText}
        setSchemaText={setSchemaText}
      />

      {/* ─── 2. Pipeline Steps (Always Pipeline) ─────────────────────────────── */}
      {!isHeadless && (
        <ToolPipelineSection
          key={selectedToolData.toolId}
          selectedToolData={selectedToolData}
          onUpdateTool={onUpdateTool}
          stateChannels={stateChannels}
          nodes={nodes}
        />
      )}

      {/* ─── 3. Output Section ───────────────────────────────────────────────── */}
      <ToolReturnBehaviorSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
        stateChannels={stateChannels}
        nodes={nodes}
        handleUpdateCommandConfig={handleUpdateCommandConfig}
      />

      {/* ─── 4. Runtime & Error Handling Settings ───────────────────────────── */}
      <ToolHeadlessConfigSection
        isHeadless={isHeadless}
        onUpdateTool={onUpdateTool}
      />

      {!isHeadless && (
        <ToolAdvancedServerSection
          selectedToolData={selectedToolData}
          onUpdateTool={onUpdateTool}
        />
      )}

      <ToolErrorHandlingSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
      />

      {/* ─── 5. Test Cases Section ───────────────────────────────────────────── */}
      <ToolTestCasesSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
      />
    </div>
  );
}
