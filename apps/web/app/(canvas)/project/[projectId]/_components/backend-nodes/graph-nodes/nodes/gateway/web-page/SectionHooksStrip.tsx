"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Handle, Position } from "@xyflow/react";
import { AlertCircle, Anchor, Plus, X } from "lucide-react";
import type {
  BackendNode,
  HookItem,
  HookScope,
  HookType,
  PageSection,
  SectionHookRef,
  WebAppZone,
} from "@workspace/canvas/types";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  REACT_HOOK_CATEGORY_LABELS,
  REACT_HOOK_CATEGORY_ORDER,
  buildCustomTypeMap,
  generateCanvasId,
  getAllowedHookTypesForScope,
  getHookCatalogEntry,
  getHookInitialValueError,
  getHookOutHandle,
  getRecommendedHookTypesForScope,
  getSectionHookInHandle,
  isHookType,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";
import { Button, buttonVariants } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { Separator } from "@workspace/ui/components/separator";
import { cn } from "@workspace/ui/lib/utils";
import { LocalInput } from "../../../common/LocalInput";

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

const SECTION_HOOK_PRESETS: readonly HookType[] = getRecommendedHookTypesForScope("section");

function sanitizeHookName(rawValue: string): string {
  return rawValue
    .trim()
    .replace(/\s+([a-zA-Z0-9_])/g, (_, ch: string) => ch.toUpperCase())
    .replace(/[^a-zA-Z0-9_]/g, "");
}

function getDefaultLocalHookName(hookType: HookType, existingHooks: HookItem[]): string {
  const base =
    hookType === "useState"
      ? "state"
      : hookType === "useMemo"
        ? "memoValue"
        : hookType === "useCallback"
          ? "callback"
          : hookType === "useRef"
            ? "ref"
            : hookType === "useReducer"
              ? "reducer"
              : hookType;
  const used = new Set(existingHooks.map((h) => h.name));
  let idx = existingHooks.length + 1;
  while (used.has(`${base}${idx}`)) {
    idx += 1;
  }
  return `${base}${idx}`;
}

