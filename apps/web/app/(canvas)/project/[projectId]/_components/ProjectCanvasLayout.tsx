"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import { usePathname } from "next/navigation";
import { BackendCanvasView } from "@/types/canvas";
import { toast } from "sonner";
import {
  useTerminalWorkspace,
  useProjectWorkspaceStore,
} from "./terminal/hooks/useTerminalWorkspace";
import { getProjectWorkspaceDir } from "./terminal/hooks/projectWorkspaceUtils";
import { ProjectFolderModal } from "./ProjectFolderModal";
import {
  useSidebarStore,
  getEffectiveConfigSidebarWidth,
  getEffectiveLangGraphInspectorWidth,
} from "@/lib/stores/sidebarStore";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { NodePaletteSidebar } from "./NodePaletteSidebar";
import { AiPanel } from "./AiPanel";
import { Terminal } from "./terminal/Terminal";
import { ReactFlowProvider } from "@xyflow/react";
import { AppUpdateIndicator } from "./AppUpdateIndicator";

interface ProjectCanvasLayoutProps {
  children: React.ReactNode;
  projectId: string;
}

export function ProjectCanvasLayout({
  children,
  projectId,
}: ProjectCanvasLayoutProps) {
  const pathname = usePathname();
  const isLangGraph = Boolean(pathname?.includes("/langgraph"));
  const isPageEditor = Boolean(pathname?.includes("/pages/"));

  const project = useQuery(api.projects.getProjectById, {
    projectId: projectId as Id<"projects">,
  });

  const { outputDir, saveWorkspaceDir, handlePickDirectory } =
    useTerminalWorkspace(projectId, project?.name);
  const syncFromStorage = useProjectWorkspaceStore((s) => s.syncFromStorage);

  // Sidebar state
  const paletteOpen = useSidebarStore((s) => s.paletteOpen);
  const setPaletteOpen = useSidebarStore((s) => s.setPaletteOpen);
  const aiPanelOpen = useSidebarStore((s) => s.aiPanelOpen);
  const setAiPanelOpen = useSidebarStore((s) => s.setAiPanelOpen);
  const pageAiPanelOpen = useSidebarStore((s) => s.pageAiPanelOpen);
  const aiPanelWidth = useSidebarStore((s) => s.aiPanelWidth);
  const setTerminalOpen = useSidebarStore((s) => s.setTerminalOpen);
  const topBannerHeight = useSidebarStore((s) => s.topBannerHeight);

  const projectFolderModalOpen = useSidebarStore(
    (s) => s.projectFolderModalOpen
  );
  const setProjectFolderModalOpen = useSidebarStore(
    (s) => s.setProjectFolderModalOpen
  );
  const langGraphToolsOpen = useSidebarStore((s) => s.langGraphToolsOpen);
  const langGraphToolsWidth = useSidebarStore((s) => s.langGraphToolsWidth);
  const langGraphInspectorOpen = useSidebarStore(
    (s) => s.langGraphInspectorOpen
  );
  const langGraphInspectorWidth = useSidebarStore(
    (s) => s.langGraphInspectorWidth
  );
  const configSidebarOpen = useSidebarStore((s) => s.configSidebarOpen);
  const configSidebarWidth = useSidebarStore((s) => s.configSidebarWidth);
  const activeConfigItem = useBackendCanvasStore((s) => s.activeConfigItem);

  const isConfigSidebarOpen =
    !isLangGraph && !isPageEditor && (Boolean(activeConfigItem) || configSidebarOpen);
  const effectiveConfigWidth =
    getEffectiveConfigSidebarWidth(configSidebarWidth);

  // Read the current canvas view from the store (set by each page via setStoreView)
  const canvasView = useBackendCanvasStore((s) => s.canvasView);
  const setStoreView = useBackendCanvasStore((s) => s.setView);
  const handleAiSetView = useCallback(
    (nextView: BackendCanvasView) => {
      setStoreView(nextView);
      window.dispatchEvent(
        new CustomEvent("canvas:ai-set-view", { detail: { view: nextView } }),
      );
    },
    [setStoreView],
  );

  const hasCheckedSwitchRef = useRef<string | null>(null);

  // Detect project switch and automatically prompt for a folder ONLY if genuinely not configured
  useEffect(() => {
    if (!projectId || typeof window === "undefined") return;
    if (hasCheckedSwitchRef.current === projectId) return;

    // Check storage synchronously first so we never falsely treat a configured project as empty
    const currentDir = outputDir || getProjectWorkspaceDir(projectId);

    // If currentDir is in storage but not yet populated in the Zustand store, sync it immediately
    if (currentDir && !outputDir) {
      syncFromStorage(projectId);
    }

    try {
      const lastProjectId = localStorage.getItem("dezign2app_last_project_id");
      const isSwitch = Boolean(lastProjectId && lastProjectId !== projectId);
      localStorage.setItem("dezign2app_last_project_id", projectId);

      // If a workspace folder is already configured, mark checked and DO NOT open modal
      if (currentDir) {
        hasCheckedSwitchRef.current = projectId;
        if (isSwitch && project?.name) {
          const folderName =
            currentDir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || currentDir;
          toast.info(`Switched to "${project.name}" (Folder: ${folderName})`, {
            action: {
              label: "Change Folder",
              onClick: () => setProjectFolderModalOpen(true),
            },
          });
        }
        return;
      }

      // If Convex is still loading project data, wait before checking dismissal so we have full context
      if (project === undefined) {
        return;
      }

      // Check if user already dismissed the prompt for this project in this session
      const dismissed = sessionStorage.getItem(`dismissed_folder_modal_${projectId}`);
      if (dismissed) {
        hasCheckedSwitchRef.current = projectId;
        return;
      }

      // If there is NO folder path at all anywhere, show the popup (unless in LangGraph Studio)
      hasCheckedSwitchRef.current = projectId;
      if (!isLangGraph) {
        setProjectFolderModalOpen(true);
      }
    } catch (e) {
      console.warn("[ProjectCanvasLayout] Switch detection error:", e);
      hasCheckedSwitchRef.current = projectId;
    }
  }, [
    projectId,
    outputDir,
    project,
    isLangGraph,
    setProjectFolderModalOpen,
    syncFromStorage,
  ]);

  // When in LangGraph Studio, ensure palette drawer is closed
  useEffect(() => {
    if (isLangGraph) {
      setPaletteOpen(false);
    }
  }, [isLangGraph, setPaletteOpen]);

  return (
    <ReactFlowProvider>
      <div className="flex-1 w-full h-full min-h-0 flex flex-col overflow-hidden relative">
        {/* Active Route Workspace (Canvas, Compiler, Schemas, Pages, etc.) */}
        <div className="flex-1 min-h-0 w-full relative z-0 isolate overflow-hidden flex flex-col">
          {children}
        </div>

        {/* ======================================================================== */}
        {/* SHARED UI OVERLAY - Sidebars + Terminal (persists across all tab routes)  */}
        {/* In ArchitectureView: Squeezed between NodePalette & AI Panel                     */}
        {/* In LangGraph: Squeezed between ToolsSidebar (w-60) & InspectorSidebar    */}
        {/* ======================================================================== */}
        <div className="absolute inset-0 w-full h-full z-20 pointer-events-none flex flex-col overflow-hidden">
          {/* Top spacer: matches toolbar height (+ any active top banner) so sidebars start below them */}
          <div
            className="shrink-0 transition-[height] duration-150"
            style={{ height: `${56 + topBannerHeight}px` }}
          />
          <div className="flex-1 min-h-0 w-full flex overflow-hidden relative pointer-events-none">
            {/* Left: ConfigSidebar spacer (when open) or Node Palette Sidebar in ArchitectureView, or spacer matching InspectorSidebar / ToolsSidebar in LangGraph */}
            {!isLangGraph && !isPageEditor ? (
              isConfigSidebarOpen ? (
                <div
                  style={{ width: `${effectiveConfigWidth}px` }}
                  className="shrink-0 pointer-events-none"
                />
              ) : (
                <NodePaletteSidebar
                  view={canvasView ?? "architecture"}
                  isOpen={paletteOpen}
                  onToggle={() => setPaletteOpen(!paletteOpen)}
                />
              )
            ) : isLangGraph ? (
              langGraphInspectorOpen ? (
                <div
                  style={{
                    width: `${getEffectiveLangGraphInspectorWidth(langGraphInspectorWidth)}px`,
                  }}
                  className="shrink-0 pointer-events-none"
                />
              ) : langGraphToolsOpen ? (
                <div
                  style={{ width: `${langGraphToolsWidth}px` }}
                  className="shrink-0 pointer-events-none"
                />
              ) : null
            ) : null}

            {/* Center Column: Transparent canvas area + Terminal docked at bottom */}
            <div className="flex-1 min-w-0 h-full pointer-events-none overflow-hidden relative flex flex-col">
              <div className="flex-1 min-h-0" />
              <Terminal
                projectId={projectId}
                projectName={project?.name || "Dezign2App"}
                outputDir={outputDir}
                onPickDirectory={() => setProjectFolderModalOpen(true)}
              />
            </div>

            {/* Right: AI Assistant Sidebar (kept mounted across sub-routes so active streams aren't aborted), or spacer matching AiPanel in LangGraph */}
            <div
              className={!isLangGraph && !isPageEditor ? "contents" : "hidden"}
              aria-hidden={isLangGraph || isPageEditor || undefined}
            >
              <AiPanel
                projectId={projectId}
                isOpen={aiPanelOpen}
                onClose={() => setAiPanelOpen(false)}
                setView={handleAiSetView}
              />
            </div>
            {isLangGraph && aiPanelOpen && (
              <div
                style={{ width: `${aiPanelWidth}px` }}
                className="shrink-0 pointer-events-none"
              />
            )}
            {isPageEditor && (
              <div
                style={{ width: pageAiPanelOpen ? `${aiPanelWidth}px` : "0px" }}
                className="shrink-0 pointer-events-none transition-[width] duration-200 ease-in-out"
              />
            )}
          </div>
        </div>

        {/* Unique Project Folder Selection Modal */}
        <ProjectFolderModal
          open={projectFolderModalOpen}
          onOpenChange={(open) => {
            setProjectFolderModalOpen(open);
            if (!open && typeof window !== "undefined") {
              try {
                sessionStorage.setItem(`dismissed_folder_modal_${projectId}`, "1");
              } catch {}
            }
          }}
          projectId={projectId}
          projectName={project?.name || "Dezign2App Project"}
          currentOutputDir={
            outputDir ||
            (typeof window !== "undefined"
              ? getProjectWorkspaceDir(projectId)
              : "")
          }
          onPickDirectory={handlePickDirectory}
          onSaveDirectory={saveWorkspaceDir}
        />

        {/* Global Desktop Auto-Update Indicator with Progress & Restart */}
        <AppUpdateIndicator />
      </div>
    </ReactFlowProvider>
  );
}
