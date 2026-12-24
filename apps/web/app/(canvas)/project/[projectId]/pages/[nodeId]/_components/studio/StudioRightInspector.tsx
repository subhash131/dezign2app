"use client";

import React, { useState } from "react";
import {
  DesignStyleConfig,
  PageSection,
  RealtimeConnection,
  SectionComponentBinding,
  SectionTypeMismatch,
  StudioBreakpoint,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
  StudioNodeLayoutPatch,
  UIEventItem,
  findStudioNodeById,
  groupStudioNodesInFrame,
  isSidebarStudioNode,
  resolveNodeEffectiveLayout,
} from "@workspace/canvas";
import { ScrollArea } from "@workspace/ui/components/scroll-area";
import { cn } from "@workspace/ui/lib/utils";
import type { AppRouterTreeEntry } from "./studioLayoutUtils";
import type {
  StudioCatalogDataOption,
  StudioDataAndFunctionCatalog,
} from "./studioCatalog";
import {
  patchLayoutForViewport,
  resetViewportOverrides,
} from "./inspector/inspectorLayoutUtils";
import { InspectorMultiSelectPanel } from "./inspector/InspectorMultiSelectPanel";
import { InspectorHeader, type InspectorTab } from "./inspector/InspectorHeader";
import { InspectorAlignmentStrip } from "./inspector/InspectorAlignmentStrip";
import { InspectorStyleTab } from "./inspector/InspectorStyleTab";
import { InspectorDataTab } from "./inspector/InspectorDataTab";
import { InspectorMotionTab } from "./inspector/InspectorMotionTab";

export interface StudioRightInspectorProps {
  selectedNode: StudioNode | null;
  selectedNodeIds?: string[];
  studioRoot?: StudioFrameNode;
  isRootNode: boolean;
  viewport: StudioBreakpoint;
  sections: PageSection[];
  appRouterEntries?: AppRouterTreeEntry[];
  catalog?: StudioDataAndFunctionCatalog;
  realtimeConnections?: RealtimeConnection[];
  typeMismatches?: SectionTypeMismatch[];
  previewStateValues?: Record<string, unknown>;
  onChangePreviewStateValue?: (stateName: string, value: unknown) => void;
  onEnsureStateSubscribed?: (opt: StudioCatalogDataOption) => void;
  onCreateSectionAction?: (name: string, event: string) => UIEventItem | null;
  onEditActionFlow?: (actionId: string) => void;
  onOpenDataAndActions?: (subTab: "data" | "actions") => void;
  onOpenGenerateFromEndpoint?: () => void;
  onSelectNode?: (nodeId: string, options?: { toggle?: boolean }) => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteSelection?: (nodeIds: string[]) => void;
  onDuplicateNode: (nodeId: string) => void;
  onWrapInFrame: (nodeId: string, display?: StudioFrameDisplay) => void;
  onGroupSelection?: (nodeIds: string[], display?: StudioFrameDisplay) => void;
  onUnwrapFrame: (frameId: string) => void;
  onOpenOverlayArtboard: (nodeId: string) => void;
  onSaveAsCustomComponent: (binding: SectionComponentBinding) => void;
  requestedTab?: { tab: InspectorTab; version: number };
  className?: string;
}

