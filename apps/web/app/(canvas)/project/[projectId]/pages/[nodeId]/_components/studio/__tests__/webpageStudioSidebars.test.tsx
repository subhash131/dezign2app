import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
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

function makePageNode(): BackendNode {
  return {
    id: "page-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Home",
      sections: [
        {
          id: "sec-1",
          name: "Main Board",
          renderMode: "client",
          loadStrategy: "eager",
          actions: [],
          separateUiAndCode: true,
          componentBindings: [
            {
              id: "brick-1",
              name: "SubmitBtn",
              label: "Submit",
              componentType: "button",
              variant: "default",
              grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ],
        },
      ],
    },
  };
}

function renderWorkspace() {
  const pageNode = makePageNode();
  return render(
    <WebpageStudioWorkspace
      projectId="proj-1"
      projectName="Test"
      pageNode={pageNode}
      webAppNode={null}
      allNodes={[pageNode]}
      allEdges={[]}
      outputDir=""
    />,
  );
}

describe("WebpageStudioWorkspace collapsible and resizable sidebars", () => {
  beforeEach(() => {
    mockUpsertStudioDocument.mockClear();
  });

  it("renders both sidebars expanded by default at their default widths", () => {
    renderWorkspace();

    const leftSidebar = screen.getByTestId("studio-left-sidebar");
    const rightSidebar = screen.getByTestId("studio-right-sidebar");

    expect(leftSidebar).toHaveStyle({ width: "256px" });
    expect(rightSidebar).toHaveStyle({ width: "288px" });
    expect(leftSidebar).toHaveAttribute("data-collapsed", "false");
    expect(rightSidebar).toHaveAttribute("data-collapsed", "false");
    expect(leftSidebar).toBeVisible();
    expect(rightSidebar).toBeVisible();

    expect(screen.getByTestId("studio-left-resize-handle")).toBeVisible();
    expect(screen.getByTestId("studio-right-resize-handle")).toBeVisible();
  });

  it("collapses and expands both left and right sidebars while preserving internal tab state", () => {
    renderWorkspace();

    // Switch left panel to Assets tab and right inspector to Motion tab
    fireEvent.click(screen.getByRole("button", { name: "Assets" }));
    expect(screen.getByPlaceholderText("Search frames & components...")).toBeInTheDocument();

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Motion/i }));
    expect(screen.getByText("Framer Motion Preset")).toBeInTheDocument();

    // Collapse left sidebar
    const leftToggle = screen.getByRole("button", { name: "Collapse left sidebar" });
    expect(leftToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(leftToggle);

    const leftSidebar = screen.getByTestId("studio-left-sidebar");
    expect(leftSidebar).toHaveAttribute("data-collapsed", "true");
    expect(leftSidebar).toHaveStyle({ width: "0px" });
    expect(leftSidebar).toHaveAttribute("aria-hidden", "true");
    expect(leftSidebar).toHaveClass("opacity-0", "invisible", "pointer-events-none");
    expect(screen.getByTestId("studio-left-resize-handle")).toHaveClass(
      "w-0",
      "opacity-0",
      "pointer-events-none",
    );
    const expandLeft = screen.getByRole("button", { name: "Expand left sidebar" });
    expect(expandLeft).toHaveAttribute("aria-expanded", "false");

    // Collapse right sidebar
    const rightToggle = screen.getByRole("button", { name: "Collapse right sidebar" });
    expect(rightToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(rightToggle);

    expect(rightSidebar).toHaveAttribute("data-collapsed", "true");
    expect(rightSidebar).toHaveStyle({ width: "0px" });
    expect(rightSidebar).toHaveAttribute("aria-hidden", "true");
    expect(rightSidebar).toHaveClass("opacity-0", "invisible", "pointer-events-none");
    expect(screen.getByTestId("studio-right-resize-handle")).toHaveClass(
      "w-0",
      "opacity-0",
      "pointer-events-none",
    );
    const expandRight = screen.getByRole("button", { name: "Expand right sidebar" });
    expect(expandRight).toHaveAttribute("aria-expanded", "false");

    // Expand both and verify internal tabs were preserved
    fireEvent.click(expandLeft);
    fireEvent.click(expandRight);

    expect(leftSidebar).toHaveAttribute("data-collapsed", "false");
    expect(rightSidebar).toHaveAttribute("data-collapsed", "false");
    expect(leftSidebar).toHaveStyle({ width: "256px" });
    expect(rightSidebar).toHaveStyle({ width: "288px" });
    expect(leftSidebar).toBeVisible();
    expect(rightSidebar).toBeVisible();
    expect(screen.getByPlaceholderText("Search frames & components...")).toBeInTheDocument();
    expect(screen.getByText("Framer Motion Preset")).toBeInTheDocument();
  });

  it("resizes the left sidebar by dragging and clamps within min/max bounds", () => {
    renderWorkspace();

    const leftSidebar = screen.getByTestId("studio-left-sidebar");
    const leftHandle = screen.getByTestId("studio-left-resize-handle");

    // Drag right by +80px -> 256 + 80 = 336px
    fireEvent.mouseDown(leftHandle, { button: 0, clientX: 256 });
    fireEvent.mouseMove(window, { clientX: 336 });
    expect(leftSidebar).toHaveStyle({ width: "336px" });
    fireEvent.mouseUp(window);

    // Clamp at max (480px)
    fireEvent.mouseDown(leftHandle, { button: 0, clientX: 336 });
    fireEvent.mouseMove(window, { clientX: 900 });
    expect(leftSidebar).toHaveStyle({ width: "480px" });
    fireEvent.mouseUp(window);

    // Clamp at min (192px)
    fireEvent.mouseDown(leftHandle, { button: 0, clientX: 480 });
    fireEvent.mouseMove(window, { clientX: 50 });
    expect(leftSidebar).toHaveStyle({ width: "192px" });
    fireEvent.mouseUp(window);

    // Double-click resets to default (256px)
    fireEvent.doubleClick(leftHandle);
    expect(leftSidebar).toHaveStyle({ width: "256px" });
  });

  it("resizes the right sidebar by dragging, supports Escape cancel, and supports keyboard resizing", () => {
    renderWorkspace();

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    const rightHandle = screen.getByTestId("studio-right-resize-handle");

    // Drag left by 60px (clientX decreases) -> 288 + 60 = 348px
    fireEvent.mouseDown(rightHandle, { button: 0, clientX: 1000 });
    fireEvent.mouseMove(window, { clientX: 940 });
    expect(rightSidebar).toHaveStyle({ width: "348px" });
    fireEvent.mouseUp(window);

    // Escape cancels an in-progress drag and reverts width
    fireEvent.mouseDown(rightHandle, { button: 0, clientX: 940 });
    fireEvent.mouseMove(window, { clientX: 840 });
    expect(rightSidebar).toHaveStyle({ width: "448px" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(rightSidebar).toHaveStyle({ width: "348px" });

    // Keyboard resize: ArrowLeft widens right sidebar by 16px -> 364px
    fireEvent.keyDown(rightHandle, { key: "ArrowLeft" });
    expect(rightSidebar).toHaveStyle({ width: "364px" });

    // End -> max (520px), Home -> min (240px)
    fireEvent.keyDown(rightHandle, { key: "End" });
    expect(rightSidebar).toHaveStyle({ width: "520px" });
    fireEvent.keyDown(rightHandle, { key: "Home" });
    expect(rightSidebar).toHaveStyle({ width: "240px" });
  });
});
