import React, { useState } from "react";
import { toast } from "sonner";
import {
  BusinessLogicBlockProps,
  LogicMode,
} from "./business-logic-block/types";
import { HeaderToolbar } from "./business-logic-block/components/HeaderToolbar";
import { ModeSelector } from "./business-logic-block/components/ModeSelector";
import { LogicInputSection } from "./business-logic-block/components/LogicInputSection";
import { CrudConfigSection } from "./business-logic-block/components/CrudConfigSection";
import { InfrastructurePreview } from "./business-logic-block/components/InfrastructurePreview";

export * from "./business-logic-block/types";
export * from "./business-logic-block/utils";
export * from "./business-logic-block/generator";

export const BusinessLogicBlock = React.memo(function BusinessLogicBlock({
  mode = "natural_language",
  onModeChange,
  prompt = "",
  onPromptChange,
  code = "",
  onCodeChange,
  onGenerateCode,
  isGenerating: externalIsGenerating = false,
  title = "Business Logic",
  description,
  promptPlaceholder,
  codePlaceholder,
  codeLanguageLabel = "TypeScript / JavaScript",
  className = "",
  crudConfig = [],
  onCrudConfigChange,
  availableTableNodes = [],
  allNodes = [],
  publishedEvents = [],
  endpointMethod = "POST",
  endpointPath = "/",
  serviceNodeId,
  endpointId,
  nodeId,
  functionName,
  inputTypeName,
  outputTypeName,
  isAsync,
  inputSchema,
  returnSchema,
  onResetContext,
  contextType,
  dbType,
  connectedDatabases,
  importedTransformers,
  packageImports,
}: BusinessLogicBlockProps) {
  const [internalMode, setInternalMode] = useState<LogicMode>(mode);
  const [internalIsGenerating, setInternalIsGenerating] = useState(false);

  const activeMode = onModeChange ? mode : internalMode;
  const isGenerating = externalIsGenerating || internalIsGenerating;

  const handleModeSwitch = (newMode: LogicMode) => {
    if (onModeChange) {
      onModeChange(newMode);
    } else {
      setInternalMode(newMode);
    }
  };

  const handleGenerateCodeAction = async () => {
    if (!onGenerateCode || isGenerating) return;
    if (!prompt || !prompt.trim()) {
      toast.error("Please enter a prompt before generating code.");
      if (activeMode !== "natural_language") {
        handleModeSwitch("natural_language");
      }
      return;
    }
    try {
      setInternalIsGenerating(true);
      await onGenerateCode();
      handleModeSwitch("code");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate code";
      console.error("Error generating code:", err);
      toast.error(msg);
    } finally {
      setInternalIsGenerating(false);
    }
  };

  return (
    <div
      className={`flex flex-col gap-3 p-3.5 bg-secondary/10 rounded-xl border border-border/60 shadow-sm ${className}`}
    >
      <HeaderToolbar
        title={title}
        description={description}
        onGenerateCode={onGenerateCode ? handleGenerateCodeAction : undefined}
        isGenerating={isGenerating}
      />

      <ModeSelector
        activeMode={activeMode}
        onModeSwitch={handleModeSwitch}
      />

      <LogicInputSection
        activeMode={activeMode}
        prompt={prompt}
        onPromptChange={onPromptChange}
        promptPlaceholder={promptPlaceholder}
        code={code}
        onCodeChange={onCodeChange}
        codePlaceholder={codePlaceholder}
        codeLanguageLabel={codeLanguageLabel}
        nodeId={nodeId}
        functionName={functionName}
        inputTypeName={inputTypeName}
        outputTypeName={outputTypeName}
        isAsync={isAsync}
        inputSchema={inputSchema}
        returnSchema={returnSchema}
        onResetContext={onResetContext}
        contextType={contextType}
        dbType={dbType}
        connectedDatabases={connectedDatabases}
        importedTransformers={importedTransformers}
        packageImports={packageImports}
      />

      {onCrudConfigChange && (
        <CrudConfigSection
          crudConfig={crudConfig}
          onCrudConfigChange={onCrudConfigChange}
          availableTableNodes={availableTableNodes}
          allNodes={allNodes}
          serviceNodeId={serviceNodeId}
          endpointId={endpointId}
        />
      )}

      <InfrastructurePreview
        crudConfig={crudConfig}
        availableTableNodes={availableTableNodes}
        publishedEvents={publishedEvents}
        endpointMethod={endpointMethod}
      />
    </div>
  );
});
BusinessLogicBlock.displayName = "BusinessLogicBlock";
