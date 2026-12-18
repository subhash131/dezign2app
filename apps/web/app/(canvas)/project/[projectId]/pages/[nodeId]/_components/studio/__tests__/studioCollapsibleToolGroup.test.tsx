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

describe("Collapsible composable tool group, selection & compiler", () => {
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

  it("groups Collapsible and its sub-components under a Collapsible tool group in the palette", () => {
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

    const collapsibleGroup = container.querySelector('[data-tool-group="collapsible"]');
    expect(collapsibleGroup).toBeInTheDocument();
    if (!(collapsibleGroup instanceof HTMLElement)) {
      throw new Error("Expected collapsible tool group");
    }
    expect(within(collapsibleGroup).getAllByText("Collapsible").length).toBeGreaterThanOrEqual(2);
    expect(within(collapsibleGroup).getByText("Collapsible Trigger")).toBeInTheDocument();
    expect(within(collapsibleGroup).getByText("Collapsible Content")).toBeInTheDocument();

    fireEvent.click(within(collapsibleGroup).getByText("Collapsible Trigger"));
    expect(onInsertComponent).toHaveBeenCalledWith("collapsible-trigger");

    fireEvent.click(within(collapsibleGroup).getByText("Collapsible Content"));
    expect(onInsertComponent).toHaveBeenCalledWith("collapsible-content");
  });

  it("builds composable Collapsible and allows selecting CollapsibleTrigger with its own purple selection indicator", async () => {
    const built = buildDefaultStudioNode({
      id: "col-1",
      name: "Collapsible",
      componentType: "collapsible",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const collapsibleNode: StudioComponentNode = built;

    const parts = collapsibleNode.slots?.content?.children || [];
    expect(parts.map((c) => (c.nodeType === "component" ? c.componentType : c.nodeType))).toEqual([
      "collapsible-trigger",
      "collapsible-content",
    ]);

    const triggerNode = parts[0]!;
    if (triggerNode.nodeType !== "component") {
      throw new Error("Expected collapsible-trigger node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={collapsibleNode}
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

    const triggerWrapper = container.querySelector(
      `[data-node-id="${triggerNode.id}"]`,
    ) as HTMLElement;
    expect(triggerWrapper).toBeTruthy();
    expect(triggerWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    fireEvent.click(triggerWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(triggerNode.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for CollapsibleTrigger", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const collapsibleNode = buildDefaultStudioNode({
      id: "col-main",
      name: "Collapsible",
      componentType: "collapsible",
    });
    if (collapsibleNode.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const triggerNode = collapsibleNode.slots?.content?.children[0];
    if (!triggerNode || triggerNode.nodeType !== "component") {
      throw new Error("Expected collapsible-trigger node");
    }
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, collapsibleNode, 0);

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
        selectedNodeId={triggerNode.id}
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

    const triggerEl = container.querySelector(
      `[data-artboard-id="single-desktop"][data-node-id="${triggerNode.id}"]`,
    )!;
    mockRect(triggerEl, { left: 40, top: 60, width: 400, height: 32 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId(
      `overlay-selection-single-desktop-${triggerNode.id}`,
    );
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable Collapsible, CollapsibleTrigger, and CollapsibleContent cleanly", () => {
    const baseRoot = buildDefaultPageStudioRoot("Details", false);
    const collapsibleNode = buildDefaultStudioNode({
      id: "col-details",
      name: "Collapsible",
      componentType: "collapsible",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, collapsibleNode, 0);

    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/details",
      compName: "DetailsPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("Collapsible");
    expect(pageFile).toContain("CollapsibleTrigger");
    expect(pageFile).toContain("CollapsibleContent");
  });

  it("auto-upgrades legacy Collapsible nodes so the title becomes a selectable CollapsibleTrigger", () => {
    const legacyCollapsible: StudioComponentNode = {
      id: "col-legacy",
      nodeType: "component",
      name: "Collapsible",
      label: "FAQ Toggle",
      componentType: "collapsible",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "expandable",
      stackTier: "flow",
      slots: {
        content: {
          id: "col-legacy-slot-content",
          nodeType: "frame",
          name: "Collapsible Content",
          label: "Collapsible Content",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 8 },
          children: [],
        },
      },
    };

    const onUpdateNode = vi.fn();
    render(
      <StudioNodeRenderer
        node={legacyCollapsible}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={onUpdateNode}
      />,
    );

    expect(onUpdateNode).toHaveBeenCalledTimes(1);
    const [updatedId, patch] = onUpdateNode.mock.calls[0]!;
    expect(updatedId).toBe("col-legacy");
    const upgradedChildren = patch.slots?.content?.children || [];
    expect(
      upgradedChildren.map((c: { nodeType: string; componentType?: string }) =>
        c.nodeType === "component" ? c.componentType : c.nodeType,
      ),
    ).toEqual(["collapsible-trigger", "collapsible-content"]);
    expect(upgradedChildren[0]?.label).toBe("FAQ Toggle");
  });
});
