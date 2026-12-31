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

import {
  useSmoothWheelZoom,
  MAX_WHEEL_PAN_PER_GESTURE,
} from "../useSmoothWheelZoom";

function createWheelEvent({
  deltaX = 0,
  deltaY = 0,
  deltaMode = 0,
  ctrlKey = false,
}: {
  deltaX?: number;
  deltaY?: number;
  deltaMode?: number;
  ctrlKey?: boolean;
}): WheelEvent {
  return new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    deltaX,
    deltaY,
    deltaMode,
    ctrlKey,
  });
}

describe("useSmoothWheelZoom - swipe pan limits", () => {
  let container: HTMLDivElement;
  let nowMs: number;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;

  const flushFrames = () => {
    while (rafQueue.length > 0) {
      const pending = [...rafQueue];
      rafQueue = [];
      for (const item of pending) {
        item.cb(nowMs);
      }
    }
  };

  beforeEach(() => {
    vi.useFakeTimers();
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
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("caps a fast trackpad swipe with long OS momentum tail to MAX_WHEEL_PAN_PER_GESTURE", () => {
    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef, onMoveEnd }));

    // Simulate 40 consecutive frames of aggressive horizontal swipe + OS inertia (4800px raw)
    for (let i = 0; i < 40; i++) {
      nowMs += 16;
      container.dispatchEvent(createWheelEvent({ deltaX: 120, deltaY: 0 }));
      flushFrames();
    }

    const totalMoved = Math.abs(viewport.x);
    expect(totalMoved).toBeGreaterThan(0);
    expect(totalMoved).toBeLessThanOrEqual(MAX_WHEEL_PAN_PER_GESTURE);

    vi.advanceTimersByTime(200);
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
  });

  it("clamps line-mode (deltaMode=1) wheel spikes so a single event cannot jump far", () => {
    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    container.dispatchEvent(
      createWheelEvent({ deltaX: 50, deltaY: 0, deltaMode: 1 }),
    );
    flushFrames();

    expect(Math.abs(viewport.x)).toBeLessThanOrEqual(20);
  });

  it("resets gesture budget after a pause so subsequent intentional swipes still work", () => {
    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    // First aggressive swipe hits the per-gesture cap
    for (let i = 0; i < 30; i++) {
      nowMs += 16;
      container.dispatchEvent(createWheelEvent({ deltaX: 100, deltaY: 0 }));
      flushFrames();
    }
    const afterFirstSwipe = viewport.x;
    expect(Math.abs(afterFirstSwipe)).toBeLessThanOrEqual(
      MAX_WHEEL_PAN_PER_GESTURE,
    );

    // Pause > 150ms, then start a second swipe
    nowMs += 200;
    vi.advanceTimersByTime(200);

    nowMs += 16;
    container.dispatchEvent(createWheelEvent({ deltaX: 30, deltaY: 0 }));
    flushFrames();

    expect(viewport.x).toBeLessThan(afterFirstSwipe);
  });

  it("allows smooth small trackpad adjustments without premature clipping", () => {
    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    for (let i = 0; i < 5; i++) {
      nowMs += 16;
      container.dispatchEvent(createWheelEvent({ deltaX: 10, deltaY: 5 }));
      flushFrames();
    }

    // 5 frames * (10 * 0.6, 5 * 0.6) = (-30, -15)
    expect(viewport.x).toBeCloseTo(-30, 5);
    expect(viewport.y).toBeCloseTo(-15, 5);
  });
});

