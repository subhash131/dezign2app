"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Anchor,
  Check,
  Database,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Variable,
  Zap,
} from "lucide-react";
import {
  findEnclosingSectionId,
  getPrimitiveBindingSchema,
  type GlobalStoreField,
  type PageSection,
  type PageStateObject,
  type SectionStateVariable,
  type StateVariableType,
  type StudioComponentNode,
  type StudioFrameNode,
  type StudioNode,
  type UIEventItem,
} from "@workspace/canvas";
import { toast } from "sonner";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Badge } from "@workspace/ui/components/badge";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import { SectionStateTab } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-section-config/SectionStateTab";
import { SectionLocalHooksSection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-section-config/SectionLocalHooksSection";

export interface StudioDataAndActionsPanelProps {
  nodeId: string;
  sections: PageSection[];
  selectedNodeId: string | null;
  selectedNode?: StudioNode | null;
  studioRoot: StudioFrameNode;
  isLayoutTarget: boolean;
  initialSubTab?: "data" | "actions";
  onUpdateSections: (nextSections: PageSection[]) => void;
  onUpdateNode?: (nodeId: string, patch: Partial<StudioNode>) => void;
  onEditActionFlow: (actionId: string) => void;
  onOpenGenerateFromEndpoint: (sectionId: string) => void;
  onOpenComponentInspector?: () => void;
  className?: string;
}

const LOCAL_STATE_TYPES: Array<StateVariableType> = [
  "string",
  "number",
  "boolean",
  "array",
  "object",
];

function parseDefaultValueForType(
  raw: string,
  type: StateVariableType,
): SectionStateVariable["defaultValue"] {
  const trimmed = raw.trim();
  if (type === "number") {
    const num = Number(trimmed);
    return Number.isFinite(num) && trimmed !== "" ? num : 0;
  }
  if (type === "boolean") {
    return trimmed === "true";
  }
  if (type === "array") {
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  if (type === "object") {
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return raw;
}

interface StateBindOption {
  key: string;
  label: string;
}

export function StudioDataAndActionsPanel({
  nodeId,
  sections,
  selectedNodeId,
  selectedNode,
  studioRoot,
  isLayoutTarget,
  initialSubTab = "data",
  onUpdateSections,
  onUpdateNode,
  onEditActionFlow,
  onOpenGenerateFromEndpoint,
  onOpenComponentInspector,
  className,
}: StudioDataAndActionsPanelProps) {
  const [subTab, setSubTab] = useState<"data" | "actions">(initialSubTab);
  const [storesModalOpen, setStoresModalOpen] = useState(false);
  const [hooksModalOpen, setHooksModalOpen] = useState(false);

  // Local state inline creation fields
  const [newStateName, setNewStateName] = useState("");
  const [newStateType, setNewStateType] = useState<StateVariableType>("string");
  const [newStateDefault, setNewStateDefault] = useState("");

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
    if (
      !selectedSectionId ||
      !sections.some((s) => s.id === selectedSectionId)
    ) {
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
  const edges = useBackendCanvasStore((s) => s.edges);
  const deleteEdge = useBackendCanvasStore((s) => s.deleteEdge);

  const ensureSectionExists = (): PageSection => {
    if (activeSection) return activeSection;
    const created: PageSection = {
      id: `sec-${Date.now()}`,
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      states: [],
      stateObjects: [],
      componentBindings: [],
    };
    onUpdateSections([...sections, created]);
    setSelectedSectionId(created.id);
    return created;
  };

  const handleCreateSection = () => {
    const newSec: PageSection = {
      id: `sec-${Date.now()}`,
      name: `Section ${sections.length + 1}`,
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      states: [],
      stateObjects: [],
      componentBindings: [],
    };
    onUpdateSections([...sections, newSec]);
    setSelectedSectionId(newSec.id);
  };

  const handleUpdateActiveSection = (changes: Partial<PageSection>) => {
    if (!activeSection) return;
    onUpdateSections(
      sections.map((s) =>
        s.id === activeSection.id ? { ...s, ...changes } : s,
      ),
    );
  };

  // --- Local States (`section.states`) ---
  const handleAddLocalState = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newStateName.trim().replace(/[^a-zA-Z0-9_$]/g, "");
    if (!cleanName) return;

    const target = ensureSectionExists();
    const existing = target.states || [];
    if (existing.some((s) => s.name === cleanName)) return;

    const nextStates: SectionStateVariable[] = [
      ...existing,
      {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        type: newStateType,
        defaultValue: parseDefaultValueForType(newStateDefault, newStateType),
      },
    ];
    const nextSections = (activeSection ? sections : [...sections, target]).map((s) =>
      s.id === target.id ? { ...s, states: nextStates } : s,
    );
    onUpdateSections(nextSections);
    setNewStateName("");
    setNewStateDefault("");
  };

  const handleDeleteLocalState = (stateId: string) => {
    if (!activeSection) return;
    handleUpdateActiveSection({
      states: (activeSection.states || []).filter((s) => s.id !== stateId),
    });
  };

  // --- Store Subscriptions (`section.stateObjects`) ---
  const handleToggleStoreField = (
    storeId: string,
    storeName: string,
    field: GlobalStoreField,
  ) => {
    const target = ensureSectionExists();
    const current = target.stateObjects || [];
    const exists = current.some(
      (s) =>
        s.fieldId === field.id ||
        ((s.storeId === storeId || s.storeNodeId === storeId) &&
          s.name === field.name),
    );

    const nextObjs: PageStateObject[] = exists
      ? current.filter(
          (s) =>
            !(
              s.fieldId === field.id ||
              ((s.storeId === storeId || s.storeNodeId === storeId) &&
                s.name === field.name)
            ),
        )
      : [
          ...current,
          {
            id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: field.name,
            type: field.type,
            defaultValue: field.defaultValue,
            sourceType: "store",
            storeId,
            storeNodeId: storeId,
            storeName,
            fieldId: field.id,
          },
        ];

    const nextSections = (activeSection ? sections : [...sections, target]).map((s) =>
      s.id === target.id ? { ...s, stateObjects: nextObjs } : s,
    );
    onUpdateSections(nextSections);
  };

  const handleRemoveStateObject = (stateObjId: string) => {
    if (!activeSection) return;
    const targetHandle = `section-state-in-${activeSection.id}-${stateObjId}`;
    edges
      .filter((e) => e.target === nodeId && e.targetHandle === targetHandle)
      .forEach((e) => deleteEdge(e.id));

    handleUpdateActiveSection({
      stateObjects: (activeSection.stateObjects || []).filter((s) => s.id !== stateObjId),
    });
  };

  // --- Actions (`section.actions`) ---
  const handleAddAction = (name: string, event: string, openFlow = true) => {
    const target = ensureSectionExists();
    const existing = target.actions || [];
    const newId = `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newAction: UIEventItem = {
      id: newId,
      name: name || `action_${existing.length + 1}`,
      event: event || "click",
    };
    const nextSections = (activeSection ? sections : [...sections, target]).map((s) =>
      s.id === target.id ? { ...s, actions: [...existing, newAction] } : s,
    );
    onUpdateSections(nextSections);
    if (openFlow) {
      onEditActionFlow(newId);
    }
  };

  const handleDeleteAction = (actionId: string) => {
    if (!activeSection) return;
    edges
      .filter(
        (e) =>
          (e.source === nodeId && e.sourceHandle === `events-${actionId}`) ||
          (e.target === nodeId &&
            e.targetHandle?.endsWith(`-${actionId}`)),
      )
      .forEach((e) => deleteEdge(e.id));

    handleUpdateActiveSection({
      actions: (activeSection.actions || []).filter((a) => a.id !== actionId),
    });
  };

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

  const getBoundPropLabelsForVar = (
    stateName: string,
    storeName?: string,
  ): string[] => {
    if (!targetBindableNode) return [];
    const labels: string[] = [];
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
          labels.push(prop.key);
        }
      }
      const cls = targetComponent.propMappings?.extraProps?.className;
      if (
        cls?.mode === "store_var" &&
        cls.value === stateName &&
        (!storeName || !cls.storeName || cls.storeName === storeName)
      ) {
        labels.push("className");
      }
    }
    if (
      targetBindableNode.visibilityRule &&
      targetBindableNode.visibilityRule.mode !== "always" &&
      targetBindableNode.visibilityRule.stateName === stateName
    ) {
      labels.push("if");
    }
    if (
      targetBindableNode.repeat?.enabled &&
      targetBindableNode.repeat.arrayStateName === stateName
    ) {
      labels.push(".map");
    }
    return labels;
  };

  const ensureStoreFieldSubscribedToSection = (
    targetSecId: string,
    storeId: string,
    storeName: string,
    field: GlobalStoreField,
  ) => {
    const targetSec = sections.find((s) => s.id === targetSecId);
    if (!targetSec) return;
    const current = targetSec.stateObjects || [];
    const exists = current.some(
      (s) =>
        s.fieldId === field.id ||
        ((s.storeId === storeId || s.storeNodeId === storeId) &&
          s.name === field.name),
    );
    if (exists) return;
    const nextObjs: PageStateObject[] = [
      ...current,
      {
        id: `state-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: field.name,
        type: field.type,
        defaultValue: field.defaultValue,
        sourceType: "store",
        storeId,
        storeNodeId: storeId,
        storeName,
        fieldId: field.id,
      },
    ];
    onUpdateSections(
      sections.map((s) =>
        s.id === targetSecId ? { ...s, stateObjects: nextObjs } : s,
      ),
    );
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

    // Auto-subscribe Zustand store field into the target component's section when needed
    if (sourceType === "store" && storeId && storeName && storeField) {
      const subSecId = selectedNodeSectionId || activeSection?.id;
      if (subSecId) {
        ensureStoreFieldSubscribedToSection(subSecId, storeId, storeName, storeField);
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
      if (
        desc?.twoWay ||
        propKey === "rows" ||
        propKey === "messages"
      ) {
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
    return targetComponent.actionId === act.id && (targetComponent.triggerEvent || "click") === evName;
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

  return (
    <aside
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 overflow-hidden select-none",
        className,
      )}
    >
      {/* Section Picker + Endpoint Form Generator */}
      <div className="p-2.5 border-b border-sidebar-border space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          {sections.length > 0 && activeSection ? (
            <Select
              value={activeSection.id}
              onValueChange={setSelectedSectionId}
            >
              <SelectTrigger className="h-7 text-xs bg-background flex-1">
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs flex-1 gap-1"
              onClick={handleCreateSection}
            >
              <Plus className="w-3 h-3" />
              Create Section
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-[11px] gap-1 shrink-0 border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20"
            onClick={() => {
              const target = ensureSectionExists();
              onOpenGenerateFromEndpoint(target.id);
            }}
            title="Auto-generate form, store fields, and submit action from an API endpoint"
          >
            <Sparkles className="w-3 h-3" />
            <span>From Endpoint</span>
          </Button>
        </div>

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
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Variable className="w-3 h-3 text-purple-500" />
                  Local State (useState)
                </span>
                <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                  {localStates.length}
                </Badge>
              </div>

              <form onSubmit={handleAddLocalState} className="space-y-1.5 rounded-md border border-border/60 bg-background/40 p-2">
                <div className="grid grid-cols-[1fr_82px] gap-1">
                  <Input
                    value={newStateName}
                    onChange={(e) => setNewStateName(e.target.value)}
                    placeholder="stateName"
                    aria-label="New local state name"
                    className="h-7 text-xs font-mono bg-background"
                  />
                  <Select
                    value={newStateType}
                    onValueChange={(v) => setNewStateType(v as StateVariableType)}
                  >
                    <SelectTrigger className="h-7 text-[11px] bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LOCAL_STATE_TYPES.map((t) => (
                        <SelectItem key={t} value={t} className="text-xs font-mono">
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-1">
                  <Input
                    value={newStateDefault}
                    onChange={(e) => setNewStateDefault(e.target.value)}
                    placeholder="Default value (optional)"
                    aria-label="New local state default value"
                    className="h-7 text-xs font-mono bg-background flex-1"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="secondary"
                    className="h-7 px-2 text-[11px] gap-1 shrink-0"
                    disabled={!newStateName.trim()}
                  >
                    <Plus className="w-3 h-3" />
                    Add
                  </Button>
                </div>
              </form>

              {localStates.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-2 rounded border border-dashed border-border/50 text-center">
                  No local variables yet.
                </div>
              ) : (
                <div className="space-y-1">
                  {localStates.map((st) => {
                    const boundProps = getBoundPropLabelsForVar(st.name);
                    return (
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
                          <div className="flex items-center gap-1 shrink-0">
                            {renderStatePropPicker({
                              stateName: st.name,
                              sourceType: "local",
                              disabled: !isTargetInActiveSection,
                              disabledReason:
                                "Section-local state can only map to components inside this section",
                            })}
                            <button
                              type="button"
                              onClick={() => handleDeleteLocalState(st.id)}
                              className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                              title={`Delete ${st.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {boundProps.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {boundProps.map((p) => (
                              <Badge
                                key={p}
                                variant="outline"
                                className="text-[9px] font-mono px-1 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10"
                              >
                                → {p}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Zustand Store Subscriptions */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Database className="w-3 h-3 text-cyan-500" />
                  Store Subscriptions
                </span>
                <button
                  type="button"
                  onClick={() => {
                    ensureSectionExists();
                    setStoresModalOpen(true);
                  }}
                  className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>Stores &amp; Schema</span>
                </button>
              </div>

              {stateObjects.length > 0 && (
                <div className="space-y-1">
                  {stateObjects.map((obj) => {
                    const isHookObj = obj.sourceType === "hook" || Boolean(obj.hookId);
                    const boundProps = getBoundPropLabelsForVar(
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
                          <div className="flex items-center gap-1 shrink-0">
                            {renderStatePropPicker({
                              stateName: obj.name,
                              sourceType: isHookObj || !obj.storeName ? "local" : "store",
                              storeId: obj.storeId || obj.storeNodeId,
                              storeName: isHookObj ? undefined : obj.storeName,
                              disabled: disallowCrossSection,
                              disabledReason:
                                "Section hook states can only map to components inside this section",
                            })}
                            <button
                              type="button"
                              onClick={() => handleRemoveStateObject(obj.id)}
                              className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                              title={`Unsubscribe ${obj.name}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {boundProps.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {boundProps.map((p) => (
                              <Badge
                                key={p}
                                variant="outline"
                                className="text-[9px] font-mono px-1 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10"
                              >
                                → {p}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {storeNodes.length > 0 ? (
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
                            const isSub = stateObjects.some(
                              (s) =>
                                s.fieldId === field.id ||
                                ((s.storeId === store.id || s.storeNodeId === store.id) &&
                                  s.name === field.name),
                            );
                            const boundProps = getBoundPropLabelsForVar(
                              field.name,
                              storeName,
                            );
                            return (
                              <div
                                key={field.id}
                                className={cn(
                                  "flex flex-col gap-1 px-2 py-1 rounded text-[11px] border transition-colors",
                                  isSub
                                    ? "bg-cyan-500/10 border-cyan-500/40 text-foreground"
                                    : "bg-background/60 border-border/50 text-muted-foreground",
                                )}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleStoreField(store.id, storeName, field)
                                    }
                                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer hover:text-foreground"
                                  >
                                    <span
                                      className={cn(
                                        "w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0",
                                        isSub
                                          ? "bg-cyan-500 border-cyan-500 text-white"
                                          : "border-muted-foreground/40",
                                      )}
                                    >
                                      {isSub && <Check className="w-2.5 h-2.5" />}
                                    </span>
                                    <span className="font-mono truncate">{field.name}</span>
                                    <span className="text-[9px] font-mono text-muted-foreground shrink-0">
                                      {field.type}
                                    </span>
                                  </button>
                                  {renderStatePropPicker({
                                    stateName: field.name,
                                    sourceType: "store",
                                    storeId: store.id,
                                    storeName,
                                    storeField: field,
                                  })}
                                </div>
                                {boundProps.length > 0 && (
                                  <div className="flex flex-wrap gap-1 pl-5">
                                    {boundProps.map((p) => (
                                      <Badge
                                        key={p}
                                        variant="outline"
                                        className="text-[9px] font-mono px-1 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10"
                                      >
                                        → {p}
                                      </Badge>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-7 text-[11px] gap-1"
                  onClick={() => {
                    ensureSectionExists();
                    setStoresModalOpen(true);
                  }}
                >
                  <Plus className="w-3 h-3" />
                  Create or Manage Store
                </Button>
              )}
            </div>

            {/* 3. Section & Shared Hooks */}
            <div className="space-y-2 pt-2 border-t border-border/50">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Anchor className="w-3 h-3 text-violet-500" />
                  Hooks ({localHooks.length + hookRefs.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    ensureSectionExists();
                    setHooksModalOpen(true);
                  }}
                  className="text-[10px] text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>Manage Hooks</span>
                </button>
              </div>
              {localHooks.length + hookRefs.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-2 rounded border border-dashed border-border/50 text-center">
                  No hooks attached to this section.
                </div>
              ) : (
                <div className="space-y-1">
                  {localHooks.map((h) => {
                    const boundProps = getBoundPropLabelsForVar(h.name);
                    return (
                      <div
                        key={h.id}
                        className="flex flex-col gap-1 px-2 py-1 rounded border border-border/60 bg-background/60 text-[11px]"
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
                        {boundProps.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {boundProps.map((p) => (
                              <Badge
                                key={p}
                                variant="outline"
                                className="text-[9px] font-mono px-1 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10"
                              >
                                → {p}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {hookRefs.map((hr) => {
                    const varName = hr.hookName || hr.hookId;
                    const boundProps = varName ? getBoundPropLabelsForVar(varName) : [];
                    return (
                      <div
                        key={`${hr.hookNodeId}:${hr.hookId}`}
                        className="flex flex-col gap-1 px-2 py-1 rounded border border-sky-500/30 bg-sky-500/5 text-[11px]"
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
                        {boundProps.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {boundProps.map((p) => (
                              <Badge
                                key={p}
                                variant="outline"
                                className="text-[9px] font-mono px-1 py-0 border-violet-500/40 text-violet-600 dark:text-violet-300 bg-violet-500/10"
                              >
                                → {p}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-3 pb-10 space-y-3">
            {/* Quick Add Action Triggers */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Quick Add Action
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-6 px-2 text-[10px] gap-1"
                  onClick={() =>
                    handleAddAction(`action_${actions.length + 1}`, "click", true)
                  }
                >
                  <Plus className="w-3 h-3" />
                  New Action
                </Button>
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { label: "Click", name: "onClickAction", event: "click" },
                  { label: "Submit", name: "onSubmit", event: "submit" },
                  { label: "Mount", name: "onMountLoad", event: "onMount" },
                  { label: "Effect", name: "onStateEffect", event: "effect" },
                  { label: "Navigate", name: "onNavigate", event: "navigateToPage" },
                ].map((preset) => (
                  <button
                    key={preset.event}
                    type="button"
                    onClick={() =>
                      handleAddAction(preset.name, preset.event, true)
                    }
                    className="px-2 py-0.5 rounded text-[10px] border border-border/60 bg-background/60 hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Existing Actions List */}
            <div className="space-y-1.5 pt-2 border-t border-border/50">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Section Actions ({actions.length})
              </div>
              {actions.length === 0 ? (
                <div className="text-[11px] text-muted-foreground/80 px-2 py-3 rounded border border-dashed border-border/50 text-center">
                  No actions defined yet. Add an action to wire API calls, store updates, or navigation.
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
                            <Badge
                              variant="outline"
                              className="text-[9px] font-mono px-1 py-0 shrink-0"
                            >
                              {act.event || "click"}
                            </Badge>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteAction(act.id)}
                            className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                            title={`Delete ${act.name || "action"}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] text-muted-foreground font-mono truncate">
                            {stepCount > 0
                              ? `${stepCount} ${stepCount === 1 ? "step" : "steps"}`
                              : linkedStoreCount > 0
                                ? `${linkedStoreCount} store update`
                                : act.url
                                  ? act.url
                                  : "No steps wired"}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {targetComponent && onUpdateNode && (
                              <Button
                                type="button"
                                size="sm"
                                variant={bound ? "default" : "secondary"}
                                className="h-6 px-2 text-[10px]"
                                disabled={!isTargetInActiveSection || !targetEv}
                                onClick={() => handleBindActionToTarget(act)}
                                title={
                                  !isTargetInActiveSection
                                    ? "Actions can only be bound to components inside the same section"
                                    : !targetEv
                                      ? `<${targetComponent.componentType}> does not support '${act.event || "click"}' events`
                                      : `Bind ${act.name || act.event} to ${targetComponent.label || targetComponent.name} (${targetEv})`
                                }
                              >
                                {bound
                                  ? "Bound"
                                  : targetEv
                                    ? `Bind (${targetEv})`
                                    : "N/A"}
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[10px] gap-1 shrink-0"
                              onClick={() => onEditActionFlow(act.id)}
                            >
                              <Settings2 className="w-3 h-3" />
                              Edit Flow
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </ScrollArea>

      {/* Zustand Stores & Schema Modal */}
      <Dialog open={storesModalOpen} onOpenChange={setStoresModalOpen}>
        <DialogContent className="sm:max-w-[720px] max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden font-sans border-border/80 shadow-2xl">
          <DialogHeader className="px-5 py-3.5 border-b border-border/60 bg-sidebar/70 shrink-0">
            <DialogTitle className="text-sm font-semibold flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-500" />
              <span>Zustand Stores &amp; Field Subscriptions</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Create Zustand stores, edit store fields/actions, and subscribe fields to this section.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {activeSection && (
              <SectionStateTab
                nodeId={nodeId}
                section={activeSection}
                sections={sections}
                onUpdateSection={handleUpdateActiveSection}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Section Hooks Modal */}
      <Dialog open={hooksModalOpen} onOpenChange={setHooksModalOpen}>
        <DialogContent className="sm:max-w-[720px] max-h-[85vh] flex flex-col p-0 gap-0 overflow-hidden font-sans border-border/80 shadow-2xl">
          <DialogHeader className="px-5 py-3.5 border-b border-border/60 bg-sidebar/70 shrink-0">
            <DialogTitle className="text-sm font-semibold flex items-center gap-2">
              <Anchor className="w-4 h-4 text-violet-500" />
              <span>Section Hooks</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Define section-local React hooks (useState, useMemo, useCallback, useEffect) or promote them to Page/Zone/App scope.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            {activeSection && (
              <SectionLocalHooksSection
                nodeId={nodeId}
                section={activeSection}
                onUpdateSection={handleUpdateActiveSection}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
