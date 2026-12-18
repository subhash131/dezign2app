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

describe("Sheet Studio primitive & compiler", () => {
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

  it("renders Sheet Style tab controls (side & showCloseButton) and compiles Sheet JSX", () => {
    const built = buildDefaultStudioNode({
      id: "sheet-1",
      name: "Sheet",
      componentType: "sheet",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      sheetSide: "left",
      showCloseButton: false,
    };

    const onUpdateNode = vi.fn();
    const { container, getByText } = render(
      <InspectorStyleTab
        selectedNode={built}
        isRootNode={false}
        isSidebarNode={false}
        effectiveBox={{ position: "relative", widthMode: "hug", heightMode: "hug" }}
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

    expect(container.textContent).toContain("Sheet");
    expect(container.textContent).toContain("Side");
    expect(container.textContent).toContain("Show Close Button");

    fireEvent.click(getByText("Bottom"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "sheet-1",
      expect.objectContaining({
        propMappings: expect.objectContaining({ sheetSide: "bottom" }),
      }),
    );

    const { container: previewContainer } = render(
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
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );
    expect(previewContainer.textContent).toContain("Sheet");

    const root = buildDefaultPageStudioRoot("SheetTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }
    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/sheet-test",
      compName: "SheetTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/sheet");
    expect(uiCode).toContain('<SheetContent side="left" showCloseButton={false}>');
  });
});
