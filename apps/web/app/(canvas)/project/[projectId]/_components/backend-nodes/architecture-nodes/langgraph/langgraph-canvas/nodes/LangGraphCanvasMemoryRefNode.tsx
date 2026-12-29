import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { Link2, AlertCircle, Database } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import {
  StudioNodeCard,
  StudioNodeHeader,
  useStudioInspector,
} from "./shared/StudioNodePrimitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type {
  LangGraphMemoryRefNode,
  LangGraphCanvasNode,
  MemoryNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_MEMORY,
  LANGGRAPH_CANVAS_NODE_MEMORY_REF,
  HANDLE_MEMORY_IN,
  HANDLE_MEMORY_OUT,
} from "../constants";
export const LangGraphCanvasMemoryRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphMemoryRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Memory Ref");

  useEffect(() => {
    setNameValue(data.label || "Memory Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterMemories = useMemo(() => {
    return allNodes.filter(
      (n): n is MemoryNode => n.type === LANGGRAPH_CANVAS_NODE_MEMORY,
    );
  }, [allNodes]);

  const selectedMaster = useMemo(() => {
    if (!data.memoryRef) return undefined;
    return availableMasterMemories.find((m) => m.id === data.memoryRef);
  }, [availableMasterMemories, data.memoryRef]);

  const updateMemoryRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_MEMORY_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Memory Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateMemoryRefData({ label: trimmed });
    }
  };

  const handleSelectMaster = (masterId: string) => {
    const master = availableMasterMemories.find((m) => m.id === masterId);
    const masterLabel = master?.data?.name || master?.data?.label || "Memory";
    updateMemoryRefData({
      memoryRef: masterId,
      label: `${masterLabel} (Ref)`,
    });
    setNameValue(`${masterLabel} (Ref)`);
  };

  const handleDelete = () => {
    if (data.onDeleteMemoryRef) {
      data.onDeleteMemoryRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const activeCheckpointer = selectedMaster?.data?.checkpointer || "unconfigured";

  return (
    <StudioNodeCard
      accent="amber"
      selected={selected}
      className="min-w-[280px] max-w-[340px]"
    >
      {/* Output Handle to connect to agent nodes */}
      <Handle
        type="source"
        position={Position.Bottom}
        id={HANDLE_MEMORY_OUT}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) =>
          connection.targetHandle === HANDLE_MEMORY_IN
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-amber-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent Memory"
      />

      <StudioNodeHeader
        accent="amber"
        icon={Link2}
        eyebrow="Memory Ref"
        label={data.label || "Memory Ref"}
        subtitle={
          selectedMaster?.data?.label ||
          selectedMaster?.data?.checkpointer ||
          "Unbound Reference"
        }
        badges={
          <>
            <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 text-[8px] font-mono uppercase font-semibold">
              REF
            </span>
            {selectedMaster && (
              <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono border border-amber-500/20">
                {activeCheckpointer.toUpperCase()}
              </span>
            )}
          </>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Memory Ref");
          setIsEditingName(false);
        }}
        onConfigure={
          selectedMaster
            ? () => openInspector(selectedMaster.id, "memory")
            : undefined
        }
        configureTitle="Configure Master Memory"
        onDelete={handleDelete}
        deleteTitle="Delete Memory Ref"
        editTitle="Click to rename Memory Ref"
      />

      {/* Master Memory Picker */}
      <div className="p-3 flex flex-col gap-1.5 nodrag">
        <label className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
          <span>Referenced Memory / DB</span>
          {selectedMaster && (
            <span className="text-amber-600 dark:text-amber-400 font-mono text-[9px]">
              {selectedMaster.data?.label || selectedMaster.data?.checkpointer || "Configured"}
            </span>
          )}
        </label>

        {availableMasterMemories.length > 0 ? (
          <Select
            value={data.memoryRef || ""}
            onValueChange={handleSelectMaster}
          >
            <SelectTrigger className="h-7 text-[10px] bg-background border border-border/60 rounded px-2 font-medium text-foreground nodrag">
              <SelectValue placeholder="Select Master Memory..." />
            </SelectTrigger>
            <SelectContent className="nodrag">
              {availableMasterMemories.map((master) => (
                <SelectItem key={master.id} value={master.id}>
                  <div className="flex items-center gap-2">
                    <Database className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="font-semibold text-foreground">
                      {master.data?.name || master.data?.label || master.id}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono">
                      ({master.data?.checkpointer || "memory"} - {master.data?.threadIdKey || "thread_id"})
                    </span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex items-start gap-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-500 text-[10px]">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              No master Memory on canvas. Add a <strong>Memory config</strong> node first.
            </span>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
