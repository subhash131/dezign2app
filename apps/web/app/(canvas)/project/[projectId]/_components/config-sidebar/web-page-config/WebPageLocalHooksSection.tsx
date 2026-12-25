"use client";

import React, { useState } from "react";
import { AlertCircle, Anchor, ArrowUpRight, Plus, Trash2 } from "lucide-react";
import type { BackendNode, HookItem, HookScope, HookShareMode, HookType, WebAppZone } from "@workspace/canvas/types";
import {
  buildCustomTypeMap,
  canPromoteHookToScope,
  generateCanvasId,
  getDefaultShareModeForHook,
  getHookCatalogEntry,
  getHookInitialValueError,
  getHookOutHandle,
  getRecommendedHookTypesForScope,
  isAmbiguousSharedHook,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { HookItemEditor, extractEffectHookToCustomHook, isEffectHookType } from "../HookConfig";
import { toast } from "sonner";
import { cn } from "@workspace/ui/lib/utils";

export interface WebPageLocalHooksSectionProps {
  pageNode: BackendNode;
}

const LOCAL_HOOK_PRESETS: readonly HookType[] = getRecommendedHookTypesForScope("page");

/**
 * Page-scoped React hooks editor inside WebPageConfig (useState, useMemo, useEffect, etc.)
 * with one-click promotion to Zone or App HooksNode.
 */
export const WebPageLocalHooksSection: React.FC<WebPageLocalHooksSectionProps> = ({
  pageNode,
}) => {
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const localHooks: HookItem[] = Array.isArray(pageNode.data?.localHooks)
    ? pageNode.data.localHooks
    : [];
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);
  const selectedHookId = activeConfigItem?.selectedHookId;
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    selectedHookId && localHooks.some((h) => h.id === selectedHookId)
      ? selectedHookId
      : null,
  );
  const sectionRef = React.useRef<HTMLDivElement>(null);
  const customTypeMap = React.useMemo(() => buildCustomTypeMap(allNodes), [allNodes]);

  const lastSelectionRef = React.useRef<{
    activeConfigItem: typeof activeConfigItem;
    pageNodeId: string;
  }>({ activeConfigItem, pageNodeId: pageNode.id });

  React.useEffect(() => {
    if (selectedHookId && localHooks.some((h) => h.id === selectedHookId)) {
      sectionRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [activeConfigItem, selectedHookId]);

  React.useEffect(() => {
    const prev = lastSelectionRef.current;
    const configChanged = prev.activeConfigItem !== activeConfigItem;
    const pageChanged = prev.pageNodeId !== pageNode.id;
    lastSelectionRef.current = { activeConfigItem, pageNodeId: pageNode.id };

    if (!configChanged && !pageChanged) return;

    if (selectedHookId && localHooks.some((h) => h.id === selectedHookId)) {
      setExpandedId(selectedHookId);
    } else if (pageChanged) {
      setExpandedId(null);
    }
  }, [activeConfigItem, selectedHookId, pageNode.id, localHooks]);

  const suggestedDeps = React.useMemo(() => {
    const names = new Set<string>();
    localHooks.forEach((h) => {
      if (h.hookType === "useState" || h.hookType === "useMemo" || h.hookType === "useCallback" || h.hookType === "useRef" || h.hookType === "useReducer") {
        if (h.name?.trim()) names.add(h.name.trim());
      }
    });
    (pageNode.data?.pathParams || []).forEach((p: { name?: string }) => {
      if (p?.name?.trim()) names.add(p.name.trim());
    });
    (pageNode.data?.queryParams || []).forEach((q: { name?: string }) => {
      if (q?.name?.trim()) names.add(q.name.trim());
    });
    return Array.from(names);
  }, [localHooks, pageNode.data?.pathParams, pageNode.data?.queryParams]);

  const handleAddLocalHook = (hookType: HookType = "useState") => {
    const id = generateCanvasId("hook");
    const newHook: HookItem = {
      id,
      name: hookType === "useState" ? `state${localHooks.length + 1}` : hookType,
      hookType,
    };
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: [...localHooks, newHook],
      },
    });
    setExpandedId(id);
  };

  const handleUpdate = (next: HookItem) => {
    const { shareMode: _strip, ...clean } = next;
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: localHooks.map((h) => (h.id === clean.id ? clean : h)),
      },
    });
  };

  const handleDelete = (hookId: string) => {
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: localHooks.filter((h) => h.id !== hookId),
      },
    });
    if (expandedId === hookId) setExpandedId(null);
  };

  const handlePromote = (
    hook: HookItem,
    targetScope: HookScope,
    explicitShareMode?: Extract<HookShareMode, "provider" | "custom-hook">,
  ) => {
    const isEffectExtract = isEffectHookType(hook.hookType);
    if (!isEffectExtract && !canPromoteHookToScope(hook.hookType, targetScope)) {
      toast.error(`"${hook.hookType}" is component-local and cannot be promoted to ${targetScope} scope.`);
      return;
    }

    const webAppId = pageNode.data?.parentId || allNodes.find((n) => n.type === "webApp")?.id;
    const zoneId = pageNode.data?.zoneId;
    const webAppNode = allNodes.find((n) => n.id === webAppId && n.type === "webApp");
    const zones: WebAppZone[] = webAppNode?.data?.zones ?? [];
    const zoneObj = zones.find((z) => z.id === zoneId);

    let destNode = allNodes.find(
      (n) =>
        n.type === "hook" &&
        n.data?.targetWebAppId === webAppId &&
        n.data?.scope === targetScope &&
        (targetScope === "app" || n.data?.zoneId === zoneId),
    );

    const existingDestHooks: HookItem[] = Array.isArray(destNode?.data?.reactHooks)
      ? destNode.data.reactHooks
      : [];
    const normalizedName = hook.name.trim().toLowerCase();
    if (existingDestHooks.some((h) => h.name.trim().toLowerCase() === normalizedName)) {
      toast.error(`A hook named "${hook.name}" already exists at ${targetScope} scope. Rename it before promoting.`);
      return;
    }

    const resolvedMode = isEffectExtract
      ? "custom-hook"
      : explicitShareMode ??
        (getDefaultShareModeForHook(hook) === "provider" ? "provider" : "custom-hook");
    const promotedHook: HookItem = isEffectExtract
      ? extractEffectHookToCustomHook(hook)
      : {
          ...hook,
          shareMode: resolvedMode,
        };

    if (!destNode) {
      const destId = generateCanvasId("node-hook");
      const label =
        targetScope === "app" ? "App Hooks" : `${zoneObj?.name || "Zone"} Hooks`;
      destNode = {
        id: destId,
        type: "hook",
        position: {
          x: pageNode.position.x - 320,
          y: pageNode.position.y + (targetScope === "app" ? -120 : 0),
        },
        fractionalIndex: pageNode.fractionalIndex,
        data: {
          label,
          scope: targetScope,
          targetWebAppId: webAppId,
          ...(targetScope === "zone" && zoneId ? { zoneId } : {}),
          reactHooks: [promotedHook],
        },
      };
      addNode(destNode);
    } else {
      updateNode(destNode.id, {
        data: { ...destNode.data, reactHooks: [...existingDestHooks, promotedHook] },
      });
    }

    // Wire the page to the promoted hook row
    addEdge({
      id: generateCanvasId("edge"),
      source: destNode.id,
      target: pageNode.id,
      sourceHandle: getHookOutHandle(promotedHook.id),
      targetHandle: "page-in",
      type: "hook-reference",
      data: {
        hookId: promotedHook.id,
        hookName: promotedHook.name,
        hookType: promotedHook.hookType,
        hookScope: targetScope,
      },
    });

    // Remove from page localHooks
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: localHooks.filter((h) => h.id !== hook.id),
      },
    });

    setActiveConfigItem({
      id: destNode.id,
      nodeId: destNode.id,
      type: "hook",
      selectedHookId: hook.id,
    });
    toast.success(
      `Promoted "${hook.name}" to ${targetScope === "app" ? "App" : "Zone"} scope as ${
        resolvedMode === "provider" ? "Shared Provider" : "Custom Hook"
      }.`,
    );
  };

  return (
    <div ref={sectionRef} className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Anchor size={14} className="text-cyan-500" />
          <div>
            <h4 className="text-xs font-semibold">Page Hooks (Local)</h4>
            <p className="text-[10px] text-muted-foreground leading-snug">
              Local to this page component file ({localHooks.length}). Sections do not inherit page-local hooks — promote shareable hooks to Zone/App scope.
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 text-[10px] px-2"
          onClick={() => handleAddLocalHook("useState")}
        >
          <Plus size={11} className="mr-1" /> Add
        </Button>
      </div>

      {localHooks.length === 0 ? (
        <div className="flex flex-wrap gap-1">
          {LOCAL_HOOK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleAddLocalHook(preset)}
              className="text-[10px] font-mono px-2 py-0.5 rounded border border-border bg-muted/40 hover:border-cyan-500/40 hover:text-cyan-500 transition-colors"
            >
              + {preset}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {localHooks.map((hook) => {
            const entry = getHookCatalogEntry(hook.hookType);
            const isOpen = expandedId === hook.id;
            const hookError = getHookInitialValueError(hook, customTypeMap);
            return (
              <div key={hook.id} className="space-y-2">
                <div
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-left transition-colors",
                    hookError
                      ? "border-destructive/60 bg-destructive/10"
                      : isOpen
                        ? "border-cyan-500/60 bg-cyan-500/10"
                        : "border-border/70 bg-background hover:bg-muted/40",
                  )}
                  title={hookError || undefined}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : hook.id)}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {hookError && (
                        <AlertCircle size={12} className="text-destructive shrink-0" />
                      )}
                      <span className="text-xs font-mono font-medium truncate">{hook.name}</span>
                    </span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-500 shrink-0">
                      {entry.shortLabel}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(hook.id);
                    }}
                    className="p-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer shrink-0"
                    title={`Delete ${hook.name}`}
                    aria-label={`Delete ${hook.name}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                {isOpen && (
                  <HookItemEditor
                    hook={hook}
                    editorScope="page"
                    webPageNodeId={pageNode.id}
                    suggestedDeps={suggestedDeps}
                    onChange={handleUpdate}
                    onDelete={() => handleDelete(hook.id)}
                    scopeControl={
                      isEffectHookType(hook.hookType) ? (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[10px] text-muted-foreground">
                            Extract reusable effect into a shared Custom Hook:
                          </p>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromote(hook, "zone", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Extract to Zone Hook
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromote(hook, "app", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Extract to App Hook
                            </Button>
                          </div>
                        </div>
                      ) : canPromoteHookToScope(hook.hookType, "zone") ? (
                        isAmbiguousSharedHook(hook.hookType) ? (
                          <div className="space-y-1.5 pt-1">
                            <p className="text-[10px] text-muted-foreground">
                              Promote to shared scope as:
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[10px] px-2"
                                onClick={() => handlePromote(hook, "zone", "provider")}
                              >
                                <ArrowUpRight size={11} className="mr-1" /> Zone Provider
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[10px] px-2"
                                onClick={() => handlePromote(hook, "zone", "custom-hook")}
                              >
                                <ArrowUpRight size={11} className="mr-1" /> Zone Hook
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[10px] px-2"
                                onClick={() => handlePromote(hook, "app", "provider")}
                              >
                                <ArrowUpRight size={11} className="mr-1" /> App Provider
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 text-[10px] px-2"
                                onClick={() => handlePromote(hook, "app", "custom-hook")}
                              >
                                <ArrowUpRight size={11} className="mr-1" /> App Hook
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromote(hook, "zone")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Promote to Zone
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromote(hook, "app")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Promote to App
                            </Button>
                          </div>
                        )
                      ) : (
                        <p className="text-[10px] text-muted-foreground pt-1">
                          {entry.scopeNote || "Component-local hook — cannot be promoted to Zone/App scope."}
                        </p>
                      )
                    }
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
