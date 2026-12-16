"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import {
  ComponentBindingType,
  CustomStudioComponent,
  GridPlacement,
  PageSection,
  SectionComponentBinding,
  ThemeDesignTokens,
  buildDefaultStudioBinding,
  ensureSectionHasGrid,
  pageRouteToUrl,
  parsePageRoute,
  resolveSectionGridConfig,
} from "@workspace/canvas";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { compileWebPageNode } from "@/lib/compiler/compileWebPageNode";
import { compileUiPackage } from "@/lib/compiler/compileUiPackage";
import { isElectron, getElectronAPI } from "@/lib/electron";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  ArrowUpDown,
  Construction,
  Eye,
  EyeOff,
  Grid3x3,
  Laptop,
  Lock,
  MonitorSmartphone,
  Moon,
  Palette,
  Play,
  RotateCw,
  Save,
  Smartphone,
  Sun,
  Tablet,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { StudioLeftPanel } from "./StudioLeftPanel";
import { StudioCanvasBoard, StudioViewport } from "./StudioCanvasBoard";
import {
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
  DeviceScrollMode,
  DeviceZoomMode,
  STUDIO_DEVICE_PRESETS,
  getDevicePresetById,
} from "./DevicePreviewFrame";
import { StudioRightInspector } from "./StudioRightInspector";
import { CustomComponentDialog } from "./CustomComponentDialog";
import { resolveLayoutNodeForPage } from "./studioLayoutUtils";

export const STUDIO_GENERATED_DIR = ".studio-generated";

interface WebpageStudioWorkspaceProps {
  projectId: string;
  projectName: string;
  pageNode: BackendNode;
  webAppNode: BackendNode | null;
  allNodes: BackendNode[];
  allEdges: BackendEdge[];
  outputDir: string;
  onFilesSynced?: () => void;
}

