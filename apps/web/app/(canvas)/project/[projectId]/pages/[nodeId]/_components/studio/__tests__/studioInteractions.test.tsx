import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  moveStudioNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import { StudioDesignStage } from "../StudioDesignStage";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { resolveNextjsSegmentChain } from "../studioLayoutUtils";
import {
  computeDropIndicatorLine,
  computeInsertionIndexInFrame,
  resolveEdgeEscapeSide,
} from "../studioInteractions";

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number },
  unscaled?: { offsetWidth: number; offsetHeight: number },
) {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: rect.left,
      top: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  });
  if (unscaled) {
    Object.defineProperty(el, "offsetWidth", {
      configurable: true,
      value: unscaled.offsetWidth,
    });
    Object.defineProperty(el, "offsetHeight", {
      configurable: true,
      value: unscaled.offsetHeight,
    });
  }
}

function makeMockDataTransfer(data: Record<string, string>) {
  return {
    types: Object.keys(data),
    effectAllowed: "all",
    dropEffect: "move",
    getData: (key: string) => data[key] || "",
    setData: vi.fn(),
  };
}

function dispatchDrag(
  el: Element,
  type: "dragStart" | "dragOver" | "drop",
  opts: {
    clientX?: number;
    clientY?: number;
    dataTransfer: ReturnType<typeof makeMockDataTransfer>;
  },
) {
  const ev = createEvent[type](el, { dataTransfer: opts.dataTransfer });
  if (opts.clientX !== undefined) {
    Object.defineProperty(ev, "clientX", { configurable: true, value: opts.clientX });
  }
  if (opts.clientY !== undefined) {
    Object.defineProperty(ev, "clientY", { configurable: true, value: opts.clientY });
  }
  fireEvent(el, ev);
}

describe("studioInteractions pure layout hit-testing", () => {
  it("computes insertion index accurately for vertical, horizontal, and 2D grid layouts", () => {
    const vRects = [
      { left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40 },
      { left: 0, top: 52, right: 200, bottom: 92, width: 200, height: 40 },
    ];
    expect(
      computeInsertionIndexInFrame({
        clientX: 50,
        clientY: 10,
        display: "stack-v",
        childRects: vRects,
      }),
    ).toBe(0);
    expect(
      computeInsertionIndexInFrame({
        clientX: 50,
        clientY: 60,
        display: "stack-v",
        childRects: vRects,
      }),
    ).toBe(1);
    expect(
      computeInsertionIndexInFrame({
        clientX: 50,
        clientY: 85,
        display: "stack-v",
        childRects: vRects,
      }),
    ).toBe(2);

    // 2x2 grid
    const gridRects = [
      { left: 0, top: 0, right: 100, bottom: 80, width: 100, height: 80 },
      { left: 112, top: 0, right: 212, bottom: 80, width: 100, height: 80 },
      { left: 0, top: 92, right: 100, bottom: 172, width: 100, height: 80 },
      { left: 112, top: 92, right: 212, bottom: 172, width: 100, height: 80 },
    ];
    expect(
      computeInsertionIndexInFrame({
        clientX: 180,
        clientY: 40,
        display: "grid",
        childRects: gridRects,
      }),
    ).toBe(2);
    expect(
      computeInsertionIndexInFrame({
        clientX: 20,
        clientY: 120,
        display: "grid",
        childRects: gridRects,
      }),
    ).toBe(2);
    expect(
      computeInsertionIndexInFrame({
        clientX: 190,
        clientY: 120,
        display: "grid",
        childRects: gridRects,
      }),
    ).toBe(4);
  });

  it("detects edge escape on nested frames and computes zero-shift indicator lines", () => {
    const frameRect = { left: 100, top: 200, right: 400, bottom: 320, width: 300, height: 120 };
    expect(
      resolveEdgeEscapeSide({
        clientX: 200,
        clientY: 204,
        frameRect,
        parentDisplay: "stack-v",
      }),
    ).toBe("before");
    expect(
      resolveEdgeEscapeSide({
        clientX: 200,
        clientY: 315,
        frameRect,
        parentDisplay: "stack-v",
      }),
    ).toBe("after");
    expect(
      resolveEdgeEscapeSide({
        clientX: 200,
        clientY: 260,
        frameRect,
        parentDisplay: "stack-v",
      }),
    ).toBeNull();

    const line = computeDropIndicatorLine({
      frameRect: { left: 100, top: 100, right: 500, bottom: 400, width: 400, height: 300 },
      viewportRect: { left: 50, top: 50 },
      childRects: [
        { left: 120, top: 120, right: 480, bottom: 160, width: 360, height: 40 },
        { left: 120, top: 172, right: 480, bottom: 212, width: 360, height: 40 },
      ],
      index: 1,
      display: "stack-v",
    });
    expect(line).toEqual({
      x: 70,
      y: 114.5,
      width: 360,
      height: 3,
      orientation: "horizontal",
    });
  });

  it("guards moveStudioNode against invalid non-frame targets", () => {
    let root = buildDefaultPageStudioRoot("Home", false);
    const btn = buildDefaultStudioNode({ id: "btn-1", name: "Btn", componentType: "button" });
    const txt = buildDefaultStudioNode({ id: "txt-1", name: "Txt", componentType: "text" });
    root = insertStudioNode(root, root.id, btn);
    root = insertStudioNode(root, root.id, txt);

    const afterInvalid = moveStudioNode(root, "btn-1", "txt-1", 0);
    expect(afterInvalid).toBe(root);
    expect(afterInvalid.children.map((c) => c.id)).toEqual(["btn-1", "txt-1"]);
  });
});

