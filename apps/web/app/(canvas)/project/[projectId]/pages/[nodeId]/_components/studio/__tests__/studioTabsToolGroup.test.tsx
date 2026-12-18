/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import React from "react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
  type SectionComponentBinding,
  type StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { StudioBrickRenderer } from "../StudioBrickRenderer";
import { StudioNodeRenderer } from "../StudioNodeRenderer";

function toBinding(node: StudioComponentNode): SectionComponentBinding {
  return {
    id: node.id,
    name: node.name,
    componentType: node.componentType,
    label: node.label,
    variant: node.variant,
    description: node.description,
    propMappings: node.propMappings,
    interactionKind: node.interactionKind,
    stackTier: node.stackTier,
  };
}

describe("Studio Tabs Tool Group & Composable Tabs", () => {
  it("groups Tabs and all Tabs sub-components in StudioLeftPanel", () => {
    const root = buildDefaultPageStudioRoot("Home", false);
    const onInsertComponent = vi.fn();

    const { container } = render(
      <StudioLeftPanel
        studioRoot={root}
        selectedNodeId={null}
        activeTargetNodeId={root.id}
        isLayoutTarget={false}
        appRouterEntries={[]}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onInsertComponent={onInsertComponent}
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

    const tabsGroup = container.querySelector('[data-tool-group="tabs"]');
    if (!(tabsGroup instanceof HTMLElement)) {
      throw new Error("Expected tabs tool group element");
    }

    expect(within(tabsGroup).getAllByText("Tabs").length).toBeGreaterThanOrEqual(2);
    expect(within(tabsGroup).getByText("Tabs List")).toBeInTheDocument();
    expect(within(tabsGroup).getByText("Tabs Trigger")).toBeInTheDocument();
    expect(within(tabsGroup).getByText("Tabs Content")).toBeInTheDocument();

    fireEvent.click(within(tabsGroup).getByText("Tabs Trigger"));
    expect(onInsertComponent).toHaveBeenCalledWith("tabs-trigger");
  });

  it("builds composable Tabs and allows selecting individual TabsTrigger nodes on the canvas", () => {
    const builtTabs = buildDefaultStudioNode({
      id: "tabs-1",
      name: "Tabs",
      componentType: "tabs",
    });
    if (builtTabs.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const tabsNode: StudioComponentNode = builtTabs;

    const listChild = tabsNode.slots?.list?.children[0];
    if (!listChild || listChild.nodeType !== "component") {
      throw new Error("Expected tabs-list component node");
    }
    expect(listChild.componentType).toBe("tabs-list");
    expect(
      listChild.slots?.content?.children.map((c) =>
        c.nodeType === "component" ? c.componentType : c.nodeType,
      ),
    ).toEqual(["tabs-trigger", "tabs-trigger"]);
    expect(
      tabsNode.slots?.content?.children.map((c) =>
        c.nodeType === "component" ? c.componentType : c.nodeType,
      ),
    ).toEqual(["tabs-content", "tabs-content"]);

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioNodeRenderer
        node={tabsNode}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    expect(triggers).toHaveLength(2);
    expect(triggers[0]).toHaveTextContent("Overview");
    expect(triggers[1]).toHaveTextContent("Details");

    // Clicking the second TabsTrigger selects its StudioComponentNode and switches panel
    const secondTrigger = triggers[1];
    if (!secondTrigger) {
      throw new Error("Expected second tabs trigger");
    }
    fireEvent.click(secondTrigger);
    expect(onSelectNode).toHaveBeenCalledWith("tabs-1-trigger-2");
    expect(container.textContent).toContain("Details content");
  });

  it("supports line variant, vertical orientation, disabled trigger, and compiles to Next.js JSX", () => {
    const root = buildDefaultPageStudioRoot("Home", false);
    const builtTabsComp = buildDefaultStudioNode({
      id: "tabs-comp",
      name: "Tabs",
      componentType: "tabs",
    });
    if (builtTabsComp.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const tabsNode: StudioComponentNode = builtTabsComp;
    tabsNode.propMappings = { orientation: "vertical" };

    const listNode = tabsNode.slots?.list?.children[0];
    if (!listNode || listNode.nodeType !== "component") {
      throw new Error("Expected tabs-list component node");
    }
    listNode.propMappings = { variant: "line" };

    const secondTrigger = listNode.slots?.content?.children[1];
    if (!secondTrigger || secondTrigger.nodeType !== "component") {
      throw new Error("Expected tabs-trigger component node");
    }
    secondTrigger.propMappings = { value: "tab-2", disabled: true };

    const { container } = render(
      <StudioNodeRenderer
        node={tabsNode}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-slot="tabs"]')).toHaveAttribute(
      "data-orientation",
      "vertical",
    );
    expect(container.querySelector('[data-slot="tabs-list"]')).toHaveAttribute(
      "data-variant",
      "line",
    );
    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    expect(triggers[1]).toBeDisabled();

    // Also verify standalone sub-bricks render cleanly
    const standaloneTypes = ["tabs-list", "tabs-trigger", "tabs-content"] as const;
    for (const type of standaloneTypes) {
      const node = buildDefaultStudioNode({
        id: `standalone-${type}`,
        name: type,
        componentType: type,
      });
      if (node.nodeType !== "component") {
        throw new Error(`Expected component node for ${type}`);
      }
      const { container: c } = render(
        <StudioBrickRenderer binding={toBinding(node)} studioNode={node} devicePreview={true} />,
      );
      expect(c.querySelector(`[data-slot="${type}"]`)).not.toBeNull();
    }

    const withTabs = insertStudioNode(root, root.id, tabsNode);
    const files = compileStudioTreeToFiles({
      rootFrame: withTabs,
      outputDir: "app",
      compName: "HomePage",
    });
    const pageFile = files[files.length - 1]?.content || "";
    expect(pageFile).toContain("Tabs");
    expect(pageFile).toContain("TabsList");
    expect(pageFile).toContain("TabsTrigger");
    expect(pageFile).toContain("TabsContent");
    expect(pageFile).toContain('orientation="vertical"');
    expect(pageFile).toContain('variant="line"');
    expect(pageFile).toContain("disabled");
  });

  it("safely renders a TabsTrigger inserted inside Tabs outside TabsList without RovingFocusGroup error", () => {
    const root = buildDefaultPageStudioRoot("Home", false);
    const builtTabs = buildDefaultStudioNode({
      id: "tabs-safe",
      name: "Tabs",
      componentType: "tabs",
    });
    if (builtTabs.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const extraTrigger = buildDefaultStudioNode({
      id: "extra-trigger",
      name: "Extra Tab",
      componentType: "tabs-trigger",
    });
    let tree = insertStudioNode(root, root.id, builtTabs);
    tree = insertStudioNode(tree, builtTabs.slots!.list!.id, extraTrigger);

    const { container } = render(
      <StudioNodeRenderer
        node={tree}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const triggers = container.querySelectorAll('[data-slot="tabs-trigger"]');
    expect(triggers).toHaveLength(3);
  });

  it("allows editing a TabsTrigger label via double-click inline editing", () => {
    const builtTabs = buildDefaultStudioNode({
      id: "tabs-edit",
      name: "Tabs",
      componentType: "tabs",
    });
    if (builtTabs.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    const onUpdateNode = vi.fn();

    const { container } = render(
      <StudioNodeRenderer
        node={builtTabs}
        viewport="desktop"
        selectedNodeId="tabs-edit-trigger-1"
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={onUpdateNode}
      />,
    );

    const firstTrigger = container.querySelector('[data-slot="tabs-trigger"]');
    if (!firstTrigger) {
      throw new Error("Expected first tabs-trigger");
    }
    fireEvent.doubleClick(firstTrigger);

    const input = container.querySelector("input");
    if (!input) {
      throw new Error("Expected inline edit input after double-click");
    }
    expect(input).toHaveValue("Overview");

    fireEvent.change(input, { target: { value: "Summary" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onUpdateNode).toHaveBeenCalledWith(
      "tabs-edit-trigger-1",
      expect.objectContaining({
        label: "Summary",
        name: "Summary",
      }),
    );
  });
});
