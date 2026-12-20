import React, { useState, useEffect } from "react";
import { Position, Handle, useUpdateNodeInternals } from "@xyflow/react";
import { AlertCircle, ChevronDown, ChevronRight, Settings, Trash, Plus, Zap } from "lucide-react";
import { BackendNode, Endpoint, UIEventItem, PageSection } from "@/types/canvas";
import type { SectionTypeMismatch } from "@workspace/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_ROW_HANDLE_CLASS,
  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
  CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS,
  getSectionHookInHandle,
} from "@workspace/canvas/constants";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { generateId } from "../../../common";
import { Input } from "@workspace/ui/components/input";
import { SectionActionRow } from "./SectionActionRow";
import { SectionStateObjectsList } from "./SectionStateObjectsList";
import { SectionComponentBindingsList } from "./SectionComponentBindingsList";
import { SectionHooksStrip } from "./SectionHooksStrip";

import { useSectionCollapseStore } from "@/lib/stores/sectionCollapseStore";
import { NodeDeletionDialog } from "../../../../../node-deletion-dialog";

import { StepLink } from "./SectionList";

export interface SectionBlockProps {
  nodeId: string;
  section: PageSection;
  sections: PageSection[];
  isLastSection?: boolean;
  updateSections: (sections: PageSection[]) => void;
  getLinkedEndpoints?: (actionId: string) => StepLink[];
  getLinkedEndpoint?: (actionId: string) => { targetNode: BackendNode; endpoint: Endpoint } | null;
  onTriggerEvent: (triggerInfo: { event: UIEventItem; targetNode: BackendNode; endpoint: Endpoint }) => void;
  isEditingName?: boolean;
  onStartEditName?: () => void;
  onFinishEditName?: () => void;
  typeMismatches?: SectionTypeMismatch[];
}

