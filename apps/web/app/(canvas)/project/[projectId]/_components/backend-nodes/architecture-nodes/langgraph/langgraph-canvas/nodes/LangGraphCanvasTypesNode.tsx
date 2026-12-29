import React, { useState, useEffect } from "react";
import { NodeProps, Handle, Position, useReactFlow } from "@xyflow/react";
import { Braces } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import type { LangGraphTypesNode, LangGraphCanvasNode, CustomTypeItem } from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TYPES,
  HANDLE_TYPES_OUT,
} from "../constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasTypesNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphTypesNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Custom Types");

  useEffect(() => {
    setNameValue(data.label || "Custom Types");
  }, [data.label]);

  const updateTypesData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TYPES
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Custom Types";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateTypesData({ label: trimmed });
    }
  };

  const handleDelete = () => {
    if (data.onDeleteTypes) {
      data.onDeleteTypes();
    } else {
      setNodes((nodes) => nodes.filter((node) => node.id !== id));
      setEdges((edges) =>
        edges.filter((edge) => edge.source !== id && edge.target !== id),
      );
    }
  };

  const typesList: CustomTypeItem[] = Array.isArray(data.types) ? data.types : [];
  const typeCount = typesList.length;

  return (
    <StudioNodeCard
      accent="cyan"
      selected={selected}
      className="min-w-[240px] max-w-[320px]"
    >
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_TYPES_OUT}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-cyan-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent, State, or Types Ref node"
      />

      <StudioNodeHeader
        accent="cyan"
        icon={Braces}
        eyebrow="Custom Types"
        label={data.label || "Custom Types"}
        badges={
          <span className="text-[8px] font-mono px-1.5 py-0.2 rounded font-semibold uppercase border border-cyan-500/25 text-cyan-600 dark:text-cyan-400 bg-cyan-500/15">
            {typeCount} {typeCount === 1 ? "type" : "types"}
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Custom Types");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Custom Types"
        onDelete={handleDelete}
        deleteTitle="Delete Types node"
        editTitle="Click to rename"
      />

      {/* Types list preview */}
      <div className="p-3 flex flex-col gap-1.5 max-h-[180px] overflow-y-auto hide-scrollbar">
        {typesList.length === 0 ? (
          <div className="text-center py-2.5 px-2 text-[11px] text-muted-foreground/70 italic border border-dashed border-border/60 rounded-lg">
            No types defined yet. Select node to configure types &amp; schemas.
          </div>
        ) : (
          typesList.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between px-2 py-1.5 rounded-md bg-secondary/30 border border-border/40 text-[11px] font-mono group/item hover:border-cyan-500/30 transition-colors"
            >
              <span className="font-semibold text-foreground truncate mr-2">
                {t.name}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded text-cyan-600 dark:text-cyan-400 bg-cyan-500/10 font-bold border border-cyan-500/20">
                  {t.kind}
                </span>
                {t.fields && t.fields.length > 0 && (
                  <span className="text-[9px] text-muted-foreground font-mono">
                    {t.fields.length} {t.fields.length === 1 ? "field" : "fields"}
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer hint */}
      <div className="px-3 py-1.5 bg-secondary/20 border-t border-border/40 rounded-b-[10px] flex items-center justify-between text-[10px] text-muted-foreground">
        <span className="text-[9px] font-mono text-cyan-600 dark:text-cyan-400">
          out: types_out
        </span>
        <span className="text-[9px]">Double-click or gear to inspect</span>
      </div>
    </StudioNodeCard>
  );
};
