import React, { useState, useEffect, useMemo } from "react";
import {
  NodeProps,
  Handle,
  Position,
  useReactFlow,
  Connection,
} from "@xyflow/react";
import { Link2, AlertCircle, Shield } from "lucide-react";
import {
  CANVAS_HANDLE_CLASS,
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
  LangGraphMiddlewareRefNode,
  LangGraphCanvasNode,
  MiddlewareNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
} from "../constants";
import { useStudioInspector } from "./shared/StudioNodePrimitives";

export const LangGraphCanvasMiddlewareRefNode = ({
  id,
  data,
  selected,
}: NodeProps<LangGraphMiddlewareRefNode>) => {
  const openInspector = useStudioInspector();
  const { setNodes, getNodes, setEdges } = useReactFlow<LangGraphCanvasNode>();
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

  const selectedMaster = useMemo(() => {
    if (!data.middlewareRef) return undefined;
    return availableMasterMiddlewares.find((m) => m.id === data.middlewareRef);
  }, [availableMasterMiddlewares, data.middlewareRef]);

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

  const handleSelectMaster = (masterId: string) => {
    const master = availableMasterMiddlewares.find((m) => m.id === masterId);
    const masterLabel = master?.data?.name || master?.data?.label || "Middleware";
    updateMiddlewareRefData({
      middlewareRef: masterId,
      label: `${masterLabel} (Ref)`,
    });
    setNameValue(`${masterLabel} (Ref)`);
  };

  const handleDelete = () => {
    if (data.onDeleteMiddlewareRef) {
      data.onDeleteMiddlewareRef();
    } else {
      setNodes((nds) => nds.filter((n) => n.id !== id));
      setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    }
  };

  const activeType = selectedMaster?.data?.type || "unconfigured";

  return (
    <StudioNodeCard
      accent="purple"
      selected={selected}
      className="min-w-[280px] max-w-[340px]"
    >
      {/* Output Handle to connect to agent nodes */}
      <Handle
        type="source"
        position={Position.Bottom}
        id={HANDLE_MIDDLEWARE_OUT}
        style={{ left: "50%" }}
        isValidConnection={(connection: Connection) =>
          connection.targetHandle === HANDLE_MIDDLEWARE_IN
        }
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_BOTTOM_OFFSET_CLASS,
          "!bg-purple-500 !border-2 !border-background hover:!scale-125 transition-transform z-10",
        )}
        title="Connect to Agent Middleware"
      />

      <StudioNodeHeader
        accent="purple"
        icon={Link2}
        eyebrow="Middleware Ref"
        label={data.label || "Middleware Ref"}
        subtitle={
          selectedMaster?.data?.name ||
          selectedMaster?.data?.label ||
          "Unbound Reference"
        }
        badges={
          <>
            <span className="px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/25 text-[8px] font-mono uppercase font-semibold">
              REF
            </span>
            {selectedMaster && (
              <span className="text-[8px] uppercase font-semibold px-1.5 py-0.2 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 font-mono border border-purple-500/20">
                {activeType.toUpperCase()}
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
          setNameValue(data.label || "Middleware Ref");
          setIsEditingName(false);
        }}
        onConfigure={
          selectedMaster
            ? () => openInspector(selectedMaster.id)
            : undefined
        }
        configureTitle="Configure Master Middleware"
        onDelete={handleDelete}
        deleteTitle="Delete Middleware Ref"
        editTitle="Click to rename Middleware Ref"
      />

      {/* Master Middleware Picker */}
      <div className="p-3 flex flex-col gap-1.5 nodrag">
        <label className="text-[9px] font-medium text-muted-foreground flex items-center justify-between">
          <span>Referenced Middleware</span>
          {selectedMaster && (
            <span className="text-purple-600 dark:text-purple-400 font-mono text-[9px]">
              {selectedMaster.data?.name || selectedMaster.data?.label || "Configured"}
            </span>
          )}
        </label>

        {availableMasterMiddlewares.length > 0 ? (
          <Select
            value={data.middlewareRef || ""}
            onValueChange={handleSelectMaster}
          >
            <SelectTrigger className="h-7 text-[10px] bg-background border border-border/60 rounded px-2 font-medium text-foreground nodrag">
              <SelectValue placeholder="Select Master Middleware..." />
            </SelectTrigger>
            <SelectContent className="nodrag">
              {availableMasterMiddlewares.map((master) => (
                <SelectItem key={master.id} value={master.id}>
                  <div className="flex items-center gap-2">
                    <Shield className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                    <span className="font-semibold text-foreground">
                      {master.data?.name || master.data?.label || master.id}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono">
                      ({master.data?.type || "custom"})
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
              No master Middleware on canvas. Add a <strong>Middleware</strong> node first.
            </span>
          </div>
        )}
      </div>
    </StudioNodeCard>
  );
};
