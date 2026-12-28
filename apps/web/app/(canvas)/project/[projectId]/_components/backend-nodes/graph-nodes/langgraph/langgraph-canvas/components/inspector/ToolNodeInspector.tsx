import React, { useState, useEffect } from "react";
import type { ToolNodeData } from "@workspace/canvas";
import type { LangGraphStateChannel } from "@/types/canvas";
import { TOOL_SOURCE_INLINE } from "../../constants";
import {
  ToolNodeHeader,
  ToolCoreConfigSection,
  ToolPipelineSection,
  ToolReturnBehaviorSection,
  ToolHeadlessConfigSection,
  ToolAdvancedServerSection,
  ToolErrorHandlingSection,
} from "./tool-node-inspector";

interface ToolNodeInspectorProps {
  selectedToolData: ToolNodeData;
  onDeleteTool: () => void;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  stateChannels: LangGraphStateChannel[];
}

export function ToolNodeInspector({
  selectedToolData,
  onDeleteTool,
  onUpdateTool,
  stateChannels,
}: ToolNodeInspectorProps) {
  const [schemaText, setSchemaText] = useState(
    selectedToolData.inputSchema || "",
  );
  const [bodyText, setBodyText] = useState(selectedToolData.functionBody || "");

  // Reset local editor drafts when selecting a different Tool node
  useEffect(() => {
    setSchemaText(selectedToolData.inputSchema || "");
    setBodyText(selectedToolData.functionBody || "");
  }, [selectedToolData.toolId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Helpers
  const isHeadless = !!selectedToolData.headless;
  const isInlineSource = (selectedToolData.source || TOOL_SOURCE_INLINE) === TOOL_SOURCE_INLINE;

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
    <div className="flex flex-col gap-6">
      {/* ─── Header ──────────────────────────────────────────────────────────── */}
      <ToolNodeHeader
        name={selectedToolData.name}
        toolId={selectedToolData.toolId}
        onDeleteTool={onDeleteTool}
      />

      {/* ─── 1. Core Config ─────────────────────────────────────────────────── */}
      <ToolCoreConfigSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
        schemaText={schemaText}
        setSchemaText={setSchemaText}
      />

      {/* ─── 2. Return Behavior ─────────────────────────────────────────────── */}
      <ToolReturnBehaviorSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
        stateChannels={stateChannels}
        handleUpdateCommandConfig={handleUpdateCommandConfig}
      />

      {/* ─── 3. Headless Mode ──────────────────────────────────────────────── */}
      <ToolHeadlessConfigSection
        isHeadless={isHeadless}
        onUpdateTool={onUpdateTool}
      />

      {/* ─── 4. Execution Pipeline & Advanced (Server Only) ────────────────── */}
      {!isHeadless && (
        <>
          {isInlineSource && (
            <ToolPipelineSection
              key={selectedToolData.toolId}
              selectedToolData={selectedToolData}
              onUpdateTool={onUpdateTool}
              stateChannels={stateChannels}
              bodyText={bodyText}
              setBodyText={setBodyText}
            />
          )}

          <ToolAdvancedServerSection
            selectedToolData={selectedToolData}
            onUpdateTool={onUpdateTool}
          />
        </>
      )}

      {/* ─── 5. Error Handling ─────────────────────────────────────────────── */}
      <ToolErrorHandlingSection
        selectedToolData={selectedToolData}
        onUpdateTool={onUpdateTool}
      />
    </div>
  );
}
