"use client";

import React, { useState, useMemo } from "react";
import { Handle, Position } from "@xyflow/react";
import {
  AlertCircle,
  Layers,
  ArrowRight,
  MousePointerClick,
  FormInput,
  Layout,
  ToggleLeft,
  Table,
  BadgeAlert,
  ChevronDownSquare,
  Search,
  X,
  PanelLeft,
  PanelTop,
  MessageSquare,
  Radio,
  Settings,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  PageSection,
  SectionComponentBinding,
  ComponentElementBinding,
  type SectionTypeMismatch,
  formatVisibilityRuleBadge,
  extractComponentValueStoreRef,
  getSectionComponentInHandle,
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_HANDLE_CONNECTED_CLASS,
} from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Badge } from "@workspace/ui/components/badge";

export interface SectionComponentBindingsListProps {
  nodeId: string;
  section: PageSection;
  typeMismatches?: SectionTypeMismatch[];
  isLastSubsection?: boolean;
  onLayoutChange?: () => void;
}

function hasDirectItemMapping(
  item: Pick<
    SectionComponentBinding | ComponentElementBinding,
    | "actionId"
    | "actionName"
    | "valueStateName"
    | "valueStateId"
    | "valueSourceType"
    | "valueStoreName"
    | "disabledStateName"
    | "disabledStoreName"
    | "loadingStateName"
    | "loadingStoreName"
    | "visibilityRule"
    | "propMappings"
  >,
  componentType: string,
  section: PageSection,
): boolean {
  if (item.actionId?.trim() || item.actionName?.trim()) return true;
  if (item.valueStateName?.trim() || item.valueStateId?.trim() || item.valueStoreName?.trim()) {
    return true;
  }
  if (extractComponentValueStoreRef(item, componentType, section)) return true;
  if (item.disabledStateName?.trim() || item.disabledStoreName?.trim()) return true;
  if (item.loadingStateName?.trim() || item.loadingStoreName?.trim()) return true;
  if (formatVisibilityRuleBadge(item.visibilityRule)) return true;

  const pm = item.propMappings;
  if (!pm) return false;

  if (pm.valueMode === "store_var" || pm.valueMode === "expression") return true;
  if (pm.valueBinding?.trim() && pm.valueMode !== "inline") return true;
  if (pm.checkedBinding?.trim() || pm.checkedStoreId) return true;
  if (pm.progressValueBinding?.trim() || pm.progressValueStoreId) return true;
  if (pm.cardValueBinding?.trim() || pm.cardValueStoreId) return true;
  if (
    pm.disabledBinding?.trim() ||
    pm.disabledMode === "state_binding" ||
    pm.disabledMode === "expression"
  ) {
    return true;
  }
  if (
    pm.readOnlyBinding?.trim() ||
    pm.readOnlyMode === "state_binding" ||
    pm.readOnlyMode === "expression"
  ) {
    return true;
  }
  if (pm.labelMode === "store_var" || pm.labelMode === "expression") return true;
  if (pm.placeholderMode === "store_var" || pm.placeholderMode === "expression") return true;
  if (pm.titleMode === "store_var" || pm.titleMode === "expression") return true;
  if (pm.descriptionMode === "store_var" || pm.descriptionMode === "expression") return true;
  if (pm.alertTitleMode === "store_var" || pm.alertTitleMode === "expression") return true;
  if (pm.avatarFallbackMode === "store_var" || pm.avatarFallbackMode === "expression") return true;
  if (pm.avatarSrcMode === "store_var" || pm.avatarSrcMode === "expression") return true;
  if (pm.onChangeActionId?.trim() || pm.onChangeMode === "action") return true;
  if (pm.targetSetterName?.trim() || pm.customOnChange?.trim()) return true;
  if (
    pm.chatMessagesBinding?.trim() ||
    pm.chatMessagesStoreId ||
    pm.chatInputBinding?.trim() ||
    pm.chatInputStoreId ||
    pm.chatOnSendActionId?.trim() ||
    pm.chatOnSendActionName?.trim() ||
    pm.chatOnFetchActionId?.trim() ||
    pm.chatOnFetchActionName?.trim() ||
    pm.chatStreamConnectionId?.trim()
  ) {
    return true;
  }
  if (pm.sidebarNavMode === "dynamic" || pm.sidebarNavBinding?.trim() || pm.sidebarNavStoreId) {
    return true;
  }
  if (
    Array.isArray(pm.sidebarGroups) &&
    pm.sidebarGroups.some(
      (g) => g.mode === "dynamic" || Boolean(g.navBinding?.trim()) || Boolean(g.navStoreId),
    )
  ) {
    return true;
  }
  if (pm.topbarNavMode === "dynamic" || pm.topbarNavBinding?.trim() || pm.topbarNavStoreId) {
    return true;
  }
  if (
    pm.extraProps &&
    Object.values(pm.extraProps).some(
      (ep) =>
        (ep?.mode === "store_var" || ep?.mode === "expression") && Boolean(ep?.value?.trim()),
    )
  ) {
    return true;
  }

  return false;
}

