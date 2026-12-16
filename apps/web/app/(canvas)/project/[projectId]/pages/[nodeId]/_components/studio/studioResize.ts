import {
  GridPlacement,
  SectionComponentBinding,
  canPlaceAt,
  clampGridPlacement,
} from "@workspace/canvas";

export type ResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const RESIZE_CURSOR_MAP: Record<ResizeDirection, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
};

export interface ResizeGridMetrics {
  columns: number;
  rowUnitPx: number;
  gapPx: number;
  paddingX: number;
  paddingY: number;
  boardWidth: number;
  allowOverlap: boolean;
}

export interface ResizeStartRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ResizePreviewCalculation {
  snappedGrid: GridPlacement;
  valid: boolean;
  liveLeft: number;
  liveTop: number;
  liveWidth: number;
  liveHeight: number;
}

export function areGridsEqual(a: GridPlacement, b: GridPlacement): boolean {
  return (
    a.colStart === b.colStart &&
    a.colSpan === b.colSpan &&
    a.rowStart === b.rowStart &&
    a.rowSpan === b.rowSpan
  );
}

/**
 * Computes both the continuous pixel box for live component resizing and the
 * snapped Lego Grid placement + collision validity for a given pointer delta.
 */
export function computeResizePreview(params: {
  direction: ResizeDirection;
  startGrid: GridPlacement;
  startRect: ResizeStartRect;
  dx: number;
  dy: number;
  metrics: ResizeGridMetrics;
  bindings: SectionComponentBinding[];
  bindingId: string;
}): ResizePreviewCalculation {
  const { direction, startGrid, startRect, dx, dy, metrics, bindings, bindingId } = params;

  const innerWidth = Math.max(1, metrics.boardWidth - metrics.paddingX * 2);
  const colWidth = Math.max(
    1,
    (innerWidth - metrics.gapPx * (metrics.columns - 1)) / metrics.columns,
  );
  const colStep = colWidth + metrics.gapPx;
  const rowStep = metrics.rowUnitPx + metrics.gapPx;

  const minWidthPx = Math.min(Math.max(24, colWidth * 0.7), Math.max(1, startRect.width));
  const minHeightPx = Math.min(Math.max(24, metrics.rowUnitPx * 0.7), Math.max(1, startRect.height));
  const minBoardLeft = metrics.paddingX;
  const maxBoardRight = metrics.paddingX + innerWidth;
  const minBoardTop = metrics.paddingY;

  const hasLeft = direction.includes("w");
  const hasRight = direction.includes("e");
  const hasTop = direction.includes("n");
  const hasBottom = direction.includes("s");

  const startColEnd = startGrid.colStart + startGrid.colSpan - 1;
  let colStart = startGrid.colStart;
  let colSpan = startGrid.colSpan;
  let liveLeft = startRect.left;
  let liveWidth = startRect.width;

  if (hasRight) {
    const deltaCols = Math.round(dx / colStep);
    const maxSpan = Math.max(1, metrics.columns - startGrid.colStart + 1);
    colSpan = Math.max(1, Math.min(maxSpan, startGrid.colSpan + deltaCols));
    const maxWidthPx = Math.max(minWidthPx, maxBoardRight - startRect.left);
    liveWidth = Math.max(minWidthPx, Math.min(maxWidthPx, startRect.width + dx));
  } else if (hasLeft) {
    const deltaCols = Math.round(dx / colStep);
    colStart = Math.max(1, Math.min(startColEnd, startGrid.colStart + deltaCols));
    colSpan = startColEnd - colStart + 1;
    const minDx = Math.min(0, minBoardLeft - startRect.left);
    const maxDx = Math.max(0, startRect.width - minWidthPx);
    const clampedDx = Math.max(minDx, Math.min(maxDx, dx));
    liveLeft = startRect.left + clampedDx;
    liveWidth = startRect.width - clampedDx;
  }

  const startRowEnd = startGrid.rowStart + startGrid.rowSpan - 1;
  let rowStart = startGrid.rowStart;
  let rowSpan = startGrid.rowSpan;
  let liveTop = startRect.top;
  let liveHeight = startRect.height;

  if (hasBottom) {
    const deltaRows = Math.round(dy / rowStep);
    rowSpan = Math.max(1, startGrid.rowSpan + deltaRows);
    liveHeight = Math.max(minHeightPx, startRect.height + dy);
  } else if (hasTop) {
    const deltaRows = Math.round(dy / rowStep);
    rowStart = Math.max(1, Math.min(startRowEnd, startGrid.rowStart + deltaRows));
    rowSpan = startRowEnd - rowStart + 1;
    const minDy = Math.min(0, minBoardTop - startRect.top);
    const maxDy = Math.max(0, startRect.height - minHeightPx);
    const clampedDy = Math.max(minDy, Math.min(maxDy, dy));
    liveTop = startRect.top + clampedDy;
    liveHeight = startRect.height - clampedDy;
  }

  const snappedGrid = clampGridPlacement(
    {
      colStart,
      colSpan,
      rowStart,
      rowSpan,
    },
    metrics.columns,
  );

  const valid = canPlaceAt(
    bindings,
    snappedGrid,
    bindingId,
    metrics.columns,
    metrics.allowOverlap,
  );

  return {
    snappedGrid,
    valid,
    liveLeft,
    liveTop,
    liveWidth,
    liveHeight,
  };
}
