"use client";

import React from "react";
import { BusinessLogicBlock } from "../../shared/BusinessLogicBlock";

interface LogicSectionProps {
  nodeId?: string;
  logicMode: "natural_language" | "code";
  prompt: string;
  code: string;
  isAsync?: boolean;
  functionName?: string;
  inputTypeName?: string;
  outputTypeName?: string;
  inputSchema?: Array<{ name: string; type: string; required?: boolean }>;
  returnSchema?: Array<{ name: string; type: string; required?: boolean }>;
  importedTransformers?: import("../../shared/business-logic-block/types").ImportedTransformerItem[];
  packageImports?: import("@workspace/canvas").TransformerPackageImport[];
  onGenerateCode?: () => Promise<void> | void;
  onModeChange: (mode: "natural_language" | "code") => void;
  onPromptChange: (prompt: string) => void;
  onCodeChange: (code: string) => void;
  onAsyncChange: (isAsync: boolean) => void;
}

export const LogicSection = React.memo<LogicSectionProps>(({
  nodeId,
  logicMode,
  prompt,
  code,
  isAsync,
  functionName,
  inputTypeName,
  outputTypeName,
  inputSchema,
  returnSchema,
  importedTransformers,
  packageImports,
  onGenerateCode,
  onModeChange,
  onPromptChange,
  onCodeChange,
  onAsyncChange,
}) => {
  const firstInputParam = inputSchema?.[0]?.name;
  const dynamicPlaceholder = firstInputParam
    ? `return {\n  result: ${firstInputParam},\n};`
    : `return {\n  result: "transformed",\n};`;

  return (
    <div className="flex flex-col gap-2">
      <BusinessLogicBlock
        mode={logicMode}
        onModeChange={onModeChange}
        prompt={prompt || ""}
        onPromptChange={onPromptChange}
        code={code || ""}
        onCodeChange={onCodeChange}
        onGenerateCode={onGenerateCode}
        title="2. Transformation Logic"
        description="Pure TypeScript function implementation or natural language transformation instructions."
        promptPlaceholder="Describe how the input fields should be mapped and transformed into the return fields..."
        codePlaceholder={dynamicPlaceholder}
        codeLanguageLabel="TypeScript Function"
        nodeId={nodeId}
        functionName={functionName}
        inputTypeName={inputTypeName}
        outputTypeName={outputTypeName}
        isAsync={isAsync}
        inputSchema={inputSchema}
        returnSchema={returnSchema}
        importedTransformers={importedTransformers}
        packageImports={packageImports}
      />

      <label className="flex items-center gap-2 text-[11px] text-muted-foreground/80 cursor-pointer select-none px-1">
        <input
          type="checkbox"
          className="rounded"
          checked={!!isAsync}
          onChange={(e) => onAsyncChange(e.target.checked)}
        />
        <span>async function (returns Promise)</span>
      </label>
    </div>
  );
});
LogicSection.displayName = "LogicSection";