describe("Webpage Studio 8-handle Resize, Zoom, Freeform Drag, and DnD", () => {
  const webAppNode: BackendNode = {
    id: "webapp-1",
    type: "webApp",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "App" },
  };

  function makeStageFixture() {
    let root = buildDefaultPageStudioRoot("Home", false);
    const stack = buildDefaultStudioNode({
      id: "stack-1",
      name: "HeroStack",
      componentType: "stack-v",
    }) as StudioFrameNode;
    const btn = buildDefaultStudioNode({
      id: "btn-1",
      name: "PrimaryBtn",
      componentType: "button",
    });
    const badge = buildDefaultStudioNode({
      id: "badge-1",
      name: "StatusBadge",
      componentType: "badge",
    });
    const absCard = buildDefaultStudioNode({
      id: "abs-card",
      name: "FloatingCard",
      componentType: "card",
    });
    absCard.layout = {
      position: "absolute",
      pins: { left: "40px", top: "60px" },
      widthMode: "fixed",
      widthValue: "200px",
      heightMode: "fixed",
      heightValue: "120px",
    };

    root = insertStudioNode(root, root.id, stack);
    root = insertStudioNode(root, stack.id, btn);
    root = insertStudioNode(root, root.id, badge);
    root = insertStudioNode(root, root.id, absCard);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        studioRoot: root,
      },
    };

    const allNodes = [webAppNode, pageNode];
    const allEdges: BackendEdge[] = [];
    const chain = resolveNextjsSegmentChain(pageNode, webAppNode, allNodes, allEdges);

    return { root, pageNode, chain };
  }

  beforeEach(() => {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      window.clearTimeout(id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders all 8 resize handles in StudioEditorOverlay, accounts for zoom, suppresses post-resize deselect click, and commits once on mouseup", async () => {
    const { root, pageNode, chain } = makeStageFixture();
    const onSelectNode = vi.fn();
    const onUpdateNode = vi.fn();

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={root}
        childPagesForLayout={[]}
        selectedNodeId="btn-1"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={onSelectNode}
        onUpdateNode={onUpdateNode}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 800 });

    // Simulate 50% zoom: unscaled 200x40 renders at 100x20 on screen
    const btnEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="btn-1"]',
    ) as HTMLElement;
    mockRect(
      btnEl,
      { left: 100, top: 100, width: 100, height: 20 },
      { offsetWidth: 200, offsetHeight: 40 },
    );

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 15));
    });

    // All 8 handles present in overlay (edge mid-handles n/s/e/w + 4 corners)
    // Height is 20px (<28) so e/w hide on tiny screen height; increase rect height to 40 for full 8 handles check
    mockRect(
      btnEl,
      { left: 100, top: 100, width: 100, height: 40 },
      { offsetWidth: 200, offsetHeight: 80 },
    );
    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 15));
    });

    for (const dir of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) {
      expect(container.querySelector(`[data-resize-handle="${dir}"]`)).toBeTruthy();
    }

    const seHandle = container.querySelector('[data-resize-handle="se"]') as HTMLElement;
    fireEvent.mouseDown(seHandle, { clientX: 200, clientY: 140 });
    // Move +50px on screen at 0.5x zoom => +100 CSS px
    fireEvent.mouseMove(window, { clientX: 250, clientY: 160 });

    expect(onUpdateNode).not.toHaveBeenCalled();
    expect(btnEl.style.width).toBe("300px");
    expect(btnEl.style.height).toBe("120px");
    expect(screen.getByTestId("studio-live-hud")).toHaveTextContent("300 × 120");

    fireEvent.mouseUp(window, { clientX: 250, clientY: 160 });

    expect(onUpdateNode).toHaveBeenCalledTimes(1);
    expect(onUpdateNode).toHaveBeenCalledWith("btn-1", {
      layout: expect.objectContaining({
        widthMode: "fixed",
        widthValue: "300px",
        heightMode: "fixed",
        heightValue: "120px",
      }),
    });

    // Post-resize click bubbling on stage must NOT deselect the resized node
    fireEvent.click(stageEl);
    expect(onSelectNode).not.toHaveBeenCalled();
  });

  it("cancels resize on Escape and resets axis on handle double-click", async () => {
    const { root, pageNode, chain } = makeStageFixture();
    const onUpdateNode = vi.fn();

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={root}
        childPagesForLayout={[]}
        selectedNodeId="abs-card"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={onUpdateNode}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 800 });

    const cardEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="abs-card"]',
    ) as HTMLElement;
    mockRect(
      cardEl,
      { left: 40, top: 60, width: 200, height: 120 },
      { offsetWidth: 200, offsetHeight: 120 },
    );

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 15));
    });

    // West handle resize updates width and pins.left, cancelled by Escape
    const wHandle = container.querySelector('[data-resize-handle="w"]') as HTMLElement;
    fireEvent.mouseDown(wHandle, { clientX: 40, clientY: 120 });
    fireEvent.mouseMove(window, { clientX: 20, clientY: 120 });
    expect(cardEl.style.width).toBe("220px");
    expect(cardEl.style.left).toBe("20px");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onUpdateNode).not.toHaveBeenCalled();
    expect(cardEl.style.width).toBe("200px");

    // Double-click East handle resets width to fill
    const eHandle = container.querySelector('[data-resize-handle="e"]') as HTMLElement;
    fireEvent.doubleClick(eHandle);
    expect(onUpdateNode).toHaveBeenCalledWith("abs-card", {
      layout: expect.objectContaining({
        widthMode: "fill",
        widthValue: undefined,
      }),
    });
  });

  it("supports freeform pointer dragging for absolute-positioned components", () => {
    const { root, pageNode, chain } = makeStageFixture();
    const onUpdateNode = vi.fn();

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={root}
        childPagesForLayout={[]}
        selectedNodeId="abs-card"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={onUpdateNode}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const cardEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="abs-card"]',
    ) as HTMLElement;
    mockRect(
      cardEl,
      { left: 40, top: 60, width: 200, height: 120 },
      { offsetWidth: 200, offsetHeight: 120 },
    );

    fireEvent.mouseDown(cardEl, { clientX: 100, clientY: 100, button: 0 });
    fireEvent.mouseMove(window, { clientX: 145, clientY: 130 });

    expect(cardEl.style.left).toBe("85px");
    expect(cardEl.style.top).toBe("90px");
    expect(onUpdateNode).not.toHaveBeenCalled();

    fireEvent.mouseUp(window, { clientX: 145, clientY: 130 });
    expect(onUpdateNode).toHaveBeenCalledWith("abs-card", {
      layout: expect.objectContaining({
        position: "absolute",
        pins: expect.objectContaining({
          left: "85px",
          top: "90px",
        }),
      }),
    });
  });

  it("handles canvas drag-and-drop: edge-escape on nested frame, drop inside frame, and preventing self-drop", () => {
    const { root, pageNode, chain } = makeStageFixture();
    const onMoveNode = vi.fn();
    const onInsertIntoFrame = vi.fn();

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={root}
        childPagesForLayout={[]}
        selectedNodeId={null}
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={onInsertIntoFrame}
        onMoveNode={onMoveNode}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const stageEl = screen.getByTestId("studio-stage-viewport");
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 800 });

    const rootEl = container.querySelector(
      `[data-artboard-id="single-desktop"][data-node-id="${root.id}"]`,
    ) as HTMLElement;
    const stackEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="stack-1"]',
    ) as HTMLElement;
    const btnEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="btn-1"]',
    ) as HTMLElement;
    const badgeEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="badge-1"]',
    ) as HTMLElement;

    mockRect(rootEl, { left: 20, top: 20, width: 900, height: 700 });
    mockRect(stackEl, { left: 40, top: 40, width: 860, height: 140 });
    mockRect(btnEl, { left: 56, top: 56, width: 120, height: 36 });
    mockRect(badgeEl, { left: 40, top: 200, width: 100, height: 28 });

    // 1. Drag badge-1 to the top edge of stack-1 -> escapes to root BEFORE stack-1 (index 0)
    dispatchDrag(badgeEl, "dragStart", {
      dataTransfer: makeMockDataTransfer({}),
    });
    const movePayload = makeMockDataTransfer({ "application/x-studio-node": "badge-1" });
    dispatchDrag(stackEl, "dragOver", { clientX: 200, clientY: 43, dataTransfer: movePayload });
    expect(screen.getByTestId("overlay-drop-indicator")).toBeInTheDocument();

    dispatchDrag(stackEl, "drop", { clientX: 200, clientY: 43, dataTransfer: movePayload });
    expect(onMoveNode).toHaveBeenCalledWith("badge-1", root.id, 0);
    expect(screen.queryByTestId("overlay-drop-indicator")).toBeNull();

    // 2. Drag new brick into interior of stack-1 after btn-1
    const brickPayload = makeMockDataTransfer({
      "application/x-lego-brick": JSON.stringify({ componentType: "input" }),
    });
    dispatchDrag(stackEl, "dragOver", { clientX: 200, clientY: 130, dataTransfer: brickPayload });
    dispatchDrag(stackEl, "drop", { clientX: 200, clientY: 130, dataTransfer: brickPayload });
    expect(onInsertIntoFrame).toHaveBeenCalledWith(
      "stack-1",
      "input",
      1,
      undefined,
      undefined,
    );

    // 3. Self/descendant drop guard: dragging stack-1 onto btn-1 (inside stack-1) shows no indicator
    dispatchDrag(stackEl, "dragStart", { dataTransfer: makeMockDataTransfer({}) });
    const selfPayload = makeMockDataTransfer({ "application/x-studio-node": "stack-1" });
    dispatchDrag(btnEl, "dragOver", { clientX: 80, clientY: 65, dataTransfer: selfPayload });
    expect(screen.queryByTestId("overlay-drop-indicator")).toBeNull();
  });

  it("supports reordering non-frame sibling layers in StudioLeftPanel Layer Tree", () => {
    const { root } = makeStageFixture();
    const onMoveNode = vi.fn();
    const onInsertIntoFrame = vi.fn();

    const { container } = render(
      <StudioLeftPanel
        studioRoot={root}
        selectedNodeId={null}
        activeTargetNodeId="page-home"
        isLayoutTarget={false}
        appRouterEntries={[]}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onInsertComponent={vi.fn()}
        onInsertIntoFrame={onInsertIntoFrame}
        onMoveNode={onMoveNode}
        onToggleNodeHidden={vi.fn()}
        onToggleNodeLocked={vi.fn()}
        onDeleteNode={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onOpenCreateCustomComponent={vi.fn()}
        onAddStackSection={vi.fn()}
      />,
    );

    const stackRow = container.querySelector('[data-layer-node-id="stack-1"]') as HTMLElement;
    const badgeRow = container.querySelector('[data-layer-node-id="badge-1"]') as HTMLElement;
    mockRect(stackRow, { left: 0, top: 40, width: 220, height: 28 });
    mockRect(badgeRow, { left: 0, top: 100, width: 220, height: 28 });

    // Drag badge-1 onto top edge of stack-1
    const dt = makeMockDataTransfer({ "application/x-studio-node": "badge-1" });
    dispatchDrag(stackRow, "dragOver", { clientX: 50, clientY: 42, dataTransfer: dt });
    expect(stackRow.className).toContain("border-t-violet-500");

    dispatchDrag(stackRow, "drop", { clientX: 50, clientY: 42, dataTransfer: dt });
    expect(onMoveNode).toHaveBeenCalledWith("badge-1", root.id, 0);

    // Drag a new Asset brick onto middle of stack-1 to insert inside stack-1
    const brickDt = makeMockDataTransfer({
      "application/x-lego-brick": JSON.stringify({ componentType: "text" }),
    });
    dispatchDrag(stackRow, "dragOver", { clientX: 50, clientY: 54, dataTransfer: brickDt });
    expect(stackRow.className).toContain("ring-emerald-500");
    dispatchDrag(stackRow, "drop", { clientX: 50, clientY: 54, dataTransfer: brickDt });
    expect(onInsertIntoFrame).toHaveBeenCalledWith("stack-1", "text", undefined, undefined);
  });
});
