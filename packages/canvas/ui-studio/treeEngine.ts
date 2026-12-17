import type {
  ComponentBindingType,
  ComponentElementBinding,
  PageSection,
  SectionComponentBinding,
} from "../types/simulation";
import type {
  StudioBoxLayout,
  StudioBreakpoint,
  StudioChildrenSlotNode,
  StudioChildrenSlotRecord,
  StudioComponentNode,
  StudioComponentRecord,
  StudioFrameDisplay,
  StudioFrameLayout,
  StudioFrameNode,
  StudioFrameRecord,
  StudioNode,
  StudioNodeLayoutPatch,
  StudioNodeRecord,
} from "../types/studio";
import { getLegoComponentSpec } from "./registry";

export const DEFAULT_BOX_LAYOUT: StudioBoxLayout = {
  position: "relative",
  widthMode: "fill",
  heightMode: "hug",
  overflow: "visible",
};

export const DEFAULT_FRAME_LAYOUT: StudioFrameLayout = {
  display: "stack-v",
  gap: 12,
  wrap: false,
  padding: { top: 16, right: 16, bottom: 16, left: 16 },
  alignItems: "stretch",
  justifyContent: "start",
};

export function isSidebarStudioNode(
  node: StudioNode | null | undefined,
): node is StudioComponentNode {
  return Boolean(
    node && node.nodeType === "component" && node.componentType === "sidebar",
  );
}

export function applyFrozenSidebarPosition(
  layout?: Partial<StudioBoxLayout>,
): StudioBoxLayout {
  return {
    ...(layout || {}),
    position: "sticky",
    pins: { top: "0px" },
    widthMode: layout?.widthMode || "hug",
    heightMode: layout?.heightMode || "fill",
    minHeight:
      layout?.heightMode === undefined ? layout?.minHeight ?? "420px" : layout?.minHeight,
    overflow: layout?.overflow ?? "visible",
    zIndex: layout?.zIndex ?? 20,
  };
}

export function stripSidebarFrozenPositionFromPatch(
  patch: StudioNodeLayoutPatch | undefined,
): StudioNodeLayoutPatch | undefined {
  if (!patch) return undefined;
  const next: StudioNodeLayoutPatch = { ...patch };
  delete next.position;
  delete next.pins;
  return Object.keys(next).length > 0 ? next : undefined;
}

export function sanitizeSidebarStudioNode(
  node: StudioComponentNode,
): StudioComponentNode {
  if (!isSidebarStudioNode(node)) return node;
  const frozenLayout = applyFrozenSidebarPosition(node.layout);
  const layoutChanged =
    node.layout.position !== frozenLayout.position ||
    node.layout.pins?.top !== frozenLayout.pins?.top ||
    node.layout.pins?.right !== undefined ||
    node.layout.pins?.bottom !== undefined ||
    node.layout.pins?.left !== undefined;

  const cleanTablet = stripSidebarFrozenPositionFromPatch(node.responsive?.tablet);
  const cleanMobile = stripSidebarFrozenPositionFromPatch(node.responsive?.mobile);
  const hasResponsive = Boolean(cleanTablet || cleanMobile);
  const nextResponsive = hasResponsive
    ? {
        ...(cleanTablet ? { tablet: cleanTablet } : {}),
        ...(cleanMobile ? { mobile: cleanMobile } : {}),
      }
    : undefined;

  const tabletChanged =
    JSON.stringify(node.responsive?.tablet ?? null) !==
    JSON.stringify(cleanTablet ?? null);
  const mobileChanged =
    JSON.stringify(node.responsive?.mobile ?? null) !==
    JSON.stringify(cleanMobile ?? null);
  const responsiveChanged =
    tabletChanged || mobileChanged || (!hasResponsive && node.responsive !== undefined);

  if (!layoutChanged && !responsiveChanged) {
    return node;
  }

  return {
    ...node,
    layout: frozenLayout,
    responsive: nextResponsive,
  };
}

export interface EffectiveNodeLayout {
  box: StudioBoxLayout;
  frameLayout?: StudioFrameLayout;
  hidden: boolean;
  fontSize?: string;
  textAlign?: string;
}

/**
 * Resolves effective layout properties for a node at a given breakpoint.
 * Cascades Desktop -> Tablet -> Mobile so canvas rendering matches compiled CSS media queries.
 */
export function resolveNodeEffectiveLayout(
  node: StudioNode,
  breakpoint: StudioBreakpoint = "desktop",
): EffectiveNodeLayout {
  let patch: StudioNodeLayoutPatch = {};
  if (breakpoint === "tablet") {
    patch = { ...(node.responsive?.tablet || {}) };
  } else if (breakpoint === "mobile") {
    patch = {
      ...(node.responsive?.tablet || {}),
      ...(node.responsive?.mobile || {}),
    };
  }

  const rawBox: StudioBoxLayout = {
    ...node.layout,
    ...(patch.position !== undefined ? { position: patch.position } : {}),
    ...(patch.pins !== undefined ? { pins: patch.pins } : {}),
    ...(patch.widthMode !== undefined ? { widthMode: patch.widthMode } : {}),
    ...(patch.widthValue !== undefined ? { widthValue: patch.widthValue } : {}),
    ...(patch.heightMode !== undefined ? { heightMode: patch.heightMode } : {}),
    ...(patch.heightValue !== undefined ? { heightValue: patch.heightValue } : {}),
    ...(patch.minWidth !== undefined ? { minWidth: patch.minWidth } : {}),
    ...(patch.maxWidth !== undefined ? { maxWidth: patch.maxWidth } : {}),
    ...(patch.minHeight !== undefined ? { minHeight: patch.minHeight } : {}),
    ...(patch.maxHeight !== undefined ? { maxHeight: patch.maxHeight } : {}),
    ...(patch.overflow !== undefined ? { overflow: patch.overflow } : {}),
    ...(patch.zIndex !== undefined ? { zIndex: patch.zIndex } : {}),
  };
  const box: StudioBoxLayout = isSidebarStudioNode(node)
    ? applyFrozenSidebarPosition(rawBox)
    : rawBox;

  let frameLayout: StudioFrameLayout | undefined =
    node.nodeType === "frame" ? { ...node.frameLayout } : undefined;
  if (frameLayout) {
    if (patch.display !== undefined) frameLayout.display = patch.display;
    if (patch.gap !== undefined) frameLayout.gap = patch.gap;
    if (patch.wrap !== undefined) frameLayout.wrap = patch.wrap;
    if (patch.padding !== undefined) frameLayout.padding = patch.padding;
    if (patch.alignItems !== undefined) frameLayout.alignItems = patch.alignItems;
    if (patch.justifyContent !== undefined) frameLayout.justifyContent = patch.justifyContent;
    if (patch.gridColumns !== undefined) frameLayout.gridColumns = patch.gridColumns;
  }

  const hidden = patch.hidden !== undefined ? patch.hidden : Boolean(node.hidden);

  return {
    box,
    frameLayout,
    hidden,
    fontSize: patch.fontSize ?? node.style?.fontSize,
    textAlign: patch.textAlign ?? node.style?.textAlign,
  };
}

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

