import {
  normalizeCssLength,
  type ComponentBindingType,
  type StudioBoxLayout,
  type StudioBreakpoint,
  type StudioFrameDisplay,
  type StudioNode,
  type StudioNodeLayoutPatch,
} from "@workspace/canvas";

export type StudioResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const STUDIO_RESIZE_CURSOR_MAP: Record<StudioResizeDirection, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
};

export type ActiveStudioDrag =
  | {
      kind: "new-brick";
      componentType: ComponentBindingType;
      customComponentId?: string;
    }
  | {
      kind: "existing-node";
      nodeId: string;
    };

export interface StudioDropIndicatorLine {
  x: number;
  y: number;
  width: number;
  height: number;
  orientation: "horizontal" | "vertical";
}

export interface StudioDropTarget {
  frameId: string;
  index: number;
  artboardId: string;
  highlightFrame: boolean;
  frameRect?: { x: number; y: number; width: number; height: number } | null;
  indicatorLine?: StudioDropIndicatorLine | null;
  /** Offset relative to frame's unscaled top-left when dropping into a "free" frame */
  freePosition?: { left: number; top: number };
}

export interface ActiveLiveBoxOverride {
  nodeId: string;
  artboardId: string;
  mode: "resize" | "move";
  width?: number;
  height?: number;
  left?: number;
  top?: number;
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function resolveBreakpointFromArtboardId(
  artboardId: string | undefined,
  fallback: StudioBreakpoint,
): StudioBreakpoint {
  if (!artboardId) return fallback;
  if (artboardId.endsWith("-desktop")) return "desktop";
  if (artboardId.endsWith("-tablet")) return "tablet";
  if (artboardId.endsWith("-mobile")) return "mobile";
  return fallback;
}

export function buildViewportLayoutPatch(
  node: StudioNode,
  breakpoint: StudioBreakpoint,
  patch: StudioNodeLayoutPatch,
): Partial<StudioNode> {
  if (breakpoint === "desktop") {
    const nextLayout: StudioBoxLayout = {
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
    return { layout: nextLayout };
  }

  return {
    responsive: {
      ...node.responsive,
      [breakpoint]: {
        ...(node.responsive?.[breakpoint] || {}),
        ...patch,
      },
    },
  };
}

export function parsePixelNumber(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)(?:px)?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

export function measureElementUnscaledMetrics(
  el: HTMLElement,
  fallbackScale: number = 1,
): {
  rect: DOMRect;
  scaleX: number;
  scaleY: number;
  width: number;
  height: number;
} {
  const rect = el.getBoundingClientRect();
  const offsetW = el.offsetWidth;
  const offsetH = el.offsetHeight;
  const scaleX =
    offsetW > 0 && rect.width > 0 ? rect.width / offsetW : fallbackScale || 1;
  const scaleY =
    offsetH > 0 && rect.height > 0 ? rect.height / offsetH : fallbackScale || 1;

  return {
    rect,
    scaleX,
    scaleY,
    width: offsetW > 0 ? offsetW : rect.width,
    height: offsetH > 0 ? offsetH : rect.height,
  };
}

/**
 * Checks whether a pointer over a nested frame's outer edge should escape
 * to its parent container (before/after the nested frame) instead of dropping inside.
 */
export function resolveEdgeEscapeSide(params: {
  clientX: number;
  clientY: number;
  frameRect: RectBox;
  parentDisplay: StudioFrameDisplay;
}): "before" | "after" | null {
  const { clientX, clientY, frameRect, parentDisplay } = params;
  if (parentDisplay === "free") return null;
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;

  if (parentDisplay === "stack-h" || parentDisplay === "grid") {
    const threshold = Math.min(12, Math.max(4, frameRect.width * 0.16));
    if (clientX - frameRect.left <= threshold) return "before";
    if (frameRect.right - clientX <= threshold) return "after";
    return null;
  }

  const threshold = Math.min(12, Math.max(4, frameRect.height * 0.16));
  if (clientY - frameRect.top <= threshold) return "before";
  if (frameRect.bottom - clientY <= threshold) return "after";
  return null;
}

/**
 * Computes the insertion index (0..childRects.length) inside a flex/grid container
 * based on pointer coordinates and child bounding boxes.
 */
export function computeInsertionIndexInFrame(params: {
  clientX: number;
  clientY: number;
  display: StudioFrameDisplay;
  wrap?: boolean;
  childRects: RectBox[];
}): number {
  const { clientX, clientY, display, wrap = false, childRects } = params;
  if (childRects.length === 0 || display === "free") {
    return childRects.length;
  }

  if (display === "stack-v") {
    for (let i = 0; i < childRects.length; i++) {
      const r = childRects[i]!;
      if (clientY < r.top + r.height / 2) {
        return i;
      }
    }
    return childRects.length;
  }

  if (display === "stack-h" && !wrap) {
    for (let i = 0; i < childRects.length; i++) {
      const r = childRects[i]!;
      if (clientX < r.left + r.width / 2) {
        return i;
      }
    }
    return childRects.length;
  }

  // 2D flow (grid or wrapped stack-h): locate row band first, then horizontal slot
  const rowTolerance = 6;
  const rows: Array<{ indices: number[]; top: number; bottom: number; centerY: number }> = [];
  for (let i = 0; i < childRects.length; i++) {
    const r = childRects[i]!;
    const lastRow = rows[rows.length - 1];
    if (
      lastRow &&
      Math.max(lastRow.top, r.top) <= Math.min(lastRow.bottom, r.bottom) + rowTolerance
    ) {
      lastRow.indices.push(i);
      lastRow.top = Math.min(lastRow.top, r.top);
      lastRow.bottom = Math.max(lastRow.bottom, r.bottom);
      lastRow.centerY = (lastRow.top + lastRow.bottom) / 2;
    } else {
      rows.push({
        indices: [i],
        top: r.top,
        bottom: r.bottom,
        centerY: (r.top + r.bottom) / 2,
      });
    }
  }

  if (rows.length === 0) return 0;
  if (clientY < rows[0]!.top - rowTolerance) return 0;
  if (clientY > rows[rows.length - 1]!.bottom + rowTolerance) {
    return childRects.length;
  }

  let targetRow = rows[0]!;
  let bestDist = Infinity;
  for (const row of rows) {
    if (clientY >= row.top - rowTolerance && clientY <= row.bottom + rowTolerance) {
      targetRow = row;
      bestDist = 0;
      break;
    }
    const dist = Math.abs(clientY - row.centerY);
    if (dist < bestDist) {
      bestDist = dist;
      targetRow = row;
    }
  }

  for (const idx of targetRow.indices) {
    const r = childRects[idx]!;
    if (clientX < r.left + r.width / 2) {
      return idx;
    }
  }

  const lastIdxInRow = targetRow.indices[targetRow.indices.length - 1]!;
  return lastIdxInRow + 1;
}

/**
 * Computes the viewport-relative screen coordinates for a zero-layout-shift
 * insertion indicator line inside a container frame.
 */
export function computeDropIndicatorLine(params: {
  frameRect: RectBox;
  viewportRect: { left: number; top: number };
  childRects: RectBox[];
  index: number;
  display: StudioFrameDisplay;
}): StudioDropIndicatorLine | null {
  const { frameRect, viewportRect, childRects, index, display } = params;
  if (display === "free" || childRects.length === 0) return null;

  const clampedIdx = Math.max(0, Math.min(childRects.length, index));
  const isHorizontalFlow = display === "stack-h" || display === "grid";

  if (!isHorizontalFlow) {
    let lineY: number;
    let lineLeft = frameRect.left + 8;
    let lineWidth = Math.max(24, frameRect.width - 16);

    if (clampedIdx === 0) {
      const first = childRects[0]!;
      lineY = Math.max(frameRect.top + 2, first.top - 4);
      lineLeft = first.left;
      lineWidth = Math.max(24, first.width);
    } else if (clampedIdx >= childRects.length) {
      const last = childRects[childRects.length - 1]!;
      lineY = Math.min(frameRect.bottom - 2, last.bottom + 4);
      lineLeft = last.left;
      lineWidth = Math.max(24, last.width);
    } else {
      const prev = childRects[clampedIdx - 1]!;
      const next = childRects[clampedIdx]!;
      lineY = (prev.bottom + next.top) / 2;
      lineLeft = Math.min(prev.left, next.left);
      lineWidth = Math.max(24, Math.max(prev.right, next.right) - lineLeft);
    }

    return {
      x: lineLeft - viewportRect.left,
      y: lineY - viewportRect.top - 1.5,
      width: lineWidth,
      height: 3,
      orientation: "horizontal",
    };
  }

  let lineX: number;
  let lineTop: number;
  let lineHeight: number;

  if (clampedIdx === 0) {
    const first = childRects[0]!;
    lineX = Math.max(frameRect.left + 2, first.left - 4);
    lineTop = first.top;
    lineHeight = Math.max(20, first.height);
  } else if (clampedIdx >= childRects.length) {
    const last = childRects[childRects.length - 1]!;
    lineX = Math.min(frameRect.right - 2, last.right + 4);
    lineTop = last.top;
    lineHeight = Math.max(20, last.height);
  } else {
    const prev = childRects[clampedIdx - 1]!;
    const next = childRects[clampedIdx]!;
    const sameRow =
      Math.max(prev.top, next.top) <= Math.min(prev.bottom, next.bottom) + 6;
    if (sameRow) {
      lineX = (prev.right + next.left) / 2;
      lineTop = Math.min(prev.top, next.top);
      lineHeight = Math.max(20, Math.max(prev.bottom, next.bottom) - lineTop);
    } else {
      lineX = Math.max(frameRect.left + 2, next.left - 4);
      lineTop = next.top;
      lineHeight = Math.max(20, next.height);
    }
  }

  return {
    x: lineX - viewportRect.left - 1.5,
    y: lineTop - viewportRect.top,
    width: 3,
    height: lineHeight,
    orientation: "vertical",
  };
}

export interface StudioVirtualViewport {
  width: number;
  height: number;
}

const VIEWPORT_UNIT_RE = /(-?\d*\.?\d+)\s*(dvh|svh|lvh|vh|dvw|svw|lvw|vw|vmin|vmax)\b/gi;

/**
 * Resolves viewport-relative CSS units (vh, dvh, svh, lvh, vw, dvw, svw, lvw, vmin, vmax)
 * against the active Studio artboard's virtual viewport dimensions so 100vh/100vw and
 * calc(100vh - 64px) preview accurately inside the Stage instead of using the IDE window size.
 */
export function resolveStudioViewportCssLength(
  value: string | undefined,
  viewportSize?: StudioVirtualViewport,
  defaultUnit: string = "px",
): string | undefined {
  const normalized = normalizeCssLength(value, defaultUnit);
  if (!normalized || !viewportSize) return normalized;
  if (!VIEWPORT_UNIT_RE.test(normalized)) return normalized;
  VIEWPORT_UNIT_RE.lastIndex = 0;

  return normalized.replace(VIEWPORT_UNIT_RE, (_match, rawNum: string, rawUnit: string) => {
    const num = Number(rawNum);
    if (!Number.isFinite(num)) return _match;
    const unit = rawUnit.toLowerCase();
    let basis = viewportSize.height;
    if (unit === "vw" || unit === "dvw" || unit === "svw" || unit === "lvw") {
      basis = viewportSize.width;
    } else if (unit === "vmin") {
      basis = Math.min(viewportSize.width, viewportSize.height);
    } else if (unit === "vmax") {
      basis = Math.max(viewportSize.width, viewportSize.height);
    }
    const px = Math.round(((num / 100) * basis) * 100) / 100;
    return `${px}px`;
  });
}
