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
}) => {
  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);
  const edges = useBackendCanvasStore((s) => s.edges);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const componentBindings = section.componentBindings || [];

  const visibleBindings = useMemo(() => {
    if (!searchQuery.trim()) return componentBindings;
    const q = searchQuery.toLowerCase().trim();
    return componentBindings.filter((c) => {
      const matchesSelf =
        (c.label || "").toLowerCase().includes(q) ||
        (c.name || "").toLowerCase().includes(q) ||
        (c.componentType || "").toLowerCase().includes(q) ||
        (c.valueStateName || "").toLowerCase().includes(q) ||
        (c.actionName || "").toLowerCase().includes(q);
      if (matchesSelf) return true;
      return (c.elements || []).some(
        (el) =>
          (el.label || "").toLowerCase().includes(q) ||
          (el.name || "").toLowerCase().includes(q) ||
          (el.elementType || "").toLowerCase().includes(q) ||
          (el.valueStateName || "").toLowerCase().includes(q) ||
          (el.actionName || "").toLowerCase().includes(q),
      );
    });
  }, [componentBindings, searchQuery]);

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

    if (!visBadge && !item.actionId && !hasValueState && !item.disabledStateName) {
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
      <div className="px-2.5 py-1 bg-purple-500/[0.04] border-b border-border/30 flex items-center justify-between text-[9px] select-none">
        <div className="flex items-center gap-1.5 font-semibold text-foreground/80">
          <Layers size={11} className="text-purple-500 shrink-0" />
          <span className="uppercase tracking-wider text-[8px] font-bold text-purple-600 dark:text-purple-400">
            UI Components &amp; Bindings
          </span>
          {Boolean(componentBindings.length) && (
            <span className="text-[8px] font-mono text-muted-foreground">
              (
              {visibleBindings.length !== componentBindings.length
                ? `${visibleBindings.length}/${componentBindings.length}`
                : componentBindings.length}
              )
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 nodrag">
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
      ) : visibleBindings.length === 0 ? (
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
        <div className="flex flex-col divide-y divide-border/20">
          {visibleBindings.map((comp: SectionComponentBinding) => {
            const Icon = COMPONENT_ICON_MAP[comp.componentType] || Layout;
            const boundAction = section.actions.find((a) => a.id === comp.actionId);
            const compErrors = typeMismatches.filter(
              (m) =>
                m.itemId === comp.id ||
                (!m.itemId && m.itemName === (comp.name || comp.componentType)),
            );
            const hasCompError = compErrors.length > 0;
            const compErrorTooltip = compErrors.map((m) => m.message).join("\n");
            const nestedElements = comp.elements && comp.elements.length > 1 ? comp.elements : null;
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
            const compHandleId = getSectionComponentInHandle(section.id, comp.id);
            const isCompConnected = edges.some(
              (e) => e.target === nodeId && e.targetHandle === compHandleId,
            );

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
                          {nestedElements.length} elements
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
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Nested Elements (stacked directly under the group row) */}
                {nestedElements && (
                  <div className="flex flex-col divide-y divide-border/15 bg-muted/10 border-t border-border/20">
                    {nestedElements.map((el) => {
                      const ElIcon = COMPONENT_ICON_MAP[el.elementType] || Layout;
                      const elErrors = typeMismatches.filter(
                        (m) =>
                          m.itemId === el.id ||
                          (!m.itemId && m.itemName === (el.name || el.elementType)),
                      );
                      const hasElError = elErrors.length > 0;
                      const elErrorTooltip = elErrors.map((m) => m.message).join("\n");
                      const elStoreRef = extractComponentValueStoreRef(el, el.elementType, section);
                      const displayElValState = elStoreRef?.fieldName || el.valueStateName;
                      const displayElValStore = elStoreRef?.storeName || el.valueStoreName;
                      const elHandleId = getSectionComponentInHandle(section.id, comp.id, el.id);
                      const isElConnected = edges.some(
                        (e) => e.target === nodeId && e.targetHandle === elHandleId,
                      );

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
    </div>
  );
};

export default SectionComponentBindingsList;
