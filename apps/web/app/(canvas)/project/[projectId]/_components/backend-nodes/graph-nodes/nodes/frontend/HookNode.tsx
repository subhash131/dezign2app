"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { Anchor, Plus, Settings, Trash, Trash2 } from "lucide-react";
import { BackendNode } from "@/types/canvas";
import type { HookItem, HookType, WebAppZone } from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  getHookCatalogEntry,
  getHookInHandle,
  getHookOutHandle,
  generateCanvasId,
} from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { LocalInput } from "../../common/LocalInput";
import {
  useSimulationNodeState,
  getSimulationNodeBorderClass,
} from "../../common";

const EMPTY_HOOK_PRESETS: readonly HookType[] = ["useContext", "useState", "useEffect", "custom"];

export const HookNode = ({
  id,
  data,
  selected,
}: NodeProps<BackendNode>) => {
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const requestDeleteNode = useBackendCanvasStore((s) => s.requestDeleteNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const edges = useBackendCanvasStore((s) => s.edges);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const nodes = useBackendCanvasStore((s) => s.nodes);

  const simulation = useSimulationNodeState(id);
  const borderClass = getSimulationNodeBorderClass(simulation, Boolean(selected));

  const scope = data.scope === "app" ? "app" : "zone";
  const hooks: HookItem[] = Array.isArray(data.reactHooks) ? data.reactHooks : [];

  const zoneLabel = useMemo(() => {
    if (scope === "app") return "APP";
    const webApp = nodes.find((n) => n.id === data.targetWebAppId && n.type === "webApp");
    const zones: WebAppZone[] = webApp?.data?.zones ?? [];
    const zone = zones.find((z) => z.id === data.zoneId);
    return zone ? `ZONE: ${zone.name.toUpperCase()}` : "ZONE";
  }, [scope, nodes, data.targetWebAppId, data.zoneId]);

  const [editingHookId, setEditingHookId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingHookId) {
      const focus = () => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      };
      const raf = requestAnimationFrame(focus);
      const timer = setTimeout(focus, 40);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      };
    }
  }, [editingHookId]);

  const handleOpenNodeConfig = (e?: React.MouseEvent, selectedHookId?: string) => {
    e?.stopPropagation();
    setActiveConfigItem({
      id,
      nodeId: id,
      type: "hook",
      ...(selectedHookId ? { selectedHookId } : {}),
    });
  };

  const handleAddHook = (hookType: HookType = scope === "app" ? "useContext" : "custom") => {
    const newId = generateCanvasId("hook");
    const defaultName =
      hookType === "useContext"
        ? `use${scope === "app" ? "App" : "Zone"}Context`
        : hookType === "custom"
          ? `useHook${hooks.length + 1}`
          : hookType;
    const newHook: HookItem = {
      id: newId,
      name: defaultName,
      hookType,
      ...(hookType === "useContext"
        ? { providerName: `${defaultName.replace(/^use/, "")}Provider` }
        : {}),
    };
    updateNode(id, {
      data: {
        ...data,
        scope,
        reactHooks: [...hooks, newHook],
      },
    });
    setEditingHookId(newId);
    setEditingName(defaultName);
  };

  const handleCommitRename = (hookId: string, rawValue?: string) => {
    const trimmed = (rawValue ?? inputRef.current?.value ?? editingName).trim();
    if (!trimmed) {
      setEditingHookId(null);
      return;
    }
    updateNode(id, {
      data: {
        ...data,
        reactHooks: hooks.map((h) => (h.id === hookId ? { ...h, name: trimmed } : h)),
      },
    });
    setEditingHookId(null);
  };

  const handleDeleteHook = (e: React.MouseEvent, hookId: string) => {
    e.stopPropagation();
    const outHandle = getHookOutHandle(hookId);
    const inHandle = getHookInHandle(hookId);
    edges
      .filter(
        (edge) =>
          (edge.source === id && edge.sourceHandle === outHandle) ||
          (edge.target === id && edge.targetHandle === inHandle),
      )
      .forEach((edge) => deleteEdge(edge.id));

    updateNode(id, {
      data: {
        ...data,
        reactHooks: hooks.filter((h) => h.id !== hookId),
      },
    });
  };

  const title = data.label || (scope === "app" ? "App Hooks" : "Zone Hooks");

  return (
    <div
      className={cn(
        "group relative flex flex-col rounded-xl bg-card/95 backdrop-blur border-2 min-w-[260px] max-w-[320px] shadow-md transition-all duration-150 select-none",
        selected
          ? "border-cyan-500 shadow-cyan-500/15 ring-1 ring-cyan-500/20"
          : "border-border/80 hover:border-cyan-500/50 hover:shadow-lg",
        borderClass,
      )}
      onDoubleClick={(e) => handleOpenNodeConfig(e)}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-border/60">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 shrink-0">
            <Anchor size={14} />
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "text-[7px] font-mono px-1.5 py-0.5 rounded font-semibold uppercase tracking-wide",
                  scope === "app"
                    ? "bg-amber-500/15 text-amber-500"
                    : "bg-sky-500/15 text-sky-400",
                )}
              >
                {zoneLabel}
              </span>
              <span className="text-[8px] font-mono text-muted-foreground">
                {hooks.length}
              </span>
            </div>
            <span className="text-xs font-semibold text-foreground truncate" title={title}>
              {title}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            className="p-1 rounded-md text-muted-foreground/70 hover:text-cyan-500 hover:bg-cyan-500/10 transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              handleAddHook();
            }}
            title="Add Hook"
          >
            <Plus size={13} />
          </button>
          <button
            className="p-1 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted/40 transition-colors"
            onClick={(e) => handleOpenNodeConfig(e)}
            title="Configure Hooks"
          >
            <Settings size={13} />
          </button>
          <button
            className="p-1 rounded-md text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              requestDeleteNode(id);
            }}
            title="Delete Hooks Node"
          >
            <Trash size={13} />
          </button>
        </div>
      </div>

      {/* Hook Rows */}
      <div className="flex flex-col divide-y divide-border/40">
        {hooks.length === 0 ? (
          <div className="px-3 py-3 flex flex-col gap-2">
            <p className="text-[10px] text-muted-foreground">
              Add reusable React hooks for this {scope === "app" ? "app" : "zone"}.
            </p>
            <div className="flex flex-wrap gap-1 nodrag">
              {EMPTY_HOOK_PRESETS.map((preset) => (
                <button
                  key={preset}
                  className="text-[9px] font-mono px-2 py-1 rounded-md border border-border/70 bg-muted/40 hover:bg-cyan-500/10 hover:border-cyan-500/40 hover:text-cyan-500 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAddHook(preset);
                  }}
                >
                  + {preset}
                </button>
              ))}
            </div>
          </div>
        ) : (
          hooks.map((hook) => {
            const entry = getHookCatalogEntry(hook.hookType);
            const isEditing = editingHookId === hook.id;
            return (
              <div
                key={hook.id}
                className="group/row relative flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted/30 transition-colors cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenNodeConfig(e, hook.id);
                }}
              >
                {/* Target handle (left) */}
                <Handle
                  type="target"
                  position={Position.Left}
                  id={getHookInHandle(hook.id)}
                  className={cn(
                    CANVAS_ROW_HANDLE_CLASS,
                    CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                    "!bg-cyan-500/80 !border-2 !border-background hover:scale-125 transition-all",
                  )}
                />

                <div className="flex flex-col min-w-0 flex-1">
                  {isEditing ? (
                    <div
                      className="nodrag nowheel nopan"
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <LocalInput
                        ref={inputRef}
                        value={editingName}
                        debounceMs={0}
                        placeholder="Hook name..."
                        onChange={(e) => setEditingName(e.target.value)}
                        className="h-5 text-xs font-medium px-1 py-0 bg-background/80 border-border/80 w-full"
                        autoFocus
                        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleCommitRename(hook.id, e.currentTarget.value);
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingHookId(null);
                          }
                        }}
                        onBlur={(e) => handleCommitRename(hook.id, e.currentTarget.value)}
                      />
                    </div>
                  ) : (
                    <span
                      className="text-xs font-medium text-foreground truncate hover:text-cyan-400 transition-colors"
                      title={hook.name}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingHookId(hook.id);
                        setEditingName(hook.name);
                      }}
                    >
                      {hook.name}
                    </span>
                  )}
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[7px] font-mono px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-500 font-medium uppercase">
                      {entry.shortLabel}
                    </span>
                    {hook.valueType && (
                      <span className="text-[7px] font-mono text-muted-foreground truncate">
                        {hook.valueType}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-0.5 opacity-0 group-hover/row:opacity-100 transition-opacity shrink-0">
                  <button
                    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/60"
                    onClick={(e) => handleOpenNodeConfig(e, hook.id)}
                    title="Edit Hook"
                  >
                    <Settings size={11} />
                  </button>
                  <button
                    className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    onClick={(e) => handleDeleteHook(e, hook.id)}
                    title="Remove Hook"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>

                {/* Source handle (right) */}
                <Handle
                  type="source"
                  position={Position.Right}
                  id={getHookOutHandle(hook.id)}
                  className={cn(
                    CANVAS_ROW_HANDLE_CLASS,
                    CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                    "!bg-cyan-500 !border-2 !border-background hover:scale-125 transition-all",
                  )}
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
