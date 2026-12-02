"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  LogOut,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Switch } from "@workspace/ui/components/switch";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { toPascalCase } from "@/lib/utils";
import type {
  BackendNode,
  BackendNodeData,
  GlobalStoreField,
  PageSection,
  PageUnmountCleanupConfig,
  PageUnmountCleanupFieldTarget,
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
            Unmount State Cleanup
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