describe("useSmoothWheelZoom - zooming and pinching over nodes", () => {
  let container: HTMLDivElement;
  let nowMs: number;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;

  const flushFrames = (maxSteps = 40) => {
    let steps = 0;
    while (rafQueue.length > 0 && steps < maxSteps) {
      steps++;
      nowMs += 16;
      const pending = [...rafQueue];
      rafQueue = [];
      for (const item of pending) {
        item.cb(nowMs);
      }
    }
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
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it("zooms on trackpad pinch (ctrlKey) even when pointer is over a .nowheel element inside a node", () => {
    const nodeEl = document.createElement("div");
    nodeEl.className = "react-flow__node nowheel";
    const innerEl = document.createElement("span");
    nodeEl.appendChild(innerEl);
    container.appendChild(nodeEl);

    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    innerEl.dispatchEvent(
      createWheelEvent({ deltaY: -20, ctrlKey: true }),
    );
    flushFrames();

    expect(viewport.zoom).toBeGreaterThan(1);
  });

  it("zooms on trackpad pinch (ctrlKey) even over an overflowing scrollable list inside a node", () => {
    const scrollBox = document.createElement("div");
    scrollBox.style.overflowY = "auto";
    Object.defineProperty(scrollBox, "scrollHeight", { value: 400 });
    Object.defineProperty(scrollBox, "clientHeight", { value: 200 });
    const row = document.createElement("div");
    scrollBox.appendChild(row);
    container.appendChild(scrollBox);

    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    row.dispatchEvent(createWheelEvent({ deltaY: -20, ctrlKey: true }));
    flushFrames();

    expect(viewport.zoom).toBeGreaterThan(1);
  });

  it("does not zoom on pinch inside [data-prevent-zoom] or [role='dialog']", () => {
    const preventBox = document.createElement("div");
    preventBox.setAttribute("data-prevent-zoom", "true");
    const child = document.createElement("div");
    preventBox.appendChild(child);
    container.appendChild(preventBox);

    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    child.dispatchEvent(createWheelEvent({ deltaY: -20, ctrlKey: true }));
    flushFrames();

    expect(viewport.zoom).toBe(1);
  });

  it("zooms on mouse wheel over non-overflowing node content, while keeping non-ctrl wheel blocked on .nowheel", () => {
    const nodeBody = document.createElement("div");
    nodeBody.style.overflowY = "auto";
    Object.defineProperty(nodeBody, "scrollHeight", { value: 120 });
    Object.defineProperty(nodeBody, "clientHeight", { value: 200 });
    container.appendChild(nodeBody);

    const noWheelInput = document.createElement("div");
    noWheelInput.className = "nowheel";
    container.appendChild(noWheelInput);

    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef }));

    noWheelInput.dispatchEvent(createWheelEvent({ deltaY: -100 }));
    flushFrames();
    expect(viewport.zoom).toBe(1);

    nodeBody.dispatchEvent(createWheelEvent({ deltaY: -100 }));
    flushFrames();
    expect(viewport.zoom).toBeGreaterThan(1);
  });

  it("zooms on 2-finger touch pinch over a node", () => {
    const nodeEl = document.createElement("div");
    nodeEl.className = "react-flow__node";
    container.appendChild(nodeEl);

    const onMoveEnd = vi.fn();
    const containerRef = { current: container };
    renderHook(() => useSmoothWheelZoom({ containerRef, onMoveEnd }));

    const createTouchEvent = (
      type: string,
      points: Array<{ clientX: number; clientY: number }>,
    ) => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
      Object.defineProperty(ev, "touches", {
        value: points.map((p, idx) => ({
          identifier: idx,
          target: nodeEl,
          clientX: p.clientX,
          clientY: p.clientY,
        })),
      });
      return ev;
    };

    nodeEl.dispatchEvent(
      createTouchEvent("touchstart", [
        { clientX: 150, clientY: 200 },
        { clientX: 250, clientY: 200 },
      ]),
    );
    nodeEl.dispatchEvent(
      createTouchEvent("touchmove", [
        { clientX: 100, clientY: 200 },
        { clientX: 300, clientY: 200 },
      ]),
    );

    expect(viewport.zoom).toBeCloseTo(2, 5);

    nodeEl.dispatchEvent(createTouchEvent("touchend", []));
    expect(onMoveEnd).toHaveBeenCalledTimes(1);
  });
});
