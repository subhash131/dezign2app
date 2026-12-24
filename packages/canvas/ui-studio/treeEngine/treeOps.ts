import type {
  StudioChildrenSlotNode,
  StudioComponentNode,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
} from "../../types/studio";

export function findStudioNodeById(
  root: StudioNode,
  nodeId: string,
): StudioNode | null {
  if (root.id === nodeId) return root;
  if (root.nodeType === "frame") {
    for (const child of root.children) {
      const found = findStudioNodeById(child, nodeId);
      if (found) return found;
    }
  } else if (root.nodeType === "component" && root.slots) {
    for (const slotFrame of Object.values(root.slots)) {
      const found = findStudioNodeById(slotFrame, nodeId);
      if (found) return found;
    }
  }
  return null;
}

export function findParentFrame(
  root: StudioFrameNode,
  nodeId: string,
): { parent: StudioFrameNode; index: number } | null {
  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i]!;
    if (child.id === nodeId) {
      return { parent: root, index: i };
    }
    if (child.nodeType === "frame") {
      const nested = findParentFrame(child, nodeId);
      if (nested) return nested;
    } else if (child.nodeType === "component" && child.slots) {
      for (const slotFrame of Object.values(child.slots)) {
        const nested = findParentFrame(slotFrame, nodeId);
        if (nested) return nested;
      }
    }
  }
  return null;
}

export function isDescendantOf(
  potentialAncestor: StudioNode,
  targetId: string,
): boolean {
  if (potentialAncestor.id === targetId) return true;
  if (potentialAncestor.nodeType === "frame") {
    return potentialAncestor.children.some((c) => isDescendantOf(c, targetId));
  }
  if (potentialAncestor.nodeType === "component" && potentialAncestor.slots) {
    return Object.values(potentialAncestor.slots).some((s) => isDescendantOf(s, targetId));
  }
  return false;
}

export function countChildrenSlots(root: StudioNode): number {
  if (root.nodeType === "children-slot") return 1;
  if (root.nodeType === "frame") {
    return root.children.reduce((acc, c) => acc + countChildrenSlots(c), 0);
  }
  if (root.nodeType === "component" && root.slots) {
    return Object.values(root.slots).reduce((acc, s) => acc + countChildrenSlots(s), 0);
  }
  return 0;
}

export function updateStudioNodeById(
  root: StudioFrameNode,
  nodeId: string,
  updater: (node: StudioNode) => StudioNode,
): StudioFrameNode {
  if (root.id === nodeId) {
    const updated = updater(root);
    return updated.nodeType === "frame" ? updated : root;
  }

  let changed = false;
  const nextChildren = root.children.map((child) => {
    if (child.id === nodeId) {
      changed = true;
      return updater(child);
    }
    if (child.nodeType === "frame") {
      const updatedChild = updateStudioNodeById(child, nodeId, updater);
      if (updatedChild !== child) {
        changed = true;
        return updatedChild;
      }
    } else if (child.nodeType === "component" && child.slots) {
      let slotChanged = false;
      const nextSlots: Record<string, StudioFrameNode> = {};
      for (const [slotKey, slotFrame] of Object.entries(child.slots)) {
        const updatedSlot = updateStudioNodeById(slotFrame, nodeId, updater);
        if (updatedSlot !== slotFrame) slotChanged = true;
        nextSlots[slotKey] = updatedSlot;
      }
      if (slotChanged) {
        changed = true;
        return { ...child, slots: nextSlots };
      }
    }
    return child;
  });

  if (!changed) return root;
  return { ...root, children: nextChildren };
}

export function insertStudioNode(
  root: StudioFrameNode,
  parentFrameId: string,
  newNode: StudioNode,
  index?: number,
): StudioFrameNode {
  return updateStudioNodeById(root, parentFrameId, (target) => {
    if (target.nodeType !== "frame") return target;
    const next = [...target.children];
    const clampedIdx =
      index === undefined
        ? next.length
        : Math.max(0, Math.min(next.length, index));
    next.splice(clampedIdx, 0, newNode);
    return { ...target, children: next };
  });
}

export function isSectionContainerFrame(node: StudioNode | null | undefined): boolean {
  return Boolean(node && node.nodeType === "frame" && Boolean(node.sectionId));
}

export function containsSectionContainerFrame(node: StudioNode): boolean {
  if (isSectionContainerFrame(node)) return true;
  if (node.nodeType === "frame") {
    return node.children.some(containsSectionContainerFrame);
  }
  if (node.nodeType === "component" && node.slots) {
    return Object.values(node.slots).some(containsSectionContainerFrame);
  }
  return false;
}