export function deleteStudioNode(
  root: StudioFrameNode,
  nodeId: string,
  options?: { protectChildrenSlot?: boolean },
): StudioFrameNode {
  if (root.id === nodeId) return root;

  if (options?.protectChildrenSlot) {
    const target = findStudioNodeById(root, nodeId);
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
  if (!target || target.nodeType === "children-slot") {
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

  const wrapperId = `frame-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const wrapper: StudioFrameNode = {
    id: wrapperId,
    nodeType: "frame",
    name: display === "stack-h" ? "Row Stack" : "Stack",
    label: display === "stack-h" ? "Row Stack" : "Stack",
    layout: {
      position: "relative",
      widthMode: target.layout.widthMode,
      widthValue: target.layout.widthValue,
      heightMode: "hug",
      overflow: "visible",
    },
    frameLayout: {
      display,
      gap: 12,
      wrap: false,
      padding: { top: 12, right: 12, bottom: 12, left: 12 },
      alignItems: display === "stack-h" ? "center" : "stretch",
      justifyContent: "start",
    },
    children: [target],
  };

  const nextRoot = updateStudioNodeById(root, parentInfo.parent.id, (p) => {
    if (p.nodeType !== "frame") return p;
    const nextChildren = [...p.children];
    nextChildren.splice(parentInfo.index, 1, wrapper);
    return { ...p, children: nextChildren };
  });

  return { root: nextRoot, frameId: wrapperId };
}

export function unwrapStudioFrame(
  root: StudioFrameNode,
  frameId: string,
): StudioFrameNode {
  if (root.id === frameId) return root;
  const parentInfo = findParentFrame(root, frameId);
  if (!parentInfo) return root;
  const target = parentInfo.parent.children[parentInfo.index];
  if (!target || target.nodeType !== "frame") return root;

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
      gap: options?.gap ?? 10,
      wrap: false,
      padding: options?.padding ?? { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: display === "stack-h" ? "center" : "stretch",
      justifyContent: "start",
    },
    children: options?.children ?? [],
  };
}

export function getDefaultBoxForComponentType(
  componentType: ComponentBindingType,
): StudioBoxLayout {
  switch (componentType) {
    case "topbar":
      return { position: "sticky", pins: { top: "0px" }, widthMode: "fill", heightMode: "hug", zIndex: 30 };
    case "sidebar":
      return applyFrozenSidebarPosition({
        widthMode: "hug",
        heightMode: "fill",
        minHeight: "420px",
        overflow: "visible",
        zIndex: 20,
      });
    case "button":
    case "button-group":
    case "badge":
    case "avatar":
    case "switch":
    case "checkbox":
    case "toggle":
    case "toggle-group":
    case "spinner":
    case "kbd":
    case "link":
    case "dialog":
    case "alert-dialog":
    case "sheet":
    case "drawer":
    case "popover":
    case "popover-trigger":
    case "hover-card":
    case "tooltip":
    case "dropdown-menu":
    case "breadcrumb":
    case "pagination":
    case "sidebar-trigger":
      return { position: "relative", widthMode: "hug", heightMode: "hug" };
    case "card":
    case "form":
    case "div":
    case "container":
    case "frame":
    case "stack-v":
    case "stack-h":
    case "table":
    case "tabs":
    case "accordion":
    case "collapsible":
    case "scroll-area":
    case "aspect-ratio":
    case "empty":
    case "alert":
    case "separator":
    case "input":
    case "input-group":
    case "input-otp":
    case "textarea":
    case "select":
    case "combobox":
    case "radio-group":
    case "field":
    case "slider":
    case "progress":
    case "calendar":
    case "popover-content":
    case "popover-header":
    case "popover-title":
    case "popover-description":
    case "text":
      return { position: "relative", widthMode: "fill", heightMode: "hug" };
    case "chat":
      return { position: "relative", widthMode: "fill", heightMode: "fixed", heightValue: "420px" };
    case "image":
      return { position: "relative", widthMode: "fill", heightMode: "fixed", heightValue: "220px" };
    default:
      return { position: "relative", widthMode: "fill", heightMode: "hug" };
  }
}

function buildDefaultSidebarHeaderRow(
  idPrefix: string,
  title: string,
  subtitle: string,
): StudioFrameNode {
  const textChildren: StudioComponentNode[] = [
    {
      id: `${idPrefix}-hdr-title`,
      nodeType: "component",
      name: "Brand Title",
      label: title,
      componentType: "text",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      style: { fontSize: "sm", fontWeight: "semibold" },
      interactionKind: "flow",
      stackTier: "flow",
      bindings: {
        text: { kind: "static", value: title },
      },
    },
  ];
  if (subtitle) {
    textChildren.push({
      id: `${idPrefix}-hdr-subtitle`,
      nodeType: "component",
      name: "Brand Subtitle",
      label: subtitle,
      componentType: "text",
      variant: "muted",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      style: { fontSize: "xs" },
      interactionKind: "flow",
      stackTier: "flow",
      bindings: {
        text: { kind: "static", value: subtitle },
      },
    });
  }

  const textStack = createStudioSlotFrame(`${idPrefix}-hdr-text`, "Brand Text", {
    display: "stack-v",
    gap: 0,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    children: textChildren,
  });

  const headerRow = createStudioSlotFrame(`${idPrefix}-hdr-row`, "Header Row", {
    display: "stack-h",
    gap: 6,
    padding: { top: 2, right: 4, bottom: 2, left: 4 },
    children: [
      textStack,
      {
        id: `${idPrefix}-hdr-trigger`,
        nodeType: "component",
        name: "Sidebar Trigger",
        label: "Toggle Sidebar",
        componentType: "sidebar-trigger",
        variant: "ghost",
        layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
      },
    ],
  });
  headerRow.frameLayout.alignItems = "center";
  headerRow.frameLayout.justifyContent = "between";
  return headerRow;
}

export function createDefaultSidebarSlots(
  nodeId: string,
  existingSlots?: Record<string, StudioFrameNode>,
): Record<string, StudioFrameNode> {
  return {
    ...(existingSlots || {}),
    header:
      existingSlots?.header ||
      createStudioSlotFrame(`${nodeId}-slot-header`, "Sidebar Header", {
        gap: 6,
      }),
    content:
      existingSlots?.content ||
      createStudioSlotFrame(`${nodeId}-slot-content`, "Sidebar Content", {
        gap: 8,
      }),
    footer:
      existingSlots?.footer ||
      createStudioSlotFrame(`${nodeId}-slot-footer`, "Sidebar Footer", {
        gap: 6,
      }),
  };
}

export function ensureSidebarSlots(node: StudioComponentNode): StudioComponentNode {
  if (node.componentType !== "sidebar") return node;
  const hasAllSlots = Boolean(
    node.slots?.header && node.slots?.content && node.slots?.footer,
  );
  const resolvedSlots = hasAllSlots
    ? node.slots!
    : createDefaultSidebarSlots(node.id, node.slots);

  const needsHeaderNodes =
    node.propMappings?.sidebarShowBrandHeader === undefined &&
    resolvedSlots.header!.children.length === 0;

  if (hasAllSlots && !needsHeaderNodes) {
    return node;
  }

  const nextHeaderSlot = needsHeaderNodes
    ? {
        ...resolvedSlots.header!,
        children: [
          buildDefaultSidebarHeaderRow(
            node.id,
            node.propMappings?.sidebarTitle || node.label || "Workspace",
            node.propMappings?.sidebarSubtitle || "App Router",
          ),
        ],
      }
    : resolvedSlots.header!;

  return {
    ...node,
    ...(needsHeaderNodes
      ? {
          propMappings: {
            ...(node.propMappings || {}),
            sidebarShowBrandHeader: false,
          },
        }
      : {}),
    slots: {
      ...resolvedSlots,
      header: nextHeaderSlot,
    },
  };
}

function makeOverlayHeaderNode(
  id: string,
  titleLabel: string,
  descriptionLabel: string,
): StudioComponentNode {
  const hdrId = `${id}-hdr`;
  return {
    id: hdrId,
    nodeType: "component",
    name: "Overlay Header",
    label: "Overlay Header",
    componentType: "overlay-header",
    variant: "default",
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "overlay",
    slots: {
      content: createStudioSlotFrame(`${hdrId}-slot-content`, "Header Elements", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${hdrId}-title`,
            nodeType: "component",
            name: "Title",
            label: titleLabel,
            componentType: "overlay-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
          {
            id: `${hdrId}-desc`,
            nodeType: "component",
            name: "Description",
            label: descriptionLabel,
            componentType: "overlay-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
        ],
      }),
    },
  };
}

