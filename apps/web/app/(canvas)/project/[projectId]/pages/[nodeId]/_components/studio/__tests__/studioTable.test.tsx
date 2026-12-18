import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  collectStudioComponentNodes,
  insertStudioNode,
  migrateSectionsGridToStudioTree,
  type StudioComponentNode,
} from "@workspace/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
import { StudioNodeRenderer } from "../StudioNodeRenderer";
import { InspectorStyleTab } from "../inspector/InspectorStyleTab";
import { normalizeStudioNodeTree } from "../studioLayoutUtils";

describe("Table Studio primitive & compiler", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders Table with TableCaption and TableFooter in preview and compiles Next.js JSX", () => {
    const built = buildDefaultStudioNode({
      id: "tbl-1",
      name: "Invoices Table",
      componentType: "table",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }
    built.propMappings = {
      tableCaption: "A list of your recent invoices.",
      tableFooterLabel: "Total",
      tableFooterValue: "$2,500.00",
      tablePreviewRows: 4,
    };

    const { container } = render(
      <StudioNodeRenderer
        node={built}
        viewport="desktop"
        selectedNodeId={built.id}
        hoveredNodeId={null}
        readOnly={false}
        devicePreview={false}
        showInlineSelection={true}
        customComponents={[]}
        motionReplayKey={0}
        onSelectNode={vi.fn()}
        onHoverNode={vi.fn()}
        onUpdateNode={vi.fn()}
      />,
    );

    expect(container.querySelector('[data-slot="table-caption"]')?.textContent).toContain(
      "A list of your recent invoices.",
    );
    expect(container.querySelector('[data-slot="table-footer"]')?.textContent).toContain("Total");
    expect(container.querySelector('[data-slot="table-footer"]')?.textContent).toContain(
      "$2,500.00",
    );
    expect(
      container.querySelectorAll('[data-slot="table-body"] [data-slot="table-row"]').length,
    ).toBe(4);
    expect(container.querySelector('[data-brick-id="tbl-1-header"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="tbl-1-head-name"]')).toBeTruthy();
    expect(container.querySelector('[data-brick-id="tbl-1-cell-status"]')).toBeTruthy();

    const root = buildDefaultPageStudioRoot("TableTest");
    const updatedRoot = insertStudioNode(root, root.id, built);
    if (updatedRoot.nodeType !== "frame") {
      throw new Error("Expected frame root");
    }

    const files = compileStudioTreeToFiles({
      rootFrame: updatedRoot,
      outputDir: "app/table-test",
      compName: "TableTestPage",
    });
    const uiCode = files.map((f) => f.content).join("\n");
    expect(uiCode).toContain("@workspace/ui/components/table");
    expect(uiCode).toContain("TableCaption");
    expect(uiCode).toContain("TableFooter");
    expect(uiCode).toContain("<TableCaption>");
    expect(uiCode).toContain("A list of your recent invoices.");
    expect(uiCode).toContain("<TableFooter>");
    expect(uiCode).toContain("$2,500.00");
  });

  it("renders Columns and Preview Rows controls in InspectorStyleTab for table", () => {
    const built = buildDefaultStudioNode({
      id: "tbl-2",
      name: "Invoices Table",
      componentType: "table",
    });
    if (built.nodeType !== "component") {
      throw new Error("Expected component node");
    }

    const onUpdateNode = vi.fn();
    const { container, getByLabelText } = render(
      <InspectorStyleTab
        selectedNode={built}
        isRootNode={false}
        isSidebarNode={false}
        effectiveBox={{ position: "relative", widthMode: "fill", heightMode: "hug" }}
        style={{}}
        allStateObjects={[]}
        appRouterEntries={[]}
        onSwitchToDataTab={vi.fn()}
        onUpdateNode={onUpdateNode}
        onPatchLayout={vi.fn()}
        onPatchStyle={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(container.textContent).toContain("Columns");
    expect(container.textContent).toContain("Preview Rows");

    fireEvent.click(getByLabelText("Increase columns"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "tbl-2",
      expect.objectContaining({
        collectionConfig: expect.objectContaining({
          columns: expect.arrayContaining([expect.objectContaining({ id: "col-4" })]),
        }),
      }),
    );

    fireEvent.click(getByLabelText("Increase preview rows"));
    expect(onUpdateNode).toHaveBeenCalledWith(
      "tbl-2",
      expect.objectContaining({
        propMappings: expect.objectContaining({ tablePreviewRows: 3 }),
      }),
    );
  });

  it("migrates legacy section table bindings and upgrades single-block studio table nodes into composable Table Parts", () => {
    const migrated = migrateSectionsGridToStudioTree(
      [
        {
          id: "sec-tbl",
          name: "Main",
          layout: "stack",
          componentBindings: [
            {
              id: "tbl-legacy",
              name: "Orders Table",
              label: "Orders Table",
              componentType: "table",
              propMappings: {
                tableCaption: "Recent orders.",
                tableFooterLabel: "Sum",
                tableFooterValue: "$999.00",
              },
            },
          ],
        },
      ],
      { isLayout: false, pageName: "OrdersPage", rootId: "root-orders" },
    );

    const migratedTable = collectStudioComponentNodes(migrated).find(
      (n) => n.componentType === "table",
    );
    expect(migratedTable?.slots?.content?.name).toBe("Table Parts");
    expect(
      migratedTable?.slots?.content?.children.map((c) =>
        c.nodeType === "component" ? c.componentType : null,
      ),
    ).toEqual(["table-header", "table-body", "table-footer", "table-caption"]);

    const flatSavedTable: StudioComponentNode = {
      id: "tbl-saved",
      nodeType: "component",
      name: "Table",
      label: "Table",
      componentType: "table",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
    };
    const upgraded = normalizeStudioNodeTree(flatSavedTable) as StudioComponentNode;
    expect(upgraded.slots?.content?.name).toBe("Table Parts");
    expect(upgraded.slots?.content?.children).toHaveLength(4);

    const emptiedTable: StudioComponentNode = {
      ...upgraded,
      slots: {
        ...upgraded.slots,
        content: {
          ...upgraded.slots!.content!,
          children: [],
        },
      },
    };
    const reNormalized = normalizeStudioNodeTree(emptiedTable) as StudioComponentNode;
    expect(reNormalized.slots?.content?.children).toHaveLength(0);
  });
});
