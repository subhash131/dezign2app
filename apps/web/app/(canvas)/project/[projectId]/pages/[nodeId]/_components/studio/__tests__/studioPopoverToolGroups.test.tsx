import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  LEGO_COMPONENT_REGISTRY,
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioBrickRenderer } from "../StudioBrickRenderer";
import { StudioOverlaySubArtboard } from "../StudioOverlaySubArtboard";

// Keep real PopoverHeader / PopoverTitle / PopoverDescription while avoiding
// Radix Popper (@floating-ui/react-dom) dual-React hook mismatch in Vitest.
vi.mock("@workspace/ui/components/popover", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@workspace/ui/components/popover")>();
  const PopoverCtx = React.createContext<{
    open: boolean;
    setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  }>({ open: false, setOpen: () => {} });

  return {
    ...actual,
    Popover: ({
      children,
      open: controlledOpen,
    }: {
      children: React.ReactNode;
      open?: boolean;
    }) => {
      const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false);
      const open = controlledOpen ?? uncontrolledOpen;
      return (
        <PopoverCtx.Provider value={{ open, setOpen: setUncontrolledOpen }}>
          <div data-slot="popover">{children}</div>
        </PopoverCtx.Provider>
      );
    },
    PopoverAnchor: ({
      children,
      className,
    }: {
      children?: React.ReactNode;
      className?: string;
    }) => (
      <div data-slot="popover-anchor" className={className}>
        {children}
      </div>
    ),
    PopoverTrigger: ({
      children,
      asChild,
    }: {
      children: React.ReactElement<{ onClick?: (e: React.MouseEvent) => void }>;
      asChild?: boolean;
    }) => {
      const { setOpen } = React.useContext(PopoverCtx);
      if (asChild && React.isValidElement(children)) {
        return React.cloneElement(children, {
          onClick: (e: React.MouseEvent) => {
            children.props.onClick?.(e);
            setOpen((prev) => !prev);
          },
        });
      }
      return (
        <button
          type="button"
          data-slot="popover-trigger"
          onClick={() => setOpen((prev) => !prev)}
        >
          {children}
        </button>
      );
    },
    PopoverContent: ({
      children,
      className,
    }: {
      children: React.ReactNode;
      className?: string;
    }) => {
      const { open } = React.useContext(PopoverCtx);
      if (!open) return null;
      return (
        <div data-slot="popover-content" className={className}>
          {children}
        </div>
      );
    },
  };
});

