import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PageSection, SectionComponentBinding } from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { StudioCanvasBoard } from "../StudioCanvasBoard";
import { computeResizePreview, type ResizeGridMetrics } from "../studioResize";

const DEFAULT_METRICS: ResizeGridMetrics = {
  columns: 12,
  rowUnitPx: 48,
  gapPx: 10,
  paddingX: 10,
  paddingY: 10,
  boardWidth: 1210, // innerWidth=1190, 12 cols * 90px + 11 * 10px = 1190 => colWidth=90, colStep=100
  allowOverlap: false,
};

function makeBinding(
  id: string,
  grid: { colStart: number; colSpan: number; rowStart: number; rowSpan: number },
): SectionComponentBinding {
  return {
    id,
    name: `Card-${id}`,
    label: `Card ${id}`,
    componentType: "card",
    variant: "default",
    grid,
    interactionKind: "flow",
    stackTier: "flow",
  };
}

describe("computeResizePreview", () => {
  it("expands smoothly and snaps grid columns and rows for se resize", () => {
    const b1 = makeBinding("b1", { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 });
    const result = computeResizePreview({
      direction: "se",
      startGrid: b1.grid!,
      startRect: { left: 10, top: 10, width: 390, height: 106 },
      dx: 100, // +1 col
      dy: 58, // +1 row (48 + 10)
      metrics: DEFAULT_METRICS,
      bindings: [b1],
      bindingId: "b1",
    });

    expect(result.valid).toBe(true);
    expect(result.snappedGrid).toEqual({
      colStart: 1,
      colSpan: 5,
      rowStart: 1,
      rowSpan: 3,
    });
    expect(result.liveLeft).toBe(10);
    expect(result.liveTop).toBe(10);
    expect(result.liveWidth).toBe(490);
    expect(result.liveHeight).toBe(164);
  });

  it("shrinks from left and top edges while keeping end edges anchored", () => {
    const b1 = makeBinding("b1", { colStart: 3, colSpan: 4, rowStart: 2, rowSpan: 3 });
    const result = computeResizePreview({
      direction: "nw",
      startGrid: b1.grid!,
      startRect: { left: 210, top: 68, width: 390, height: 164 },
      dx: 100, // shrink left by 1 col -> colStart 4, colSpan 3
      dy: 58, // shrink top by 1 row -> rowStart 3, rowSpan 2
      metrics: DEFAULT_METRICS,
      bindings: [b1],
      bindingId: "b1",
    });

    expect(result.valid).toBe(true);
    expect(result.snappedGrid).toEqual({
      colStart: 4,
      colSpan: 3,
      rowStart: 3,
      rowSpan: 2,
    });
    expect(result.liveLeft).toBe(310);
    expect(result.liveTop).toBe(126);
    expect(result.liveWidth).toBe(290);
    expect(result.liveHeight).toBe(106);
  });

  it("flags overlap as invalid when expanding into another brick", () => {
    const b1 = makeBinding("b1", { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 });
    const b2 = makeBinding("b2", { colStart: 6, colSpan: 3, rowStart: 1, rowSpan: 2 });
    const result = computeResizePreview({
      direction: "e",
      startGrid: b1.grid!,
      startRect: { left: 10, top: 10, width: 390, height: 106 },
      dx: 200, // colSpan -> 6, overlaps b2 at col 6
      dy: 0,
      metrics: DEFAULT_METRICS,
      bindings: [b1, b2],
      bindingId: "b1",
    });

    expect(result.snappedGrid).toEqual({
      colStart: 1,
      colSpan: 6,
      rowStart: 1,
      rowSpan: 2,
    });
    expect(result.valid).toBe(false);
  });
});