export function WebpageStudioWorkspace({
  projectId,
  projectName,
  pageNode,
  webAppNode,
  allNodes,
  allEdges,
  outputDir,
  onFilesSynced,
}: WebpageStudioWorkspaceProps) {
  const router = useRouter();
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const patchNodeData = useMutation(api.canvas.patchNodeData);

  // Normalize sections with Lego grid metadata
  const rawSections: PageSection[] = pageNode.data?.sections || [];
  const sections: PageSection[] = useMemo(() => {
    if (rawSections.length === 0) {
      return [
        ensureSectionHasGrid({
          id: `sec-main-${pageNode.id}`,
          name: "Main Board",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [],
          componentBindings: [],
          separateUiAndCode: true,
        }),
      ];
    }
    return rawSections.map((sec) => ensureSectionHasGrid(sec));
  }, [rawSections, pageNode.id]);

  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(
    sections[0]?.id || null,
  );
  const [selectedBindingId, setSelectedBindingId] = useState<string | null>(null);
  const [activeOverlay, setActiveOverlay] = useState<{
    sectionId: string;
    bindingId: string;
  } | null>(null);
  const [viewport, setViewport] = useState<StudioViewport>("desktop");
  const [devicePreview, setDevicePreview] = useState(false);
  const [devicePresetByViewport, setDevicePresetByViewport] = useState<
    Record<StudioViewport, string>
  >(DEFAULT_DEVICE_PRESET_BY_VIEWPORT);
  const [deviceLandscape, setDeviceLandscape] = useState(false);
  const [scrollMode, setScrollMode] = useState<DeviceScrollMode>("scrollable");
  const [showScrollbar, setShowScrollbar] = useState(true);
  const [deviceZoom, setDeviceZoom] = useState<DeviceZoomMode>("fit");
  const [showGrid, setShowGrid] = useState(true);
  const [darkPreview, setDarkPreview] = useState(true);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const activeDevicePreset = useMemo(
    () => getDevicePresetById(devicePresetByViewport[viewport]),
    [devicePresetByViewport, viewport],
  );

  const rawPageLabel = typeof pageNode.data?.label === "string" ? pageNode.data.label : "";
  const pageRoute = pageRouteToUrl(rawPageLabel);
  const pageTitle = parsePageRoute(rawPageLabel) || rawPageLabel || "Page";
  const appPort = webAppNode?.data?.port || "3000";
  const pageUrl = `http://localhost:${appPort}${pageRoute}`;

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSourceBinding, setCustomSourceBinding] =
    useState<SectionComponentBinding | null>(null);

  const customComponents: CustomStudioComponent[] =
    webAppNode?.data?.customComponents || [];
  const themeTokens: ThemeDesignTokens = webAppNode?.data?.themeTokens || {};

  // Find connected Layout node in the same WebApp zone (including label="layout" & zone hierarchy)
  const layoutNode = useMemo(
    () => resolveLayoutNodeForPage(pageNode, webAppNode, allNodes, allEdges),
    [pageNode, webAppNode, allNodes, allEdges],
  );

  const persistSections = useCallback(
    (nextSections: PageSection[]) => {
      updateNode(pageNode.id, {
        data: {
          ...pageNode.data,
          studioEnabled: true,
          separateUiAndCode: true,
          sections: nextSections,
        },
      });
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: pageNode.id,
        patch: {
          studioEnabled: true,
          separateUiAndCode: true,
          sections: nextSections,
        },
      }).catch(() => { });
    },
    [pageNode.id, pageNode.data, projectId, updateNode, patchNodeData],
  );

  const handleUpdateSection = useCallback(
    (sectionId: string, patch: Partial<PageSection>) => {
      const next = sections.map((sec) =>
        sec.id === sectionId ? { ...sec, ...patch, separateUiAndCode: true } : sec,
      );
      persistSections(next);
    },
    [sections, persistSections],
  );

  const handleAddSection = useCallback(() => {
    const newSec = ensureSectionHasGrid({
      id: `sec-${Date.now()}`,
      name: `Section ${sections.length + 1}`,
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      componentBindings: [],
      separateUiAndCode: true,
    });
    persistSections([...sections, newSec]);
    setSelectedSectionId(newSec.id);
    setSelectedBindingId(null);
  }, [sections, persistSections]);

  const handleInsertBrick = useCallback(
    (
      sectionId: string,
      componentType: ComponentBindingType,
      customComponent?: CustomStudioComponent,
      preferredPlacement?: Partial<GridPlacement>,
    ) => {
      const targetSec = sections.find((s) => s.id === sectionId) || sections[0];
      if (!targetSec) return;
      const cfg = resolveSectionGridConfig(targetSec.gridConfig);
      const existing = targetSec.componentBindings || [];
      const count = existing.length + 1;
      const baseName = customComponent
        ? customComponent.name
        : `${componentType.charAt(0).toUpperCase() + componentType.slice(1)}${count}`;

      const newBinding = buildDefaultStudioBinding({
        id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: baseName,
        componentType,
        existingBindings: existing,
        columns: cfg.columns,
        preferredPlacement: customComponent
          ? {
            ...preferredPlacement,
            colSpan: customComponent.defaultGrid.colSpan,
            rowSpan: customComponent.defaultGrid.rowSpan,
          }
          : preferredPlacement,
      });

      if (customComponent) {
        newBinding.customComponentId = customComponent.id;
        newBinding.label = customComponent.name;
      }

      const next = sections.map((s) =>
        s.id === targetSec.id
          ? {
            ...s,
            separateUiAndCode: true,
            componentBindings: [...existing, newBinding],
          }
          : s,
      );
      persistSections(next);
      setSelectedSectionId(targetSec.id);
      setSelectedBindingId(newBinding.id);
    },
    [sections, persistSections],
  );

  const handleUpdateBinding = useCallback(
    (sectionId: string, bindingId: string, patch: Partial<SectionComponentBinding>) => {
      const next = sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        return {
          ...sec,
          separateUiAndCode: true,
          componentBindings: (sec.componentBindings || []).map((b) =>
            b.id === bindingId ? { ...b, ...patch } : b,
          ),
        };
      });
      persistSections(next);
    },
    [sections, persistSections],
  );

  const handleDeleteBinding = useCallback(
    (sectionId: string, bindingId: string) => {
      const next = sections.map((sec) => {
        if (sec.id !== sectionId) return sec;
        return {
          ...sec,
          componentBindings: (sec.componentBindings || []).filter((b) => b.id !== bindingId),
        };
      });
      persistSections(next);
      if (selectedBindingId === bindingId) setSelectedBindingId(null);
      if (activeOverlay?.bindingId === bindingId) setActiveOverlay(null);
    },
    [sections, persistSections, selectedBindingId, activeOverlay],
  );

  const handleSaveCustomComponent = useCallback(
    (component: CustomStudioComponent) => {
      if (!webAppNode) {
        toast.error("Connect this page to a WebApp node to save reusable custom components.");
        return;
      }
      const nextCustom = [...customComponents, component];
      updateNode(webAppNode.id, {
        data: {
          ...webAppNode.data,
          customComponents: nextCustom,
        },
      });
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: webAppNode.id,
        patch: { customComponents: nextCustom },
      }).catch(() => { });
      toast.success(`Saved custom Lego brick "${component.name}"`);
    },
    [webAppNode, customComponents, updateNode, patchNodeData, projectId],
  );

  const handleUpdateThemeTokens = useCallback(
    (patch: Partial<ThemeDesignTokens>) => {
      if (!webAppNode) return;
      const nextTokens = { ...themeTokens, ...patch };
      updateNode(webAppNode.id, {
        data: {
          ...webAppNode.data,
          themeTokens: nextTokens,
        },
      });
      void patchNodeData({
        projectId: projectId as Id<"projects">,
        nodeId: webAppNode.id,
        patch: { themeTokens: nextTokens },
      }).catch(() => { });
    },
    [webAppNode, themeTokens, updateNode, patchNodeData, projectId],
  );

  // Compile separated Code + UI TSX + CSS Modules and write to local disk
  const handleCompileAndSyncToDisk = useCallback(async () => {
    setIsSyncing(true);
    try {
      const updatedPageNode: BackendNode = {
        ...pageNode,
        data: {
          ...pageNode.data,
          studioEnabled: true,
          separateUiAndCode: true,
          sections,
        },
      };
      const appSlug =
        webAppNode?.data?.appSlug ||
        (webAppNode?.data?.label
          ? webAppNode.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
          : "web-app");

      const compiled = compileWebPageNode(
        updatedPageNode,
        [],
        [],
        allNodes.map((n) => (n.id === pageNode.id ? updatedPageNode : n)),
        allEdges,
        projectName,
        [],
        appSlug,
        webAppNode ?? undefined,
      );

      const uiPkg = compileUiPackage(themeTokens);
      const normalizeRelPath = (relPath: string) =>
        relPath.replace(/\\/g, "/").replace(/^\/+/, "");
      const filesToWrite = [
        ...compiled.files.map((f) => ({
          filename: `${STUDIO_GENERATED_DIR}/apps/${appSlug}/${normalizeRelPath(f.filename)}`,
          content: f.content,
        })),
        ...uiPkg.files
          .filter((f) => f.filename.endsWith("globals.css"))
          .map((f) => ({
            filename: `${STUDIO_GENERATED_DIR}/packages/ui/${normalizeRelPath(f.filename)}`,
            content: f.content,
          })),
      ];

      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.writeProject) {
          await electronApi.fs.writeProject(outputDir, filesToWrite, { cleanStale: false });
          onFilesSynced?.();
          toast.success(
            `Generated ${filesToWrite.length} files in ${STUDIO_GENERATED_DIR}/`,
          );
          return;
        }
      }

      toast.success(
        `Compiled ${filesToWrite.length} files (target: ${STUDIO_GENERATED_DIR}/)`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Compile sync failed:", err);
      toast.error("Failed to compile Studio design");
    } finally {
      setIsSyncing(false);
    }
  }, [pageNode, sections, webAppNode, allNodes, allEdges, projectName, themeTokens, outputDir, onFilesSynced]);

  const handleRemoveGeneratedFiles = useCallback(async () => {
    setIsRemoving(true);
    try {
      if (isElectron() && outputDir) {
        const electronApi = getElectronAPI();
        if (electronApi?.fs?.deleteFiles) {
          const result = await electronApi.fs.deleteFiles(outputDir, [
            STUDIO_GENERATED_DIR,
          ]);
          if (!result.success) {
            toast.error(
              result.errors?.[0] || "Failed to remove generated Studio files",
            );
            return;
          }
          onFilesSynced?.();
          if (result.deletedCount > 0) {
            toast.success(
              `Removed generated Studio files from ${STUDIO_GENERATED_DIR}/`,
            );
          } else {
            toast.info(
              `No generated Studio files found in ${STUDIO_GENERATED_DIR}/`,
            );
          }
          return;
        }
        toast.error("File deletion is unavailable in this desktop build.");
        return;
      }

      toast.info(
        `Generated files are written to ${STUDIO_GENERATED_DIR}/ when synced to a local workspace.`,
      );
    } catch (err) {
      console.error("[WebpageStudio] Remove generated files failed:", err);
      toast.error("Failed to remove generated Studio files");
    } finally {
      setIsRemoving(false);
    }
  }, [outputDir, onFilesSynced]);

  const activeSection = sections.find((s) => s.id === selectedSectionId) || sections[0] || null;
  const activeBinding =
    activeSection && selectedBindingId
      ? (activeSection.componentBindings || []).find((b) => b.id === selectedBindingId) || null
      : null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (customModalOpen || activeOverlay) return;
      if (!activeSection || !activeBinding) return;

      const target = e.target;
      if (target instanceof HTMLElement) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(
            target.closest(
              '[contenteditable="true"], .monaco-editor, [role="textbox"]',
            ),
          )
        ) {
          return;
        }
      }

      if (activeBinding.locked) {
        e.preventDefault();
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }

      e.preventDefault();
      handleDeleteBinding(activeSection.id, activeBinding.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeSection, activeBinding, customModalOpen, activeOverlay, handleDeleteBinding]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-background">
      {/* Work in Progress Banner */}
      <div
        role="status"
        aria-label="Work in progress"
        className="px-3 py-1.5 border-b border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300 flex items-center justify-center gap-2 text-[11px] shrink-0 select-none"
      >
        <Construction className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className="font-semibold uppercase tracking-wide text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 shrink-0">
          Work in Progress
        </span>
        <span className="truncate">
          Webpage Studio is actively under development — generated files are isolated in{" "}
          <code className="font-mono font-semibold">{STUDIO_GENERATED_DIR}/</code> and will not affect your app build.
        </span>
      </div>

      {/* Studio Sub-Toolbar */}
      <div className="h-10 px-3 border-b border-sidebar-border bg-sidebar/70 flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-1.5">
          {/* Viewport Switcher */}
          <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
            {(
              [
                { id: "desktop", icon: Laptop, label: "Desktop" },
                { id: "tablet", icon: Tablet, label: "Tablet" },
                { id: "mobile", icon: Smartphone, label: "Mobile" },
              ] as const
            ).map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${viewport === vp.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{vp.label}</span>
                </button>
              );
            })}
          </div>

          {/* Device Preview Mode Toggle */}
          <Button
            type="button"
            variant={devicePreview ? "default" : "outline"}
            size="sm"
            className="h-7 px-2.5 text-[11px] gap-1.5"
            onClick={() => setDevicePreview((prev) => !prev)}
            title="Preview inside device & browser frame with viewport clipping"
          >
            <MonitorSmartphone className="w-3.5 h-3.5" />
            <span>Device Preview</span>
          </Button>

          <Button
            type="button"
            variant={showGrid && !devicePreview ? "secondary" : "ghost"}
            size="sm"
            disabled={devicePreview}
            className="h-7 px-2 text-[11px] gap-1"
            onClick={() => setShowGrid((g) => !g)}
            title={devicePreview ? "Grid guides are hidden in Device Preview" : "Toggle grid guides"}
          >
            <Grid3x3 className="w-3.5 h-3.5" />
            <span>Grid</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={() => setDarkPreview((d) => !d)}
          >
            {darkPreview ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{darkPreview ? "Dark" : "Light"}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px] gap-1"
            onClick={() => setMotionReplayKey((k) => k + 1)}
            title="Replay Framer Motion entrance animations"
          >
            <Play className="w-3 h-3" />
            <span>Motion</span>
          </Button>

          {webAppNode && (
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[11px] gap-1">
                  <Palette className="w-3.5 h-3.5" />
                  <span>Theme</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 space-y-3" align="start">
                <div className="text-xs font-semibold">Project Shadcn Tokens</div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Primary Color (CSS / OKLCH / Hex)</Label>
                  <Input
                    value={themeTokens.primaryColor || ""}
                    onChange={(e) =>
                      handleUpdateThemeTokens({ primaryColor: e.target.value || undefined })
                    }
                    placeholder="oklch(0.21 0.006 285.885)"
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Radius (rem)</Label>
                  <Input
                    type="number"
                    step={0.125}
                    min={0}
                    max={1.5}
                    value={themeTokens.radiusRem ?? 0.625}
                    onChange={(e) =>
                      handleUpdateThemeTokens({ radiusRem: Number(e.target.value) })
                    }
                    className="h-7 text-xs font-mono"
                  />
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSyncing || isRemoving}
            onClick={handleRemoveGeneratedFiles}
            title={`Remove generated Studio files from ${STUDIO_GENERATED_DIR}/`}
            className="h-7 px-2.5 text-[11px] gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isRemoving ? "Removing..." : "Remove Generated Files"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isSyncing || isRemoving}
            onClick={handleCompileAndSyncToDisk}
            title={`Generate Studio code & UI files into ${STUDIO_GENERATED_DIR}/ (isolated from app build)`}
            className="h-7 px-3 text-[11px] gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSyncing ? "Compiling..." : "Generate Code & UI Files"}</span>
          </Button>
        </div>
      </div>

      {/* Contextual Device & Scrollable Preview Options Bar */}
      {devicePreview && (
        <div className="px-3 py-1.5 border-b border-sidebar-border bg-muted/35 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex flex-wrap items-center gap-2">
            {/* Device Preset Selector */}
            <Select
              value={activeDevicePreset.id}
              onValueChange={(nextId) => {
                const chosen = getDevicePresetById(nextId);
                setViewport(chosen.viewport);
                setDevicePresetByViewport((prev) => ({
                  ...prev,
                  [chosen.viewport]: chosen.id,
                }));
                if (!chosen.rotatable) {
                  setDeviceLandscape(false);
                }
              }}
            >
              <SelectTrigger size="sm" className="h-7 text-[11px] min-w-[175px] bg-background/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(["desktop", "tablet", "mobile"] as const).map((vpGroup) => (
                  <SelectGroup key={vpGroup}>
                    <SelectLabel className="text-[10px] uppercase tracking-wider">
                      {vpGroup}
                    </SelectLabel>
                    {STUDIO_DEVICE_PRESETS.filter((p) => p.viewport === vpGroup).map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>

            {/* Orientation Toggle (Tablet / Mobile) */}
            {activeDevicePreset.rotatable && (
              <Button
                type="button"
                variant={deviceLandscape ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[11px] gap-1"
                onClick={() => setDeviceLandscape((l) => !l)}
                title="Rotate device orientation (Portrait / Landscape)"
              >
                <RotateCw className="w-3 h-3" />
                <span>{deviceLandscape ? "Landscape" : "Portrait"}</span>
              </Button>
            )}

            <div className="h-4 w-px bg-border" />

            {/* Scrollable Options */}
            <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setScrollMode("scrollable")}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${scrollMode === "scrollable"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
                title="Allow scrolling inside the browser viewport"
              >
                <ArrowUpDown className="w-3 h-3" />
                <span>Scrollable</span>
              </button>
              <button
                type="button"
                onClick={() => setScrollMode("fixed")}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${scrollMode === "fixed"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
                title="Clip strictly to the visible viewport (no scroll)"
              >
                <Lock className="w-3 h-3" />
                <span>Fold Only</span>
              </button>
            </div>

            {scrollMode === "scrollable" && (
              <Button
                type="button"
                variant={showScrollbar ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2 text-[11px] gap-1"
                onClick={() => setShowScrollbar((s) => !s)}
                title="Toggle scrollbar visibility inside the device browser"
              >
                {showScrollbar ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <EyeOff className="w-3 h-3" />
                )}
                <span>Scrollbar</span>
              </Button>
            )}
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 bg-background/70 border border-border rounded-md p-0.5">
            {(
              [
                { value: "fit", label: "Fit" },
                { value: 0.5, label: "50%" },
                { value: 0.75, label: "75%" },
                { value: 1, label: "100%" },
              ] as const
            ).map((z) => (
              <button
                key={String(z.value)}
                type="button"
                onClick={() => setDeviceZoom(z.value)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${deviceZoom === z.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3-Pane Studio Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <StudioLeftPanel
          sections={sections}
          selectedSectionId={selectedSectionId}
          selectedBindingId={selectedBindingId}
          customComponents={customComponents}
          layoutNodeLabel={layoutNode ? `Layout: ${layoutNode.data?.label || "layout"}` : null}
          onJumpToLayout={
            layoutNode
              ? () => router.push(`/project/${projectId}/pages/${layoutNode.id}?mode=design`)
              : undefined
          }
          onSelectSection={(secId) => {
            setSelectedSectionId(secId);
            setSelectedBindingId(null);
          }}
          onSelectBinding={(secId, bId) => {
            setSelectedSectionId(secId);
            setSelectedBindingId(bId);
          }}
          onAddSection={handleAddSection}
          onInsertBrick={(secId, type, customComp) =>
            handleInsertBrick(secId, type, customComp)
          }
          onToggleStudioHidden={(secId, bId) => {
            const sec = sections.find((s) => s.id === secId);
            const b = sec?.componentBindings?.find((item) => item.id === bId);
            if (!b) return;
            handleUpdateBinding(secId, bId, {
              visibilityRule: {
                mode: b.visibilityRule?.mode || "always",
                ...b.visibilityRule,
                studioHidden: !b.visibilityRule?.studioHidden,
              },
            });
          }}
          onToggleLocked={(secId, bId) => {
            const sec = sections.find((s) => s.id === secId);
            const b = sec?.componentBindings?.find((item) => item.id === bId);
            if (!b) return;
            handleUpdateBinding(secId, bId, { locked: !b.locked });
          }}
          onAdjustZOrder={(secId, bId, delta) => {
            const sec = sections.find((s) => s.id === secId);
            const b = sec?.componentBindings?.find((item) => item.id === bId);
            if (!b) return;
            const nextOrder = Math.max(0, Math.min(19, (b.zOrder ?? 0) + delta));
            handleUpdateBinding(secId, bId, {
              stackTier: b.stackTier === "flow" && delta > 0 ? "elevated" : b.stackTier || "elevated",
              zOrder: nextOrder,
            });
          }}
          onDeleteBinding={handleDeleteBinding}
          onOpenOverlayArtboard={(secId, bId) => setActiveOverlay({ sectionId: secId, bindingId: bId })}
          onOpenCreateCustomComponent={() => {
            setCustomSourceBinding(null);
            setCustomModalOpen(true);
          }}
        />

        <StudioCanvasBoard
          pageNode={pageNode}
          layoutNode={layoutNode}
          sections={sections}
          selectedSectionId={selectedSectionId}
          selectedBindingId={selectedBindingId}
          activeOverlay={activeOverlay}
          viewport={viewport}
          showGrid={showGrid}
          darkPreview={darkPreview}
          motionReplayKey={motionReplayKey}
          customComponents={customComponents}
          devicePreview={devicePreview}
          devicePreset={activeDevicePreset}
          deviceLandscape={deviceLandscape}
          scrollMode={scrollMode}
          showScrollbar={showScrollbar}
          deviceZoom={deviceZoom}
          pageTitle={pageTitle}
          pageUrl={pageUrl}
          onReplayMotion={() => setMotionReplayKey((k) => k + 1)}
          onSelectSection={(secId) => {
            setSelectedSectionId(secId);
            setSelectedBindingId(null);
          }}
          onSelectBinding={(secId, bId) => {
            setSelectedSectionId(secId);
            setSelectedBindingId(bId);
          }}
          onDropNewBrick={(secId, type, placement, customId) => {
            const customComp = customId
              ? customComponents.find((c) => c.id === customId)
              : undefined;
            handleInsertBrick(secId, type, customComp, placement);
          }}
          onMoveResizeBrick={(secId, bId, nextGrid) => {
            handleUpdateBinding(secId, bId, { grid: nextGrid });
          }}
          onUpdateBinding={handleUpdateBinding}
          onOpenOverlay={(secId, bId) => setActiveOverlay({ sectionId: secId, bindingId: bId })}
          onCloseOverlay={() => setActiveOverlay(null)}
          onJumpToLayout={
            layoutNode
              ? () => router.push(`/project/${projectId}/pages/${layoutNode.id}?mode=design`)
              : undefined
          }
        />

        <StudioRightInspector
          section={activeSection}
          binding={activeBinding}
          onUpdateSection={handleUpdateSection}
          onUpdateBinding={handleUpdateBinding}
          onDeleteBinding={handleDeleteBinding}
          onOpenOverlayArtboard={(secId, bId) => setActiveOverlay({ sectionId: secId, bindingId: bId })}
          onSaveAsCustomComponent={(b) => {
            setCustomSourceBinding(b);
            setCustomModalOpen(true);
          }}
        />
      </div>

      <CustomComponentDialog
        open={customModalOpen}
        onOpenChange={setCustomModalOpen}
        sourceBinding={customSourceBinding}
        onSave={handleSaveCustomComponent}
      />
    </div>
  );
}