function makeOverlayTextNode(
  id: string,
  name: string,
  label: string,
  variant: string = "default",
): StudioComponentNode {
  return {
    id,
    nodeType: "component",
    name,
    label,
    componentType: "text",
    variant,
    layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    interactionKind: "flow",
    stackTier: "flow",
  };
}

function makeOverlayButtonNode(
  id: string,
  label: string,
  variant: string = "default",
  align?: "left" | "center" | "right",
): StudioComponentNode {
  return {
    id,
    nodeType: "component",
    name: label,
    label,
    componentType: "button",
    variant,
    layout: {
      position: "relative",
      widthMode: align === "left" ? "fill" : "hug",
      heightMode: "hug",
    },
    ...(align ? { style: { textAlign: align } } : {}),
    interactionKind: "flow",
    stackTier: "flow",
  };
}

function makeOverlayRowFrame(
  id: string,
  name: string,
  children: StudioNode[],
  options?: {
    display?: StudioFrameDisplay;
    gap?: number;
    alignItems?: StudioFrameLayout["alignItems"];
    justifyContent?: StudioFrameLayout["justifyContent"];
  },
): StudioFrameNode {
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
      display: options?.display ?? "stack-h",
      gap: options?.gap ?? 8,
      wrap: false,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: options?.alignItems ?? "center",
      justifyContent: options?.justifyContent ?? "end",
    },
    children,
  };
}

export function createDefaultOverlayChildren(
  id: string,
  componentType: ComponentBindingType,
  title?: string,
  description?: string,
): StudioNode[] {
  switch (componentType) {
    case "popover": {
      const hdrId = `${id}-hdr`;
      return [
        {
          id: hdrId,
          nodeType: "component",
          name: "Popover Header",
          label: "Popover Header",
          componentType: "popover-header",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "overlay",
          slots: {
            content: createStudioSlotFrame(`${hdrId}-slot-content`, "Popover Header", {
              display: "stack-v",
              gap: 4,
              children: [
                {
                  id: `${hdrId}-title`,
                  nodeType: "component",
                  name: "Title",
                  label: title || "Title",
                  componentType: "popover-title",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "overlay",
                },
                {
                  id: `${hdrId}-desc`,
                  nodeType: "component",
                  name: "Description text here.",
                  label: description || "Description text here.",
                  componentType: "popover-description",
                  variant: "default",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  interactionKind: "flow",
                  stackTier: "overlay",
                },
              ],
            }),
          },
        },
      ];
    }
    case "dialog":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Dialog Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Make changes here. Click save when you're done.",
        ),
        makeOverlayRowFrame(`${id}-footer`, "Dialog Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-save`, "Save changes", "default"),
        ]),
      ];
    case "alert-dialog":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Are you absolutely sure?",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "This action cannot be undone. This will permanently delete your account and remove your data from our servers.",
        ),
        makeOverlayRowFrame(`${id}-footer`, "Alert Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-continue`, "Continue", "destructive"),
        ]),
      ];
    case "sheet":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Sheet Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Configure your sheet content and actions here.",
        ),
        {
          id: `${id}-sep`,
          nodeType: "component",
          name: "Separator",
          label: "Separator",
          componentType: "separator",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        makeOverlayTextNode(
          `${id}-body`,
          "Sheet Body Text",
          "Add form fields, lists, or navigation items inside this sheet.",
          "muted",
        ),
      ];
    case "drawer":
      return [
        makeOverlayHeaderNode(
          id,
          title || "Drawer Title",
          description && description !== "Configure this overlay in the Studio sub-artboard."
            ? description
            : "Set your daily activity goal or add quick actions.",
        ),
        makeOverlayRowFrame(`${id}-footer`, "Drawer Footer", [
          makeOverlayButtonNode(`${id}-cancel`, "Cancel", "outline"),
          makeOverlayButtonNode(`${id}-submit`, "Submit", "default"),
        ]),
      ];
    case "hover-card":
      return [
        makeOverlayRowFrame(
          `${id}-row`,
          "Hover Card Row",
          [
            {
              id: `${id}-avatar`,
              nodeType: "component",
              name: "Avatar",
              label: "NJ",
              componentType: "avatar",
              variant: "default",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              interactionKind: "flow",
              stackTier: "flow",
            },
            makeOverlayRowFrame(
              `${id}-meta`,
              "Hover Card Details",
              [
                makeOverlayTextNode(`${id}-title`, "Handle", title || "@nextjs", "h4"),
                makeOverlayTextNode(
                  `${id}-desc`,
                  "Bio",
                  description && description !== "Configure this overlay in the Studio sub-artboard."
                    ? description
                    : "The React Framework – created and maintained by @vercel.",
                  "muted",
                ),
              ],
              { display: "stack-v", gap: 2, alignItems: "stretch", justifyContent: "start" },
            ),
          ],
          { display: "stack-h", gap: 10, alignItems: "center", justifyContent: "start" },
        ),
      ];
    case "dropdown-menu":
      return [
        makeOverlayTextNode(`${id}-label`, "Menu Label", title || "My Account", "label"),
        {
          id: `${id}-sep-1`,
          nodeType: "component",
          name: "Separator",
          label: "Separator",
          componentType: "separator",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        makeOverlayButtonNode(`${id}-item-1`, "Profile", "ghost", "left"),
        makeOverlayButtonNode(`${id}-item-2`, "Settings", "ghost", "left"),
        {
          id: `${id}-sep-2`,
          nodeType: "component",
          name: "Separator",
          label: "Separator",
          componentType: "separator",
          variant: "default",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          interactionKind: "flow",
          stackTier: "flow",
        },
        makeOverlayButtonNode(`${id}-item-3`, "Log out", "destructive", "left"),
      ];
    default:
      return [];
  }
}

export function ensureOverlaySlots(node: StudioComponentNode): StudioComponentNode {
  if (node.interactionKind !== "overlay") return node;
  const existingOverlay = node.slots?.overlay;
  const hasChildren = Boolean(existingOverlay && existingOverlay.children.length > 0);
  const alreadySeeded = Boolean(node.propMappings?._overlayDefaultsSeeded);
  if (hasChildren || (existingOverlay && alreadySeeded)) {
    return node;
  }

  const isPopover = node.componentType === "popover";
  const defaultTitle =
    node.overlayConfig?.title ||
    (isPopover ? "Title" : node.label || node.name || node.componentType);
  const defaultDescription =
    node.overlayConfig?.description ||
    (isPopover ? "Description text here." : undefined);

  const seededChildren = createDefaultOverlayChildren(
    node.id,
    node.componentType,
    defaultTitle,
    defaultDescription,
  );
  if (seededChildren.length === 0) return node;

  const nextOverlaySlot = existingOverlay
    ? { ...existingOverlay, children: seededChildren }
    : createStudioSlotFrame(
        `${node.id}-slot-overlay`,
        `${node.name || node.componentType} Overlay Body`,
        {
          gap: isPopover ? 8 : 10,
          padding: isPopover ? undefined : { top: 4, right: 4, bottom: 4, left: 4 },
          children: seededChildren,
        },
      );

  return {
    ...node,
    propMappings: {
      ...(node.propMappings || {}),
      _overlayDefaultsSeeded: true,
    },
    slots: {
      ...(node.slots || {}),
      overlay: nextOverlaySlot,
    },
  };
}

