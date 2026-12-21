"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { AlertTriangle, Anchor, Plus, Settings, Trash, Trash2 } from "lucide-react";
import { BackendNode } from "@/types/canvas";
import type { HookItem, HookType, WebAppZone } from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  canUseHookInScope,
  getDefaultShareModeForHook,
  getHookCatalogEntry,
  getHookInHandle,
  getHookOutHandle,
  getRecommendedHookTypesForScope,
  generateCanvasId,
} from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Separator } from "@workspace/ui/components/separator";
import { LocalInput } from "../../common/LocalInput";
import {
  useSimulationNodeState,
  getSimulationNodeBorderClass,
} from "../../common";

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
  const emptyPresets = getRecommendedHookTypesForScope(scope);
  const hooks: HookItem[] = Array.isArray(data.reactHooks) ? data.reactHooks : [];

  const zoneLabel = useMemo(() => {
    if (scope === "app") return "APP";
    const webApp = nodes.find((n) => n.id === data.targetWebAppId && n.type === "webApp");
    const zones: WebAppZone[] = webApp?.data?.zones ?? [];
    const zone = zones.find((z) => z.id === data.zoneId);
    return zone ? `ZONE: ${zone.name.toUpperCase()}` : "ZONE";
  }, [scope, nodes, data.targetWebAppId, data.zoneId]);

  const installedWebAppPackages = useMemo(() => {
    const webApp =
      nodes.find((n) => n.id === data.targetWebAppId && n.type === "webApp") ||
      nodes.find((n) => n.type === "webApp");
    return new Set(
      (webApp?.data?.customDependencies || []).map((d) => d.name).filter(Boolean),
    );
  }, [nodes, data.targetWebAppId]);

  const missingPackagesByHookId = useMemo(() => {
    const map = new Map<string, string[]>();
    hooks.forEach((h) => {
      const missing = (h.packageImports || [])
        .map((imp) => imp.packageName)
        .filter((pkg) => pkg && !pkg.startsWith("@workspace/") && !installedWebAppPackages.has(pkg));
      if (missing.length > 0) map.set(h.id, missing);
    });
    return map;
  }, [hooks, installedWebAppPackages]);

  const hasAnyMissingPackage = missingPackagesByHookId.size > 0;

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

  const handleAddHook = (hookType: HookType = "custom") => {
    const newId = generateCanvasId("hook");
    const defaultName =
      hookType === "useSyncExternalStore"
        ? `use${scope === "app" ? "App" : "Zone"}Store${hooks.length + 1}`
        : hookType === "useContext"
          ? `use${scope === "app" ? "App" : "Zone"}Context${hooks.length + 1}`
          : `useHook${hooks.length + 1}`;
    const newHook: HookItem = {
      id: newId,
      name: defaultName,
      hookType,
      shareMode: getDefaultShareModeForHook({ hookType }),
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
    const trimmed = (rawValue ?? inputRef.current?.value ?? editingName)
      .trim()
      .replace(/\s+([a-zA-Z0-9_])/g, (_, ch: string) => ch.toUpperCase())
      .replace(/[^a-zA-Z0-9_]/g, "");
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
        "group relative flex flex-col rounded-xl border bg-card text-card-foreground shadow-sm transition-all duration-150 select-none w-[288px]",
        selected
          ? "border-primary/70 ring-2 ring-primary/15 shadow-md"
          : "border-border hover:border-primary/40 hover:shadow-md",
        hasAnyMissingPackage && "border-destructive ring-1 ring-destructive/20",
        borderClass,
      )}
      onDoubleClick={(e) => handleOpenNodeConfig(e)}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 px-3 py-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-foreground">
            <Anchor className="size-3.5" />
          </div>
          <div className="flex flex-col gap-1 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <Badge
                variant="outline"
                className={cn(
                  "h-4 px-1.5 text-[9px] font-mono font-medium uppercase tracking-wider shrink-0 max-w-[140px] truncate",
                  scope === "app"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-500"
                    : "border-sky-500/40 bg-sky-500/10 text-sky-400",
                )}
                title={zoneLabel}
              >
                {zoneLabel}
              </Badge>
              <Badge variant="secondary" className="h-4 px-1.5 text-[9px] font-mono tabular-nums shrink-0">
                {hooks.length}
              </Badge>
              {hasAnyMissingPackage && (
                <Badge variant="destructive" className="h-4 px-1 text-[9px] font-mono shrink-0">
                  Missing Pkg
                </Badge>
              )}
            </div>
            <span className="text-xs font-medium text-foreground truncate leading-tight" title={title}>
              {title}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              handleAddHook();
            }}
            title="Add Hook"
          >
            <Plus className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-foreground"
            onClick={(e) => handleOpenNodeConfig(e)}
            title="Configure Hooks"
          >
            <Settings className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            onClick={(e) => {
              e.stopPropagation();
              requestDeleteNode(id);
            }}
            title="Delete Hooks Node"
          >
            <Trash className="size-3.5" />
          </Button>
        </div>
      </div>

      <Separator />

      {/* Hook Rows */}
      <div className="flex flex-col">
        {hooks.length === 0 ? (
          <div className="p-3 flex flex-col gap-2.5">
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Add reusable custom hooks, external store subscriptions, or shared contexts for this{" "}
              {scope === "app" ? "app" : "zone"}.
            </p>
            <div className="grid grid-cols-2 gap-1.5 nodrag">
              {emptyPresets.map((preset, idx) => (
                <Button
                  key={preset}
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn(
                    "h-7 justify-start px-2 font-mono text-[10px] font-normal",
                    emptyPresets.length % 2 === 1 && idx === emptyPresets.length - 1 && "col-span-2",
                  )}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAddHook(preset);
                  }}
                >
                  <Plus className="size-3 mr-1 text-muted-foreground shrink-0" />
                  <span className="truncate">{preset}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {hooks.map((hook) => {
              const entry = getHookCatalogEntry(hook.hookType);
              const isInvalidForScope = !canUseHookInScope(hook.hookType, scope);
              const missingPkgs = missingPackagesByHookId.get(hook.id) || [];
              const hasRowError = isInvalidForScope || missingPkgs.length > 0;
              const isEditing = editingHookId === hook.id;
              return (
                <div
                  key={hook.id}
                  className={cn(
                    "group/row relative flex items-center justify-between gap-2 px-3 py-1 min-h-[28px] transition-colors cursor-pointer",
                    hasRowError
                      ? "bg-destructive/10 hover:bg-destructive/15"
                      : "hover:bg-muted/40",
                  )}
                  title={
                    isInvalidForScope
                      ? `"${hook.hookType}" is component-local and cannot live at ${scope} scope. Move it to Page or Section config.`
                      : missingPkgs.length > 0
                        ? `Missing package(s): ${missingPkgs.join(", ")}`
                        : undefined
                  }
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
                      "!bg-primary/80 !border-2 !border-background hover:scale-125 transition-all",
                    )}
                  />

                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {isEditing ? (
                      <div
                        className="nodrag nowheel nopan flex-1 min-w-0"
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
                          className="h-5 text-xs font-mono px-1.5 py-0 w-full"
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
                      <>
                        {hasRowError && (
                          <AlertTriangle className="size-3 text-destructive shrink-0" />
                        )}
                        <span
                          className={cn(
                            "text-xs font-mono font-medium truncate leading-none",
                            hasRowError ? "text-destructive" : "text-foreground",
                          )}
                          title={hook.name}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingHookId(hook.id);
                            setEditingName(hook.name);
                          }}
                        >
                          {hook.name}
                        </span>
                        <Badge
                          variant={isInvalidForScope ? "destructive" : "secondary"}
                          className="h-4 px-1.5 text-[9px] font-mono font-normal tracking-wide shrink-0"
                        >
                          {entry.type === "custom" ? "custom" : entry.label}
                        </Badge>
                        {hook.valueType && (
                          <span className="text-[10px] font-mono text-muted-foreground truncate leading-none">
                            {hook.valueType}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  <div
                    className={cn(
                      "items-center gap-0.5 shrink-0",
                      isInvalidForScope ? "flex" : "hidden group-hover/row:flex",
                    )}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-5 text-muted-foreground hover:text-foreground"
                      onClick={(e) => handleOpenNodeConfig(e, hook.id)}
                      title="Edit Hook"
                    >
                      <Settings className="size-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-5 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={(e) => handleDeleteHook(e, hook.id)}
                      title="Remove Hook"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>

                  {/* Source handle (right) */}
                  <Handle
                    type="source"
                    position={Position.Right}
                    id={getHookOutHandle(hook.id)}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
                      "!bg-primary !border-2 !border-background hover:scale-125 transition-all",
                    )}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
