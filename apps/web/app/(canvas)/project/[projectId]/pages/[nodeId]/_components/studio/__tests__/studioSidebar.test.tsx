import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioBindingInspector } from "../StudioBindingInspector";
import { StudioRightInspector } from "../StudioRightInspector";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockUpsertStudioDocument = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("convex/react", () => ({
  useQuery: () => [],
  useMutation: () => mockUpsertStudioDocument,
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("Shadcn Sidebar in Webpage Studio", () => {
  it("builds default shadcn sidebar with header, content, and footer slots and renders real sidebar DOM", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-1",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;

    expect(sidebar.variant).toBe("sidebar");
    expect(sidebar.slots?.header).toBeDefined();
    expect(sidebar.slots?.content).toBeDefined();
    expect(sidebar.slots?.footer).toBeDefined();

    // Insert a custom button inside the footer slot
    const footerBtn = buildDefaultStudioNode({
      id: "sb-ftr-btn",
      name: "Upgrade Plan",
      componentType: "button",
    }) as StudioComponentNode;

    let root = buildDefaultPageStudioRoot("DashboardLayout", true);
    root = insertStudioNode(root, root.id, sidebar, 0);
    root = insertStudioNode(root, sidebar.slots!.footer!.id, footerBtn);

    const updatedSidebar = root.children[0] as StudioComponentNode;

    const { container } = render(
      <StudioNodeRenderer
        node={updatedSidebar}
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

    expect(container.querySelector('[data-slot="sidebar"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="sidebar-header"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="sidebar-content"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="sidebar-footer"]')).not.toBeNull();
    expect(screen.getByText("Workspace")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Upgrade Plan")).toBeInTheDocument();
  });

  it("supports Populate Fake Data and manual group, item, and slot component editing in StudioBindingInspector", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-edit",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;

    const onUpdateNode = vi.fn();
    const onSelectNode = vi.fn();

    render(
      <StudioBindingInspector
        selectedNode={sidebar}
        sections={[]}
        appRouterEntries={[]}
        onUpdateNode={onUpdateNode}
        onSelectNode={onSelectNode}
      />,
    );

    // 1. Populate Fake Data
    fireEvent.click(screen.getByRole("button", { name: /Populate Fake Data/i }));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "sb-edit",
      expect.objectContaining({
        propMappings: expect.objectContaining({
          sidebarTitle: "Acme Inc",
          sidebarShowSearch: true,
          sidebarGroups: expect.arrayContaining([
            expect.objectContaining({ label: "Platform" }),
            expect.objectContaining({ label: "Projects" }),
          ]),
        }),
        slots: expect.objectContaining({
          header: expect.objectContaining({ children: expect.any(Array) }),
          footer: expect.objectContaining({ children: expect.any(Array) }),
        }),
      }),
    );

    onUpdateNode.mockClear();

    // 2. Add a new Navigation Group manually
    fireEvent.click(screen.getByRole("button", { name: /Add Group/i }));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "sb-edit",
      expect.objectContaining({
        propMappings: expect.objectContaining({
          sidebarGroups: expect.arrayContaining([
            expect.objectContaining({ label: "Navigation" }),
            expect.objectContaining({ label: "Group 2" }),
          ]),
        }),
      }),
    );

    onUpdateNode.mockClear();

    // 3. Add a component into Sidebar Header slot manually
    const addSlotButtons = screen.getAllByRole("button", { name: /^Add$/i });
    expect(addSlotButtons.length).toBe(3); // header, content, footer
    fireEvent.click(addSlotButtons[0]!);

    expect(onUpdateNode).toHaveBeenCalledWith(
      "sb-edit",
      expect.objectContaining({
        slots: expect.objectContaining({
          header: expect.objectContaining({
            children: expect.arrayContaining([
              expect.objectContaining({
                nodeType: "component",
                componentType: "button",
              }),
            ]),
          }),
        }),
      }),
    );
  });

  it("supports Populate Fake Data for non-sidebar components in StudioBindingInspector", () => {
    const tableNode = buildDefaultStudioNode({
      id: "tbl-1",
      name: "Users Table",
      componentType: "table",
    }) as StudioComponentNode;

    const onUpdateNode = vi.fn();
    render(
      <StudioBindingInspector
        selectedNode={tableNode}
        sections={[]}
        appRouterEntries={[]}
        onUpdateNode={onUpdateNode}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Populate Fake Data/i }));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "tbl-1",
      expect.objectContaining({
        collectionConfig: expect.objectContaining({
          columns: expect.arrayContaining([
            expect.objectContaining({ header: "Member" }),
            expect.objectContaining({ header: "Email" }),
          ]),
        }),
      }),
    );
  });

  it("compiles shadcn Sidebar with groups, sub-items, badges, and slot children to @workspace/ui/components/sidebar", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-compile",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;

    sidebar.propMappings = {
      sidebarTitle: "Acme Inc",
      sidebarSubtitle: "Enterprise",
      sidebarVariant: "floating",
      sidebarSide: "left",
      sidebarCollapsible: "icon",
      sidebarShowSearch: true,
      sidebarShowTrigger: true,
      sidebarShowRail: true,
      sidebarGroups: [
        {
          id: "grp-plat",
          label: "Platform",
          mode: "static",
          items: [
            {
              id: "it-play",
              name: "Playground",
              link: "/playground",
              icon: "Terminal",
              isActive: true,
              badge: "Beta",
              subItems: [
                { id: "sub-1", name: "History", link: "/playground/history" },
              ],
            },
          ],
        },
      ],
    };

    const footerBtn = buildDefaultStudioNode({
      id: "sb-ftr-cta",
      name: "Sign Out",
      componentType: "button",
    }) as StudioComponentNode;

    let root = buildDefaultPageStudioRoot("AppLayout", true);
    root = insertStudioNode(root, root.id, sidebar, 0);
    root = insertStudioNode(root, sidebar.slots!.footer!.id, footerBtn);

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/layout",
      compName: "AppLayoutShell",
      isLayout: true,
    });

    const uiFile = files.find((f) => f.filename.endsWith("AppLayoutShell.tsx"));
    expect(uiFile).toBeDefined();
    const tsx = uiFile!.content;

    expect(tsx).toContain('@workspace/ui/components/sidebar');
    expect(tsx).toContain("<SidebarProvider");
    expect(tsx).toContain('<Sidebar side="left" variant="floating" collapsible="icon">');
    expect(tsx).toContain("<SidebarHeader>");
    expect(tsx).toContain("<SidebarInput");
    expect(tsx).toContain("<SidebarContent>");
    expect(tsx).toContain("<SidebarGroup");
    expect(tsx).toContain("<SidebarMenuBadge>Beta</SidebarMenuBadge>");
    expect(tsx).toContain("<SidebarMenuSub>");
    expect(tsx).toContain("<SidebarFooter>");
    expect(tsx).toContain("Sign Out");
    expect(tsx).toContain("<SidebarRail />");
  });

  it("renders StudioRightInspector across null and selected node transitions without hook count mismatches", () => {
    const root = buildDefaultPageStudioRoot("Dashboard", false);
    const sidebar = buildDefaultStudioNode({
      id: "sb-hooks",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;
    const withSidebar = insertStudioNode(root, root.id, sidebar);

    const { rerender } = render(
      <StudioRightInspector
        selectedNode={null}
        studioRoot={withSidebar}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    rerender(
      <StudioRightInspector
        selectedNode={sidebar}
        studioRoot={withSidebar}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    rerender(
      <StudioRightInspector
        selectedNode={null}
        studioRoot={withSidebar}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );
  });

  it("moves Sidebar to the right side of Body Row in WebpageStudioWorkspace when selecting Right and back on Left", () => {
    mockUpsertStudioDocument.mockClear();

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
            id: "sec-nav",
            name: "Navigation",
            renderMode: "server",
            loadStrategy: "eager",
            actions: [],
            componentBindings: [
              {
                id: "sb-layout",
                name: "AppSidebar",
                label: "AppSidebar",
                componentType: "sidebar",
                variant: "sidebar",
                propMappings: {
                  sidebarTitle: "Workspace",
                  sidebarSide: "left",
                },
              },
            ],
          },
        ],
      },
    };

    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={layoutNode}
        webAppNode={null}
        allNodes={[layoutNode]}
        allEdges={[]}
        outputDir="D:/mock-workspace"
      />,
    );

    const artboard = container.querySelector('[data-studio-artboard="single-desktop"]')!;
    const bodyRow = artboard.querySelector('[data-node-id="layout-body-row"]')!;
    expect(bodyRow).not.toBeNull();

    const initialChildIds = Array.from(bodyRow.children).map((el) =>
      el.getAttribute("data-node-id"),
    );
    expect(initialChildIds).toEqual(["sb-layout", "layout-main-content"]);

    // Select the sidebar node on the stage, then switch to the Data tab
    const sidebarWrapper = artboard.querySelector('[data-node-id="sb-layout"]')!;
    fireEvent.click(sidebarWrapper);
    fireEvent.click(screen.getByRole("button", { name: /^Data$/i }));

    // Click "right" in the Sidebar inspector
    fireEvent.click(screen.getByRole("button", { name: /^right$/i }));

    const rightChildIds = Array.from(bodyRow.children).map((el) =>
      el.getAttribute("data-node-id"),
    );
    expect(rightChildIds).toEqual(["layout-main-content", "sb-layout"]);
    expect(
      artboard.querySelector('[data-node-id="sb-layout"] [data-side="right"]'),
    ).not.toBeNull();

    expect(mockUpsertStudioDocument).toHaveBeenCalled();
    const lastSavedRoot =
      mockUpsertStudioDocument.mock.calls[mockUpsertStudioDocument.mock.calls.length - 1]![0]
        .studioRoot;
    const savedRow = lastSavedRoot.children.find(
      (c: { id: string }) => c.id === "layout-body-row",
    );
    expect(savedRow.children.map((c: { id: string }) => c.id)).toEqual([
      "layout-main-content",
      "sb-layout",
    ]);

    // Click "left" to move it back
    fireEvent.click(screen.getByRole("button", { name: /^left$/i }));
    const leftChildIds = Array.from(bodyRow.children).map((el) =>
      el.getAttribute("data-node-id"),
    );
    expect(leftChildIds).toEqual(["sb-layout", "layout-main-content"]);
  });

  it("aligns Sidebar to the right in stack-v containers in both preview and compiled CSS", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-right-v",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;
    sidebar.propMappings = {
      ...(sidebar.propMappings || {}),
      sidebarSide: "right",
    };

    let root = buildDefaultPageStudioRoot("Dashboard", false);
    root = insertStudioNode(root, root.id, sidebar, 0);

    const { container } = render(
      <StudioNodeRenderer
        node={root}
        viewport="desktop"
        isRoot
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const wrapper = container.querySelector('[data-node-id="sb-right-v"]') as HTMLElement;
    expect(wrapper.style.marginLeft).toBe("auto");
    expect(wrapper.style.alignSelf).toBe("flex-end");

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/pages",
      compName: "DashboardPage",
    });
    const cssFile = files.find((f) => f.filename.endsWith("DashboardPage.module.css"));
    const tsxFile = files.find((f) => f.filename.endsWith("DashboardPage.tsx"));
    expect(cssFile?.content).toContain("margin-left: auto;");
    expect(cssFile?.content).toContain("align-self: flex-end;");
    expect(tsxFile?.content).toContain('<Sidebar side="right"');
  });
});
