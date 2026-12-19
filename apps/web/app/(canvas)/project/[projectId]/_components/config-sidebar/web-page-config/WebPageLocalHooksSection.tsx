"use client";

import React, { useState } from "react";
import { Anchor, ArrowUpRight, Plus } from "lucide-react";
import type { BackendNode, HookItem, HookScope, HookType, WebAppZone } from "@workspace/canvas/types";
import {
  generateCanvasId,
  getDefaultShareModeForHook,
  getHookCatalogEntry,
  getHookOutHandle,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Button } from "@workspace/ui/components/button";
import { HookItemEditor } from "../HookConfig";
import { toast } from "sonner";
import { cn } from "@workspace/ui/lib/utils";

export interface WebPageLocalHooksSectionProps {
  pageNode: BackendNode;
}

const LOCAL_HOOK_PRESETS: readonly HookType[] = ["useState", "useMemo", "useEffect", "useCallback"];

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
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
    updateNode(pageNode.id, {
      data: {
        ...pageNode.data,
        localHooks: localHooks.map((h) => (h.id === next.id ? next : h)),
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

  const handlePromote = (hook: HookItem, targetScope: HookScope) => {
    const webAppId = pageNode.data?.parentId || allNodes.find((n) => n.type === "webApp")?.id;
    const zoneId = pageNode.data?.zoneId;
    const webAppNode = allNodes.find((n) => n.id === webAppId && n.type === "webApp");
    const zones: WebAppZone[] = webAppNode?.data?.zones ?? [];
    const zoneObj = zones.find((z) => z.id === zoneId);

    const promotedHook: HookItem = {
      ...hook,
      shareMode: getDefaultShareModeForHook(hook),
    };

    let destNode = allNodes.find(
      (n) =>
        n.type === "hook" &&
        n.data?.targetWebAppId === webAppId &&
        n.data?.scope === targetScope &&
        (targetScope === "app" || n.data?.zoneId === zoneId),
    );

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
      const destHooks: HookItem[] = Array.isArray(destNode.data?.reactHooks) ? destNode.data.reactHooks : [];
      updateNode(destNode.id, {
        data: { ...destNode.data, reactHooks: [...destHooks, promotedHook] },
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
    toast.success(`Promoted "${hook.name}" to ${targetScope === "app" ? "App" : "Zone"} scope.`);
  };

  return (
    <div className="space-y-3 rounded-lg border border-border/70 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Anchor size={14} className="text-cyan-500" />
          <div>
            <h4 className="text-xs font-semibold">Page Hooks (Local)</h4>
            <p className="text-[10px] text-muted-foreground leading-snug">
              Shared across sections on this page ({localHooks.length}). For single-section UI state use Section State; for effects use Actions.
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
            return (
              <div key={hook.id} className="space-y-2">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : hook.id)}
                  className={cn(
                    "w-full flex items-center justify-between px-2.5 py-1.5 rounded-md border text-left transition-colors",
                    isOpen
                      ? "border-cyan-500/60 bg-cyan-500/10"
                      : "border-border/70 bg-background hover:bg-muted/40",
                  )}
                >
                  <span className="text-xs font-mono font-medium truncate">{hook.name}</span>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-500">
                    {entry.shortLabel}
                  </span>
                </button>
                {isOpen && (
                  <HookItemEditor
                    hook={hook}
                    onChange={handleUpdate}
                    onDelete={() => handleDelete(hook.id)}
                    scopeControl={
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
