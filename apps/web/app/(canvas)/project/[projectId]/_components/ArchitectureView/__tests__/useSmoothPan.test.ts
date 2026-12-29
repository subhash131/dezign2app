import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Viewport } from "@xyflow/react";

let viewport: Viewport = { x: 0, y: 0, zoom: 1 };
const mockGetViewport = vi.fn(() => viewport);
const mockSetViewport = vi.fn((next: Viewport) => {
  viewport = next;
});

vi.mock("@xyflow/react", () => ({
  useReactFlow: () => ({
    getViewport: mockGetViewport,
    setViewport: mockSetViewport,
  }),
}));

import { useSmoothPan, MAX_MOMENTUM_DISTANCE } from "../useSmoothPan";

function createPointerEvent(
  type: string,
  {
    clientX = 0,
    clientY = 0,
    button = 0,
    pointerId = 1,
  }: {
    clientX?: number;
    clientY?: number;
    button?: number;
    pointerId?: number;
  } = {},
): Event {
  const BaseEvent =
    typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
  const event = new BaseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
  });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  return event;
}

describe("useSmoothPan", () => {
  let container: HTMLDivElement;
  let pane: HTMLDivElement;
  let nowMs: number;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;

  const flushFrame = (dtMs = 16.67) => {
    nowMs += dtMs;
    const pending = [...rafQueue];
    rafQueue = [];
    for (const item of pending) {
      item.cb(nowMs);
    }
  };

  const drainAllFrames = (dtMs = 16.67, maxFrames = 120) => {
    let count = 0;
    while (rafQueue.length > 0 && count < maxFrames) {
      flushFrame(dtMs);
      count++;
    }
    return count;
  };

  beforeEach(() => {
    viewport = { x: 0, y: 0, zoom: 1 };
    mockGetViewport.mockClear();
    mockSetViewport.mockClear();

    nowMs = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => nowMs);

    rafQueue = [];
    nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });

    container = document.createElement("div");
    pane = document.createElement("div");
    pane.className = "react-flow__pane";
    container.appendChild(pane);
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it("caps post-mouseup momentum distance on fast flicks", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothPan({ containerRef, onMoveEnd }));

    pane.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 100, clientY: 100 }),
    );

    // Rapid high-velocity drag: 60 px per 10 ms = 6 px/ms (= 100 px/frame uncapped)
    for (let i = 1; i <= 5; i++) {
      nowMs += 10;
      window.dispatchEvent(
        createPointerEvent("pointermove", {
          clientX: 100 + i * 60,
          clientY: 100,
        }),
      );
      if (rafQueue.length > 0) {
        flushFrame(0);
      }
    }

    const dragEndX = viewport.x;
    expect(dragEndX).toBe(300);

    // Release immediately after fast move
    nowMs += 4;
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 400, clientY: 100 }),
    );

    drainAllFrames(16.67);

    const postReleaseDistance = viewport.x - dragEndX;
    expect(postReleaseDistance).toBeGreaterThan(0);
    expect(postReleaseDistance).toBeLessThanOrEqual(MAX_MOMENTUM_DISTANCE);
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
    expect(onMoveEnd).toHaveBeenCalledWith(null, viewport);
  });

  it("stops immediately without momentum when pointer pauses before mouse up", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothPan({ containerRef, onMoveEnd }));

    pane.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 0, clientY: 0 }),
    );

    nowMs += 10;
    window.dispatchEvent(
      createPointerEvent("pointermove", { clientX: 80, clientY: 40 }),
    );
    flushFrame(0);
    expect(viewport).toEqual({ x: 80, y: 40, zoom: 1 });

    // User holds mouse still for 80ms before releasing
    nowMs += 80;
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 80, clientY: 40 }),
    );

    expect(rafQueue).toHaveLength(0);
    expect(viewport).toEqual({ x: 80, y: 40, zoom: 1 });
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
    expect(onMoveEnd).toHaveBeenCalledWith(null, { x: 80, y: 40, zoom: 1 });
  });

  it("discards stale velocity after a mid-drag pause", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothPan({ containerRef, onMoveEnd }));

    pane.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 0, clientY: 0 }),
    );

    // Fast initial move
    nowMs += 10;
    window.dispatchEvent(
      createPointerEvent("pointermove", { clientX: 200, clientY: 0 }),
    );
    flushFrame(0);

    // Pause mid-drag for 120ms, then tiny 2px nudge and immediate release
    nowMs += 120;
    window.dispatchEvent(
      createPointerEvent("pointermove", { clientX: 202, clientY: 0 }),
    );
    nowMs += 10;
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 202, clientY: 0 }),
    );

    drainAllFrames(16.67);

    // Post-release movement should be tiny (from the 2px nudge), not from the 200px flick
    expect(viewport.x - 202).toBeLessThan(5);
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
  });

  it("keeps post-mouseup glide bounded consistently at 120Hz", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothPan({ containerRef, onMoveEnd }));

    pane.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 0, clientY: 0 }),
    );
    for (let i = 1; i <= 5; i++) {
      nowMs += 8.33;
      window.dispatchEvent(
        createPointerEvent("pointermove", {
          clientX: i * 50,
          clientY: i * 50,
        }),
      );
      if (rafQueue.length > 0) flushFrame(0);
    }

    const dragEndX = viewport.x;
    const dragEndY = viewport.y;

    nowMs += 4;
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 250, clientY: 250 }),
    );

    drainAllFrames(8.33);

    const postReleaseDist = Math.hypot(
      viewport.x - dragEndX,
      viewport.y - dragEndY,
    );
    expect(postReleaseDist).toBeGreaterThan(0);
    expect(postReleaseDist).toBeLessThanOrEqual(MAX_MOMENTUM_DISTANCE);
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
  });

  it("ignores clicks below the drag threshold and non-pane targets", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothPan({ containerRef, onMoveEnd }));

    // Click on pane below threshold
    pane.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 50, clientY: 50 }),
    );
    nowMs += 10;
    window.dispatchEvent(
      createPointerEvent("pointermove", { clientX: 52, clientY: 51 }),
    );
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 52, clientY: 51 }),
    );

    expect(mockSetViewport).not.toHaveBeenCalled();
    expect(onMoveEnd).not.toHaveBeenCalled();

    // Drag starting on non-pane element
    const node = document.createElement("div");
    node.className = "react-flow__node";
    container.appendChild(node);
    node.dispatchEvent(
      createPointerEvent("pointerdown", { clientX: 10, clientY: 10 }),
    );
    nowMs += 10;
    window.dispatchEvent(
      createPointerEvent("pointermove", { clientX: 100, clientY: 100 }),
    );
    window.dispatchEvent(
      createPointerEvent("pointerup", { clientX: 100, clientY: 100 }),
    );

    expect(mockSetViewport).not.toHaveBeenCalled();
    expect(onMoveEnd).not.toHaveBeenCalled();
  });
});
