import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { StudioDesignStage } from "../StudioDesignStage";
import { resolveNextjsSegmentChain } from "../studioLayoutUtils";

function mockRect(
  el: Element,
  rect: { left: number; top: number; width: number; height: number },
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
}

describe("StudioEditorOverlay & coordinate mapping", () => {
  const webAppNode: BackendNode = {
    id: "webapp-1",
    type: "webApp",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "App" },
  };

  const baseRoot = buildDefaultPageStudioRoot("Home", false);
  const heroBtn = buildDefaultStudioNode({
    id: "hero-btn",
    name: "HeroCTA",
    componentType: "button",
  });
  heroBtn.label = "Get Started";

  const pageNode: BackendNode = {
    id: "page-home",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "/",
      studioSchemaVersion: 2,
      studioRoot: insertStudioNode(baseRoot, baseRoot.id, heroBtn, 0),
    },
  };

  const allNodes = [webAppNode, pageNode];
  const allEdges: BackendEdge[] = [];
  const chain = resolveNextjsSegmentChain(pageNode, webAppNode, allNodes, allEdges);

  beforeEach(() => {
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

  it("renders data-artboard-id, data-node-id, and legacy data-brick-id on studio nodes", () => {
    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={pageNode.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId="hero-btn"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const btnEl = container.querySelector('[data-node-id="hero-btn"]') as HTMLElement;
    expect(btnEl).toBeTruthy();
    expect(btnEl.getAttribute("data-artboard-id")).toBe("single-desktop");
    expect(btnEl.getAttribute("data-brick-id")).toBe("hero-btn");
    expect(btnEl.getAttribute("data-studio-node-type")).toBe("component");
  });

  it("maps selection & hover coordinates relative to the scrollable stage viewport", async () => {
    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={pageNode.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId="hero-btn"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 700 });
    mockRect(stageEl, { left: 200, top: 100, width: 1000, height: 700 });

    const btnEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="hero-btn"]',
    )!;
    mockRect(btnEl, { left: 350, top: 220, width: 140, height: 36 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-hero-btn");
    expect(selectionOverlay.style.transform).toBe("translate3d(150px, 120px, 0)");
    expect(selectionOverlay.style.width).toBe("140px");
    expect(selectionOverlay.style.height).toBe("36px");

    // Simulate stage scroll moving the node up/left without scrollLeft/scrollTop math
    mockRect(btnEl, { left: 310, top: 180, width: 140, height: 36 });
    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(selectionOverlay.style.transform).toBe("translate3d(110px, 80px, 0)");
  });

  it("renders separate overlay outlines on every artboard in All Breakpoints mode", async () => {
    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={pageNode.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId="hero-btn"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /All Breakpoints/i }));

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1400 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
    mockRect(stageEl, { left: 0, top: 0, width: 1400, height: 800 });

    const desktopEl = container.querySelector(
      '[data-artboard-id="multi-desktop"][data-node-id="hero-btn"]',
    )!;
    const tabletEl = container.querySelector(
      '[data-artboard-id="multi-tablet"][data-node-id="hero-btn"]',
    )!;
    const mobileEl = container.querySelector(
      '[data-artboard-id="multi-mobile"][data-node-id="hero-btn"]',
    )!;

    mockRect(desktopEl, { left: 40, top: 60, width: 120, height: 36 });
    mockRect(tabletEl, { left: 540, top: 60, width: 120, height: 36 });
    mockRect(mobileEl, { left: 1040, top: 60, width: 120, height: 36 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(screen.getByTestId("overlay-selection-multi-desktop-hero-btn").style.transform).toBe(
      "translate3d(40px, 60px, 0)",
    );
    expect(screen.getByTestId("overlay-selection-multi-tablet-hero-btn").style.transform).toBe(
      "translate3d(540px, 60px, 0)",
    );
    expect(screen.getByTestId("overlay-selection-multi-mobile-hero-btn").style.transform).toBe(
      "translate3d(1040px, 60px, 0)",
    );
  });

  it("hides selection/hover overlays and inline rings in Device Preview and disables node selection", async () => {
    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={pageNode.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId="hero-btn"
        activeOverlayNodeId={null}
        viewport="mobile"
        devicePreview
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={onSelectNode}
        onUpdateNode={vi.fn()}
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

    const deviceClip = container.querySelector('[data-device-viewport-clip="true"]')!;
    mockRect(deviceClip, { left: 300, top: 120, width: 390, height: 500 });

    const btnEl = container.querySelector(
      '[data-artboard-id="device"][data-node-id="hero-btn"]',
    )!;
    mockRect(btnEl, { left: 340, top: 600, width: 140, height: 40 });

    await act(async () => {
      fireEvent.scroll(deviceClip);
      await new Promise((r) => setTimeout(r, 10));
    });

    // StudioEditorOverlay & inline rings & Inline Rings toggle are hidden in devicePreview
    expect(screen.queryByTestId("studio-editor-overlay")).toBeNull();
    expect(screen.queryByTestId("overlay-selection-device-hero-btn")).toBeNull();
    expect(btnEl.querySelector(".ring-2.ring-violet-500")).toBeNull();
    expect(screen.queryByRole("button", { name: /Inline Rings/i })).toBeNull();

    // Hovering and clicking inside devicePreview never triggers editor selection
    fireEvent.mouseOver(btnEl);
    fireEvent.click(btnEl);
    fireEvent.click(stageEl);
    expect(onSelectNode).not.toHaveBeenCalled();
    expect(screen.queryByTestId("overlay-hover-device-hero-btn")).toBeNull();
  });
});
