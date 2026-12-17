import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioBindingInspector } from "../StudioBindingInspector";
import { StudioRightInspector } from "../StudioRightInspector";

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
});
