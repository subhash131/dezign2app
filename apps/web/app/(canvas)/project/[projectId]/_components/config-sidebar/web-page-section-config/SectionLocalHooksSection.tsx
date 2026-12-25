"use client";

import React, { useState } from "react";
import { AlertCircle, AlertTriangle, Anchor, ArrowUpRight, Plus, Trash2 } from "lucide-react";
import type { BackendNode, HookItem, HookScope, HookShareMode, HookType, PageSection, WebAppZone } from "@workspace/canvas/types";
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
  isClientOnlyHook,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { HookItemEditor, extractEffectHookToCustomHook, isEffectHookType } from "../HookConfig";
import { toast } from "sonner";
import { cn } from "@workspace/ui/lib/utils";

export interface SectionLocalHooksSectionProps {
  nodeId: string;
  section: PageSection;
  onUpdateSection: (changes: Partial<PageSection>) => void;
}

const SECTION_HOOK_PRESETS: readonly HookType[] = getRecommendedHookTypesForScope("section");

/**
 * Section-scoped React-specific hooks editor inside SectionStateTab (useMemo, useCallback, useRef, useReducer, etc.).
 * Keeps WebPageNode cards compact while allowing one-click promotion to Page, Zone, or App scope.
 */
export const SectionLocalHooksSection: React.FC<SectionLocalHooksSectionProps> = ({
  nodeId,
  section,
  onUpdateSection,
}) => {
  const allNodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const localHooks: HookItem[] = Array.isArray(section.localHooks) ? section.localHooks : [];
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);
  const selectedHookId = activeConfigItem?.selectedHookId;
  const [expandedId, setExpandedId] = useState<string | null>(() =>
    selectedHookId && localHooks.some((h) => h.id === selectedHookId)
      ? selectedHookId
      : null,
  );
  const pageNode = allNodes.find((n) => n.id === nodeId);
  const customTypeMap = React.useMemo(() => buildCustomTypeMap(allNodes), [allNodes]);

  const lastSelectionRef = React.useRef<{
    activeConfigItem: typeof activeConfigItem;
    sectionId: string;
  }>({ activeConfigItem, sectionId: section.id });

  React.useEffect(() => {
    const prev = lastSelectionRef.current;
    const configChanged = prev.activeConfigItem !== activeConfigItem;
    const sectionChanged = prev.sectionId !== section.id;
    lastSelectionRef.current = { activeConfigItem, sectionId: section.id };

    if (!configChanged && !sectionChanged) return;

    if (selectedHookId && localHooks.some((h) => h.id === selectedHookId)) {
      setExpandedId(selectedHookId);
    } else if (sectionChanged) {
      setExpandedId(null);
    }
  }, [activeConfigItem, selectedHookId, section.id, localHooks]);

  const hasClientHook = localHooks.some((h) => isClientOnlyHook(h.hookType));
  const needsClientWarning = (section.renderMode || "server") === "server" && hasClientHook;

  const suggestedDeps = React.useMemo(() => {
    const names = new Set<string>();
    localHooks.forEach((h) => {
      if (h.hookType === "useState" || h.hookType === "useMemo" || h.hookType === "useCallback" || h.hookType === "useRef" || h.hookType === "useReducer") {
        if (h.name?.trim()) names.add(h.name.trim());
      }
    });
    (section.stateObjects || []).forEach((s) => {
      if (s?.name?.trim()) names.add(s.name.trim());
    });
    (section.hookRefs || []).forEach((r) => {
      if (r?.hookName?.trim()) names.add(r.hookName.trim());
    });
    return Array.from(names);
  }, [localHooks, section.stateObjects, section.hookRefs]);

  const handleAddLocalHook = (hookType: HookType = "useState") => {
    const id = generateCanvasId("hook");
    const newHook: HookItem = {
      id,
      name:
        hookType === "useState"
          ? `state${localHooks.length + 1}`
          : hookType === "useMemo"
            ? `memoValue${localHooks.length + 1}`
            : hookType === "useCallback"
              ? `callback${localHooks.length + 1}`
              : hookType === "useRef"
                ? `ref${localHooks.length + 1}`
                : hookType,
      hookType,
    };
    onUpdateSection({ localHooks: [...localHooks, newHook] });
    setExpandedId(id);
  };

  const handleUpdateHook = (next: HookItem) => {
    const { shareMode: _strip, ...clean } = next;
    onUpdateSection({
      localHooks: localHooks.map((h) => (h.id === clean.id ? clean : h)),
    });
  };

  const handleDeleteHook = (hookId: string) => {
    onUpdateSection({
      localHooks: localHooks.filter((h) => h.id !== hookId),
    });
    if (expandedId === hookId) setExpandedId(null);
  };

  const handlePromoteToNode = (
    hook: HookItem,
    targetScope: HookScope,
    explicitShareMode?: Extract<HookShareMode, "provider" | "custom-hook">,
  ) => {
    if (!pageNode) return;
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

    let destNode: BackendNode | undefined = allNodes.find(
      (n) =>
        n.type === "hook" &&
        n.data?.targetWebAppId === webAppId &&
        n.data?.scope === targetScope &&
        (targetScope === "app" || n.data?.zoneId === zoneId),
    );

    const destHooks: HookItem[] = Array.isArray(destNode?.data?.reactHooks)
      ? destNode.data.reactHooks
      : [];
    if (
      destHooks.some(
        (h) => h.name.trim().toLowerCase() === hook.name.trim().toLowerCase(),
      )
    ) {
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
      const label = targetScope === "app" ? "App Hooks" : `${zoneObj?.name || "Zone"} Hooks`;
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
        data: { ...destNode.data, reactHooks: [...destHooks, promotedHook] },
      });
    }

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

    onUpdateSection({
      localHooks: localHooks.filter((h) => h.id !== hook.id),
    });

    setActiveConfigItem({
      id: destNode.id,
      nodeId: destNode.id,
      type: "hook",
      selectedHookId: promotedHook.id,
    });
    toast.success(
      `Promoted "${hook.name}" to ${targetScope === "app" ? "App" : "Zone"} scope as ${
        resolvedMode === "provider" ? "Shared Provider" : "Custom Hook"
      }.`,
    );
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-border/70 p-3 mt-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Anchor size={14} className="text-violet-500 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-semibold">Section Hooks (Local)</h4>
            <p className="text-[10px] text-muted-foreground leading-snug">
              Local to this section component file (sections do not inherit page-local hooks). Add <code className="font-mono">useState</code> and other React hooks here; use Actions for effects.
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 text-[10px] px-2 shrink-0"
          onClick={() => handleAddLocalHook("useState")}
        >
          <Plus size={11} className="mr-1" /> Add
        </Button>
      </div>

      {needsClientWarning && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-600 dark:text-amber-400">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle size={12} className="shrink-0" />
            <span>Client-only hook inside a Server section.</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-5 px-2 text-[9px] border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 shrink-0"
            onClick={() => onUpdateSection({ renderMode: "client" })}
          >
            Switch to Client
          </Button>
        </div>
      )}

      {localHooks.length === 0 ? (
        <div className="flex flex-wrap gap-1">
          {SECTION_HOOK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handleAddLocalHook(preset)}
              className="text-[10px] font-mono px-2 py-0.5 rounded border border-border bg-muted/40 hover:border-violet-500/40 hover:text-violet-500 transition-colors cursor-pointer"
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
                        ? "border-violet-500/60 bg-violet-500/10"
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
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-500 shrink-0">
                      {entry.shortLabel}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteHook(hook.id);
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
                    editorScope="section"
                    webPageNodeId={nodeId}
                    suggestedDeps={suggestedDeps}
                    onChange={handleUpdateHook}
                    onDelete={() => handleDeleteHook(hook.id)}
                    scopeControl={
                      isEffectHookType(hook.hookType) ? (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[10px] text-muted-foreground">
                            Extract reusable effect into a shared Custom Hook:
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromoteToNode(hook, "zone", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Extract to Zone Hook
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromoteToNode(hook, "app", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Extract to App Hook
                            </Button>
                          </div>
                        </div>
                      ) : canPromoteHookToScope(hook.hookType, "zone") ? (
                        isAmbiguousSharedHook(hook.hookType) ? (
                          <div className="grid grid-cols-2 gap-1.5 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2"
                              onClick={() => handlePromoteToNode(hook, "zone", "provider")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Zone Provider
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2"
                              onClick={() => handlePromoteToNode(hook, "zone", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> Zone Hook
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2"
                              onClick={() => handlePromoteToNode(hook, "app", "provider")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> App Provider
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2"
                              onClick={() => handlePromoteToNode(hook, "app", "custom-hook")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> App Hook
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromoteToNode(hook, "zone")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> To Zone
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 text-[10px] px-2 flex-1"
                              onClick={() => handlePromoteToNode(hook, "app")}
                            >
                              <ArrowUpRight size={11} className="mr-1" /> To App
                            </Button>
                          </div>
                        )
                      ) : undefined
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
