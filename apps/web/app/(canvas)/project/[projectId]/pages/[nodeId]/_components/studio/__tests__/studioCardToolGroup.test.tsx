/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import React from "react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  type SectionComponentBinding,
  type StudioComponentNode,
} from "@workspace/canvas";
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

describe("Studio Card Tool Group & Default Card Example", () => {
  it("groups Card and all Card sub-components in StudioLeftPanel", () => {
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

    const cardGroup = container.querySelector('[data-tool-group="card"]') as HTMLElement;
    expect(cardGroup).not.toBeNull();

    expect(within(cardGroup).getAllByText("Card").length).toBeGreaterThanOrEqual(2);
    expect(within(cardGroup).getByText("Card Header")).toBeInTheDocument();
    expect(within(cardGroup).getByText("Card Title")).toBeInTheDocument();
    expect(within(cardGroup).getByText("Card Description")).toBeInTheDocument();
    expect(within(cardGroup).getByText("Card Action")).toBeInTheDocument();
    expect(within(cardGroup).getByText("Card Content")).toBeInTheDocument();
    expect(within(cardGroup).getByText("Card Footer")).toBeInTheDocument();

    fireEvent.click(within(cardGroup).getByText("Card Action"));
    expect(onInsertComponent).toHaveBeenCalledWith("card-action");
  });

  it("builds and renders the default Card matching the shadcn Card example", () => {
    const cardNode = buildDefaultStudioNode({
      id: "card-1",
      name: "Card",
      componentType: "card",
    }) as StudioComponentNode;

    expect(cardNode.slots?.header?.children.map((c) => (c as StudioComponentNode).componentType)).toEqual([
      "card-title",
      "card-description",
      "card-action",
    ]);
    expect(cardNode.slots?.content?.children).toHaveLength(1);
    expect(cardNode.slots?.footer?.children).toHaveLength(1);
    expect((cardNode.slots?.footer?.children[0] as StudioComponentNode).componentType).toBe("button");

    const { container } = render(
      <StudioNodeRenderer
        node={cardNode}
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

    expect(container.querySelector('[data-slot="card"]')).toHaveAttribute("data-size", "default");
    expect(container.querySelector('[data-slot="card-header"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="card-title"]')).toHaveTextContent("Card Title");
    expect(container.querySelector('[data-slot="card-description"]')).toHaveTextContent("Card Description");
    const cardAction = container.querySelector('[data-slot="card-action"]') as HTMLElement;
    expect(cardAction).not.toBeNull();
    expect(within(cardAction).getByRole("button", { name: "Action" })).toBeInTheDocument();
    expect(container.querySelector('[data-slot="card-content"]')).toHaveTextContent(
      "Add your card content here. Edit this text or drop components into the body.",
    );
    const footer = container.querySelector('[data-slot="card-footer"]') as HTMLElement;
    expect(footer).not.toBeNull();
    expect(within(footer).getByRole("button", { name: "Action" })).toBeInTheDocument();
  });

  it("supports size='sm' on Card and renders standalone Card sub-bricks", () => {
    const smallCard = buildDefaultStudioNode({
      id: "card-sm",
      name: "Small Card",
      componentType: "card",
    }) as StudioComponentNode;
    smallCard.propMappings = { cardSize: "sm" };

    const { container: smContainer } = render(
      <StudioBrickRenderer
        binding={toBinding(smallCard)}
        studioNode={smallCard}
        devicePreview={true}
      />,
    );
    expect(smContainer.querySelector('[data-slot="card"]')).toHaveAttribute("data-size", "sm");

    const types = [
      "card-header",
      "card-title",
      "card-description",
      "card-action",
      "card-content",
      "card-footer",
    ] as const;

    for (const type of types) {
      const node = buildDefaultStudioNode({
        id: `brick-${type}`,
        name: type,
        componentType: type,
      }) as StudioComponentNode;
      const { container } = render(
        <StudioBrickRenderer
          binding={toBinding(node)}
          studioNode={node}
          devicePreview={true}
        />,
      );
      expect(container.querySelector(`[data-slot="${type}"]`)).not.toBeNull();
    }
  });
});
