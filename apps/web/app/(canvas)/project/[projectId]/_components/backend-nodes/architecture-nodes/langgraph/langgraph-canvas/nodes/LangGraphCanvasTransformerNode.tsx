import React, { useState, useEffect } from "react";
import { NodeProps, Handle, Position, useReactFlow } from "@xyflow/react";
import {
  Shuffle,
  Code2,
} from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type {
  TransformerCanvasNode,
  LangGraphCanvasNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TRANSFORMER,
  HANDLE_TRANSFORMER_OUT,
} from "../constants";
import { toVarName } from "@/lib/compiler/utils";
import { toast } from "sonner";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasTransformerNode = ({
  id,
  data,
  selected,
}: NodeProps<TransformerCanvasNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, setEdges, getNodes } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(
    data.label || data.functionName || "Transformer",
  );

  useEffect(() => {
    setNameValue(data.label || data.functionName || "Transformer");
  }, [data.label, data.functionName]);

  const updateTransformerData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim();
    if (!trimmed) {
      setNameValue(toVarName(data.label || data.functionName || "") || "transformer");
      return;
    }
    const formatted = toVarName(trimmed);
    const isDuplicate = getNodes().some((n) => {
      const d = n.data as { functionName?: string; label?: string } | undefined;
      return (
        n.id !== id &&
        n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER &&
        toVarName(d?.functionName || d?.label || "").toLowerCase() ===
          formatted.toLowerCase()
      );
    });
    if (isDuplicate) {
      toast.error(`A transformer named "${formatted}" already exists. Transformer names must be unique.`);
      setNameValue(toVarName(data.label || data.functionName || "") || "transformer");
      return;
    }
    setNameValue(formatted);
    if (formatted !== data.label || formatted !== data.functionName) {
      updateTransformerData({
        label: formatted,
        functionName: formatted,
      });
    }
  };

  const handleDelete = () => {
    if (data.onDeleteTransformer) {
      data.onDeleteTransformer();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const scope = data.scope || "global";
  const codeBody = data.code || "";

  return (
    <StudioNodeCard
      accent="purple"
      selected={selected}
      className="min-w-[240px] max-w-[320px]"
    >
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_TRANSFORMER_OUT}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-purple-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent Node or Step (transformer_in)"
      />

      <StudioNodeHeader
        accent="purple"
        icon={Shuffle}
        eyebrow="Transformer"
        label={data.label || data.functionName || "Transformer"}
        monoLabel
        badges={
          <span
            className={cn(
              "text-[8px] font-mono uppercase px-1.5 py-0.2 rounded font-semibold border",
              scope === "global"
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25"
                : "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/25",
            )}
          >
            {scope}
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Transformer");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Transformer"
        onDelete={handleDelete}
        deleteTitle="Delete Transformer Node"
        editTitle="Click to rename transformer"
      />

      {/* Body preview */}
      <div className="p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1 font-mono">
            <Code2 className="w-3 h-3 text-purple-600 dark:text-purple-400" />
            TypeScript Logic
          </span>
          {data.inputSchema && data.inputSchema.length > 0 && (
            <span className="text-[9px] font-mono text-muted-foreground">
              {data.inputSchema.length} inputs
            </span>
          )}
        </div>
        <div className="px-2 py-1.5 rounded-md bg-secondary/30 border border-border/40 font-mono text-[10px] text-muted-foreground truncate leading-relaxed">
          {codeBody.trim() ? (
            codeBody.slice(0, 48).replace(/[\r\n]+/g, " ") + "..."
          ) : (
            "(inputs, state, clone) => transformed"
          )}
        </div>
      </div>
    </StudioNodeCard>
  );
};
