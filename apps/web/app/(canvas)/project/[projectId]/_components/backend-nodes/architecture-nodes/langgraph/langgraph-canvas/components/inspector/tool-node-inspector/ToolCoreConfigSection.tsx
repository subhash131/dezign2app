import React from "react";
import { AlertCircle, BoxSelect } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { Label } from "@workspace/ui/components/label";
import type { LangGraphCanvasNode, ToolNodeData } from "@workspace/canvas";
import { LocalInput, LocalTextarea } from "../../../../../common";
import { isDuplicateToolName } from "../../../hooks/utils/toolRefHelpers";

interface ToolCoreConfigSectionProps {
  selectedToolData: ToolNodeData;
  onUpdateTool: (changes: Partial<ToolNodeData>) => void;
  nodes?: LangGraphCanvasNode[];
  nodeId?: string;
}

export function ToolCoreConfigSection({
  selectedToolData,
  onUpdateTool,
  nodes = [],
  nodeId,
}: ToolCoreConfigSectionProps) {
  const currentNodeId = nodeId || selectedToolData.toolId;
  const persistedDuplicate = isDuplicateToolName(
    selectedToolData.name || "",
    nodes,
    currentNodeId,
  );
  const activeError = persistedDuplicate
    ? `A tool named "${selectedToolData.name}" already exists. Tool names must be unique.`
    : null;

  const handleNameChange = (val: string) => {
    const snake = val
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    onUpdateTool({ name: snake, label: snake });
  };

  return (
    <div className="flex flex-col gap-4 p-3 bg-secondary/10 rounded-xl border border-border/50">
      <div className="flex items-center gap-2 mb-1">
        <BoxSelect className="w-4 h-4 text-emerald-500" />
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
          Core Config
        </h3>
      </div>

      <div className="flex flex-col gap-2">
        <Label className="text-xs font-semibold text-foreground">
          Name (snake_case)
        </Label>
        <LocalInput
          value={selectedToolData.name}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            handleNameChange(e.target.value)
          }
          className={cn(
            "h-7 text-xs font-mono bg-background",
            activeError && "border-destructive focus-visible:ring-destructive",
          )}
          placeholder="my_awesome_tool"
          aria-invalid={Boolean(activeError)}
        />
        {activeError && (
          <p
            className="text-[11px] text-destructive flex items-center gap-1"
            role="alert"
          >
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span>{activeError}</span>
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label className="text-xs font-semibold text-foreground">
          Description
        </Label>
        <LocalTextarea
          value={selectedToolData.description || ""}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
            onUpdateTool({ description: e.target.value })
          }
          className="text-xs min-h-[60px] resize-y bg-background"
          placeholder="Describe when the agent should call this tool and what it returns..."
        />
      </div>
    </div>
  );
}
