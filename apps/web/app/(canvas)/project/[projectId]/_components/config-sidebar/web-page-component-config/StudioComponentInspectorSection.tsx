"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Box,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Layout,
  Pencil,
  Sliders,
} from "lucide-react";
import {
  CustomStudioComponent,
  PageSection,
  SectionTypeMismatch,
  StudioComponentNode,
  StudioFrameNode,
  StudioNode,
  ThemeDesignTokens,
  buildThemePreviewCssVars,
  findEnclosingSectionId,
  findStudioNodeById,
  formatVisibilityRuleBadge,
  getWebPageTypeMismatches,
} from "@workspace/canvas";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { cn } from "@workspace/ui/lib/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Separator } from "@workspace/ui/components/separator";
import { ComponentBreadcrumbsHeader } from "./ComponentBreadcrumbsHeader";
import { StudioNodeRenderer } from "@/app/(canvas)/project/[projectId]/pages/[nodeId]/_components/studio/StudioNodeRenderer";
import {
  LIGHT_PREVIEW_CSS_VARS,
  StudioPreviewThemeContext,
} from "@/app/(canvas)/project/[projectId]/pages/[nodeId]/_components/studio/StudioBrickRenderer";
import { StudioBindingInspector } from "@/app/(canvas)/project/[projectId]/pages/[nodeId]/_components/studio/StudioBindingInspector";
import {
  StudioCatalogDataOption,
  resolveStudioDataAndFunctionCatalog,
} from "@/app/(canvas)/project/[projectId]/pages/[nodeId]/_components/studio/studioCatalog";
import { listWebAppRouterEntries } from "@/app/(canvas)/project/[projectId]/pages/[nodeId]/_components/studio/studioLayoutUtils";

export interface StudioComponentInspectorSectionProps {
  projectId: string;
  componentId: string;
  nodeId: string;
  sectionId?: string;
  initialElementId?: string;
  studioRoot: StudioFrameNode;
  targetStudioNode: StudioNode;
  effectivePageNode: BackendNode;
  effectiveWebAppNode: BackendNode | null;
  effectiveAllNodes: BackendNode[];
  allEdges: BackendEdge[];
  onUpdateStudioNode: (targetNodeId: string, patch: Partial<StudioNode>) => void;
  onEnsureStateSubscribed: (opt: StudioCatalogDataOption) => void;
  onNavigateBack: () => void;
  onNavigateToPage: () => void;
  onNavigateToSection: () => void;
  embedded?: boolean;
}

function hasStudioNodeBindings(node: StudioNode): boolean {
  if (node.nodeType !== "component") return false;
  if (node.valueStateName || node.actionId || node.disabledStateName || node.loadingStateName) {
    return true;
  }
  if (node.bindings && Object.keys(node.bindings).length > 0) return true;
  if (node.eventBindings && Object.keys(node.eventBindings).length > 0) return true;
  return false;
}

