"use client";

import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ComponentBindingType,
  CustomStudioComponent,
  SectionComponentBinding,
  StudioBoxLayout,
  StudioBreakpoint,
  StudioComponentNode,
  StudioFrameDisplay,
  StudioNode,
  isDescendantOf,
  resolveNodeEffectiveLayout,
  resolveStackTierZIndex,
} from "@workspace/canvas";
import { LayoutTemplate, Lock, Plus, Zap } from "lucide-react";
import { cn } from "@workspace/ui/lib/utils";
import { StudioBrickRenderer, resolveMotionAnimation, styleConfigToReactStyle } from "./StudioBrickRenderer";

export interface StudioNodeRendererProps {
  node: StudioNode;
  viewport: StudioBreakpoint;
  artboardId?: string;
  parentDisplay?: StudioFrameDisplay;
  isRoot?: boolean;
  readOnly?: boolean;
  devicePreview?: boolean;
  showInlineSelection?: boolean;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  customComponents: CustomStudioComponent[];
  motionReplayKey: number;
  renderChildrenSlot?: (slotNode: StudioNode) => React.ReactNode;
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null, artboardId?: string) => void;
  onDoubleClickReadOnlyNode?: () => void;
  onUpdateNode: (nodeId: string, patch: Partial<StudioNode>) => void;
  onInsertIntoFrame: (
    frameId: string,
    componentType: ComponentBindingType,
    index?: number,
    customComponentId?: string,
  ) => void;
  onMoveNode: (nodeId: string, targetFrameId: string, targetIndex?: number) => void;
  onOpenOverlay?: (nodeId: string) => void;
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
): React.CSSProperties {
  const s: React.CSSProperties = {
    position: box.position || "relative",
  };
  if (
    box.pins &&
    (box.position === "absolute" || box.position === "sticky" || box.position === "fixed")
  ) {
    if (box.pins.top !== undefined) s.top = box.pins.top;
    if (box.pins.right !== undefined) s.right = box.pins.right;
    if (box.pins.bottom !== undefined) s.bottom = box.pins.bottom;
    if (box.pins.left !== undefined) s.left = box.pins.left;
  }

  if (box.widthMode === "fill") {
    if (parentDisplay === "stack-h") {
      s.flex = "1 1 0%";
      s.minWidth = 0;
    } else {
      s.width = "100%";
      s.minWidth = 0;
    }
  } else if (box.widthMode === "hug") {
    s.width = "fit-content";
    if (parentDisplay === "stack-h") s.flexShrink = 0;
  } else {
    s.width = box.widthValue || "auto";
    if (parentDisplay === "stack-h") s.flexShrink = 0;
  }

  if (box.heightMode === "fill") {
    if (parentDisplay === "stack-v") {
      s.flex = "1 1 0%";
      s.minHeight = 0;
    } else {
      s.height = "100%";
    }
  } else if (box.heightMode === "hug") {
    s.height = "auto";
  } else {
    s.height = box.heightValue || "auto";
  }

  if (box.minWidth) s.minWidth = box.minWidth;
  if (box.maxWidth) {
    s.maxWidth = box.maxWidth;
    s.marginInline = "auto";
  }
  if (box.minHeight) s.minHeight = box.minHeight;
  if (box.maxHeight) s.maxHeight = box.maxHeight;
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

export function StudioNodeRenderer({
  node,
  viewport,
  artboardId = "default",
  parentDisplay,
  isRoot = false,
  readOnly = false,
  devicePreview = false,
  showInlineSelection = true,
  selectedNodeId,
  hoveredNodeId,
  customComponents,
  motionReplayKey,
  renderChildrenSlot,
  onSelectNode,
  onHoverNode,
  onDoubleClickReadOnlyNode,
  onUpdateNode,
  onInsertIntoFrame,
  onMoveNode,
  onOpenOverlay,
}: StudioNodeRendererProps) {
  const [dropBeforeIndex, setDropBeforeIndex] = useState<number | null>(null);
  const [isDropInside, setIsDropInside] = useState(false);
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState(node.label || node.name || "");
  const [liveResizeBox, setLiveResizeBox] = useState<{
    width?: number;
    height?: number;
  } | null>(null);
  const elRef = useRef<HTMLDivElement | null>(null);

  const effective = resolveNodeEffectiveLayout(node, viewport);
  if (effective.hidden || node.visibilityRule?.studioHidden) {
    return null;
  }

  const isSelected = !readOnly && !devicePreview && selectedNodeId === node.id;
  const containsSelectedDescendant =
    !readOnly &&
    !devicePreview &&
    !isSelected &&
    Boolean(selectedNodeId && isDescendantOf(node, selectedNodeId));
  const isParentOfSelected =
    !readOnly &&
    !devicePreview &&
    node.nodeType === "frame" &&
    Boolean(selectedNodeId && node.children.some((c) => c.id === selectedNodeId));
  const isHovered = !readOnly && !devicePreview && hoveredNodeId === node.id && !isSelected;
  const stackZ = resolveStackTierZIndex(node.stackTier, node.zOrder);
  const boxStyle = buildBoxReactStyle(effective.box, parentDisplay, stackZ);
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
  if (node.nodeType === "frame" && effective.frameLayout) {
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
  }

  const hostsActiveChildrenSlot =
    readOnly && Boolean(renderChildrenSlot) && containsChildrenSlot(node);

  const combinedStyle: React.CSSProperties = {
    ...tokenStyle,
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
    ...(liveResizeBox?.width !== undefined ? { width: `${liveResizeBox.width}px`, flex: "none" } : {}),
    ...(liveResizeBox?.height !== undefined ? { height: `${liveResizeBox.height}px`, flex: "none" } : {}),
  };

  const handleStartDirectResize = (
    e: React.MouseEvent,
    axis: "x" | "y" | "xy",
  ) => {
    if (readOnly || devicePreview || node.locked || !elRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = elRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect.width;
    const startH = rect.height;
    let nextW: number | undefined;
    let nextH: number | undefined;

    const prevCursor = document.body.style.cursor;
    document.body.style.cursor =
      axis === "x" ? "ew-resize" : axis === "y" ? "ns-resize" : "nwse-resize";

    const onMove = (mv: MouseEvent) => {
      if (axis === "x" || axis === "xy") {
        nextW = Math.max(32, Math.round(startW + (mv.clientX - startX)));
      }
      if (axis === "y" || axis === "xy") {
        nextH = Math.max(24, Math.round(startH + (mv.clientY - startY)));
      }
      setLiveResizeBox({ width: nextW, height: nextH });
    };

    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("keydown", onKey, true);
      document.body.style.cursor = prevCursor;
      setLiveResizeBox(null);
    };

    const onUp = () => {
      const committedW = nextW;
      const committedH = nextH;
      cleanup();
      const layoutPatch: Partial<StudioBoxLayout> = {};
      if (committedW !== undefined) {
        layoutPatch.widthMode = "fixed";
        layoutPatch.widthValue = `${committedW}px`;
      }
      if (committedH !== undefined) {
        layoutPatch.heightMode = "fixed";
        layoutPatch.heightValue = `${committedH}px`;
      }
      if (Object.keys(layoutPatch).length > 0) {
        if (viewport === "desktop") {
          onUpdateNode(node.id, {
            layout: { ...node.layout, ...layoutPatch },
          });
        } else {
          onUpdateNode(node.id, {
            responsive: {
              ...node.responsive,
              [viewport]: {
                ...(node.responsive?.[viewport] || {}),
                ...layoutPatch,
              },
            },
          });
        }
      }
    };

    const onKey = (ke: KeyboardEvent) => {
      if (ke.key === "Escape") {
        ke.preventDefault();
        cleanup();
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("keydown", onKey, true);
  };

  const handleFrameDrop = (e: React.DragEvent, explicitIdx?: number) => {
    if (readOnly || devicePreview || node.nodeType !== "frame") return;
    e.preventDefault();
    e.stopPropagation();
    setIsDropInside(false);
    setDropBeforeIndex(null);

    const insertStr = e.dataTransfer.getData("application/x-lego-brick");
    if (insertStr) {
      try {
        const parsed = JSON.parse(insertStr) as {
          componentType: ComponentBindingType;
          customComponentId?: string;
        };
        onInsertIntoFrame(
          node.id,
          parsed.componentType,
          explicitIdx,
          parsed.customComponentId,
        );
        return;
      } catch {
        // ignore invalid payload
      }
    }

    const moveNodeId = e.dataTransfer.getData("application/x-studio-node");
    if (moveNodeId && moveNodeId !== node.id) {
      onMoveNode(moveNodeId, node.id, explicitIdx);
    }
  };

  const sizePill =
    node.nodeType === "frame"
      ? `${effective.frameLayout?.display === "stack-h" ? "Stack H" : effective.frameLayout?.display === "grid" ? "Grid" : "Stack V"}`
      : node.nodeType === "children-slot"
        ? "{children}"
        : node.componentType;

  const isInlineEditable =
    !readOnly &&
    !devicePreview &&
    node.nodeType === "component" &&
    (node.componentType === "text" ||
      node.componentType === "button" ||
      node.componentType === "badge" ||
      node.componentType === "link");

  const renderNodeBody = () => {
    if (node.nodeType === "children-slot") {
      if (renderChildrenSlot) {
        return renderChildrenSlot(node);
      }
      return (
        <div
          data-testid="children-slot-placeholder"
          className="w-full h-full min-h-[260px] p-6 rounded-xl border-2 border-dashed border-indigo-500/45 bg-indigo-500/5 flex flex-col items-center justify-center text-center"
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

    if (node.nodeType === "frame") {
      const isHorizontal = effective.frameLayout?.display === "stack-h";
      if (node.children.length === 0) {
        return (
          <div
            className={cn(
              "w-full min-h-[72px] rounded-lg border border-dashed flex items-center justify-center text-[11px] text-muted-foreground gap-1.5 transition-colors",
              isDropInside
                ? "border-primary bg-primary/10 text-primary"
                : "border-border/50 bg-muted/10",
            )}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Drop component or Stack into {node.label || node.name}</span>
          </div>
        );
      }

      return node.children.map((child, idx) => (
        <React.Fragment key={child.id}>
          {!readOnly && !devicePreview && dropBeforeIndex === idx && (
            <div
              className={cn(
                "bg-primary rounded-full shrink-0 pointer-events-none",
                isHorizontal ? "w-0.5 self-stretch min-h-[24px]" : "h-0.5 w-full",
              )}
            />
          )}
          <div
            className="contents"
            onDragOver={(e) => {
              if (readOnly || devicePreview) return;
              if (
                !e.dataTransfer.types.includes("application/x-lego-brick") &&
                !e.dataTransfer.types.includes("application/x-studio-node")
              ) {
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.firstElementChild?.getBoundingClientRect();
              if (rect) {
                const after = isHorizontal
                  ? e.clientX > rect.left + rect.width / 2
                  : e.clientY > rect.top + rect.height / 2;
                setDropBeforeIndex(after ? idx + 1 : idx);
              } else {
                setDropBeforeIndex(idx);
              }
            }}
            onDrop={(e) => handleFrameDrop(e, dropBeforeIndex ?? idx)}
          >
            <StudioNodeRenderer
              node={child}
              viewport={viewport}
              artboardId={artboardId}
              parentDisplay={effective.frameLayout?.display}
              readOnly={readOnly}
              devicePreview={devicePreview}
              showInlineSelection={showInlineSelection}
              selectedNodeId={selectedNodeId}
              hoveredNodeId={hoveredNodeId}
              customComponents={customComponents}
              motionReplayKey={motionReplayKey}
              renderChildrenSlot={renderChildrenSlot}
              onSelectNode={onSelectNode}
              onHoverNode={onHoverNode}
              onDoubleClickReadOnlyNode={onDoubleClickReadOnlyNode}
              onUpdateNode={onUpdateNode}
              onInsertIntoFrame={onInsertIntoFrame}
              onMoveNode={onMoveNode}
              onOpenOverlay={onOpenOverlay}
            />
          </div>
        </React.Fragment>
      ));
    }

    // Inline text editing overlay for text / button / badge / link
    if (editingText) {
      return (
        <input
          autoFocus
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onBlur={() => {
            setEditingText(false);
            onUpdateNode(node.id, { label: draftText, name: draftText || node.name });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setEditingText(false);
              onUpdateNode(node.id, { label: draftText, name: draftText || node.name });
            } else if (e.key === "Escape") {
              setEditingText(false);
              setDraftText(node.label || node.name || "");
            }
          }}
          onClick={(e) => e.stopPropagation()}
          className="w-full px-2 py-1 rounded border border-primary bg-background text-foreground text-xs outline-none"
        />
      );
    }

    if (node.componentType === "link") {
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
          className="w-full h-full object-cover rounded-md"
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
        customComponents={customComponents}
        motionReplayKey={motionReplayKey}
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

  return (
    <div
      ref={elRef}
      data-artboard-id={artboardId}
      data-node-id={node.id}
      data-brick-id={node.id}
      data-studio-node-type={node.nodeType}
      draggable={!readOnly && !devicePreview && !isRoot && !node.locked && !editingText}
      onDragStart={(e) => {
        if (readOnly || devicePreview || isRoot || node.locked) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        e.dataTransfer.setData("application/x-studio-node", node.id);
      }}
      onDragOver={(e) => {
        if (readOnly || devicePreview || node.nodeType !== "frame") return;
        if (
          !e.dataTransfer.types.includes("application/x-lego-brick") &&
          !e.dataTransfer.types.includes("application/x-studio-node")
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setIsDropInside(true);
      }}
      onDragLeave={(e) => {
        if (node.nodeType === "frame" && !e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDropInside(false);
          setDropBeforeIndex(null);
        }
      }}
      onDrop={(e) => handleFrameDrop(e)}
      onMouseOver={(e) => {
        if (readOnly) return;
        e.stopPropagation();
        onHoverNode(node.id, artboardId);
      }}
      onMouseOut={(e) => {
        if (readOnly) return;
        e.stopPropagation();
        if (hoveredNodeId === node.id) onHoverNode(null, artboardId);
      }}
      onClick={(e) => {
        if (readOnly) {
          return;
        }
        e.stopPropagation();
        onSelectNode(node.id);
      }}
      onDoubleClick={(e) => {
        if (readOnly) {
          e.stopPropagation();
          onDoubleClickReadOnlyNode?.();
          return;
        }
        if (isInlineEditable) {
          e.stopPropagation();
          setDraftText(node.label || node.name || "");
          setEditingText(true);
        } else if (
          node.nodeType === "component" &&
          node.interactionKind === "overlay"
        ) {
          e.stopPropagation();
          onOpenOverlay?.(node.id);
        }
      }}
      style={combinedStyle}
      className={cn(
        "group relative transition-shadow",
        readOnly && node.nodeType === "component" && "opacity-90",
        isDropInside && "ring-2 ring-emerald-500/80 bg-emerald-500/5",
        showInlineSelection &&
          isParentOfSelected &&
          !isSelected &&
          "outline outline-1 outline-dashed outline-violet-400/60",
        showInlineSelection && isHovered && "ring-1 ring-violet-400/60",
        !isRoot && !readOnly && !devicePreview && !node.locked && "cursor-pointer",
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
            {node.label || node.name} · {sizePill} ({effective.box.widthMode === "hug" ? "Fit" : effective.box.widthMode}×{effective.box.heightMode === "hug" ? "Fit" : effective.box.heightMode})
          </span>
          {node.locked && <Lock className="w-2.5 h-2.5" />}
        </div>
      )}

      {/* Interaction Lightning Pill */}
      {isSelected &&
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
            className="absolute top-1/2 -right-3 -translate-y-1/2 z-[10000] w-5 h-5 rounded-full bg-background border border-violet-500 text-violet-400 shadow flex items-center justify-center hover:bg-violet-600 hover:text-white transition-colors cursor-pointer"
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

      {/* Trailing insertion line inside Frame */}
      {!readOnly &&
        !devicePreview &&
        node.nodeType === "frame" &&
        dropBeforeIndex !== null &&
        dropBeforeIndex >= node.children.length && (
          <div
            className={cn(
              "bg-primary rounded-full shrink-0 pointer-events-none",
              effective.frameLayout?.display === "stack-h"
                ? "w-0.5 self-stretch min-h-[24px]"
                : "h-0.5 w-full",
            )}
          />
        )}

      {/* Direct Width/Height/Corner Resize Handles on Selected Non-Root Node */}
      {isSelected && !isRoot && !node.locked && (
        <>
          <div
            data-resize-handle="e"
            onMouseDown={(e) => handleStartDirectResize(e, "x")}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onUpdateNode(node.id, {
                layout: { ...node.layout, widthMode: "fill", widthValue: undefined },
              });
            }}
            title="Drag to resize width · Double-click to Fill"
            className="absolute top-1/2 -left-1 -translate-y-1/2 w-1 h-4 rounded-full bg-violet-500 shadow cursor-ew-resize z-[10000]"
          />
          <div
            data-resize-handle="s"
            onMouseDown={(e) => handleStartDirectResize(e, "y")}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onUpdateNode(node.id, {
                layout: { ...node.layout, heightMode: "hug", heightValue: undefined },
              });
            }}
            title="Drag to resize height · Double-click to Fit"
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-1 w-4 rounded-full bg-violet-500 shadow cursor-ns-resize z-[10000]"
          />
          <div
            data-resize-handle="se"
            onMouseDown={(e) => handleStartDirectResize(e, "xy")}
            title="Drag corner to set Fixed W×H"
            className="absolute -bottom-1.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-white border-2 border-violet-500 shadow cursor-nwse-resize z-[10000]"
          />
        </>
      )}
    </div>
  );
}
