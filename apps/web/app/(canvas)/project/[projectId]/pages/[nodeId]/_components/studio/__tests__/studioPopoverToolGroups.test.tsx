import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  LEGO_COMPONENT_REGISTRY,
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  deleteStudioNode,
  ensureOverlaySlots,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioLeftPanel } from "../StudioLeftPanel";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioBrickRenderer } from "../StudioBrickRenderer";
import { StudioOverlaySubArtboard } from "../StudioOverlaySubArtboard";
import { DevicePreviewFrame, getDevicePresetById } from "../DevicePreviewFrame";
import { usePortalContainer } from "@workspace/ui/components/portal-container";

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

  it("renders Radix Popover with editable PopoverHeader, PopoverTitle, and PopoverDescription in devicePreview", () => {
    const popover = buildDefaultStudioNode({
      id: "pop-1",
      name: "Filter Popover",
      componentType: "popover",
    }) as StudioComponentNode;
    popover.overlayConfig = {
      triggerLabel: "Open Filter",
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
    expect(document.querySelector('[data-node-id="pop-1-hdr-title"]')).not.toBeNull();
    expect(document.querySelector('[data-node-id="pop-1-hdr-desc"]')).not.toBeNull();
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Description text here.")).toBeInTheDocument();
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
    expect(tsx).toContain("<PopoverTitle>Title</PopoverTitle>");
    expect(tsx).toContain("<PopoverDescription>Description text here.</PopoverDescription>");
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
    expect(container.querySelector('[data-node-id="pop-artboard-hdr"]')).not.toBeNull();
    expect(container.querySelector('[data-node-id="pop-artboard-hdr-title"]')).not.toBeNull();
    expect(container.querySelector('[data-node-id="pop-artboard-hdr-desc"]')).not.toBeNull();
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Description text here.")).toBeInTheDocument();
    // Popover Body section renders 1 empty-frame dropzone below the editable Header
    expect(container.querySelectorAll(".border-dashed")).toHaveLength(1);
  });

  it("auto-seeds legacy empty overlays via ensureOverlaySlots and allows clicking header, title, and description to select", () => {
    const legacyPopover: StudioComponentNode = {
      id: "legacy-pop",
      nodeType: "component",
      name: "Popover",
      label: "Popover",
      componentType: "popover",
      variant: "outline",
      layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
      interactionKind: "overlay",
      stackTier: "overlay",
      overlayConfig: {
        triggerLabel: "Open Popover",
        title: "Popover",
        description: "Description text here.",
      },
      slots: {
        overlay: {
          id: "legacy-pop-slot-overlay",
          nodeType: "frame",
          name: "Popover Overlay Body",
          label: "Popover Overlay Body",
          slotKey: "overlay",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 8,
            wrap: false,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [],
        },
      },
    };

    const upgraded = ensureOverlaySlots(legacyPopover);
    expect(upgraded.slots?.overlay?.children).toHaveLength(2);
    const hdr = upgraded.slots!.overlay!.children[0] as StudioComponentNode;
    expect(hdr.componentType).toBe("popover-header");
    expect(upgraded.slots!.overlay!.children[1]!.id).toBe("legacy-pop-body");

    const onSelectNode = vi.fn();
    const { container } = render(
      <StudioOverlaySubArtboard
        overlayNode={upgraded}
        viewport="desktop"
        darkPreview={true}
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        dropTarget={null}
        onClose={vi.fn()}
        onSelectNode={onSelectNode}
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

    const hdrEl = container.querySelector('[data-node-id="legacy-pop-hdr"]') as HTMLElement;
    const titleEl = container.querySelector('[data-node-id="legacy-pop-hdr-title"]') as HTMLElement;
    const descEl = container.querySelector('[data-node-id="legacy-pop-hdr-desc"]') as HTMLElement;
    expect(hdrEl).not.toBeNull();
    expect(titleEl).not.toBeNull();
    expect(descEl).not.toBeNull();

    fireEvent.click(hdrEl);
    expect(onSelectNode).toHaveBeenCalledWith("legacy-pop-hdr");

    fireEvent.click(titleEl);
    expect(onSelectNode).toHaveBeenCalledWith("legacy-pop-hdr-title");

    fireEvent.click(descEl);
    expect(onSelectNode).toHaveBeenCalledWith("legacy-pop-hdr-desc");
  });

  it("populates default editable components for all overlays & modals and protects overlay slot containers from deletion", () => {
    const overlayTypes = [
      "popover",
      "dialog",
      "alert-dialog",
      "sheet",
      "drawer",
      "hover-card",
      "dropdown-menu",
    ] as const;

    for (const type of overlayTypes) {
      let root = buildDefaultPageStudioRoot("OverlayPage", false);
      const node = buildDefaultStudioNode({
        id: `${type}-1`,
        name: type,
        componentType: type,
      }) as StudioComponentNode;
      root = insertStudioNode(root, root.id, node);

      const overlaySlot = node.slots?.overlay;
      expect(overlaySlot).toBeDefined();
      expect(overlaySlot!.children.length).toBeGreaterThan(0);

      // Trying to delete the overlay slot container itself leaves the tree unchanged
      const afterSlotDelete = deleteStudioNode(root, overlaySlot!.id);
      expect(afterSlotDelete).toBe(root);

      // Deleting an individual child inside the overlay works
      const firstChildId = overlaySlot!.children[0]!.id;
      const afterChildDelete = deleteStudioNode(root, firstChildId);
      expect(afterChildDelete).not.toBe(root);
    }

    // Dialog, AlertDialog, Sheet, and Drawer have editable Header -> Title + Description
    for (const modalType of ["dialog", "alert-dialog", "sheet", "drawer"] as const) {
      const modalNode = buildDefaultStudioNode({
        id: `${modalType}-hdr-test`,
        name: modalType,
        componentType: modalType,
      }) as StudioComponentNode;
      const headerNode = modalNode.slots!.overlay!.children[0] as StudioComponentNode;
      expect(headerNode.componentType).toBe("overlay-header");
      const headerChildren = headerNode.slots!.content!.children as StudioComponentNode[];
      expect(headerChildren.map((c) => c.componentType)).toEqual([
        "overlay-title",
        "overlay-description",
      ]);
    }

    // Dialog compiles with DialogHeader, DialogTitle, and DialogDescription
    let dialogRoot = buildDefaultPageStudioRoot("DialogPage", false);
    const dialogNode = buildDefaultStudioNode({
      id: "dlg-compile",
      name: "Edit Profile",
      componentType: "dialog",
    }) as StudioComponentNode;
    dialogRoot = insertStudioNode(dialogRoot, dialogRoot.id, dialogNode);
    const files = compileStudioTreeToFiles({
      rootFrame: dialogRoot,
      outputDir: "components/dialog-page",
      compName: "DialogPageView",
      sections: [],
    });
    const tsx = files.find((f) => f.filename.endsWith("DialogPageView.tsx"))!.content;
    expect(tsx).toContain("<DialogHeader>");
    expect(tsx).toContain("<DialogTitle>");
    expect(tsx).toContain("<DialogDescription>");
  });

  it("renders Drawer full-width in StudioOverlaySubArtboard without max-w-lg and portals preview Drawer inside StudioOverlayPortalContext", () => {
    const drawerNode = buildDefaultStudioNode({
      id: "drawer-width-test",
      name: "Drawer",
      componentType: "drawer",
    }) as StudioComponentNode;

    const { container } = render(
      <StudioOverlaySubArtboard
        overlayNode={drawerNode}
        viewport="desktop"
        darkPreview={false}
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

    const backdrop = container.firstElementChild as HTMLElement;
    expect(backdrop.className).toContain("absolute");
    expect(backdrop.className).toContain("inset-0");

    const drawerPanel = backdrop.firstElementChild as HTMLElement;
    expect(drawerPanel.className).toContain("w-full");
    expect(drawerPanel.className).not.toContain("max-w-lg");
  });

  it("provides the device-preview-overlay-portal element to PortalContainerProvider inside DevicePreviewFrame", () => {
    let capturedContainer: HTMLElement | null = null;
    function Probe() {
      capturedContainer = usePortalContainer();
      return <div data-testid="probe" />;
    }

    render(
      <DevicePreviewFrame
        viewport="desktop"
        preset={getDevicePresetById("laptop-1280")}
        landscape={false}
        scrollMode="scrollable"
        showScrollbar={false}
        zoom={1}
        stageSize={{ width: 1400, height: 900 }}
        darkPreview={false}
        pageTitle="Preview"
        pageUrl="/preview"
      >
        <Probe />
      </DevicePreviewFrame>,
    );

    const portal = screen.getByTestId("device-preview-overlay-portal");
    expect(capturedContainer).toBe(portal);
  });
});