export function findEnclosingSectionId(
  root: StudioNode,
  targetId: string,
  curSectionId?: string,
): string | null {
  const activeSecId =
    root.nodeType === "frame" && root.sectionId ? root.sectionId : curSectionId;
  if (root.id === targetId) return activeSecId ?? null;
  if (root.nodeType === "frame") {
    for (const child of root.children) {
      const found = findEnclosingSectionId(child, targetId, activeSecId);
      if (found !== null) return found;
    }
  } else if (root.nodeType === "component" && root.slots) {
    for (const slotFrame of Object.values(root.slots)) {
      const found = findEnclosingSectionId(slotFrame, targetId, activeSecId);
      if (found !== null) return found;
    }
  }
  return null;
}

export function deleteStudioNode(
  root: StudioFrameNode,
  nodeId: string,
  options?: { protectChildrenSlot?: boolean; allowDeleteSectionFrame?: boolean },
): StudioFrameNode {
  if (root.id === nodeId) return root;

  const target = findStudioNodeById(root, nodeId);
  if (!options?.allowDeleteSectionFrame && target && containsSectionContainerFrame(target)) {
    return root;
  }

  if (options?.protectChildrenSlot) {
    if (target?.nodeType === "children-slot" && countChildrenSlots(root) <= 1) {
      return root;
    }
    if (target?.nodeType === "frame" && countChildrenSlots(target) >= countChildrenSlots(root) && countChildrenSlots(target) > 0) {
      return root;
    }
  }

  const removeRecursive = (frame: StudioFrameNode): StudioFrameNode => {
    let changed = false;
    const filtered: StudioNode[] = [];
    for (const child of frame.children) {
      if (child.id === nodeId) {
        changed = true;
        continue;
      }
      if (child.nodeType === "frame") {
        const nextChild = removeRecursive(child);
        if (nextChild !== child) changed = true;
        filtered.push(nextChild);
      } else if (child.nodeType === "component" && child.slots) {
        let slotChanged = false;
        const nextSlots: Record<string, StudioFrameNode> = {};
        for (const [slotKey, slotFrame] of Object.entries(child.slots)) {
          if (slotFrame.id === nodeId) {
            slotChanged = true;
            continue;
          }
          const nextSlot = removeRecursive(slotFrame);
          if (nextSlot !== slotFrame) slotChanged = true;
          nextSlots[slotKey] = nextSlot;
        }
        if (slotChanged) changed = true;
        filtered.push(slotChanged ? { ...child, slots: nextSlots } : child);
      } else {
        filtered.push(child);
      }
    }
    return changed ? { ...frame, children: filtered } : frame;
  };

  return removeRecursive(root);
}

export function moveStudioNode(
  root: StudioFrameNode,
  nodeId: string,
  targetFrameId: string,
  targetIndex?: number,
): StudioFrameNode {
  if (root.id === nodeId) return root;
  const movingNode = findStudioNodeById(root, nodeId);
  if (!movingNode) return root;
  const targetFrame = findStudioNodeById(root, targetFrameId);
  if (!targetFrame || targetFrame.nodeType !== "frame") return root;
  if (isDescendantOf(movingNode, targetFrameId)) return root;

  const currentParentInfo = findParentFrame(root, nodeId);
  if (!currentParentInfo) return root;

  let effectiveIndex = targetIndex;
  if (
    currentParentInfo.parent.id === targetFrameId &&
    effectiveIndex !== undefined &&
    currentParentInfo.index < effectiveIndex
  ) {
    effectiveIndex = Math.max(0, effectiveIndex - 1);
  }

  const withoutNode = deleteStudioNode(root, nodeId);
  return insertStudioNode(withoutNode, targetFrameId, movingNode, effectiveIndex);
}