export function StudioRightInspector({
  selectedNode,
  selectedNodeIds = [],
  studioRoot,
  isRootNode,
  viewport,
  sections,
  appRouterEntries = [],
  catalog,
  realtimeConnections = [],
  typeMismatches = [],
  previewStateValues,
  onChangePreviewStateValue,
  onEnsureStateSubscribed,
  onCreateSectionAction,
  onEditActionFlow,
  onOpenDataAndActions,
  onOpenGenerateFromEndpoint,
  onSelectNode,
  onUpdateNode,
  onDeleteNode,
  onDeleteSelection,
  onDuplicateNode,
  onWrapInFrame,
  onGroupSelection,
  onUnwrapFrame,
  onOpenOverlayArtboard,
  onSaveAsCustomComponent,
  requestedTab,
  className,
}: StudioRightInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>("style");

  const prevRequestedTabVersionRef = React.useRef(requestedTab?.version ?? 0);
  React.useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab.version !== prevRequestedTabVersionRef.current) {
      prevRequestedTabVersionRef.current = requestedTab.version;
      setTab(requestedTab.tab);
    }
  }, [requestedTab]);

  const parentOwner = React.useMemo(() => {
    if (!studioRoot || !selectedNode || selectedNode.id === studioRoot.id) return null;
    const findDirectOwner = (cur: StudioNode): StudioNode | null => {
      if (cur.nodeType === "frame") {
        for (const child of cur.children) {
          if (child.id === selectedNode.id) return cur;
          const nested = findDirectOwner(child);
          if (nested) return nested;
        }
      } else if (cur.nodeType === "component" && cur.slots) {
        for (const slotFrame of Object.values(cur.slots)) {
          if (slotFrame.id === selectedNode.id) return cur;
          const nested = findDirectOwner(slotFrame);
          if (nested) return nested;
        }
      }
      return null;
    };
    return findDirectOwner(studioRoot);
  }, [studioRoot, selectedNode]);

  const multiSelectedNodes = React.useMemo(() => {
    if (!studioRoot || selectedNodeIds.length <= 1) return [];
    return selectedNodeIds
      .map((id) => findStudioNodeById(studioRoot, id))
      .filter((n): n is StudioNode => Boolean(n));
  }, [studioRoot, selectedNodeIds]);

  const multiGroupCheck = React.useMemo(() => {
    if (!studioRoot || selectedNodeIds.length <= 1) return null;
    return groupStudioNodesInFrame(studioRoot, selectedNodeIds, "stack-v");
  }, [studioRoot, selectedNodeIds]);

  if (multiSelectedNodes.length > 1) {
    return (
      <InspectorMultiSelectPanel
        multiSelectedNodes={multiSelectedNodes}
        selectedNodeIds={selectedNodeIds}
        multiGroupCheck={multiGroupCheck}
        onSelectNode={onSelectNode}
        onGroupSelection={onGroupSelection}
        onDeleteSelection={onDeleteSelection}
        className={className}
      />
    );
  }

  if (!selectedNode) {
    return (
      <aside
        className={cn(
          "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 p-4 flex items-center justify-center text-xs text-muted-foreground text-center",
          className,
        )}
      >
        Select a Frame, Stack, or Component on the canvas to inspect its Framer layout &amp; Next.js props.
      </aside>
    );
  }

  const effective = resolveNodeEffectiveLayout(selectedNode, viewport);
  const style: DesignStyleConfig = selectedNode.style || {};
  const hasOverrideOnViewport =
    viewport === "tablet"
      ? Boolean(
          selectedNode.responsive?.tablet &&
            Object.keys(selectedNode.responsive.tablet).length > 0,
        )
      : viewport === "mobile"
        ? Boolean(
            selectedNode.responsive?.mobile &&
              Object.keys(selectedNode.responsive.mobile).length > 0,
          )
        : false;

  const handlePatchLayout = (patch: StudioNodeLayoutPatch) =>
    patchLayoutForViewport(selectedNode, viewport, patch, onUpdateNode);

  const handleResetViewportOverrides = () =>
    resetViewportOverrides(selectedNode, viewport, onUpdateNode);

  const handlePatchStyle = (patch: Partial<DesignStyleConfig>) => {
    onUpdateNode(selectedNode.id, { style: { ...style, ...patch } });
  };

  const allStateObjects = sections.flatMap((s) => s.stateObjects || []);
  const isSidebarNode = isSidebarStudioNode(selectedNode);

  return (
    <aside
      className={cn(
        "w-72 h-full shrink-0 border-l border-sidebar-border bg-sidebar/90 flex flex-col min-h-0 overflow-hidden select-none",
        className,
      )}
    >
      <InspectorHeader
        selectedNode={selectedNode}
        parentOwner={parentOwner}
        isRootNode={isRootNode}
        viewport={viewport}
        effectiveFrameLayout={effective.frameLayout}
        hasOverrideOnViewport={hasOverrideOnViewport}
        tab={tab}
        onTabChange={setTab}
        onSelectNode={onSelectNode}
        onDuplicateNode={onDuplicateNode}
        onDeleteNode={onDeleteNode}
        onResetViewportOverrides={handleResetViewportOverrides}
      />

      {selectedNode.nodeType === "frame" && effective.frameLayout && (
        <InspectorAlignmentStrip
          frameLayout={effective.frameLayout}
          onPatchLayout={handlePatchLayout}
        />
      )}

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3 pb-10">
          {tab === "style" && (
            <InspectorStyleTab
              selectedNode={selectedNode}
              isRootNode={isRootNode}
              isSidebarNode={isSidebarNode}
              effectiveBox={effective.box}
              effectiveFrameLayout={effective.frameLayout}
              style={style}
              allStateObjects={allStateObjects}
              appRouterEntries={appRouterEntries}
              onSwitchToDataTab={() => setTab("data")}
              onUpdateNode={onUpdateNode}
              onPatchLayout={handlePatchLayout}
              onPatchStyle={handlePatchStyle}
              onWrapInFrame={onWrapInFrame}
              onUnwrapFrame={onUnwrapFrame}
              onOpenOverlayArtboard={onOpenOverlayArtboard}
              onSaveAsCustomComponent={onSaveAsCustomComponent}
            />
          )}

          {tab === "data" && (
            <InspectorDataTab
              selectedNode={selectedNode}
              studioRoot={studioRoot}
              isRootNode={isRootNode}
              sections={sections}
              appRouterEntries={appRouterEntries}
              catalog={catalog}
              realtimeConnections={realtimeConnections}
              typeMismatches={typeMismatches}
              previewStateValues={previewStateValues}
              onChangePreviewStateValue={onChangePreviewStateValue}
              onEnsureStateSubscribed={onEnsureStateSubscribed}
              onCreateSectionAction={onCreateSectionAction}
              onEditActionFlow={onEditActionFlow}
              onOpenDataAndActions={onOpenDataAndActions}
              onOpenGenerateFromEndpoint={onOpenGenerateFromEndpoint}
              onUpdateNode={onUpdateNode}
              onSelectNode={onSelectNode}
            />
          )}

          {tab === "motion" && (
            <InspectorMotionTab
              selectedNode={selectedNode}
              onUpdateNode={onUpdateNode}
            />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