/**
 * Compact per-section Hooks mapping strip inside SectionBlock.
 * Shows section hooks on the card and provides a quick popover to add hooks or toggle shared App/Zone HookNode refs.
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
  const [newHookName, setNewHookName] = useState("");
  const [newHookType, setNewHookType] = useState<HookType>("useState");
  const quickAddInputRef = useRef<HTMLInputElement>(null);

  const groupedSectionHooks = useMemo(() => {
    const entries = getAllowedHookTypesForScope("section");
    return REACT_HOOK_CATEGORY_ORDER.map((category) => ({
      category,
      label: REACT_HOOK_CATEGORY_LABELS[category],
      items: entries.filter((entry) => entry.category === category),
    })).filter((group) => group.items.length > 0);
  }, []);

  useEffect(() => {
    if (!pickerOpen) {
      setNewHookName("");
    }
  }, [pickerOpen]);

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
  const customTypeMap = useMemo(() => buildCustomTypeMap(nodes), [nodes]);

  const accessibleHookNodesWithItems = useMemo(
    () =>
      accessibleHookNodes.filter(
        (hn) => Array.isArray(hn.data?.reactHooks) && hn.data.reactHooks.length > 0,
      ),
    [accessibleHookNodes],
  );

  const isIncluded = (hookNodeId: string, hookId: string) =>
    hookRefs.some((r) => r.hookNodeId === hookNodeId && r.hookId === hookId);

  const handleAddLocalHook = (hookType: HookType = newHookType, explicitName?: string) => {
    const raw = explicitName ?? newHookName;
    const sanitized = sanitizeHookName(raw);
    const hasCustomName = sanitized.length > 0;
    const finalName = hasCustomName
      ? sanitized
      : getDefaultLocalHookName(hookType, localHooks);
    const newId = generateCanvasId("hook");
    const newHook: HookItem = {
      id: newId,
      name: finalName,
      hookType,
    };

    updateSections(
      sections.map((s) =>
        s.id === section.id
          ? { ...s, localHooks: [...localHooks, newHook] }
          : s,
      ),
    );

    if (hasCustomName) {
      setNewHookName("");
    }
    requestAnimationFrame(() => quickAddInputRef.current?.focus());
  };

  const handleDeleteLocalHook = (hookId: string) => {
    updateSections(
      sections.map((s) =>
        s.id === section.id
          ? {
              ...s,
              localHooks: localHooks.filter((h) => h.id !== hookId),
            }
          : s,
      ),
    );
  };

  const handleOpenSectionHooksTab = (selectedHookId?: string) => {
    setPickerOpen(false);
    setActiveConfigItem({
      type: "pageSection",
      id: section.id,
      nodeId,
      initialTab: "hooks",
      ...(selectedHookId ? { selectedHookId } : {}),
    });
  };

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
              title="Add local hook or include shared App/Zone hooks"
              aria-label="Manage section hooks"
            >
              <Plus size={9} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            side="bottom"
            className="w-80 p-0 gap-0 nodrag nowheel"
            onClick={(e) => e.stopPropagation()}
            onInteractOutside={(e) => {
              const target = e.target as HTMLElement | null;
              if (target?.closest('[data-slot="select-content"]')) {
                e.preventDefault();
              }
            }}
          >
            {/* Header */}
            <PopoverHeader className="px-3 py-2.5">
              <PopoverTitle className="text-xs font-semibold">
                Add Hook to {section.name}
              </PopoverTitle>
              <PopoverDescription className="text-[10px]">
                Create a hook for this section or include shared App/Zone hooks.
              </PopoverDescription>
            </PopoverHeader>

            <Separator />

            {/* Quick-Add Form */}
            <div className="p-2.5 space-y-2">
              <div className="flex items-center gap-1.5">
                <Select
                  value={newHookType}
                  onValueChange={(value) => {
                    if (isHookType(value)) {
                      setNewHookType(value);
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Hook type"
                    className="h-7 w-[112px] font-mono text-[10px] shrink-0"
                  >
                    <SelectValue>
                      {getHookCatalogEntry(newHookType).type === "custom"
                        ? "custom"
                        : getHookCatalogEntry(newHookType).label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {groupedSectionHooks.map((group) => (
                      <SelectGroup key={group.category}>
                        <SelectLabel className="text-[10px] uppercase tracking-wider">
                          {group.label}
                        </SelectLabel>
                        {group.items.map((entry) => (
                          <SelectItem
                            key={entry.type}
                            value={entry.type}
                            className="font-mono text-xs"
                          >
                            {entry.type === "custom" ? "custom" : entry.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>

                <LocalInput
                  ref={quickAddInputRef}
                  value={newHookName}
                  debounceMs={0}
                  autoFocus
                  placeholder="Hook name (e.g. email)"
                  aria-label="New hook name"
                  className="h-7 text-xs font-mono flex-1 min-w-0"
                  onChange={(e) => setNewHookName(e.target.value)}
                  onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddLocalHook(newHookType, e.currentTarget.value);
                    }
                  }}
                />

                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => handleAddLocalHook(newHookType)}
                  title={`Add ${newHookType} hook`}
                  aria-label="Add hook"
                >
                  <Plus />
                </Button>
              </div>

              <div className="flex flex-wrap gap-1">
                {SECTION_HOOK_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="xs"
                    variant={newHookType === preset ? "secondary" : "outline"}
                    onClick={() => {
                      setNewHookType(preset);
                      handleAddLocalHook(preset);
                    }}
                    className="font-mono"
                    title={`Quick add ${preset}`}
                  >
                    <Plus />
                    <span>{preset}</span>
                  </Button>
                ))}
              </div>
            </div>

            {/* Shared App / Zone Hook Nodes (only shown when available) */}
            {accessibleHookNodesWithItems.length > 0 && (
              <>
                <Separator />
                <div className="max-h-56 overflow-y-auto p-2 space-y-2">
                  <div className="px-1 text-[10px] font-medium text-muted-foreground">
                    Shared App / Zone Hooks
                  </div>
                  {accessibleHookNodesWithItems.map((hn) => {
                    const scope = getHookNodeScope(hn);
                    const items: HookItem[] = Array.isArray(hn.data?.reactHooks)
                      ? hn.data.reactHooks
                      : [];
                    return (
                      <div key={hn.id} className="space-y-1">
                        <div className="px-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                          <span className="font-medium truncate">
                            {hn.data?.label || (scope === "app" ? "App Hooks" : "Zone Hooks")}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-4 px-1.5 font-mono text-[9px] uppercase shrink-0",
                              scope === "app"
                                ? "border-amber-500/40 text-amber-500 bg-amber-500/10"
                                : "border-sky-500/40 text-sky-400 bg-sky-500/10",
                            )}
                          >
                            {getScopeLabel(hn, nodes)}
                          </Badge>
                        </div>
                        <div className="space-y-0.5">
                          {items.map((hook) => {
                            const checked = isIncluded(hn.id, hook.id);
                            const entry = getHookCatalogEntry(hook.hookType);
                            return (
                              <label
                                key={hook.id}
                                className={cn(
                                  buttonVariants({
                                    variant: checked ? "secondary" : "ghost",
                                    size: "sm",
                                  }),
                                  "w-full justify-between h-7 px-2 font-normal cursor-pointer",
                                )}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => handleToggleHook(hn, hook)}
                                  />
                                  <span className="font-mono text-xs truncate">
                                    {hook.name}
                                  </span>
                                </span>
                                <Badge
                                  variant="outline"
                                  className="h-4 px-1.5 font-mono text-[9px] shrink-0"
                                >
                                  {entry.type === "custom" ? "custom" : entry.label}
                                </Badge>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <Separator />

            {/* Footer */}
            <div className="px-2.5 py-1.5 flex justify-between items-center">
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => handleOpenSectionHooksTab()}
                className="px-0 text-[10px]"
              >
                Open hook editor
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setPickerOpen(false)}
                className="text-[10px] text-muted-foreground"
              >
                Done
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* Chips Body */}
      {totalCount === 0 ? (
        <div className="py-1.5 px-2 flex items-center justify-between rounded bg-muted/10 border border-dashed border-border/50 text-[9px] text-muted-foreground/70 mx-2.5 my-1.5">
          <span>No hooks yet.</span>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer font-medium"
          >
            + Add hook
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
            const hookError = getHookInitialValueError(hook, customTypeMap);
            return (
              <span
                key={hook.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenSectionHooksTab(hook.id);
                }}
                className={cn(
                  "inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9px] cursor-pointer transition-colors",
                  hookError
                    ? "bg-destructive/10 text-destructive border-destructive/40 hover:bg-destructive/20"
                    : "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/25 hover:bg-violet-500/20",
                )}
                title={
                  hookError
                    ? `${hookError} (Click to fix)`
                    : `Section-local ${typeLabel} hook (Click to edit)`
                }
              >
                {hookError && <AlertCircle size={9} className="shrink-0 text-destructive" />}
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
                    handleDeleteLocalHook(hook.id);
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