export function buildDefaultStudioNode(params: {
  id: string;
  name: string;
  componentType: ComponentBindingType;
  customComponentId?: string;
}): StudioNode {
  const { id, name, componentType, customComponentId } = params;

  if (componentType === "children-slot") {
    return {
      id,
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
  }

  if (
    componentType === "frame" ||
    componentType === "stack-v" ||
    componentType === "stack-h" ||
    componentType === "container" ||
    componentType === "div"
  ) {
    const display: StudioFrameDisplay =
      componentType === "stack-h" ? "stack-h" : "stack-v";
    const isDiv = componentType === "div";
    return {
      id,
      nodeType: "frame",
      name,
      label: name,
      ...(isDiv ? { htmlTag: "div" as const } : {}),
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
        minHeight: "80px",
        overflow: "visible",
      },
      frameLayout: {
        display,
        gap: isDiv ? 8 : 12,
        wrap: false,
        padding: isDiv
          ? { top: 0, right: 0, bottom: 0, left: 0 }
          : { top: 16, right: 16, bottom: 16, left: 16 },
        alignItems: display === "stack-h" ? "center" : "stretch",
        justifyContent: "start",
      },
      children: [],
    };
  }

  const spec = getLegoComponentSpec(componentType);
  const comp: StudioComponentNode = {
    id,
    nodeType: "component",
    name,
    label: name,
    componentType,
    variant: spec.supportedVariants[0] || "default",
    layout: getDefaultBoxForComponentType(componentType),
    interactionKind: spec.defaultInteractionKind,
    stackTier: spec.defaultStackTier,
    customComponentId,
  };

  if (componentType === "sidebar") {
    comp.variant = "sidebar";
    comp.propMappings = {
      sidebarTitle: name === "Sidebar" ? "Workspace" : name,
      sidebarSubtitle: "App Router",
      sidebarVariant: "sidebar",
      sidebarSide: "left",
      sidebarCollapsible: "icon",
      sidebarShowTrigger: true,
      sidebarShowRail: true,
      sidebarShowSearch: false,
      sidebarShowBrandHeader: false,
      sidebarNavMode: "static",
      sidebarGroups: [],
    };
    const defaultHeaderRow = buildDefaultSidebarHeaderRow(
      id,
      name === "Sidebar" ? "Workspace" : name,
      "App Router",
    );
    const defaultNavItems: StudioComponentNode[] = [
      {
        id: `${id}-nav-1`,
        nodeType: "component",
        name: "Dashboard",
        label: "Dashboard",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "LayoutDashboard",
          sidebarItemLink: "/dashboard",
          sidebarItemBadge: "",
          sidebarItemActive: true,
        },
      },
      {
        id: `${id}-nav-2`,
        nodeType: "component",
        name: "Projects",
        label: "Projects",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "Folder",
          sidebarItemLink: "/projects",
          sidebarItemBadge: "",
          sidebarItemActive: false,
        },
      },
      {
        id: `${id}-nav-3`,
        nodeType: "component",
        name: "Settings",
        label: "Settings",
        componentType: "sidebar-item",
        variant: "default",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        interactionKind: "flow",
        stackTier: "flow",
        propMappings: {
          sidebarItemIcon: "Settings",
          sidebarItemLink: "/settings",
          sidebarItemBadge: "",
          sidebarItemActive: false,
        },
      },
    ];
    const defaultGroup: StudioComponentNode = {
      id: `${id}-grp-main`,
      nodeType: "component",
      name: "Navigation",
      label: "Navigation",
      componentType: "sidebar-group",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
      propMappings: {
        sidebarGroupLabel: "Navigation",
        sidebarGroupCollapsible: false,
      },
      slots: {
        content: createStudioSlotFrame(`${id}-grp-main-slot-content`, "Group Content", {
          display: "stack-v",
          gap: 4,
          padding: { top: 2, right: 2, bottom: 2, left: 2 },
          children: defaultNavItems,
        }),
      },
    };
    comp.slots = createDefaultSidebarSlots(id, {
      header: createStudioSlotFrame(`${id}-slot-header`, "Sidebar Header", {
        gap: 6,
        children: [defaultHeaderRow],
      }),
      content: createStudioSlotFrame(`${id}-slot-content`, "Sidebar Content", {
        gap: 8,
        children: [defaultGroup],
      }),
    });
  }

  if (componentType === "sidebar-group") {
    comp.propMappings = {
      sidebarGroupLabel: name === "Sidebar Group" ? "Group" : name,
      sidebarGroupCollapsible: false,
    };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Group Content", {
        display: "stack-v",
        gap: 4,
        padding: { top: 2, right: 2, bottom: 2, left: 2 },
      }),
    };
  }

  if (componentType === "sidebar-item") {
    comp.label = name === "Sidebar Item" ? "Menu Item" : name;
    comp.propMappings = {
      sidebarItemIcon: "FileText",
      sidebarItemLink: "#",
      sidebarItemBadge: "",
      sidebarItemActive: false,
    };
  }

  if (componentType === "popover-trigger") {
    comp.label = name === "Popover Trigger" ? "Open Popover" : name;
  }

  if (componentType === "popover-content") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Popover Content", {
        display: "stack-v",
        gap: 8,
        padding: { top: 2, right: 2, bottom: 2, left: 2 },
      }),
    };
  }

  if (componentType === "popover-header") {
    const defaultTitle: StudioComponentNode = {
      id: `${id}-title`,
      nodeType: "component",
      name: "Title",
      label: "Title",
      componentType: "popover-title",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    };
    const defaultDescription: StudioComponentNode = {
      id: `${id}-desc`,
      nodeType: "component",
      name: "Description text here.",
      label: "Description text here.",
      componentType: "popover-description",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
    };
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Popover Header", {
        display: "stack-v",
        gap: 4,
        children: [defaultTitle, defaultDescription],
      }),
    };
  }

  if (componentType === "popover-title") {
    comp.label = name === "Popover Title" ? "Title" : name;
  }

  if (componentType === "popover-description") {
    comp.label = name === "Popover Description" ? "Description text here." : name;
  }

  if (componentType === "overlay-header") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, "Header Elements", {
        display: "stack-v",
        gap: 4,
        children: [
          {
            id: `${id}-title`,
            nodeType: "component",
            name: "Title",
            label: "Title",
            componentType: "overlay-title",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
          {
            id: `${id}-desc`,
            nodeType: "component",
            name: "Description",
            label: "Description text here.",
            componentType: "overlay-description",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            interactionKind: "flow",
            stackTier: "overlay",
          },
        ],
      }),
    };
  }

  if (componentType === "overlay-title") {
    comp.label = name === "Overlay Title" ? "Title" : name;
  }

  if (componentType === "overlay-description") {
    comp.label = name === "Overlay Description" ? "Description text here." : name;
  }

  if (componentType === "link") {
    comp.href = "/";
  }
  if (componentType === "image") {
    comp.alt = name;
  }

  if (spec.defaultInteractionKind === "overlay") {
    const isPopover = componentType === "popover";
    const defaultTitle = isPopover ? "Title" : name;
    const defaultDescription = isPopover
      ? "Description text here."
      : "Configure this overlay in the Studio sub-artboard.";
    comp.overlayConfig = {
      triggerLabel: isPopover ? "Open Popover" : `Open ${name}`,
      title: defaultTitle,
      description: defaultDescription,
      side: componentType === "sheet" ? "right" : componentType === "drawer" ? "bottom" : undefined,
      size: "md",
    };
    comp.propMappings = {
      ...(comp.propMappings || {}),
      _overlayDefaultsSeeded: true,
    };
    comp.slots = {
      overlay: createStudioSlotFrame(`${id}-slot-overlay`, `${name} Overlay Body`, {
        gap: isPopover ? 8 : 10,
        padding: isPopover ? undefined : { top: 4, right: 4, bottom: 4, left: 4 },
        children: createDefaultOverlayChildren(
          id,
          componentType,
          defaultTitle,
          defaultDescription,
        ),
      }),
    };
  }

  if (componentType === "card" || componentType === "form") {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, { gap: 10 }),
      footer: createStudioSlotFrame(`${id}-slot-footer`, `${name} Footer`, {
        display: "stack-h",
        gap: 8,
      }),
    };
  }

  if (componentType === "field") {
    comp.slots = {
      control: createStudioSlotFrame(`${id}-slot-control`, `${name} Control`, {
        gap: 6,
        children: [
          {
            id: `${id}-ctrl-input`,
            nodeType: "component",
            name: "Input",
            label: "Input",
            componentType: "input",
            variant: "default",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            bindings: {
              hasLabel: { kind: "static", value: false },
              placeholder: { kind: "static", value: "Enter value..." },
            },
          },
        ],
      }),
    };
  }

  if (
    componentType === "collapsible" ||
    componentType === "scroll-area" ||
    componentType === "aspect-ratio"
  ) {
    comp.slots = {
      content: createStudioSlotFrame(`${id}-slot-content`, `${name} Content`, { gap: 8 }),
    };
  }

  if (componentType === "empty") {
    comp.slots = {
      actions: createStudioSlotFrame(`${id}-slot-actions`, `${name} Actions`, {
        display: "stack-h",
        gap: 8,
      }),
    };
  }

  if (componentType === "select" || componentType === "radio-group" || componentType === "combobox" || componentType === "toggle-group" || componentType === "button-group") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "opt-1", label: "Option 1", value: "option-1" },
        { id: "opt-2", label: "Option 2", value: "option-2" },
        { id: "opt-3", label: "Option 3", value: "option-3" },
      ],
    };
  }

  if (componentType === "dropdown-menu") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "menu-1", label: "Edit", value: "edit" },
        { id: "menu-2", label: "Duplicate", value: "duplicate" },
        { id: "menu-3", label: "Delete", value: "delete" },
      ],
    };
  }

  if (componentType === "breadcrumb") {
    comp.collectionConfig = {
      optionsMode: "static",
      options: [
        { id: "bc-1", label: "Home", value: "/", href: "/" },
        { id: "bc-2", label: "Projects", value: "/projects", href: "/projects" },
        { id: "bc-3", label: "Overview", value: "current" },
      ],
    };
  }

  if (componentType === "table") {
    comp.collectionConfig = {
      emptyText: "No records found",
      columns: [
        { id: "col-name", header: "Name", accessorPath: "name", cellKind: "text" },
        { id: "col-status", header: "Status", accessorPath: "status", cellKind: "badge" },
        { id: "col-updated", header: "Updated", accessorPath: "updatedAt", cellKind: "text" },
      ],
    };
  }

  if (spec.defaultInteractionKind === "expandable") {
    if (componentType === "tabs") {
      comp.expandableConfig = {
        defaultExpanded: true,
        defaultActiveTabId: "tab-1",
        items: [
          { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
          { id: "tab-2", label: "Details", content: "Details content", elements: [] },
        ],
      };
      comp.slots = {
        "tab-1": createStudioSlotFrame(`${id}-slot-tab-1`, "Tab: Overview", { gap: 10 }),
        "tab-2": createStudioSlotFrame(`${id}-slot-tab-2`, "Tab: Details", { gap: 10 }),
      };
    } else if (componentType === "accordion") {
      comp.expandableConfig = {
        defaultExpanded: true,
        items: [
          { id: "acc-1", label: "Section 1", content: "Expandable body 1", elements: [] },
          { id: "acc-2", label: "Section 2", content: "Expandable body 2", elements: [] },
        ],
      };
      comp.slots = {
        "acc-1": createStudioSlotFrame(`${id}-slot-acc-1`, "Section 1 Body", { gap: 8 }),
        "acc-2": createStudioSlotFrame(`${id}-slot-acc-2`, "Section 2 Body", { gap: 8 }),
      };
    }
  }

  return comp;
}

