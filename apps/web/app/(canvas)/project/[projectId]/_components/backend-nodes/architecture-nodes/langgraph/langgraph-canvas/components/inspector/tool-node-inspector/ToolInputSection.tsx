import React, { useMemo, useState } from "react";
import { ArrowRightToLine } from "lucide-react";
import type { ToolNodeData } from "@workspace/canvas";
import type { Schema } from "@/types/canvas";
import {
  RequestBodyEditor,
  RequestBodyMode,
} from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/RequestBodyEditor";
import {
  resolveToolSchemaFields,
  serializeToolSchemaFields,
} from "./toolStepTypes";

interface ToolInputSectionProps {
  selectedToolData: ToolNodeData;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  schemaText: string;
  setSchemaText: (val: string) => void;
}

export function ToolInputSection({
  selectedToolData,
  onUpdateTool,
  schemaText,
  setSchemaText,
}: ToolInputSectionProps) {
  const [inputMode, setInputMode] = useState<RequestBodyMode>("field_builder");

  const resolvedFields = useMemo(
    () =>
      resolveToolSchemaFields(
        selectedToolData.inputFields,
        selectedToolData.inputSchema ?? schemaText,
      ),
    [selectedToolData.inputFields, selectedToolData.inputSchema, schemaText],
  );

  return (
    <div className="flex flex-col gap-3 p-3 bg-secondary/10 rounded-xl border border-border/50">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ArrowRightToLine className="w-4 h-4 text-emerald-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Input Schema
          </h3>
        </div>
        <span className="text-[10px] font-mono text-muted-foreground">
          {resolvedFields.length} {resolvedFields.length === 1 ? "field" : "fields"}
        </span>
      </div>

      <RequestBodyEditor
        title="Input Parameters (Zod)"
        subtitle="Arguments passed by the LLM — bindable as input.* inside Pipeline Steps"
        mode={inputMode}
        onModeChange={setInputMode}
        schema={{
          id: `tool-in-${selectedToolData.toolId}`,
          fields: resolvedFields,
          rawJson: selectedToolData.inputSchema ?? schemaText ?? "",
        }}
        onSchemaChange={(next: Schema) => {
          if (inputMode === "raw_json") {
            const raw = next.rawJson || "";
            setSchemaText(raw);
            const parsedFields = resolveToolSchemaFields(undefined, raw);
            onUpdateTool({
              inputSchema: raw,
              inputFields: parsedFields.length > 0 ? parsedFields : next.fields,
            });
          } else {
            const fields = next.fields || [];
            const serialized = serializeToolSchemaFields(fields);
            setSchemaText(serialized);
            onUpdateTool({
              inputFields: fields,
              inputSchema: serialized,
            });
          }
        }}
      />
    </div>
  );
}
