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

describe("Menubar Studio primitive & compiler", () => {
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

  it("builds default composable Menubar tree, renders triggers, and supports selection", () => {
    const built = buildDefaultStudioNode({
      id: "mb-1",
      name: "Menubar",
      componentType: "menubar",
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

    const menubarEl = container.querySelector('[data-slot="menubar"]');
    expect(menubarEl).toBeTruthy();
    if (!(menubarEl instanceof HTMLElement)) {
      throw new Error("Expected HTMLElement");
    }
    expect(container.textContent).toContain("File");
    expect(container.textContent).toContain("Edit");
    expect(container.textContent).toContain("View");

    fireEvent.click(menubarEl);
    expect(onSelectNode).toHaveBeenCalledWith("mb-1");
  });

  it("compiles Menubar with MenubarMenu, MenubarTrigger, MenubarContent, MenubarItem, MenubarShortcut, and MenubarCheckboxItem", () => {
    const built = buildDefaultStudioNode({
      id: "mb-2",
      name: "Menubar",
      componentType: "menubar",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const root = buildDefaultPageStudioRoot("MenubarTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }

    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/menubar-test",
      compName: "MenubarTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/menubar");
    expect(uiCode).toContain("<Menubar>");
    expect(uiCode).toContain("<MenubarMenu>");
    expect(uiCode).toContain("<MenubarTrigger>");
    expect(uiCode).toContain("<MenubarContent>");
    expect(uiCode).toContain("<MenubarItem>");
    expect(uiCode).toContain("<MenubarShortcut>⌘T</MenubarShortcut>");
    expect(uiCode).toContain("<MenubarSeparator />");
    expect(uiCode).toContain("<MenubarCheckboxItem checked>");
  });
});
