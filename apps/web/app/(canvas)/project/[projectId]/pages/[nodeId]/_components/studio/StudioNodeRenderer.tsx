"use client";

import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  CustomStudioComponent,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioFrameDisplay,
  StudioFrameNode,
  StudioNode,
  evaluateVisibilityRule,
  formatVisibilityRuleBadge,
  getDefaultUnitForSizingMode,
  hasExplicitFrameLayoutForBreakpoint,
  isDescendantOf,
  isSidebarStudioNode,
  resolveNodeEffectiveLayout,
  resolveStackTierZIndex,
} from "@workspace/canvas";
import { LayoutTemplate, Lock, Zap } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import {
  StudioBrickRenderer,
  resolveMotionAnimation,
  styleConfigToReactStyle,
} from "./StudioBrickRenderer";
import {
  StudioPreviewRuntimeContext,
  type StudioPreviewRuntimeContextValue,
} from "./bricks/brickRendererTypes";
import { resolvePreviewBinding } from "./studioBindingPreview";
import { readNestedFieldPath } from "./workspace/studioPreviewExecutor";
import {
  resolveStudioViewportCssLength,
  type ActiveLiveBoxOverride,
  type StudioDropTarget,
  type StudioVirtualViewport,
} from "./studioInteractions";

export interface StudioNodeRendererProps {
  node: StudioNode;
  viewport: StudioBreakpoint;
  virtualViewport?: StudioVirtualViewport;
  artboardId?: string;
  parentDisplay?: StudioFrameDisplay;
  isRoot?: boolean;
  readOnly?: boolean;
  selectionOnly?: boolean;
  devicePreview?: boolean;
  showInlineSelection?: boolean;
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  hoveredNodeId: string | null;
  insideUnselectedGroupId?: string | null;
  customComponents: CustomStudioComponent[];
  motionReplayKey: number;
  activeLiveBox?: ActiveLiveBoxOverride | null;
  dropTarget?: StudioDropTarget | null;
  previewStateValues?: Record<string, unknown>;
  skipRepeat?: boolean;
  renderChildrenSlot?: (slotNode: StudioNode) => React.ReactNode;
  onSelectNode: (nodeId: string, options?: { toggle?: boolean }) => void;
  onHoverNode: (nodeId: string | null, artboardId?: string) => void;
  onDoubleClickReadOnlyNode?: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onOpenOverlay?: (nodeId: string) => void;
  onDragStartNode?: (nodeId: string) => void;
  onDragEndAny?: () => void;
  onDragOverNode?: (
    e: React.DragEvent,
    targetNode: StudioNode,
    artboardId: string,
    nodeEl: HTMLElement | null,
  ) => void;
  onDropNode?: (
    e: React.DragEvent,
    targetNode: StudioNode,
    artboardId: string,
    nodeEl: HTMLElement | null,
  ) => void;
  onStartFreeDrag?: (
    e: React.MouseEvent,
    node: StudioNode,
    artboardId: string,
    nodeEl: HTMLElement,
  ) => void;
  onNavigateRoute?: (href: string) => void;
}

function mapJustifyCss(j?: string): React.CSSProperties["justifyContent"] {
  switch (j) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "between":
      return "space-between";
    case "around":
      return "space-around";
    case "start":
    default:
      return "flex-start";
  }
}

function mapAlignCss(a?: string): React.CSSProperties["alignItems"] {
  switch (a) {
    case "center":
      return "center";
    case "end":
      return "flex-end";
    case "start":
      return "flex-start";
    case "stretch":
    default:
      return "stretch";
  }
}

function toStudioComponentBinding(node: StudioComponentNode): SectionComponentBinding {
  return {
    id: node.id,
    name: node.name,
    label: node.label,
    componentType: node.componentType,
    variant: node.variant,
    description: node.description,
    valueStateName: node.valueStateName,
    valueStateId: node.valueStateId,
    valueSourceType: node.valueSourceType,
    valueStoreName: node.valueStoreName,
    disabledStateName: node.disabledStateName,
    disabledStoreName: node.disabledStoreName,
    loadingStateName: node.loadingStateName,
    loadingStoreName: node.loadingStoreName,
    triggerEvent: node.triggerEvent,
    actionId: node.actionId,
    actionName: node.actionName,
    propMappings: node.propMappings,
    interactionKind: node.interactionKind,
    overlayConfig: node.overlayConfig,
    expandableConfig: node.expandableConfig,
    visibilityRule: node.visibilityRule,
    motionPreset: node.motionPreset,
    style: node.style,
    locked: node.locked,
    stackTier: node.stackTier,
    zOrder: node.zOrder,
    customComponentId: node.customComponentId,
  };
}

