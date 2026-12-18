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

describe("Combobox composable tool group, selection & compiler", () => {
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

  it("groups Combobox and its sub-components under a Combobox tool group in the palette", () => {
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

    const comboboxGroup = container.querySelector('[data-tool-group="combobox"]');
    expect(comboboxGroup).toBeInTheDocument();
    if (!(comboboxGroup instanceof HTMLElement)) {
      throw new Error("Expected combobox tool group");
    }
    expect(within(comboboxGroup).getAllByText("Combobox").length).toBeGreaterThanOrEqual(2);
    expect(within(comboboxGroup).getByText("Combobox Input")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Content")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Empty")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox List")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Group")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Label")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Item")).toBeInTheDocument();
    expect(within(comboboxGroup).getByText("Combobox Separator")).toBeInTheDocument();

    fireEvent.click(within(comboboxGroup).getByText("Combobox Item"));
    expect(onInsertComponent).toHaveBeenCalledWith("combobox-item");
  });

  it("builds composable Combobox, toggles inline popup on input click, and allows selecting sub-parts", () => {
    const built = buildDefaultStudioNode({
      id: "cb-1",
      name: "Framework",
      componentType: "combobox",
    }) as StudioComponentNode;

    const inputNode = built.slots?.input?.children[0] as StudioComponentNode;
    expect(inputNode.componentType).toBe("combobox-input");

    const contentNode = built.slots?.content?.children[0] as StudioComponentNode;
    expect(contentNode.componentType).toBe("combobox-content");

    const listNode = contentNode.slots?.content?.children[1] as StudioComponentNode;
    expect(listNode.componentType).toBe("combobox-list");

    const firstItem = listNode.slots?.content?.children[0] as StudioComponentNode;
    expect(firstItem.componentType).toBe("combobox-item");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={inputNode.id}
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

    const inputWrapper = container.querySelector(`[data-node-id="${inputNode.id}"]`) as HTMLElement;
    expect(inputWrapper.querySelector(".ring-2.ring-violet-500")).toBeInTheDocument();

    // Closed by default in edit mode; clicking combobox-input toggles inline popup
    expect(container.querySelector(`[data-node-id="${firstItem.id}"]`)).toBeNull();
    const inputBox = inputWrapper.querySelector('[data-slot="combobox-input"]') as HTMLElement;
    fireEvent.click(inputBox);
    expect(onSelectNode).toHaveBeenCalledWith(inputNode.id);

    const itemWrapper = container.querySelector(`[data-node-id="${firstItem.id}"]`) as HTMLElement;
    expect(itemWrapper).toBeTruthy();
    fireEvent.click(itemWrapper);
    expect(onSelectNode).toHaveBeenCalledWith(firstItem.id);
  });

  it("renders purple selection indicator in StudioEditorOverlay for Combobox", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const baseRoot = buildDefaultPageStudioRoot("Home", false);
    const cbNode = buildDefaultStudioNode({
      id: "cb-main",
      name: "Framework",
      componentType: "combobox",
    });
    const studioRoot = insertStudioNode(baseRoot, baseRoot.id, cbNode, 0);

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
        selectedNodeId="cb-main"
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

    const cbEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="cb-main"]',
    )!;
    mockRect(cbEl, { left: 40, top: 60, width: 240, height: 36 });

    await act(async () => {
      fireEvent.scroll(stageEl);
      await new Promise((r) => setTimeout(r, 10));
    });

    const selectionOverlay = screen.getByTestId("overlay-selection-single-desktop-cb-main");
    expect(selectionOverlay).toBeInTheDocument();
    expect(selectionOverlay.className).toContain("border-violet-500");
  });

  it("compiles composable Combobox, ComboboxInput, ComboboxContent, ComboboxEmpty, ComboboxList, and ComboboxItem cleanly", () => {
    const root = buildDefaultPageStudioRoot("Frameworks", false);
    const cbNode = buildDefaultStudioNode({
      id: "cb-fw",
      name: "Framework",
      componentType: "combobox",
    }) as StudioComponentNode;
    cbNode.propMappings = { multiple: true, autoHighlight: true };
    const inputNode = cbNode.slots!.input!.children[0] as StudioComponentNode;
    inputNode.propMappings = { placeholder: "Select a framework", showClear: true, invalid: true };

    const studioRoot = insertStudioNode(root, root.id, cbNode, 0);
    const files = compileStudioTreeToFiles({
      rootFrame: studioRoot,
      outputDir: "app/frameworks",
      compName: "FrameworksPage",
    });
    const pageFile = files[files.length - 1]?.content ?? "";
    expect(pageFile).toContain("<Combobox multiple autoHighlight>");
    expect(pageFile).toContain('<ComboboxInput placeholder={"Select a framework"} showClear aria-invalid />');
    expect(pageFile).toContain("<ComboboxContent>");
    expect(pageFile).toContain("<ComboboxEmpty>");
    expect(pageFile).toContain("<ComboboxList>");
    expect(pageFile).toContain('<ComboboxItem value="next">');
  });
});
