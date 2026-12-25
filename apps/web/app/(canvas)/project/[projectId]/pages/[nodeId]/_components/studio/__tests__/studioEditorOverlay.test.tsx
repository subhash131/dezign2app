import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import {
  StudioComponentNode,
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

  it("fits the selection overlay to the inner rendered card element while keeping parent frame bounds intact", async () => {
    const cardRoot = buildDefaultPageStudioRoot("Signup", false);
    const cardNode = buildDefaultStudioNode({
      id: "signup-card",
      name: "Signup Card",
      componentType: "card",
    });
    cardNode.style = { padding: "16" };
    const tree = insertStudioNode(cardRoot, cardRoot.id, cardNode, 0);
    const cardPageNode: BackendNode = {
      id: "page-signup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/signup",
        studioSchemaVersion: 2,
        studioRoot: tree,
      },
    };
    const cardChain = resolveNextjsSegmentChain(
      cardPageNode,
      webAppNode,
      [webAppNode, cardPageNode],
      allEdges,
    );

    const { container, rerender } = render(
      <StudioDesignStage
        activeTargetNode={cardPageNode}
        segmentChain={cardChain}
        studioRoot={tree}
        childPagesForLayout={[]}
        selectedNodeId="signup-card"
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
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1200 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
    mockRect(stageEl, { left: 0, top: 0, width: 1200, height: 800 });

    const rootEl = container.querySelector(
      `[data-artboard-id="single-desktop"][data-node-id="${tree.id}"]`,
    )!;
    const cardWrapperEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="signup-card"]',
    ) as HTMLElement;
    const brickWrapperEl = cardWrapperEl.querySelector(
      '[data-studio-brick-root="true"]',
    ) as HTMLElement;
    const cardVisualEl = brickWrapperEl.querySelector('[data-slot="card"]') as HTMLElement;

    // Card's own outer wrapper keeps its padding untouched
    expect(cardWrapperEl.style.padding).toBe("64px");
    expect(cardVisualEl.style.padding).toBe("");

    mockRect(rootEl, { left: 0, top: 0, width: 1100, height: 700 });
    mockRect(cardWrapperEl, { left: 20, top: 20, width: 1000, height: 500 });
    mockRect(brickWrapperEl, { left: 84, top: 84, width: 872, height: 372 });
    mockRect(cardVisualEl, { left: 96, top: 96, width: 848, height: 348 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const cardOverlay = screen.getByTestId("overlay-selection-single-desktop-signup-card");
    expect(cardOverlay.style.transform).toBe("translate3d(96px, 96px, 0)");
    expect(cardOverlay.style.width).toBe("848px");
    expect(cardOverlay.style.height).toBe("348px");

    // Selecting the parent frame must measure rootEl, not the child card's visual bounds
    rerender(
      <StudioDesignStage
        activeTargetNode={cardPageNode}
        segmentChain={cardChain}
        studioRoot={tree}
        childPagesForLayout={[]}
        selectedNodeId={tree.id}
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

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const rootOverlay = screen.getByTestId(`overlay-selection-single-desktop-${tree.id}`);
    expect(rootOverlay.style.transform).toBe("translate3d(0px, 0px, 0)");
    expect(rootOverlay.style.width).toBe("1100px");
    expect(rootOverlay.style.height).toBe("700px");
  });

  it("keeps input placeholders clean and shows 2 prop mappings + a more button in the hover/selection header", async () => {
    const inpRoot = buildDefaultPageStudioRoot("Login", false);
    const emailInp = buildDefaultStudioNode({
      id: "email-inp",
      name: "EmailInput",
      componentType: "input",
    }) as StudioComponentNode;
    emailInp.label = "Email";
    emailInp.placeholder = "Search...";
    emailInp.bindings = {
      value: { kind: "state", stateName: "email", sourceType: "local" },
      disabled: { kind: "state", stateName: "loading", sourceType: "local" },
    };
    emailInp.eventBindings = {
      change: { event: "change", targetKind: "action", actionId: "act-1", actionName: "onEmail" },
    };

    const tree = insertStudioNode(inpRoot, inpRoot.id, emailInp, 0);
    const loginPageNode: BackendNode = {
      id: "page-login",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "/login",
        studioSchemaVersion: 2,
        studioRoot: tree,
      },
    };
    const loginChain = resolveNextjsSegmentChain(
      loginPageNode,
      webAppNode,
      [webAppNode, loginPageNode],
      allEdges,
    );

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={loginPageNode}
        segmentChain={loginChain}
        studioRoot={tree}
        childPagesForLayout={[]}
        selectedNodeId="email-inp"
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

    // Input placeholder stays clean without ({email})
    const inputEl = container.querySelector("input") as HTMLInputElement;
    expect(inputEl.placeholder).toBe("Search...");

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 700 });
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 700 });

    const inpWrap = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="email-inp"]',
    )!;
    mockRect(inpWrap, { left: 50, top: 80, width: 280, height: 36 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selOverlay = screen.getByTestId("overlay-selection-single-desktop-email-inp");
    expect(selOverlay).toHaveTextContent("value→email");
    expect(selOverlay).toHaveTextContent("disabled→loading");
    expect(selOverlay).not.toHaveTextContent("on:change→onEmail");

    const moreBtn = within(selOverlay).getByText("+1 more");
    fireEvent.click(moreBtn);
    expect(selOverlay).toHaveTextContent("Mappings (3)");
    expect(selOverlay).toHaveTextContent("on:change");
  });
});
