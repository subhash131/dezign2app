import React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  deleteStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioDesignStage } from "../StudioDesignStage";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { StudioBindingInspector } from "../StudioBindingInspector";
import { StudioRightInspector } from "../StudioRightInspector";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";
import { normalizeStudioNodeTree, resolveNextjsSegmentChain } from "../studioLayoutUtils";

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
          sidebarShowBrandHeader: false,
          sidebarGroups: [],
        }),
        slots: expect.objectContaining({
          header: expect.objectContaining({ children: expect.any(Array) }),
          content: expect.objectContaining({
            children: expect.arrayContaining([
              expect.objectContaining({
                componentType: "sidebar-group",
                label: "Platform",
              }),
              expect.objectContaining({
                componentType: "sidebar-group",
                label: "Projects",
              }),
            ]),
          }),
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
            expect.objectContaining({ label: "Group 1" }),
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
    vi.useFakeTimers();
    try {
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

    act(() => {
      vi.advanceTimersByTime(450);
    });
    const treeSyncCalls = mockUpsertStudioDocument.mock.calls.filter((c) =>
      Array.isArray((c[0] as { nodes?: unknown[] } | undefined)?.nodes),
    );
    expect(treeSyncCalls.length).toBeGreaterThan(0);
    const lastSavedNodes =
      treeSyncCalls[treeSyncCalls.length - 1]![0]
        .nodes as Array<{ nodeId: string; childrenIds?: string[] }>;
    const savedRow = lastSavedNodes.find((n) => n.nodeId === "layout-body-row");
    expect(savedRow?.childrenIds).toEqual(["layout-main-content", "sb-layout"]);

    // Click "left" to move it back
    fireEvent.click(screen.getByRole("button", { name: /^left$/i }));
    const leftChildIds = Array.from(bodyRow.children).map((el) =>
      el.getAttribute("data-node-id"),
    );
    expect(leftChildIds).toEqual(["sb-layout", "layout-main-content"]);
    } finally {
      vi.useRealTimers();
    }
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

  it("freezes Position controls while allowing Size edits for Sidebar in StudioRightInspector", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-inspector-frozen",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;
    sidebar.layout = {
      ...sidebar.layout,
      widthMode: "fixed",
      widthValue: "280px",
    };
    const root = insertStudioNode(
      buildDefaultPageStudioRoot("Dashboard", false),
      "root-page-dashboard",
      sidebar,
    );
    const onUpdateNode = vi.fn();

    const { container } = render(
      <StudioRightInspector
        selectedNode={sidebar}
        studioRoot={root}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onSelectNode={vi.fn()}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(screen.getByTestId("sidebar-position-frozen-badge")).toHaveTextContent("Frozen");
    expect(screen.queryByTestId("sidebar-size-frozen-badge")).toBeNull();

    const selectTriggers = container.querySelectorAll('[data-slot="select-trigger"]');
    // Position is frozen (disabled), while WidthMode, HeightMode, Overflow remain enabled
    expect(selectTriggers.length).toBeGreaterThanOrEqual(4);
    expect(selectTriggers[0]).toBeDisabled();
    expect(selectTriggers[1]).not.toBeDisabled();
    expect(selectTriggers[2]).not.toBeDisabled();
    expect(selectTriggers[3]).not.toBeDisabled();

    // Pin input is disabled, while Size Width input is editable
    expect(screen.getByDisplayValue("0px")).toBeDisabled();
    const widthInput = screen.getByDisplayValue("280px");
    expect(widthInput).not.toBeDisabled();

    fireEvent.change(widthInput, { target: { value: "340px" } });
    fireEvent.blur(widthInput);
    expect(onUpdateNode).toHaveBeenCalledWith(
      "sb-inspector-frozen",
      expect.objectContaining({
        layout: expect.objectContaining({
          widthValue: "340px",
        }),
      }),
    );
  });

  it("resizes Sidebar live on canvas and compiles --sidebar-width while keeping Position sticky", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      window.clearTimeout(id);
    });

    try {
      const sidebar = buildDefaultStudioNode({
        id: "sb-stage-resize",
        name: "Sidebar",
        componentType: "sidebar",
      }) as StudioComponentNode;
      // Dirty position should still resolve to sticky while custom width applies
      sidebar.layout = {
        position: "relative",
        widthMode: "fixed",
        widthValue: "280px",
        heightMode: "fill",
      };
      const root = insertStudioNode(
        buildDefaultPageStudioRoot("Dashboard", false),
        "root-page-dashboard",
        sidebar,
      );
      const pageNode: BackendNode = {
        id: "page-dash",
        type: "webPage",
        position: { x: 0, y: 0 },
        fractionalIndex: "a1",
        data: {
          label: "/dashboard",
          studioSchemaVersion: 2,
          studioRoot: root,
        },
      };
      const chain = resolveNextjsSegmentChain(pageNode, null, [pageNode], []);
      const onUpdateNode = vi.fn();

      const { container } = render(
        <StudioDesignStage
          activeTargetNode={pageNode}
          segmentChain={chain}
          studioRoot={root}
          childPagesForLayout={[]}
          selectedNodeId="sb-stage-resize"
          activeOverlayNodeId={null}
          viewport="desktop"
          darkPreview={false}
          motionReplayKey={0}
          customComponents={[]}
          onSelectTargetNode={vi.fn()}
          onSelectNode={vi.fn()}
          onUpdateNode={onUpdateNode}
          onInsertIntoFrame={vi.fn()}
          onMoveNode={vi.fn()}
          onOpenOverlay={vi.fn()}
          onCloseOverlay={vi.fn()}
        />,
      );

      const stageEl = screen.getByTestId("studio-stage-viewport");
      Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1200 });
      Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
      Object.defineProperty(stageEl, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          right: 1200,
          bottom: 800,
          width: 1200,
          height: 800,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });

      const sbEl = container.querySelector(
        '[data-artboard-id="single-desktop"][data-node-id="sb-stage-resize"]',
      ) as HTMLElement;
      expect(sbEl.style.width).toBe("280px");
      expect(sbEl.style.position).toBe("sticky");
      const sidebarWrapper = sbEl.querySelector('[data-slot="sidebar-wrapper"]') as HTMLElement;
      expect(sidebarWrapper.className).toContain("w-full");
      const sidebarSlot = sbEl.querySelector('[data-slot="sidebar"]') as HTMLElement;
      expect(sidebarSlot.className).toContain("w-full");
      expect(sidebarSlot.className).toContain("flex-1");

      Object.defineProperty(sbEl, "offsetWidth", { configurable: true, value: 280 });
      Object.defineProperty(sbEl, "offsetHeight", { configurable: true, value: 600 });
      Object.defineProperty(sbEl, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 24,
          top: 24,
          right: 304,
          bottom: 624,
          width: 280,
          height: 600,
          x: 24,
          y: 24,
          toJSON: () => ({}),
        }),
      });

      await act(async () => {
        fireEvent.scroll(stageEl);
        await new Promise((r) => setTimeout(r, 15));
      });

      const eHandle = container.querySelector('[data-resize-handle="e"]') as HTMLElement;
      expect(eHandle).toBeTruthy();

      fireEvent.mouseDown(eHandle, { clientX: 304, clientY: 320 });
      fireEvent.mouseMove(window, { clientX: 364, clientY: 320 });
      expect(sbEl.style.width).toBe("340px");
      fireEvent.mouseUp(window, { clientX: 364, clientY: 320 });

      expect(onUpdateNode).toHaveBeenCalledWith("sb-stage-resize", {
        layout: expect.objectContaining({
          widthMode: "fixed",
          widthValue: "340px",
        }),
      });

      // Double-click East handle resets Sidebar width to Fit (hug)
      onUpdateNode.mockClear();
      fireEvent.doubleClick(eHandle);
      expect(onUpdateNode).toHaveBeenCalledWith("sb-stage-resize", {
        layout: expect.objectContaining({
          widthMode: "hug",
          widthValue: undefined,
        }),
      });

      // Freeform pointer drag must not convert sidebar to position: absolute
      onUpdateNode.mockClear();
      fireEvent.mouseDown(sbEl, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(window, { clientX: 200, clientY: 180 });
      fireEvent.mouseUp(window, { clientX: 200, clientY: 180 });
      expect(onUpdateNode).not.toHaveBeenCalled();

      // Compiled TSX & CSS honor custom width + --sidebar-width while keeping position sticky
      const files = compileStudioTreeToFiles({
        rootFrame: root,
        outputDir: "components/pages",
        compName: "DashboardPage",
      });
      const tsxFile = files.find((f) => f.filename.endsWith("DashboardPage.tsx"));
      const cssFile = files.find((f) => f.filename.endsWith("DashboardPage.module.css"));
      expect(tsxFile?.content).toContain('"--sidebar-width": "280px"');
      expect(cssFile?.content).toContain("position: sticky;");
      expect(cssFile?.content).toContain("width: 280px;");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("persists resized Sidebar width after mouseUp inside full WebpageStudioWorkspace", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      return window.setTimeout(() => cb(performance.now()), 0);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      window.clearTimeout(id);
    });

    try {
      mockUpsertStudioDocument.mockClear();
      const layoutNode: BackendNode = {
        id: "layout-ws-resize",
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
                  id: "sb-ws",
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

      const stageEl = screen.getByTestId("studio-stage-viewport");
      Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1200 });
      Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 800 });
      Object.defineProperty(stageEl, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 0,
          top: 0,
          right: 1200,
          bottom: 800,
          width: 1200,
          height: 800,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });

      const sbEl = container.querySelector(
        '[data-artboard-id="single-desktop"][data-node-id="sb-ws"]',
      ) as HTMLElement;
      expect(sbEl.style.width).toBe("fit-content");
      Object.defineProperty(sbEl, "offsetWidth", { configurable: true, value: 248 });
      Object.defineProperty(sbEl, "offsetHeight", { configurable: true, value: 600 });
      Object.defineProperty(sbEl, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
          left: 24,
          top: 24,
          right: 272,
          bottom: 624,
          width: 248,
          height: 600,
          x: 24,
          y: 24,
          toJSON: () => ({}),
        }),
      });

      // Select sidebar
      fireEvent.click(sbEl);
      await act(async () => {
        fireEvent.scroll(stageEl);
        await new Promise((r) => setTimeout(r, 15));
      });

      const eHandle = container.querySelector('[data-resize-handle="e"]') as HTMLElement;
      expect(eHandle).toBeTruthy();

      // Drag East handle +100px (248 -> 348) and release
      fireEvent.mouseDown(eHandle, { clientX: 272, clientY: 320 });
      fireEvent.mouseMove(window, { clientX: 372, clientY: 320 });
      expect(sbEl.style.width).toBe("348px");
      fireEvent.mouseUp(window, { clientX: 372, clientY: 320 });

      // Width must remain 348px after activeLiveBox clears on mouseUp!
      expect(sbEl.style.width).toBe("348px");
      expect(screen.getByDisplayValue("348px")).toBeInTheDocument();
      await vi.waitFor(
        () => {
          expect(mockUpsertStudioDocument).toHaveBeenCalled();
        },
        { timeout: 1000 },
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports composable sidebar-group and sidebar-item subcomponents with nested text and input children", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-comp",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;

    const group = buildDefaultStudioNode({
      id: "sb-grp-1",
      name: "Filters",
      componentType: "sidebar-group",
    }) as StudioComponentNode;
    expect(group.slots?.content).toBeDefined();

    const textNode = buildDefaultStudioNode({
      id: "sb-grp-txt",
      name: "Quick Filter",
      componentType: "text",
    });
    const inputNode = buildDefaultStudioNode({
      id: "sb-grp-in",
      name: "Search Input",
      componentType: "input",
    });
    const itemNode = buildDefaultStudioNode({
      id: "sb-grp-item",
      name: "Analytics",
      componentType: "sidebar-item",
    });

    let root = buildDefaultPageStudioRoot("DashboardLayout", true);
    root = insertStudioNode(root, root.id, sidebar, 0);
    root = insertStudioNode(root, sidebar.slots!.content!.id, group);
    root = insertStudioNode(root, group.slots!.content!.id, textNode);
    root = insertStudioNode(root, group.slots!.content!.id, inputNode);
    root = insertStudioNode(root, group.slots!.content!.id, itemNode);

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

    expect(screen.getByText("Filters")).toBeInTheDocument();
    expect(screen.getByText("Quick Filter")).toBeInTheDocument();
    expect(screen.getByText("Analytics")).toBeInTheDocument();
    expect(container.querySelector("input")).not.toBeNull();
    // Empty footer slot is rendered as an interactive drop zone in edit mode
    expect(screen.getByText("Drop into Sidebar Footer")).toBeInTheDocument();

    // Verify compiler emits SidebarGroup, SidebarGroupLabel, SidebarGroupContent, and SidebarMenuItem
    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/layout",
      compName: "DashboardLayout",
      isLayout: true,
    });
    const uiFile = files.find((f) => f.filename.endsWith("DashboardLayout.tsx"));
    expect(uiFile).toBeDefined();
    expect(uiFile!.content).toContain("<SidebarGroup>");
    expect(uiFile!.content).toContain("<SidebarGroupLabel>Filters</SidebarGroupLabel>");
    expect(uiFile!.content).toContain("<SidebarGroupContent>");
    expect(uiFile!.content).toContain("<SidebarMenuItem>");
    expect(uiFile!.content).toContain("Analytics");
    expect(uiFile!.content).toContain("<SidebarTrigger />");
  });

  it("allows selecting and deleting a sidebar-group header node", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-hdr-sel",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;

    const groupNode = sidebar.slots!.content!.children[0] as StudioComponentNode;
    expect(groupNode.componentType).toBe("sidebar-group");
    const headerNode = groupNode.slots?.header?.children[0] as StudioComponentNode;
    expect(headerNode).toBeDefined();
    expect(headerNode.componentType).toBe("text");

    let root = buildDefaultPageStudioRoot("DashboardLayout", true);
    root = insertStudioNode(root, root.id, sidebar, 0);

    const onSelectNode = vi.fn();
    const { rerender } = render(
      <StudioNodeRenderer
        node={root.children[0]!}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    const headerEl = screen.getByText("Navigation");
    fireEvent.click(headerEl);
    expect(onSelectNode).toHaveBeenCalledWith(headerNode.id);

    // Deleting the header node removes the group header from canvas and compiled code
    root = deleteStudioNode(root, headerNode.id);
    rerender(
      <StudioNodeRenderer
        node={root.children[0]!}
        viewport="desktop"
        selectedNodeId={null}
        hoveredNodeId={null}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={onSelectNode}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    expect(screen.queryByText("Navigation")).toBeNull();

    const files = compileStudioTreeToFiles({
      rootFrame: root,
      outputDir: "components/layout",
      compName: "DashboardLayout",
      isLayout: true,
    });
    const uiFile = files.find((f) => f.filename.endsWith("DashboardLayout.tsx"));
    expect(uiFile).toBeDefined();
    expect(uiFile!.content).toContain("<SidebarGroup>");
    expect(uiFile!.content).not.toContain("<SidebarGroupLabel>");
  });

  it("upgrades legacy sidebar-group nodes without slots.header via normalizeStudioNodeTree and does not re-seed after deletion", () => {
    const legacyGroup: StudioComponentNode = {
      id: "legacy-grp",
      nodeType: "component",
      name: "Sidebar-group",
      label: "Sidebar-group",
      componentType: "sidebar-group",
      variant: "default",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      interactionKind: "flow",
      stackTier: "flow",
      propMappings: {
        sidebarGroupLabel: "Sidebar-group",
      },
      slots: {
        content: {
          id: "legacy-grp-slot-content",
          nodeType: "frame",
          name: "Group Content",
          slotKey: "content",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 4 },
          children: [],
        },
      },
    };

    const normalized = normalizeStudioNodeTree(legacyGroup) as StudioComponentNode;
    const hdrNode = normalized.slots?.header?.children[0] as StudioComponentNode;
    expect(hdrNode).toBeDefined();
    expect(hdrNode.componentType).toBe("text");
    expect(hdrNode.label).toBe("Sidebar-group");

    // Deleting the header node leaves slots.header empty; re-normalizing must not re-seed it
    const afterDelete = deleteStudioNode(
      {
        ...buildDefaultPageStudioRoot("Page", false),
        children: [normalized],
      },
      hdrNode.id,
    );
    const reNormalized = normalizeStudioNodeTree(afterDelete.children[0]!) as StudioComponentNode;
    expect(reNormalized.slots?.header?.children).toHaveLength(0);
  });
});
