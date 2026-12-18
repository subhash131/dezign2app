import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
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

describe("RadioGroup composable tool group, selection & compiler", () => {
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

  it("groups RadioGroup and RadioGroupItem under a Radio Group tool group in the palette", () => {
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

    const radioGroup = container.querySelector('[data-tool-group="radio-group"]');
    expect(radioGroup).toBeInTheDocument();
    if (!(radioGroup instanceof HTMLElement)) {
      throw new Error("Expected radio-group tool group");
    }
    expect(within(radioGroup).getAllByText("Radio Group").length).toBeGreaterThanOrEqual(2);
    expect(within(radioGroup).getByText("Radio Group Item")).toBeInTheDocument();

    fireEvent.click(within(radioGroup).getByText("Radio Group Item"));
    expect(onInsertComponent).toHaveBeenCalledWith("radio-group-item");
  });

  it("builds composable RadioGroup without extra label wrapper and allows selecting individual RadioGroupItem nodes", () => {
    const built = buildDefaultStudioNode({
      id: "rg-1",
      name: "Radio Group",
      componentType: "radio-group",
    }) as StudioComponentNode;

    const items = built.slots?.content?.children || [];
    expect(items.map((c) => (c.nodeType === "component" ? c.componentType : c.nodeType))).toEqual([
      "radio-group-item",
      "radio-group-item",
    ]);

    const firstItem = items[0] as StudioComponentNode;
    const secondItem = items[1] as StudioComponentNode;

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={firstItem.id}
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

    const firstWrapper = container.querySelector(`[data-node-id="${firstItem.id}"]`) as HTMLElement;
    expect(firstWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();
    expect(firstWrapper).toHaveTextContent("Option One");

    const secondWrapper = container.querySelector(`[data-node-id="${secondItem.id}"]`) as HTMLElement;
    const secondRadioEl = secondWrapper.querySelector('[data-slot="radio-group-item"]') as HTMLElement;
    fireEvent.click(secondRadioEl);
    expect(onSelectNode).toHaveBeenCalledWith(secondItem.id);
    expect(secondRadioEl.getAttribute("data-state")).toBe("checked");

    const extraItem = buildDefaultStudioNode({
      id: "rg-extra-1",
      name: "Radio Group Item",
      componentType: "radio-group-item",
    }) as StudioComponentNode;
    expect(extraItem.propMappings?.value).toBe("rg-extra-1");
    expect(extraItem.label).toBe("Option");
  });

  it("renders purple selection indicator in StudioEditorOverlay for RadioGroup", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const rgNode = buildDefaultStudioNode({
      id: "rg-main",
      name: "Radio Group",
      componentType: "radio-group",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, rgNode, 0);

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
        selectedNodeId="rg-main"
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

    const rgEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="rg-main"]',
    )!;
    mockRect(rgEl, { left: 40, top: 60, width: 220, height: 80 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-rg-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable RadioGroup and RadioGroupItem cleanly", () => {
    const root = buildDefaultPageStudioRoot("Plan", false);
    const rgNode = buildDefaultStudioNode({
      id: "rg-plan",
      name: "Plan",
      componentType: "radio-group",
    }) as StudioComponentNode;
    rgNode.propMappings = { defaultValue: "option-one", orientation: "horizontal" };
    const firstItem = rgNode.slots!.content!.children[0] as StudioComponentNode;
    firstItem.propMappings = { value: "option-one", invalid: true, disabled: true };

    const studioRoot = insertStudioNode(root, root.id, rgNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/plan",
      compName: "PlanPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain('<RadioGroup defaultValue="option-one" orientation="horizontal">');
    expect(pageFile).toContain('<RadioGroupItem value="option-one"');
    expect(pageFile).toContain('aria-invalid disabled />');
    expect(pageFile).toContain('Option One</Label>');
    expect(pageFile).toContain('<RadioGroupItem value="option-two"');
  });
});
