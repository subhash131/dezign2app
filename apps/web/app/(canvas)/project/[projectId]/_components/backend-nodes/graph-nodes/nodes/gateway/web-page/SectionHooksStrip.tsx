"use client";

import React, { useMemo, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { Anchor, Check, Plus, X } from "lucide-react";
import type {
  BackendNode,
  HookItem,
  HookScope,
  PageSection,
  SectionHookRef,
  WebAppZone,
} from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  generateCanvasId,
  getHookCatalogEntry,
  getHookOutHandle,
  getSectionHookInHandle,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";

export interface SectionHooksStripProps {
  nodeId: string;
  section: PageSection;
  sections: PageSection[];
  updateSections: (sections: PageSection[]) => void;
}

function getHookNodeScope(node: BackendNode): HookScope {
  return node.data?.scope === "app" ? "app" : "zone";
}

function getScopeLabel(node: BackendNode, allNodes: BackendNode[]): string {
  const scope = getHookNodeScope(node);
  if (scope === "app") return "APP";
  const webApp = allNodes.find(
    (n) => n.id === node.data?.targetWebAppId && n.type === "webApp",
  );
  const zones: WebAppZone[] = webApp?.data?.zones ?? [];
  const zone = zones.find((z) => z.id === node.data?.zoneId);
  return zone ? zone.name.toUpperCase() : "ZONE";
}

/**
 * Compact per-section Hooks mapping strip inside SectionBlock.
 * Shows which shared App/Zone HookNode items are explicitly included in this component
 * (with a quick + Include popover) plus any section-local hooks.
 */
export const SectionHooksStrip: React.FC<SectionHooksStripProps> = ({
  nodeId,
  section,
  sections,
  updateSections,
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const [pickerOpen, setPickerOpen] = useState(false);

  const pageNode = nodes.find((n) => n.id === nodeId);
  const connectedWebAppId = useMemo(() => {
    if (pageNode?.data?.targetWebAppId) return pageNode.data.targetWebAppId;
    if (pageNode?.data?.parentId) return pageNode.data.parentId;
    const appEdge = edges.find(
      (e) =>
        (e.source === nodeId || e.target === nodeId) &&
        nodes.some(
          (n) => n.type === "webApp" && (n.id === e.source || n.id === e.target),
        ),
    );
    if (appEdge) {
      return appEdge.source === nodeId ? appEdge.target : appEdge.source;
    }
    return null;
  }, [pageNode, edges, nodes, nodeId]);

  const effectiveZoneId = pageNode?.data?.zoneId ?? null;

  const accessibleHookNodes = useMemo(() => {
    return nodes
      .filter((n) => {
        if (n.type !== "hook") return false;
        const scope = getHookNodeScope(n);
        const matchesApp =
          !n.data?.targetWebAppId ||
          !connectedWebAppId ||
          n.data.targetWebAppId === connectedWebAppId;
        if (scope === "app") return matchesApp;
        if (!matchesApp) return false;
        if (!n.data?.zoneId) return false;
        return Boolean(effectiveZoneId && n.data.zoneId === effectiveZoneId);
      })
      .sort((a, b) => {
        const aApp = getHookNodeScope(a) === "app" ? 0 : 1;
        const bApp = getHookNodeScope(b) === "app" ? 0 : 1;
        if (aApp !== bApp) return aApp - bApp;
        return String(a.data?.label || "").localeCompare(String(b.data?.label || ""));
      });
  }, [nodes, connectedWebAppId, effectiveZoneId]);

  const hookRefs: SectionHookRef[] = Array.isArray(section.hookRefs) ? section.hookRefs : [];
  const localHooks: HookItem[] = Array.isArray(section.localHooks) ? section.localHooks : [];
  const totalCount = hookRefs.length + localHooks.length;

  const isIncluded = (hookNodeId: string, hookId: string) =>
    hookRefs.some((r) => r.hookNodeId === hookNodeId && r.hookId === hookId);

  const handleToggleHook = (hookNode: BackendNode, hook: HookItem) => {
    const scope = getHookNodeScope(hookNode);
    const already = isIncluded(hookNode.id, hook.id);
    const nextRefs = already
      ? hookRefs.filter((r) => !(r.hookNodeId === hookNode.id && r.hookId === hook.id))
      : [
          ...hookRefs,
          {
            hookNodeId: hookNode.id,
            hookId: hook.id,
            hookName: hook.name,
            hookType: hook.hookType,
            hookScope: scope,
          },
        ];

    updateSections(
      sections.map((s) => (s.id === section.id ? { ...s, hookRefs: nextRefs } : s)),
    );

    const sourceHandle = getHookOutHandle(hook.id);
    const targetHandle = getSectionHookInHandle(section.id, hook.id);
    if (already) {
      edges
        .filter(
          (e) =>
            e.source === hookNode.id &&
            e.target === nodeId &&
            e.sourceHandle === sourceHandle &&
            (e.targetHandle === targetHandle || e.targetHandle === "page-in"),
        )
        .forEach((e) => deleteEdge(e.id));
    } else {
      const edgeExists = edges.some(
        (e) =>
          e.source === hookNode.id &&
          e.target === nodeId &&
          e.sourceHandle === sourceHandle &&
          e.targetHandle === targetHandle,
      );
      if (!edgeExists) {
        addEdge({
          id: generateCanvasId("edge"),
          source: hookNode.id,
          target: nodeId,
          sourceHandle,
          targetHandle,
          type: "hook-reference",
          data: {
            hookId: hook.id,
            hookName: hook.name,
            hookType: hook.hookType,
            hookScope: scope,
            sectionId: section.id,
          },
        });
      }
    }
  };

  return (
    <div className="flex flex-col border-b border-border/30 nodrag">
      {/* Compact Header */}
      <div className="px-2.5 py-1 bg-sky-500/[0.04] border-b border-border/20 flex items-center justify-between text-[9px] select-none">
        <div className="flex items-center gap-1.5 font-semibold text-foreground/80">
          <Anchor size={10} className="text-sky-500 shrink-0" />
          <span className="uppercase tracking-wider text-[8px] font-bold">
            Hooks ({totalCount})
          </span>
        </div>

        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-[8px] font-semibold transition-colors cursor-pointer"
              title="Include shared App or Zone hooks in this section"
            >
              <Plus size={9} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            side="bottom"
            className="w-72 p-0 nodrag nowheel"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 border-b border-border/60">
              <div className="text-xs font-semibold">Include Hooks in {section.name}</div>
              <p className="text-[10px] text-muted-foreground">
                Selected hooks are imported directly into this section component.
              </p>
            </div>
            <div className="max-h-60 overflow-y-auto p-1.5 space-y-1">
              {accessibleHookNodes.length === 0 ? (
                <p className="px-2 py-4 text-center text-[11px] text-muted-foreground">
                  No App or Zone Hook nodes available for this page.
                </p>
              ) : (
                accessibleHookNodes.map((hn) => {
                  const scope = getHookNodeScope(hn);
                  const items: HookItem[] = Array.isArray(hn.data?.reactHooks)
                    ? hn.data.reactHooks
                    : [];
                  if (items.length === 0) return null;
                  return (
                    <div key={hn.id} className="space-y-0.5">
                      <div className="px-2 py-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                        <span className="font-medium truncate">
                          {hn.data?.label || (scope === "app" ? "App Hooks" : "Zone Hooks")}
                        </span>
                        <span
                          className={cn(
                            "px-1 py-0.2 rounded font-mono text-[8px] border uppercase shrink-0",
                            scope === "app"
                              ? "border-amber-500/40 text-amber-500 bg-amber-500/10"
                              : "border-sky-500/40 text-sky-400 bg-sky-500/10",
                          )}
                        >
                          {getScopeLabel(hn, nodes)}
                        </span>
                      </div>
                      {items.map((hook) => {
                        const checked = isIncluded(hn.id, hook.id);
                        const entry = getHookCatalogEntry(hook.hookType);
                        return (
                          <button
                            key={hook.id}
                            type="button"
                            onClick={() => handleToggleHook(hn, hook)}
                            className={cn(
                              "w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer",
                              checked
                                ? "bg-accent text-accent-foreground"
                                : "hover:bg-muted/60 text-foreground",
                            )}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={cn(
                                  "size-3.5 rounded-[4px] border flex items-center justify-center shrink-0",
                                  checked
                                    ? "bg-sky-500 border-sky-500 text-white"
                                    : "border-muted-foreground/40",
                                )}
                              >
                                {checked && <Check size={9} strokeWidth={3} />}
                              </div>
                              <span className="font-mono text-[11px] truncate">
                                {hook.name}
                              </span>
                            </div>
                            <span className="text-[8px] font-mono px-1 rounded border border-border/70 text-muted-foreground shrink-0">
                              {entry.type === "custom" ? "custom" : entry.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
            <div className="px-3 py-1.5 border-t border-border/60 flex justify-between items-center">
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(false);
                  setActiveConfigItem({
                    type: "pageSection",
                    id: section.id,
                    nodeId,
                    initialTab: "hooks",
                  });
                }}
                className="text-[10px] text-violet-500 hover:underline cursor-pointer"
              >
                + Add section-local hook
              </button>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Done
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Chips Body */}
      {totalCount === 0 ? (
        <div className="py-1.5 px-2 flex items-center justify-between rounded bg-muted/10 border border-dashed border-border/50 text-[9px] text-muted-foreground/70 mx-2.5 my-1.5">
          <span>No hooks included.</span>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer font-medium"
          >
            + Include hook
          </button>
        </div>
      ) : (
        <div className="relative px-2.5 py-1.5 flex flex-wrap gap-1">
          {hookRefs.map((ref) => {
            const targetHandle = getSectionHookInHandle(section.id, ref.hookId);
            const scope: HookScope = ref.hookScope || "zone";
            return (
              <Handle
                key={`handle-${targetHandle}`}
                type="target"
                position={Position.Left}
                id={targetHandle}
                className={cn(
                  CANVAS_ROW_HANDLE_CLASS,
                  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                  "!border-2 !border-background transition-all",
                  scope === "app" ? "!bg-amber-500" : "!bg-sky-500",
                )}
                style={{ top: "50%" }}
              />
            );
          })}
          {hookRefs.map((ref) => {
            const hookNode = nodes.find((n) => n.id === ref.hookNodeId && n.type === "hook");
            const items: HookItem[] = Array.isArray(hookNode?.data?.reactHooks)
              ? hookNode.data.reactHooks
              : [];
            const hook = items.find((h) => h.id === ref.hookId);
            const scope: HookScope = hookNode ? getHookNodeScope(hookNode) : ref.hookScope || "zone";
            const entry = getHookCatalogEntry(hook?.hookType ?? ref.hookType);
            const label = hook?.name || ref.hookName || ref.hookId;

            return (
              <span
                key={`${ref.hookNodeId}:${ref.hookId}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (hookNode) {
                    setActiveConfigItem({
                      type: "hook",
                      id: hookNode.id,
                      nodeId: hookNode.id,
                      selectedHookId: ref.hookId,
                    });
                  }
                }}
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9px] cursor-pointer transition-colors",
                  scope === "app"
                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25 hover:bg-amber-500/20"
                    : "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25 hover:bg-sky-500/20",
                )}
                title={`${scope.toUpperCase()} · ${entry.type === "custom" ? "custom" : entry.label} (Click to edit)`}
              >
                <span>{label}</span>
                <span className="text-[7.5px] opacity-70">
                  {entry.type === "custom" ? "custom" : entry.label}
                </span>
                {hookNode && hook && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleHook(hookNode, hook);
                    }}
                    className="opacity-60 hover:opacity-100 hover:text-destructive cursor-pointer"
                    title="Remove hook from this section"
                  >
                    <X size={8.5} />
                  </button>
                )}
              </span>
            );
          })}

          {localHooks.map((hook) => {
            const entry = getHookCatalogEntry(hook.hookType);
            const typeLabel = entry.type === "custom" ? "custom" : entry.label;
            const isEffect =
              hook.hookType === "useEffect" ||
              hook.hookType === "useLayoutEffect" ||
              hook.hookType === "useInsertionEffect";
            const triggerBadge = isEffect
              ? hook.effectTrigger === "render"
                ? "∞"
                : hook.effectTrigger === "deps" || (hook.deps && hook.deps.length > 0)
                  ? `[${(hook.deps || []).length}]`
                  : "[]"
              : null;
            const stepCount = Array.isArray(hook.actionSteps)
              ? hook.actionSteps.length
              : 0;
            return (
              <span
                key={hook.id}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveConfigItem({
                    type: "pageSection",
                    id: section.id,
                    nodeId,
                    initialTab: "hooks",
                  });
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/25 font-mono text-[9px] cursor-pointer hover:bg-violet-500/20 transition-colors"
                title={`Section-local ${typeLabel} hook (Click to edit)`}
              >
                <span>{hook.name}</span>
                <span className="text-[7.5px] opacity-70">{typeLabel}</span>
                {triggerBadge && (
                  <span className="text-[7.5px] px-1 rounded bg-violet-500/15 font-mono opacity-85">
                    {triggerBadge}
                  </span>
                )}
                {stepCount > 0 && (
                  <span className="text-[7.5px] px-1 rounded bg-primary/15 text-primary font-mono">
                    {stepCount}s
                  </span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    updateSections(
                      sections.map((s) =>
                        s.id === section.id
                          ? {
                              ...s,
                              localHooks: (s.localHooks || []).filter((h) => h.id !== hook.id),
                            }
                          : s,
                      ),
                    );
                  }}
                  className="opacity-60 hover:opacity-100 hover:text-destructive cursor-pointer"
                  title={`Delete local hook "${hook.name}"`}
                  aria-label={`Delete local hook ${hook.name}`}
                >
                  <X size={8.5} />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};
