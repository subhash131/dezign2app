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

describe("InputGroup composable tool group, selection & compiler", () => {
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

  it("groups InputGroup and its sub-components under an Input Group tool group in the palette", () => {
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

    const igGroup = container.querySelector('[data-tool-group="input-group"]');
    expect(igGroup).toBeInTheDocument();
    if (!(igGroup instanceof HTMLElement)) {
      throw new Error("Expected input-group tool group");
    }
    expect(within(igGroup).getAllByText("Input Group").length).toBeGreaterThanOrEqual(2);
    expect(within(igGroup).getByText("Input Group Input")).toBeInTheDocument();
    expect(within(igGroup).getByText("Input Group Textarea")).toBeInTheDocument();
    expect(within(igGroup).getByText("Input Group Addon")).toBeInTheDocument();
    expect(within(igGroup).getByText("Input Group Button")).toBeInTheDocument();
    expect(within(igGroup).getByText("Input Group Text")).toBeInTheDocument();

    fireEvent.click(within(igGroup).getByText("Input Group Button"));
    expect(onInsertComponent).toHaveBeenCalledWith("input-group-button");
  });

  it("builds composable InputGroup and allows selecting InputGroupInput, InputGroupAddon, and InputGroupText", () => {
    const built = buildDefaultStudioNode({
      id: "ig-1",
      name: "Input Group",
      componentType: "input-group",
    }) as StudioComponentNode;

    const inputNode = built.slots?.content?.children[0] as StudioComponentNode;
    expect(inputNode.componentType).toBe("input-group-input");

    const addonNode = built.slots?.content?.children[1] as StudioComponentNode;
    expect(addonNode.componentType).toBe("input-group-addon");

    const textNode = addonNode.slots?.content?.children[0] as StudioComponentNode;
    expect(textNode.componentType).toBe("input-group-text");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={addonNode.id}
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

    const addonWrapper = container.querySelector(`[data-node-id="${addonNode.id}"]`) as HTMLElement;
    expect(addonWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    const inputWrapper = container.querySelector(`[data-node-id="${inputNode.id}"]`) as HTMLElement;
    fireEvent.click(inputWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(inputNode.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for InputGroup", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const igNode = buildDefaultStudioNode({
      id: "ig-main",
      name: "Input Group",
      componentType: "input-group",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, igNode, 0);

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
        selectedNodeId="ig-main"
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

    const igEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="ig-main"]',
    )!;
    mockRect(igEl, { left: 40, top: 60, width: 260, height: 32 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-ig-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable InputGroup, InputGroupInput, InputGroupAddon, InputGroupButton, and InputGroupText cleanly", () => {
    const root = buildDefaultPageStudioRoot("Search", false);
    const igNode = buildDefaultStudioNode({
      id: "ig-search",
      name: "Search Group",
      componentType: "input-group",
    }) as StudioComponentNode;
    const addonNode = igNode.slots!.content!.children[1] as StudioComponentNode;
    const btnNode = buildDefaultStudioNode({
      id: "ig-btn",
      name: "Go",
      componentType: "input-group-button",
    }) as StudioComponentNode;
    btnNode.propMappings = { inputGroupButtonSize: "icon-xs" };
    btnNode.variant = "outline";
    addonNode.slots!.content!.children.push(btnNode);

    const studioRoot = insertStudioNode(root, root.id, igNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/search",
      compName: "SearchPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("<InputGroup>");
    expect(pageFile).toContain("<InputGroupInput");
    expect(pageFile).toContain('<InputGroupAddon align="inline-end">');
    expect(pageFile).toContain("<InputGroupText>");
    expect(pageFile).toContain('<InputGroupButton size="icon-xs" variant="outline">');
  });
});