function convertElementBindingToStudioNode(
  el: ComponentElementBinding,
): StudioComponentNode {
  return {
    id: el.id,
    nodeType: "component",
    name: el.name,
    label: el.label || el.name,
    componentType: el.elementType,
    variant: el.variant,
    placeholder: el.placeholder,
    valueStateName: el.valueStateName,
    valueStateId: el.valueStateId,
    valueSourceType: el.valueSourceType,
    valueStoreName: el.valueStoreName,
    disabledStateName: el.disabledStateName,
    disabledStoreName: el.disabledStoreName,
    loadingStateName: el.loadingStateName,
    loadingStoreName: el.loadingStoreName,
    triggerEvent: el.triggerEvent,
    actionId: el.actionId,
    actionName: el.actionName,
    propMappings: el.propMappings,
    interactionKind: el.interactionKind,
    visibilityRule: el.visibilityRule,
    motionPreset: el.motionPreset,
    style: el.style,
    locked: el.locked,
    hidden: el.visibilityRule?.studioHidden,
    stackTier: el.stackTier,
    zOrder: el.zOrder,
    customComponentId: el.customComponentId,
    layout: getDefaultBoxForComponentType(el.elementType),
  };
}

function convertSectionBindingToStudioNode(
  b: SectionComponentBinding,
): StudioNode {
  // Container bindings with nested elements become real Framer Stack Frames
  if (
    (b.componentType === "container" ||
      b.componentType === "div" ||
      b.componentType === "frame" ||
      b.componentType === "stack-v" ||
      b.componentType === "stack-h") &&
    (!b.customComponentId)
  ) {
    const cl = b.style?.containerLayout;
    const display: StudioFrameDisplay =
      b.componentType === "stack-h" || cl?.mode === "row"
        ? "stack-h"
        : cl?.mode === "grid"
          ? "grid"
          : "stack-v";
    return {
      id: b.id,
      nodeType: "frame",
      name: b.name,
      label: b.label || b.name,
      locked: b.locked,
      hidden: b.visibilityRule?.studioHidden,
      style: b.style,
      motionPreset: b.motionPreset,
      visibilityRule: b.visibilityRule,
      stackTier: b.stackTier,
      zOrder: b.zOrder,
      layout: {
        position: "relative",
        widthMode: b.grid && b.grid.colSpan < 12 ? "relative" : "fill",
        widthValue:
          b.grid && b.grid.colSpan < 12
            ? `${Math.round((b.grid.colSpan / 12) * 100)}%`
            : undefined,
        heightMode: "hug",
        overflow: "visible",
      },
      frameLayout: {
        display,
        gap: cl?.gap ?? 12,
        wrap: display === "stack-h",
        padding: { top: 12, right: 12, bottom: 12, left: 12 },
        alignItems: cl?.align ?? "stretch",
        justifyContent: cl?.justify ?? "start",
        gridColumns: cl?.columns,
      },
      children: (b.elements || []).map(convertElementBindingToStudioNode),
    };
  }

  const baseBox = getDefaultBoxForComponentType(b.componentType);
  const widthRatio =
    b.grid && b.grid.colSpan > 0 && b.grid.colSpan < 12 && baseBox.widthMode === "fill"
      ? `${Math.round((b.grid.colSpan / 12) * 100)}%`
      : undefined;

  const isSidebar = b.componentType === "sidebar";
  const resolvedVariant = isSidebar
    ? b.propMappings?.sidebarVariant ||
      (b.variant === "floating" || b.variant === "inset" ? b.variant : "sidebar")
    : b.variant;

  return {
    id: b.id,
    nodeType: "component",
    name: b.name,
    label: b.label || b.name,
    componentType: b.componentType,
    variant: resolvedVariant,
    description: b.description,
    valueStateName: b.valueStateName,
    valueStateId: b.valueStateId,
    valueSourceType: b.valueSourceType,
    valueStoreName: b.valueStoreName,
    disabledStateName: b.disabledStateName,
    disabledStoreName: b.disabledStoreName,
    loadingStateName: b.loadingStateName,
    loadingStoreName: b.loadingStoreName,
    triggerEvent: b.triggerEvent,
    actionId: b.actionId,
    actionName: b.actionName,
    propMappings: isSidebar
      ? {
          ...(b.propMappings || {}),
          sidebarShowBrandHeader: false,
        }
      : b.interactionKind === "overlay"
        ? {
            ...(b.propMappings || {}),
            _overlayDefaultsSeeded: true,
          }
        : b.propMappings,
    interactionKind: b.interactionKind,
    overlayConfig: b.overlayConfig,
    expandableConfig: b.expandableConfig,
    visibilityRule: b.visibilityRule,
    motionPreset: b.motionPreset,
    style: b.style,
    locked: b.locked,
    hidden: b.visibilityRule?.studioHidden,
    stackTier: b.stackTier,
    zOrder: b.zOrder,
    customComponentId: b.customComponentId,
    ...(isSidebar
      ? {
          slots: createDefaultSidebarSlots(b.id, {
            header: createStudioSlotFrame(`${b.id}-slot-header`, "Sidebar Header", {
              gap: 6,
              children: [
                buildDefaultSidebarHeaderRow(
                  b.id,
                  b.propMappings?.sidebarTitle || b.label || b.name || "Workspace",
                  b.propMappings?.sidebarSubtitle || "App Router",
                ),
              ],
            }),
          }),
        }
      : b.interactionKind === "overlay"
        ? {
            slots: {
              overlay: createStudioSlotFrame(
                `${b.id}-slot-overlay`,
                `${b.name || b.componentType} Overlay Body`,
                {
                  gap: b.componentType === "popover" ? 8 : 10,
                  padding:
                    b.componentType === "popover"
                      ? undefined
                      : { top: 4, right: 4, bottom: 4, left: 4 },
                  children: createDefaultOverlayChildren(
                    b.id,
                    b.componentType,
                    b.overlayConfig?.title || (b.componentType === "popover" ? "Title" : b.name),
                    b.overlayConfig?.description,
                  ),
                },
              ),
            },
          }
        : {}),
    layout: {
      ...baseBox,
      ...(widthRatio ? { widthMode: "relative", widthValue: widthRatio } : {}),
    },
    ...(isSidebar || b.grid?.mobile?.mode === "custom"
      ? {}
      : {
          responsive: {
            mobile: {
              widthMode: "fill",
            },
          },
        }),
  };
}

