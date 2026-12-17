import { describe, expect, it } from "vitest";
import type { PageSection } from "../../types/simulation";
import {
  applyFrozenSidebarPosition,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  countChildrenSlots,
  deleteStudioNode,
  duplicateStudioNode,
  ensureLayoutHasChildrenSlot,
  findStudioNodeById,
  flattenStudioTreeToRecords,
  hydrateStudioTreeFromRecords,
  insertStudioNode,
  isSidebarStudioNode,
  migrateSectionsGridToStudioTree,
  moveStudioNode,
  resolveNodeEffectiveLayout,
  sanitizeSidebarStudioNode,
  unwrapStudioFrame,
  wrapStudioNodeInFrame,
} from "../treeEngine";
import type { StudioComponentNode } from "../../types/studio";

describe("Studio treeEngine", () => {
  it("supports insert, wrap, unwrap, duplicate, and move without cycles", () => {
    let root = buildDefaultPageStudioRoot("Home", false);
    const btn = buildDefaultStudioNode({
      id: "btn-1",
      name: "Submit",
      componentType: "button",
    });
    const txt = buildDefaultStudioNode({
      id: "txt-1",
      name: "Title",
      componentType: "text",
    });

    root = insertStudioNode(root, root.id, txt);
    root = insertStudioNode(root, root.id, btn);
    expect(root.children.map((c) => c.id)).toEqual(["txt-1", "btn-1"]);

    // Wrap btn-1 in a horizontal row stack
    const wrapped = wrapStudioNodeInFrame(root, "btn-1", "stack-h");
    expect(wrapped.frameId).toBeTruthy();
    root = wrapped.root;
    const frameNode = findStudioNodeById(root, wrapped.frameId!);
    expect(frameNode?.nodeType).toBe("frame");
    if (frameNode?.nodeType === "frame") {
      expect(frameNode.frameLayout.display).toBe("stack-h");
      expect(frameNode.children.map((c) => c.id)).toEqual(["btn-1"]);
    }

    // Move txt-1 into the wrapper frame at index 0
    root = moveStudioNode(root, "txt-1", wrapped.frameId!, 0);
    const updatedFrame = findStudioNodeById(root, wrapped.frameId!);
    if (updatedFrame?.nodeType === "frame") {
      expect(updatedFrame.children.map((c) => c.id)).toEqual(["txt-1", "btn-1"]);
    }

    // Prevent moving a frame into itself
    const beforeSelfMove = root;
    expect(moveStudioNode(root, wrapped.frameId!, wrapped.frameId!, 0)).toBe(beforeSelfMove);

    // Duplicate btn-1
    const dup = duplicateStudioNode(root, "btn-1");
    expect(dup.duplicatedId).toBeTruthy();
    root = dup.root;
    const afterDupFrame = findStudioNodeById(root, wrapped.frameId!);
    if (afterDupFrame?.nodeType === "frame") {
      expect(afterDupFrame.children.length).toBe(3);
    }

    // Unwrap wrapper frame
    root = unwrapStudioFrame(root, wrapped.frameId!);
    expect(findStudioNodeById(root, wrapped.frameId!)).toBeNull();
    expect(root.children.length).toBe(3);
  });

  it("protects {children} slot in layouts", () => {
    let layoutRoot = buildDefaultPageStudioRoot("DashboardLayout", true);
    expect(countChildrenSlots(layoutRoot)).toBe(1);

    const slotId = layoutRoot.children[0]!.id;
    const afterDelete = deleteStudioNode(layoutRoot, slotId, {
      protectChildrenSlot: true,
    });
    expect(countChildrenSlots(afterDelete)).toBe(1);

    // ensureLayoutHasChildrenSlot restores if missing
    const bareRoot = buildDefaultPageStudioRoot("Bare", false);
    expect(countChildrenSlots(bareRoot)).toBe(0);
    layoutRoot = ensureLayoutHasChildrenSlot(bareRoot);
    expect(countChildrenSlots(layoutRoot)).toBe(1);
  });

  it("cascades desktop -> tablet -> mobile responsive layout overrides", () => {
    const frame = buildDefaultStudioNode({
      id: "row-1",
      name: "Hero Row",
      componentType: "stack-h",
    });
    if (frame.nodeType === "frame") {
      frame.frameLayout.gap = 24;
      frame.responsive = {
        tablet: { gap: 16 },
        mobile: { display: "stack-v", hidden: false },
      };
    }

    const desktop = resolveNodeEffectiveLayout(frame, "desktop");
    expect(desktop.frameLayout?.display).toBe("stack-h");
    expect(desktop.frameLayout?.gap).toBe(24);

    const tablet = resolveNodeEffectiveLayout(frame, "tablet");
    expect(tablet.frameLayout?.display).toBe("stack-h");
    expect(tablet.frameLayout?.gap).toBe(16);

    const mobile = resolveNodeEffectiveLayout(frame, "mobile");
    expect(mobile.frameLayout?.display).toBe("stack-v");
    expect(mobile.frameLayout?.gap).toBe(16);
  });

  it("migrates legacy Lego Grid sections and Layout chrome into recursive Frame trees", () => {
    const legacyPageSections: PageSection[] = [
      {
        id: "sec-1",
        name: "Hero",
        renderMode: "client",
        actions: [],
        gridConfig: { columns: 12, gapPx: 12 },
        componentBindings: [
          {
            id: "b1",
            name: "Heading",
            componentType: "text",
            grid: { colStart: 1, colSpan: 6, rowStart: 1, rowSpan: 1 },
          },
          {
            id: "b2",
            name: "CTA",
            componentType: "button",
            grid: { colStart: 7, colSpan: 3, rowStart: 1, rowSpan: 1 },
          },
        ],
      },
    ];

    const pageTree = migrateSectionsGridToStudioTree(legacyPageSections, {
      isLayout: false,
      pageName: "Landing",
    });
    expect(pageTree.nodeType).toBe("frame");
    expect(pageTree.children.length).toBe(1);
    const secFrame = pageTree.children[0]!;
    expect(secFrame.nodeType).toBe("frame");
    if (secFrame.nodeType === "frame") {
      // Same row items grouped into a horizontal stack-h row
      expect(secFrame.children.length).toBe(1);
      const row = secFrame.children[0]!;
      expect(row.nodeType).toBe("frame");
      if (row.nodeType === "frame") {
        expect(row.frameLayout.display).toBe("stack-h");
        expect(row.children.map((c) => c.id)).toEqual(["b1", "b2"]);
      }
    }

    const legacyLayoutSections: PageSection[] = [
      {
        id: "sec-nav",
        name: "Chrome",
        actions: [],
        componentBindings: [
          { id: "tb", name: "Topbar", componentType: "topbar" },
          { id: "sb", name: "Sidebar", componentType: "sidebar" },
        ],
      },
      {
        id: "sec-children",
        name: "Page Content ({children})",
        actions: [],
        componentBindings: [],
      },
    ];

    const layoutTree = migrateSectionsGridToStudioTree(legacyLayoutSections, {
      isLayout: true,
      pageName: "Private",
    });
    expect(countChildrenSlots(layoutTree)).toBe(1);
    expect(findStudioNodeById(layoutTree, "tb")).toBeTruthy();
    expect(findStudioNodeById(layoutTree, "sb")).toBeTruthy();
  });

  it("builds a nestable div container frame with htmlTag='div'", () => {
    const divNode = buildDefaultStudioNode({
      id: "div-1",
      name: "Div",
      componentType: "div",
    });

    expect(divNode.nodeType).toBe("frame");
    if (divNode.nodeType === "frame") {
      expect(divNode.htmlTag).toBe("div");
      expect(divNode.frameLayout.display).toBe("stack-v");
      expect(divNode.frameLayout.padding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
      expect(divNode.children).toEqual([]);
    }
  });

  it("freezes sidebar position across breakpoints while preserving editable sizes", () => {
    const sidebar = buildDefaultStudioNode({
      id: "sb-frozen-pos",
      name: "Sidebar",
      componentType: "sidebar",
    }) as StudioComponentNode;
    expect(isSidebarStudioNode(sidebar)).toBe(true);

    const mutated: StudioComponentNode = {
      ...sidebar,
      layout: {
        position: "relative",
        pins: { left: "24px", top: "40px" },
        widthMode: "fixed",
        widthValue: "340px",
        heightMode: "fixed",
        heightValue: "560px",
        minWidth: "200px",
        maxWidth: "480px",
        overflow: "auto",
        zIndex: 35,
      },
      responsive: {
        tablet: { position: "fixed", widthMode: "fixed", widthValue: "280px", hidden: true },
        mobile: { position: "absolute", pins: { right: "0px" }, widthMode: "fill" },
      },
    };

    const effectiveDesktop = resolveNodeEffectiveLayout(mutated, "desktop");
    expect(effectiveDesktop.box).toEqual(
      applyFrozenSidebarPosition({
        widthMode: "fixed",
        widthValue: "340px",
        heightMode: "fixed",
        heightValue: "560px",
        minWidth: "200px",
        maxWidth: "480px",
        overflow: "auto",
        zIndex: 35,
      }),
    );

    const effectiveMobile = resolveNodeEffectiveLayout(mutated, "mobile");
    expect(effectiveMobile.box.position).toBe("sticky");
    expect(effectiveMobile.box.pins).toEqual({ top: "0px" });
    expect(effectiveMobile.box.widthMode).toBe("fill");
    expect(effectiveMobile.hidden).toBe(true);

    const sanitized = sanitizeSidebarStudioNode(mutated);
    expect(sanitized.layout.position).toBe("sticky");
    expect(sanitized.layout.pins).toEqual({ top: "0px" });
    expect(sanitized.layout.widthMode).toBe("fixed");
    expect(sanitized.layout.widthValue).toBe("340px");
    expect(sanitized.responsive).toEqual({
      tablet: { widthMode: "fixed", widthValue: "280px", hidden: true },
      mobile: { widthMode: "fill" },
    });
  });

  it("flattens and hydrates grouped containers, component slots, and leaf nodes without childrenIds", () => {
    let root = buildDefaultPageStudioRoot("AppLayout", true);
    const sidebar = buildDefaultStudioNode({
      id: "sb-flat",
      name: "Sidebar",
      componentType: "sidebar",
    });
    const textInput = buildDefaultStudioNode({
      id: "in-flat",
      name: "Filter",
      componentType: "input",
    });

    root = insertStudioNode(root, root.id, sidebar, 0);
    if (sidebar.nodeType === "component" && sidebar.slots?.header) {
      root = insertStudioNode(root, sidebar.slots.header.id, textInput);
    }

    const records = flattenStudioTreeToRecords("layout-1", root);
    const sbRecord = records.find((r) => r.nodeId === "sb-flat");
    const inputRecord = records.find((r) => r.nodeId === "in-flat");

    expect(sbRecord).toBeDefined();
    expect(sbRecord?.childrenIds).toHaveLength(3);
    expect(sbRecord?.childrenIds).toEqual(
      expect.arrayContaining([
        "sb-flat-slot-header",
        "sb-flat-slot-content",
        "sb-flat-slot-footer",
      ]),
    );
    expect(inputRecord).toBeDefined();
    expect(inputRecord?.parentId).toBe("sb-flat-slot-header");
    expect(inputRecord?.childrenIds).toBeUndefined();

    const hydrated = hydrateStudioTreeFromRecords(records);
    expect(hydrated).toEqual(root);
  });
});