function buildBoxReactStyle(
  box: StudioBoxLayout,
  parentDisplay?: StudioFrameDisplay,
  stackZ: number = 0,
  virtualViewport?: StudioVirtualViewport,
  isRoot: boolean = false,
): React.CSSProperties {
  const s: React.CSSProperties = {
    position: box.position || "relative",
  };
  if (
    box.pins &&
    (box.position === "absolute" || box.position === "sticky" || box.position === "fixed")
  ) {
    if (box.pins.top !== undefined) {
      s.top = resolveStudioViewportCssLength(box.pins.top, virtualViewport);
    }
    if (box.pins.right !== undefined) {
      s.right = resolveStudioViewportCssLength(box.pins.right, virtualViewport);
    }
    if (box.pins.bottom !== undefined) {
      s.bottom = resolveStudioViewportCssLength(box.pins.bottom, virtualViewport);
    }
    if (box.pins.left !== undefined) {
      s.left = resolveStudioViewportCssLength(box.pins.left, virtualViewport);
    }
  }

  if (box.widthMode === "fill") {
    if (parentDisplay === "stack-h") {
      s.flexGrow = 1;
      s.flexShrink = 1;
      s.flexBasis = "0%";
      s.minWidth = 0;
    } else {
      s.width = "100%";
      s.minWidth = 0;
    }
  } else if (box.widthMode === "hug") {
    s.width = "fit-content";
    if (parentDisplay === "stack-h") {
      s.flexGrow = 0;
      s.flexShrink = 0;
      s.flexBasis = "auto";
    }
  } else if (box.widthMode === "viewport") {
    s.width = resolveStudioViewportCssLength(
      box.widthValue || "100vw",
      virtualViewport,
      getDefaultUnitForSizingMode(box.widthMode, "width"),
    );
    if (parentDisplay === "stack-h") {
      s.flexGrow = 0;
      s.flexShrink = 0;
      s.flexBasis = "auto";
    }
  } else {
    s.width = resolveStudioViewportCssLength(
      box.widthValue || "auto",
      virtualViewport,
      getDefaultUnitForSizingMode(box.widthMode, "width"),
    );
    if (parentDisplay === "stack-h") {
      s.flexGrow = 0;
      s.flexShrink = 0;
      s.flexBasis = "auto";
    }
  }

  if (box.heightMode === "fill") {
    if (parentDisplay === "stack-v") {
      if (isRoot && (!box.overflow || box.overflow === "visible")) {
        s.flexGrow = 1;
        s.flexShrink = 0;
        s.flexBasis = "auto";
      } else {
        s.flexGrow = 1;
        s.flexShrink = 1;
        s.flexBasis = "0%";
        s.minHeight = 0;
      }
    } else {
      s.height = "100%";
    }
  } else if (box.heightMode === "hug") {
    s.height = "auto";
  } else if (box.heightMode === "viewport") {
    s.height = resolveStudioViewportCssLength(
      box.heightValue || "100vh",
      virtualViewport,
      getDefaultUnitForSizingMode(box.heightMode, "height"),
    );
    if (parentDisplay === "stack-v") {
      s.flexGrow = 0;
      s.flexShrink = 0;
      s.flexBasis = "auto";
    }
  } else {
    s.height = resolveStudioViewportCssLength(
      box.heightValue || "auto",
      virtualViewport,
      getDefaultUnitForSizingMode(box.heightMode, "height"),
    );
    if (parentDisplay === "stack-v") {
      s.flexGrow = 0;
      s.flexShrink = 0;
      s.flexBasis = "auto";
    }
  }

  if (box.minWidth) s.minWidth = resolveStudioViewportCssLength(box.minWidth, virtualViewport);
  if (box.maxWidth) {
    s.maxWidth = resolveStudioViewportCssLength(box.maxWidth, virtualViewport);
    s.marginInline = "auto";
  }
  if (box.minHeight) s.minHeight = resolveStudioViewportCssLength(box.minHeight, virtualViewport);
  if (box.maxHeight) s.maxHeight = resolveStudioViewportCssLength(box.maxHeight, virtualViewport);
  if (box.aspectRatio) s.aspectRatio = box.aspectRatio;
  if (box.overflow) s.overflow = box.overflow;

  const effZ = box.zIndex ?? stackZ;
  if (effZ > 0) s.zIndex = effZ;

  return s;
}

function containsChildrenSlot(n: StudioNode): boolean {
  if (n.nodeType === "children-slot") return true;
  if (n.nodeType !== "frame") return false;
  return n.children.some(containsChildrenSlot);
}