export function buildDefaultPageStudioRoot(
  pageName: string,
  isLayout: boolean = false,
): StudioFrameNode {
  const rootId = `root-${isLayout ? "layout" : "page"}-${pageName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "main"}`;
  const children: StudioNode[] = isLayout
    ? [
        {
          id: `children-slot-${rootId}`,
          nodeType: "children-slot",
          name: "{children}",
          label: "Page Content ({children})",
          layout: {
            position: "relative",
            widthMode: "fill",
            heightMode: "fill",
            minHeight: "360px",
          },
        },
      ]
    : [];

  return {
    id: rootId,
    nodeType: "frame",
    name: isLayout ? "Layout Shell" : "Page Root",
    label: isLayout ? "Layout Shell" : "Page Root",
    renderMode: isLayout ? "server" : "client",
    htmlTag: isLayout ? "div" : "main",
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
      overflow: "visible",
    },
    frameLayout: {
      display: "stack-v",
      gap: 0,
      wrap: false,
      padding: isLayout
        ? { top: 0, right: 0, bottom: 0, left: 0 }
        : { top: 24, right: 24, bottom: 24, left: 24 },
      alignItems: "stretch",
      justifyContent: "start",
    },
    children,
  };
}

/**
 * Converts legacy Lego Grid sections into a clean recursive Framer-style StudioFrameNode tree.
 */
