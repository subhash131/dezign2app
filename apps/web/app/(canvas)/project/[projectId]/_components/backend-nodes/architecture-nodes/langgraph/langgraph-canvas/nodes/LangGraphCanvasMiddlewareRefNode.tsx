import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { Link2, AlertCircle, Shield, Settings, Trash2, Plus } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
} from "@workspace/canvas/constants";
import { cn } from "@workspace/ui/lib/utils";
import { StudioNodeCard, StudioNodeHeader } from "./shared/StudioNodePrimitives";
import {
  RefSelectorCombobox,
  type RefSelectorComboboxOption,
} from "./shared/RefSelectorCombobox";
import type {
  LangGraphMiddlewareRefNode,
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  MiddlewareNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  DEFAULT_MIDDLEWARE_TYPE,
  getMiddlewareRefIds,
} from "../constants";
import { toast } from "sonner";
import { useStudioInspector } from "./shared/StudioNodePrimitives";
import {
  computeMiddlewareRefLabel,
  isAgentMiddlewareTargetNode,
  removeMiddlewareIdFromMiddlewareRefNodes,
} from "../hooks/utils/middlewareRefHelpers";

export const LangGraphCanvasMiddlewareRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphMiddlewareRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<
    LangGraphCanvasNode,
    LangGraphCanvasEdge
  >();
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameValue, setNameValue] = useState(data.label || "Middleware Ref");

  useEffect(() => {
    setNameValue(data.label || "Middleware Ref");
  }, [data.label]);

  const allNodes = getNodes();
  const availableMasterMiddlewares = useMemo(() => {
    return allNodes.filter(
      (n): n is MiddlewareNode => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
  }, [allNodes]);

  const middlewareRefIds = useMemo(() => getMiddlewareRefIds(data), [data]);

  const selectedMasters = useMemo(() => {
    return middlewareRefIds
      .map((mid) => availableMasterMiddlewares.find((m) => m.id === mid))
      .filter((m): m is MiddlewareNode => Boolean(m));
  }, [availableMasterMiddlewares, middlewareRefIds]);

  const allMiddlewareOptions = useMemo<RefSelectorComboboxOption[]>(() => {
    return availableMasterMiddlewares
      .map((master) => ({
        value: master.id,
        label: String(master.data?.name || master.data?.label || master.id),
        hint: String(master.data?.type || "custom"),
      }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      );
  }, [availableMasterMiddlewares]);

  const unselectedMiddlewareOptions = useMemo<RefSelectorComboboxOption[]>(() => {
    return allMiddlewareOptions.filter(
      (opt) => !middlewareRefIds.includes(opt.value),
    );
  }, [allMiddlewareOptions, middlewareRefIds]);

  const updateMiddlewareRefData = (changes: Partial<typeof data>) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === id && n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF
          ? { ...n, data: { ...n.data, ...changes } }
          : n,
      ),
    );
  };

  const handleNameSave = () => {
    setIsEditingName(false);
    const trimmed = nameValue.trim() || "Middleware Ref";
    setNameValue(trimmed);
    if (trimmed !== data.label) {
      updateMiddlewareRefData({ label: trimmed });
    }
  };

  const selectedMasterIdsKey = useMemo(
    () => selectedMasters.map((m) => m.id).join("\0"),
    [selectedMasters],
  );

  // Ensure reference edges from every referenced master MiddlewareNode to this MiddlewareRef node
  useEffect(() => {
    const desiredIds = selectedMasterIdsKey
      ? selectedMasterIdsKey.split("\0")
      : [];

    setEdges((eds) => {
      const existingRefEdges = eds.filter(
        (e) => e.type === "langgraph-reference" && e.target === id,
      );
      const desiredEdgeIds = desiredIds.map(
        (masterId) => `edge-mw-ref-link-${masterId}-${id}`,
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
          id: `edge-mw-ref-link-${masterId}-${id}`,
          source: masterId,
          sourceHandle: HANDLE_MIDDLEWARE_OUT,
          target: id,
          targetHandle: HANDLE_MIDDLEWARE_IN,
          type: "langgraph-reference",
          hidden: true,
          data: {},
        }),
      );

      return [...cleanEdges, ...nextRefEdges];
    });
  }, [selectedMasterIdsKey, id, setEdges]);

  const handleAddMaster = (masterId: string) => {
    if (!masterId || middlewareRefIds.includes(masterId)) return;
    const nextIds = [...middlewareRefIds, masterId];
    const nextLabel = computeMiddlewareRefLabel(data.label, nextIds, allNodes);
    updateMiddlewareRefData({
      middlewareRefs: nextIds,
      middlewareRef: nextIds[0],
      label: nextLabel,
    });
    setNameValue(nextLabel);
  };

  const handleReplaceMaster = (oldMasterId: string, newMasterId: string) => {
    if (!newMasterId || oldMasterId === newMasterId) return;
    if (middlewareRefIds.includes(newMasterId)) return;
    const nextIds = middlewareRefIds.map((mid) =>
      mid === oldMasterId ? newMasterId : mid,
    );
    const nextLabel = computeMiddlewareRefLabel(data.label, nextIds, allNodes);
    updateMiddlewareRefData({
      middlewareRefs: nextIds,
      middlewareRef: nextIds[0],
      label: nextLabel,
    });
    setNameValue(nextLabel);
  };

  const handleRemoveMaster = (masterId: string) => {
    const nextIds = middlewareRefIds.filter((mid) => mid !== masterId);
    const nextLabel = computeMiddlewareRefLabel(data.label, nextIds, allNodes);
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
    updateMiddlewareRefData({
      middlewareRefs: nextIds,
      middlewareRef: nextIds[0],
      label: nextLabel,
    });
    setNameValue(nextLabel);
  };

  const handleDelete = () => {
    if (data.onDeleteMiddlewareRef) {
      data.onDeleteMiddlewareRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const handleCreateAndAddMiddleware = () => {
    const liveNodes = getNodes();
    const existingMws = liveNodes.filter(
      (n): n is MiddlewareNode => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
    const existingNames = new Set(
      existingMws.map((n) => (n.data?.name || "").trim().toLowerCase()),
    );
    let mwName = "middleware";
    if (existingNames.has(mwName)) {
      let counter = 2;
      while (existingNames.has(`middleware_${counter}`)) {
        counter++;
      }
      mwName = `middleware_${counter}`;
    }

    const mwId = `mw_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 5)}`;
    const currentRefNode = liveNodes.find((n) => n.id === id);
    const refX = currentRefNode?.position?.x ?? 360;
    const refY = currentRefNode?.position?.y ?? 220;
    const newX = Math.max(40, refX - 340);
    const newY =
      existingMws.length > 0
        ? Math.max(...existingMws.map((m) => m.position?.y ?? 40)) + 130
        : Math.max(40, refY);

    const newMwNode: MiddlewareNode = {
      id: mwId,
      type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
      position: { x: newX, y: newY },
      data: {
        label: mwName,
        middlewareId: mwId,
        name: mwName,
        type: DEFAULT_MIDDLEWARE_TYPE,
        onDeleteMiddleware: () => {
          setNodes((nodes) =>
            removeMiddlewareIdFromMiddlewareRefNodes(
              nodes.filter((node) => node.id !== mwId),
              mwId,
            ),
          );
          setEdges((edges) =>
            edges.filter((edge) => edge.source !== mwId && edge.target !== mwId),
          );
        },
      },
    };

    setNodes((nds) => {
      const withNewMw = [...nds, newMwNode];
      return withNewMw.map((n) => {
        if (n.id !== id || n.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF) {
          return n;
        }
        const currentIds = getMiddlewareRefIds(n.data);
        const nextIds = currentIds.includes(mwId)
          ? currentIds
          : [...currentIds, mwId];
        const nextLabel = computeMiddlewareRefLabel(
          n.data.label,
          nextIds,
          withNewMw,
        );
        return {
          ...n,
          data: {
            ...n.data,
            middlewareRefs: nextIds,
            middlewareRef: nextIds[0],
            label: nextLabel,
          },
        };
      });
    });

    toast.success(`Added "${mwName}" middleware and linked to Middleware Ref`);
  };

  const subtitle =
    selectedMasters.length === 0
      ? "Unbound Reference"
      : selectedMasters.length === 1
        ? selectedMasters[0]?.data?.name ||
          selectedMasters[0]?.data?.label ||
          "1 Middleware"
        : `${selectedMasters.length} Middlewares Linked`;

  const firstMaster = selectedMasters[0];

  return (
    <StudioNodeCard
      accent="purple"
      selected={selected}
      className="min-w-[295px] max-w-[360px]"
    >
      {/* Inbound Handle on header (left) strictly accepts Master Middleware nodes */}
      <Handle
        type="target"
        position={Position.Left}
        id={HANDLE_MIDDLEWARE_IN}
        style={{ top: "24px" }}
        isValidConnection={(connection: Connection) => {
          if (!connection.source) return false;
          const srcNode = getNodes().find((n) => n.id === connection.source);
          if (!srcNode || srcNode.type !== LANGGRAPH_CANVAS_NODE_MIDDLEWARE) {
            return false;
          }
          return !middlewareRefIds.includes(srcNode.id);
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_LEFT_OFFSET_CLASS,
          "!border-2 transition-all hover:!scale-125 z-10",
          selectedMasters.length > 0
            ? "!bg-purple-500 !border-background ring-2 ring-purple-500/30"
            : "!bg-background !border-purple-500/60 hover:!bg-purple-500",
        )}
        title="Inbound Middleware: Connect from Master Middleware node"
      />

      {/* Output Handle strictly connects to Agent nodes (LangGraphCanvasNode) */}
      <Handle
        type="source"
        position={Position.Bottom}
        id={HANDLE_MIDDLEWARE_OUT}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) => {
          if (
            !connection.target ||
            connection.targetHandle !== HANDLE_MIDDLEWARE_IN
          ) {
            return false;
          }
          const targetNode = getNodes().find((n) => n.id === connection.target);
          return isAgentMiddlewareTargetNode(targetNode);
        }}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-purple-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent Node (middleware_in)"
      />

      <StudioNodeHeader
        accent="purple"
        icon={Link2}
        eyebrow="Middleware Ref"
        label={data.label || "Middleware Ref"}
        subtitle={subtitle}
        badges={
          <>
            <span className="px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/25 text-[8px] font-mono uppercase font-semibold">
              REF
            </span>
            <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-mono border border-purple-500/20">
              {selectedMasters.length}{" "}
              {selectedMasters.length === 1 ? "MW" : "MIDDLEWARES"}
            </span>
          </>
        }
        isEditing={isEditingName}
        editValue={nameValue}
        onEditValueChange={setNameValue}
        onStartEdit={() => setIsEditingName(true)}
        onSaveEdit={handleNameSave}
        onCancelEdit={() => {
          setNameValue(data.label || "Middleware Ref");
          setIsEditingName(false);
        }}
        onConfigure={
          firstMaster ? () => openInspector(firstMaster.id) : undefined
        }
        configureTitle={
          selectedMasters.length === 1
            ? "Configure Master Middleware"
            : "Configure First Middleware"
        }
        onDelete={handleDelete}
        deleteTitle="Delete Middleware Ref"
        editTitle="Click to rename Middleware Ref"
      />

      {/* Referenced Middlewares List + Add Middleware Picker */}
      <div className="p-3 flex flex-col gap-2 nodrag">
        <div className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
          <span>Referenced Middlewares ({selectedMasters.length})</span>
          {selectedMasters.length > 0 && (
            <span className="text-purple-600 dark:text-purple-400 font-mono text-[9px]">
              Bound to Agent
            </span>
          )}
        </div>

        {selectedMasters.length > 0 && (
          <div className="flex flex-col gap-1 max-h-[210px] overflow-y-auto pr-0.5 nowheel">
            {selectedMasters.map((master) => {
              const mwName =
                master.data?.name || master.data?.label || master.id;
              const mwType = master.data?.type || "custom";

              return (
                <div
                  key={master.id}
                  data-testid={`middleware-ref-row-${master.id}`}
                  className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-lg bg-secondary/40 hover:bg-secondary/70 border border-border/50 transition-colors"
                >
                  <Shield className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                  <RefSelectorCombobox
                    key={`${master.id}:${mwName}`}
                    options={unselectedMiddlewareOptions}
                    onSelect={(selectedOption) =>
                      handleReplaceMaster(master.id, selectedOption.value)
                    }
                    placeholder={mwName}
                    emptyMessage="All canvas middlewares are already configured"
                    icon={Shield}
                    iconClassName="text-purple-600 dark:text-purple-400"
                    ariaLabel={`Select middleware for ${mwName}`}
                    inputClassName="[&_input]:placeholder:text-foreground [&_input]:font-semibold"
                  />
                  <div className="flex items-center gap-0.5 shrink-0">
                    <span className="text-[7.5px] font-mono px-1 py-0.2 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 uppercase shrink-0">
                      {mwType}
                    </span>
                    <button
                      type="button"
                      className="p-1 rounded text-muted-foreground/70 hover:text-foreground hover:bg-background/60 transition-colors cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        openInspector(master.id);
                      }}
                      title={`Configure ${mwName}`}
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
                      title={`Remove ${mwName} from list`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {availableMasterMiddlewares.length > 0 ? (
          unselectedMiddlewareOptions.length > 0 ? (
            <div
              className="flex items-center gap-1.5 nodrag"
              data-testid="middleware-ref-add-picker"
            >
              <RefSelectorCombobox
                options={unselectedMiddlewareOptions}
                onSelect={(selectedOption) =>
                  handleAddMaster(selectedOption.value)
                }
                placeholder={
                  selectedMasters.length > 0
                    ? "+ Add another middleware..."
                    : "Select Master Middleware..."
                }
                emptyMessage="No matching middlewares found"
                icon={Shield}
                iconClassName="text-purple-600 dark:text-purple-400"
                ariaLabel="Add another middleware"
                inputClassName="h-7 bg-background font-medium [&_input]:text-[10px] [&_input]:font-sans [&_input]:px-2"
              />
              <button
                type="button"
                onClick={handleCreateAndAddMiddleware}
                className="nodrag h-7 w-7 shrink-0 rounded border border-purple-500/35 bg-purple-500/15 hover:bg-purple-500/25 text-purple-600 dark:text-purple-400 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                title="Create new Middleware node and add to list"
                aria-label="Create new Middleware node"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleCreateAndAddMiddleware}
              className="nodrag flex items-center justify-center gap-1.5 w-full py-1.5 px-2 rounded-md bg-purple-500/15 hover:bg-purple-500/25 text-purple-700 dark:text-purple-400 border border-purple-500/30 hover:border-purple-500/50 text-[10px] font-semibold transition-all cursor-pointer active:scale-[0.98]"
              title="Create another Middleware node and add it to this Middleware Ref"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Another Middleware</span>
            </button>
          )
        ) : (
          <div className="flex flex-col gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-500 text-[10px]">
            <div className="flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                No master Middleware on canvas. Add a <strong>Middleware</strong>{" "}
                node first.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCreateAndAddMiddleware}
              className="nodrag flex items-center justify-center gap-1.5 w-full py-1 px-2 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-400 border border-amber-500/30 hover:border-amber-500/50 text-[10px] font-semibold transition-all cursor-pointer shadow-sm active:scale-[0.98]"
            >
              <Plus className="w-3 h-3" />
              <span>Add Middleware Node</span>
            </button>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
