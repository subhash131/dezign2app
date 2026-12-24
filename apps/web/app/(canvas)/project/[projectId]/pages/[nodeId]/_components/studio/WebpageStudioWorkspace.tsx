"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SectionComponentBinding,
  StudioFrameNode,
  findStudioNodeById,
  pageRouteToUrl,
  parsePageRoute,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Database, Palette, SlidersHorizontal } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { StudioLeftPanel } from "./StudioLeftPanel";
import { StudioDesignStage } from "./StudioDesignStage";
import { StudioRightInspector } from "./StudioRightInspector";
import { StudioThemeSidebar } from "./StudioThemeSidebar";
import { StudioDataAndActionsPanel } from "./StudioDataAndActionsPanel";
import { StudioActionFlowDialog } from "./StudioActionFlowDialog";
import { CustomComponentDialog } from "./CustomComponentDialog";
import { GenerateFormFromEndpointDialog } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-component-config";
import type { ActiveStudioDrag } from "./studioInteractions";
import {
  LEFT_SIDEBAR_DEFAULT_WIDTH,
  LEFT_SIDEBAR_MAX_WIDTH,
  LEFT_SIDEBAR_MIN_WIDTH,
  RIGHT_SIDEBAR_DEFAULT_WIDTH,
  RIGHT_SIDEBAR_MAX_WIDTH,
  RIGHT_SIDEBAR_MIN_WIDTH,
  STUDIO_GENERATED_DIR,
  WebpageStudioWorkspaceProps,
} from "./workspace/constants";
import { ResizableStudioSidebar } from "./workspace/ResizableStudioSidebar";
import { StudioWorkspaceToolbar } from "./workspace/StudioWorkspaceToolbar";
import { DevicePreviewToolbar } from "./workspace/DevicePreviewToolbar";
import { useStudioPreviewState } from "./workspace/useStudioPreviewState";
import { useStudioPersistence } from "./workspace/useStudioPersistence";
import { useStudioTreeMutations } from "./workspace/useStudioTreeMutations";
import { useStudioCompilerSync } from "./workspace/useStudioCompilerSync";
import { useStudioKeyboardShortcuts } from "./workspace/useStudioKeyboardShortcuts";

export { STUDIO_GENERATED_DIR };

