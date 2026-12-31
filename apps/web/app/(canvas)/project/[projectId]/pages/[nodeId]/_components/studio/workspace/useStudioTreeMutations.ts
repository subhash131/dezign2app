"use client";

import { useCallback } from "react";
import {
  ComponentBindingType,
  CustomStudioComponent,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
  buildDefaultStudioNode,
  containsSectionContainerFrame,
  convertStudioNodeComponentType,
  countChildrenSlots,
  deleteStudioNode,
  duplicateStudioNode,
  findParentFrame,
  findStudioNodeById,
  groupStudioNodesInFrame,
  insertStudioNode,
  isSectionContainerFrame,
  isSidebarStudioNode,
  moveStudioNode,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  unwrapStudioFrame,
  updateStudioNodeById,
  wrapStudioNodeInFrame,
} from "@workspace/canvas";
import { toast } from "sonner";
import { syncSidebarNodePositionForSide } from "../studioLayoutUtils";
import { resolvePaletteInsertTarget } from "./resolvePaletteInsertTarget";

interface UseStudioTreeMutationsParams {
  studioRoot: StudioFrameNode;
  selectedNodeId: string;
  selectedNodeIds: string[];
  activeOverlayNodeId: string | null;
  viewport: StudioBreakpoint;
  isLayoutTarget: boolean;
  customComponents: CustomStudioComponent[];
  persistStudioRoot: (
    nextRoot: StudioFrameNode,
    options?: { recordHistory?: boolean; skipSectionProjection?: boolean },
  ) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setSelectedNodeIds: React.Dispatch<React.SetStateAction<string[]>>;
  setActiveOverlayNodeId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useStudioTreeMutations({
  studioRoot,
  selectedNodeId,
  selectedNodeIds,
  activeOverlayNodeId,
  viewport,
  isLayoutTarget,
  customComponents,
  persistStudioRoot,
  setSelectedNodeId,
  setSelectedNodeIds,
  setActiveOverlayNodeId,
}: UseStudioTreeMutationsParams) {
  const handleUpdateNode = useCallback(
    (nodeId: string, patch: Partial<StudioNode>) => {
      let next = updateStudioNodeById(studioRoot, nodeId, (node) => {
        const merged = {
          ...node,
          ...patch,
        } as StudioNode;
        return isSidebarStudioNode(merged) ? sanitizeSidebarStudioNode(merged) : merged;
      });

      const nextSidebarSide =
        "propMappings" in patch &&
        patch.propMappings &&
        "sidebarSide" in patch.propMappings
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
      const newNode: StudioNode =
        initialLayoutPatch && componentType !== "sidebar"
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
    [studioRoot, customComponents, persistStudioRoot, setSelectedNodeId],
  );

  const handleInsertFromPalette = useCallback(
    (componentType: ComponentBindingType, customComp?: CustomStudioComponent) => {
      const { targetFrameId, targetIndex } = resolvePaletteInsertTarget({
        studioRoot,
        componentType,
        selectedNodeId,
        activeOverlayNodeId,
      });
      handleInsertIntoFrame(
        targetFrameId,
        componentType,
        targetIndex,
        customComp?.id,
      );
    },
    [studioRoot, selectedNodeId, activeOverlayNodeId, handleInsertIntoFrame],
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
    [studioRoot, viewport, persistStudioRoot, setSelectedNodeId],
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
      if (containsSectionContainerFrame(target)) {
        toast.info("WebPageNode section containers cannot be deleted in Studio.");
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
      setSelectedNodeId,
      setActiveOverlayNodeId,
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
    [studioRoot, persistStudioRoot, setSelectedNodeId],
  );

  const handleWrapInFrame = useCallback(
    (nodeId: string, display: StudioFrameDisplay = "stack-v") => {
      const { root: next, frameId } = wrapStudioNodeInFrame(studioRoot, nodeId, display);
      if (frameId) {
        persistStudioRoot(next);
        setSelectedNodeId(frameId);
      }
    },
    [studioRoot, persistStudioRoot, setSelectedNodeId],
  );

  const handleGroupSelection = useCallback(
    (nodeIds?: string[], display: StudioFrameDisplay = "stack-v") => {
      const targetIds = nodeIds ?? selectedNodeIds;
      const res = groupStudioNodesInFrame(studioRoot, targetIds, display);
      if (res.ok && res.frameId) {
        persistStudioRoot(res.root);
        setSelectedNodeIds([res.frameId]);
        return;
      }
      if (res.reason === "different-parents") {
        toast.info(
          "Cannot group elements from different containers (e.g. Header and Footer). Select siblings in the same container.",
        );
      } else if (res.reason === "locked") {
        toast.info("Unlock selected elements before grouping.");
      } else if (res.reason === "slot-frame") {
        toast.info("Container slots cannot be grouped.");
      } else if (res.reason === "root-selected") {
        toast.info("Cannot group the root page container.");
      }
    },
    [studioRoot, selectedNodeIds, persistStudioRoot, setSelectedNodeIds],
  );

  const handleDeleteSelection = useCallback(
    (nodeIds: string[]) => {
      const targets = nodeIds
        .filter((id) => id !== studioRoot.id)
        .map((id) => findStudioNodeById(studioRoot, id))
        .filter((n): n is StudioNode => Boolean(n));
      if (targets.length === 0) return;

      if (targets.some((n) => n.locked)) {
        toast.info("One or more selected components are locked. Unlock them to delete.");
        return;
      }
      if (targets.some((n) => n.nodeType === "frame" && !findParentFrame(studioRoot, n.id))) {
        toast.info("Container slots cannot be deleted.");
        return;
      }
      if (targets.some((n) => containsSectionContainerFrame(n))) {
        toast.info("WebPageNode section containers cannot be deleted in Studio.");
        return;
      }

      let next = studioRoot;
      for (const t of targets) {
        next = deleteStudioNode(next, t.id, { protectChildrenSlot: isLayoutTarget });
      }
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeIds([studioRoot.id]);
        if (activeOverlayNodeId && nodeIds.includes(activeOverlayNodeId)) {
          setActiveOverlayNodeId(null);
        }
      }
    },
    [
      studioRoot,
      isLayoutTarget,
      activeOverlayNodeId,
      persistStudioRoot,
      setSelectedNodeIds,
      setActiveOverlayNodeId,
    ],
  );

  const handleUnwrapFrame = useCallback(
    (frameId: string) => {
      const target = findStudioNodeById(studioRoot, frameId);
      if (isSectionContainerFrame(target)) {
        toast.info("WebPageNode section containers cannot be ungrouped.");
        return;
      }
      const next = unwrapStudioFrame(studioRoot, frameId);
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeId(studioRoot.id);
      }
    },
    [studioRoot, persistStudioRoot, setSelectedNodeId],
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

  const handleChangeNodeComponent = useCallback(
    (
      nodeId: string,
      componentType: ComponentBindingType,
      customComp?: CustomStudioComponent,
    ) => {
      if (nodeId === studioRoot.id) return;
      const target = findStudioNodeById(studioRoot, nodeId);
      if (!target) return;
      if (isSectionContainerFrame(target)) {
        toast.info("WebPageNode section containers cannot be converted.");
        return;
      }
      if (target.nodeType === "frame" && Boolean(target.slotKey)) {
        toast.info("Component slot containers cannot be converted.");
        return;
      }
      const next = updateStudioNodeById(studioRoot, nodeId, (node) =>
        convertStudioNodeComponentType(node, componentType, {
          customComponentId: customComp?.id,
          customComponentName: customComp?.name,
        }),
      );
      if (next !== studioRoot) {
        persistStudioRoot(next);
        setSelectedNodeId(nodeId);
      }
    },
    [studioRoot, persistStudioRoot, setSelectedNodeId],
  );

  return {
    handleUpdateNode,
    handleInsertIntoFrame,
    handleInsertFromPalette,
    handleMoveNode,
    handleDeleteNode,
    handleDuplicateNode,
    handleWrapInFrame,
    handleGroupSelection,
    handleDeleteSelection,
    handleUnwrapFrame,
    handleToggleNodeHidden,
    handleToggleNodeLocked,
    handleChangeNodeComponent,
  };
}
