"use client";

import React, { useState } from "react";
import { AlertTriangle, Anchor, ArrowUpRight, Plus } from "lucide-react";
import type { BackendNode, HookItem, HookScope, HookType, PageSection, WebAppZone } from "@workspace/canvas/types";
import {
  generateCanvasId,
  getDefaultShareModeForHook,
  getHookCatalogEntry,
  getHookOutHandle,
  getRecommendedHookTypesForScope,
  isClientOnlyHook,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { HookItemEditor } from "../HookConfig";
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const pageNode = allNodes.find((n) => n.id === nodeId);

  const hasClientHook = localHooks.some((h) => isClientOnlyHook(h.hookType));
  const needsClientWarning = (section.renderMode || "server") === "server" && hasClientHook;

  const handleAddLocalHook = (hookType: HookType = "useMemo") => {
    const id = generateCanvasId("hook");
    const newHook: HookItem = {
      id,
      name:
        hookType === "useMemo"
          ? `memoValue${localHooks.length + 1}`
          : hookType === "useCallback"
            ? `callback${localHooks.length + 1}`
            : hookType === "useRef"
              ? `ref${localHooks.length + 1}`
              : hookType,
      hookType,
      shareMode: "inline",
    };
    onUpdateSection({ localHooks: [...localHooks, newHook] });
    setExpandedId(id);
  };

  const handleUpdateHook = (next: HookItem) => {
    onUpdateSection({
      localHooks: localHooks.map((h) => (h.id === next.id ? next : h)),
    });
  };

  const handleDeleteHook = (hookId: string) => {
    onUpdateSection({
      localHooks: localHooks.filter((h) => h.id !== hookId),
    });
    if (expandedId === hookId) setExpandedId(null);
  };

  const handlePromoteToPage = (hook: HookItem) => {
    if (!pageNode) return;
    const existingPageHooks: HookItem[] = Array.isArray(pageNode.data?.localHooks)
      ? pageNode.data.localHooks
      : [];
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: [...existingPageHooks, { ...hook, shareMode: "inline" }],
      },
    });
    onUpdateSection({
      localHooks: localHooks.filter((h) => h.id !== hook.id),
    });
    setExpandedId(null);
    toast.success(`Promoted "${hook.name}" to Page scope.`);
  };

  const handlePromoteToNode = (hook: HookItem, targetScope: HookScope) => {
    if (!pageNode) return;
    const webAppId = pageNode.data?.parentId || allNodes.find((n) => n.type === "webApp")?.id;
    const zoneId = pageNode.data?.zoneId;
    const webAppNode = allNodes.find((n) => n.id === webAppId && n.type === "webApp");
    const zones: WebAppZone[] = webAppNode?.data?.zones ?? [];
    const zoneObj = zones.find((z) => z.id === zoneId);

    const promotedHook: HookItem = {
      ...hook,
      shareMode: getDefaultShareModeForHook(hook),
    };

    let destNode: BackendNode | undefined = allNodes.find(
      (n) =>
        n.type === "hook" &&
        n.data?.targetWebAppId === webAppId &&
        n.data?.scope === targetScope &&
        (targetScope === "app" || n.data?.zoneId === zoneId),
    );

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
      const destHooks: HookItem[] = Array.isArray(destNode.data?.reactHooks)
        ? destNode.data.reactHooks
        : [];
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
    toast.success(`Promoted "${hook.name}" to ${targetScope === "app" ? "App" : "Zone"} scope.`);
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-border/70 p-3 mt-1">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Anchor size={14} className="text-violet-500 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-xs font-semibold">Section Hooks (Local)</h4>
            <p className="text-[10px] text-muted-foreground leading-snug">
              For React-specific hooks like <code className="font-mono">useMemo</code>,{" "}
              <code className="font-mono">useRef</code>, <code className="font-mono">useReducer</code>.
              Use Section State for simple <code className="font-mono">useState</code> and Actions for effects.
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 text-[10px] px-2 shrink-0"
          onClick={() => handleAddLocalHook("useMemo")}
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
            return (
              <div key={hook.id} className="space-y-2">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : hook.id)}
                  className={cn(
                    "w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer",
                    isOpen
                      ? "border-violet-500/60 bg-violet-500/10"
                      : "border-border/70 bg-background hover:bg-muted/40",
                  )}
                >
                  <span className="text-xs font-mono font-medium truncate">{hook.name}</span>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-500">
                    {entry.shortLabel}
                  </span>
                </button>
                {isOpen && (
                  <HookItemEditor
                    hook={hook}
                    onChange={handleUpdateHook}
                    onDelete={() => handleDeleteHook(hook.id)}
                    scopeControl={
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2 flex-1"
                          onClick={() => handlePromoteToPage(hook)}
                        >
                          <ArrowUpRight size={11} className="mr-1" /> To Page
                        </Button>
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