export function StudioNodeRenderer(props: StudioNodeRendererProps) {
  const {
    node,
    viewport,
    virtualViewport,
    artboardId = "default",
    parentDisplay,
    isRoot = false,
    readOnly = false,
    selectionOnly = false,
    devicePreview = false,
    showInlineSelection = true,
    selectedNodeId,
    selectedNodeIds,
    hoveredNodeId,
    insideUnselectedGroupId = null,
    customComponents,
    motionReplayKey,
    activeLiveBox = null,
    dropTarget = null,
    previewStateValues,
    skipRepeat = false,
    renderChildrenSlot,
    onSelectNode,
    onHoverNode,
    onDoubleClickReadOnlyNode,
    onUpdateNode,
    onOpenOverlay,
    onDragStartNode,
    onDragEndAny,
    onDragOverNode,
    onDropNode,
    onStartFreeDrag,
    onNavigateRoute,
  } = props;
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState(node.label || node.name || "");
  const elRef = useRef<HTMLDivElement | null>(null);
  const previewRuntime = React.useContext(StudioPreviewRuntimeContext);

  const effective = resolveNodeEffectiveLayout(node, viewport);
  if (effective.hidden || node.visibilityRule?.studioHidden) {
    return null;
  }
  const hasPreviewCondition =
    Boolean(node.visibilityRule && node.visibilityRule.mode !== "always");
  if (
    hasPreviewCondition &&
    !evaluateVisibilityRule(node.visibilityRule, previewStateValues, {
      defaultWhenUnset: !devicePreview,
    })
  ) {
    return null;
  }

  if (
    !skipRepeat &&
    devicePreview &&
    !isRoot &&
    node.nodeType !== "children-slot" &&
    node.repeat?.enabled &&
    node.repeat.arrayStateName?.trim() &&
    previewRuntime
  ) {
    const rawList = previewRuntime.getStateValue(
      node.repeat.arrayStateName,
      node.repeat.storeName,
    );
    const items = Array.isArray(rawList) ? rawList : [];
    const itemAlias = node.repeat.itemAlias?.trim() || "item";
    if (items.length === 0) {
      return node.repeat.emptyFallback ? (
        <div className="text-xs text-muted-foreground">{node.repeat.emptyFallback}</div>
      ) : null;
    }
    return (
      <>
        {items.map((itemVal, idx) => {
          const rawKey = (node.repeat?.keyField || "").trim();
          let resolvedKey: string | number = idx;
          if (rawKey && rawKey !== "$index" && rawKey !== `${itemAlias}Idx`) {
            if (rawKey === "$item" || rawKey === itemAlias) {
              resolvedKey =
                itemVal !== null && itemVal !== undefined ? String(itemVal) : idx;
            } else {
              const fieldPath = rawKey.startsWith(`${itemAlias}.`)
                ? rawKey.slice(itemAlias.length + 1)
                : rawKey;
              const fieldVal = readNestedFieldPath(itemVal, fieldPath);
              resolvedKey =
                fieldVal !== null && fieldVal !== undefined ? String(fieldVal) : idx;
            }
          }
          const scopedRuntime: StudioPreviewRuntimeContextValue = {
            ...previewRuntime,
            loopScope: {
              ...(previewRuntime.loopScope || {}),
              [itemAlias]: { item: itemVal, index: idx },
            },
          };
          return (
            <StudioPreviewRuntimeContext.Provider
              key={`${node.id}-repeat-${resolvedKey}-${idx}`}
              value={scopedRuntime}
            >
              <StudioNodeRenderer {...props} skipRepeat />
            </StudioPreviewRuntimeContext.Provider>
          );
        })}
      </>
    );
  }
  const visibilityBadge = formatVisibilityRuleBadge(node.visibilityRule);

  const canSelect = (!readOnly || selectionOnly) && !devicePreview;

  const isSelected =
    canSelect &&
    (selectedNodeIds ? selectedNodeIds.includes(node.id) : selectedNodeId === node.id);
  const containsSelectedDescendant =
    canSelect &&
    !isSelected &&
    Boolean(
      selectedNodeIds && selectedNodeIds.length > 0
        ? selectedNodeIds.some((id) => isDescendantOf(node, id))
        : selectedNodeId && isDescendantOf(node, selectedNodeId),
    );
  const childGroupRedirectId =
    insideUnselectedGroupId ??
    (!readOnly &&
      !devicePreview &&
      !isRoot &&
      node.nodeType === "frame" &&
      node.isGroup &&
      !isSelected &&
      !containsSelectedDescendant
      ? node.id
      : null);
  const isParentOfSelected =
    canSelect &&
    node.nodeType === "frame" &&
    Boolean(selectedNodeId && node.children.some((c) => c.id === selectedNodeId));
  const isHovered = canSelect && hoveredNodeId === node.id && !isSelected;
  const isDropHighlightFrame =
    !readOnly &&
    !devicePreview &&
    node.nodeType === "frame" &&
    dropTarget?.frameId === node.id &&
    dropTarget?.artboardId === artboardId &&
    dropTarget?.highlightFrame;

  const stackZ = resolveStackTierZIndex(node.stackTier, node.zOrder);
  const boxStyle = buildBoxReactStyle(effective.box, parentDisplay, stackZ, virtualViewport, isRoot);
  if (
    node.nodeType === "component" &&
    node.componentType === "sidebar" &&
    effective.box.widthMode !== "fill"
  ) {
    const rawSide = resolvePreviewBinding(
      node,
      "sidebarSide",
      node.propMappings?.sidebarSide || "left",
    ).text;
    if (rawSide === "right") {
      if (effective.box.position === "absolute" || effective.box.position === "fixed") {
        if (
          effective.box.pins?.left === undefined &&
          effective.box.pins?.right === undefined
        ) {
          boxStyle.right = "0px";
        }
      } else {
        boxStyle.marginLeft = "auto";
        if (effective.box.maxWidth) {
          boxStyle.marginRight = 0;
        }
        if (parentDisplay === "stack-v" || !parentDisplay) {
          boxStyle.alignSelf = "flex-end";
        } else if (parentDisplay === "grid") {
          boxStyle.justifySelf = "end";
        }
      }
    }
  }
  const tokenStyle = styleConfigToReactStyle(node.style);
  if (effective.fontSize) {
    tokenStyle.fontSize =
      effective.fontSize === "xs"
        ? "12px"
        : effective.fontSize === "sm"
          ? "14px"
          : effective.fontSize === "base"
            ? "16px"
            : effective.fontSize === "lg"
              ? "18px"
              : effective.fontSize === "xl"
                ? "20px"
                : effective.fontSize === "2xl"
                  ? "24px"
                  : "30px";
  }
  if (effective.textAlign) {
    tokenStyle.textAlign = effective.textAlign as React.CSSProperties["textAlign"];
  }

  const frameStyle: React.CSSProperties = {};
  if (
    effective.frameLayout &&
    hasExplicitFrameLayoutForBreakpoint(node, viewport)
  ) {
    const fl = effective.frameLayout;
    if (fl.display === "grid") {
      frameStyle.display = "grid";
      frameStyle.gridTemplateColumns = `repeat(${fl.gridColumns ?? 2}, minmax(0, 1fr))`;
    } else if (fl.display === "free") {
      frameStyle.position = "relative";
    } else {
      frameStyle.display = "flex";
      frameStyle.flexDirection = fl.display === "stack-h" ? "row" : "column";
      frameStyle.flexWrap = fl.wrap ? "wrap" : "nowrap";
    }
    if (fl.gap !== undefined && fl.display !== "free") frameStyle.gap = `${fl.gap}px`;
    if (fl.display !== "free") {
      frameStyle.alignItems = mapAlignCss(fl.alignItems);
      frameStyle.justifyContent = mapJustifyCss(fl.justifyContent);
    }
    if (fl.padding) {
      frameStyle.padding = `${fl.padding.top}px ${fl.padding.right}px ${fl.padding.bottom}px ${fl.padding.left}px`;
    }
    if (
      node.nodeType === "children-slot" &&
      renderChildrenSlot &&
      effective.box.heightMode === "fill" &&
      effective.box.overflow &&
      effective.box.overflow !== "visible"
    ) {
      frameStyle.minHeight = 0;
    }
  } else if (node.nodeType === "children-slot" && renderChildrenSlot) {
    frameStyle.display = "flex";
    frameStyle.flexDirection = "column";
    if (
      effective.box.heightMode === "fill" &&
      effective.box.overflow &&
      effective.box.overflow !== "visible"
    ) {
      frameStyle.minHeight = 0;
    }
  }

  const hostsActiveChildrenSlot =
    readOnly && Boolean(renderChildrenSlot) && containsChildrenSlot(node);

  const isLiveTarget =
    !readOnly &&
    !devicePreview &&
    activeLiveBox?.nodeId === node.id &&
    activeLiveBox?.artboardId === artboardId;

  const liveOverrideStyle: React.CSSProperties = {};
  if (isLiveTarget && activeLiveBox) {
    if (activeLiveBox.width !== undefined) {
      liveOverrideStyle.width = `${activeLiveBox.width}px`;
      liveOverrideStyle.minWidth = 0;
      liveOverrideStyle.maxWidth = "none";
      if (parentDisplay === "stack-h") {
        liveOverrideStyle.flexGrow = 0;
        liveOverrideStyle.flexShrink = 0;
        liveOverrideStyle.flexBasis = "auto";
      }
    }
    if (activeLiveBox.height !== undefined) {
      liveOverrideStyle.height = `${activeLiveBox.height}px`;
      liveOverrideStyle.minHeight = 0;
      liveOverrideStyle.maxHeight = "none";
      if (parentDisplay === "stack-v") {
        liveOverrideStyle.flexGrow = 0;
        liveOverrideStyle.flexShrink = 0;
        liveOverrideStyle.flexBasis = "auto";
      }
    }
    if (activeLiveBox.left !== undefined) {
      liveOverrideStyle.position = "absolute";
      liveOverrideStyle.left = `${activeLiveBox.left}px`;
      liveOverrideStyle.right = "auto";
    }
    if (activeLiveBox.top !== undefined) {
      liveOverrideStyle.position = "absolute";
      liveOverrideStyle.top = `${activeLiveBox.top}px`;
      liveOverrideStyle.bottom = "auto";
    }
  }

  const isButtonComponent =
    node.nodeType === "component" && node.componentType === "button";
  const combinedStyle: React.CSSProperties = {
    ...(isButtonComponent ? {} : tokenStyle),
    ...boxStyle,
    ...frameStyle,
    ...(isSelected
      ? { zIndex: 9999 }
      : hostsActiveChildrenSlot ||
        (containsSelectedDescendant &&
          (boxStyle.zIndex !== undefined ||
            boxStyle.position === "sticky" ||
            boxStyle.position === "fixed"))
        ? { zIndex: 9998 }
        : {}),
    ...liveOverrideStyle,
  };

  const isFreeformPositioned =
    !readOnly &&
    !devicePreview &&
    !isRoot &&
    !node.locked &&
    !editingText &&
    !isSidebarStudioNode(node) &&
    (effective.box.position === "absolute" || parentDisplay === "free");

  const isHtml5Draggable =
    !readOnly &&
    !devicePreview &&
    !isRoot &&
    !node.locked &&
    !editingText &&
    !isFreeformPositioned;

  const sizePill =
    node.nodeType === "frame"
      ? `${effective.frameLayout?.display === "stack-h" ? "Stack H" : effective.frameLayout?.display === "grid" ? "Grid" : effective.frameLayout?.display === "free" ? "Free" : "Stack V"}`
      : node.nodeType === "children-slot"
        ? "{children}"
        : node.componentType;

  const isSlotFrame =
    node.nodeType === "frame" &&
    (Boolean(node.slotKey) || node.id.includes("-slot-") || node.id.endsWith("-body"));

  const isInlineEditable =
    !readOnly &&
    !devicePreview &&
    ((isSlotFrame && node.nodeType === "frame" && node.children.length === 0) ||
      (node.nodeType === "component" &&
        (node.componentType === "text" ||
          node.componentType === "button" ||
          node.componentType === "badge" ||
          node.componentType === "link" ||
          node.componentType === "toggle" ||
          node.componentType === "sidebar-item" ||
          node.componentType === "popover-trigger" ||
          node.componentType === "popover-title" ||
          node.componentType === "popover-description" ||
          node.componentType === "overlay-title" ||
          node.componentType === "overlay-description" ||
          node.componentType === "card-title" ||
          node.componentType === "card-description" ||
          node.componentType === "tabs-trigger" ||
          node.componentType === "accordion-trigger" ||
          node.componentType === "collapsible-trigger" ||
          node.componentType === "select-value" ||
          node.componentType === "select-label" ||
          node.componentType === "select-item" ||
          node.componentType === "radio-group-item" ||
          node.componentType === "combobox-empty" ||
          node.componentType === "combobox-label" ||
          node.componentType === "combobox-item" ||
          node.componentType === "input-group-button" ||
          node.componentType === "input-group-text" ||
          node.componentType === "item-title" ||
          node.componentType === "item-description" ||
          node.componentType === "alert-title" ||
          node.componentType === "alert-description" ||
          node.componentType === "attachment-title" ||
          node.componentType === "attachment-description")));

  const renderNodeBody = () => {
    if (node.nodeType === "children-slot") {
      if (renderChildrenSlot) {
        return renderChildrenSlot(node);
      }
      if (devicePreview) {
        return null;
      }
      return (
        <div
          data-testid="children-slot-placeholder"
          className="w-full h-full min-h-[260px] p-6 rounded-[inherit] border-2 border-dashed border-indigo-500/45 bg-indigo-500/5 flex flex-col items-center justify-center text-center"
        >
          <LayoutTemplate className="w-7 h-7 text-indigo-400 mb-2" />
          <div className="text-sm font-semibold text-indigo-400">
            Next.js {"{children}"} Slot
          </div>
          <p className="text-xs text-muted-foreground max-w-md mt-1">
            Nested layouts and child route pages render here. Drag this slot anywhere inside your layout frames.
          </p>
          {node.suspenseFallback && (
            <span className="mt-2 text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
              Suspense fallback: {node.suspenseFallback}
            </span>
          )}
        </div>
      );
    }

    // Inline text editing overlay for slot frames / text / button / badge / link / toggle
    if (editingText) {
      return (
        <input
          autoFocus
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onBlur={() => {
            setEditingText(false);
            const bindingsPatch =
              node.nodeType === "component"
                ? {
                  ...(node.componentType === "text" || node.bindings?.text?.kind === "static"
                    ? { text: { kind: "static" as const, value: draftText } }
                    : {}),
                  ...(node.bindings?.label?.kind === "static"
                    ? { label: { kind: "static" as const, value: draftText } }
                    : {}),
                }
                : undefined;
            onUpdateNode(node.id, {
              label: draftText,
              name: draftText || node.name,
              ...(bindingsPatch && Object.keys(bindingsPatch).length > 0
                ? { bindings: { ...(node.nodeType === "component" ? node.bindings : undefined), ...bindingsPatch } }
                : {}),
            });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setEditingText(false);
              const bindingsPatch =
                node.nodeType === "component"
                  ? {
                    ...(node.componentType === "text" || node.bindings?.text?.kind === "static"
                      ? { text: { kind: "static" as const, value: draftText } }
                      : {}),
                    ...(node.bindings?.label?.kind === "static"
                      ? { label: { kind: "static" as const, value: draftText } }
                      : {}),
                  }
                  : undefined;
              onUpdateNode(node.id, {
                label: draftText,
                name: draftText || node.name,
                ...(bindingsPatch && Object.keys(bindingsPatch).length > 0
                  ? { bindings: { ...(node.nodeType === "component" ? node.bindings : undefined), ...bindingsPatch } }
                  : {}),
              });
            } else if (e.key === "Escape") {
              setEditingText(false);
              setDraftText(node.label || node.name || "");
            }
          }}
          onClick={(e) => e.stopPropagation()}
          size={Math.max(draftText.length, 3)}
          className={cn(
            "w-auto max-w-full rounded border border-primary bg-transparent text-foreground text-xs outline-none",
            node.nodeType === "component" &&
            (node.componentType === "tabs-trigger" ||
              node.componentType === "accordion-trigger" ||
              node.componentType === "collapsible-trigger")
              ? "px-1.5 py-0.5"
              : "px-2 py-1",
          )}
        />
      );
    }

    if (node.nodeType === "frame") {
      if (node.children.length === 0) {
        if (isRoot || Boolean(node.sectionId) || readOnly || devicePreview) {
          return null;
        }
        const isSlotFrame = node.id.includes("-slot-") || node.id.endsWith("-body");
        return (
          <div
            className={cn(
              "w-full h-full rounded-lg border border-dashed flex items-center justify-center text-muted-foreground gap-1.5 transition-colors pointer-events-none",
              isSlotFrame ? "min-h-[28px] px-2 py-1 text-[10px]" : "min-h-[72px] text-[11px]",
              isDropHighlightFrame
                ? "border-emerald-500 bg-emerald-500/10 text-emerald-400"
                : "border-border/50 bg-muted/10",
            )}
          >
            {isSlotFrame && (
              <span className="truncate opacity-70">
                Drop into {node.label || node.name}
              </span>
            )}
          </div>
        );
      }

      return node.children.map((child) => (
        <StudioNodeRenderer
          key={child.id}
          node={child}
          viewport={viewport}
          virtualViewport={virtualViewport}
          artboardId={artboardId}
          parentDisplay={effective.frameLayout?.display}
          readOnly={readOnly}
          selectionOnly={selectionOnly}
          devicePreview={devicePreview}
          showInlineSelection={showInlineSelection}
          selectedNodeId={selectedNodeId}
          selectedNodeIds={selectedNodeIds}
          hoveredNodeId={hoveredNodeId}
          insideUnselectedGroupId={childGroupRedirectId}
          customComponents={customComponents}
          motionReplayKey={motionReplayKey}
          activeLiveBox={activeLiveBox}
          dropTarget={dropTarget}
          previewStateValues={previewStateValues}
          renderChildrenSlot={renderChildrenSlot}
          onSelectNode={onSelectNode}
          onHoverNode={onHoverNode}
          onDoubleClickReadOnlyNode={onDoubleClickReadOnlyNode}
          onUpdateNode={onUpdateNode}
          onOpenOverlay={onOpenOverlay}
          onDragStartNode={onDragStartNode}
          onDragEndAny={onDragEndAny}
          onDragOverNode={onDragOverNode}
          onDropNode={onDropNode}
          onStartFreeDrag={onStartFreeDrag}
          onNavigateRoute={onNavigateRoute}
        />
      ));
    }

    if (node.componentType === "link") {
      if (devicePreview) {
        return (
          <a
            href={node.linkTo || "#"}
            onClick={(e) => {
              e.preventDefault();
              if (node.linkTo && onNavigateRoute) {
                onNavigateRoute(node.linkTo);
              }
            }}
            className="inline-flex items-center text-sm font-medium text-primary underline underline-offset-4 cursor-pointer hover:opacity-80 transition-opacity"
          >
            {node.label || node.name || "Link"}
          </a>
        );
      }
      return (
        <span className="inline-flex items-center text-sm font-medium text-primary underline underline-offset-4">
          {node.label || node.name || "Link"}
        </span>
      );
    }

    if (node.componentType === "image") {
      return node.src ? (
        <img
          src={node.src}
          alt={node.alt || node.label || "Image"}
          draggable={false}
          className="w-full h-full object-cover rounded-md pointer-events-none select-none"
        />
      ) : (
        <div className="w-full h-full min-h-[120px] rounded-md border border-dashed border-border bg-muted/30 flex items-center justify-center text-xs text-muted-foreground">
          Image ({node.label || "Placeholder"})
        </div>
      );
    }

    return (
      <StudioBrickRenderer
        binding={toStudioComponentBinding(node)}
        studioNode={node}
        effectiveBoxLayout={effective.box}
        customComponents={customComponents}
        motionReplayKey={motionReplayKey}
        styleAppliedByParent={!isButtonComponent}
        customClassHandledByParent
        inlineStyleOverride={isButtonComponent ? tokenStyle : undefined}
        fillSidebarWidth={
          effective.box.widthMode !== "hug" ||
          Boolean(isLiveTarget && activeLiveBox?.width !== undefined)
        }
        disableSidebarWidthTransition={Boolean(
          isLiveTarget && activeLiveBox?.width !== undefined,
        )}
        readOnly={readOnly}
        devicePreview={devicePreview}
        onNavigateRoute={onNavigateRoute}
        onUpdateNode={onUpdateNode}
        renderSlotFrame={(slotFrame) => (
          <StudioNodeRenderer
            key={slotFrame.id}
            node={slotFrame}
            viewport={viewport}
            virtualViewport={virtualViewport}
            artboardId={artboardId}
            parentDisplay={effective.box.position === "relative" ? "stack-v" : parentDisplay}
            readOnly={readOnly}
            selectionOnly={selectionOnly}
            devicePreview={devicePreview}
            showInlineSelection={showInlineSelection}
            selectedNodeId={selectedNodeId}
            selectedNodeIds={selectedNodeIds}
            hoveredNodeId={hoveredNodeId}
            insideUnselectedGroupId={childGroupRedirectId}
            customComponents={customComponents}
            motionReplayKey={motionReplayKey}
            activeLiveBox={activeLiveBox}
            dropTarget={dropTarget}
            previewStateValues={previewStateValues}
            renderChildrenSlot={renderChildrenSlot}
            onSelectNode={onSelectNode}
            onHoverNode={onHoverNode}
            onDoubleClickReadOnlyNode={onDoubleClickReadOnlyNode}
            onUpdateNode={onUpdateNode}
            onOpenOverlay={onOpenOverlay}
            onDragStartNode={onDragStartNode}
            onDragEndAny={onDragEndAny}
            onDragOverNode={onDragOverNode}
            onDropNode={onDropNode}
            onStartFreeDrag={onStartFreeDrag}
            onNavigateRoute={onNavigateRoute}
          />
        )}
        onOpenOverlay={onOpenOverlay}
      />
    );
  };

  const hasFrameMotion =
    node.nodeType === "frame" &&
    Boolean(node.motionPreset && node.motionPreset.preset !== "none");
  const frameMotionProps = hasFrameMotion
    ? resolveMotionAnimation(node.motionPreset)
    : {};

  const datasetAttrs = React.useMemo(() => {
    if (!node.dataset) return undefined;
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(node.dataset)) {
      const sanitized = k.replace(/[^a-zA-Z0-9_-]/g, "");
      if (sanitized) attrs[`data-${sanitized}`] = v;
    }
    return attrs;
  }, [node.dataset]);

  const hasDelegatedClick =
    (node.nodeType === "frame" && Boolean(node.eventBindings?.click)) ||
    (node.nodeType === "component" &&
      node.componentType === "card" &&
      Boolean(node.eventBindings?.click || node.actionId));

  return (
    <div
      ref={elRef}
      data-artboard-id={artboardId}
      data-node-id={node.id}
      data-brick-id={node.id}
      data-studio-node-type={node.nodeType}
      data-drop-target={isDropHighlightFrame ? "true" : undefined}
      {...datasetAttrs}
      draggable={isHtml5Draggable}
      onDragStart={(e) => {
        if (!isHtml5Draggable) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-studio-node", node.id);
        onDragStartNode?.(node.id);
      }}
      onDragEnd={() => {
        onDragEndAny?.();
      }}
      onDragOver={(e) => {
        if (readOnly || devicePreview) return;
        onDragOverNode?.(e, node, artboardId, elRef.current);
      }}
      onDrop={(e) => {
        if (readOnly || devicePreview) return;
        onDropNode?.(e, node, artboardId, elRef.current);
      }}
      onMouseDown={(e) => {
        if (!isFreeformPositioned || e.button !== 0 || !elRef.current) return;
        onStartFreeDrag?.(e, node, artboardId, elRef.current);
      }}
      onMouseOver={(e) => {
        if ((readOnly && !selectionOnly) || devicePreview) return;
        e.stopPropagation();
        onHoverNode(insideUnselectedGroupId ?? node.id, artboardId);
      }}
      onMouseOut={(e) => {
        if ((readOnly && !selectionOnly) || devicePreview) return;
        e.stopPropagation();
        const targetHoverId = insideUnselectedGroupId ?? node.id;
        if (hoveredNodeId === targetHoverId) onHoverNode(null, artboardId);
      }}
      onClick={(e) => {
        if (devicePreview) {
          if (hasDelegatedClick && previewRuntime) {
            const rawTarget = e.target as HTMLElement | null;
            const clickedEl = rawTarget?.closest?.("[data-node-id]") as HTMLElement | null;
            const targetId = clickedEl?.getAttribute("data-node-id") ?? undefined;
            const targetText =
              clickedEl?.textContent?.trim() ?? rawTarget?.textContent?.trim() ?? undefined;
            const dataset = clickedEl
              ? { ...clickedEl.dataset }
              : rawTarget
                ? { ...rawTarget.dataset }
                : undefined;
            const value = dataset?.value ?? targetText;
            previewRuntime.triggerNodeEvent(
              node as StudioFrameNode | StudioComponentNode,
              "click",
              {
                value,
                extra: {
                  targetId,
                  targetText,
                  dataset,
                  tagName: rawTarget?.tagName?.toLowerCase(),
                  isSelfClick: targetId === node.id,
                },
              },
            );
          }
          if (
            node.linkTo &&
            !(node.nodeType === "component" && node.interactionKind === "overlay") &&
            !(node.nodeType === "component" && node.componentType === "button") &&
            !(node.nodeType === "component" && node.componentType === "link")
          ) {
            e.stopPropagation();
            onNavigateRoute?.(node.linkTo);
          }
          return;
        }
        if (readOnly && !selectionOnly) {
          return;
        }
        e.stopPropagation();
        const targetSelectId =
          insideUnselectedGroupId && !(e.metaKey || e.ctrlKey)
            ? insideUnselectedGroupId
            : node.id;
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          onSelectNode(targetSelectId, { toggle: true });
        } else {
          onSelectNode(targetSelectId);
        }
      }}
      onDoubleClick={(e) => {
        if (devicePreview) return;
        e.stopPropagation();
        if (readOnly) {
          onDoubleClickReadOnlyNode?.();
          return;
        }
        if (isInlineEditable) {
          const initialText =
            node.nodeType === "component"
              ? node.componentType === "text"
                ? resolvePreviewBinding(node, "text", node.label || node.name || "").text
                : resolvePreviewBinding(node, "label", node.label || node.name || "").text
              : node.label || node.name || "";
          setDraftText(initialText);
          setEditingText(true);
        } else if (
          node.nodeType === "component" &&
          node.interactionKind === "overlay"
        ) {
          onOpenOverlay?.(node.id);
        }
      }}
      style={combinedStyle}
      className={cn(
        "group relative transition-shadow",
        node.style?.customClassName,
        !devicePreview && readOnly && !selectionOnly && node.nodeType === "component" && "opacity-90",
        selectionOnly && !devicePreview && "cursor-pointer",
        devicePreview &&
        (hasDelegatedClick ||
          (node.linkTo &&
            !(node.nodeType === "component" && node.interactionKind === "overlay"))) &&
        "cursor-pointer",
        isDropHighlightFrame && "ring-2 ring-emerald-500/80 bg-emerald-500/5",
        showInlineSelection &&
        isParentOfSelected &&
        !isSelected &&
        "outline outline-1 outline-dashed outline-violet-400/60",
        showInlineSelection && isHovered && "ring-1 ring-violet-400/60",
        !isRoot &&
        !readOnly &&
        !devicePreview &&
        !node.locked &&
        (isFreeformPositioned ? "cursor-move" : "cursor-grab active:cursor-grabbing"),
      )}
    >
      {/* Highest-z-index purple selection outline (legacy inline mode for comparison) */}
      {showInlineSelection && isSelected && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-violet-500 z-[9999]"
        />
      )}

      {/* Selection Pill (legacy inline mode for comparison) */}
      {showInlineSelection && isSelected && (
        <div className="absolute -top-5 left-0 z-[10000] flex items-center gap-1 px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-mono shadow-sm pointer-events-none whitespace-nowrap">
          <span>
            {node.label || node.name} · {sizePill} ({effective.box.widthMode === "hug" ? "Fit" : effective.box.widthMode === "viewport" ? effective.box.widthValue || "100vw" : effective.box.widthMode}×{effective.box.heightMode === "hug" ? "Fit" : effective.box.heightMode === "viewport" ? effective.box.heightValue || "100vh" : effective.box.heightMode})
          </span>
          {visibilityBadge && (
            <span className="px-1 rounded bg-sky-400/25 text-sky-100">
              {visibilityBadge}
            </span>
          )}
          {node.locked && <Lock className="w-2.5 h-2.5" />}
        </div>
      )}

      {/* Conditional Rendering & Repeat Badges (visible on design stage when hovered/selected and not in device preview) */}
      {!devicePreview &&
        !readOnly &&
        (visibilityBadge || (node.repeat?.enabled && node.repeat.arrayStateName)) &&
        (isSelected || isHovered) &&
        !showInlineSelection && (
          <div className="absolute -top-4 left-1 z-[10000] flex items-center gap-1 pointer-events-none whitespace-nowrap">
            {visibilityBadge && (
              <span className="px-1.5 py-0.2 rounded bg-sky-600/90 text-white text-[9px] font-mono shadow-xs">
                {visibilityBadge}
              </span>
            )}
            {node.repeat?.enabled && node.repeat.arrayStateName && (
              <span className="px-1.5 py-0.2 rounded bg-emerald-600/90 text-white text-[9px] font-mono shadow-xs">
                .map({node.repeat.arrayStateName})
              </span>
            )}
          </div>
        )}

      {/* Interaction Lightning Pill (legacy inline mode; overlay mode renders it on the selection box) */}
      {!readOnly &&
        showInlineSelection &&
        isSelected &&
        !isRoot &&
        (node.nodeType === "component" || Boolean(node.linkTo)) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (node.nodeType === "component" && node.interactionKind === "overlay") {
                onOpenOverlay?.(node.id);
              }
            }}
            title="Interaction / Link / Motion"
            className="absolute -top-2.5 right-2 z-[10000] w-5 h-5 rounded-full bg-background border border-violet-500 text-violet-400 shadow flex items-center justify-center hover:bg-violet-600 hover:text-white transition-colors cursor-pointer"
          >
            <Zap className="w-2.5 h-2.5" />
          </button>
        )}

      {hasFrameMotion ? (
        <motion.div
          key={`${node.id}-${motionReplayKey}`}
          {...frameMotionProps}
          className="contents"
        >
          {renderNodeBody()}
        </motion.div>
      ) : (
        renderNodeBody()
      )}
    </div>
  );
}
