"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import { Id } from "@workspace/backend/_generated/dataModel";
import {
  ComponentBindingType,
  CustomStudioComponent,
  PageSection,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
  ThemeDesignTokens,
  buildDefaultStudioNode,
  countChildrenSlots,
  deleteStudioNode,
  duplicateStudioNode,
  ensureLayoutHasChildrenSlot,
  findParentFrame,
  findStudioNodeById,
  insertStudioNode,
  moveStudioNode,
  pageRouteToUrl,
  parsePageRoute,
  resolveNodeEffectiveLayout,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
} from "@workspace/canvas";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { compileWebPageNode, compileWebPageNodes } from "@/lib/compiler/compileWebPageNode";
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
  Box,
  Columns,
  Construction,
  Eye,
  EyeOff,
  Laptop,
  Lock,
  MonitorSmartphone,
  Moon,
  Palette,
  Play,
  RotateCw,
  Rows,
  Save,
  Smartphone,
  Square,
  Sun,
  Tablet,
  Trash2,
  Type,
} from "lucide-react";
import { toast } from "sonner";
import { StudioLeftPanel } from "./StudioLeftPanel";
import { StudioDesignStage } from "./StudioDesignStage";
import {
  DEFAULT_DEVICE_PRESET_BY_VIEWPORT,
  DeviceScrollMode,
  DeviceZoomMode,
  STUDIO_DEVICE_PRESETS,
  getDevicePresetById,
} from "./DevicePreviewFrame";
import { StudioRightInspector } from "./StudioRightInspector";
import { CustomComponentDialog } from "./CustomComponentDialog";
import {
  StudioDocumentRecord,
  isLayoutPageNode,
  listWebAppRouterEntries,
  mergeStudioDocumentsIntoNodes,
  resolveLayoutNodeForPage,
  resolveNextjsSegmentChain,
  resolveNodeStudioRoot,
  syncSidebarNodePositionForSide,
} from "./studioLayoutUtils";
import type { ActiveStudioDrag } from "./studioInteractions";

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
  // Dedicated webpage_studio_documents table (never mutates canvas_backend_nodes)
  const dbStudioDocs = useQuery(api.canvas.getStudioDocumentsByProject, {
    projectId: projectId as Id<"projects">,
  });
  const upsertStudioDocument = useMutation(api.canvas.upsertStudioDocument);

  const [localStudioDocs, setLocalStudioDocs] = useState<
    Record<string, StudioDocumentRecord>
  >({});

  const studioDocsMap = useMemo(() => {
    const merged: Record<string, StudioDocumentRecord> = {};
    if (Array.isArray(dbStudioDocs)) {
      for (const doc of dbStudioDocs) {
        merged[doc.nodeId] = {
          nodeId: doc.nodeId,
          docType: doc.docType,
          studioSchemaVersion: doc.studioSchemaVersion,
          studioRoot: doc.studioRoot as StudioFrameNode | undefined,
          layoutScope: doc.layoutScope,
          customComponents: doc.customComponents as CustomStudioComponent[] | undefined,
          themeTokens: doc.themeTokens as ThemeDesignTokens | undefined,
          updatedAt: doc.updatedAt,
        };
      }
    }
    for (const [nodeId, localDoc] of Object.entries(localStudioDocs)) {
      const dbDoc = merged[nodeId];
      if (!dbDoc || (localDoc.updatedAt ?? 0) >= (dbDoc.updatedAt ?? 0)) {
        merged[nodeId] = localDoc;
      }
    }
    return merged;
  }, [dbStudioDocs, localStudioDocs]);

  const effectiveAllNodes = useMemo(
    () => mergeStudioDocumentsIntoNodes(allNodes, studioDocsMap),
    [allNodes, studioDocsMap],
  );
  const effectiveWebAppNode = useMemo(
    () =>
      webAppNode
        ? effectiveAllNodes.find((n) => n.id === webAppNode.id) || webAppNode
        : null,
    [webAppNode, effectiveAllNodes],
  );
  const effectiveEntryPageNode = useMemo(
    () => effectiveAllNodes.find((n) => n.id === pageNode.id) || pageNode,
    [effectiveAllNodes, pageNode],
  );

  // Active Next.js App Router target node (can switch in-place between Layouts and Pages)
  const [activeTargetNodeId, setActiveTargetNodeId] = useState<string>(pageNode.id);
  useEffect(() => {
    setActiveTargetNodeId(pageNode.id);
  }, [pageNode.id]);

  const activeTargetNode = useMemo(
    () =>
      effectiveAllNodes.find((n) => n.id === activeTargetNodeId) ||
      effectiveEntryPageNode,
    [effectiveAllNodes, activeTargetNodeId, effectiveEntryPageNode],
  );
  const isLayoutTarget = isLayoutPageNode(activeTargetNode);

  const studioRoot: StudioFrameNode = useMemo(
    () => resolveNodeStudioRoot(activeTargetNode),
    [activeTargetNode],
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(studioRoot.id);
  const [activeOverlayNodeId, setActiveOverlayNodeId] = useState<string | null>(null);
  const [viewport, setViewport] = useState<StudioBreakpoint>("desktop");
  const [devicePreview, setDevicePreview] = useState(false);
  const [devicePresetByViewport, setDevicePresetByViewport] = useState<
    Record<StudioBreakpoint, string>
  >(DEFAULT_DEVICE_PRESET_BY_VIEWPORT);
  const [deviceLandscape, setDeviceLandscape] = useState(false);
  const [scrollMode, setScrollMode] = useState<DeviceScrollMode>("scrollable");
  const [showScrollbar, setShowScrollbar] = useState(true);
  const [deviceZoom, setDeviceZoom] = useState<DeviceZoomMode>("fit");
  const [darkPreview, setDarkPreview] = useState(true);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [activeDrag, setActiveDrag] = useState<ActiveStudioDrag | null>(null);

  // Keep selection valid when switching between Layouts and Pages
  useEffect(() => {
    setSelectedNodeId(studioRoot.id);
    setActiveOverlayNodeId(null);
  }, [activeTargetNode.id, studioRoot.id]);

  const activeDevicePreset = useMemo(
    () => getDevicePresetById(devicePresetByViewport[viewport]),
    [devicePresetByViewport, viewport],
  );

  const rawPageLabel =
    typeof activeTargetNode.data?.label === "string" ? activeTargetNode.data.label : "";
  const pageRoute = pageRouteToUrl(rawPageLabel);
  const pageTitle = parsePageRoute(rawPageLabel) || rawPageLabel || "Page";
  const appPort = webAppNode?.data?.port || "3000";
  const pageUrl = `http://localhost:${appPort}${pageRoute}`;

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSourceBinding, setCustomSourceBinding] =
    useState<SectionComponentBinding | null>(null);

  const customComponents: CustomStudioComponent[] =
    effectiveWebAppNode?.data?.customComponents || [];
  const themeTokens: ThemeDesignTokens =
    effectiveWebAppNode?.data?.themeTokens || {};

  const appRouterEntries = useMemo(
    () => listWebAppRouterEntries(effectiveWebAppNode, effectiveAllNodes, allEdges),
    [effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const segmentChain = useMemo(
    () =>
      resolveNextjsSegmentChain(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const directLayoutNode = useMemo(
    () =>
      resolveLayoutNodeForPage(
        activeTargetNode,
        effectiveWebAppNode,
        effectiveAllNodes,
        allEdges,
      ),
    [activeTargetNode, effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const childPagesForLayout = useMemo(() => {
    if (!isLayoutTarget) return [];
    return appRouterEntries
      .filter((entry) => entry.kind === "page")
      .map((entry) => entry.node)
      .filter((candidate) => {
        const chain = resolveNextjsSegmentChain(
          candidate,
          effectiveWebAppNode,
          effectiveAllNodes,
          allEdges,
        );
        return chain.some((seg) => seg.node?.id === activeTargetNode.id);
      });
  }, [
    isLayoutTarget,
    appRouterEntries,
    effectiveWebAppNode,
    effectiveAllNodes,
    allEdges,
    activeTargetNode.id,
  ]);

  const activeSections: PageSection[] = useMemo(
    () => (Array.isArray(activeTargetNode.data?.sections) ? activeTargetNode.data.sections : []),
    [activeTargetNode.data?.sections],
  );

  const persistStudioRoot = useCallback(
    (nextRoot: StudioFrameNode) => {
      const normalizedRoot = isLayoutTarget
        ? ensureLayoutHasChildrenSlot(nextRoot)
        : nextRoot;
      const now = Date.now();
      const layoutScope = activeTargetNode.data?.layoutScope;

      setLocalStudioDocs((prev) => ({
        ...prev,
        [activeTargetNode.id]: {
          ...(prev[activeTargetNode.id] || {}),
          nodeId: activeTargetNode.id,
          docType: "page",
          studioSchemaVersion: 2,
          studioRoot: normalizedRoot,
          ...(layoutScope ? { layoutScope } : {}),
          updatedAt: now,
        },
      }));

      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: activeTargetNode.id,
        docType: "page",
        studioSchemaVersion: 2,
        studioRoot: normalizedRoot,
        ...(layoutScope ? { layoutScope } : {}),
      }).catch(() => {});
    },
    [
      isLayoutTarget,
      activeTargetNode.id,
      activeTargetNode.data?.layoutScope,
      projectId,
      upsertStudioDocument,
    ],
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<StudioNode>) => {
      let next = updateStudioNodeById(studioRoot, nodeId, (node) => ({
        ...node,
        ...patch,
      }) as StudioNode);

      const nextSidebarSide =
        patch.propMappings && "sidebarSide" in patch.propMappings
          ? patch.propMappings.sidebarSide
          : undefined;
      if (nextSidebarSide === "left" || nextSidebarSide === "right") {
        next = syncSidebarNodePositionForSide(next, nodeId, nextSidebarSide, viewport);
      }

      persistStudioRoot(next);
    },
    [studioRoot, viewport, persistStudioRoot],
  );

  const handleInsertIntoFrame = useCallback(
    (
      frameId: string,
      componentType: ComponentBindingType,
      index?: number,
      customComponentId?: string,
      initialLayoutPatch?: Partial<StudioBoxLayout>,
    ) => {
      const customComp = customComponentId
        ? customComponents.find((c) => c.id === customComponentId)
        : undefined;
      const baseName = customComp
        ? customComp.name
        : componentType === "stack-v"
          ? "Stack"
          : componentType === "stack-h"
            ? "Row Stack"
            : componentType === "div"
              ? "Div"
              : componentType === "children-slot"
                ? "{children}"
                : `${componentType.charAt(0).toUpperCase() + componentType.slice(1)}`;
      const baseNode = buildDefaultStudioNode({
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: baseName,
        componentType,
        customComponentId,
      });
      const newNode: StudioNode = initialLayoutPatch
        ? {
            ...baseNode,
            layout: {
              ...baseNode.layout,
              ...initialLayoutPatch,
            },
          }
        : baseNode;

      const next = insertStudioNode(studioRoot, frameId, newNode, index);
      persistStudioRoot(next);
      setSelectedNodeId(newNode.id);
    },
    [studioRoot, customComponents, persistStudioRoot],
  );

  const handleInsertFromPalette = useCallback(
    (componentType: ComponentBindingType, customComp?: CustomStudioComponent) => {
      let targetFrameId = studioRoot.id;
      let targetIndex: number | undefined;

      if (selectedNodeId) {
        const selected = findStudioNodeById(studioRoot, selectedNodeId);
        if (selected?.nodeType === "frame") {
          targetFrameId = selected.id;
        } else if (selected) {
          const parentInfo = findParentFrame(studioRoot, selected.id);
          if (parentInfo) {
            targetFrameId = parentInfo.parent.id;
            targetIndex = parentInfo.index + 1;
          }
        }
      }

      handleInsertIntoFrame(
        targetFrameId,
        componentType,
        targetIndex,
        customComp?.id,
      );
    },
    [studioRoot, selectedNodeId, handleInsertIntoFrame],
  );

  const handleMoveNode = useCallback(
    (nodeId: string, targetFrameId: string, targetIndex?: number) => {
      let next = moveStudioNode(studioRoot, nodeId, targetFrameId, targetIndex);
      if (next !== studioRoot) {
        const movedNode = findStudioNodeById(next, nodeId);
        const parentInfo = findParentFrame(next, nodeId);
        if (
          movedNode &&
          movedNode.nodeType === "component" &&
          movedNode.componentType === "sidebar" &&
          parentInfo &&
          parentInfo.parent.children.length > 1
        ) {
          const parentDisplay = resolveNodeEffectiveLayout(
            parentInfo.parent,
            viewport,
          ).frameLayout?.display;
          if (parentDisplay === "stack-h") {
            const inferredSide =
              parentInfo.index === parentInfo.parent.children.length - 1
                ? "right"
                : parentInfo.index === 0
                  ? "left"
                  : null;
            if (inferredSide) {
              next = updateStudioNodeById(next, nodeId, (n) =>
                n.nodeType === "component"
                  ? {
                      ...n,
                      propMappings: {
                        ...(n.propMappings || {}),
                        sidebarSide: inferredSide,
                      },
                      bindings: {
                        ...(n.bindings || {}),
                        sidebarSide: { kind: "static", value: inferredSide },
                      },
                    }
                  : n,
              );
            }
          }
        }
        persistStudioRoot(next);
        setSelectedNodeId(nodeId);
      }
    },
    [studioRoot, viewport, persistStudioRoot],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (nodeId === studioRoot.id) return;
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      if (target.locked) {
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }
      if (isLayoutTarget) {
        const totalSlots = countChildrenSlots(studioRoot);
        const targetSlots = countChildrenSlots(target);
        if (totalSlots > 0 && targetSlots >= totalSlots) {
          toast.info("A Next.js Layout must keep its {children} slot.");
          return;
        }
      }

      const next = deleteStudioNode(studioRoot, nodeId, {
        protectChildrenSlot: isLayoutTarget,
      });
      if (next !== studioRoot) {
        persistStudioRoot(next);
        if (selectedNodeId === nodeId) setSelectedNodeId(studioRoot.id);
        if (activeOverlayNodeId === nodeId) setActiveOverlayNodeId(null);
      }
    },
    [
      studioRoot,
      isLayoutTarget,
      selectedNodeId,
      activeOverlayNodeId,
      persistStudioRoot,
    ],
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      const { root: next, duplicatedId } = duplicateStudioNode(studioRoot, nodeId);
      if (duplicatedId) {
        persistStudioRoot(next);
        setSelectedNodeId(duplicatedId);
      }
    },
    [studioRoot, persistStudioRoot],
  );

  const handleWrapInFrame = useCallback(
    (nodeId: string, display: StudioFrameDisplay = "stack-v") => {
      const { root: next, frameId } = wrapStudioNodeInFrame(studioRoot, nodeId, display);
      if (frameId) {
        persistStudioRoot(next);
        setSelectedNodeId(frameId);
      }
    },
    [studioRoot, persistStudioRoot],
  );

  const handleUnwrapFrame = useCallback(
    (frameId: string) => {
      const next = unwrapStudioFrame(studioRoot, frameId);
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeId(studioRoot.id);
      }
    },
    [studioRoot, persistStudioRoot],
  );

  const handleToggleNodeHidden = useCallback(
    (nodeId: string) => {
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      handleUpdateNode(nodeId, { hidden: !target.hidden });
    },
    [studioRoot, handleUpdateNode],
  );

  const handleToggleNodeLocked = useCallback(
    (nodeId: string) => {
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      handleUpdateNode(nodeId, { locked: !target.locked });
    },
    [studioRoot, handleUpdateNode],
  );

  const handleSaveCustomComponent = useCallback(
    (component: CustomStudioComponent) => {
      if (!effectiveWebAppNode) {
        toast.error("Connect this page to a WebApp node to save reusable custom components.");
        return;
      }
      const nextCustom = [...customComponents, component];
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          customComponents: nextCustom,
          updatedAt: now,
        },
      }));
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        customComponents: nextCustom,
      }).catch(() => {});
      toast.success(`Saved custom component "${component.name}"`);
    },
    [effectiveWebAppNode, customComponents, studioDocsMap, upsertStudioDocument, projectId],
  );

  const handleUpdateThemeTokens = useCallback(
    (patch: Partial<ThemeDesignTokens>) => {
      if (!effectiveWebAppNode) return;
      const nextTokens = { ...themeTokens, ...patch };
      const now = Date.now();
      setLocalStudioDocs((prev) => ({
        ...prev,
        [effectiveWebAppNode.id]: {
          ...(prev[effectiveWebAppNode.id] || studioDocsMap[effectiveWebAppNode.id]),
          nodeId: effectiveWebAppNode.id,
          docType: "webapp",
          studioSchemaVersion: 2,
          themeTokens: nextTokens,
          updatedAt: now,
        },
      }));
      void upsertStudioDocument({
        projectId: projectId as Id<"projects">,
        nodeId: effectiveWebAppNode.id,
        docType: "webapp",
        studioSchemaVersion: 2,
        themeTokens: nextTokens,
      }).catch(() => {});
    },
    [effectiveWebAppNode, themeTokens, studioDocsMap, upsertStudioDocument, projectId],
  );

  // Compile Next.js App Router layouts + page into isolated .studio-generated/
  const handleCompileAndSyncToDisk = useCallback(async () => {
    setIsSyncing(true);
    try {
      const updatedActiveNode: BackendNode = {
        ...activeTargetNode,
        data: {
          ...activeTargetNode.data,
          studioEnabled: true,
          studioSchemaVersion: 2,
          separateUiAndCode: true,
          studioRoot,
        },
      };

      const appSlug =
        effectiveWebAppNode?.data?.appSlug ||
        (effectiveWebAppNode?.data?.label
          ? effectiveWebAppNode.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")
          : "web-app");

      const updatedAllNodes = effectiveAllNodes.map((n) =>
        n.id === activeTargetNode.id ? updatedActiveNode : n,
      );
      const routerWebPages = appRouterEntries.map((e) =>
        e.node.id === activeTargetNode.id ? updatedActiveNode : e.node,
      );

      const compiled =
        routerWebPages.length > 0
          ? compileWebPageNodes(
              routerWebPages,
              [],
              [],
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
            )
          : compileWebPageNode(
              updatedActiveNode,
              [],
              [],
              updatedAllNodes,
              allEdges,
              projectName,
              [],
              appSlug,
              effectiveWebAppNode ?? undefined,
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
            `Generated ${filesToWrite.length} Next.js App Router files in ${STUDIO_GENERATED_DIR}/`,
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
  }, [
    activeTargetNode,
    studioRoot,
    effectiveWebAppNode,
    effectiveAllNodes,
    allEdges,
    appRouterEntries,
    projectName,
    themeTokens,
    outputDir,
    onFilesSynced,
  ]);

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

  const selectedNode = useMemo(
    () => (selectedNodeId ? findStudioNodeById(studioRoot, selectedNodeId) : studioRoot),
    [studioRoot, selectedNodeId],
  );

  // Keyboard shortcuts: Delete, Wrap (Ctrl/Cmd+G), Ungroup (Ctrl/Cmd+Shift+G), Duplicate (Ctrl/Cmd+D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || customModalOpen || activeOverlayNodeId) return;

      const target = e.target;
      if (target instanceof HTMLElement) {
        if (
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          Boolean(
            target.closest(
              '[contenteditable="true"], .monaco-editor, [role="textbox"], [role="listbox"], [role="option"]',
            ),
          )
        ) {
          return;
        }
      }

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "g") {
        if (!selectedNode || selectedNode.id === studioRoot.id) return;
        e.preventDefault();
        if (e.shiftKey && selectedNode.nodeType === "frame") {
          handleUnwrapFrame(selectedNode.id);
        } else {
          handleWrapInFrame(selectedNode.id, "stack-v");
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "d") {
        if (!selectedNode || selectedNode.id === studioRoot.id) return;
        e.preventDefault();
        handleDuplicateNode(selectedNode.id);
        return;
      }

      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (mod || e.altKey) return;
      if (!selectedNode || selectedNode.id === studioRoot.id) return;

      if (selectedNode.locked) {
        e.preventDefault();
        toast.info("Component is locked. Unlock it to delete.");
        return;
      }

      e.preventDefault();
      handleDeleteNode(selectedNode.id);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedNode,
    studioRoot.id,
    customModalOpen,
    activeOverlayNodeId,
    handleDeleteNode,
    handleDuplicateNode,
    handleWrapInFrame,
    handleUnwrapFrame,
  ]);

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
          Webpage Studio (Next.js App Router + Auto-Layout) — generated files are isolated in{" "}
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

          {/* Framer Quick-Insert Tools (Frame, Div, Stack H, Stack V, Text) */}
          <div className="hidden md:flex items-center bg-background/70 border border-border rounded-md p-0.5 gap-0.5">
            {(
              [
                { type: "frame" as ComponentBindingType, icon: Box, title: "Insert Frame" },
                { type: "div" as ComponentBindingType, icon: Square, title: "Insert Div" },
                { type: "stack-h" as ComponentBindingType, icon: Columns, title: "Insert Horizontal Stack" },
                { type: "stack-v" as ComponentBindingType, icon: Rows, title: "Insert Vertical Stack" },
                { type: "text" as ComponentBindingType, icon: Type, title: "Insert Text" },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.type}
                  type="button"
                  onClick={() => handleInsertFromPalette(tool.type)}
                  title={tool.title}
                  className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer transition-colors"
                >
                  <Icon className="w-3.5 h-3.5" />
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

            <div className="flex items-center bg-background/70 border border-border rounded-md p-0.5">
              <button
                type="button"
                onClick={() => setScrollMode("scrollable")}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${scrollMode === "scrollable"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
                  }`}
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
              >
                {showScrollbar ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>Scrollbar</span>
              </Button>
            )}
          </div>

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

      {/* 3-Pane Framer-Style Studio Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <StudioLeftPanel
          studioRoot={studioRoot}
          selectedNodeId={selectedNodeId}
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
          onSelectNode={(nId) => setSelectedNodeId(nId)}
          onInsertComponent={handleInsertFromPalette}
          onInsertIntoFrame={handleInsertIntoFrame}
          onMoveNode={handleMoveNode}
          onToggleNodeHidden={handleToggleNodeHidden}
          onToggleNodeLocked={handleToggleNodeLocked}
          onDeleteNode={handleDeleteNode}
          onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
          onOpenCreateCustomComponent={() => {
            setCustomSourceBinding(null);
            setCustomModalOpen(true);
          }}
          onAddStackSection={() => handleInsertIntoFrame(studioRoot.id, "stack-v")}
        />

        <StudioDesignStage
          activeTargetNode={activeTargetNode}
          segmentChain={segmentChain}
          studioRoot={studioRoot}
          childPagesForLayout={childPagesForLayout}
          selectedNodeId={selectedNodeId}
          activeOverlayNodeId={activeOverlayNodeId}
          viewport={viewport}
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
          activeDrag={activeDrag}
          onActiveDragChange={setActiveDrag}
          onReplayMotion={() => setMotionReplayKey((k) => k + 1)}
          onSelectTargetNode={(targetId) => setActiveTargetNodeId(targetId)}
          onSelectNode={(nId) => setSelectedNodeId(nId)}
          onUpdateNode={handleUpdateNode}
          onInsertIntoFrame={handleInsertIntoFrame}
          onMoveNode={handleMoveNode}
          onOpenOverlay={(nId) => setActiveOverlayNodeId(nId)}
          onCloseOverlay={() => setActiveOverlayNodeId(null)}
        />

        <StudioRightInspector
          selectedNode={selectedNode}
          studioRoot={studioRoot}
          isRootNode={selectedNode?.id === studioRoot.id}
          viewport={viewport}
          sections={activeSections}
          appRouterEntries={appRouterEntries}
          onSelectNode={(nId) => setSelectedNodeId(nId)}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={handleDeleteNode}
          onDuplicateNode={handleDuplicateNode}
          onWrapInFrame={handleWrapInFrame}
          onUnwrapFrame={handleUnwrapFrame}
          onOpenOverlayArtboard={(nId) => setActiveOverlayNodeId(nId)}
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
