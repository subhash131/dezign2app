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

  it("opens and toggles menubar-content when menubar-trigger is clicked in edit mode", () => {
    const built = buildDefaultStudioNode({
      id: "mb-edit",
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
        selectedNodeId={null}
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

    expect(container.querySelector('[data-slot="menubar-content"]')).toBeNull();

    const triggers = Array.from(container.querySelectorAll('[data-slot="menubar-trigger"]'));
    const fileTrigger = triggers.find((el) => el.textContent === "File");
    const editTrigger = triggers.find((el) => el.textContent === "Edit");
    expect(fileTrigger).toBeTruthy();
    expect(editTrigger).toBeTruthy();

    fireEvent.click(fileTrigger!);
    expect(onSelectNode).toHaveBeenCalledWith("mb-edit-menu-file-trigger");
    expect(container.querySelector('[data-slot="menubar-content"]')).toBeTruthy();
    expect(container.textContent).toContain("New Tab");
    expect(container.textContent).toContain("New Window");

    fireEvent.click(editTrigger!);
    expect(onSelectNode).toHaveBeenCalledWith("mb-edit-menu-edit-trigger");
    expect(container.textContent).toContain("Undo");
    expect(container.textContent).toContain("Redo");
    expect(container.textContent).not.toContain("New Tab");

    fireEvent.click(editTrigger!);
    expect(container.querySelector('[data-slot="menubar-content"]')).toBeNull();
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