export function WebpageStudioWorkspace({
  projectId,
  projectName,
  pageNode,
  webAppNode,
  allNodes,
  allEdges,
  outputDir,
  onFilesSynced,
  externalStudioSyncVersion,
  onActiveTargetChange,
  onViewportChange,
  highlightedNodeId = null,
  selectedNodeIdOverride = null,
  onStudioTreeChange,
}: WebpageStudioWorkspaceProps) {
  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const events = useBackendCanvasStore((s) => s.events);

  // Active Next.js App Router target node (can switch in-place between Layouts and Pages)
  const [activeTargetNodeId, setActiveTargetNodeId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const match = window.location.pathname.match(/\/pages\/([^/]+)/);
        if (match?.[1]) {
          const urlNodeId = decodeURIComponent(match[1]);
          if (allNodes.some((n) => n.id === urlNodeId)) {
            return urlNodeId;
          }
        }
      } catch {
        // Ignore malformed URL segments
      }
    }
    return pageNode.id;
  });

  const prevPageNodeIdRef = useRef(pageNode.id);
  useEffect(() => {
    if (prevPageNodeIdRef.current !== pageNode.id) {
      prevPageNodeIdRef.current = pageNode.id;
      setActiveTargetNodeId(pageNode.id);
    }
  }, [pageNode.id]);

  // Keep the browser URL in sync with the active in-place target page/layout
  // without triggering a Next.js route navigation or component remount.
  useEffect(() => {
    if (typeof window === "undefined" || !activeTargetNodeId) return;
    const targetPath = `/project/${encodeURIComponent(projectId)}/pages/${encodeURIComponent(activeTargetNodeId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(
        window.history.state,
        "",
        `${targetPath}${window.location.search}${window.location.hash}`,
      );
    }
  }, [projectId, activeTargetNodeId]);

  // Selection & overlay state
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const selectedNodeIdsRef = useRef<string[]>(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;
  const [activeOverlayNodeId, setActiveOverlayNodeId] = useState<string | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActiveStudioDrag | null>(null);

  // Sidebar & dialog UI state
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);
  const [rightSidebarMode, setRightSidebarMode] = useState<"inspector" | "logic" | "theme">("inspector");
  const [logicSubTab, setLogicSubTab] = useState<"data" | "actions">("data");
  const [requestedInspectorTab, setRequestedInspectorTab] = useState<
    { tab: "style" | "data" | "motion"; version: number } | undefined
  >(undefined);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [generateEndpointOpen, setGenerateEndpointOpen] = useState(false);
  const [generateEndpointSectionId, setGenerateEndpointSectionId] = useState<string | undefined>(undefined);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState(LEFT_SIDEBAR_DEFAULT_WIDTH);
  const [rightSidebarWidth, setRightSidebarWidth] = useState(RIGHT_SIDEBAR_DEFAULT_WIDTH);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSourceBinding, setCustomSourceBinding] =
    useState<SectionComponentBinding | null>(null);
  const workspaceBodyRef = useRef<HTMLDivElement | null>(null);
  const appliedUrlSelectionRef = useRef<string | null>(null);

  const restoreSelectionForRoot = useCallback(
    (root: StudioFrameNode, candidateIds: string[]) => {
      const validIds = candidateIds.filter(
        (id) => id === root.id || Boolean(findStudioNodeById(root, id)),
      );
      setSelectedNodeIds(validIds.length > 0 ? validIds : [root.id]);
      if (activeOverlayNodeId && !findStudioNodeById(root, activeOverlayNodeId)) {
        setActiveOverlayNodeId(null);
      }
    },
    [activeOverlayNodeId],
  );

  // Preview state (viewport, device frame, zoom, dark preview, motion replay)
  const preview = useStudioPreviewState({
    projectId,
    initialDarkMode: webAppNode?.data?.themeTokens?.darkModeDefault,
  });

  // Document persistence, history (undo/redo), section reconciliation & catalog
  const persistence = useStudioPersistence({
    projectId,
    pageNode,
    webAppNode,
    allNodes,
    allEdges,
    activeTargetNodeId,
    selectedNodeId: selectedNodeIds[selectedNodeIds.length - 1] ?? "",
    selectedNodeIdsRef,
    externalStudioSyncVersion,
    onRestoreSelection: restoreSelectionForRoot,
  });

  const {
    effectiveAllNodes,
    effectiveWebAppNode,
    activeTargetNode,
    isLayoutTarget,
    studioRoot,
    studioRootRef,
    customComponents,
    themeTokens,
    appRouterEntries,
    segmentChain,
    directLayoutNode,
    childPagesForLayout,
    activeSections,
    studioCatalog,
    pageTypeMismatches,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    persistStudioRoot,
    handleEnsureStateSubscribed,
    handleUpdateSections,
    handleCreateSectionAction,
    handleSaveCustomComponent,
    handleUpdateThemeTokens,
  } = persistence;

  const editingAction = useMemo(
    () =>
      editingActionId
        ? activeSections
            .flatMap((s) => s.actions || [])
            .find((a) => a.id === editingActionId) ?? null
        : null,
    [editingActionId, activeSections],
  );

  const openGenerateFromEndpoint = useCallback(
    (sectionId?: string) => {
      if (sectionId) {
        setGenerateEndpointSectionId(sectionId);
      } else if (activeSections.length > 0) {
        setGenerateEndpointSectionId(activeSections[0]!.id);
      } else {
        const defaultSec = {
          id: `sec-${Date.now()}`,
          name: "Main",
          renderMode: "client" as const,
          loadStrategy: "eager" as const,
          actions: [],
          states: [],
          stateObjects: [],
          componentBindings: [],
        };
        handleUpdateSections([defaultSec]);
        setGenerateEndpointSectionId(defaultSec.id);
      }
      setGenerateEndpointOpen(true);
    },
    [activeSections, handleUpdateSections],
  );

  const selectedNodeId = selectedNodeIds[selectedNodeIds.length - 1] ?? studioRoot.id;
  const setSelectedNodeId = useCallback(
    (nodeId: string | null) => {
      setSelectedNodeIds(nodeId ? [nodeId] : [studioRoot.id]);
    },
    [studioRoot.id],
  );

  const handleSelectNode = useCallback(
    (nodeId: string, options?: { toggle?: boolean }) => {
      if (!options?.toggle) {
        setSelectedNodeIds([nodeId]);
        return;
      }
      if (nodeId === studioRoot.id) return;
      setSelectedNodeIds((prev) => {
        const withoutRoot = prev.filter((id) => id !== studioRoot.id);
        if (withoutRoot.includes(nodeId)) {
          const next = withoutRoot.filter((id) => id !== nodeId);
          return next.length > 0 ? next : [studioRoot.id];
        }
        return [...withoutRoot, nodeId];
      });
    },
    [studioRoot.id],
  );

  // Sync dark preview with theme default when user hasn't manually toggled
  useEffect(() => {
    if (
      !preview.hasManualDarkPreviewRef.current &&
      themeTokens.darkModeDefault !== undefined
    ) {
      preview.setDarkPreview(themeTokens.darkModeDefault);
    }
  }, [themeTokens.darkModeDefault, preview.hasManualDarkPreviewRef, preview.setDarkPreview]);

  // Keep selection valid when switching between Layouts and Pages (and support ?selected=<nodeId> deep links)
  useEffect(() => {
    if (typeof window !== "undefined" && appliedUrlSelectionRef.current !== activeTargetNode.id) {
      const selectedParam = new URLSearchParams(window.location.search).get("selected");
      appliedUrlSelectionRef.current = activeTargetNode.id;
      if (selectedParam && findStudioNodeById(studioRoot, selectedParam)) {
        setSelectedNodeIds([selectedParam]);
        setActiveOverlayNodeId(null);
        return;
      }
    }
    setSelectedNodeIds([studioRoot.id]);
    setActiveOverlayNodeId(null);
  }, [activeTargetNode.id, studioRoot.id]);

  const rawPageLabel =
    typeof activeTargetNode.data?.label === "string" ? activeTargetNode.data.label : "";
  const pageRoute = pageRouteToUrl(rawPageLabel);
  const pageTitle = parsePageRoute(rawPageLabel) || rawPageLabel || "Page";
  const appPort = webAppNode?.data?.port || "3000";
  const pageUrl = `http://localhost:${appPort}${pageRoute}`;

  useEffect(() => {
    onActiveTargetChange?.({
      nodeId: activeTargetNode.id,
      pageName: pageTitle,
      pageRoute,
    });
  }, [activeTargetNode.id, pageTitle, pageRoute, onActiveTargetChange]);

  useEffect(() => {
    onViewportChange?.(preview.viewport);
  }, [preview.viewport, onViewportChange]);

  useEffect(() => {
    onStudioTreeChange?.({ root: studioRoot, targetNodeId: activeTargetNode.id });
  }, [studioRoot, activeTargetNode.id, onStudioTreeChange]);

  const prevSelectedOverrideVersionRef = useRef(selectedNodeIdOverride?.version ?? 0);
  useEffect(() => {
    if (!selectedNodeIdOverride) return;
    if (selectedNodeIdOverride.version === prevSelectedOverrideVersionRef.current) return;
    prevSelectedOverrideVersionRef.current = selectedNodeIdOverride.version;
    if (findStudioNodeById(studioRootRef.current, selectedNodeIdOverride.nodeId)) {
      setSelectedNodeIds([selectedNodeIdOverride.nodeId]);
    }
  }, [selectedNodeIdOverride, studioRootRef]);

  // Tree mutation handlers
  const treeMutations = useStudioTreeMutations({
    studioRoot,
    selectedNodeId,
    selectedNodeIds,
    activeOverlayNodeId,
    viewport: preview.viewport,
    isLayoutTarget,
    customComponents,
    persistStudioRoot,
    setSelectedNodeId,
    setSelectedNodeIds,
    setActiveOverlayNodeId,
  });

  // Compile & disk sync handlers
  const compilerSync = useStudioCompilerSync({
    activeTargetNode,
    studioRoot,
    effectiveWebAppNode,
    effectiveAllNodes,
    appRouterEntries,
    endpoints,
    events,
    allEdges,
    projectName,
    themeTokens,
    outputDir,
    onFilesSynced,
  });

  const selectedNode = useMemo(
    () =>
      (selectedNodeId ? findStudioNodeById(studioRoot, selectedNodeId) : studioRoot) ??
      studioRoot,
    [studioRoot, selectedNodeId],
  );

  const handleNavigateRoute = useCallback(
    (href: string) => {
      const normalized = href.trim();
      if (!normalized || normalized === "#") return;
      const trimmed =
        normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
      const match = appRouterEntries.find(
        (entry) =>
          entry.kind === "page" &&
          (entry.routeUrl === normalized ||
            entry.routeUrl === trimmed ||
            entry.label === normalized),
      );
      if (match) {
        setActiveTargetNodeId(match.node.id);
      }
    },
    [appRouterEntries],
  );

  useStudioKeyboardShortcuts({
    selectedNode,
    selectedNodeIds,
    studioRootId: studioRoot.id,
    devicePreview: preview.devicePreview,
    customModalOpen,
    activeOverlayNodeId,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onDeleteNode: treeMutations.handleDeleteNode,
    onDeleteSelection: treeMutations.handleDeleteSelection,
    onDuplicateNode: treeMutations.handleDuplicateNode,
    onGroupSelection: treeMutations.handleGroupSelection,
    onWrapInFrame: treeMutations.handleWrapInFrame,
    onUnwrapFrame: treeMutations.handleUnwrapFrame,
  });

  const appSlug =
    effectiveWebAppNode?.data?.appSlug ||
    (effectiveWebAppNode?.data?.label
      ? effectiveWebAppNode.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      : "web-app");

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-background">
      <StudioWorkspaceToolbar
        leftSidebarCollapsed={leftSidebarCollapsed}
        onToggleLeftSidebar={() => setLeftSidebarCollapsed((c) => !c)}
        rightSidebarCollapsed={rightSidebarCollapsed}
        onToggleRightSidebar={() => setRightSidebarCollapsed((c) => !c)}
        rightSidebarMode={rightSidebarMode}
        onToggleThemeSidebar={() => {
          if (rightSidebarMode === "theme" && !rightSidebarCollapsed) {
            setRightSidebarMode("inspector");
          } else {
            setRightSidebarMode("theme");
            setRightSidebarCollapsed(false);
          }
        }}
        hasWebAppNode={Boolean(effectiveWebAppNode)}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        viewport={preview.viewport}
        onViewportChange={preview.setViewport}
        onQuickInsert={treeMutations.handleInsertFromPalette}
        devicePreview={preview.devicePreview}
        onToggleDevicePreview={() =>
          preview.setDevicePreview((prev) => {
            const next = !prev;
            if (next) {
              setActiveOverlayNodeId(null);
              setActiveDrag(null);
            }
            return next;
          })
        }
        darkPreview={preview.darkPreview}
        onToggleDarkPreview={() => {
          preview.hasManualDarkPreviewRef.current = true;
          preview.setDarkPreview((d) => !d);
        }}
        onReplayMotion={() => preview.setMotionReplayKey((k) => k + 1)}
        isSyncing={compilerSync.isSyncing}
        isRemoving={compilerSync.isRemoving}
        onRemoveGeneratedFiles={compilerSync.handleRemoveGeneratedFiles}
        onCompileAndSyncToDisk={compilerSync.handleCompileAndSyncToDisk}
      />

      {preview.devicePreview && (
        <DevicePreviewToolbar
          activeDevicePreset={preview.activeDevicePreset}
          deviceLandscape={preview.deviceLandscape}
          onSelectDevicePreset={(chosen) => {
            preview.setViewport(chosen.viewport);
            preview.setDevicePresetByViewport((prev) => ({
              ...prev,
              [chosen.viewport]: chosen.id,
            }));
            if (!chosen.rotatable) {
              preview.setDeviceLandscape(false);
            }
          }}
          onToggleDeviceLandscape={() => preview.setDeviceLandscape((l) => !l)}
          scrollMode={preview.scrollMode}
          onScrollModeChange={preview.setScrollMode}
          showScrollbar={preview.showScrollbar}
          onToggleShowScrollbar={() => preview.setShowScrollbar((s) => !s)}
          deviceZoom={preview.deviceZoom}
          onDeviceZoomChange={preview.setDeviceZoom}
        />
      )}

      {/* 3-Pane Framer-Style Studio Workspace */}
      <div ref={workspaceBodyRef} className="flex-1 min-h-0 flex overflow-hidden">
        <ResizableStudioSidebar
          side="left"
          collapsed={leftSidebarCollapsed}
          width={leftSidebarWidth}
          minWidth={LEFT_SIDEBAR_MIN_WIDTH}
          maxWidth={LEFT_SIDEBAR_MAX_WIDTH}
          defaultWidth={LEFT_SIDEBAR_DEFAULT_WIDTH}
          otherSidebarWidth={rightSidebarCollapsed ? 0 : rightSidebarWidth}
          containerRef={workspaceBodyRef}
          onWidthChange={setLeftSidebarWidth}
        >
          <StudioLeftPanel
            className="w-full"
            studioRoot={studioRoot}
            selectedNodeId={selectedNodeId}
            selectedNodeIds={selectedNodeIds}
            activeTargetNodeId={activeTargetNode.id}
            isLayoutTarget={isLayoutTarget}
            appRouterEntries={appRouterEntries}
            customComponents={customComponents}
            layoutNodeLabel={
              directLayoutNode ? `Layout: ${directLayoutNode.data?.label || "layout"}` : null
            }
            activeDrag={activeDrag}
            onActiveDragChange={setActiveDrag}
            onSelectTargetNode={(targetId) => setActiveTargetNodeId(targetId)}
            onSelectNode={handleSelectNode}
            onInsertComponent={treeMutations.handleInsertFromPalette}
            onInsertIntoFrame={treeMutations.handleInsertIntoFrame}
            onMoveNode={treeMutations.handleMoveNode}
            onToggleNodeHidden={treeMutations.handleToggleNodeHidden}
            onToggleNodeLocked={treeMutations.handleToggleNodeLocked}
            onDeleteNode={treeMutations.handleDeleteNode}
            onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
            onOpenCreateCustomComponent={() => {
              setCustomSourceBinding(null);
              setCustomModalOpen(true);
            }}
            onAddStackSection={() => treeMutations.handleInsertIntoFrame(studioRoot.id, "stack-v")}
          />
        </ResizableStudioSidebar>

        <StudioDesignStage
          activeTargetNode={activeTargetNode}
          segmentChain={segmentChain}
          studioRoot={studioRoot}
          childPagesForLayout={childPagesForLayout}
          selectedNodeId={selectedNodeId}
          selectedNodeIds={selectedNodeIds}
          externalHoveredNodeId={highlightedNodeId}
          activeOverlayNodeId={activeOverlayNodeId}
          viewport={preview.viewport}
          darkPreview={preview.darkPreview}
          themeTokens={themeTokens}
          motionReplayKey={preview.motionReplayKey}
          customComponents={customComponents}
          devicePreview={preview.devicePreview}
          devicePreset={preview.activeDevicePreset}
          deviceLandscape={preview.deviceLandscape}
          scrollMode={preview.scrollMode}
          showScrollbar={preview.showScrollbar}
          deviceZoom={preview.deviceZoom}
          stageZoom={preview.stageZoom}
          onStageZoomChange={preview.setStageZoom}
          pageTitle={pageTitle}
          pageUrl={pageUrl}
          previewStateValues={preview.previewStateValues}
          activeDrag={activeDrag}
          onActiveDragChange={setActiveDrag}
          onReplayMotion={() => preview.setMotionReplayKey((k) => k + 1)}
          onSelectTargetNode={(targetId) => setActiveTargetNodeId(targetId)}
          onSelectNode={handleSelectNode}
          onUpdateNode={treeMutations.handleUpdateNode}
          onInsertIntoFrame={treeMutations.handleInsertIntoFrame}
          onMoveNode={treeMutations.handleMoveNode}
          onOpenOverlay={(nId) => setActiveOverlayNodeId(nId)}
          onCloseOverlay={() => setActiveOverlayNodeId(null)}
          onInspectNodeData={(nId) => {
            handleSelectNode(nId);
            setRightSidebarMode("inspector");
            setRightSidebarCollapsed(false);
            setRequestedInspectorTab((prev) => ({
              tab: "data",
              version: (prev?.version ?? 0) + 1,
            }));
          }}
          onNavigateRoute={handleNavigateRoute}
        />

        <ResizableStudioSidebar
          side="right"
          collapsed={rightSidebarCollapsed}
          width={rightSidebarWidth}
          minWidth={RIGHT_SIDEBAR_MIN_WIDTH}
          maxWidth={RIGHT_SIDEBAR_MAX_WIDTH}
          defaultWidth={RIGHT_SIDEBAR_DEFAULT_WIDTH}
          otherSidebarWidth={leftSidebarCollapsed ? 0 : leftSidebarWidth}
          containerRef={workspaceBodyRef}
          onWidthChange={setRightSidebarWidth}
        >
          <div className="w-full h-full flex flex-col overflow-hidden">
            <div className="px-2 py-1.5 border-b border-sidebar-border bg-sidebar/95 flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setRightSidebarMode("inspector")}
                className={cn(
                  "flex-1 flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
                  rightSidebarMode === "inspector"
                    ? "bg-background text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Inspector</span>
              </button>
              <button
                type="button"
                onClick={() => setRightSidebarMode("logic")}
                className={cn(
                  "flex-1 flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
                  rightSidebarMode === "logic"
                    ? "bg-background text-foreground shadow-xs border border-border/60"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Database className="w-3 h-3" />
                <span>Data &amp; Actions</span>
              </button>
              {effectiveWebAppNode && (
                <button
                  type="button"
                  onClick={() => setRightSidebarMode("theme")}
                  className={cn(
                    "flex-1 flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors",
                    rightSidebarMode === "theme"
                      ? "bg-background text-foreground shadow-xs border border-border/60"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Palette className="w-3 h-3" />
                  <span>App Theme</span>
                </button>
              )}
            </div>

            {rightSidebarMode === "theme" && effectiveWebAppNode ? (
              <StudioThemeSidebar
                className="w-full flex-1 min-h-0"
                appName={effectiveWebAppNode.data?.label || "Web App"}
                appSlug={appSlug}
                themeTokens={themeTokens}
                previewDark={preview.darkPreview}
                onPreviewDarkChange={(nextDark) => {
                  preview.hasManualDarkPreviewRef.current = true;
                  preview.setDarkPreview(nextDark);
                }}
                onUpdateThemeTokens={handleUpdateThemeTokens}
              />
            ) : rightSidebarMode === "logic" ? (
              <StudioDataAndActionsPanel
                className="w-full flex-1 min-h-0 border-l-0"
                nodeId={activeTargetNode.id}
                sections={activeSections}
                selectedNodeId={selectedNodeId}
                selectedNode={selectedNode}
                studioRoot={studioRoot}
                isLayoutTarget={isLayoutTarget}
                initialSubTab={logicSubTab}
                onUpdateSections={handleUpdateSections}
                onUpdateNode={treeMutations.handleUpdateNode}
                onEditActionFlow={(actionId) => setEditingActionId(actionId)}
                onOpenGenerateFromEndpoint={(sectionId) =>
                  openGenerateFromEndpoint(sectionId)
                }
                onOpenComponentInspector={() => {
                  setRightSidebarMode("inspector");
                  setRequestedInspectorTab((prev) => ({
                    tab: "data",
                    version: (prev?.version ?? 0) + 1,
                  }));
                }}
              />
            ) : (
              <StudioRightInspector
                className="w-full flex-1 min-h-0"
                selectedNode={selectedNode}
                selectedNodeIds={selectedNodeIds}
                studioRoot={studioRoot}
                isRootNode={selectedNode?.id === studioRoot.id}
                viewport={preview.viewport}
                sections={activeSections}
                appRouterEntries={appRouterEntries}
                catalog={studioCatalog}
                realtimeConnections={activeTargetNode.data?.realtimeConnections || []}
                typeMismatches={pageTypeMismatches}
                previewStateValues={preview.previewStateValues}
                requestedTab={requestedInspectorTab}
                onChangePreviewStateValue={(stateName, val) =>
                  preview.setPreviewStateValues((prev) => {
                    const next = { ...prev };
                    if (val === undefined) delete next[stateName];
                    else next[stateName] = val;
                    return next;
                  })
                }
                onEnsureStateSubscribed={handleEnsureStateSubscribed}
                onCreateSectionAction={handleCreateSectionAction}
                onEditActionFlow={(actionId) => setEditingActionId(actionId)}
                onOpenDataAndActions={(sub) => {
                  setLogicSubTab(sub);
                  setRightSidebarMode("logic");
                  setRightSidebarCollapsed(false);
                }}
                onOpenGenerateFromEndpoint={() => openGenerateFromEndpoint()}
                onSelectNode={handleSelectNode}
                onUpdateNode={treeMutations.handleUpdateNode}
                onDeleteNode={treeMutations.handleDeleteNode}
                onDeleteSelection={treeMutations.handleDeleteSelection}
                onDuplicateNode={treeMutations.handleDuplicateNode}
                onWrapInFrame={treeMutations.handleWrapInFrame}
                onGroupSelection={treeMutations.handleGroupSelection}
                onUnwrapFrame={treeMutations.handleUnwrapFrame}
                onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
                onSaveAsCustomComponent={(b) => {
                  setCustomSourceBinding(b);
                  setCustomModalOpen(true);
                }}
              />
            )}
          </div>
        </ResizableStudioSidebar>
      </div>

      <StudioActionFlowDialog
        open={Boolean(editingAction)}
        onOpenChange={(open) => {
          if (!open) setEditingActionId(null);
        }}
        nodeId={activeTargetNode.id}
        action={editingAction}
      />

      {generateEndpointOpen && (
        <GenerateFormFromEndpointDialog
          open={generateEndpointOpen}
          onOpenChange={setGenerateEndpointOpen}
          nodeId={activeTargetNode.id}
          sectionId={generateEndpointSectionId}
        />
      )}

      <CustomComponentDialog
        open={customModalOpen}
        onOpenChange={setCustomModalOpen}
        sourceBinding={customSourceBinding}
        onSave={handleSaveCustomComponent}
      />
    </div>
  );
}