describe("StudioCanvasBoard live resize and Esc cancel", () => {
  const pageNode: BackendNode = {
    id: "page-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "Home" },
  };

  function setupBoard(bindings: SectionComponentBinding[]) {
    const onMoveResizeBrick = vi.fn();
    const section: PageSection = {
      id: "sec-1",
      name: "Main Board",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      componentBindings: bindings,
      separateUiAndCode: true,
      gridConfig: {
        columns: 12,
        rowUnitPx: 48,
        gapPx: 10,
        minRows: 6,
        maxWidth: "full",
        paddingX: 10,
        paddingY: 10,
        allowOverlap: false,
      },
    };

    const view = render(
      <StudioCanvasBoard
        pageNode={pageNode}
        layoutNode={null}
        sections={[section]}
        selectedSectionId="sec-1"
        selectedBindingId={bindings[0]!.id}
        activeOverlay={null}
        viewport="desktop"
        showGrid={true}
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectSection={vi.fn()}
        onSelectBinding={vi.fn()}
        onDropNewBrick={vi.fn()}
        onMoveResizeBrick={onMoveResizeBrick}
        onUpdateBinding={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const brickEl = view.container.querySelector('[data-brick-id="b1"]') as HTMLDivElement;
    const boardEl = brickEl.parentElement as HTMLDivElement;

    vi.spyOn(boardEl, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 1210,
      bottom: 600,
      width: 1210,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    vi.spyOn(brickEl, "getBoundingClientRect").mockReturnValue({
      left: 10,
      top: 10,
      right: 400,
      bottom: 116,
      width: 390,
      height: 106,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    });

    return { ...view, brickEl, boardEl, onMoveResizeBrick };
  }

  beforeEach(() => {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  });

  it("shows live component preview while dragging and commits once on mouseup", () => {
    const b1 = makeBinding("b1", { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 });
    const { brickEl, onMoveResizeBrick } = setupBoard([b1]);

    const seHandle = brickEl.querySelector('[data-resize-handle="se"]') as HTMLDivElement;
    expect(seHandle).toBeTruthy();

    fireEvent.mouseDown(seHandle, { clientX: 400, clientY: 116 });
    fireEvent.mouseMove(window, { clientX: 500, clientY: 174 });

    // Live preview updates dimensions immediately without committing yet
    expect(onMoveResizeBrick).not.toHaveBeenCalled();
    expect(brickEl.style.position).toBe("absolute");
    expect(brickEl.style.width).toBe("490px");
    expect(brickEl.style.height).toBe("164px");
    expect(screen.getByTestId("live-resize-hud")).toHaveTextContent("5×3");
    expect(screen.getByTestId("resize-snap-ghost")).toBeInTheDocument();

    fireEvent.mouseUp(window, { clientX: 500, clientY: 174 });

    expect(onMoveResizeBrick).toHaveBeenCalledTimes(1);
    expect(onMoveResizeBrick).toHaveBeenCalledWith("sec-1", "b1", {
      colStart: 1,
      colSpan: 5,
      rowStart: 1,
      rowSpan: 3,
    });
    expect(screen.queryByTestId("live-resize-hud")).not.toBeInTheDocument();
  });

  it("cancels resize and restores original component state when Escape is pressed", () => {
    const b1 = makeBinding("b1", { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 });
    const { brickEl, onMoveResizeBrick } = setupBoard([b1]);

    const seHandle = brickEl.querySelector('[data-resize-handle="se"]') as HTMLDivElement;
    fireEvent.mouseDown(seHandle, { clientX: 400, clientY: 116 });
    fireEvent.mouseMove(window, { clientX: 600, clientY: 232 });

    expect(brickEl.style.width).toBe("590px");
    expect(screen.getByTestId("live-resize-hud")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(onMoveResizeBrick).not.toHaveBeenCalled();
    expect(screen.queryByTestId("live-resize-hud")).not.toBeInTheDocument();
    expect(screen.queryByTestId("resize-snap-ghost")).not.toBeInTheDocument();
    expect(brickEl.style.position).not.toBe("absolute");
    expect(document.body.style.cursor).toBe("");

    // Releasing mouse afterwards must not commit
    fireEvent.mouseUp(window, { clientX: 600, clientY: 232 });
    expect(onMoveResizeBrick).not.toHaveBeenCalled();
  });

  it("prevents committing overlapping resize when released over another brick", () => {
    const b1 = makeBinding("b1", { colStart: 1, colSpan: 4, rowStart: 1, rowSpan: 2 });
    const b2 = makeBinding("b2", { colStart: 6, colSpan: 3, rowStart: 1, rowSpan: 2 });
    const { brickEl, onMoveResizeBrick } = setupBoard([b1, b2]);

    const eHandle = brickEl.querySelector('[data-resize-handle="e"]') as HTMLDivElement;
    fireEvent.mouseDown(eHandle, { clientX: 400, clientY: 60 });
    fireEvent.mouseMove(window, { clientX: 600, clientY: 60 });

    expect(screen.getByTestId("live-resize-hud")).toHaveTextContent("Overlap");

    fireEvent.mouseUp(window, { clientX: 600, clientY: 60 });
    expect(onMoveResizeBrick).not.toHaveBeenCalled();
  });
});
