"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Database,
  Layers,
  LogOut,
  RotateCcw,
  Sparkles,
  Zap,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Switch } from "@workspace/ui/components/switch";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { toPascalCase } from "@/lib/utils";
import { ActionFlowEditor } from "../web-page-event-config";
import { useWebPageConnectedContext } from "./hooks/useWebPageConnectedContext";
import type {
  BackendNode,
  BackendNodeData,
  ComponentElementBinding,
  FrontendActionStepDraft,
  FrontendRequestFieldBinding,
  GlobalStoreField,
  PageSection,
  PageStateObject,
  PageUnmountCleanupConfig,
  PageUnmountCleanupFieldTarget,
  SectionComponentBinding,
  StoreActionBinding,
  UIEventItem,
} from "@workspace/canvas";

export interface WebPageUnmountCleanupSectionProps {
  nodeId: string;
  data: BackendNodeData;
  pageConnectedStoreIds: Set<string>;
}

export function WebPageUnmountCleanupSection({
  nodeId,
  data,
  pageConnectedStoreIds,
}: WebPageUnmountCleanupSectionProps) {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const [isExpanded, setIsExpanded] = useState(true);
  const [showAllWorkspaceStores, setShowAllWorkspaceStores] = useState(false);

  const cleanup: PageUnmountCleanupConfig = useMemo(
    () =>
      data?.unmountCleanup || {
        enabled: true,
        resetStoreIds: [],
        resetFields: [],
      },
    [data?.unmountCleanup],
  );

  const isEnabled = cleanup.enabled !== false;
  const resetStoreIds = useMemo(
    () => new Set(cleanup.resetStoreIds || []),
    [cleanup.resetStoreIds],
  );
  const resetFields = cleanup.resetFields || [];

  const allStateStores = useMemo(
    () => nodes.filter((n) => n.type === "state_store"),
    [nodes],
  );

  const referencedStoreIds = useMemo(() => {
    const ids = new Set<string>(pageConnectedStoreIds);
    (cleanup.resetStoreIds || []).forEach((id) => ids.add(id));
    (cleanup.resetFields || []).forEach((rf) => {
      if (rf.storeId) ids.add(rf.storeId);
    });
    return ids;
  }, [pageConnectedStoreIds, cleanup.resetStoreIds, cleanup.resetFields]);

  const visibleStores = useMemo(() => {
    if (showAllWorkspaceStores || referencedStoreIds.size === 0) {
      return allStateStores;
    }
    return allStateStores.filter((st) => referencedStoreIds.has(st.id));
  }, [allStateStores, referencedStoreIds, showAllWorkspaceStores]);

  // Discover local React useState variables across page sections
  const localStateVars = useMemo(() => {
    const vars = new Map<string, { name: string; type: string; sectionName: string }>();
    const sections: PageSection[] = data?.sections || [];
    sections.forEach((sec) => {
      const secLabel = sec.name || "Section";
      (sec.states || []).forEach((st) => {
        if (st.name && !vars.has(st.name)) {
          vars.set(st.name, {
            name: st.name,
            type: st.type || "string",
            sectionName: secLabel,
          });
        }
      });
      (sec.localHooks || []).forEach((h) => {
        if (h.hookType === "useState" && h.name && !vars.has(h.name)) {
          vars.set(h.name, {
            name: h.name,
            type: h.valueType || "string",
            sectionName: secLabel,
          });
        }
      });
      (sec.componentBindings || []).forEach((comp) => {
        if (
          comp.valueStateName &&
          !comp.valueStoreName &&
          comp.valueSourceType !== "store" &&
          !vars.has(comp.valueStateName)
        ) {
          vars.set(comp.valueStateName, {
            name: comp.valueStateName,
            type: comp.propMappings?.inputType || "string",
            sectionName: secLabel,
          });
        }
        (comp.elements || []).forEach((el) => {
          if (
            el.valueStateName &&
            !el.valueStoreName &&
            !comp.valueStoreName &&
            el.valueSourceType !== "store" &&
            !vars.has(el.valueStateName)
          ) {
            vars.set(el.valueStateName, {
              name: el.valueStateName,
              type: el.propMappings?.inputType || "string",
              sectionName: secLabel,
            });
          }
        });
      });
    });
    return Array.from(vars.values());
  }, [data?.sections]);

  const commitCleanup = (next: PageUnmountCleanupConfig) => {
    updateNode(nodeId, {
      data: {
        ...data,
        unmountCleanup: next,
      },
    });
  };

  const handleToggleEnabled = (checked: boolean) => {
    commitCleanup({
      ...cleanup,
      enabled: checked,
    });
  };

  const handleToggleFullStore = (store: BackendNode) => {
    const currentStoreIds = new Set(cleanup.resetStoreIds || []);
    const willResetAll = !currentStoreIds.has(store.id);
    if (willResetAll) {
      currentStoreIds.add(store.id);
    } else {
      currentStoreIds.delete(store.id);
    }

    // Remove redundant per-field entries when switching to full store reset
    const nextFields = willResetAll
      ? resetFields.filter((rf) => rf.storeId !== store.id)
      : resetFields;

    commitCleanup({
      enabled: true,
      resetStoreIds: Array.from(currentStoreIds),
      resetFields: nextFields,
    });
  };

  const handleToggleField = (store: BackendNode, field: GlobalStoreField) => {
    const storeName = store.data?.storeName || store.data?.label || "Store";
    const exists = resetFields.some(
      (rf) =>
        rf.storeId === store.id &&
        ((rf.fieldId && rf.fieldId === field.id) || rf.fieldName === field.name),
    );

    const nextFields: PageUnmountCleanupFieldTarget[] = exists
      ? resetFields.filter(
        (rf) =>
          !(
            rf.storeId === store.id &&
            ((rf.fieldId && rf.fieldId === field.id) ||
              rf.fieldName === field.name)
          ),
      )
      : [
        ...resetFields,
        {
          storeId: store.id,
          storeName,
          fieldId: field.id,
          fieldName: field.name,
        },
      ];

    commitCleanup({
      enabled: true,
      resetStoreIds: cleanup.resetStoreIds || [],
      resetFields: nextFields,
    });
  };

  const handleResetAllPageStores = () => {
    const pageStores = allStateStores.filter((st) => referencedStoreIds.has(st.id));
    const targetStores = pageStores.length > 0 ? pageStores : visibleStores;
    commitCleanup({
      enabled: true,
      resetStoreIds: targetStores.map((s) => s.id),
      resetFields: [],
    });
  };

  const handleClearAll = () => {
    commitCleanup({
      enabled: isEnabled,
      resetStoreIds: [],
      resetFields: [],
    });
  };

  const activeTargetsCount =
    (cleanup.resetStoreIds?.length || 0) + (cleanup.resetFields?.length || 0);

  // Build preview statements matching compiler output
  const previewStatements = useMemo(() => {
    if (!isEnabled) return [];
    const stmts: string[] = [];
    (cleanup.resetStoreIds || []).forEach((sId) => {
      const st = allStateStores.find((n) => n.id === sId);
      const rawName = st?.data?.storeName || st?.data?.label;
      if (rawName) {
        const clean = rawName.replace(/Store$/i, "");
        const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
        stmts.push(`${hookName}.getState().reset();`);
      }
    });
    resetFields.forEach((rf) => {
      if (resetStoreIds.has(rf.storeId)) return;
      const st = allStateStores.find((n) => n.id === rf.storeId);
      const rawName = st?.data?.storeName || st?.data?.label || rf.storeName;
      if (rawName && rf.fieldName) {
        const clean = rawName.replace(/Store$/i, "");
        const hookName = `use${clean.charAt(0).toUpperCase() + clean.slice(1)}Store`;
        stmts.push(`${hookName}.getState().reset${toPascalCase(rf.fieldName)}();`);
      }
    });
    return stmts;
  }, [isEnabled, cleanup.resetStoreIds, resetFields, resetStoreIds, allStateStores]);

  return (
    <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.03] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-rose-500/15 bg-rose-500/[0.04]">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
        >
          {isExpanded ? (
            <ChevronDown size={13} className="text-rose-500 shrink-0" />
          ) : (
            <ChevronRight size={13} className="text-rose-500 shrink-0" />
          )}
          <LogOut size={13} className="text-rose-500 shrink-0" />
          <span className="text-xs font-semibold text-foreground truncate">
            State Cleanup
          </span>
          {activeTargetsCount > 0 && isEnabled ? (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 font-mono border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0"
            >
              {activeTargetsCount} reset on leave
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="text-[9px] px-1.5 py-0 h-4 font-mono text-muted-foreground shrink-0"
            >
              {isEnabled ? "None selected" : "Paused"}
            </Badge>
          )}
        </button>

        <Switch
          checked={isEnabled}
          onCheckedChange={handleToggleEnabled}
          aria-label="Enable unmount state cleanup"
        />
      </div>

      {isExpanded && (
        <div
          className={cn(
            "p-3.5 space-y-3 text-xs",
            !isEnabled && "opacity-60 pointer-events-none",
          )}
        >
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Choose which Zustand stores or individual state variables revert to their default values inside the page{" "}
            <code className="font-mono text-rose-500">useEffect</code> cleanup when the user navigates away.
          </p>

          {/* Quick Action Controls */}
          {allStateStores.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetAllPageStores}
                  className="h-6 px-2 text-[10.5px] gap-1 border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <RotateCcw size={10} />
                  <span>Reset Page Stores</span>
                </Button>
                {activeTargetsCount > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearAll}
                    className="h-6 px-2 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear All
                  </Button>
                )}
              </div>

              {allStateStores.length > visibleStores.length || showAllWorkspaceStores ? (
                <button
                  type="button"
                  onClick={() => setShowAllWorkspaceStores((v) => !v)}
                  className="text-[10px] text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                >
                  {showAllWorkspaceStores
                    ? "Show page stores only"
                    : `Show all stores (${allStateStores.length})`}
                </button>
              ) : null}
            </div>
          )}

          {/* Zustand Stores & Variable Checklists */}
          {visibleStores.length === 0 ? (
            <div className="p-3 rounded-lg border border-dashed border-border/60 bg-background/50 text-[11px] text-muted-foreground text-center">
              No Zustand state stores connected to this page yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleStores.map((store) => {
                const storeName =
                  store.data?.storeName || store.data?.label || "Store";
                const fields: GlobalStoreField[] = store.data?.fields || [];
                const isFullStoreReset = resetStoreIds.has(store.id);

                return (
                  <div
                    key={store.id}
                    className="rounded-lg border border-border/60 bg-background/80 p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Database size={12} className="text-cyan-500 shrink-0" />
                        <span className="font-mono font-semibold text-foreground truncate">
                          {storeName}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          ({fields.length} fields)
                        </span>
                      </div>

                      <label className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground cursor-pointer select-none shrink-0">
                        <Checkbox
                          checked={isFullStoreReset}
                          onCheckedChange={() => handleToggleFullStore(store)}
                        />
                        <span className={cn(isFullStoreReset && "text-rose-500 font-medium")}>
                          Reset entire store
                        </span>
                      </label>
                    </div>

                    {isFullStoreReset ? (
                      <div className="px-2 py-1.5 rounded bg-rose-500/10 border border-rose-500/20 text-[10.5px] font-mono text-rose-600 dark:text-rose-300">
                        Calls <span className="font-semibold">.reset()</span> — all {fields.length} variables revert to initial defaults.
                      </div>
                    ) : fields.length === 0 ? (
                      <div className="text-[10.5px] text-muted-foreground/70 italic px-1">
                        No fields defined in this store.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
                        {fields.map((field) => {
                          const isChecked = resetFields.some(
                            (rf) =>
                              rf.storeId === store.id &&
                              ((rf.fieldId && rf.fieldId === field.id) ||
                                rf.fieldName === field.name),
                          );

                          return (
                            <label
                              key={field.id}
                              className={cn(
                                "flex items-center justify-between gap-2 px-2 py-1.5 rounded-md border text-[11px] cursor-pointer select-none transition-colors",
                                isChecked
                                  ? "bg-rose-500/10 border-rose-500/35 text-foreground"
                                  : "bg-muted/20 border-border/50 text-muted-foreground hover:text-foreground hover:border-border",
                              )}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Checkbox
                                  checked={isChecked}
                                  onCheckedChange={() => handleToggleField(store, field)}
                                />
                                <span className="font-mono font-medium truncate">
                                  {field.name}
                                </span>
                              </div>
                              <span className="text-[9px] font-mono text-muted-foreground/70 shrink-0">
                                {field.type || "string"}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Local Page/Section State Info */}
          {localStateVars.length > 0 && (
            <div className="rounded-lg border border-border/50 bg-muted/20 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-medium text-foreground flex items-center gap-1.5">
                  <Sparkles size={11} className="text-emerald-500" />
                  Page Local State (`useState`)
                </span>
                <Badge
                  variant="outline"
                  className="text-[9px] px-1.5 py-0 h-4 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                >
                  Auto-cleaned on unmount
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1">
                {localStateVars.map((lv) => (
                  <span
                    key={lv.name}
                    title={`Local state in ${lv.sectionName} (${lv.type})`}
                    className="px-1.5 py-0.5 rounded bg-background border border-border/60 font-mono text-[10px] text-muted-foreground"
                  >
                    {lv.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Generated Cleanup Preview */}
          {previewStatements.length > 0 && (
            <div className="rounded-lg border border-border/60 bg-zinc-950/80 dark:bg-black/40 p-2.5 font-mono text-[10px] text-zinc-300 space-y-0.5 overflow-x-auto">
              <div className="text-[9px] uppercase tracking-wider text-zinc-500 mb-1">
                Generated useEffect Cleanup
              </div>
              <div>{"useEffect(() => () => {"}</div>
              {previewStatements.map((stmt, i) => (
                <div key={i} className="pl-3 text-rose-300">
                  {stmt}
                </div>
              ))}
              <div>{"}, []);"}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default WebPageUnmountCleanupSection;

const UNMOUNT_SERVER_NODE_TYPES = new Set([
  "service",
  "gateway",
  "serverless",
  "langgraph",
  "worker",
  "external",
  "auth",
  "identity_provider",
]);

export function WebPageUnmountCleanupConfig({
  nodeId,
}: {
  nodeId: string;
}) {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const edges = useBackendCanvasStore((s) => s.edges);
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const pageNode = nodes.find((n) => n.id === nodeId);
  const data = pageNode?.data;

  const { isProtected } = useWebPageConnectedContext({
    nodeId,
    data,
    allNodes: nodes,
    allEdges: edges,
    allEndpoints: endpoints,
  });

  const serviceNodes = useMemo(
    () => nodes.filter((n) => n.id !== nodeId && UNMOUNT_SERVER_NODE_TYPES.has(n.type)),
    [nodes, nodeId],
  );

  const allStateStores = useMemo(
    () => nodes.filter((n) => n.type === "state_store"),
    [nodes],
  );

  const pageConnectedStoreIds = useMemo(() => {
    const ids = new Set<string>();
    if (!data) return ids;

    edges.forEach((e) => {
      if (e.source === nodeId) {
        const target = nodes.find((n) => n.id === e.target);
        if (target?.type === "state_store") ids.add(target.id);
      }
      if (e.target === nodeId) {
        const source = nodes.find((n) => n.id === e.source);
        if (source?.type === "state_store") ids.add(source.id);
      }
    });

    nodes.forEach((n) => {
      if (n.type === "state_store" && n.data?.targetPageId === nodeId) {
        ids.add(n.id);
      }
    });

    (data.sections || []).forEach((sec: PageSection) => {
      (sec.stateObjects || []).forEach((st: PageStateObject) => {
        if (st.storeId) ids.add(st.storeId);
      });
      (sec.actions || []).forEach((act: UIEventItem) => {
        if (act.storeActionBinding?.storeNodeId) {
          ids.add(act.storeActionBinding.storeNodeId);
        }
        if (Array.isArray(act.storeActionBindings)) {
          act.storeActionBindings.forEach((b: StoreActionBinding) => {
            if (b?.storeNodeId) ids.add(b.storeNodeId);
          });
        }
        if (Array.isArray(act.actionSteps)) {
          act.actionSteps.forEach((step: FrontendActionStepDraft) => {
            if (step?.stateStoreNodeId) ids.add(step.stateStoreNodeId);
            if (
              step?.stateValueSource?.kind === "state_var" &&
              step.stateValueSource.storeNodeId
            ) {
              ids.add(step.stateValueSource.storeNodeId);
            }
            if (Array.isArray(step?.requestBindings)) {
              step.requestBindings.forEach((rb: FrontendRequestFieldBinding) => {
                if (rb?.source?.kind === "state_var" && rb.source.storeNodeId) {
                  ids.add(rb.source.storeNodeId);
                }
              });
            }
          });
        }
      });
      (sec.componentBindings || []).forEach((comp: SectionComponentBinding) => {
        if (comp?.valueStoreName) {
          const matched = allStateStores.find(
            (s) => (s.data?.storeName || s.data?.label) === comp.valueStoreName,
          );
          if (matched) ids.add(matched.id);
        }
        (comp?.elements || []).forEach((el: ComponentElementBinding) => {
          if (el?.valueStoreName) {
            const matched = allStateStores.find(
              (s) => (s.data?.storeName || s.data?.label) === el.valueStoreName,
            );
            if (matched) ids.add(matched.id);
          }
        });
      });
    });

    (data.stateObjects || []).forEach((st: PageStateObject) => {
      if (st.storeId) ids.add(st.storeId);
    });

    return ids;
  }, [edges, nodes, nodeId, data, allStateStores]);

  if (!pageNode || !data) return null;

  const pageCleanup: PageUnmountCleanupConfig = data.unmountCleanup || {
    enabled: true,
    resetStoreIds: [],
    resetFields: [],
    actionSteps: [],
    keepalive: true,
  };
  const pageUnmountSteps = pageCleanup.actionSteps || [];
  const syntheticUnmountItem: UIEventItem = {
    id: `${nodeId}-page-unmount-cleanup`,
    name: "pageUnmountCleanup",
    event: "unmount",
    actionSteps: pageUnmountSteps,
    unmountConfig: {
      scope: "page",
      keepalive: pageCleanup.keepalive !== false,
    },
  };

  const commitPageCleanup = (next: PageUnmountCleanupConfig) => {
    updateNode(nodeId, {
      data: {
        ...data,
        unmountCleanup: next,
      },
    });
  };

  const sectionUnmountActions = (data.sections || []).flatMap((sec) =>
    (sec.actions || [])
      .filter((act) => act.event === "unmount")
      .map((act) => ({ sec, act })),
  );

  return (
    <div className="flex flex-col gap-4 font-sans text-foreground">
      <div className="flex flex-col gap-1 border-b border-border/50 pb-3">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 rounded border border-rose-500/30">
            PAGE UNMOUNT
          </span>
          <span className="text-sm font-semibold font-mono text-foreground truncate">
            {data.label || "/page"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Reset Zustand state or run custom functions, API calls, and storage cleanup when leaving this page.
        </p>
      </div>

      <WebPageUnmountCleanupSection
        nodeId={nodeId}
        data={data}
        pageConnectedStoreIds={pageConnectedStoreIds}
      />

      <div className="border border-rose-500/25 rounded-xl bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border/50 bg-rose-500/5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-rose-500 shrink-0" />
            <span className="text-xs font-semibold text-foreground">
              Unmount Functions &amp; Pipeline Steps
            </span>
          </div>
          <Badge
            variant="secondary"
            className="text-[9px] px-1.5 py-0 font-mono"
          >
            {pageUnmountSteps.length}{" "}
            {pageUnmountSteps.length === 1 ? "step" : "steps"}
          </Badge>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            Runs inside the page <code className="text-rose-400 font-mono">useEffect()</code> cleanup return when navigating away. Add transforms, API calls, browser storage, custom code, or store mutations.
          </p>

          <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border/60 bg-background/60 cursor-pointer">
            <Checkbox
              checked={pageCleanup.keepalive !== false}
              onCheckedChange={(checked) =>
                commitPageCleanup({
                  ...pageCleanup,
                  enabled: pageCleanup.enabled ?? true,
                  keepalive: Boolean(checked),
                })
              }
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-foreground">
                Use fetch keepalive for unmount API calls
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Ensures outgoing API steps finish even during navigation or tab close.
              </p>
            </div>
          </label>

          <ActionFlowEditor
            item={syntheticUnmountItem}
            canvasSteps={[]}
            serviceNodes={serviceNodes}
            allNodes={nodes}
            endpoints={endpoints}
            webPageNodeId={nodeId}
            actionId={syntheticUnmountItem.id}
            isProtected={isProtected}
            onSave={(drafts) =>
              commitPageCleanup({
                ...pageCleanup,
                enabled: pageCleanup.enabled ?? true,
                actionSteps: drafts,
              })
            }
          />
        </div>
      </div>

      {sectionUnmountActions.length > 0 && (
        <div className="border border-border/60 rounded-xl bg-background/40 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <Zap size={12} className="text-rose-500 shrink-0" />
            <span className="text-[11px] font-semibold text-foreground">
              Section Unmount Actions on this Page
            </span>
          </div>
          <div className="space-y-1.5">
            {sectionUnmountActions.map(({ sec, act }) => (
              <button
                key={act.id}
                type="button"
                onClick={() =>
                  setActiveConfigItem({
                    type: "pageEvent",
                    id: act.id,
                    nodeId,
                    sectionId: sec.id,
                  })
                }
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-border/60 bg-background hover:border-rose-500/40 transition-colors text-left cursor-pointer"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-[11px] font-medium text-foreground truncate">
                    {act.name || "unmount"}
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono border-rose-500/30 text-rose-500 shrink-0"
                  >
                    {act.unmountConfig?.scope === "section" ? "section" : "page"}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground truncate">
                    in {sec.name}
                  </span>
                </div>
                <ArrowRight size={12} className="text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
