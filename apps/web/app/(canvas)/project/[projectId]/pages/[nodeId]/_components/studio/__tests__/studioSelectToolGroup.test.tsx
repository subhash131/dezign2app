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

describe("Select composable tool group, selection & compiler", () => {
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

  it("groups Select and its sub-components under a Select tool group in the palette", () => {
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

    const selectGroup = container.querySelector('[data-tool-group="select"]');
    expect(selectGroup).toBeInTheDocument();
    if (!(selectGroup instanceof HTMLElement)) {
      throw new Error("Expected select tool group");
    }
    expect(within(selectGroup).getAllByText("Select").length).toBeGreaterThanOrEqual(2);
    expect(within(selectGroup).getByText("Select Trigger")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Value")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Content")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Group")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Label")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Item")).toBeInTheDocument();
    expect(within(selectGroup).getByText("Select Separator")).toBeInTheDocument();

    fireEvent.click(within(selectGroup).getByText("Select Item"));
    expect(onInsertComponent).toHaveBeenCalledWith("select-item");
  });

  it("builds composable Select, toggles inline dropdown on trigger click, and allows selecting sub-parts", () => {
    const built = buildDefaultStudioNode({
      id: "sel-1",
      name: "Theme",
      componentType: "select",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const selectNode: StudioComponentNode = built;

    const triggerNode = selectNode.slots?.trigger?.children[0];
    if (!triggerNode || triggerNode.nodeType !== "component") {
      throw new Error("Expected select-trigger node");
    }
    expect(triggerNode.componentType).toBe("select-trigger");

    const valueNode = triggerNode.slots?.content?.children[0];
    if (!valueNode || valueNode.nodeType !== "component") {
      throw new Error("Expected select-value node");
    }
    expect(valueNode.componentType).toBe("select-value");

    const contentNode = selectNode.slots?.content?.children[0];
    if (!contentNode || contentNode.nodeType !== "component") {
      throw new Error("Expected select-content node");
    }
    expect(contentNode.componentType).toBe("select-content");

    const groupNode = contentNode.slots?.content?.children[0];
    if (!groupNode || groupNode.nodeType !== "component") {
      throw new Error("Expected select-group node");
    }
    const firstItem = groupNode.slots?.content?.children[1];
    if (!firstItem || firstItem.nodeType !== "component") {
      throw new Error("Expected select-item node");
    }
    expect(firstItem.componentType).toBe("select-item");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={selectNode}
        viewport="desktop"
        selectedNodeId={triggerNode.id}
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

    const triggerWrapper = container.querySelector(`[data-node-id="${triggerNode.id}"]`) as HTMLElement;
    expect(triggerWrapper).toBeTruthy();
    expect(triggerWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    // Closed by default in edit mode; clicking trigger selects it and opens inline dropdown
    expect(container.querySelector(`[data-node-id="${firstItem.id}"]`)).toBeNull();
    const triggerEl = triggerWrapper.querySelector('[data-slot="select-trigger"]') as HTMLElement;
    expect(triggerEl).toBeTruthy();
    fireEvent.click(triggerEl);
    expect(onSelectNode).toHaveBeenCalledWith(triggerNode.id);

    fireEvent.click(screen.getByText("Select an option"));
    expect(onSelectNode).toHaveBeenCalledWith(valueNode.id);

    const itemWrapper = container.querySelector(`[data-node-id="${firstItem.id}"]`) as HTMLElement;
    expect(itemWrapper).toBeTruthy();
    fireEvent.click(itemWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(firstItem.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Select", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const selectNode = buildDefaultStudioNode({
      id: "sel-main",
      name: "Theme",
      componentType: "select",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, selectNode, 0);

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
        selectedNodeId="sel-main"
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

    const selEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="sel-main"]',
    )!;
    mockRect(selEl, { left: 40, top: 60, width: 220, height: 48 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-sel-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectLabel, and SelectItem cleanly", () => {
    const baseRoot = buildDefaultPageStudioRoot("Settings", false);
    const selectNode = buildDefaultStudioNode({
      id: "sel-theme",
      name: "Theme",
      componentType: "select",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, selectNode, 0);

    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/settings",
      compName: "SettingsPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("Select");
    expect(pageFile).toContain("SelectTrigger");
    expect(pageFile).toContain("SelectValue");
    expect(pageFile).toContain("SelectContent");
    expect(pageFile).toContain("SelectGroup");
    expect(pageFile).toContain("SelectLabel");
    expect(pageFile).toContain("SelectItem");
  });
});