export function cloneStudioNodeWithFreshIds(node: StudioNode, suffix?: string): StudioNode {
  const newId = `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const nextLabel = suffix ? `${node.label || node.name} ${suffix}` : node.label || node.name;
  if (node.nodeType === "frame") {
    return {
      ...node,
      id: newId,
      name: nextLabel,
      label: nextLabel,
      children: node.children.map((c) => cloneStudioNodeWithFreshIds(c)),
    };
  }
  if (node.nodeType === "component" && node.slots) {
    const clonedSlots: Record<string, StudioFrameNode> = {};
    for (const [k, slotFrame] of Object.entries(node.slots)) {
      const clonedSlot = cloneStudioNodeWithFreshIds(slotFrame);
      if (clonedSlot.nodeType === "frame") {
        clonedSlots[k] = clonedSlot;
      }
    }
    return {
      ...node,
      id: newId,
      name: nextLabel,
      label: nextLabel,
      slots: clonedSlots,
    };
  }
  return {
    ...node,
    id: newId,
    name: nextLabel,
    label: nextLabel,
  };
}

export function duplicateStudioNode(
  root: StudioFrameNode,
  nodeId: string,
): { root: StudioFrameNode; duplicatedId: string | null } {
  if (root.id === nodeId) return { root, duplicatedId: null };
  const target = findStudioNodeById(root, nodeId);
  if (!target || target.nodeType === "children-slot" || isSectionContainerFrame(target)) {
    return { root, duplicatedId: null };
  }
  const parentInfo = findParentFrame(root, nodeId);
  if (!parentInfo) return { root, duplicatedId: null };

  const copy = cloneStudioNodeWithFreshIds(target, "Copy");
  const nextRoot = insertStudioNode(
    root,
    parentInfo.parent.id,
    copy,
    parentInfo.index + 1,
  );
  return { root: nextRoot, duplicatedId: copy.id };
}

function createWrapperFrame(
  children: StudioNode[],
  display: StudioFrameDisplay = "stack-v",
): StudioFrameNode {
  const firstChild = children[0];
  const wrapperId = `frame-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: wrapperId,
    nodeType: "frame",
    name: display === "stack-h" ? "Row Stack" : "Stack",
    label: display === "stack-h" ? "Row Stack" : "Stack",
    isGroup: true,
    layout: {
      position: "relative",
      widthMode: firstChild?.layout.widthMode ?? "fill",
      widthValue: firstChild?.layout.widthValue,
      heightMode: "hug",
      overflow: "visible",
    },
    frameLayout: {
      display,
      gap: 4,
      wrap: false,
      padding: { top: 4, right: 4, bottom: 4, left: 4 },
      alignItems: display === "stack-h" ? "center" : "stretch",
      justifyContent: "start",
    },
    children,
  };
}

export function wrapStudioNodeInFrame(
  root: StudioFrameNode,
  nodeId: string,
  display: StudioFrameDisplay = "stack-v",
): { root: StudioFrameNode; frameId: string | null } {
  if (root.id === nodeId) return { root, frameId: null };
  const parentInfo = findParentFrame(root, nodeId);
  if (!parentInfo) return { root, frameId: null };
  const target = parentInfo.parent.children[parentInfo.index];
  if (!target) return { root, frameId: null };

  const wrapper = createWrapperFrame([target], display);

  const nextRoot = updateStudioNodeById(root, parentInfo.parent.id, (p) => {
    if (p.nodeType !== "frame") return p;
    const nextChildren = [...p.children];
    nextChildren.splice(parentInfo.index, 1, wrapper);
    return { ...p, children: nextChildren };
  });

  return { root: nextRoot, frameId: wrapper.id };
}

export type StudioGroupFailureReason =
  | "empty"
  | "root-selected"
  | "locked"
  | "slot-frame"
  | "different-parents";

export interface StudioGroupResult {
  ok: boolean;
  root: StudioFrameNode;
  frameId: string | null;
  reason: StudioGroupFailureReason | null;
}

/**
 * Normalizes a multi-node selection by deduplicating IDs and pruning any node
 * whose ancestor is already in the selection.
 */
export function normalizeStudioSelectionIds(
  root: StudioFrameNode,
  nodeIds: string[],
): string[] {
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const id of nodeIds) {
    if (!id || seen.has(id)) continue;
    if (!findStudioNodeById(root, id)) continue;
    seen.add(id);
    uniqueIds.push(id);
  }
  if (uniqueIds.length <= 1) return uniqueIds;

  return uniqueIds.filter((candidateId) => {
    return !uniqueIds.some((otherId) => {
      if (otherId === candidateId) return false;
      const otherNode = findStudioNodeById(root, otherId);
      return otherNode ? isDescendantOf(otherNode, candidateId) : false;
    });
  });
}

/**
 * Groups one or more sibling StudioNodes into a new container frame.
 * Blocks grouping across different parent containers (e.g. Header vs Footer)
 * to preserve DOM/Stack tree integrity.
 */
