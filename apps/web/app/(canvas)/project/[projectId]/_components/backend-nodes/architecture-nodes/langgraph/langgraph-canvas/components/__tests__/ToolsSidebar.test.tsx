import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ToolsSidebar } from "../ToolsSidebar";
import { useSidebarStore } from "@/lib/stores/sidebarStore";

describe("LangGraph ToolsSidebar collapsibility", () => {
  beforeEach(() => {
    useSidebarStore.setState({
      langGraphToolsOpen: true,
      langGraphToolsWidth: 240,
    });
  });

  it("collapses to a floating Tools trigger and expands back", () => {
    const onAddStep = vi.fn();
    render(<ToolsSidebar onAddStep={onAddStep} />);

    const collapseBtn = screen.getByRole("button", {
      name: "Collapse Tools Sidebar",
    });
    fireEvent.click(collapseBtn);

    expect(useSidebarStore.getState().langGraphToolsOpen).toBe(false);

    const openTrigger = screen.getByTitle("Open Tools Sidebar");
    fireEvent.click(openTrigger);

    expect(useSidebarStore.getState().langGraphToolsOpen).toBe(true);
  });

  it("renders nothing when hidden (when left InspectorSidebar is open)", () => {
    const onAddStep = vi.fn();
    const { container } = render(<ToolsSidebar onAddStep={onAddStep} hidden />);

    expect(container.firstChild).toBeNull();
  });
});
