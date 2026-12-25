"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Anchor, Database, Zap } from "lucide-react";
import {
  findEnclosingSectionId,
  inferObjectFieldPaths,
  isArrayLikeType,
  isObjectLikeType,
  type CustomTypeItem,
  type GlobalStoreField,
  type HookItem,
  type PageSection,
  type StudioComponentNode,
  type StudioFrameNode,
  type StudioNode,
  type UIEventItem,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { useShallow } from "zustand/react/shallow";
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
import { ElementPropMappingSection } from "./ElementPropMappingSection";
import {
  buildBindActionToElementPatch,
  buildBindLoopItemToElementPatch,
  buildBindStateToElementPatch,
  buildUnbindActionFromElementPatch,
  buildUnbindLoopItemFromElementPatch,
  buildUnbindStateFromElementPatch,
  collectStudioElementOptions,
  findExistingActionMappings,
  findExistingStateMappings,
  getBindableEventOptionsForElement,
  getBindablePropOptionsForElement,
} from "./studioDataMappingUtils";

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
  onHoverNode?: (nodeId: string | null) => void;
  className?: string;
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
  onHoverNode,
  className,
}: StudioDataAndActionsPanelProps) {
  const [subTab, setSubTab] = useState<"data" | "actions">(initialSubTab);
  const [draftMapping, setDraftMapping] = useState<{
    key: string;
    elementId: string;
  } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    return () => {
      onHoverNode?.(null);
    };
  }, [onHoverNode]);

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
  const hookNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "hook")),
  );
  const typeNodes = useBackendCanvasStore(
    useShallow((s) => s.nodes.filter((n) => n.type === "types")),
  );
  const customTypes = useMemo<CustomTypeItem[]>(() => {
    const collected: CustomTypeItem[] = [];
    for (const tn of typeNodes) {
      if (Array.isArray(tn.data?.types)) {
        collected.push(...(tn.data.types as CustomTypeItem[]));
      }
    }
    return collected;
  }, [typeNodes]);

  const stateObjects = activeSection?.stateObjects || [];
  const localHooks = activeSection?.localHooks || [];
  const hookRefs = activeSection?.hookRefs || [];
  const actions = activeSection?.actions || [];

  const targetBindableNode: StudioNode | null =
    selectedNode &&
    selectedNode.id !== studioRoot.id &&
    selectedNode.nodeType !== "children-slot"
      ? selectedNode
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

  const allElements = useMemo(
    () => collectStudioElementOptions(studioRoot, sections),
    [studioRoot, sections],
  );

  const sectionElements = useMemo(() => {
    if (isLayoutTarget || (!hasAnySectionFrames && sections.length <= 1)) {
      return allElements;
    }
    if (!activeSection) return [];
    return allElements.filter((el) => el.sectionId === activeSection.id);
  }, [allElements, activeSection, hasAnySectionFrames, isLayoutTarget, sections.length]);

  const sectionInteractiveElements = useMemo(
    () => sectionElements.filter((el) => el.isInteractive),
    [sectionElements],
  );

  const handleBindState = (params: {
    targetNode: StudioNode;
    optionKey: string;
    stateName: string;
    sourceType: "local" | "store";
    storeId?: string;
    storeName?: string;
    storeField?: GlobalStoreField;
    fieldPath?: string;
  }) => {
    if (!onUpdateNode) return;
    const {
      targetNode,
      optionKey,
      stateName,
      sourceType,
      storeId,
      storeName,
      storeField,
      fieldPath,
    } = params;

    if (sourceType === "store" && storeId && storeName && storeField && onEnsureStateSubscribed) {
      const targetSecId =
        findEnclosingSectionId(studioRoot, targetNode.id) || activeSection?.id;
      const targetSecObjs =
        sections.find((s) => s.id === targetSecId)?.stateObjects || [];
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
          targetSectionId: targetSecId || undefined,
        });
      }
    }

    const result = buildBindStateToElementPatch(targetNode, optionKey, {
      stateName,
      sourceType,
      storeId,
      storeName,
      fieldPath,
    });
    if (!result) return;

    onUpdateNode(targetNode.id, result.patch);
    setDraftMapping(null);
    onHoverNode?.(null);

    const targetLabel =
      targetNode.label ||
      targetNode.name ||
      (targetNode.nodeType === "component" ? targetNode.componentType : "Frame");
    const baseVar = storeName ? `${storeName}.${stateName}` : stateName;
    const displayVar = fieldPath?.trim() ? `${baseVar}.${fieldPath.trim()}` : baseVar;
    toast.success(`Bound ${displayVar} → ${targetLabel}.${result.boundPropLabel}`);
  };

  const handleUnbindState = (targetNode: StudioNode, optionKey: string) => {
    if (!onUpdateNode) return;
    const result = buildUnbindStateFromElementPatch(targetNode, optionKey);
    if (!result) return;
    onUpdateNode(targetNode.id, result.patch);
    onHoverNode?.(null);
    toast.success(`Removed ${result.propLabel} binding`);
  };

  const handleBindAction = (
    targetNode: StudioNode,
    optionKey: string,
    act: UIEventItem,
  ) => {
    if (!onUpdateNode) return;
    const result = buildBindActionToElementPatch(targetNode, optionKey, act);
    if (!result) return;
    onUpdateNode(targetNode.id, result.patch);
    setDraftMapping(null);
    onHoverNode?.(null);
    const targetLabel =
      targetNode.label ||
      targetNode.name ||
      (targetNode.nodeType === "component" ? targetNode.componentType : "Element");
    toast.success(
      `Bound ${act.name || act.event} → ${targetLabel} (${result.eventLabel})`,
    );
  };

  const handleUnbindAction = (
    targetNode: StudioNode,
    optionKey: string,
    act: UIEventItem,
  ) => {
    if (!onUpdateNode) return;
    const result = buildUnbindActionFromElementPatch(targetNode, optionKey, act.id);
    if (!result) return;
    onUpdateNode(targetNode.id, result.patch);
    onHoverNode?.(null);
    toast.success(`Unbound ${act.name || act.event}`);
  };

  const handleBindLoopItemProp = (
    targetNode: StudioComponentNode,
    propKey: string,
    itemAlias: string,
    fieldPath?: string,
    useIndex?: boolean,
  ) => {
    if (!onUpdateNode) return;
    const result = buildBindLoopItemToElementPatch(targetNode, propKey, {
      itemAlias,
      fieldPath,
      useIndex,
    });
    onUpdateNode(targetNode.id, result.patch);
    onHoverNode?.(null);
    const targetLabel =
      targetNode.label || targetNode.name || targetNode.componentType;
    const expr = useIndex
      ? `${itemAlias}Idx`
      : fieldPath?.trim()
        ? `${itemAlias}.${fieldPath.trim()}`
        : itemAlias;
    toast.success(`Bound ${expr} → ${targetLabel}.${result.propLabel}`);
  };

  const handleUnbindLoopItemProp = (
    targetNode: StudioComponentNode,
    propKey: string,
  ) => {
    if (!onUpdateNode) return;
    const result = buildUnbindLoopItemFromElementPatch(targetNode, propKey);
    onUpdateNode(targetNode.id, result.patch);
    onHoverNode?.(null);
    toast.success(`Removed ${result.propLabel} loop item binding`);
  };

  const handleUpdateRepeatKey = (
    repeatNode: StudioNode,
    keyField: string | undefined,
  ) => {
    if (!onUpdateNode || !repeatNode.repeat) return;
    onUpdateNode(repeatNode.id, {
      repeat: {
        ...repeatNode.repeat,
        keyField,
      },
    });
    const alias = repeatNode.repeat.itemAlias || "item";
    const keyLabel =
      keyField === "$item"
        ? alias
        : keyField
          ? `${alias}.${keyField}`
          : `${alias}Idx`;
    toast.success(`Updated React key to {${keyLabel}}`);
  };

  const renderStateMappingBlock = (params: {
    mappingKey: string;
    itemLabel: string;
    stateName: string;
    sourceType: "local" | "store";
    storeId?: string;
    storeName?: string;
    storeField?: GlobalStoreField;
    isGlobal?: boolean;
    isArray?: boolean;
    isObject?: boolean;
    fieldSuggestions?: string[];
  }) => {
    if (!onUpdateNode) return null;
    const elements = params.isGlobal ? allElements : sectionElements;
    const existingMappings = findExistingStateMappings(
      elements,
      params.stateName,
      params.storeName,
    );
    const isDraftOpen = draftMapping?.key === params.mappingKey;
    const draftElementId = isDraftOpen ? draftMapping.elementId : "";

    return (
      <ElementPropMappingSection
        itemLabel={params.itemLabel}
        elements={elements}
        existingMappings={existingMappings}
        isDraftOpen={isDraftOpen}
        draftElementId={draftElementId}
        isArray={params.isArray}
        isObject={params.isObject}
        fieldSuggestions={params.fieldSuggestions}
        showSectionNames={Boolean(params.isGlobal && sections.length > 1)}
        emptyHint="No UI elements in this section"
        propPlaceholder="Select prop..."
        onOpenDraft={() => setDraftMapping({ key: params.mappingKey, elementId: "" })}
        onCloseDraft={() => setDraftMapping(null)}
        onSelectDraftElement={(nodeId) =>
          setDraftMapping({ key: params.mappingKey, elementId: nodeId })
        }
        getPropOptionsForElement={(node) =>
          getBindablePropOptionsForElement(node, { isArray: params.isArray })
        }
        onSelectProp={(targetNode, propKey, fieldPath) =>
          handleBindState({
            targetNode,
            optionKey: propKey,
            stateName: params.stateName,
            sourceType: params.sourceType,
            storeId: params.storeId,
            storeName: params.storeName,
            storeField: params.storeField,
            fieldPath,
          })
        }
        onUnbind={(targetNode, propKey) => handleUnbindState(targetNode, propKey)}
        onBindLoopItemProp={handleBindLoopItemProp}
        onUnbindLoopItemProp={handleUnbindLoopItemProp}
        onUpdateRepeatKey={handleUpdateRepeatKey}
        onHoverNode={onHoverNode}
      />
    );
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
          <Select
            value={activeSection.id}
            onValueChange={(secId) => {
              setSelectedSectionId(secId);
              setDraftMapping(null);
              onHoverNode?.(null);
            }}
          >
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
                  onClick={() => {
                    setSelectedSectionId(selectedNodeSectionId);
                    setDraftMapping(null);
                    onHoverNode?.(null);
                  }}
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
            onClick={() => {
              setSubTab("data");
              setDraftMapping(null);
              onHoverNode?.(null);
            }}
            className={cn(
              "py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
              subTab === "data"
                ? "bg-background text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Database className="w-3 h-3 text-cyan-500" />
            <span>Data ({localHooks.length + hookRefs.length + stateObjects.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab("actions");
              setDraftMapping(null);
              onHoverNode?.(null);
            }}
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
            {/* 1. Section Hooks & Hook Refs */}
            <div className="space-y-1.5">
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
                <div className="space-y-1.5">
                  {localHooks.map((h) => {
                    const isArr = isArrayLikeType(h.valueType);
                    const isObj = isObjectLikeType(h.valueType);
                    const fieldSuggestions = inferObjectFieldPaths({
                      typeStr: h.valueType,
                      sampleValue: h.initialValue,
                      customTypes,
                    });
                    return (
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
                          {h.valueType && (
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[9px] font-mono px-1 py-0",
                                isArr &&
                                  "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
                                isObj &&
                                  "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
                              )}
                            >
                              {h.valueType}
                            </Badge>
                          )}
                        </div>
                      </div>
                      {renderStateMappingBlock({
                        mappingKey: `hook:${h.id}`,
                        itemLabel: h.name,
                        stateName: h.name,
                        sourceType: "local",
                        isArray: isArr,
                        isObject: isObj,
                        fieldSuggestions,
                      })}
                    </div>
                    );
                  })}
                  {hookRefs.map((hr) => {
                    const varName = hr.hookName || hr.hookId;
                    const matchedHookNode = hookNodes.find((hn) => hn.id === hr.hookNodeId);
                    const hookItems: HookItem[] = Array.isArray(matchedHookNode?.data?.reactHooks)
                      ? (matchedHookNode.data.reactHooks as HookItem[])
                      : [];
                    const matchedHookItem = hookItems.find(
                      (hi) => hi.id === hr.hookId || hi.name === hr.hookName,
                    );
                    const hookValType = matchedHookItem?.valueType;
                    const isArr = isArrayLikeType(hookValType);
                    const isObj = isObjectLikeType(hookValType);
                    const fieldSuggestions = inferObjectFieldPaths({
                      typeStr: hookValType,
                      sampleValue: matchedHookItem?.initialValue,
                      customTypes,
                    });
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
                            {hookValType && (
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[9px] font-mono px-1 py-0",
                                  isArr &&
                                    "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
                                  isObj &&
                                    "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
                                )}
                              >
                                {hookValType}
                              </Badge>
                            )}
                          </div>
                        </div>
                        {varName &&
                          renderStateMappingBlock({
                            mappingKey: `hookref:${hr.hookNodeId}:${hr.hookId}`,
                            itemLabel: varName,
                            stateName: varName,
                            sourceType: "local",
                            isArray: isArr,
                            isObject: isObj,
                            fieldSuggestions,
                          })}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Subscribed Section State Objects & Global Zustand Stores */}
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
                <div className="space-y-1.5">
                  {stateObjects.map((obj) => {
                    const isHookObj = obj.sourceType === "hook" || Boolean(obj.hookId);
                    const isArr = isArrayLikeType(obj.type);
                    const isObj = isObjectLikeType(obj.type);
                    const fieldSuggestions = inferObjectFieldPaths({
                      typeStr: obj.type,
                      sampleValue: obj.defaultValue,
                      customTypes,
                      itemSchema: obj.itemSchema,
                    });
                    const displayLabel = obj.storeName
                      ? `${obj.storeName}.${obj.name}`
                      : obj.name;
                    return (
                      <div
                        key={obj.id}
                        className="flex flex-col gap-1 px-2 py-1.5 rounded-md border border-cyan-500/30 bg-cyan-500/5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <span className="font-mono font-medium truncate">
                              {displayLabel}
                            </span>
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[9px] font-mono px-1 py-0",
                                isArr &&
                                  "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
                                isObj &&
                                  "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
                              )}
                            >
                              {obj.type}
                            </Badge>
                          </div>
                        </div>
                        {renderStateMappingBlock({
                          mappingKey: `stateobj:${obj.id}`,
                          itemLabel: displayLabel,
                          stateName: obj.name,
                          sourceType: isHookObj || !obj.storeName ? "local" : "store",
                          storeId: obj.storeId || obj.storeNodeId,
                          storeName: isHookObj ? undefined : obj.storeName,
                          isGlobal: !isHookObj && Boolean(obj.storeName),
                          isArray: isArr,
                          isObject: isObj,
                          fieldSuggestions,
                        })}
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
                        <div className="space-y-1.5">
                          {fields.map((field) => {
                            const isArr = isArrayLikeType(field.type);
                            const isObj = isObjectLikeType(field.type);
                            const fieldSuggestions = inferObjectFieldPaths({
                              typeStr: field.type,
                              sampleValue: field.defaultValue,
                              customTypes,
                            });
                            return (
                            <div
                              key={field.id}
                              className="flex flex-col gap-1 px-2 py-1.5 rounded text-[11px] border bg-background/60 border-border/50 text-foreground"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono truncate">{field.name}</span>
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "text-[9px] font-mono px-1 py-0 shrink-0",
                                      isArr
                                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                                        : isObj
                                          ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                                          : "text-muted-foreground",
                                    )}
                                  >
                                    {field.type}
                                  </Badge>
                                </div>
                              </div>
                              {renderStateMappingBlock({
                                mappingKey: `store:${store.id}:${field.id}`,
                                itemLabel: field.name,
                                stateName: field.name,
                                sourceType: "store",
                                storeId: store.id,
                                storeName,
                                storeField: field,
                                isGlobal: true,
                                isArray: isArr,
                                isObject: isObj,
                                fieldSuggestions,
                              })}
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
                  const actionLabel = act.name || act.event || "action";
                  const mappingKey = `action:${act.id}`;
                  const existingMappings = findExistingActionMappings(
                    sectionInteractiveElements,
                    act,
                  );
                  const isDraftOpen = draftMapping?.key === mappingKey;
                  const draftElementId = isDraftOpen ? draftMapping.elementId : "";

                  return (
                    <div
                      key={act.id}
                      className="rounded-md border border-border/60 bg-background/60 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <Zap className="w-3 h-3 text-amber-500 shrink-0" />
                          <span className="text-xs font-mono font-semibold truncate">
                            {actionLabel}
                          </span>
                        </div>
                        <Badge
                          variant="outline"
                          className="text-[9px] font-mono px-1 py-0 shrink-0"
                        >
                          {act.event || "click"}
                        </Badge>
                      </div>

                      <div className="text-[10px] text-muted-foreground font-mono truncate">
                        {stepCount > 0
                          ? `${stepCount} ${stepCount === 1 ? "step" : "steps"}`
                          : linkedStoreCount > 0
                            ? `${linkedStoreCount} store update`
                            : act.url
                              ? act.url
                              : "Configured on WebPageNode"}
                      </div>

                      {onUpdateNode && (
                        <ElementPropMappingSection
                          itemLabel={actionLabel}
                          elements={sectionInteractiveElements}
                          existingMappings={existingMappings}
                          isDraftOpen={isDraftOpen}
                          draftElementId={draftElementId}
                          emptyHint="No interactive components in this section"
                          propPlaceholder="Select event prop..."
                          onOpenDraft={() =>
                            setDraftMapping({ key: mappingKey, elementId: "" })
                          }
                          onCloseDraft={() => setDraftMapping(null)}
                          onSelectDraftElement={(nodeId) =>
                            setDraftMapping({ key: mappingKey, elementId: nodeId })
                          }
                          getPropOptionsForElement={(node) =>
                            getBindableEventOptionsForElement(node, act)
                          }
                          onSelectProp={(targetNode, propKey) =>
                            handleBindAction(targetNode, propKey, act)
                          }
                          onUnbind={(targetNode, propKey) =>
                            handleUnbindAction(targetNode, propKey, act)
                          }
                          onHoverNode={onHoverNode}
                        />
                      )}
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