export function groupStudioNodesInFrame(
  root: StudioFrameNode,
  nodeIds: string[],
  display: StudioFrameDisplay = "stack-v",
): StudioGroupResult {
  const normalizedIds = normalizeStudioSelectionIds(root, nodeIds);
  if (normalizedIds.length === 0) {
    return { ok: false, root, frameId: null, reason: "empty" };
  }
  if (normalizedIds.includes(root.id)) {
    return { ok: false, root, frameId: null, reason: "root-selected" };
  }

  const entries: Array<{
    node: StudioNode;
    parent: StudioFrameNode;
    index: number;
  }> = [];

  for (const id of normalizedIds) {
    const node = findStudioNodeById(root, id);
    if (!node) continue;
    if (node.locked) {
      return { ok: false, root, frameId: null, reason: "locked" };
    }
    const parentInfo = findParentFrame(root, id);
    if (!parentInfo) {
      return { ok: false, root, frameId: null, reason: "slot-frame" };
    }
    entries.push({ node, parent: parentInfo.parent, index: parentInfo.index });
  }

  if (entries.length === 0) {
    return { ok: false, root, frameId: null, reason: "empty" };
  }

  if (entries.length === 1) {
    const { root: nextRoot, frameId } = wrapStudioNodeInFrame(
      root,
      entries[0]!.node.id,
      display,
    );
    return {
      ok: Boolean(frameId),
      root: nextRoot,
      frameId,
      reason: frameId ? null : "empty",
    };
  }

  const firstParentId = entries[0]!.parent.id;
  if (entries.some((entry) => entry.parent.id !== firstParentId)) {
    return { ok: false, root, frameId: null, reason: "different-parents" };
  }

  const sorted = [...entries].sort((a, b) => a.index - b.index);
  const earliestIndex = sorted[0]!.index;
  const selectedSet = new Set(sorted.map((entry) => entry.node.id));
  const wrapper = createWrapperFrame(
    sorted.map((entry) => entry.node),
    display,
  );

  const nextRoot = updateStudioNodeById(root, firstParentId, (p) => {
    if (p.nodeType !== "frame") return p;
    const nextChildren: StudioNode[] = [];
    let inserted = false;
    for (let i = 0; i < p.children.length; i++) {
      const child = p.children[i]!;
      if (i === earliestIndex && !inserted) {
        nextChildren.push(wrapper);
        inserted = true;
      }
      if (!selectedSet.has(child.id)) {
        nextChildren.push(child);
      }
    }
    return { ...p, children: nextChildren };
  });

  return { ok: true, root: nextRoot, frameId: wrapper.id, reason: null };
}

export function unwrapStudioFrame(
  root: StudioFrameNode,
  frameId: string,
): StudioFrameNode {
  if (root.id === frameId) return root;
  const parentInfo = findParentFrame(root, frameId);
  if (!parentInfo) return root;
  const target = parentInfo.parent.children[parentInfo.index];
  if (!target || target.nodeType !== "frame" || isSectionContainerFrame(target)) return root;

  return updateStudioNodeById(root, parentInfo.parent.id, (p) => {
    if (p.nodeType !== "frame") return p;
    const nextChildren = [...p.children];
    nextChildren.splice(parentInfo.index, 1, ...target.children);
    return { ...p, children: nextChildren };
  });
}

export function ensureLayoutHasChildrenSlot(root: StudioFrameNode): StudioFrameNode {
  if (countChildrenSlots(root) > 0) return root;
  const slotNode: StudioChildrenSlotNode = {
    id: `children-slot-${root.id}`,
    nodeType: "children-slot",
    name: "{children}",
    label: "Page Content ({children})",
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
      minHeight: "320px",
      overflow: "visible",
    },
  };
  return {
    ...root,
    children: [...root.children, slotNode],
  };
}

export function createStudioSlotFrame(
  id: string,
  name: string,
  options?: {
    display?: StudioFrameDisplay;
    gap?: number;
    padding?: { top: number; right: number; bottom: number; left: number };
    children?: StudioNode[];
  },
): StudioFrameNode {
  const display = options?.display || "stack-v";
  return {
    id,
    nodeType: "frame",
    name,
    label: name,
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "hug",
      overflow: "visible",
    },
    frameLayout: {
      display,
      gap: options?.gap ?? 4,
      wrap: false,
      padding: options?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: display === "stack-h" ? "center" : "stretch",
      justifyContent: "start",
    },
    children: options?.children ?? [],
  };
}

/**
 * Flattens all StudioComponentNode descendants in a tree (including nested slots)
 * for data/action controller extraction.
 */
export function collectStudioComponentNodes(root: StudioNode): StudioComponentNode[] {
  if (root.nodeType === "component") {
    const slotDescendants = root.slots
      ? Object.values(root.slots).flatMap(collectStudioComponentNodes)
      : [];
    return [root, ...slotDescendants];
  }
  if (root.nodeType !== "frame") return [];
  return root.children.flatMap(collectStudioComponentNodes);
}
