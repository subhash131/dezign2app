"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Anchor,
  Database,
  Variable,
  X,
  Zap,
} from "lucide-react";
import {
  findEnclosingSectionId,
  getPrimitiveBindingSchema,
  type GlobalStoreField,
  type PageSection,
  type StudioComponentNode,
  type StudioFrameNode,
  type StudioNode,
  type UIEventItem,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@workspace/ui/components/button";
import { Badge } from "@workspace/ui/components/badge";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { toast } from "sonner";
import type { StudioCatalogDataOption } from "./studioCatalog";

export interface StudioDataAndActionsPanelProps {
  sections: PageSection[];
  selectedNodeId: string | null;
  selectedNode?: StudioNode | null;
  studioRoot: StudioFrameNode;
  isLayoutTarget: boolean;
  initialSubTab?: "data" | "actions";
  onEnsureStateSubscribed?: (opt: StudioCatalogDataOption) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<StudioNode>) => void;
  onOpenComponentInspector?: () => void;
  className?: string;
}

interface StateBindOption {
  key: string;
  label: string;
}

export function StudioDataAndActionsPanel({
  sections,
  selectedNodeId,
  selectedNode,
  studioRoot,
  isLayoutTarget,
  initialSubTab = "data",
  onEnsureStateSubscribed,
  onUpdateNode,
  onOpenComponentInspector,
  className,
}: StudioDataAndActionsPanelProps) {
  const [subTab, setSubTab] = useState<"data" | "actions">(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const selectableSections = useMemo(
    () =>
      isLayoutTarget
        ? sections.filter((s) => !s.name?.toLowerCase().includes("children"))
        : sections,
    [isLayoutTarget, sections],
  );

  const defaultSectionId = useMemo(() => {
    if (selectedNodeId) {
      const matched = findEnclosingSectionId(studioRoot, selectedNodeId);
      if (matched && selectableSections.some((s) => s.id === matched)) {
        return matched;
      }
    }
    return selectableSections[0]?.id || sections[0]?.id || "";
  }, [selectedNodeId, studioRoot, selectableSections, sections]);

  const [selectedSectionId, setSelectedSectionId] = useState<string>(defaultSectionId);

  useEffect(() => {
    if (!selectedSectionId || !sections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(defaultSectionId);
    }
  }, [selectedSectionId, sections, defaultSectionId]);

  const activeSection =
    sections.find((s) => s.id === selectedSectionId) ||
    selectableSections[0] ||
    sections[0];

  const storeNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "state_store")),
  );

  const localStates = activeSection?.states || [];
  const stateObjects = activeSection?.stateObjects || [];
  const localHooks = activeSection?.localHooks || [];
  const hookRefs = activeSection?.hookRefs || [];
  const actions = activeSection?.actions || [];

  const targetComponent: StudioComponentNode | null =
    selectedNode?.nodeType === "component" ? selectedNode : null;
  const targetBindableNode: StudioNode | null =
    selectedNode &&
    selectedNode.id !== studioRoot.id &&
    selectedNode.nodeType !== "children-slot"
      ? selectedNode
      : null;
  const targetSchema = targetComponent
    ? getPrimitiveBindingSchema(targetComponent.componentType)
    : null;

  const hasAnySectionFrames = studioRoot.children.some(
    (c) => c.nodeType === "frame" && Boolean(c.sectionId),
  );
  const selectedNodeSectionId = useMemo(() => {
    if (!selectedNodeId) return null;
    const matched = findEnclosingSectionId(studioRoot, selectedNodeId);
    if (matched) return matched;
    if (!hasAnySectionFrames && sections.length === 1) {
      return sections[0]!.id;
    }
    return null;
  }, [selectedNodeId, studioRoot, hasAnySectionFrames, sections]);

  const selectedNodeSectionName =
    sections.find((s) => s.id === selectedNodeSectionId)?.name || null;

  const isTargetInActiveSection = Boolean(
    activeSection &&
      targetBindableNode &&
      (isLayoutTarget ||
        (!hasAnySectionFrames && sections.length === 1) ||
        selectedNodeSectionId === activeSection.id),
  );

  const bindablePropOptions: StateBindOption[] = useMemo(() => {
    if (!targetBindableNode) return [];
    const opts: StateBindOption[] = [];
    if (targetComponent && targetSchema) {
      for (const prop of targetSchema.props) {
        if (prop.kind === "enum") continue;
        opts.push({
          key: `prop:${prop.key}`,
          label: `${prop.label} (${prop.key})`,
        });
      }
      opts.push({ key: "extra:className", label: "CSS Class (className)" });
    }
    opts.push({ key: "special:visibility", label: "Conditional Visibility (if)" });
    opts.push({ key: "special:repeat", label: "Repeat Loop (.map)" });
    return opts;
  }, [targetBindableNode, targetComponent, targetSchema]);

  const getBoundPropTargetsForVar = (
    stateName: string,
    storeName?: string,
  ): StateBindOption[] => {
    if (!targetBindableNode) return [];
    const items: StateBindOption[] = [];
    if (targetComponent && targetSchema) {
      for (const prop of targetSchema.props) {
        const b = targetComponent.bindings?.[prop.key];
        const matchesBinding =
          b?.kind === "state" &&
          b.stateName === stateName &&
          (!storeName || !b.storeName || b.storeName === storeName);
        const matchesLegacyVal =
          (prop.twoWay || prop.key === "rows" || prop.key === "messages") &&
          targetComponent.valueStateName === stateName &&
          (!storeName ||
            !targetComponent.valueStoreName ||
            targetComponent.valueStoreName === storeName);
        if (matchesBinding || matchesLegacyVal) {
          items.push({ key: `prop:${prop.key}`, label: prop.key });
        }
      }
      const cls = targetComponent.propMappings?.extraProps?.className;
      if (
        cls?.mode === "store_var" &&
        cls.value === stateName &&
        (!storeName || !cls.storeName || cls.storeName === storeName)
      ) {
        items.push({ key: "extra:className", label: "className" });
      }
    }
    if (
      targetBindableNode.visibilityRule &&
      targetBindableNode.visibilityRule.mode !== "always" &&
      targetBindableNode.visibilityRule.stateName === stateName
    ) {
      items.push({ key: "special:visibility", label: "if" });
    }
    if (
      targetBindableNode.repeat?.enabled &&
      targetBindableNode.repeat.arrayStateName === stateName
    ) {
      items.push({ key: "special:repeat", label: ".map" });
    }
    return items;
  };

  const handleBindVarToTargetOption = (
    optionKey: string,
    stateName: string,
    sourceType: "local" | "store",
    storeId?: string,
    storeName?: string,
    storeField?: GlobalStoreField,
  ) => {
    if (!targetBindableNode || !onUpdateNode) return;

    if (sourceType === "store" && storeId && storeName && storeField && onEnsureStateSubscribed) {
      const targetSecObjs =
        sections.find((s) => s.id === (selectedNodeSectionId || activeSection?.id))
          ?.stateObjects || [];
      const alreadySubscribed = targetSecObjs.some(
        (s) =>
          s.fieldId === storeField.id ||
          ((s.storeId === storeId || s.storeNodeId === storeId) &&
            s.name === storeField.name),
      );
      if (!alreadySubscribed) {
        onEnsureStateSubscribed({
          id: `store:${storeId}:${storeField.id || storeField.name}`,
          stateName: storeField.name,
          label: `${storeName}.${storeField.name}`,
          group: "Store Fields",
          sourceType: "store",
          storeId,
          storeName,
          fieldId: storeField.id,
          fieldType: storeField.type,
          defaultValue: storeField.defaultValue,
          alreadySubscribed: false,
        });
      }
    }

    if (optionKey === "special:visibility") {
      onUpdateNode(targetBindableNode.id, {
        visibilityRule: {
          mode: "state_truthy",
          stateName,
          ...(storeName ? { storeName } : {}),
        },
      });
      toast.success(
        `Bound visibility (if: ${stateName}) → ${targetBindableNode.label || targetBindableNode.name}`,
      );
      return;
    }

    if (optionKey === "special:repeat") {
      onUpdateNode(targetBindableNode.id, {
        repeat: {
          enabled: true,
          arrayStateName: stateName,
          itemAlias: targetBindableNode.repeat?.itemAlias || "item",
        },
      });
      toast.success(
        `Bound Repeat (.map ${stateName}) → ${targetBindableNode.label || targetBindableNode.name}`,
      );
      return;
    }

    if (!targetComponent) return;

    if (optionKey === "extra:className") {
      const curExtra = { ...(targetComponent.propMappings?.extraProps || {}) };
      curExtra.className = {
        mode: "store_var",
        value: stateName,
        ...(storeId ? { storeId } : {}),
        ...(storeName ? { storeName } : {}),
        valueType: "string",
      };
      onUpdateNode(targetComponent.id, {
        propMappings: {
          ...(targetComponent.propMappings || {}),
          extraProps: curExtra,
        },
      });
      toast.success(
        `Bound ${storeName ? `${storeName}.${stateName}` : stateName} → ${targetComponent.label || targetComponent.name}.className`,
      );
      return;
    }

    if (optionKey.startsWith("prop:")) {
      const propKey = optionKey.slice("prop:".length);
      const desc = targetSchema?.props.find((p) => p.key === propKey);
      const nextBindings = {
        ...(targetComponent.bindings || {}),
        [propKey]: {
          kind: "state" as const,
          stateName,
          sourceType,
          ...(storeName ? { storeName } : {}),
        },
      };
      const patch: Partial<StudioComponentNode> = {
        bindings: nextBindings,
      };
      if (desc?.twoWay || propKey === "rows" || propKey === "messages") {
        patch.valueStateName = stateName;
        patch.valueSourceType = sourceType;
        patch.valueStoreName = storeName;
      } else if (propKey === "disabled") {
        patch.disabledStateName = stateName;
        patch.disabledStoreName = storeName;
      } else if (propKey === "loading") {
        patch.loadingStateName = stateName;
        patch.loadingStoreName = storeName;
      } else if (propKey === "label") {
        patch.propMappings = {
          ...(targetComponent.propMappings || {}),
          labelBinding: stateName,
          labelMode: "store_var",
          labelStoreName: storeName,
        };
      }
      onUpdateNode(targetComponent.id, patch);
      toast.success(
        `Bound ${storeName ? `${storeName}.${stateName}` : stateName} → ${targetComponent.label || targetComponent.name}.${propKey}`,
      );
    }
  };

  const handleUnbindVarFromTargetOption = (optionKey: string) => {
    if (!targetBindableNode || !onUpdateNode) return;

    if (optionKey === "special:visibility") {
      onUpdateNode(targetBindableNode.id, {
        visibilityRule: { mode: "always" },
      });
      toast.success("Removed conditional visibility binding");
      return;
    }

    if (optionKey === "special:repeat") {
      onUpdateNode(targetBindableNode.id, {
        repeat: undefined,
      });
      toast.success("Removed Repeat (.map) binding");
      return;
    }

    if (!targetComponent) return;

    if (optionKey === "extra:className") {
      const curExtra = { ...(targetComponent.propMappings?.extraProps || {}) };
      delete curExtra.className;
      onUpdateNode(targetComponent.id, {
        propMappings: {
          ...(targetComponent.propMappings || {}),
          extraProps: curExtra,
        },
      });
      toast.success("Removed className binding");
      return;
    }

    if (optionKey.startsWith("prop:")) {
      const propKey = optionKey.slice("prop:".length);
      const desc = targetSchema?.props.find((p) => p.key === propKey);
      const nextBindings = { ...(targetComponent.bindings || {}) };
      delete nextBindings[propKey];

      const patch: Partial<StudioComponentNode> = {
        bindings: nextBindings,
      };
      if (desc?.twoWay || propKey === "rows" || propKey === "messages") {
        patch.valueStateName = undefined;
        patch.valueSourceType = undefined;
        patch.valueStoreName = undefined;
      } else if (propKey === "disabled") {
        patch.disabledStateName = undefined;
        patch.disabledStoreName = undefined;
      } else if (propKey === "loading") {
        patch.loadingStateName = undefined;
        patch.loadingStoreName = undefined;
      } else if (
        propKey === "label" &&
        targetComponent.propMappings?.labelMode === "store_var"
      ) {
        patch.propMappings = {
          ...(targetComponent.propMappings || {}),
          labelBinding: undefined,
          labelMode: undefined,
          labelStoreId: undefined,
          labelStoreName: undefined,
        };
      }
      onUpdateNode(targetComponent.id, patch);
      toast.success(`Removed ${propKey} binding`);
    }
  };

  const renderBoundPropBadges = (boundProps: StateBindOption[]) => {
    if (boundProps.length === 0) return null;
    return (
      <div className="flex flex-wrap gap-1">
        {boundProps.map((p) => (
          <Badge
            key={p.key}
            variant="outline"
            className="text-[9px] font-mono pl-1.5 pr-0.5 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10 inline-flex items-center gap-0.5"
          >
            <span>→ {p.label}</span>
            <button
              type="button"
              onClick={() => handleUnbindVarFromTargetOption(p.key)}
              aria-label={`Remove ${p.label} binding`}
              title={`Remove ${p.label} binding`}
              className="p-0.5 rounded-full hover:bg-destructive/20 hover:text-destructive cursor-pointer transition-colors"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </Badge>
        ))}
      </div>
    );
  };

  const renderStatePropPicker = (params: {
    stateName: string;
    sourceType: "local" | "store";
    storeId?: string;
    storeName?: string;
    storeField?: GlobalStoreField;
    disabled?: boolean;
    disabledReason?: string;
  }) => {
    if (!targetBindableNode || !onUpdateNode || bindablePropOptions.length === 0) {
      return null;
    }
    return (
      <Select
        value=""
        disabled={params.disabled}
        onValueChange={(optKey) => {
          if (!optKey) return;
          handleBindVarToTargetOption(
            optKey,
            params.stateName,
            params.sourceType,
            params.storeId,
            params.storeName,
            params.storeField,
          );
        }}
      >
        <SelectTrigger
          className="h-5 px-1.5 text-[10px] w-auto max-w-[108px] bg-background"
          title={
            params.disabled
              ? params.disabledReason
              : `Map ${params.stateName} to a prop on ${targetBindableNode.label || targetBindableNode.name}`
          }
          aria-label={`Map ${params.stateName} to prop`}
        >
          <SelectValue placeholder="Map prop..." />
        </SelectTrigger>
        <SelectContent>
          {bindablePropOptions.map((opt) => (
            <SelectItem key={opt.key} value={opt.key} className="text-xs">
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  };

  const resolveEventForAction = (act: UIEventItem): string | null => {
    if (!targetSchema || targetSchema.events.length === 0) return null;
    const matched = targetSchema.events.find((e) => e.event === act.event);
    return matched ? matched.event : null;
  };

  const isActionBoundToTarget = (act: UIEventItem): boolean => {
    if (!targetComponent) return false;
    const evName = resolveEventForAction(act);
    if (!evName) return false;
    const bound = targetComponent.eventBindings?.[evName];
    if (bound?.targetKind === "action" && bound.actionId === act.id) return true;
    return (
      targetComponent.actionId === act.id &&
      (targetComponent.triggerEvent || "click") === evName
    );
  };

  const handleBindActionToTarget = (act: UIEventItem) => {
    if (!targetComponent || !onUpdateNode || !isTargetInActiveSection) return;
    const evName = resolveEventForAction(act);
    if (!evName) return;
    const nextEventBindings = {
      ...(targetComponent.eventBindings || {}),
      [evName]: {
        event: evName,
        targetKind: "action" as const,
        actionId: act.id,
        actionName: act.name,
      },
    };
    const patch: Partial<StudioComponentNode> = {
      eventBindings: nextEventBindings,
    };
    if (evName === "click" || evName === "submit" || evName === "change") {
      patch.actionId = act.id;
      patch.actionName = act.name;
      patch.triggerEvent = evName;
    }
    onUpdateNode(targetComponent.id, patch);
    toast.success(
      `Bound ${act.name || act.event} → ${targetComponent.label || targetComponent.name} (${evName})`,
    );
  };

  const handleUnbindActionFromTarget = (act: UIEventItem) => {
    if (!targetComponent || !onUpdateNode) return;
    const evName = resolveEventForAction(act);
    const nextEventBindings = { ...(targetComponent.eventBindings || {}) };
    if (evName && nextEventBindings[evName]?.actionId === act.id) {
      delete nextEventBindings[evName];
    } else {
      for (const [k, eb] of Object.entries(nextEventBindings)) {
        if (eb.targetKind === "action" && eb.actionId === act.id) {
          delete nextEventBindings[k];
        }
      }
    }
    const patch: Partial<StudioComponentNode> = {
      eventBindings: nextEventBindings,
    };
    if (targetComponent.actionId === act.id) {
      patch.actionId = undefined;
      patch.actionName = undefined;
    }
    onUpdateNode(targetComponent.id, patch);
    toast.success(`Unbound ${act.name || act.event}`);
  };

  return (
    <aside
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 overflow-hidden select-none",
        className,
      )}
    >
      {/* Section Browser Header (Read-only — sections are configured on WebPageNode) */}
      <div className="p-2.5 border-b border-sidebar-border space-y-2 shrink-0">
        {sections.length > 0 && activeSection ? (
          <Select value={activeSection.id} onValueChange={setSelectedSectionId}>
            <SelectTrigger className="h-7 text-xs bg-background w-full">
              <SelectValue placeholder="Select section" />
            </SelectTrigger>
            <SelectContent>
              {(selectableSections.length > 0 ? selectableSections : sections).map(
                (sec) => (
                  <SelectItem key={sec.id} value={sec.id} className="text-xs">
                    {sec.name || "Section"}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        ) : (
          <div className="px-2 py-1.5 rounded border border-dashed border-border/60 text-[11px] text-muted-foreground text-center">
            No sections defined on WebPageNode.
          </div>
        )}

        {/* Selected UI Component Target Banner */}
        {targetBindableNode && (
          <div
            className={cn(
              "flex items-center justify-between gap-2 px-2 py-1 rounded border text-[10px]",
              isTargetInActiveSection
                ? "border-violet-500/30 bg-violet-500/10"
                : "border-amber-500/40 bg-amber-500/10",
            )}
          >
            <span className="truncate text-foreground/90">
              Target:{" "}
              <strong className="font-mono text-violet-600 dark:text-violet-300">
                {targetBindableNode.label ||
                  targetBindableNode.name ||
                  (targetBindableNode.nodeType === "component"
                    ? targetBindableNode.componentType
                    : "Frame")}
              </strong>
              {!isTargetInActiveSection && selectedNodeSectionName && (
                <span className="text-amber-600 dark:text-amber-400">
                  {" "}
                  (in {selectedNodeSectionName})
                </span>
              )}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {!isTargetInActiveSection && selectedNodeSectionId && (
                <button
                  type="button"
                  onClick={() => setSelectedSectionId(selectedNodeSectionId)}
                  className="text-[10px] font-medium text-amber-600 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  Switch
                </button>
              )}
              {onOpenComponentInspector && (
                <button
                  type="button"
                  onClick={onOpenComponentInspector}
                  className="text-[10px] font-medium text-violet-600 dark:text-violet-300 hover:underline cursor-pointer"
                >
                  Inspector
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sub-tab Switcher: Data | Actions */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-muted/50 border border-border/60">
          <button
            type="button"
            onClick={() => setSubTab("data")}
            className={cn(
              "py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
              subTab === "data"
                ? "bg-background text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Database className="w-3 h-3 text-cyan-500" />
            <span>Data ({localStates.length + stateObjects.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("actions")}
            className={cn(
              "py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
              subTab === "actions"
                ? "bg-background text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Zap className="w-3 h-3 text-amber-500" />
            <span>Actions ({actions.length})</span>
          </button>
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        {subTab === "data" ? (
          <div className="p-3 pb-10 space-y-4">
            {/* 1. Local Section State (`useState`) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Variable className="w-3 h-3 text-purple-500" />
                  Local State (useState)
                </span>
                <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                  {localStates.length}
                </Badge>
              </div>

              {localStates.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-2 rounded border border-dashed border-border/50 text-center">
                  No local variables defined in this section.
                </div>
              ) : (
                <div className="space-y-1">
                  {localStates.map((st) => (
                    <div
                      key={st.id}
                      className="flex flex-col gap-1 px-2 py-1.5 rounded-md border border-border/60 bg-background/60 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-mono font-medium truncate">{st.name}</span>
                          <Badge variant="secondary" className="text-[9px] font-mono px-1 py-0">
                            {st.type}
                          </Badge>
                        </div>
                        {renderStatePropPicker({
                          stateName: st.name,
                          sourceType: "local",
                          disabled: !isTargetInActiveSection,
                          disabledReason:
                            "Section-local state can only map to components inside this section",
                        })}
                      </div>
                      {renderBoundPropBadges(getBoundPropTargetsForVar(st.name))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. Section Hooks & Hook Refs */}
            <div className="space-y-1.5 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Anchor className="w-3 h-3 text-violet-500" />
                  Hooks ({localHooks.length + hookRefs.length})
                </span>
              </div>
              {localHooks.length + hookRefs.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-2 rounded border border-dashed border-border/50 text-center">
                  No hooks defined in this section.
                </div>
              ) : (
                <div className="space-y-1">
                  {localHooks.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-col gap-1 px-2 py-1.5 rounded border border-border/60 bg-background/60 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-mono truncate">{h.name}</span>
                          <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                            {h.hookType}
                          </Badge>
                        </div>
                        {renderStatePropPicker({
                          stateName: h.name,
                          sourceType: "local",
                          disabled: !isTargetInActiveSection,
                          disabledReason:
                            "Section hooks can only map to components inside this section",
                        })}
                      </div>
                      {renderBoundPropBadges(getBoundPropTargetsForVar(h.name))}
                    </div>
                  ))}
                  {hookRefs.map((hr) => {
                    const varName = hr.hookName || hr.hookId;
                    return (
                      <div
                        key={`${hr.hookNodeId}:${hr.hookId}`}
                        className="flex flex-col gap-1 px-2 py-1.5 rounded border border-sky-500/30 bg-sky-500/5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono truncate">{varName}</span>
                            <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                              {hr.hookScope || "zone"}
                            </Badge>
                          </div>
                          {varName &&
                            renderStatePropPicker({
                              stateName: varName,
                              sourceType: "local",
                              disabled: !isTargetInActiveSection,
                              disabledReason:
                                "Section hook references can only map to components inside this section",
                            })}
                        </div>
                        {varName && renderBoundPropBadges(getBoundPropTargetsForVar(varName))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Subscribed Section State Objects & Global Zustand Stores */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Database className="w-3 h-3 text-cyan-500" />
                  Zustand Stores
                </span>
                <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                  {storeNodes.length}
                </Badge>
              </div>

              {stateObjects.length > 0 && (
                <div className="space-y-1">
                  {stateObjects.map((obj) => {
                    const isHookObj = obj.sourceType === "hook" || Boolean(obj.hookId);
                    const boundProps = getBoundPropTargetsForVar(
                      obj.name,
                      isHookObj ? undefined : obj.storeName,
                    );
                    const disallowCrossSection = isHookObj && !isTargetInActiveSection;
                    return (
                      <div
                        key={obj.id}
                        className="flex flex-col gap-1 px-2 py-1.5 rounded-md border border-cyan-500/30 bg-cyan-500/5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono font-medium truncate">
                              {obj.storeName ? `${obj.storeName}.${obj.name}` : obj.name}
                            </span>
                            <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                              {obj.type}
                            </Badge>
                          </div>
                          {renderStatePropPicker({
                            stateName: obj.name,
                            sourceType: isHookObj || !obj.storeName ? "local" : "store",
                            storeId: obj.storeId || obj.storeNodeId,
                            storeName: isHookObj ? undefined : obj.storeName,
                            disabled: disallowCrossSection,
                            disabledReason:
                              "Section hook states can only map to components inside this section",
                          })}
                        </div>
                        {renderBoundPropBadges(boundProps)}
                      </div>
                    );
                  })}
                </div>
              )}

              {storeNodes.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-2 rounded border border-dashed border-border/50 text-center">
                  No Zustand State Stores on canvas.
                </div>
              ) : (
                <div className="space-y-2">
                  {storeNodes.map((store) => {
                    const storeName = String(
                      store.data?.storeName || store.data?.label || "Store",
                    );
                    const fields: GlobalStoreField[] = Array.isArray(store.data?.fields)
                      ? (store.data.fields as GlobalStoreField[])
                      : [];
                    if (fields.length === 0) return null;
                    return (
                      <div
                        key={store.id}
                        className="rounded-md border border-border/60 bg-background/40 p-2 space-y-1.5"
                      >
                        <div className="text-[10px] font-semibold text-foreground/90 flex items-center justify-between">
                          <span className="truncate">{storeName}</span>
                          <span className="text-[9px] font-mono text-muted-foreground">
                            {fields.length} fields
                          </span>
                        </div>
                        <div className="space-y-1">
                          {fields.map((field) => {
                            const boundProps = getBoundPropTargetsForVar(
                              field.name,
                              storeName,
                            );
                            return (
                              <div
                                key={field.id}
                                className="flex flex-col gap-1 px-2 py-1 rounded text-[11px] border bg-background/60 border-border/50 text-foreground"
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-mono truncate">{field.name}</span>
                                    <span className="text-[9px] font-mono text-muted-foreground shrink-0">
                                      {field.type}
                                    </span>
                                  </div>
                                  {renderStatePropPicker({
                                    stateName: field.name,
                                    sourceType: "store",
                                    storeId: store.id,
                                    storeName,
                                    storeField: field,
                                  })}
                                </div>
                                {renderBoundPropBadges(boundProps)}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 pb-10 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Available Actions ({actions.length})
            </div>
            {actions.length === 0 ? (
              <div className="text-[11px] text-muted-foreground/80 px-2 py-3 rounded border border-dashed border-border/50 text-center">
                No actions defined in this section on WebPageNode.
              </div>
            ) : (
              <div className="space-y-1.5">
                {actions.map((act) => {
                  const stepCount = act.actionSteps?.length || 0;
                  const linkedStoreCount =
                    (act.storeActionBindings?.length || 0) +
                    (act.storeActionBinding && !act.storeActionBindings?.length ? 1 : 0);
                  const targetEv = resolveEventForAction(act);
                  const bound = isActionBoundToTarget(act);
                  return (
                    <div
                      key={act.id}
                      className="rounded-md border border-border/60 bg-background/60 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <Zap className="w-3 h-3 text-amber-500 shrink-0" />
                          <span className="text-xs font-mono font-semibold truncate">
                            {act.name || act.event || "action"}
                          </span>
                        </div>
                        <Badge
                          variant="outline"
                          className="text-[9px] font-mono px-1 py-0 shrink-0"
                        >
                          {act.event || "click"}
                        </Badge>
                      </div>

                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] text-muted-foreground font-mono truncate">
                          {stepCount > 0
                            ? `${stepCount} ${stepCount === 1 ? "step" : "steps"}`
                            : linkedStoreCount > 0
                              ? `${linkedStoreCount} store update`
                              : act.url
                                ? act.url
                                : "Configured on WebPageNode"}
                        </span>
                        {targetComponent && onUpdateNode && (
                          <Button
                            type="button"
                            size="sm"
                            variant={bound ? "default" : "secondary"}
                            className="h-6 px-2 text-[10px] gap-1 shrink-0"
                            disabled={!isTargetInActiveSection || !targetEv}
                            onClick={() =>
                              bound
                                ? handleUnbindActionFromTarget(act)
                                : handleBindActionToTarget(act)
                            }
                            title={
                              !isTargetInActiveSection
                                ? "Actions can only be bound to components inside the same section"
                                : !targetEv
                                  ? `<${targetComponent.componentType}> does not support '${act.event || "click"}' events`
                                  : bound
                                    ? `Click to unbind ${act.name || act.event} from ${targetComponent.label || targetComponent.name}`
                                    : `Bind ${act.name || act.event} to ${targetComponent.label || targetComponent.name} (${targetEv})`
                            }
                          >
                            {bound ? (
                              <>
                                <span>Bound</span>
                                <X className="w-2.5 h-2.5" />
                              </>
                            ) : targetEv ? (
                              `Bind (${targetEv})`
                            ) : (
                              "N/A"
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </ScrollArea>
    </aside>
  );
}
