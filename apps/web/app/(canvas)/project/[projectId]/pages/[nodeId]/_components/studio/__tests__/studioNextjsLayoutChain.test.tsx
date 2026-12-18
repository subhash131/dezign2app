import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { resolveNextjsSegmentChain } from "../studioLayoutUtils";
import { StudioDesignStage } from "../StudioDesignStage";
import { buildDefaultPageStudioRoot, buildDefaultStudioNode, insertStudioNode } from "@workspace/canvas";

describe("Next.js App Router segment chain & StudioDesignStage", () => {
  const webAppNode: BackendNode = {
    id: "webapp-1",
    type: "webApp",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "SaaS App",
      zones: [
        { id: "zone-private", name: "Private", handleId: "private-in", accessType: "protected" },
        {
          id: "zone-admin",
          name: "Admin",
          handleId: "admin-in",
          accessType: "protected",
          parentId: "zone-private",
        },
      ],
    },
  };

  const rootLayout: BackendNode = {
    id: "layout-root",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "Root Layout",
      isLayout: true,
      layoutScope: "root",
      studioSchemaVersion: 2,
      studioRoot: buildDefaultPageStudioRoot("Root", true),
    },
  };

  const privateLayoutRootBase = buildDefaultPageStudioRoot("Private", true);
  const privateHeader = buildDefaultStudioNode({
    id: "priv-header",
    name: "PrivateNav",
    componentType: "text",
  });
  privateHeader.label = "Private Shell Header";
  const privateLayout: BackendNode = {
    id: "layout-private",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a2",
    data: {
      label: "layout",
      isLayout: true,
      zoneId: "zone-private",
      studioSchemaVersion: 2,
      studioRoot: insertStudioNode(privateLayoutRootBase, privateLayoutRootBase.id, privateHeader, 0),
    },
  };

  const adminPageBase = buildDefaultPageStudioRoot("Admin", false);
  const adminTitle = buildDefaultStudioNode({
    id: "admin-title",
    name: "AdminTitle",
    componentType: "text",
  });
  adminTitle.label = "Admin Users Dashboard";
  const adminPage: BackendNode = {
    id: "page-admin",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a3",
    data: {
      label: "/admin/users",
      zoneId: "zone-admin",
      studioSchemaVersion: 2,
      studioRoot: insertStudioNode(adminPageBase, adminPageBase.id, adminTitle, 0),
    },
  };

  const allNodes = [webAppNode, rootLayout, privateLayout, adminPage];
  const allEdges: BackendEdge[] = [];

  it("resolves Root Layout -> Nested Zone Layout -> Target Page in order", () => {
    const chain = resolveNextjsSegmentChain(adminPage, webAppNode, allNodes, allEdges);
    expect(chain.map((s) => s.appFilePath)).toEqual([
      "app/layout.tsx",
      "app/(private)/layout.tsx",
      "app/(private)/(admin)/admin/users/page.tsx",
    ]);
  });

  it("renders ancestor layout shell wrapping the active page in {children} and switches target in-place", () => {
    const onSelectTargetNode = vi.fn();
    const chain = resolveNextjsSegmentChain(adminPage, webAppNode, allNodes, allEdges);

    render(
      <StudioDesignStage
        activeTargetNode={adminPage}
        segmentChain={chain}
        studioRoot={adminPage.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId={null}
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={onSelectTargetNode}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    // Both ancestor layout header and active page content render live together
    expect(screen.getByText("Private Shell Header")).toBeInTheDocument();
    expect(screen.getByText("Admin Users Dashboard")).toBeInTheDocument();

    // Page name header above the artboard is removed, and ancestor layout header is hidden until hovered
    expect(screen.queryByText(/\/admin\/users · Primary/i)).toBeNull();
    expect(screen.queryByTestId("ancestor-layout-header-layout-private")).toBeNull();

    // Hovering over a layout component reveals the floating layout header
    fireEvent.mouseOver(screen.getByText("Private Shell Header"));
    expect(screen.getByTestId("ancestor-layout-header-layout-private")).toBeInTheDocument();

    // Hovering into the active page ({children}) hides the ancestor layout header again
    fireEvent.mouseOver(screen.getByText("Admin Users Dashboard"));
    expect(screen.queryByTestId("ancestor-layout-header-layout-private")).toBeNull();

    // Breadcrumb allows switching directly to the ancestor layout
    fireEvent.click(screen.getByRole("button", { name: "(private)/layout.tsx" }));
    expect(onSelectTargetNode).toHaveBeenCalledWith("layout-private");
  });

  it("renders selected page element and {children} slot at a higher z-index than ancestor layout sticky chrome", () => {
    const layoutWithStickyTopbar = buildDefaultPageStudioRoot("StickyLayout", true);
    const stickyTopbar = buildDefaultStudioNode({
      id: "sticky-tb",
      name: "Topbar",
      componentType: "topbar",
    });
    const stickyLayoutNode: BackendNode = {
      id: "layout-sticky",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "layout",
        isLayout: true,
        zoneId: "zone-private",
        studioSchemaVersion: 2,
        studioRoot: insertStudioNode(
          layoutWithStickyTopbar,
          layoutWithStickyTopbar.id,
          stickyTopbar,
          0,
        ),
      },
    };
    const nodes = [webAppNode, rootLayout, stickyLayoutNode, adminPage];
    const chain = resolveNextjsSegmentChain(adminPage, webAppNode, nodes, allEdges);

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={adminPage}
        segmentChain={chain}
        studioRoot={adminPage.data!.studioRoot!}
        childPagesForLayout={[]}
        selectedNodeId="admin-title"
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

    const topbarEl = container.querySelector('[data-brick-id="sticky-tb"]') as HTMLElement;
    const slotEl = container.querySelector('[data-studio-node-type="children-slot"]') as HTMLElement;
    const selectedEl = container.querySelector('[data-brick-id="admin-title"]') as HTMLElement;

    expect(Number(topbarEl.style.zIndex || 0)).toBe(30);
    expect(Number(slotEl.style.zIndex || 0)).toBeGreaterThan(Number(topbarEl.style.zIndex || 0));
    expect(Number(selectedEl.style.zIndex || 0)).toBeGreaterThanOrEqual(9999);
    expect(slotEl.className).not.toContain("opacity-90");
  });

  it("does not switch to an ancestor layout when double-clicking components inside the active page", () => {
    const onSelectTargetNode = vi.fn();
    const pageWithCardBase = buildDefaultPageStudioRoot("Admin", false);
    const cardNode = buildDefaultStudioNode({
      id: "admin-card",
      name: "AdminCard",
      componentType: "card",
    });
    const pageWithCardRoot = insertStudioNode(pageWithCardBase, pageWithCardBase.id, cardNode, 0);
    const pageWithCard: BackendNode = {
      ...adminPage,
      data: {
        ...adminPage.data,
        studioRoot: pageWithCardRoot,
      },
    };
    const nodes = [webAppNode, rootLayout, privateLayout, pageWithCard];
    const chain = resolveNextjsSegmentChain(pageWithCard, webAppNode, nodes, allEdges);

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={pageWithCard}
        segmentChain={chain}
        studioRoot={pageWithCardRoot}
        childPagesForLayout={[]}
        selectedNodeId="admin-card"
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={onSelectTargetNode}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const cardEl = container.querySelector('[data-brick-id="admin-card"]') as HTMLElement;
    expect(cardEl).not.toBeNull();
    fireEvent.doubleClick(cardEl);
    expect(onSelectTargetNode).not.toHaveBeenCalled();

    // Double-clicking the ancestor layout's own element still switches to that layout
    fireEvent.doubleClick(screen.getByText("Private Shell Header"));
    expect(onSelectTargetNode).toHaveBeenCalledWith("layout-private");
  });
});
