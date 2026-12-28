import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { Link2, AlertCircle, Wrench } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { StudioNodeCard, StudioNodeHeader } from "./shared/StudioNodePrimitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type {
  LangGraphToolRefNode,
  LangGraphCanvasNode,
  ToolNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
} from "../constants";
import { useStudioInspector } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasToolRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphToolRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Tool Ref");

  useEffect(() => {
    setNameValue(data.label || "Tool Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterTools = useMemo(() => {
    return allNodes.filter(
      (n): n is ToolNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
  }, [allNodes]);

  const selectedMaster = useMemo(() => {
    if (!data.toolRef) return undefined;
    return availableMasterTools.find((m) => m.id === data.toolRef);
  }, [availableMasterTools, data.toolRef]);

  const updateToolRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Tool Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateToolRefData({ label: trimmed });
    }
  };

  // Ensure invisible reference edge from the master ToolNode to this ref node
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

    const refEdgeId = `edge-tool-ref-link-${selectedMaster.id}-${id}`;
    setEdges((eds) => {
      const existingRefEdges = eds.filter(
        (e) => e.type === "langgraph-reference" && e.target === id,
      );

      // If exactly one reference edge already exists matching this master, no-op
      if (
        existingRefEdges.length === 1 &&
        existingRefEdges[0]?.id === refEdgeId &&
        existingRefEdges[0]?.source === selectedMaster.id
      ) {
        return eds;
      }

      // Filter out any reference edges targeting this ref node (cleans up stale edges and duplicates)
      const cleanEdges = eds.filter(
        (e) => !(e.type === "langgraph-reference" && e.target === id),
      );

      return [
        ...cleanEdges,
        {
          id: refEdgeId,
          source: selectedMaster.id,
          sourceHandle: HANDLE_TOOL_OUT,
          target: id,
          targetHandle: HANDLE_TOOL_IN,
          type: "langgraph-reference",
          hidden: true,
          data: {},
        },
      ];
    });
  }, [selectedMaster?.id, id, setEdges]);

  const handleSelectMaster = (masterId: string) => {
    const master = availableMasterTools.find((m) => m.id === masterId);
    const masterLabel = master?.data?.name || master?.data?.label || "Tool";
    // Clean up old reference edges when switching master
    setEdges((eds) =>
      eds.filter(
        (e) => !(e.type === "langgraph-reference" && e.target === id),
      ),
    );
    updateToolRefData({
      toolRef: masterId,
      label: `${masterLabel} (Ref)`,
    });
    setNameValue(`${masterLabel} (Ref)`);
  };

  const handleDelete = () => {
    if (data.onDeleteToolRef) {
      data.onDeleteToolRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) =>
        eds.filter(
          (e) => e.source !== id && e.target !== id,
        ),
      );
    }
  };

  const activeSource = selectedMaster?.data?.source || "unconfigured";

  return (
    <StudioNodeCard
      accent="emerald"
      selected={selected}
      className="min-w-[280px] max-w-[340px]"
    >
      {/* Inbound Handle on header (left) for reference from master Tool */}
      <Handle
        type="target"
        position={Position.Left}
        id={HANDLE_TOOL_IN}
        style={{ top: "24px" }}
        isValidConnection={(connection: Connection) =>
          connection.sourceHandle === HANDLE_TOOL_OUT ||
          Boolean(connection.source?.startsWith("tool_"))
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 transition-all hover:!scale-125 z-10",
          selectedMaster?.id
            ? "!bg-emerald-500 !border-background ring-2 ring-emerald-500/30"
            : "!bg-background !border-emerald-500/60 hover:!bg-emerald-500",
        )}
        title="Inbound Tool Reference: Connect from Master Tool"
      />

      {/* Output Handle to connect to step/agent nodes */}
      <Handle
        type="source"
        position={Position.Bottom}
        id={HANDLE_TOOL_OUT}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) =>
          connection.targetHandle === HANDLE_TOOL_IN
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-emerald-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent or Step tools"
      />

      <StudioNodeHeader
        accent="emerald"
        icon={Link2}
        eyebrow="Tool Ref"
        label={data.label || "Tool Ref"}
        subtitle={
          selectedMaster?.data?.name ||
          selectedMaster?.data?.label ||
          "Unbound Reference"
        }
        badges={
          <>
            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[8px] font-mono uppercase font-semibold">
              REF
            </span>
            {selectedMaster && (
              <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono border border-emerald-500/20">
                {activeSource.toUpperCase()}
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
          setNameValue(data.label || "Tool Ref");
          setIsEditingName(false);
        }}
        onConfigure={
          selectedMaster
            ? () => openInspector(selectedMaster.id)
            : undefined
        }
        configureTitle="Configure Master Tool"
        onDelete={handleDelete}
        deleteTitle="Delete Tool Ref"
        editTitle="Click to rename Tool Ref"
      />

      {/* Master Tool Picker */}
      <div className="p-3 flex flex-col gap-1.5 nodrag">
        <label className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
          <span>Referenced Tool</span>
          {selectedMaster && (
            <span className="text-emerald-600 dark:text-emerald-400 font-mono text-[9px]">
              {selectedMaster.data?.name || selectedMaster.data?.label || "Configured"}
            </span>
          )}
        </label>

        {availableMasterTools.length > 0 ? (
          <Select
            value={data.toolRef || ""}
            onValueChange={handleSelectMaster}
          >
            <SelectTrigger className="h-7 text-[10px] bg-background border border-border/60 rounded px-2 font-medium text-foreground nodrag">
              <SelectValue placeholder="Select Master Tool..." />
            </SelectTrigger>
            <SelectContent className="nodrag">
              {availableMasterTools.map((master) => (
                <SelectItem key={master.id} value={master.id}>
                  <div className="flex items-center gap-2">
                    <Wrench className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-semibold text-foreground">
                      {master.data?.name || master.data?.label || master.id}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono">
                      ({master.data?.source || "inline"} - {master.data?.returnType || "string"})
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
              No master Tool on canvas. Add a <strong>Tool</strong> node first.
            </span>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
