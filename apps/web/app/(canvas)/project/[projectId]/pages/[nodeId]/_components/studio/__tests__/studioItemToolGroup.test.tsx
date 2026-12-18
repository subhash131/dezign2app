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

describe("Item composable tool group, selection & compiler", () => {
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

  it("groups Item and its sub-components under an Item tool group in the palette", () => {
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

    const itemGroup = container.querySelector('[data-tool-group="item"]');
    expect(itemGroup).toBeInTheDocument();
    if (!(itemGroup instanceof HTMLElement)) {
      throw new Error("Expected item tool group");
    }
    expect(within(itemGroup).getAllByText("Item").length).toBeGreaterThanOrEqual(2);
    expect(within(itemGroup).getByText("Item Group")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Separator")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Media")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Content")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Title")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Description")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Actions")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Header")).toBeInTheDocument();
    expect(within(itemGroup).getByText("Item Footer")).toBeInTheDocument();

    fireEvent.click(within(itemGroup).getByText("Item Title"));
    expect(onInsertComponent).toHaveBeenCalledWith("item-title");
  });

  it("builds composable Item and allows selecting ItemMedia, ItemContent, ItemTitle, and ItemActions", () => {
    const built = buildDefaultStudioNode({
      id: "itm-1",
      name: "Item",
      componentType: "item",
    }) as StudioComponentNode;

    const mediaNode = built.slots?.content?.children[0] as StudioComponentNode;
    const contentNode = built.slots?.content?.children[1] as StudioComponentNode;
    const actionsNode = built.slots?.content?.children[2] as StudioComponentNode;
    expect(mediaNode.componentType).toBe("item-media");
    expect(contentNode.componentType).toBe("item-content");
    expect(actionsNode.componentType).toBe("item-actions");

    const titleNode = contentNode.slots?.content?.children[0] as StudioComponentNode;
    expect(titleNode.componentType).toBe("item-title");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={titleNode.id}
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

    const titleWrapper = container.querySelector(`[data-node-id="${titleNode.id}"]`) as HTMLElement;
    expect(titleWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    const mediaWrapper = container.querySelector(`[data-node-id="${mediaNode.id}"]`) as HTMLElement;
    fireEvent.click(mediaWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(mediaNode.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Item", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const itemNode = buildDefaultStudioNode({
      id: "itm-main",
      name: "Item",
      componentType: "item",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, itemNode, 0);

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
        selectedNodeId="itm-main"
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

    const itmEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="itm-main"]',
    )!;
    mockRect(itmEl, { left: 40, top: 60, width: 420, height: 64 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-itm-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable ItemGroup, Item, ItemMedia, ItemContent, ItemTitle, ItemDescription, and ItemActions cleanly", () => {
    const root = buildDefaultPageStudioRoot("List", false);
    const groupNode = buildDefaultStudioNode({
      id: "itm-grp",
      name: "Items",
      componentType: "item-group",
    }) as StudioComponentNode;
    const firstItem = groupNode.slots!.content!.children[0] as StudioComponentNode;
    firstItem.variant = "muted";
    firstItem.propMappings = { itemSize: "sm" };

    const studioRoot = insertStudioNode(root, root.id, groupNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/list",
      compName: "ListPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("<ItemGroup>");
    expect(pageFile).toContain('<Item variant="muted" size="sm">');
    expect(pageFile).toContain('<ItemMedia variant="icon">');
    expect(pageFile).toContain("<ItemContent>");
    expect(pageFile).toContain("<ItemTitle>");
    expect(pageFile).toContain("<ItemDescription>");
    expect(pageFile).toContain("<ItemActions>");
  });
});
