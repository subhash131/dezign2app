import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
} from "@xyflow/react";
import { Link2, AlertCircle } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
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
  LangGraphTypesRefNode,
  LangGraphCanvasNode,
  LangGraphTypesNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TYPES,
  LANGGRAPH_CANVAS_NODE_TYPES_REF,
  HANDLE_TYPES_IN,
  HANDLE_TYPES_OUT,
} from "../constants";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";

export const LangGraphCanvasTypesRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphTypesRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Types Ref");

  useEffect(() => {
    setNameValue(data.label || "Types Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterTypes = useMemo(() => {
    return allNodes.filter(
      (n): n is LangGraphTypesNode => n.type === LANGGRAPH_CANVAS_NODE_TYPES,
    );
  }, [allNodes]);

  const selectedMaster = useMemo(() => {
    if (!data.typesRef) return undefined;
    return availableMasterTypes.find((m) => m.id === data.typesRef);
  }, [availableMasterTypes, data.typesRef]);

  const updateTypesRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TYPES_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Types Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateTypesRefData({ label: trimmed });
    }
  };

  // Ensure reference edge from master Types node to this ref node
  useEffect(() => {
    if (!selectedMaster?.id) {
      setEdges((eds) => {
        const hasRef = eds.some(
          (e) => e.type === "langgraph-reference" && e.target === id,
        );
        if (!hasRef) return eds;
        return eds.filter(
          (e) => !(e.type === "langgraph-reference" && e.target === id),
        );
      });
      return;
    }

    const refEdgeId = `edge-types-ref-link-${selectedMaster.id}-${id}`;
    setEdges((eds) => {
      const existingRefEdges = eds.filter(
        (e) => e.type === "langgraph-reference" && e.target === id,
      );

      if (
        existingRefEdges.length === 1 &&
        existingRefEdges[0]?.id === refEdgeId &&
        existingRefEdges[0]?.source === selectedMaster.id
      ) {
        return eds;
      }

      const cleanEdges = eds.filter(
        (e) => !(e.type === "langgraph-reference" && e.target === id),
      );

      return [
        ...cleanEdges,
        {
          id: refEdgeId,
          source: selectedMaster.id,
          target: id,
          type: "langgraph-reference",
          style: {
            stroke: "#06b6d4",
            strokeWidth: 1.5,
            strokeDasharray: "4, 4",
            opacity: 0.6,
          },
          animated: false,
        },
      ];
    });
  }, [selectedMaster?.id, id, setEdges]);

  const handleDelete = () => {
    if (data.onDeleteTypesRef) {
      data.onDeleteTypesRef();
    } else {
      setNodes((nodes) => nodes.filter((node) => node.id !== id));
      setEdges((edges) =>
        edges.filter((edge) => edge.source !== id && edge.target !== id),
      );
    }
  };

  const masterTypesCount = selectedMaster?.data?.types?.length ?? 0;

  return (
    <StudioNodeCard
      accent="cyan"
      selected={selected}
      className="min-w-[240px] max-w-[300px]"
    >
      <Handle
        type="target"
        position={Position.Left}
        id={HANDLE_TYPES_IN}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!bg-cyan-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect from master Types node"
      />
      <Handle
        type="source"
        position={Position.Right}
        id={HANDLE_TYPES_OUT}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-cyan-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent or State node"
      />

      <StudioNodeHeader
        accent="cyan"
        icon={Link2}
        eyebrow="Types Ref"
        label={data.label || "Types Ref"}
        badges={
          <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border border-cyan-500/25 text-[8px] font-mono uppercase font-semibold">
            REF
          </span>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Types Ref");
          setIsEditingName(false);
        }}
        onConfigure={() => openInspector(id)}
        configureTitle="Configure Types Ref"
        onDelete={handleDelete}
        deleteTitle="Delete Types Ref"
        editTitle="Click to rename"
      />

      {/* Master Node Selector */}
      <div className="p-3 flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-muted-foreground">
            Target Types Definition
          </span>
          <Select
            value={data.typesRef || ""}
            onValueChange={(val) => {
              const targetMaster = availableMasterTypes.find((m) => m.id === val);
              updateTypesRefData({
                typesRef: val,
                label: targetMaster?.data?.label
                  ? `${targetMaster.data.label} (Ref)`
                  : "Types Ref",
              });
            }}
          >
            <SelectTrigger className="h-7 text-xs bg-secondary/30">
              <SelectValue placeholder="Select Types Node..." />
            </SelectTrigger>
            <SelectContent>
              {availableMasterTypes.length === 0 ? (
                <div className="p-2 text-[11px] text-muted-foreground text-center">
                  No master Types nodes found. Add a Types / Schemas node first.
                </div>
              ) : (
                availableMasterTypes.map((m) => (
                  <SelectItem key={m.id} value={m.id} className="text-xs font-mono">
                    {m.data.label || m.id} ({m.data.types?.length || 0} types)
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        {/* Status display */}
        {selectedMaster ? (
          <div className="flex items-center justify-between px-2 py-1.5 rounded-md bg-cyan-500/5 border border-cyan-500/20 text-[10px] text-muted-foreground font-mono">
            <span className="truncate max-w-[170px] text-foreground">
              {selectedMaster.data.label || selectedMaster.id}
            </span>
            <span className="text-cyan-600 dark:text-cyan-400 font-bold">
              {masterTypesCount} {masterTypesCount === 1 ? "type" : "types"}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-[10px] text-amber-600 dark:text-amber-400">
            <AlertCircle className="w-3 h-3 shrink-0" />
            <span>Unlinked reference. Select a master Types node above.</span>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
