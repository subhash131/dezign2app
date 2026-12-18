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

describe("Alert composable tool group, selection & compiler", () => {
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

  it("groups Alert and its sub-components under an Alert tool group in the palette", () => {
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

    const alertGroup = container.querySelector('[data-tool-group="alert"]');
    expect(alertGroup).toBeInTheDocument();
    if (!(alertGroup instanceof HTMLElement)) {
      throw new Error("Expected alert tool group");
    }
    expect(within(alertGroup).getAllByText("Alert").length).toBeGreaterThanOrEqual(2);
    expect(within(alertGroup).getByText("Alert Title")).toBeInTheDocument();
    expect(within(alertGroup).getByText("Alert Description")).toBeInTheDocument();
    expect(within(alertGroup).getByText("Alert Action")).toBeInTheDocument();

    fireEvent.click(within(alertGroup).getByText("Alert Action"));
    expect(onInsertComponent).toHaveBeenCalledWith("alert-action");
  });

  it("builds composable Alert and allows selecting AlertTitle and AlertDescription", () => {
    const built = buildDefaultStudioNode({
      id: "al-1",
      name: "Alert",
      componentType: "alert",
    }) as StudioComponentNode;

    const titleNode = built.slots?.content?.children[0] as StudioComponentNode;
    const descNode = built.slots?.content?.children[1] as StudioComponentNode;
    expect(titleNode.componentType).toBe("alert-title");
    expect(descNode.componentType).toBe("alert-description");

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

    const descWrapper = container.querySelector(`[data-node-id="${descNode.id}"]`) as HTMLElement;
    fireEvent.click(descWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(descNode.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Alert", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const alertNode = buildDefaultStudioNode({
      id: "al-main",
      name: "Alert",
      componentType: "alert",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, alertNode, 0);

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
        selectedNodeId="al-main"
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

    const alEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="al-main"]',
    )!;
    mockRect(alEl, { left: 40, top: 60, width: 420, height: 56 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-al-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable Alert, AlertTitle, AlertDescription, and AlertAction cleanly", () => {
    const root = buildDefaultPageStudioRoot("Status", false);
    const alertNode = buildDefaultStudioNode({
      id: "al-status",
      name: "Status",
      componentType: "alert",
    }) as StudioComponentNode;
    alertNode.variant = "destructive";
    const actionNode = buildDefaultStudioNode({
      id: "al-act",
      name: "Action",
      componentType: "alert-action",
    }) as StudioComponentNode;
    alertNode.slots!.content!.children.push(actionNode);

    const studioRoot = insertStudioNode(root, root.id, alertNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/status",
      compName: "StatusPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain('<Alert variant="destructive">');
    expect(pageFile).toContain("<AlertTitle>");
    expect(pageFile).toContain("<AlertDescription>");
    expect(pageFile).toContain("<AlertAction>");
  });
});
