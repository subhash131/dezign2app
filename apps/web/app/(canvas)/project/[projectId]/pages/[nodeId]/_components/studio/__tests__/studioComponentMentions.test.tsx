import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { StudioFrameNode } from "@workspace/canvas";
import {
  applyStudioMentionSelection,
  filterStudioMentionItems,
  flattenStudioMentionItems,
  parseActiveMentionQuery,
  resolveStudioMentionsInText,
} from "../studioMentionUtils";
import { StudioComponentMentionPopover } from "../StudioComponentMentionPopover";
import { StudioEditorOverlay } from "../StudioEditorOverlay";

function makeSampleRoot(): StudioFrameNode {
  return {
    id: "root-signup",
    nodeType: "frame",
    name: "/signup",
    label: "/signup",
    layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
    frameLayout: { display: "stack-v", gap: 16 },
    children: [
      {
        id: "row-1",
        nodeType: "frame",
        name: "Row",
        label: "Row",
        layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        frameLayout: { display: "stack-h", gap: 12 },
        responsive: {
          mobile: { display: "stack-v" },
        },
        children: [
          {
            id: "btn-signup",
            nodeType: "component",
            name: "SignUp",
            label: "SignUp",
            componentType: "button",
            layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
          },
          {
            id: "inp-email",
            nodeType: "component",
            name: "Input",
            label: "Input",
            componentType: "input",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          },
          {
            id: "inp-pass",
            nodeType: "component",
            name: "Input",
            label: "Input",
            componentType: "input",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          },
        ],
      },
    ],
  };
}

describe("Studio component @mentions", () => {
  it("flattens nodes with unique slugs and viewport-aware display labels", () => {
    const root = makeSampleRoot();
    const desktopItems = flattenStudioMentionItems(root, "desktop");
    const rowDesktop = desktopItems.find((i) => i.nodeId === "row-1");
    expect(rowDesktop?.typeLabel).toBe("Stack H");

    const mobileItems = flattenStudioMentionItems(root, "mobile");
    const rowMobile = mobileItems.find((i) => i.nodeId === "row-1");
    expect(rowMobile?.typeLabel).toBe("Stack V");

    // Duplicate "Input" labels get unique slugs
    const inputs = desktopItems.filter((i) => i.label === "Input");
    expect(inputs.length).toBe(2);
    expect(new Set(inputs.map((i) => i.slug)).size).toBe(2);
  });

  it("filters by label/typeLabel and resolves @mentions back to exact nodeIds", () => {
    const items = flattenStudioMentionItems(makeSampleRoot(), "desktop");
    const stackHMatches = filterStudioMentionItems(items, "stack h");
    expect(stackHMatches.map((i) => i.nodeId)).toEqual(["row-1"]);

    const parsed = parseActiveMentionQuery("make @ro", 8);
    expect(parsed).not.toBeNull();
    const rowItem = items.find((i) => i.nodeId === "row-1")!;
    const applied = applyStudioMentionSelection({
      text: "make @ro",
      parsed: parsed!,
      item: rowItem,
    });
    expect(applied.nextText).toBe("make @Row ");

    const resolved = resolveStudioMentionsInText(
      "make @Row vertical and widen @SignUp",
      items,
    );
    expect(resolved.map((r) => r.nodeId)).toEqual(["row-1", "btn-signup"]);
  });

  it("highlights on hover, clears on mouse leave, and selects on click in popover", () => {
    const items = flattenStudioMentionItems(makeSampleRoot(), "desktop");
    const onHoverIndex = vi.fn();
    const onHoverNode = vi.fn();
    const onSelectItem = vi.fn();

    render(
      <StudioComponentMentionPopover
        items={items}
        filterQuery=""
        activeIndex={0}
        onHoverIndex={onHoverIndex}
        onHoverNode={onHoverNode}
        onSelectItem={onSelectItem}
      />,
    );

    const rowOption = screen
      .getByTestId("studio-mention-popover")
      .querySelector('[data-studio-mention-node-id="row-1"]') as HTMLElement;
    expect(rowOption).toBeTruthy();
    fireEvent.mouseEnter(rowOption);
    expect(onHoverIndex).toHaveBeenCalledWith(1);
    expect(onHoverNode).toHaveBeenCalledWith("row-1");

    const listbox = screen.getByTestId("studio-mention-popover");
    fireEvent.mouseLeave(listbox);
    expect(onHoverNode).toHaveBeenCalledWith(null);

    fireEvent.click(rowOption);
    expect(onSelectItem).toHaveBeenCalledWith(
      expect.objectContaining({ nodeId: "row-1" }),
    );
  });

  it("renders prominent purple hover outline on StudioEditorOverlay when hoverProminent is true", () => {
    render(
      <StudioEditorOverlay
        selectedRects={[]}
        hoveredRects={[
          {
            key: "single-desktop::row-1",
            artboardId: "single-desktop",
            nodeId: "row-1",
            x: 10,
            y: 40,
            width: 300,
            height: 60,
          },
        ]}
        viewportBounds={{ width: 800, height: 600 }}
        hoveredLabel="Row"
        hoverProminent
      />,
    );

    const overlayHover = screen.getByTestId("overlay-hover-single-desktop-row-1");
    expect(overlayHover.className).toContain("border-2");
    expect(overlayHover.className).toContain("border-violet-500");
    expect(screen.getByText("Row")).toBeTruthy();
  });
});