const COMPONENT_ICON_MAP: Record<string, React.ElementType> = {
  button: MousePointerClick,
  input: FormInput,
  card: Layout,
  switch: ToggleLeft,
  table: Table,
  badge: BadgeAlert,
  select: ChevronDownSquare,
  sidebar: PanelLeft,
  topbar: PanelTop,
  chat: MessageSquare,
};

export const SectionComponentBindingsList: React.FC<SectionComponentBindingsListProps> = ({
  nodeId,
  section,
  typeMismatches = [],
  isLastSubsection,
  onLayoutChange,
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const edges = useBackendCanvasStore((s) => s.edges);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showUnmapped, setShowUnmapped] = useState(false);
  const scrollRafRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleListScroll = React.useCallback(() => {
    if (!onLayoutChange || scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      onLayoutChange();
    });
  }, [onLayoutChange]);

  const componentBindings = section.componentBindings || [];

  const connectedTargetHandles = useMemo(() => {
    const set = new Set<string>();
    for (const e of edges) {
      if (e.target === nodeId && e.targetHandle) {
        set.add(e.targetHandle);
      }
    }
    return set;
  }, [edges, nodeId]);

  const analyzedBindings = useMemo(() => {
    return componentBindings.map((comp) => {
      const compHandleId = getSectionComponentInHandle(section.id, comp.id);
      const isCompConnected = connectedTargetHandles.has(compHandleId);
      const compErrors = typeMismatches.filter(
        (m) =>
          m.itemId === comp.id ||
          (!m.itemId && m.itemName === (comp.name || comp.componentType)),
      );
      const hasCompError = compErrors.length > 0;
      const singleChildFallback =
        !(comp.elements && comp.elements.length > 1) && comp.elements?.length === 1
          ? comp.elements[0]
          : undefined;
      const compDirectMapped =
        hasDirectItemMapping(comp, comp.componentType, section) ||
        (singleChildFallback
          ? hasDirectItemMapping(singleChildFallback, singleChildFallback.elementType, section)
          : false) ||
        hasCompError ||
        isCompConnected;

      const nestedElements = comp.elements && comp.elements.length > 1 ? comp.elements : null;
      const analyzedElements = nestedElements
        ? nestedElements.map((el) => {
            const elHandleId = getSectionComponentInHandle(section.id, comp.id, el.id);
            const isElConnected = connectedTargetHandles.has(elHandleId);
            const elErrors = typeMismatches.filter(
              (m) =>
                m.itemId === el.id ||
                (!m.itemId && m.itemName === (el.name || el.elementType)),
            );
            const hasElError = elErrors.length > 0;
            const isMapped =
              hasDirectItemMapping(el, el.elementType, section) || hasElError || isElConnected;
            return {
              el,
              elHandleId,
              isElConnected,
              elErrors,
              hasElError,
              isMapped,
            };
          })
        : null;

      const mappedElementsCount = analyzedElements
        ? analyzedElements.filter((item) => item.isMapped).length
        : 0;
      const hasAnyMapping = compDirectMapped || mappedElementsCount > 0;

      return {
        comp,
        compHandleId,
        isCompConnected,
        compErrors,
        hasCompError,
        compDirectMapped,
        nestedElements,
        analyzedElements,
        mappedElementsCount,
        hasAnyMapping,
      };
    });
  }, [componentBindings, section, connectedTargetHandles, typeMismatches]);

  const {
    visibleEntries,
    mappedTopCount,
    hiddenTopCount,
    hiddenNestedCount,
    hasUnmappedItems,
  } = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const mappedTop = analyzedBindings.filter((b) => b.hasAnyMapping);
    const hiddenTop = analyzedBindings.length - mappedTop.length;
    const hiddenNested = analyzedBindings.reduce((acc, entry) => {
      if (!entry.analyzedElements || !entry.hasAnyMapping) return acc;
      return acc + (entry.analyzedElements.length - entry.mappedElementsCount);
    }, 0);

    if (q) {
      const entries = analyzedBindings
        .map((entry) => {
          const { comp, analyzedElements } = entry;
          const matchesSelf =
            (comp.label || "").toLowerCase().includes(q) ||
            (comp.name || "").toLowerCase().includes(q) ||
            (comp.componentType || "").toLowerCase().includes(q) ||
            (comp.valueStateName || "").toLowerCase().includes(q) ||
            (comp.actionName || "").toLowerCase().includes(q);

          if (!analyzedElements) {
            return matchesSelf ? { ...entry, visibleElements: null } : null;
          }

          const matchingEls = analyzedElements.filter(
            ({ el }) =>
              (el.label || "").toLowerCase().includes(q) ||
              (el.name || "").toLowerCase().includes(q) ||
              (el.elementType || "").toLowerCase().includes(q) ||
              (el.valueStateName || "").toLowerCase().includes(q) ||
              (el.actionName || "").toLowerCase().includes(q),
          );

          if (matchingEls.length > 0) {
            return { ...entry, visibleElements: matchingEls };
          }
          if (matchesSelf) {
            return {
              ...entry,
              visibleElements: showUnmapped
                ? analyzedElements
                : analyzedElements.filter((item) => item.isMapped),
            };
          }
          return null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        visibleEntries: entries,
        mappedTopCount: mappedTop.length,
        hiddenTopCount: hiddenTop,
        hiddenNestedCount: hiddenNested,
        hasUnmappedItems: hiddenTop > 0 || hiddenNested > 0,
      };
    }

    const baseList = showUnmapped ? analyzedBindings : mappedTop;
    const entries = baseList.map((entry) => ({
      ...entry,
      visibleElements: entry.analyzedElements
        ? showUnmapped
          ? entry.analyzedElements
          : entry.analyzedElements.filter((item) => item.isMapped)
        : null,
    }));

    return {
      visibleEntries: entries,
      mappedTopCount: mappedTop.length,
      hiddenTopCount: hiddenTop,
      hiddenNestedCount: hiddenNested,
      hasUnmappedItems: hiddenTop > 0 || hiddenNested > 0,
    };
  }, [analyzedBindings, searchQuery, showUnmapped]);

  const visibleHandleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of visibleEntries) {
      ids.add(entry.compHandleId);
      if (entry.visibleElements) {
        for (const elEntry of entry.visibleElements) {
          ids.add(elEntry.elHandleId);
        }
      }
    }
    return ids;
  }, [visibleEntries]);

  React.useEffect(() => {
    onLayoutChange?.();
  }, [showUnmapped, searchQuery, visibleEntries.length, onLayoutChange]);

  const handleOpenSectionBindings = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveConfigItem({
      type: "pageSection",
      id: section.id,
      nodeId,
      initialTab: "components",
    });
  };

  const handleOpenConfig = (
    compId: string,
    e: React.MouseEvent,
    selectedElementId?: string,
  ) => {
    e.stopPropagation();
    setActiveConfigItem({
      type: "sectionComponent",
      id: compId,
      nodeId,
      sectionId: section.id,
      ...(selectedElementId ? { selectedElementId } : {}),
    });
  };

  const renderElementBindingPills = (
    item: Pick<
      ComponentElementBinding,
      | "actionId"
      | "actionName"
      | "triggerEvent"
      | "valueStateName"
      | "valueStateId"
      | "valueSourceType"
      | "valueStoreName"
      | "propMappings"
      | "disabledStateName"
      | "loadingStateName"
      | "visibilityRule"
    >,
    componentType: string,
  ) => {
    const boundAction = section.actions.find((a) => a.id === item.actionId);
    const visBadge = formatVisibilityRuleBadge(item.visibilityRule);
    const storeRef = extractComponentValueStoreRef(item, componentType, section);
    const displayValState = storeRef?.fieldName || item.valueStateName;
    const displayValStore = storeRef?.storeName || item.valueStoreName;
    const hasValueState =
      Boolean(displayValState) &&
      componentType !== "button" &&
      componentType !== "sidebar" &&
      componentType !== "topbar";

    if (!visBadge && !item.actionId && !hasValueState && !item.disabledStateName && !item.loadingStateName) {
      return null;
    }

    return (
      <div className="flex items-center gap-1 text-[8.5px] font-mono flex-wrap pl-4 w-full">
        {visBadge && (
          <span
            title={`Conditional rendering: ${visBadge}`}
            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/30 max-w-[140px] truncate"
          >
            <span className="font-semibold truncate">{visBadge}</span>
          </span>
        )}
        {item.actionId && (
          <span
            title={`Triggers action: ${item.actionName || boundAction?.name || "action"}`}
            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 max-w-[150px] truncate"
          >
            <span className="text-[7.5px] text-muted-foreground">
              {componentType === "chat" ? "send:" : item.triggerEvent || "click"}
            </span>
            {componentType !== "chat" && <ArrowRight size={7} />}
            <span className="font-semibold truncate">
              {item.actionName || boundAction?.name || "action"}
            </span>
          </span>
        )}
        {hasValueState && (
          <span
            title={`Bound to state: ${displayValStore ? `${displayValStore}.${displayValState}` : displayValState}`}
            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 max-w-[160px] truncate"
          >
            <span className="text-[7.5px] text-muted-foreground">val:</span>
            <span className="font-semibold truncate">
              {displayValStore ? `${displayValStore}.${displayValState}` : displayValState}
            </span>
          </span>
        )}
        {item.disabledStateName && (
          <span
            title={`Disabled when: ${item.disabledStateName}`}
            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 max-w-[130px] truncate"
          >
            <span className="text-[7.5px] text-muted-foreground">dis:</span>
            <span className="font-semibold truncate">{item.disabledStateName}</span>
          </span>
        )}
        {item.loadingStateName && (
          <span
            title={`Loading when: ${item.loadingStateName}`}
            className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/30 max-w-[130px] truncate"
          >
            <span className="text-[7.5px] text-muted-foreground">load:</span>
            <span className="font-semibold truncate">{item.loadingStateName}</span>
          </span>
        )}
      </div>
    );
  };

  return (
    <div
      className={cn(
        "flex flex-col border-t border-border/30 w-full",
        isLastSubsection && "rounded-b-[10px]",
      )}
    >
      {/* Subsection Header */}
      <div className="relative px-2.5 py-1 bg-purple-500/[0.04] border-b border-border/30 flex items-center justify-between text-[9px] select-none">
        {/* Keep React Flow target handles anchored for any collapsed/filtered component or element */}
        {analyzedBindings.map((entry) => (
          <React.Fragment key={`hidden-handles-${entry.comp.id}`}>
            {!visibleHandleIds.has(entry.compHandleId) && (
              <Handle
                type="target"
                position={Position.Left}
                id={entry.compHandleId}
                className={cn(
                  CANVAS_ROW_HANDLE_CLASS,
                  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                  "!border-2 !border-background !bg-cyan-500",
                  entry.isCompConnected && CANVAS_HANDLE_CONNECTED_CLASS,
                )}
                style={{ top: "50%" }}
              />
            )}
            {entry.analyzedElements?.map(
              (elEntry) =>
                !visibleHandleIds.has(elEntry.elHandleId) && (
                  <Handle
                    key={`hidden-handle-${elEntry.el.id}`}
                    type="target"
                    position={Position.Left}
                    id={elEntry.elHandleId}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!border-2 !border-background !bg-cyan-500",
                      elEntry.isElConnected && CANVAS_HANDLE_CONNECTED_CLASS,
                    )}
                    style={{ top: "50%" }}
                  />
                ),
            )}
          </React.Fragment>
        ))}

        <div className="flex items-center gap-1.5 font-semibold text-foreground/80">
          <Layers size={11} className="text-purple-500 shrink-0" />
          <span className="uppercase tracking-wider text-[8px] font-bold text-purple-600 dark:text-purple-400">
            UI Components &amp; Bindings
          </span>
          {Boolean(componentBindings.length) && (
            <span className="text-[8px] font-mono text-muted-foreground">
              (
              {visibleEntries.length !== componentBindings.length
                ? `${visibleEntries.length}/${componentBindings.length}`
                : componentBindings.length}
              )
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 nodrag">
          {hasUnmappedItems && !searchQuery.trim() && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setShowUnmapped((v) => !v);
              }}
              className={cn(
                "flex items-center gap-0.5 px-1 py-0.5 rounded text-[8px] font-mono transition-colors cursor-pointer",
                showUnmapped
                  ? "text-purple-600 dark:text-purple-400 bg-purple-500/10"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary",
              )}
              title={
                showUnmapped
                  ? "Hide unmapped components"
                  : `Show all ${componentBindings.length} components (including unmapped)`
              }
              aria-label={showUnmapped ? "Hide unmapped components" : "Show unmapped components"}
              aria-expanded={showUnmapped}
            >
              {showUnmapped ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
              <span>{showUnmapped ? "Mapped" : `+${hiddenTopCount > 0 ? hiddenTopCount : hiddenNestedCount}`}</span>
            </button>
          )}
          {componentBindings.length > 2 && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setSearchOpen(!searchOpen);
              }}
              className={cn(
                "p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors cursor-pointer",
                searchOpen && "text-purple-600 dark:text-purple-400 bg-purple-500/10",
              )}
              title="Search components"
            >
              <Search size={10} />
            </button>
          )}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={handleOpenSectionBindings}
            className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Configure UI components & bindings"
            aria-label="Configure UI components & bindings"
          >
            <Settings size={10} />
          </button>
        </div>
      </div>

      {/* Inline Search Bar on Canvas Node Card */}
      {searchOpen && (
        <div className="px-2 py-1 bg-purple-500/[0.03] border-b border-border/20 flex items-center gap-1">
          <Search size={9} className="text-muted-foreground shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter components..."
            className="w-full bg-transparent text-[9px] font-mono outline-none text-foreground placeholder:text-muted-foreground/50"
            autoFocus
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
            >
              <X size={9} />
            </button>
          )}
        </div>
      )}

      {/* Component List */}
      {componentBindings.length === 0 ? (
        <div className="py-2 px-2.5 flex items-center rounded bg-muted/10 border border-dashed border-border/40 text-[9px] text-muted-foreground/70 mx-2.5 my-1.5">
          <span>No UI components mapped in this section.</span>
        </div>
      ) : searchQuery.trim() && visibleEntries.length === 0 ? (
        <div className="py-2 px-2.5 text-center text-[9px] text-muted-foreground bg-muted/10 mx-2.5 my-1 rounded border border-border/20">
          <span>No components match &quot;{searchQuery}&quot;. </span>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="text-purple-600 dark:text-purple-400 hover:underline font-semibold cursor-pointer"
          >
            Clear
          </button>
        </div>
      ) : (
        <div className="flex flex-col">
          {visibleEntries.length === 0 && (
            <div className="py-2 px-2.5 flex items-center justify-between gap-2 rounded bg-muted/10 border border-dashed border-border/40 text-[9px] text-muted-foreground/70 mx-2.5 mt-1.5 mb-1">
              <span>No components with state, hook, or function mappings.</span>
            </div>
          )}
          {visibleEntries.length > 0 && (
            <div
              onScroll={handleListScroll}
              className="max-h-[240px] overflow-y-auto nowheel flex flex-col divide-y divide-border/20 -ml-2.5 pl-2.5"
            >
              {visibleEntries.map((entry) => {
            const {
              comp,
              compHandleId,
              isCompConnected,
              compErrors,
              hasCompError,
              nestedElements,
              visibleElements,
            } = entry;
            const Icon = COMPONENT_ICON_MAP[comp.componentType] || Layout;
            const boundAction = section.actions.find((a) => a.id === comp.actionId);
            const compErrorTooltip = compErrors.map((m) => m.message).join("\n");
            const singleChildFallback =
              !nestedElements && comp.elements?.length === 1 ? comp.elements[0] : undefined;
            const compStoreRef =
              extractComponentValueStoreRef(comp, comp.componentType, section) ||
              (singleChildFallback
                ? extractComponentValueStoreRef(
                    singleChildFallback,
                    singleChildFallback.elementType,
                    section,
                  )
                : null);
            const displayCompValState = compStoreRef?.fieldName || comp.valueStateName;
            const displayCompValStore = compStoreRef?.storeName || comp.valueStoreName;

            return (
              <div
                key={comp.id}
                className={cn(
                  "flex flex-col w-full",
                  hasCompError && "bg-destructive/10 border-l-2 border-l-destructive",
                )}
              >
                {/* Component Row */}
                <div
                  onClick={(e) => handleOpenConfig(comp.id, e)}
                  title={hasCompError ? compErrorTooltip : "Click to inspect & edit prop mappings"}
                  className={cn(
                    "relative group flex flex-col gap-1 px-2.5 py-1.5 hover:bg-muted/30 transition-colors cursor-pointer text-[10px] w-full",
                    hasCompError && "hover:bg-destructive/15",
                  )}
                >
                  <Handle
                    type="target"
                    position={Position.Left}
                    id={compHandleId}
                    className={cn(
                      CANVAS_ROW_HANDLE_CLASS,
                      CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                      "!border-2 !border-background !bg-cyan-500 transition-all",
                      isCompConnected && CANVAS_HANDLE_CONNECTED_CLASS,
                    )}
                    style={{ top: "50%" }}
                    title={
                      displayCompValState
                        ? `Mapped state: ${displayCompValStore ? `${displayCompValStore}.${displayCompValState}` : displayCompValState}${isCompConnected ? " (connected)" : ""}`
                        : `Drag from StateStore field to map value to ${comp.label || comp.name || comp.componentType}`
                    }
                  />
                  {/* Component Identity */}
                  <div className="flex items-center justify-between gap-1.5 min-w-0 w-full pl-1">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      <div className="p-1 rounded bg-purple-500/10 text-purple-500 shrink-0">
                        <Icon size={10} />
                      </div>
                      <span
                        className={cn(
                          "font-semibold truncate text-[10px] transition-colors",
                          hasCompError
                            ? "text-destructive"
                            : "text-foreground group-hover:text-purple-600 dark:group-hover:text-purple-400",
                        )}
                      >
                        {comp.label || comp.name || "Untitled"}
                      </span>
                      {hasCompError && (
                        <AlertCircle size={10} className="text-destructive shrink-0" />
                      )}
                      {nestedElements ? (
                        <Badge
                          variant="outline"
                          className="text-[8px] px-1 py-0 h-3.5 font-mono text-purple-600 dark:text-purple-400 border-purple-500/30 shrink-0 font-semibold"
                        >
                          {visibleElements && visibleElements.length < nestedElements.length
                            ? `${visibleElements.length}/${nestedElements.length} mapped`
                            : `${nestedElements.length} elements`}
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="text-[8px] px-1 py-0 h-3.5 uppercase font-mono font-normal text-muted-foreground shrink-0"
                        >
                          {comp.componentType}
                        </Badge>
                      )}
                    </div>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => handleOpenConfig(comp.id, e)}
                      className="nodrag p-0.5 rounded text-muted-foreground/70 hover:text-foreground hover:bg-secondary opacity-70 group-hover:opacity-100 transition-all cursor-pointer shrink-0"
                      title="Configure component properties"
                      aria-label={`Configure ${comp.label || comp.name || "component"}`}
                    >
                      <Settings size={10} />
                    </button>
                  </div>

                  {/* Single-component / top-level state & action summary */}
                  {!nestedElements && (
                    <>
                      {(comp.actionId ||
                        comp.propMappings?.chatOnFetchActionId ||
                        comp.propMappings?.chatStreamConnectionId ||
                        comp.componentType === "chat" ||
                        comp.valueStateName ||
                        comp.disabledStateName ||
                        comp.loadingStateName ||
                        comp.propMappings?.sidebarNavBinding ||
                        comp.propMappings?.topbarNavBinding ||
                        comp.propMappings?.sidebarNavMode ||
                        comp.propMappings?.topbarNavMode ||
                        formatVisibilityRuleBadge(comp.visibilityRule)) && (
                        <div className="flex items-center gap-1 text-[8.5px] font-mono flex-wrap pl-4 w-full">
                          {(() => {
                            const visBadge = formatVisibilityRuleBadge(comp.visibilityRule);
                            if (!visBadge) return null;
                            return (
                              <span
                                title={`Conditional rendering: ${visBadge}`}
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/30 max-w-[140px] truncate"
                              >
                                <span className="font-semibold truncate">{visBadge}</span>
                              </span>
                            );
                          })()}
                          {comp.componentType === "chat" && (
                            <span
                              title={`Alignment preset: ${comp.propMappings?.chatAlignment || "center"}`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 shrink-0"
                            >
                              <span className="text-[7.5px] text-muted-foreground">align:</span>
                              <span className="font-semibold">
                                {comp.propMappings?.chatAlignment || "center"}
                              </span>
                            </span>
                          )}
                          {comp.componentType === "chat" && comp.propMappings?.chatOnFetchActionId && (
                            <span
                              title={`Mount action: ${comp.propMappings?.chatOnFetchActionName || "fetchHistory"}`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 max-w-[140px] truncate"
                            >
                              <span className="text-[7.5px] text-muted-foreground">mount:</span>
                              <span className="font-semibold truncate">
                                {comp.propMappings?.chatOnFetchActionName || "fetchHistory"}
                              </span>
                            </span>
                          )}
                          {comp.actionId && (
                            <span
                              title={`Triggers action: ${comp.actionName || boundAction?.name || "action"}`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 max-w-[150px] truncate"
                            >
                              <span className="text-[7.5px] text-muted-foreground">
                                {comp.componentType === "chat"
                                  ? "send:"
                                  : comp.triggerEvent || "click"}
                              </span>
                              {comp.componentType !== "chat" && <ArrowRight size={7} />}
                              <span className="font-semibold truncate">
                                {comp.actionName || boundAction?.name || "action"}
                              </span>
                            </span>
                          )}
                          {comp.componentType === "chat" && comp.propMappings?.chatStreamConnectionId && (
                            <span
                              title={`Realtime Stream: ${comp.propMappings?.chatStreamProtocol || "SSE"} (${comp.propMappings?.chatStreamEventName || "stream"})`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/30 max-w-[140px] truncate"
                            >
                              <Radio size={7} />
                              <span className="text-[7.5px] text-muted-foreground">
                                {comp.propMappings?.chatStreamProtocol || "SSE"}:
                              </span>
                              <span className="font-semibold truncate">
                                {comp.propMappings?.chatStreamEventName || "stream"}
                              </span>
                            </span>
                          )}
                          {(comp.componentType === "sidebar" || comp.componentType === "topbar") &&
                            (() => {
                              const isTopbar = comp.componentType === "topbar";
                              const groups = comp.propMappings?.sidebarGroups;
                              if (!isTopbar && groups && groups.length > 0) {
                                const dynCount = groups.filter((g) => g.mode === "dynamic").length;
                                const staticCount = groups.filter((g) => g.mode === "static").length;
                                const label =
                                  staticCount > 0 && dynCount > 0
                                    ? `${groups.length} groups`
                                    : dynCount > 0
                                      ? `${groups.length} dyn groups`
                                      : `${groups.length} groups`;
                                return (
                                  <span
                                    title={`Sidebar Groups: ${groups.map((g) => `${g.label || "Group"} (${g.mode || "static"})`).join(", ")}`}
                                    className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded border max-w-[130px] truncate bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30"
                                  >
                                    <span className="text-[7.5px] text-muted-foreground">groups:</span>
                                    <span className="font-semibold truncate">{label}</span>
                                  </span>
                                );
                              }
                              const navMode = isTopbar
                                ? comp.propMappings?.topbarNavMode || "static"
                                : comp.propMappings?.sidebarNavMode || "dynamic";
                              const navBinding = isTopbar
                                ? comp.propMappings?.topbarNavBinding
                                : comp.propMappings?.sidebarNavBinding;
                              const linksCount = isTopbar
                                ? comp.propMappings?.topbarStaticItems?.length ?? 4
                                : comp.propMappings?.sidebarStaticItems?.length ?? 2;
                              return (
                                <span
                                  title={
                                    navMode === "dynamic"
                                      ? `Dynamic Nav (${navBinding || comp.valueStateName || "navItems"})`
                                      : `Static Nav (${linksCount} links)`
                                  }
                                  className={cn(
                                    "inline-flex items-center gap-0.5 px-1 py-0.2 rounded border max-w-[130px] truncate",
                                    navMode === "dynamic"
                                      ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30"
                                      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
                                  )}
                                >
                                  <span className="text-[7.5px] text-muted-foreground">nav:</span>
                                  <span className="font-semibold truncate">
                                    {navMode === "dynamic"
                                      ? navBinding || comp.valueStateName || "dynamic"
                                      : `${linksCount} links`}
                                  </span>
                                </span>
                              );
                            })()}
                          {displayCompValState &&
                            comp.componentType !== "button" &&
                            comp.componentType !== "sidebar" &&
                            comp.componentType !== "topbar" && (
                              <span
                                title={`Bound to state: ${displayCompValStore ? `${displayCompValStore}.${displayCompValState}` : displayCompValState}`}
                                className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 max-w-[160px] truncate"
                              >
                                <span className="text-[7.5px] text-muted-foreground">val:</span>
                                <span className="font-semibold truncate">
                                  {displayCompValStore
                                    ? `${displayCompValStore}.${displayCompValState}`
                                    : displayCompValState}
                                </span>
                              </span>
                            )}
                          {comp.disabledStateName && (
                            <span
                              title={`Disabled when: ${comp.disabledStateName}`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 max-w-[130px] truncate"
                            >
                              <span className="text-[7.5px] text-muted-foreground">dis:</span>
                              <span className="font-semibold truncate">
                                {comp.disabledStateName}
                              </span>
                            </span>
                          )}
                          {comp.loadingStateName && (
                            <span
                              title={`Loading when: ${comp.loadingStateName}`}
                              className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/30 max-w-[130px] truncate"
                            >
                              <span className="text-[7.5px] text-muted-foreground">load:</span>
                              <span className="font-semibold truncate">
                                {comp.loadingStateName}
                              </span>
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Nested Elements (stacked directly under the group row) */}
                {visibleElements && visibleElements.length > 0 && (
                  <div className="flex flex-col divide-y divide-border/15 bg-muted/10 border-t border-border/20">
                    {visibleElements.map((elEntry) => {
                      const { el, elHandleId, isElConnected, elErrors, hasElError } = elEntry;
                      const ElIcon = COMPONENT_ICON_MAP[el.elementType] || Layout;
                      const elErrorTooltip = elErrors.map((m) => m.message).join("\n");
                      const elStoreRef = extractComponentValueStoreRef(el, el.elementType, section);
                      const displayElValState = elStoreRef?.fieldName || el.valueStateName;
                      const displayElValStore = elStoreRef?.storeName || el.valueStoreName;

                      return (
                        <div
                          key={el.id}
                          onClick={(e) => handleOpenConfig(comp.id, e, el.id)}
                          title={
                            hasElError
                              ? elErrorTooltip
                              : "Click to inspect & edit element prop mappings"
                          }
                          className={cn(
                            "relative group/el flex flex-col gap-1 pl-6 pr-2.5 py-1 hover:bg-muted/30 transition-colors cursor-pointer text-[9.5px] w-full",
                            hasElError && "bg-destructive/10 hover:bg-destructive/15",
                          )}
                        >
                          <Handle
                            type="target"
                            position={Position.Left}
                            id={elHandleId}
                            className={cn(
                              CANVAS_ROW_HANDLE_CLASS,
                              CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                              "!border-2 !border-background !bg-cyan-500 transition-all",
                              isElConnected && CANVAS_HANDLE_CONNECTED_CLASS,
                            )}
                            style={{ top: "50%" }}
                            title={
                              displayElValState
                                ? `Mapped state: ${displayElValStore ? `${displayElValStore}.${displayElValState}` : displayElValState}${isElConnected ? " (connected)" : ""}`
                                : `Drag from StateStore field to map value to ${el.label || el.name || el.elementType}`
                            }
                          />
                          <div className="flex items-center justify-between gap-1.5 min-w-0 w-full">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                              <div className="p-0.5 rounded bg-purple-500/10 text-purple-500 shrink-0">
                                <ElIcon size={9} />
                              </div>
                              <span
                                className={cn(
                                  "font-medium truncate text-[9.5px] transition-colors",
                                  hasElError
                                    ? "text-destructive"
                                    : "text-foreground/90 group-hover/el:text-purple-600 dark:group-hover/el:text-purple-400",
                                )}
                              >
                                {el.label || el.name || "Element"}
                              </span>
                              {hasElError && (
                                <AlertCircle size={9} className="text-destructive shrink-0" />
                              )}
                              <Badge
                                variant="secondary"
                                className="text-[7.5px] px-1 py-0 h-3.5 uppercase font-mono font-normal text-muted-foreground shrink-0"
                              >
                                {el.elementType}
                              </Badge>
                            </div>
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => handleOpenConfig(comp.id, e, el.id)}
                              className="nodrag p-0.5 rounded text-muted-foreground/70 hover:text-foreground hover:bg-secondary opacity-70 group-hover/el:opacity-100 transition-all cursor-pointer shrink-0"
                              title="Configure element properties"
                              aria-label={`Configure ${el.label || el.name || "element"}`}
                            >
                              <Settings size={9} />
                            </button>
                          </div>
                          {renderElementBindingPills(el, el.elementType)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
            </div>
          )}

          {hasUnmappedItems && !searchQuery.trim() && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setShowUnmapped((v) => !v);
              }}
              className={cn(
                "flex items-center justify-center gap-1 py-1 text-[10px] text-muted-foreground hover:text-foreground hover:bg-secondary/30 transition-colors cursor-pointer nodrag",
                isLastSubsection && "rounded-b-[10px]",
              )}
              aria-expanded={showUnmapped}
            >
              {showUnmapped ? (
                <>
                  <ChevronUp size={10} />
                  <span>Hide unmapped ({mappedTopCount} mapped)</span>
                </>
              ) : (
                <>
                  <ChevronDown size={10} />
                  <span>
                    {hiddenTopCount > 0 && hiddenNestedCount > 0
                      ? `Show ${hiddenTopCount} unmapped (+${hiddenNestedCount} nested)`
                      : hiddenTopCount > 0
                        ? `Show ${hiddenTopCount} unmapped`
                        : `Show ${hiddenNestedCount} unmapped nested`}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default SectionComponentBindingsList;
