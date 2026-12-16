import type {
  ComponentBindingType,
  GridPlacement,
  PageSection,
  SectionComponentBinding,
  SectionGridConfig,
  StackTier,
} from "../types/simulation";
import { getLegoComponentSpec } from "./registry";

export const DEFAULT_SECTION_GRID_CONFIG: Required<
  Pick<
    SectionGridConfig,
    "columns" | "rowUnitPx" | "gapPx" | "minRows" | "maxWidth" | "paddingX" | "paddingY" | "allowOverlap"
  >
> = {
  columns: 12,
  rowUnitPx: 48,
  gapPx: 10,
  minRows: 6,
  maxWidth: "full",
  paddingX: 10,
  paddingY: 10,
  allowOverlap: false,
};

export function resolveSectionGridConfig(
  gridConfig?: SectionGridConfig,
): Required<
  Pick<
    SectionGridConfig,
    "columns" | "rowUnitPx" | "gapPx" | "minRows" | "maxWidth" | "paddingX" | "paddingY" | "allowOverlap"
  >
> & { background?: string } {
  return {
    columns: gridConfig?.columns ?? DEFAULT_SECTION_GRID_CONFIG.columns,
    rowUnitPx: gridConfig?.rowUnitPx ?? DEFAULT_SECTION_GRID_CONFIG.rowUnitPx,
    gapPx: gridConfig?.gapPx ?? DEFAULT_SECTION_GRID_CONFIG.gapPx,
    minRows: gridConfig?.minRows ?? DEFAULT_SECTION_GRID_CONFIG.minRows,
    maxWidth: gridConfig?.maxWidth ?? DEFAULT_SECTION_GRID_CONFIG.maxWidth,
    paddingX: gridConfig?.paddingX ?? DEFAULT_SECTION_GRID_CONFIG.paddingX,
    paddingY: gridConfig?.paddingY ?? DEFAULT_SECTION_GRID_CONFIG.paddingY,
    allowOverlap: gridConfig?.allowOverlap ?? DEFAULT_SECTION_GRID_CONFIG.allowOverlap,
    background: gridConfig?.background,
  };
}

export function clampGridPlacement(
  grid: GridPlacement,
  columns: number = 12,
): GridPlacement {
  const colSpan = Math.max(1, Math.min(columns, Math.round(grid.colSpan || 1)));
  const maxColStart = Math.max(1, columns - colSpan + 1);
  const colStart = Math.max(1, Math.min(maxColStart, Math.round(grid.colStart || 1)));
  const rowStart = Math.max(1, Math.round(grid.rowStart || 1));
  const rowSpan = Math.max(1, Math.round(grid.rowSpan || 1));

  return {
    ...grid,
    colStart,
    colSpan,
    rowStart,
    rowSpan,
  };
}

export function doGridRectsOverlap(a: GridPlacement, b: GridPlacement): boolean {
  const aColEnd = a.colStart + a.colSpan - 1;
  const bColEnd = b.colStart + b.colSpan - 1;
  const aRowEnd = a.rowStart + a.rowSpan - 1;
  const bRowEnd = b.rowStart + b.rowSpan - 1;

  const colsOverlap = a.colStart <= bColEnd && b.colStart <= aColEnd;
  const rowsOverlap = a.rowStart <= bRowEnd && b.rowStart <= aRowEnd;
  return colsOverlap && rowsOverlap;
}

export function canPlaceAt(
  existingBindings: SectionComponentBinding[],
  candidate: GridPlacement,
  ignoreBindingId?: string,
  columns: number = 12,
  allowOverlap: boolean = false,
): boolean {
  if (
    candidate.colStart < 1 ||
    candidate.colSpan < 1 ||
    candidate.colStart + candidate.colSpan - 1 > columns ||
    candidate.rowStart < 1 ||
    candidate.rowSpan < 1
  ) {
    return false;
  }

  if (allowOverlap) return true;

  for (const b of existingBindings) {
    if (ignoreBindingId && b.id === ignoreBindingId) continue;
    if (!b.grid) continue;
    if (doGridRectsOverlap(candidate, b.grid)) {
      return false;
    }
  }
  return true;
}

export function findNextOpenSlot(
  existingBindings: SectionComponentBinding[],
  colSpan: number,
  rowSpan: number,
  columns: number = 12,
  preferredStartRow: number = 1,
): GridPlacement {
  const clampedColSpan = Math.max(1, Math.min(columns, colSpan));
  const clampedRowSpan = Math.max(1, rowSpan);
  const placedRects = existingBindings
    .map((b) => b.grid)
    .filter((g): g is GridPlacement => Boolean(g));

  const maxExistingRow = placedRects.reduce(
    (max, g) => Math.max(max, g.rowStart + g.rowSpan),
    1,
  );
  const maxSearchRow = Math.max(preferredStartRow, maxExistingRow) + 20;

  for (let row = Math.max(1, preferredStartRow); row <= maxSearchRow; row++) {
    for (let col = 1; col <= columns - clampedColSpan + 1; col++) {
      const candidate: GridPlacement = {
        colStart: col,
        colSpan: clampedColSpan,
        rowStart: row,
        rowSpan: clampedRowSpan,
      };
      const collides = placedRects.some((g) => doGridRectsOverlap(candidate, g));
      if (!collides) {
        return candidate;
      }
    }
  }

  return {
    colStart: 1,
    colSpan: clampedColSpan,
    rowStart: maxExistingRow,
    rowSpan: clampedRowSpan,
  };
}

