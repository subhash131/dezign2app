import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { InspectorStyleTab } from "../inspector/InspectorStyleTab";

describe("Resizable Studio primitive & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds default composable ResizablePanelGroup tree, renders panels & handle, and supports selection", () => {
    const built = buildDefaultStudioNode({
      id: "res-1",
      name: "Resizable Panel Group",
      componentType: "resizable-panel-group",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={built.id}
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

    const groupEl = container.querySelector('[data-slot="resizable-panel-group"]');
    expect(groupEl).toBeTruthy();
    if (!(groupEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(groupEl.getAttribute("data-orientation")).toBe("horizontal");
    expect(container.querySelectorAll('[data-slot="resizable-panel"]').length).toBe(2);
    expect(container.querySelector('[data-slot="resizable-handle"]')).toBeTruthy();

    fireEvent.click(groupEl);
    expect(onSelectNode).toHaveBeenCalledWith("res-1");
  });

  it("renders Style tab controls for ResizablePanelGroup and compiles Resizable JSX", () => {
    const built = buildDefaultStudioNode({
      id: "res-2",
      name: "Resizable Panel Group",
      componentType: "resizable-panel-group",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onUpdateNode = vi.fn();
    const { container, getByText } = render(
      <InspectorStyleTab
        selectedNode={built}
        isRootNode={false}
        isSidebarNode={false}
        effectiveBox={{ position: "relative", widthMode: "fill", heightMode: "hug" }}
        style={{}}
        allStateObjects={[]}
        appRouterEntries={[]}
        onSwitchToDataTab={vi.fn()}
        onUpdateNode={onUpdateNode}
        onPatchLayout={vi.fn()}
        onPatchStyle={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(container.textContent).toContain("Resizable Panel Group");
    expect(container.textContent).toContain("Orientation");
    fireEvent.click(getByText("Vertical"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "res-2",
      expect.objectContaining({
        propMappings: expect.objectContaining({ orientation: "vertical" }),
      }),
    );

    const root = buildDefaultPageStudioRoot("ResizableTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/resizable-test",
      compName: "ResizableTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/resizable");
    expect(uiCode).toContain("<ResizablePanelGroup");
    expect(uiCode).toContain('direction="horizontal"');
    expect(uiCode).toContain("<ResizablePanel defaultSize={50}>");
    expect(uiCode).toContain("<ResizableHandle withHandle />");
  });
});