export const SectionBlock = ({
  nodeId,
  section,
  sections,
  isLastSection,
  updateSections,
  getLinkedEndpoints,
  getLinkedEndpoint,
  onTriggerEvent,
  isEditingName: isEditingNameProp,
  onStartEditName,
  onFinishEditName,
  typeMismatches = [],
}: SectionBlockProps) => {
  const resolveLinkedEndpoints = (actionId: string): StepLink[] => {
    if (getLinkedEndpoints) return getLinkedEndpoints(actionId);
    if (getLinkedEndpoint) {
      const ep = getLinkedEndpoint(actionId);
      if (ep) {
        return [
          {
            step: 1,
            label: "1",
            edgeId: "",
            targetNode: ep.targetNode,
            endpoint: ep.endpoint,
          },
        ];
      }
    }
    return [];
  };

  const isCollapsed = useSectionCollapseStore((s) =>
    s.isSectionCollapsed(nodeId, section.id),
  );
  const setSectionCollapsed = useSectionCollapseStore((s) => s.setSectionCollapsed);
  const toggleSectionCollapsed = useSectionCollapseStore(
    (s) => s.toggleSectionCollapsed,
  );
  const deleteSectionCollapseState = useSectionCollapseStore(
    (s) => s.deleteSectionCollapseState,
  );

  const isOpen = !isCollapsed;
  const [internalIsEditingName, setInternalIsEditingName] = useState(
    !section.name || section.name.trim() === "" || Boolean(isEditingNameProp),
  );
  const isEditingName = isEditingNameProp !== undefined ? isEditingNameProp : internalIsEditingName;

  const setIsEditingName = (val: boolean) => {
    setInternalIsEditingName(val);
    if (val) {
      onStartEditName?.();
    } else {
      onFinishEditName?.();
    }
  };

  const [sectionName, setSectionName] = useState(section.name || "");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const isFinishedRef = React.useRef(false);

  useEffect(() => {
    if (isEditingName) {
      isFinishedRef.current = false;
      setSectionName(section.name || "");
      const focus = () => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      };
      focus();
      const raf = requestAnimationFrame(focus);
      const timer = setTimeout(focus, 50);
      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      };
    }
  }, [isEditingName]);

  useEffect(() => {
    if (!isEditingName) {
      setSectionName(section.name || "");
    }
  }, [section.name, isEditingName]);

  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    if (typeof updateNodeInternals === "function") {
      updateNodeInternals(nodeId);
    }
  }, [isOpen, section.actions, section.stateObjects, section.hookRefs, nodeId, updateNodeInternals]);

  const setActiveConfigItem = useBackendCanvasStore((s) => s.setActiveConfigItem);

  const handleDeleteSection = () => {
    deleteSectionCollapseState(nodeId, section.id);
    const store = useBackendCanvasStore.getState();
    const actionIds = new Set(section.actions.map((act) => act.id));

    const matchingEdges = store.edges.filter((e) => {
      if (e.source === nodeId) {
        if (e.sourceHandle?.startsWith("events-")) {
          const actId = e.sourceHandle.replace(/^events-/, "");
          if (actionIds.has(actId)) return true;
        }
      }
      if (e.target === nodeId) {
        if (e.targetHandle?.startsWith("section-state-in-")) {
          const secPrefix = `section-state-in-${section.id}-`;
          if (e.targetHandle.startsWith(secPrefix)) return true;
        }
        const actionMatch = e.targetHandle?.replace(
          /^(?:event-in-|pageload-in-|mount-in-|onmount-in-|unmount-in-|interval-in-|effect-in-|sse-in-|websocket-in-|webrtc-in-)/,
          "",
        );
        if (actionMatch && actionIds.has(actionMatch)) return true;
      }
      return false;
    });

    matchingEdges.forEach((edge) => {
      const otherNodeId = edge.source === nodeId ? edge.target : edge.source;
      const otherNode = store.nodes.find((n) => n.id === otherNodeId);
      store.deleteEdge(edge.id);
      if (otherNode && otherNode.type === "page_ref") {
        const remaining = store.edges.filter(
          (ed) => ed.target === otherNode.id && ed.id !== edge.id,
        );
        if (remaining.length === 0) store.deleteNode(otherNode.id);
      }
    });

    const updated = sections.filter((s) => s.id !== section.id);
    updateSections(updated);
  };

  const handleDiscardSection = () => {
    setIsEditingName(false);
    handleDeleteSection();
  };

  const handleCancel = () => {
    if (isFinishedRef.current) return;
    isFinishedRef.current = true;
    if (!section.name || section.name.trim() === "") {
      handleDiscardSection();
    } else {
      setSectionName(section.name);
      setIsEditingName(false);
    }
  };

  const handleSaveOrDiscard = () => {
    if (isFinishedRef.current) return;
    isFinishedRef.current = true;
    const trimmed = sectionName.trim();
    if (!trimmed) {
      if (!section.name || section.name.trim() === "") {
        handleDiscardSection();
      } else {
        setSectionName(section.name);
        setIsEditingName(false);
      }
      return;
    }

    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, name: trimmed } : s,
    );
    updateSections(updated);
    setIsEditingName(false);
  };

  const handleToggleRenderMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    const currentMode = section.renderMode || "server";
    const nextMode = currentMode === "server" ? "client" : "server";
    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, renderMode: nextMode as "server" | "client" } : s,
    );
    updateSections(updated);
  };

  const handleCycleLoadStrategy = (e: React.MouseEvent) => {
    e.stopPropagation();
    const current = section.loadStrategy || "eager";
    const cycleMap: Record<string, "eager" | "dynamic" | "dynamic-no-ssr"> = {
      eager: "dynamic",
      dynamic: "dynamic-no-ssr",
      "dynamic-no-ssr": "eager",
    };
    const nextStrategy = cycleMap[current] || "eager";
    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, loadStrategy: nextStrategy } : s,
    );
    updateSections(updated);
  };

  const handleAddAction = (e: React.MouseEvent) => {
    e.stopPropagation();
    const newId = generateId();
    const newAction: UIEventItem = {
      id: newId,
      name: "",
      event: "click",
    };
    const updated = sections.map((s) =>
      s.id === section.id ? { ...s, actions: [...s.actions, newAction] } : s,
    );
    updateSections(updated);
    setSectionCollapsed(nodeId, section.id, false);
    setEditingActionId(newId);
  };

  const renderMode = section.renderMode || "server";
  const loadStrategy = section.loadStrategy || "eager";
  const hasTypeMismatch = typeMismatches.length > 0;
  const mismatchTooltip = typeMismatches.map((m) => m.message).join("\n");

  return (
    <div
      className={cn(
        "flex flex-col border-b last:border-b-0 bg-card/60",
        hasTypeMismatch && "bg-destructive/[0.04] ring-1 ring-inset ring-destructive/50",
        isLastSection && "rounded-b-[10px]",
      )}
    >
      {/* Section Header */}
      <div
        className={cn(
          "px-2.5 py-1.5 bg-secondary/30 hover:bg-secondary/50 flex items-center justify-between gap-1.5 cursor-pointer nodrag select-none transition-colors group/sec relative",
          hasTypeMismatch && "bg-destructive/10 hover:bg-destructive/15 border-b border-destructive/25",
          isLastSection && !isOpen && "rounded-b-[10px]",
        )}
        onClick={() => toggleSectionCollapsed(nodeId, section.id)}
      >
        {/* Collapsed Handles: keep edges anchored to the section header when collapsed */}
        {!isOpen && (
          <>
            {(section.hookRefs || []).map((ref) => (
              <Handle
                key={`collapsed-hook-${ref.hookId}`}
                type="target"
                position={Position.Left}
                id={getSectionHookInHandle(section.id, ref.hookId)}
                className={cn(
                  CANVAS_ROW_HANDLE_CLASS,
                  CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS,
                  "!border-2 !border-background",
                  ref.hookScope === "app" ? "!bg-amber-500" : "!bg-sky-500",
                )}
                style={{ top: "50%" }}
              />
            ))}
            {section.actions.map((act) => {
              const evtStr = act.event || "";
              const evtLower = evtStr.toLowerCase();
              const isMount = evtStr === "mount" || evtStr === "pageLoad" || evtStr === "onMount";
              const isPageLoad = isMount;
              const isUnmount = evtStr === "unmount";
              const isInterval = evtStr === "interval";
              const isEffect = evtStr === "effect" || evtStr === "paramChange" || evtStr === "visibilityChange" || evtStr === "beforeUnload";
              const isSse =
                evtStr === "sse" || evtStr === "sseMessage" || evtLower === "sse";
              const isWebsocket =
                evtStr === "websocket" ||
                evtStr === "ws" ||
                evtStr === "websocketMessage" ||
                evtLower === "websocket" ||
                evtLower === "ws";
              const isWebrtc = evtStr === "webrtc" || evtLower === "webrtc";

              return (
                <React.Fragment key={act.id}>
                  {/* Right outgoing event handle */}
                  <Handle
                    type="source"
                    position={Position.Right}
                    id={`events-${act.id}`}
                    className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_RIGHT_OFFSET_CLASS)}
                    style={{ top: "50%" }}
                  />

                  {/* Protocol / Inbound Left handles */}
                  {isPageLoad && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`pageload-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-emerald-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isUnmount && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`unmount-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-rose-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isInterval && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`interval-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-amber-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isEffect && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`effect-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-violet-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isSse && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`sse-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-amber-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isWebsocket && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`websocket-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-cyan-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {isWebrtc && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`webrtc-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-purple-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                  {!isPageLoad && !isUnmount && !isInterval && !isEffect && !isSse && !isWebsocket && !isWebrtc && (
                    <Handle
                      type="target"
                      position={Position.Left}
                      id={`event-in-${act.id}`}
                      className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-indigo-500")}
                      style={{ top: "50%" }}
                    />
                  )}
                </React.Fragment>
              );
            })}

            {/* Collapsed State Handles: keep store & shared hook state edges anchored when collapsed */}
            {section.stateObjects
              ?.filter((st) => !st.hookNodeId?.startsWith("local:section:"))
              .map((st) => (
                <Handle
                  key={`collapsed-state-${st.id}`}
                  type="target"
                  position={Position.Left}
                  id={`section-state-in-${section.id}-${st.id}`}
                  className={cn(CANVAS_ROW_HANDLE_CLASS, CANVAS_ROW_HANDLE_LEFT_OFFSET_CLASS, "!bg-purple-500")}
                  style={{ top: "50%" }}
                  title={`State subscription: ${st.name} from store ${st.storeName || ""}`}
                />
              ))}
          </>
        )}

        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            className="p-0.5 text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              toggleSectionCollapsed(nodeId, section.id);
            }}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>

          {isEditingName ? (
            <Input
              ref={inputRef}
              value={sectionName}
              onChange={(e) => setSectionName(e.target.value)}
              placeholder="Section name"
              className="h-5 text-xs px-1 py-0 bg-background"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSaveOrDiscard();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  handleCancel();
                }
              }}
              onBlur={handleSaveOrDiscard}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span
              className="text-[11px] font-semibold text-foreground truncate hover:text-indigo-400 cursor-pointer"
              title="Click to expand/collapse, double-click to rename"
              onDoubleClick={(e) => {
                e.stopPropagation();
                setIsEditingName(true);
              }}
            >
              {section.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {hasTypeMismatch && (
            <span
              className="flex items-center gap-0.5 text-[8px] font-mono font-semibold px-1 py-0.2 rounded border bg-destructive/15 text-destructive border-destructive/40"
              title={mismatchTooltip}
            >
              <AlertCircle size={9} className="shrink-0 animate-pulse" />
              {typeMismatches.length}
            </span>
          )}
          {/* Render Mode Badge: Server / Client */}
          <button
            type="button"
            onClick={handleToggleRenderMode}
            className={cn(
              "text-[8px] font-mono px-1 py-0.2 rounded border transition-colors cursor-pointer",
              renderMode === "server"
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30",
            )}
            title={`Render Mode: ${renderMode} (Click to toggle)`}
          >
            {renderMode}
          </button>

          {/* Load Strategy Badge: eager / dynamic / no-ssr */}
          <button
            type="button"
            onClick={handleCycleLoadStrategy}
            className={cn(
              "text-[8px] font-mono px-1 py-0.2 rounded border transition-colors cursor-pointer",
              loadStrategy === "eager"
                ? "bg-secondary text-muted-foreground border-border/50"
                : loadStrategy === "dynamic"
                  ? "bg-blue-500/10 text-blue-500 border-blue-500/30"
                  : "bg-amber-500/10 text-amber-500 border-amber-500/30",
            )}
            title={`Load Strategy: ${loadStrategy} (Click to cycle eager/dynamic/no-ssr)`}
          >
            {loadStrategy === "dynamic-no-ssr" ? "no-ssr" : loadStrategy}
          </button>

          {/* Store States Count Badge */}
          {Boolean(section.stateObjects?.length) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveConfigItem({
                  type: "pageSection",
                  id: section.id,
                  nodeId,
                  initialTab: "state",
                });
              }}
              className="text-[8px] font-mono px-1 py-0.2 rounded border bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 border-cyan-500/30 font-medium cursor-pointer transition-colors"
              title={`${section.stateObjects!.length} state variable${section.stateObjects!.length === 1 ? "" : "s"} rendered (Click to configure state)`}
            >
              {section.stateObjects!.length} {section.stateObjects!.length === 1 ? "state" : "states"}
            </button>
          )}

          {/* Local useState Count Badge */}
          {Boolean(section.states?.length) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveConfigItem({
                  type: "pageSection",
                  id: section.id,
                  nodeId,
                  initialTab: "state",
                });
              }}
              className="text-[8px] font-mono px-1 py-0.2 rounded border bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 border-purple-500/30 font-medium cursor-pointer transition-colors"
              title={`${section.states!.length} state variable${section.states!.length === 1 ? "" : "s"} defined (Click to configure state)`}
            >
              {section.states!.length} {section.states!.length === 1 ? "local state" : "local states"}
            </button>
          )}

          {/* Local Section Hooks Count Badge (shared hookRefs + localHooks) */}
          {(() => {
            const totalHooks =
              (section.localHooks?.length || 0) + (section.hookRefs?.length || 0);
            if (totalHooks === 0) return null;
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveConfigItem({
                    type: "pageSection",
                    id: section.id,
                    nodeId,
                    initialTab: "hooks",
                  });
                }}
                className="text-[8px] font-mono px-1 py-0.2 rounded border bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-400 border-violet-500/30 font-medium cursor-pointer transition-colors"
                title={`${totalHooks} hook${totalHooks === 1 ? "" : "s"} in this section (Click to configure)`}
              >
                {totalHooks} {totalHooks === 1 ? "hook" : "hooks"}
              </button>
            );
          })()}

          {/* Add Action to section */}
          <button
            type="button"
            onClick={handleAddAction}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Add action"
          >
            <Plus size={11} />
          </button>

          {/* Section Settings Gear */}
          <button
            type="button"
            onClick={() =>
              setActiveConfigItem({
                type: "pageSection",
                id: section.id,
                nodeId,
              })
            }
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Configure section"
          >
            <Settings size={11} />
          </button>

          {/* Delete Section */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDeleteDialogOpen(true);
            }}
            className="p-1 rounded text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
            title="Delete section"
          >
            <Trash size={11} />
          </button>
        </div>
      </div>

      {/* Section Body: Subsections for Rendered State & Actions */}
      {isOpen && (
        <div
          className={cn(
            "flex flex-col bg-background/40",
            isLastSection && "rounded-b-[10px]",
          )}
        >
          {hasTypeMismatch && (
            <div className="px-2.5 py-1.5 bg-destructive/10 border-b border-destructive/25 flex flex-col gap-0.5 text-[10px] text-destructive leading-tight nodrag">
              {typeMismatches.map((m, idx) => (
                <div key={`${m.kind}-${m.itemId || idx}`} className="flex items-start gap-1.5">
                  <AlertCircle size={11} className="shrink-0 mt-0.5 text-destructive" />
                  <span>{m.message}</span>
                </div>
              ))}
            </div>
          )}
          {/* Subsection 1: Render State (Zustand & Hooks) */}
          <SectionStateObjectsList
            nodeId={nodeId}
            section={section}
            sections={sections}
            updateSections={updateSections}
            typeMismatches={typeMismatches.filter((m) => m.kind === "state")}
          />

          {/* Compact Hook Mapping Strip (shared App/Zone hookRefs + section-local hooks) */}
          <SectionHooksStrip
            nodeId={nodeId}
            section={section}
            sections={sections}
            updateSections={updateSections}
          />

          {/* Subsection 2: Actions & Triggers */}
          <div className="flex flex-col">
            <div className="px-2.5 py-1 bg-amber-500/[0.04] border-b border-border/30 flex items-center justify-between text-[9px] select-none">
              <div className="flex items-center gap-1.5 font-semibold text-foreground/80">
                <Zap size={11} className="text-amber-500 shrink-0" />
                <span className="uppercase tracking-wider text-[8px] font-bold">
                  Actions & Triggers
                </span>
                {Boolean(section.actions.length) && (
                  <span className="text-[8px] font-mono text-muted-foreground">
                    ({section.actions.length})
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddAction}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[8px] font-semibold transition-colors cursor-pointer"
                title="Add action to this section"
              >
                <Plus size={9} />
              </button>
            </div>

            {/* Action Rows */}
            {section.actions.length === 0 ? (
              <div className="py-1.5 px-2 flex items-center justify-between rounded bg-muted/10 border border-dashed border-border/50 text-[9px] text-muted-foreground/70 mx-2.5 my-1.5">
                <span>No actions defined for this section.</span>
                <button
                  type="button"
                  onClick={handleAddAction}
                  className="text-amber-600 dark:text-amber-400 hover:underline cursor-pointer font-medium"
                >
                  + Add action
                </button>
              </div>
            ) : (
              section.actions.map((act) => (
                <SectionActionRow
                  key={act.id}
                  nodeId={nodeId}
                  sectionId={section.id}
                  action={act}
                  sections={sections}
                  updateSections={updateSections}
                  getLinkedEndpoints={resolveLinkedEndpoints}
                  onTriggerEvent={onTriggerEvent}
                  typeMismatches={typeMismatches.filter(
                    (m) =>
                      m.kind === "action" &&
                      (m.itemId === act.id || (!m.itemId && m.itemName === act.name)),
                  )}
                  isEditing={editingActionId === act.id}
                  onStartEdit={() => setEditingActionId(act.id)}
                  onFinishEdit={() => {
                    if (editingActionId === act.id) {
                      setEditingActionId(null);
                    }
                  }}
                />
              ))
            )}

            {/* Add Action button at bottom */}
            {section.actions.length > 0 && (
              <button
                type="button"
                onClick={handleAddAction}
                className={cn(
                  "flex items-center justify-center gap-1 py-1 text-[10px] text-muted-foreground hover:text-foreground hover:bg-secondary/30 transition-colors cursor-pointer nodrag",
                )}
              >
                <Plus size={10} /> Add action
              </button>
            )}
          </div>

          {/* Subsection 3: UI Components & Bindings */}
          <SectionComponentBindingsList
            nodeId={nodeId}
            section={section}
            sections={sections}
            updateSections={updateSections}
            typeMismatches={typeMismatches.filter((m) => m.kind === "component")}
            isLastSubsection={isLastSection}
          />
        </div>
      )}

      {/* Detailed Section Deletion Dialog */}
      <NodeDeletionDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        deletionTarget={{
          type: "section",
          nodeId,
          section,
          onConfirm: handleDeleteSection,
        }}
      />
    </div>
  );
};