export function ensureBindingsHaveGrid(
  bindings: SectionComponentBinding[],
  columns: number = 12,
): SectionComponentBinding[] {
  const result: SectionComponentBinding[] = [];
  for (const b of bindings) {
    if (b.grid) {
      result.push({
        ...b,
        grid: clampGridPlacement(b.grid, columns),
      });
    } else {
      const spec = getLegoComponentSpec(b.componentType);
      const slot = findNextOpenSlot(
        result,
        spec.defaultGrid.colSpan,
        spec.defaultGrid.rowSpan,
        columns,
      );
      result.push({
        ...b,
        grid: slot,
        interactionKind: b.interactionKind ?? spec.defaultInteractionKind,
        stackTier: b.stackTier ?? spec.defaultStackTier,
      });
    }
  }
  return result;
}

export function ensureSectionHasGrid(section: PageSection): PageSection {
  const gridConfig = resolveSectionGridConfig(section.gridConfig);
  const normalizedBindings = ensureBindingsHaveGrid(
    section.componentBindings || [],
    gridConfig.columns,
  );
  return {
    ...section,
    gridConfig,
    componentBindings: normalizedBindings,
  };
}

export function computeBoardRowCount(
  bindings: SectionComponentBinding[],
  minRows: number = DEFAULT_SECTION_GRID_CONFIG.minRows,
): number {
  let maxRowEnd = minRows;
  for (const b of bindings) {
    if (!b.grid) continue;
    const end = b.grid.rowStart + b.grid.rowSpan - 1;
    if (end > maxRowEnd) maxRowEnd = end;
  }
  return maxRowEnd;
}

export function resolveStackTierZIndex(
  tier?: StackTier,
  zOrder: number = 0,
): number {
  const clampedOrder = Math.max(0, Math.min(19, Math.round(zOrder || 0)));
  switch (tier) {
    case "toast":
      return 60;
    case "overlay":
      return 50;
    case "sticky":
      return 30 + Math.min(clampedOrder, 9);
    case "elevated":
      return 10 + clampedOrder;
    case "flow":
    default:
      return 0;
  }
}

export function sortBindingsForMobileReadingOrder(
  bindings: SectionComponentBinding[],
): SectionComponentBinding[] {
  return [...bindings].sort((a, b) => {
    const aRow = a.grid?.rowStart ?? 9999;
    const bRow = b.grid?.rowStart ?? 9999;
    if (aRow !== bRow) return aRow - bRow;
    const aCol = a.grid?.colStart ?? 9999;
    const bCol = b.grid?.colStart ?? 9999;
    if (aCol !== bCol) return aCol - bCol;
    return (a.zOrder ?? 0) - (b.zOrder ?? 0);
  });
}

export function buildDefaultStudioBinding(params: {
  id: string;
  name: string;
  componentType: ComponentBindingType;
  existingBindings: SectionComponentBinding[];
  columns?: number;
  preferredPlacement?: Partial<GridPlacement>;
}): SectionComponentBinding {
  const columns = params.columns ?? 12;
  const spec = getLegoComponentSpec(params.componentType);
  const colSpan = params.preferredPlacement?.colSpan ?? spec.defaultGrid.colSpan;
  const rowSpan = params.preferredPlacement?.rowSpan ?? spec.defaultGrid.rowSpan;

  let grid: GridPlacement;
  if (
    params.preferredPlacement?.colStart !== undefined &&
    params.preferredPlacement?.rowStart !== undefined
  ) {
    grid = clampGridPlacement(
      {
        colStart: params.preferredPlacement.colStart,
        colSpan,
        rowStart: params.preferredPlacement.rowStart,
        rowSpan,
      },
      columns,
    );
  } else {
    grid = findNextOpenSlot(params.existingBindings, colSpan, rowSpan, columns);
  }

  const base: SectionComponentBinding = {
    id: params.id,
    name: params.name,
    label: params.name,
    componentType: params.componentType,
    variant: spec.supportedVariants[0] || "default",
    grid,
    interactionKind: spec.defaultInteractionKind,
    stackTier: spec.defaultStackTier,
  };

  if (spec.defaultInteractionKind === "overlay") {
    base.overlayConfig = {
      triggerLabel: `Open ${params.name}`,
      title: params.name,
      description: "Configure this overlay in the Studio sub-artboard.",
      side: params.componentType === "sheet" ? "right" : undefined,
      size: "md",
    };
  }

  if (spec.defaultInteractionKind === "expandable") {
    base.expandableConfig = {
      defaultExpanded: true,
      items:
        params.componentType === "tabs"
          ? [
              { id: "tab-1", label: "Overview", content: "Overview content", elements: [] },
              { id: "tab-2", label: "Details", content: "Details content", elements: [] },
            ]
          : [
              { id: "acc-1", label: "Section 1", content: "Expandable body 1", elements: [] },
              { id: "acc-2", label: "Section 2", content: "Expandable body 2", elements: [] },
            ],
    };
    if (params.componentType === "tabs") {
      base.expandableConfig.defaultActiveTabId = "tab-1";
    }
  }

  return base;
}
