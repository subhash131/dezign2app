import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { StudioCanvasBoard } from "../StudioCanvasBoard";
import { StudioBrickRenderer } from "../StudioBrickRenderer";
import { resolveLayoutNodeForPage } from "../studioLayoutUtils";

describe("resolveLayoutNodeForPage", () => {
  const webAppNode: BackendNode = {
    id: "webapp-1",
    type: "webApp",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "WebApp",
      zones: [
        { id: "zone-public", name: "Public", handleId: "public-in", accessType: "public" },
        {
          id: "zone-admin",
          name: "Admin",
          handleId: "admin-in",
          accessType: "protected",
          parentId: "zone-private",
        },
        { id: "zone-private", name: "Private", handleId: "private-in", accessType: "protected" },
      ],
    },
  };

  it("finds layout node on the same WebApp handle even when only label is 'layout'", () => {
    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: { label: "/home" },
    };
    const layoutNode: BackendNode = {
      id: "layout-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: { label: "layout" },
    };
    const edges: BackendEdge[] = [
      {
        id: "e1",
        source: "webapp-1",
        sourceHandle: "public-in",
        target: "page-1",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "e2",
        source: "webapp-1",
        sourceHandle: "public-in",
        target: "layout-1",
        targetHandle: "page-in",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    expect(
      resolveLayoutNodeForPage(pageNode, webAppNode, [webAppNode, pageNode, layoutNode], edges)
        ?.id,
    ).toBe("layout-1");
  });

  it("falls back to parentId zone hierarchy when child zone inherits parent layout", () => {
    const pageNode: BackendNode = {
      id: "page-admin",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: { label: "/admin", zoneId: "zone-admin" },
    };
    const layoutNode: BackendNode = {
      id: "layout-private",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: { label: "layout", isLayout: true, zoneId: "zone-private" },
    };

    expect(
      resolveLayoutNodeForPage(pageNode, webAppNode, [webAppNode, pageNode, layoutNode], [])?.id,
    ).toBe("layout-private");
  });
});

describe("Layout items rendering in StudioCanvasBoard and StudioBrickRenderer", () => {
  const pageNode: BackendNode = {
    id: "page-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: { label: "/dashboard" },
  };

  const layoutNode: BackendNode = {
    id: "layout-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "layout",
      isLayout: true,
      sections: [
        {
          id: "sec-layout-nav",
          name: "Navigation Chrome",
          renderMode: "server",
          loadStrategy: "eager",
          actions: [],
          componentBindings: [
            {
              id: "tb-1",
              name: "AppTopbar",
              label: "AppTopbar",
              componentType: "topbar",
              variant: "default",
              propMappings: {
                topbarTitle: "Acme Portal",
                showAuthButtons: true,
                signInText: "Log In",
                registerText: "Get Started",
                topbarStaticItems: [
                  { id: "t1", name: "Overview", link: "/overview" },
                  { id: "t2", name: "Billing", link: "/billing" },
                  { id: "t3", name: "Docs", link: "/docs" },
                ],
              },
            },
            {
              id: "sb-1",
              name: "AppSidebar",
              label: "AppSidebar",
              componentType: "sidebar",
              variant: "default",
              propMappings: {
                sidebarTitle: "Workspace",
                sidebarGroups: [
                  {
                    id: "grp-1",
                    label: "Main",
                    mode: "static",
                    items: [
                      { id: "s1", name: "Projects", link: "/projects" },
                      { id: "s2", name: "Team", link: "/team" },
                      { id: "s3", name: "Reports", link: "/reports" },
                      { id: "s4", name: "Integrations", link: "/integrations" },
                      { id: "s5", name: "Audit Log", link: "/audit" },
                      { id: "s6", name: "API Keys", link: "/keys" },
                    ],
                  },
                  {
                    id: "grp-2",
                    label: "Chats",
                    mode: "dynamic",
                    navBinding: "chatThreads",
                    items: [],
                  },
                ],
              },
            },
            {
              id: "btn-layout-cta",
              name: "UpgradeBannerBtn",
              label: "Upgrade Pro",
              componentType: "button",
              variant: "default",
              grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
            },
          ],
        },
        {
          id: "sec-children",
          name: "Page Content ({children})",
          renderMode: "server",
          loadStrategy: "eager",
          actions: [],
          componentBindings: [],
        },
      ],
    },
  };

  it("renders all configured topbar items, sidebar groups (>5 items), and extra layout bricks on child pages", () => {
    render(
      <StudioCanvasBoard
        pageNode={pageNode}
        layoutNode={layoutNode}
        sections={[
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            componentBindings: [],
          },
        ]}
        selectedSectionId="sec-main"
        selectedBindingId={null}
        activeOverlay={null}
        viewport="desktop"
        showGrid={true}
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectSection={vi.fn()}
        onSelectBinding={vi.fn()}
        onDropNewBrick={vi.fn()}
        onMoveResizeBrick={vi.fn()}
        onUpdateBinding={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    const topbar = screen.getByTestId("layout-shell-topbar");
    expect(topbar).toHaveTextContent("Acme Portal");
    expect(topbar).toHaveTextContent("Overview");
    expect(topbar).toHaveTextContent("Billing");
    expect(topbar).toHaveTextContent("Docs");
    expect(topbar).toHaveTextContent("Log In");
    expect(topbar).toHaveTextContent("Get Started");

    const sidebar = screen.getByTestId("layout-shell-sidebar");
    expect(sidebar).toHaveTextContent("Workspace");
    expect(sidebar).toHaveTextContent("Main");
    expect(sidebar).toHaveTextContent("API Keys"); // 6th item previously hidden by slice(0, 5)
    expect(sidebar).toHaveTextContent("Chats");
    expect(sidebar).toHaveTextContent("{chatThreads}");

    const extraSection = screen.getByTestId("layout-extra-section-sec-layout-nav");
    expect(extraSection).toHaveTextContent("Upgrade Pro");
  });

  it("renders configured topbar and sidebar items directly in StudioBrickRenderer on the Layout page", () => {
    const bindings = layoutNode.data!.sections![0]!.componentBindings!;
    render(
      <div>
        <StudioBrickRenderer binding={bindings[0]!} />
        <StudioBrickRenderer binding={bindings[1]!} />
      </div>,
    );

    expect(screen.getByText("Acme Portal")).toBeInTheDocument();
    expect(screen.getByText("Billing")).toBeInTheDocument();
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.getByText("API Keys")).toBeInTheDocument();
  });
});