export function migrateSectionsGridToStudioTree(
  sections: PageSection[],
  options?: { isLayout?: boolean; pageName?: string; rootId?: string },
): StudioFrameNode {
  const isLayout = Boolean(options?.isLayout);
  const pageName = options?.pageName || (isLayout ? "Layout" : "Page");

  if (isLayout) {
    const nonChildrenSections = sections.filter(
      (s) => !s.name?.toLowerCase().includes("children"),
    );
    const allBindings = nonChildrenSections.flatMap((s) => s.componentBindings || []);
    const topbar = allBindings.find(
      (cb) =>
        cb.componentType === "topbar" ||
        cb.name?.toLowerCase().includes("topbar") ||
        cb.label?.toLowerCase().includes("topbar"),
    );
    const sidebar = allBindings.find(
      (cb) =>
        cb.componentType === "sidebar" ||
        cb.name?.toLowerCase().includes("sidebar") ||
        cb.label?.toLowerCase().includes("sidebar"),
    );
    const remainingBindings = allBindings.filter(
      (cb) => cb.id !== topbar?.id && cb.id !== sidebar?.id,
    );

    const childrenSlot: StudioChildrenSlotNode = {
      id: "layout-children-slot",
      nodeType: "children-slot",
      name: "{children}",
      label: "Page Content ({children})",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
        minHeight: "360px",
      },
    };

    const contentAreaChildren: StudioNode[] = [
      ...remainingBindings.map(convertSectionBindingToStudioNode),
      childrenSlot,
    ];

    const mainContentFrame: StudioFrameNode = {
      id: "layout-main-content",
      nodeType: "frame",
      name: "Main Area",
      label: "Main Area",
      htmlTag: "main",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
      },
      frameLayout: {
        display: "stack-v",
        gap: 16,
        wrap: false,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: contentAreaChildren,
    };

    const rootChildren: StudioNode[] = [];
    if (topbar) {
      rootChildren.push(convertSectionBindingToStudioNode(topbar));
    }

    if (sidebar) {
      const sidebarNode = convertSectionBindingToStudioNode(sidebar);
      const sidebarOnRight = sidebar.propMappings?.sidebarSide === "right";
      const shellRow: StudioFrameNode = {
        id: "layout-body-row",
        nodeType: "frame",
        name: "Body Row",
        label: "Body Row",
        layout: {
          position: "relative",
          widthMode: "fill",
          heightMode: "fill",
        },
        frameLayout: {
          display: "stack-h",
          gap: 0,
          wrap: false,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          alignItems: "stretch",
          justifyContent: "start",
        },
        responsive: {
          mobile: { display: "stack-v" },
        },
        children: sidebarOnRight
          ? [mainContentFrame, sidebarNode]
          : [sidebarNode, mainContentFrame],
      };
      rootChildren.push(shellRow);
    } else {
      rootChildren.push(...contentAreaChildren);
    }

    return {
      id: options?.rootId || "studio-layout-root",
      nodeType: "frame",
      name: `${pageName} Layout`,
      label: `${pageName} Layout`,
      renderMode: "server",
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "fill",
      },
      frameLayout: {
        display: "stack-v",
        gap: 0,
        wrap: false,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: rootChildren,
    };
  }

  // Regular Page migration: each section becomes a Stack frame
  const sectionFrames: StudioFrameNode[] = sections.map((sec) => {
    if (sec.rootFrame && sec.studioSchemaVersion === 2) {
      return sec.rootFrame;
    }
    const bindings = [...(sec.componentBindings || [])].sort((a, b) => {
      const aRow = a.grid?.rowStart ?? 1;
      const bRow = b.grid?.rowStart ?? 1;
      if (aRow !== bRow) return aRow - bRow;
      return (a.grid?.colStart ?? 1) - (b.grid?.colStart ?? 1);
    });

    // Group bindings that share the same rowStart into a horizontal stack row
    const rowGroups = new Map<number, SectionComponentBinding[]>();
    for (const b of bindings) {
      const r = b.grid?.rowStart ?? 1;
      const list = rowGroups.get(r) || [];
      list.push(b);
      rowGroups.set(r, list);
    }

    const secChildren: StudioNode[] = [];
    for (const [, rowItems] of Array.from(rowGroups.entries()).sort((a, b) => a[0] - b[0])) {
      if (rowItems.length === 1) {
        secChildren.push(convertSectionBindingToStudioNode(rowItems[0]!));
      } else {
        const rowId = `row-${sec.id}-${rowItems[0]!.id}`;
        secChildren.push({
          id: rowId,
          nodeType: "frame",
          name: "Row",
          label: "Row",
          layout: {
            position: "relative",
            widthMode: "fill",
            heightMode: "hug",
          },
          frameLayout: {
            display: "stack-h",
            gap: sec.gridConfig?.gapPx ?? 12,
            wrap: true,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          responsive: {
            mobile: { display: "stack-v" },
          },
          children: rowItems.map(convertSectionBindingToStudioNode),
        });
      }
    }

    const maxWidthPx =
      sec.gridConfig?.maxWidth === "7xl"
        ? "1280px"
        : sec.gridConfig?.maxWidth === "5xl"
          ? "1024px"
          : sec.gridConfig?.maxWidth === "3xl"
            ? "768px"
            : sec.gridConfig?.maxWidth === "md"
              ? "448px"
              : undefined;

    return {
      id: `sec-frame-${sec.id}`,
      nodeType: "frame",
      name: sec.name || "Section",
      label: sec.name || "Section",
      sectionId: sec.id,
      renderMode: sec.renderMode || "client",
      htmlTag: "section",
      style: sec.gridConfig?.background
        ? { background: sec.gridConfig.background }
        : undefined,
      layout: {
        position: "relative",
        widthMode: "fill",
        heightMode: "hug",
        maxWidth: maxWidthPx,
      },
      frameLayout: {
        display: "stack-v",
        gap: sec.gridConfig?.gapPx ?? 16,
        wrap: false,
        padding: {
          top: sec.gridConfig?.paddingY ?? 20,
          right: sec.gridConfig?.paddingX ?? 20,
          bottom: sec.gridConfig?.paddingY ?? 20,
          left: sec.gridConfig?.paddingX ?? 20,
        },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: secChildren,
    };
  });

  // If there's only 1 section, we can still keep a single Page Root wrapping sections cleanly
  return {
    id: options?.rootId || `studio-page-root`,
    nodeType: "frame",
    name: pageName,
    label: pageName,
    htmlTag: "main",
    renderMode: "client",
    layout: {
      position: "relative",
      widthMode: "fill",
      heightMode: "fill",
    },
    frameLayout: {
      display: "stack-v",
      gap: 16,
      wrap: false,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      alignItems: "stretch",
      justifyContent: "start",
    },
    children: sectionFrames,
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

/**
 * Flattens a hierarchical StudioFrameNode tree into individual typed node records
 * for normalized database storage. Grouped/container nodes carry `childrenIds`,
 * while leaf nodes with no children omit `childrenIds`.
 */
export function flattenStudioTreeToRecords(
  pageNodeId: string,
  root: StudioFrameNode,
): StudioNodeRecord[] {
  const records: StudioNodeRecord[] = [];

  const visit = (
    node: StudioNode,
    parentId: string | undefined,
    slotKey: string | undefined,
    order: number,
  ) => {
    const baseFields = {
      pageNodeId,
      nodeId: node.id,
      ...(parentId !== undefined ? { parentId } : {}),
      ...(slotKey !== undefined ? { slotKey } : {}),
      order,
      name: node.name,
      ...(node.label !== undefined ? { label: node.label } : {}),
      ...(node.locked !== undefined ? { locked: node.locked } : {}),
      ...(node.hidden !== undefined ? { hidden: node.hidden } : {}),
      ...(node.linkTo !== undefined ? { linkTo: node.linkTo } : {}),
      ...(node.repeat !== undefined ? { repeat: node.repeat } : {}),
      layout: node.layout,
      ...(node.responsive !== undefined ? { responsive: node.responsive } : {}),
      ...(node.style !== undefined ? { style: node.style } : {}),
      ...(node.motionPreset !== undefined ? { motionPreset: node.motionPreset } : {}),
      ...(node.visibilityRule !== undefined ? { visibilityRule: node.visibilityRule } : {}),
      ...(node.stackTier !== undefined ? { stackTier: node.stackTier } : {}),
      ...(node.zOrder !== undefined ? { zOrder: node.zOrder } : {}),
    };

    if (node.nodeType === "frame") {
      const childrenIds = node.children.map((c) => c.id);
      const record: StudioFrameRecord = {
        ...baseFields,
        nodeType: "frame",
        frameLayout: node.frameLayout,
        ...(childrenIds.length > 0 ? { childrenIds } : {}),
        ...(node.renderMode !== undefined ? { renderMode: node.renderMode } : {}),
        ...(node.htmlTag !== undefined ? { htmlTag: node.htmlTag } : {}),
        ...(node.sectionId !== undefined ? { sectionId: node.sectionId } : {}),
      };
      records.push(record);
      node.children.forEach((child, idx) => visit(child, node.id, undefined, idx));
      return;
    }

    if (node.nodeType === "children-slot") {
      const record: StudioChildrenSlotRecord = {
        ...baseFields,
        nodeType: "children-slot",
        ...(node.suspenseFallback !== undefined ? { suspenseFallback: node.suspenseFallback } : {}),
        ...(node.animateRouteTransitions !== undefined
          ? { animateRouteTransitions: node.animateRouteTransitions }
          : {}),
      };
      records.push(record);
      return;
    }

    const slotEntries = node.slots ? Object.entries(node.slots) : [];
    const slotChildrenIds = slotEntries.map(([, slotFrame]) => slotFrame.id);
    const compRecord: StudioComponentRecord = {
      ...baseFields,
      nodeType: "component",
      componentType: node.componentType,
      ...(slotChildrenIds.length > 0 ? { childrenIds: slotChildrenIds } : {}),
      ...(node.variant !== undefined ? { variant: node.variant } : {}),
      ...(node.placeholder !== undefined ? { placeholder: node.placeholder } : {}),
      ...(node.description !== undefined ? { description: node.description } : {}),
      ...(node.valueStateName !== undefined ? { valueStateName: node.valueStateName } : {}),
      ...(node.valueStateId !== undefined ? { valueStateId: node.valueStateId } : {}),
      ...(node.valueSourceType !== undefined ? { valueSourceType: node.valueSourceType } : {}),
      ...(node.valueStoreName !== undefined ? { valueStoreName: node.valueStoreName } : {}),
      ...(node.disabledStateName !== undefined ? { disabledStateName: node.disabledStateName } : {}),
      ...(node.disabledStoreName !== undefined ? { disabledStoreName: node.disabledStoreName } : {}),
      ...(node.loadingStateName !== undefined ? { loadingStateName: node.loadingStateName } : {}),
      ...(node.loadingStoreName !== undefined ? { loadingStoreName: node.loadingStoreName } : {}),
      ...(node.triggerEvent !== undefined ? { triggerEvent: node.triggerEvent } : {}),
      ...(node.actionId !== undefined ? { actionId: node.actionId } : {}),
      ...(node.actionName !== undefined ? { actionName: node.actionName } : {}),
      ...(node.propMappings !== undefined ? { propMappings: node.propMappings } : {}),
      ...(node.bindings !== undefined ? { bindings: node.bindings } : {}),
      ...(node.collectionConfig !== undefined ? { collectionConfig: node.collectionConfig } : {}),
      ...(node.eventBindings !== undefined ? { eventBindings: node.eventBindings } : {}),
      ...(node.interactionKind !== undefined ? { interactionKind: node.interactionKind } : {}),
      ...(node.overlayConfig !== undefined ? { overlayConfig: node.overlayConfig } : {}),
      ...(node.expandableConfig !== undefined ? { expandableConfig: node.expandableConfig } : {}),
      ...(node.customComponentId !== undefined ? { customComponentId: node.customComponentId } : {}),
      ...(node.href !== undefined ? { href: node.href } : {}),
      ...(node.src !== undefined ? { src: node.src } : {}),
      ...(node.alt !== undefined ? { alt: node.alt } : {}),
    };
    records.push(compRecord);

    slotEntries.forEach(([key, slotFrame], idx) => {
      visit(slotFrame, node.id, key, idx);
    });
  };

  visit(root, undefined, undefined, 0);
  return records;
}

/**
 * Reconstructs a StudioFrameNode tree from flat StudioNodeRecord rows.
 */
export function hydrateStudioTreeFromRecords(
  records: ReadonlyArray<StudioNodeRecord>,
): StudioFrameNode | null {
  if (records.length === 0) return null;

  const byId = new Map<string, StudioNodeRecord>();
  const childrenByParent = new Map<string, StudioNodeRecord[]>();
  let rootRecord: StudioFrameRecord | null = null;

  for (const rec of records) {
    byId.set(rec.nodeId, rec);
    if (!rec.parentId && rec.nodeType === "frame" && !rootRecord) {
      rootRecord = rec;
    }
    if (rec.parentId) {
      const bucket = childrenByParent.get(rec.parentId) ?? [];
      bucket.push(rec);
      childrenByParent.set(rec.parentId, bucket);
    }
  }

  if (!rootRecord) return null;

  const buildOrderedChildren = (parentRecord: StudioNodeRecord): StudioNodeRecord[] => {
    const bucket = childrenByParent.get(parentRecord.nodeId) ?? [];
    if (parentRecord.childrenIds && parentRecord.childrenIds.length > 0) {
      const orderIndex = new Map<string, number>();
      parentRecord.childrenIds.forEach((id, idx) => orderIndex.set(id, idx));
      return [...bucket].sort((a, b) => {
        const ai = orderIndex.get(a.nodeId);
        const bi = orderIndex.get(b.nodeId);
        if (ai !== undefined && bi !== undefined) return ai - bi;
        if (ai !== undefined) return -1;
        if (bi !== undefined) return 1;
        return a.order - b.order;
      });
    }
    return [...bucket].sort((a, b) => a.order - b.order);
  };

  const toBase = (rec: StudioNodeRecord) => ({
    id: rec.nodeId,
    name: rec.name,
    ...(rec.label !== undefined ? { label: rec.label } : {}),
    ...(rec.locked !== undefined ? { locked: rec.locked } : {}),
    ...(rec.hidden !== undefined ? { hidden: rec.hidden } : {}),
    ...(rec.linkTo !== undefined ? { linkTo: rec.linkTo } : {}),
    ...(rec.repeat !== undefined ? { repeat: rec.repeat } : {}),
    layout: rec.layout,
    ...(rec.responsive !== undefined ? { responsive: rec.responsive } : {}),
    ...(rec.style !== undefined ? { style: rec.style } : {}),
    ...(rec.motionPreset !== undefined ? { motionPreset: rec.motionPreset } : {}),
    ...(rec.visibilityRule !== undefined ? { visibilityRule: rec.visibilityRule } : {}),
    ...(rec.stackTier !== undefined ? { stackTier: rec.stackTier } : {}),
    ...(rec.zOrder !== undefined ? { zOrder: rec.zOrder } : {}),
  });

  const hydrateFrame = (rec: StudioFrameRecord): StudioFrameNode => {
    const childRecs = buildOrderedChildren(rec);
    const children: StudioNode[] = childRecs.map((c) => hydrateNode(c));
    return {
      ...toBase(rec),
      nodeType: "frame",
      frameLayout: rec.frameLayout,
      children,
      ...(rec.renderMode !== undefined ? { renderMode: rec.renderMode } : {}),
      ...(rec.htmlTag !== undefined ? { htmlTag: rec.htmlTag } : {}),
      ...(rec.sectionId !== undefined ? { sectionId: rec.sectionId } : {}),
      ...(rec.slotKey !== undefined ? { slotKey: rec.slotKey } : {}),
    };
  };

  const hydrateNode = (rec: StudioNodeRecord): StudioNode => {
    if (rec.nodeType === "frame") {
      return hydrateFrame(rec);
    }
    if (rec.nodeType === "children-slot") {
      const slotNode: StudioChildrenSlotNode = {
        ...toBase(rec),
        nodeType: "children-slot",
        ...(rec.suspenseFallback !== undefined ? { suspenseFallback: rec.suspenseFallback } : {}),
        ...(rec.animateRouteTransitions !== undefined
          ? { animateRouteTransitions: rec.animateRouteTransitions }
          : {}),
      };
      return slotNode;
    }

    const slotRecs = buildOrderedChildren(rec);
    const slots: Record<string, StudioFrameNode> = {};
    for (const slotRec of slotRecs) {
      if (slotRec.nodeType === "frame" && slotRec.slotKey) {
        slots[slotRec.slotKey] = hydrateFrame(slotRec);
      }
    }

    const compNode: StudioComponentNode = {
      ...toBase(rec),
      nodeType: "component",
      componentType: rec.componentType,
      ...(Object.keys(slots).length > 0 ? { slots } : {}),
      ...(rec.variant !== undefined ? { variant: rec.variant } : {}),
      ...(rec.placeholder !== undefined ? { placeholder: rec.placeholder } : {}),
      ...(rec.description !== undefined ? { description: rec.description } : {}),
      ...(rec.valueStateName !== undefined ? { valueStateName: rec.valueStateName } : {}),
      ...(rec.valueStateId !== undefined ? { valueStateId: rec.valueStateId } : {}),
      ...(rec.valueSourceType !== undefined ? { valueSourceType: rec.valueSourceType } : {}),
      ...(rec.valueStoreName !== undefined ? { valueStoreName: rec.valueStoreName } : {}),
      ...(rec.disabledStateName !== undefined ? { disabledStateName: rec.disabledStateName } : {}),
      ...(rec.disabledStoreName !== undefined ? { disabledStoreName: rec.disabledStoreName } : {}),
      ...(rec.loadingStateName !== undefined ? { loadingStateName: rec.loadingStateName } : {}),
      ...(rec.loadingStoreName !== undefined ? { loadingStoreName: rec.loadingStoreName } : {}),
      ...(rec.triggerEvent !== undefined ? { triggerEvent: rec.triggerEvent } : {}),
      ...(rec.actionId !== undefined ? { actionId: rec.actionId } : {}),
      ...(rec.actionName !== undefined ? { actionName: rec.actionName } : {}),
      ...(rec.propMappings !== undefined ? { propMappings: rec.propMappings } : {}),
      ...(rec.bindings !== undefined ? { bindings: rec.bindings } : {}),
      ...(rec.collectionConfig !== undefined ? { collectionConfig: rec.collectionConfig } : {}),
      ...(rec.eventBindings !== undefined ? { eventBindings: rec.eventBindings } : {}),
      ...(rec.interactionKind !== undefined ? { interactionKind: rec.interactionKind } : {}),
      ...(rec.overlayConfig !== undefined ? { overlayConfig: rec.overlayConfig } : {}),
      ...(rec.expandableConfig !== undefined ? { expandableConfig: rec.expandableConfig } : {}),
      ...(rec.customComponentId !== undefined ? { customComponentId: rec.customComponentId } : {}),
      ...(rec.href !== undefined ? { href: rec.href } : {}),
      ...(rec.src !== undefined ? { src: rec.src } : {}),
      ...(rec.alt !== undefined ? { alt: rec.alt } : {}),
    };
    return compNode;
  };

  return hydrateFrame(rootRecord);
}