describe("Studio Popover Sub-Components & Palette Tool Sub-Groups", () => {
  it("groups related Popover and Sidebar tools into collapsible sub-groups in StudioLeftPanel", () => {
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

    const popoverGroup = container.querySelector('[data-tool-group="popover"]') as HTMLElement;
    const sidebarGroup = container.querySelector('[data-tool-group="sidebar"]') as HTMLElement;
    expect(popoverGroup).not.toBeNull();
    expect(sidebarGroup).not.toBeNull();

    // All 6 Popover tools exist inside the Popover sub-group
    expect(within(popoverGroup).getAllByText("Popover").length).toBeGreaterThanOrEqual(2);
    expect(within(popoverGroup).getByText("Popover Trigger")).toBeInTheDocument();
    expect(within(popoverGroup).getByText("Popover Content")).toBeInTheDocument();
    expect(within(popoverGroup).getByText("Popover Header")).toBeInTheDocument();
    expect(within(popoverGroup).getByText("Popover Title")).toBeInTheDocument();
    expect(within(popoverGroup).getByText("Popover Description")).toBeInTheDocument();

    // Sidebar sub-group contains all 4 Sidebar tools
    expect(within(sidebarGroup).getAllByText("Sidebar").length).toBeGreaterThanOrEqual(2);
    expect(within(sidebarGroup).getByText("Sidebar Group")).toBeInTheDocument();
    expect(within(sidebarGroup).getByText("Sidebar Item")).toBeInTheDocument();
    expect(within(sidebarGroup).getByText("Sidebar Trigger")).toBeInTheDocument();

    // Clicking a sub-group item inserts the corresponding component type
    fireEvent.click(within(popoverGroup).getByText("Popover Header"));
    expect(onInsertComponent).toHaveBeenCalledWith("popover-header");

    // Collapsing the Popover sub-group hides its child tools
    const popoverToggle = popoverGroup.querySelector("button")!;
    fireEvent.click(popoverToggle);
    expect(within(popoverGroup).queryByText("Popover Header")).not.toBeInTheDocument();

    // Re-expanding shows them again
    fireEvent.click(popoverToggle);
    expect(within(popoverGroup).getByText("Popover Header")).toBeInTheDocument();
  });

  it("renders Radix Popover with PopoverHeader, PopoverTitle, and PopoverDescription in devicePreview", () => {
    const popover = buildDefaultStudioNode({
      id: "pop-1",
      name: "Filter Popover",
      componentType: "popover",
    }) as StudioComponentNode;
    popover.overlayConfig = {
      triggerLabel: "Open Filter",
      title: "Dimensions",
      description: "Set the dimensions for the layer.",
    };

    render(
      <StudioNodeRenderer
        node={popover}
        viewport="desktop"
        devicePreview={true}
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Open Filter" });
    fireEvent.click(trigger);

    expect(document.querySelector('[data-slot="popover-content"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="popover-header"]')).not.toBeNull();
    expect(screen.getByText("Dimensions")).toBeInTheDocument();
    expect(screen.getByText("Set the dimensions for the layer.")).toBeInTheDocument();
  });

  it("renders standalone Popover sub-bricks safely without Radix Root errors", () => {
    const headerNode = buildDefaultStudioNode({
      id: "pop-hdr",
      name: "Popover Header",
      componentType: "popover-header",
    }) as StudioComponentNode;

    const { container } = render(
      <StudioNodeRenderer
        node={headerNode}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-slot="popover-header"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="popover-title"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="popover-description"]')).not.toBeNull();

    const trigNode = buildDefaultStudioNode({
      id: "pop-trig",
      name: "Popover Trigger",
      componentType: "popover-trigger",
    }) as StudioComponentNode;
    render(<StudioBrickRenderer binding={trigNode} studioNode={trigNode} />);
    expect(screen.getByRole("button", { name: "Open Popover" })).toBeInTheDocument();
  });

  it("compiles Popover with Radix PopoverHeader, PopoverTitle, and PopoverDescription", () => {
    let root = buildDefaultPageStudioRoot("PopoverPage", false);
    const popover = buildDefaultStudioNode({
      id: "pop-comp",
      name: "Info Popover",
      componentType: "popover",
    }) as StudioComponentNode;
    popover.overlayConfig = {
      triggerLabel: "Open Popover",
      title: "Title",
      description: "Description text here.",
    };

    const customHdr = buildDefaultStudioNode({
      id: "pop-comp-2",
      name: "Composed Popover",
      componentType: "popover",
    }) as StudioComponentNode;
    const hdrBrick = buildDefaultStudioNode({
      id: "hdr-brick",
      name: "Popover Header",
      componentType: "popover-header",
    }) as StudioComponentNode;

    root = insertStudioNode(root, root.id, popover);
    root = insertStudioNode(root, root.id, customHdr);
    root = insertStudioNode(root, customHdr.slots!.overlay!.id, hdrBrick);

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/popover-page",
      compName: "PopoverPageView",
      sections: [],
    });
    const tsx = files.find((f) => f.filename.endsWith("PopoverPageView.tsx"))!.content;

    expect(tsx).toContain("PopoverHeader");
    expect(tsx).toContain("PopoverTitle");
    expect(tsx).toContain("PopoverDescription");
    expect(tsx).toContain("<PopoverTrigger asChild>");
    expect(tsx).toContain(
      "<PopoverHeader><PopoverTitle>Title</PopoverTitle><PopoverDescription>Description text here.</PopoverDescription></PopoverHeader>",
    );
    expect(LEGO_COMPONENT_REGISTRY.popover?.toolGroup?.id).toBe("popover");
  });

  it("renders real Popover, PopoverAnchor, PopoverContent, PopoverHeader, PopoverTitle, and PopoverDescription in StudioOverlaySubArtboard", () => {
    const popover = buildDefaultStudioNode({
      id: "pop-artboard",
      name: "Popover",
      componentType: "popover",
    }) as StudioComponentNode;

    const { container } = render(
      <StudioOverlaySubArtboard
        overlayNode={popover}
        viewport="desktop"
        darkPreview={true}
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        dropTarget={null}
        onClose={vi.fn()}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onOpenOverlay={vi.fn()}
        onDragStartNode={vi.fn()}
        onDragEndAny={vi.fn()}
        onDragOverNode={vi.fn()}
        onDropNode={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-slot="popover"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="popover-anchor"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="popover-content"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="popover-header"]')).not.toBeNull();
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Description text here.")).toBeInTheDocument();
    // Should not wrap the empty overlay slot in a second outer border-dashed box
    expect(container.querySelectorAll(".border-dashed")).toHaveLength(1);
  });
});