export const StudioComponentInspectorSection: React.FC<StudioComponentInspectorSectionProps> = ({
  projectId,
  componentId,
  nodeId,
  sectionId,
  initialElementId,
  studioRoot,
  targetStudioNode,
  effectivePageNode,
  effectiveWebAppNode,
  effectiveAllNodes,
  allEdges,
  onUpdateStudioNode,
  onEnsureStateSubscribed,
  onNavigateBack,
  onNavigateToPage,
  onNavigateToSection,
  embedded = false,
}) => {
  const router = useRouter();

  const resolveInitialSelection = (): string => {
    if (initialElementId && findStudioNodeById(targetStudioNode, initialElementId)) {
      return initialElementId;
    }
    return targetStudioNode.id;
  };

  const [selectedStudioNodeId, setSelectedStudioNodeId] = useState<string>(resolveInitialSelection);
  const [hoveredStudioNodeId, setHoveredStudioNodeId] = useState<string | null>(null);
  const [collapsedTreeIds, setCollapsedTreeIds] = useState<Set<string>>(new Set());

  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialElementId && findStudioNodeById(targetStudioNode, initialElementId)) {
      setSelectedStudioNodeId(initialElementId);
    } else {
      setSelectedStudioNodeId(componentId);
    }
  }, [componentId, initialElementId]);

  useEffect(() => {
    if (!findStudioNodeById(targetStudioNode, selectedStudioNodeId)) {
      setSelectedStudioNodeId(targetStudioNode.id);
    }
  }, [targetStudioNode, selectedStudioNodeId]);

  useEffect(() => {
    if (renamingNodeId) {
      const raf = requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [renamingNodeId]);

  const selectedStudioNode: StudioNode = useMemo(
    () => findStudioNodeById(targetStudioNode, selectedStudioNodeId) || targetStudioNode,
    [targetStudioNode, selectedStudioNodeId],
  );

  const activeSections: PageSection[] = useMemo(
    () => (Array.isArray(effectivePageNode.data?.sections) ? effectivePageNode.data.sections : []),
    [effectivePageNode.data?.sections],
  );

  const targetSection = useMemo(
    () =>
      activeSections.find((s) => s.id === sectionId) ||
      activeSections.find((s) =>
        (s.componentBindings || []).some((c) => c.id === componentId),
      ) ||
      activeSections[0],
    [activeSections, sectionId, componentId],
  );

  const customComponents: CustomStudioComponent[] =
    effectiveWebAppNode?.data?.customComponents || [];

  const themeTokens: ThemeDesignTokens = useMemo(
    () => effectiveWebAppNode?.data?.themeTokens || {},
    [effectiveWebAppNode?.data?.themeTokens],
  );

  const themeStyle = useMemo(
    () =>
      (Object.keys(themeTokens).length > 0
        ? buildThemePreviewCssVars(themeTokens, false)
        : LIGHT_PREVIEW_CSS_VARS) as React.CSSProperties,
    [themeTokens],
  );

  const appRouterEntries = useMemo(
    () => listWebAppRouterEntries(effectiveWebAppNode, effectiveAllNodes, allEdges),
    [effectiveWebAppNode, effectiveAllNodes, allEdges],
  );

  const enclosingSectionId = useMemo(() => {
    const matched = findEnclosingSectionId(studioRoot, selectedStudioNode.id);
    if (matched) return matched;
    return targetSection?.id ?? null;
  }, [studioRoot, selectedStudioNode.id, targetSection?.id]);

  const catalog = useMemo(
    () =>
      resolveStudioDataAndFunctionCatalog({
        pageNode: effectivePageNode,
        webAppNode: effectiveWebAppNode,
        allNodes: effectiveAllNodes,
        allEdges,
        sections: activeSections,
        studioRoot,
        appRouterEntries,
        targetSectionId: enclosingSectionId,
      }),
    [
      effectivePageNode,
      effectiveWebAppNode,
      effectiveAllNodes,
      allEdges,
      activeSections,
      studioRoot,
      appRouterEntries,
      enclosingSectionId,
    ],
  );

  const endpoints = useBackendCanvasStore((s) => s.endpoints);
  const pageTypeMismatches: SectionTypeMismatch[] = useMemo(
    () =>
      getWebPageTypeMismatches(
        activeSections,
        effectiveAllNodes,
        effectivePageNode?.data?.localHooks,
        { endpoints, studioRoot },
      ),
    [activeSections, effectiveAllNodes, effectivePageNode?.data?.localHooks, endpoints, studioRoot],
  );

  const startRename = (node: StudioNode, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setRenamingNodeId(node.id);
    setRenameText(node.label || node.name || "");
  };

  const commitRename = (node: StudioNode) => {
    const trimmed = renameText.trim();
    setRenamingNodeId(null);
    if (!trimmed || trimmed === (node.label || node.name)) return;

    if (node.nodeType === "component") {
      const bindingsPatch: StudioComponentNode["bindings"] = {
        ...(node.bindings || {}),
        ...(node.componentType === "text" || node.bindings?.text?.kind === "static"
          ? { text: { kind: "static", value: trimmed } }
          : {}),
        ...(node.bindings?.label?.kind === "static"
          ? { label: { kind: "static", value: trimmed } }
          : {}),
      };
      onUpdateStudioNode(node.id, {
        name: trimmed,
        label: trimmed,
        ...(Object.keys(bindingsPatch).length > 0 ? { bindings: bindingsPatch } : {}),
      });
    } else {
      onUpdateStudioNode(node.id, {
        name: trimmed,
        label: trimmed,
      });
    }
  };

  const cancelRename = () => {
    setRenamingNodeId(null);
    setRenameText("");
  };

  const toggleCollapse = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedTreeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTreeItem = (node: StudioNode, depth: number): React.ReactNode => {
    const isFrame = node.nodeType === "frame";
    const hasChildren = isFrame && node.children.length > 0;
    const slotEntries =
      node.nodeType === "component" && node.slots
        ? Object.entries(node.slots).filter(([, slotFrame]) => slotFrame.children.length > 0)
        : [];
    const hasNested = hasChildren || slotEntries.length > 0;
    const isCollapsed = collapsedTreeIds.has(node.id);
    const isSelected = selectedStudioNode.id === node.id;
    const isBound = hasStudioNodeBindings(node);
    const nodeErrors = pageTypeMismatches.filter(
      (m) =>
        m.itemId === node.id ||
        (!m.itemId &&
          node.nodeType === "component" &&
          m.itemName === (node.name || node.componentType)),
    );
    const hasError = nodeErrors.length > 0;
    const visBadge = formatVisibilityRuleBadge(node.visibilityRule);

    return (
      <div key={node.id} className="flex flex-col">
        <div
          onClick={() => setSelectedStudioNodeId(node.id)}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={cn(
            "group flex items-center justify-between gap-1.5 pr-2 py-1.5 rounded-md text-xs cursor-pointer transition-colors border",
            isSelected
              ? "bg-violet-500/15 border-violet-500/40 text-foreground"
              : "border-transparent hover:bg-muted/50 text-foreground/85",
            hasError && !isSelected && "bg-destructive/10 border-destructive/30",
          )}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {hasNested ? (
              <button
                type="button"
                onClick={(e) => toggleCollapse(node.id, e)}
                className="p-0.5 rounded hover:bg-muted text-muted-foreground shrink-0 cursor-pointer"
              >
                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            {isFrame ? (
              <Layers size={12} className="text-violet-500 shrink-0" />
            ) : (
              <Box size={12} className="text-purple-500 shrink-0" />
            )}

            {renamingNodeId === node.id ? (
              <div
                className="flex-1 min-w-0"
                onClick={(e) => e.stopPropagation()}
              >
                <Input
                  ref={renameInputRef}
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  onBlur={() => commitRename(node)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename(node);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      cancelRename();
                    }
                  }}
                  className="h-6 px-1.5 text-xs font-mono"
                />
              </div>
            ) : (
              <span
                onDoubleClick={(e) => startRename(node, e)}
                title="Double-click to rename element"
                className="font-medium truncate text-[11px]"
              >
                {node.label || node.name || "Element"}
              </span>
            )}

            <Badge
              variant="secondary"
              className="text-[9px] px-1.5 py-0 h-4 font-mono uppercase text-muted-foreground shrink-0"
            >
              {isFrame
                ? node.frameLayout?.display || "group"
                : node.nodeType === "component"
                  ? node.componentType
                  : "children"}
            </Badge>

            {isBound && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                title="Has bound state or action"
              />
            )}
            {visBadge && (
              <span
                className="text-[9px] font-mono px-1 rounded bg-sky-500/15 text-sky-500 shrink-0"
                title={visBadge}
              >
                if
              </span>
            )}
            {hasError && (
              <span title={nodeErrors.map((m) => m.message).join("\n")} className="shrink-0">
                <AlertCircle size={11} className="text-destructive" />
              </span>
            )}
          </div>

          {renamingNodeId !== node.id && (
            <button
              type="button"
              onClick={(e) => startRename(node, e)}
              title="Rename element"
              className={cn(
                "p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-opacity shrink-0 cursor-pointer",
                isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              )}
            >
              <Pencil size={11} />
            </button>
          )}
        </div>

        {!isCollapsed && hasChildren && isFrame && (
          <div className="flex flex-col gap-0.5 mt-0.5">
            {node.children.map((child) => renderTreeItem(child, depth + 1))}
          </div>
        )}

        {!isCollapsed && slotEntries.length > 0 && (
          <div className="flex flex-col gap-0.5 mt-0.5">
            {slotEntries.map(([slotKey, slotFrame]) => (
              <div key={slotKey} className="flex flex-col gap-0.5">
                {slotFrame.children.map((child) => renderTreeItem(child, depth + 1))}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const displayLabel = targetStudioNode.label || targetStudioNode.name || "Component";

  return (
    <div className={cn("flex flex-col gap-4 font-sans text-foreground", !embedded && "pb-12")}>
      {/* 1. Breadcrumbs Header */}
      {!embedded && (
        <ComponentBreadcrumbsHeader
          pageLabel={effectivePageNode.data?.label || "Page"}
          sectionId={targetSection?.id}
          sectionName={targetSection?.name}
          displayLabel={displayLabel}
          nodeId={nodeId}
          onNavigateBack={onNavigateBack}
          onNavigateToPage={onNavigateToPage}
          onNavigateToSection={onNavigateToSection}
        />
      )}

      {/* 2. Exact Live Studio Component Preview */}
      <div className="rounded-xl border border-border/70 bg-card overflow-hidden">
        <div className="px-3 py-2 border-b border-border/60 bg-muted/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <Layout size={12} className="text-violet-500" />
            <span>Studio Preview</span>
            <span className="text-[10px] font-normal text-muted-foreground">
              (click element to inspect)
            </span>
          </div>
          {projectId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                router.push(
                  `/project/${projectId}/pages/${nodeId}?mode=design&selected=${encodeURIComponent(selectedStudioNode.id)}`,
                )
              }
              className="h-6 px-2 text-[10px] text-indigo-500 hover:text-indigo-400 hover:bg-indigo-500/10 gap-1 cursor-pointer"
            >
              <span>Open in Studio</span>
              <ExternalLink size={10} />
            </Button>
          )}
        </div>

        <StudioPreviewThemeContext.Provider value={{ darkPreview: false, themeStyle }}>
          <div
            style={themeStyle}
            className={cn(
              "p-4 pt-6 bg-background text-foreground overflow-auto flex items-start justify-start",
              embedded ? "max-h-[340px]" : "max-h-[260px]",
            )}
          >
            <div className="w-full min-w-0">
              <StudioNodeRenderer
                node={targetStudioNode}
                viewport="desktop"
                readOnly={true}
                selectionOnly={true}
                showInlineSelection={true}
                selectedNodeId={selectedStudioNode.id}
                selectedNodeIds={[selectedStudioNode.id]}
                hoveredNodeId={hoveredStudioNodeId}
                customComponents={customComponents}
                motionReplayKey={0}
                onSelectNode={(nid) => setSelectedStudioNodeId(nid)}
                onHoverNode={(nid) => setHoveredStudioNodeId(nid)}
                onUpdateNode={() => {}}
              />
            </div>
          </div>
        </StudioPreviewThemeContext.Provider>
      </div>

      {/* 3. Component & Nested Elements List (with inline rename) */}
      <div className="rounded-xl border border-border/70 bg-card overflow-hidden">
        <div className="px-3 py-2 border-b border-border/60 bg-muted/30 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
            <Layers size={12} className="text-purple-500" />
            <span>Elements</span>
          </div>
          <span className="text-[10px] text-muted-foreground">
            Double-click or click pencil to rename
          </span>
        </div>

        <div className="p-1.5 flex flex-col gap-0.5">
          {renderTreeItem(targetStudioNode, 0)}
        </div>
      </div>

      <Separator className="bg-border/50" />

      {/* 4. Editable Props & Bindings Inspector for Selected Element */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sliders size={13} className="text-primary shrink-0" />
            <span className="text-xs font-semibold truncate">
              {selectedStudioNode.label || selectedStudioNode.name}
            </span>
            <Badge variant="outline" className="text-[9px] font-mono px-1.5 py-0 shrink-0">
              {selectedStudioNode.nodeType === "frame"
                ? selectedStudioNode.frameLayout?.display || "group"
                : selectedStudioNode.nodeType === "component"
                  ? selectedStudioNode.componentType
                  : "children"}
            </Badge>
          </div>
        </div>

        {selectedStudioNode.nodeType === "component" ? (
          <StudioBindingInspector
            selectedNode={selectedStudioNode}
            studioRoot={studioRoot}
            sections={activeSections}
            appRouterEntries={appRouterEntries}
            catalog={catalog}
            realtimeConnections={effectivePageNode.data?.realtimeConnections || []}
            typeMismatches={pageTypeMismatches}
            onEnsureStateSubscribed={onEnsureStateSubscribed}
            onUpdateNode={onUpdateStudioNode}
            onSelectNode={(nid) => setSelectedStudioNodeId(nid)}
          />
        ) : selectedStudioNode.nodeType === "frame" ? (
          <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-2 text-xs text-muted-foreground">
            <p>
              Group container with{" "}
              <span className="font-semibold text-foreground">
                {selectedStudioNode.children.length}
              </span>{" "}
              nested {selectedStudioNode.children.length === 1 ? "element" : "elements"}.
              Select any nested element above or in the Studio Preview to inspect and edit its prop mappings.
            </p>
            {selectedStudioNode.children.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedStudioNode.children.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => setSelectedStudioNodeId(child.id)}
                    className="px-2 py-1 rounded-md border border-border/60 bg-background hover:bg-muted text-[11px] font-medium text-foreground cursor-pointer transition-colors"
                  >
                    {child.label || child.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
