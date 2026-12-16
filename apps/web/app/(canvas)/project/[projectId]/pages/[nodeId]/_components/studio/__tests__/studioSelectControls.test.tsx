import React from "react";
import { describe, expect, it, vi, beforeAll } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PageSection, StudioNode } from "@workspace/canvas";
import { buildDefaultStudioNode } from "@workspace/canvas";
import { StudioRightInspector } from "../StudioRightInspector";

beforeAll(() => {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

describe("StudioRightInspector shadcn Select controls", () => {
  const sampleNode: StudioNode = {
    ...buildDefaultStudioNode({
      id: "btn-1",
      name: "SubmitBtn",
      componentType: "button",
    }),
    valueStateName: "isSubmitting",
    actionId: "act-1",
  };

  const sampleSections: PageSection[] = [
    {
      id: "sec-1",
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      separateUiAndCode: true,
      componentBindings: [],
      states: [{ id: "st-1", name: "isSubmitting", type: "boolean", initialValue: "false" }],
      actions: [{ id: "act-1", name: "submitForm", event: "onClick", actionType: "custom" }],
    },
  ];

  it("renders zero native <select> elements across all inspector tabs", () => {
    const { container } = render(
      <StudioRightInspector
        selectedNode={sampleNode}
        isRootNode={false}
        viewport="desktop"
        sections={sampleSections}
        onUpdateNode={vi.fn()}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Tokens/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Data/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Motion/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(0);
  });

  it("clears bound state variable when selecting None in shadcn Select", () => {
    const onUpdateNode = vi.fn();
    render(
      <StudioRightInspector
        selectedNode={sampleNode}
        isRootNode={false}
        viewport="desktop"
        sections={sampleSections}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Data/i }));
    const comboboxes = screen.getAllByRole("combobox");
    // Bound State Variable is the first combobox on the Data tab
    fireEvent.keyDown(comboboxes[0]!, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "None" }));

    expect(onUpdateNode).toHaveBeenCalledWith("btn-1", {
      valueStateName: undefined,
      valueStateId: undefined,
      valueStoreName: undefined,
      valueSourceType: "local",
    });
  });
});
