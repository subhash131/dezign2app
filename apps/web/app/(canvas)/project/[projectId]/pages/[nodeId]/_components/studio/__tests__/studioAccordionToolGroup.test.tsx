import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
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

describe("Accordion composable tool group, selection & compiler", () => {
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

  it("groups Accordion and its sub-components under an Accordion tool group in the palette", () => {
    const root = buildDefaultPageStudioRoot("Home", false);
    const onInsertComponent = vi.fn();

    const { container } = render(
      <StudioLeftPanel
        studioRoot={root}
        selectedNodeId={root.id}
        activeTargetNodeId="page-home"
        isLayoutTarget={false}
        appRouterEntries={[]}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onInsertComponent={onInsertComponent}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onToggleNodeHidden={vi.fn()}
        onToggleNodeLocked={vi.fn()}
        onDeleteNode={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onOpenCreateCustomComponent={vi.fn()}
        onAddStackSection={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Assets" }));

    const accordionGroup = container.querySelector('[data-tool-group="accordion"]');
    expect(accordionGroup).toBeInTheDocument();
    if (!(accordionGroup instanceof HTMLElement)) {
      throw new Error("Expected accordion tool group");
    }
    expect(within(accordionGroup).getAllByText("Accordion").length).toBeGreaterThanOrEqual(2);
    expect(within(accordionGroup).getByText("Accordion Item")).toBeInTheDocument();
    expect(within(accordionGroup).getByText("Accordion Trigger")).toBeInTheDocument();
    expect(within(accordionGroup).getByText("Accordion Content")).toBeInTheDocument();

    fireEvent.click(within(accordionGroup).getByText("Accordion Trigger"));
    expect(onInsertComponent).toHaveBeenCalledWith("accordion-trigger");
  });

  it("builds composable Accordion and allows selecting AccordionTrigger with its own selection indicator", async () => {
    const built = buildDefaultStudioNode({
      id: "acc-1",
      name: "Accordion",
      componentType: "accordion",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const accordionNode: StudioComponentNode = built;

    const items = accordionNode.slots?.content?.children || [];
    expect(items.map((c) => (c.nodeType === "component" ? c.componentType : c.nodeType))).toEqual([
      "accordion-item",
      "accordion-item",
    ]);

    const firstItem = items[0]!;
    if (firstItem.nodeType !== "component") {
      throw new Error("Expected accordion-item node");
    }
    const firstTrigger = firstItem.slots?.content?.children[0];
    if (!firstTrigger || firstTrigger.nodeType !== "component") {
      throw new Error("Expected accordion-trigger node");
    }
    expect(firstTrigger.componentType).toBe("accordion-trigger");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={accordionNode}
        viewport="desktop"
        selectedNodeId={firstTrigger.id}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const triggerWrapper = container.querySelector(`[data-node-id="${firstTrigger.id}"]`) as HTMLElement;
    expect(triggerWrapper).toBeTruthy();
    expect(triggerWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    const secondItem = items[1]!;
    if (secondItem.nodeType !== "component") {
      throw new Error("Expected second accordion-item node");
    }
    const secondTrigger = secondItem.slots?.content?.children[0]!;
    const secondTriggerWrapper = container.querySelector(
      `[data-node-id="${secondTrigger.id}"]`,
    ) as HTMLElement;
    expect(secondTriggerWrapper).toBeTruthy();
    fireEvent.click(secondTriggerWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(secondTrigger.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Accordion and its sub-parts", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const accordionNode = buildDefaultStudioNode({
      id: "acc-main",
      name: "Accordion",
      componentType: "accordion",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, accordionNode, 0);

    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        studioRoot,
      },
    };
    const chain = resolveNextjsSegmentChain(pageNode, webAppNode, [webAppNode, pageNode], []);

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageNode}
        segmentChain={chain}
        studioRoot={studioRoot}
        childPagesForLayout={[]}
        selectedNodeId="acc-main"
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
    mockRect(stageEl, { left: 0, top: 0, width: 1000, height: 700 });

    const accEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="acc-main"]',
    )!;
    mockRect(accEl, { left: 40, top: 60, width: 400, height: 180 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-acc-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable Accordion, AccordionItem, AccordionTrigger, and AccordionContent cleanly", () => {
    const baseRoot = buildDefaultPageStudioRoot("FAQ", false);
    const accordionNode = buildDefaultStudioNode({
      id: "acc-faq",
      name: "Accordion",
      componentType: "accordion",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, accordionNode, 0);

    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/faq",
      compName: "FaqPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("Accordion");
    expect(pageFile).toContain("AccordionItem");
    expect(pageFile).toContain("AccordionTrigger");
    expect(pageFile).toContain("AccordionContent");
  });
});
