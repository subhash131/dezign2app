import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { Link2, AlertCircle, Wrench, Settings, Trash2, Plus } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { StudioNodeCard, StudioNodeHeader } from "./shared/StudioNodePrimitives";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@workspace/ui/components/combobox";

interface ToolRefOption {
  value: string;
  label: string;
  source: string;
  returnType: string;
}
import type {
  LangGraphToolRefNode,
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  ToolNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  TOOL_SOURCE_INLINE,
  getToolRefIds,
} from "../constants";
import { toast } from "sonner";
import { useStudioInspector } from "./shared/StudioNodePrimitives";
import {
  computeToolRefLabel,
  isAgentToolTargetNode,
  removeToolIdFromToolRefNodes,
} from "../hooks/utils/toolRefHelpers";

export const LangGraphCanvasToolRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphToolRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<
    LangGraphCanvasNode,
    LangGraphCanvasEdge
  >();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Tool Ref");
  const [toolSearchQuery, setToolSearchQuery] = useState("");

  useEffect(() => {
    setNameValue(data.label || "Tool Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterTools = useMemo(() => {
    return allNodes.filter(
      (n): n is ToolNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
  }, [allNodes]);

  const toolRefIds = useMemo(() => getToolRefIds(data), [data]);

  const selectedMasters = useMemo(() => {
    return toolRefIds
      .map((tid) => availableMasterTools.find((m) => m.id === tid))
      .filter((m): m is ToolNode => Boolean(m));
  }, [availableMasterTools, toolRefIds]);

  const unselectedMasters = useMemo(() => {
    return availableMasterTools.filter((m) => !toolRefIds.includes(m.id));
  }, [availableMasterTools, toolRefIds]);

  const toolOptions = useMemo<ToolRefOption[]>(() => {
    return unselectedMasters.map((master) => ({
      value: master.id,
      label: String(master.data?.name || master.data?.label || master.id),
      source: String(master.data?.source || "inline"),
      returnType: String(master.data?.returnType || "string"),
    }));
  }, [unselectedMasters]);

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

  const selectedMasterIdsKey = useMemo(
    () => selectedMasters.map((m) => m.id).join("\0"),
    [selectedMasters],
  );

  // Ensure reference edges from every referenced master ToolNode to this ToolRef node
  useEffect(() => {
    const desiredIds = selectedMasterIdsKey
      ? selectedMasterIdsKey.split("\0")
      : [];

    setEdges((eds) => {
      const existingRefEdges = eds.filter(
        (e) => e.type === "langgraph-reference" && e.target === id,
      );
      const desiredEdgeIds = desiredIds.map(
        (masterId) => `edge-tool-ref-link-${masterId}-${id}`,
      );

      const isExactMatch =
        existingRefEdges.length === desiredIds.length &&
        desiredIds.every((masterId, idx) => {
          const existing = existingRefEdges[idx];
          return (
            existing?.id === desiredEdgeIds[idx] &&
            existing?.source === masterId
          );
        });

      if (isExactMatch) {
        return eds;
      }

      const cleanEdges = eds.filter(
        (e) => !(e.type === "langgraph-reference" && e.target === id),
      );

      if (desiredIds.length === 0) {
        return cleanEdges;
      }

      const nextRefEdges: LangGraphCanvasEdge[] = desiredIds.map(
        (masterId) => ({
          id: `edge-tool-ref-link-${masterId}-${id}`,
          source: masterId,
          sourceHandle: HANDLE_TOOL_OUT,
          target: id,
          targetHandle: HANDLE_TOOL_IN,
          type: "langgraph-reference",
          hidden: true,
          data: {},
        }),
      );

      return [...cleanEdges, ...nextRefEdges];
    });
  }, [selectedMasterIdsKey, id, setEdges]);

  const handleAddMaster = (masterId: string) => {
    if (!masterId || toolRefIds.includes(masterId)) return;
    const nextIds = [...toolRefIds, masterId];
    const nextLabel = computeToolRefLabel(data.label, nextIds, allNodes);
    updateToolRefData({
      toolRefs: nextIds,
      toolRef: nextIds[0],
      label: nextLabel,
    });
    setNameValue(nextLabel);
  };

  const handleRemoveMaster = (masterId: string) => {
    const nextIds = toolRefIds.filter((tid) => tid !== masterId);
    const nextLabel = computeToolRefLabel(data.label, nextIds, allNodes);
    setEdges((eds) =>
      eds.filter(
        (e) =>
          !(
            e.type === "langgraph-reference" &&
            e.target === id &&
            e.source === masterId
          ),
      ),
    );
    updateToolRefData({
      toolRefs: nextIds,
      toolRef: nextIds[0],
      label: nextLabel,
    });
    setNameValue(nextLabel);
  };

  const handleDelete = () => {
    if (data.onDeleteToolRef) {
      data.onDeleteToolRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const handleCreateAndAddTool = () => {
    const liveNodes = getNodes();
    const existingTools = liveNodes.filter(
      (n): n is ToolNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
    const existingToolNames = new Set(
      existingTools.map((n) => (n.data?.name || "").trim().toLowerCase()),
    );
    let toolName = "my_tool";
    if (existingToolNames.has(toolName)) {
      let counter = 2;
      while (existingToolNames.has(`my_tool_${counter}`)) {
        counter++;
      }
      toolName = `my_tool_${counter}`;
    }

    const toolId = `tool_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 5)}`;
    const currentRefNode = liveNodes.find((n) => n.id === id);
    const refX = currentRefNode?.position?.x ?? 360;
    const refY = currentRefNode?.position?.y ?? 160;
    const newX = Math.max(40, refX - 340);
    const newY =
      existingTools.length > 0
        ? Math.max(...existingTools.map((t) => t.position?.y ?? 40)) + 110
        : Math.max(40, refY);

    const newToolNode: ToolNode = {
      id: toolId,
      type: LANGGRAPH_CANVAS_NODE_TOOL,
      position: { x: newX, y: newY },
      data: {
        label: toolName,
        toolId,
        name: toolName,
        description: "Description of the tool",
        source: TOOL_SOURCE_INLINE,
        executionMode: "sandboxed_vm",
        returnType: "string",
        onDeleteTool: () => {
          setNodes((nodes) =>
            removeToolIdFromToolRefNodes(
              nodes.filter((node) => node.id !== toolId),
              toolId,
            ),
          );
          setEdges((edges) =>
            edges.filter(
              (edge) => edge.source !== toolId && edge.target !== toolId,
            ),
          );
        },
      },
    };

    setNodes((nds) => {
      const withNewTool = [...nds, newToolNode];
      return withNewTool.map((n) => {
        if (n.id !== id || n.type !== LANGGRAPH_CANVAS_NODE_TOOL_REF) {
          return n;
        }
        const currentIds = getToolRefIds(n.data);
        const nextIds = currentIds.includes(toolId)
          ? currentIds
          : [...currentIds, toolId];
        const nextLabel = computeToolRefLabel(
          n.data.label,
          nextIds,
          withNewTool,
        );
        return {
          ...n,
          data: {
            ...n.data,
            toolRefs: nextIds,
            toolRef: nextIds[0],
            label: nextLabel,
          },
        };
      });
    });

    toast.success(`Added "${toolName}" tool and linked to Tool Ref`);
  };

  const subtitle =
    selectedMasters.length === 0
      ? "Unbound Reference"
      : selectedMasters.length === 1
        ? selectedMasters[0]?.data?.name ||
          selectedMasters[0]?.data?.label ||
          "1 Tool"
        : `${selectedMasters.length} Tools Linked`;

  const firstMaster = selectedMasters[0];

  return (
    <StudioNodeCard
      accent="emerald"
      selected={selected}
      className="min-w-[280px] max-w-[340px]"
    >
      {/* Inbound Handle on header (left) strictly accepts Master Tool nodes */}
      <Handle
        type="target"
        position={Position.Left}
        id={HANDLE_TOOL_IN}
        style={{ top: "24px" }}
        isValidConnection={(connection: Connection) => {
          if (!connection.source) return false;
          const srcNode = getNodes().find((n) => n.id === connection.source);
          if (!srcNode || srcNode.type !== LANGGRAPH_CANVAS_NODE_TOOL) {
            return false;
          }
          return !toolRefIds.includes(srcNode.id);
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 transition-all hover:!scale-125 z-10",
          selectedMasters.length > 0
            ? "!bg-emerald-500 !border-background ring-2 ring-emerald-500/30"
            : "!bg-background !border-emerald-500/60 hover:!bg-emerald-500",
        )}
        title="Inbound Tool: Connect from Master Tool node"
      />

      {/* Output Handle strictly connects to Agent nodes (LangGraphCanvasNode) */}
      <Handle
        type="source"
        position={Position.Bottom}
        id={HANDLE_TOOL_OUT}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) => {
          if (!connection.target || connection.targetHandle !== HANDLE_TOOL_IN) {
            return false;
          }
          const targetNode = getNodes().find((n) => n.id === connection.target);
          return isAgentToolTargetNode(targetNode);
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-emerald-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent Node (tool_in)"
      />

      <StudioNodeHeader
        accent="emerald"
        icon={Link2}
        eyebrow="Tool Ref"
        label={data.label || "Tool Ref"}
        subtitle={subtitle}
        badges={
          <>
            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[8px] font-mono uppercase font-semibold">
              REF
            </span>
            <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono border border-emerald-500/20">
              {selectedMasters.length}{" "}
              {selectedMasters.length === 1 ? "TOOL" : "TOOLS"}
            </span>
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
          firstMaster ? () => openInspector(firstMaster.id) : undefined
        }
        configureTitle={
          selectedMasters.length === 1
            ? "Configure Master Tool"
            : "Configure First Tool"
        }
        onDelete={handleDelete}
        deleteTitle="Delete Tool Ref"
        editTitle="Click to rename Tool Ref"
      />

      {/* Referenced Tools List + Add Tool Picker */}
      <div className="p-3 flex flex-col gap-2 nodrag">
        <div className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
          <span>Referenced Tools ({selectedMasters.length})</span>
          {selectedMasters.length > 0 && (
            <span className="text-emerald-600 dark:text-emerald-400 font-mono text-[9px]">
              Bound to Agent
            </span>
          )}
        </div>

        {selectedMasters.length > 0 && (
          <div className="flex flex-col gap-1 max-h-[180px] overflow-y-auto pr-0.5 nowheel">
            {selectedMasters.map((master) => {
              const toolName =
                master.data?.name || master.data?.label || master.id;
              const toolSource = master.data?.source || "inline";
              return (
                <div
                  key={master.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-secondary/40 hover:bg-secondary/70 border border-border/50 transition-colors"
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Wrench className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span
                      className="text-[11px] font-mono font-semibold text-foreground truncate"
                      title={toolName}
                    >
                      {toolName}
                    </span>
                    <span className="text-[7.5px] font-mono px-1 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 uppercase shrink-0">
                      {toolSource}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      className="p-1 rounded text-muted-foreground/70 hover:text-foreground hover:bg-background/60 transition-colors cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        openInspector(master.id);
                      }}
                      title={`Configure ${toolName}`}
                    >
                      <Settings size={11} />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveMaster(master.id);
                      }}
                      title={`Remove ${toolName} from list`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {availableMasterTools.length > 0 ? (
          unselectedMasters.length > 0 ? (
            <div className="flex items-center gap-1.5 nodrag">
              <div
                className="flex-1 min-w-0 nodrag nowheel nopan"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <Combobox<ToolRefOption>
                  items={toolOptions}
                  value={null}
                  openOnInputClick
                  inputValue={toolSearchQuery}
                  onInputValueChange={(nextInputValue, details) => {
                    if (details?.reason === "item-press") {
                      setToolSearchQuery("");
                      return;
                    }
                    setToolSearchQuery(nextInputValue);
                  }}
                  isItemEqualToValue={(item, value) =>
                    Boolean(value && item.value === value.value)
                  }
                  itemToStringLabel={(item) => item?.label ?? ""}
                  itemToStringValue={(item) => item?.value ?? ""}
                  onValueChange={(selected) => {
                    if (!selected) return;
                    handleAddMaster(selected.value);
                    setToolSearchQuery("");
                  }}
                >
                  <ComboboxInput
                    placeholder={
                      selectedMasters.length > 0
                        ? "+ Add another tool..."
                        : "Select Master Tool..."
                    }
                    className="h-7 w-full bg-background border-border/60 font-medium text-foreground nodrag [&_input]:text-[10px]"
                  />
                  <ComboboxContent className="nodrag nowheel nopan min-w-[240px]">
                    <ComboboxEmpty>No matching tools found</ComboboxEmpty>
                    <ComboboxList>
                      {(item: ToolRefOption) => (
                        <ComboboxItem key={item.value} value={item}>
                          <div className="flex items-center gap-2 min-w-0">
                            <Wrench className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="font-semibold text-foreground truncate">
                              {item.label}
                            </span>
                            <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                              ({item.source} - {item.returnType})
                            </span>
                          </div>
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
              </div>
              <button
                type="button"
                onClick={handleCreateAndAddTool}
                className="nodrag h-7 w-7 shrink-0 rounded border border-emerald-500/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                title="Create new Tool node and add to list"
                aria-label="Create new Tool node"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleCreateAndAddTool}
              className="nodrag flex items-center justify-center gap-1.5 w-full py-1.5 px-2 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 hover:border-emerald-500/50 text-[10px] font-semibold transition-all cursor-pointer active:scale-[0.98]"
              title="Create another Tool node and add it to this Tool Ref"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Another Tool</span>
            </button>
          )
        ) : (
          <div className="flex flex-col gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-500 text-[10px]">
            <div className="flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                No master Tool on canvas. Add a <strong>Tool</strong> node first.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCreateAndAddTool}
              className="nodrag flex items-center justify-center gap-1.5 w-full py-1 px-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-400 border border-amber-500/30 hover:border-amber-500/50 text-[10px] font-semibold transition-all cursor-pointer shadow-sm active:scale-[0.98]"
            >
              <Plus className="w-3 h-3" />
              <span>Add Tool Node</span>
            </button>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
