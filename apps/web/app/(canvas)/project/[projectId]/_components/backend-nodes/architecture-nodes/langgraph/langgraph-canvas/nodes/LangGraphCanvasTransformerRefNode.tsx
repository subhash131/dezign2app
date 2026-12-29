import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
} from "@xyflow/react";
import { Link2, Shuffle, AlertCircle } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type {
  TransformerRefCanvasNode,
  TransformerCanvasNode,
  LangGraphCanvasNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TRANSFORMER,
  LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF,
  HANDLE_TRANSFORMER_OUT,
} from "../constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasTransformerRefNode = ({
  id,
  data,
  selected,
}: NodeProps<TransformerRefCanvasNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Transformer Ref");

  useEffect(() => {
    setNameValue(data.label || "Transformer Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterTransformers = useMemo(() => {
    return allNodes.filter(
      (n): n is TransformerCanvasNode =>
        n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER,
    );
  }, [allNodes]);

  const selectedMaster = useMemo(() => {
    if (!data.transformerRef) return undefined;
    return availableMasterTransformers.find((m) => m.id === data.transformerRef);
  }, [availableMasterTransformers, data.transformerRef]);

  const updateTransformerRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TRANSFORMER_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Transformer Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateTransformerRefData({ label: trimmed });
    }
  };

  const handleDelete = () => {
    if (data.onDeleteTransformerRef) {
      data.onDeleteTransformerRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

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
        eyebrow="Transformer Ref"
        label={data.label || "Transformer Ref"}
        subtitle={
          <span className="flex items-center gap-1">
            <Link2 className="w-2.5 h-2.5" /> Reusable Reference
          </span>
        }
        badges={
          <span className="px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/25 text-[8px] font-mono uppercase font-semibold">
            REF
          </span>
        }
        monoLabel
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Transformer Ref");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Transformer Ref"
        onDelete={handleDelete}
        deleteTitle="Delete Reference"
        editTitle="Click to rename reference"
      />

      {/* Body / Selector */}
      <div className="p-3 flex flex-col gap-2 nodrag">
        <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
          Master Transformer
        </label>
        <Select
          value={data.transformerRef || ""}
          onValueChange={(val) => {
            const master = availableMasterTransformers.find((m) => m.id === val);
            const masterLabel = master?.data.label || master?.data.functionName || "Transformer";
            updateTransformerRefData({
              transformerRef: val,
              label: `↩ ${masterLabel} (Ref)`,
            });
            setNameValue(`↩ ${masterLabel} (Ref)`);
          }}
        >
          <SelectTrigger className="h-8 text-xs bg-background/50 border-border/60">
            <SelectValue placeholder="Select a transformer..." />
          </SelectTrigger>
          <SelectContent className="z-50">
            {availableMasterTransformers.length === 0 ? (
              <div className="p-2 text-xs text-muted-foreground flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                No master transformers on canvas
              </div>
            ) : (
              availableMasterTransformers.map((m) => (
                <SelectItem key={m.id} value={m.id} className="text-xs">
                  <div className="flex items-center gap-2">
                    <Shuffle className="w-3 h-3 text-purple-600 dark:text-purple-400" />
                    <span>{m.data.label || m.data.functionName || m.id}</span>
                  </div>
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>

        {selectedMaster && (
          <span className="text-[10px] font-mono text-muted-foreground/80 truncate">
            Bound to: <span className="text-purple-600 dark:text-purple-400 font-medium">{selectedMaster.data.label || selectedMaster.data.functionName}</span>
          </span>
        )}
      </div>
    </StudioNodeCard>
  );
};
