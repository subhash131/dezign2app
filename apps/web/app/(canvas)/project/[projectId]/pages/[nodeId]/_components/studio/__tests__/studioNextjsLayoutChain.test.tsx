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

    // Breadcrumb allows switching directly to the ancestor layout
    fireEvent.click(screen.getByRole("button", { name: "(private)/layout.tsx" }));
    expect(onSelectTargetNode).toHaveBeenCalledWith("layout-private");
  });
});
