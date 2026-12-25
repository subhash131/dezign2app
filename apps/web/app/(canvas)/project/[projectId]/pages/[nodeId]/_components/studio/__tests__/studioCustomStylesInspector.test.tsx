import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  type StudioComponentNode,
  type StudioFrameNode,
} from "@workspace/canvas";
import { StudioRightInspector } from "../StudioRightInspector";

function renderInspector(
  node: StudioFrameNode | StudioComponentNode,
  overrides?: {
    onUpdateNode?: ReturnType<typeof vi.fn>;
  },
) {
  const root = buildDefaultPageStudioRoot("Signup", false);
  const onUpdateNode = overrides?.onUpdateNode ?? vi.fn();
  const utils = render(
    <StudioRightInspector
      selectedNode={node}
      studioRoot={root}
      isRootNode={false}
      viewport="desktop"
      sections={[]}
      onUpdateNode={onUpdateNode}
      onDeleteNode={vi.fn()}
      onDuplicateNode={vi.fn()}
      onWrapInFrame={vi.fn()}
      onUnwrapFrame={vi.fn()}
      onOpenOverlayArtboard={vi.fn()}
      onSaveAsCustomComponent={vi.fn()}
    />,
  );
  return { ...utils, onUpdateNode };
}

describe("InspectorCustomStylesSection", () => {
  it("shows customClassName tokens and active custom styles for a frame and supports removing them", () => {
    const frame: StudioFrameNode = {
      ...buildDefaultPageStudioRoot("Main", false),
      id: "frame-main",
      name: "Main Content",
      label: "Main Content",
      style: {
        customClassName: "bg-card border rounded-lg",
        background: "#1e293b",
        padding: "12px 24px",
        borderRadius: "12px",
      },
    };

    const { onUpdateNode } = renderInspector(frame);

    expect(screen.getByText("Class Names")).toBeInTheDocument();
    expect(screen.getByLabelText("Custom class names")).toHaveValue(
      "bg-card border rounded-lg",
    );
    expect(screen.getByText("bg-card")).toBeInTheDocument();
    expect(screen.getByText("border")).toBeInTheDocument();
    expect(screen.getByText("rounded-lg")).toBeInTheDocument();

    expect(screen.getByText("Custom Styles (3)")).toBeInTheDocument();
    expect(screen.getByText("#1e293b")).toBeInTheDocument();
    expect(screen.getByText("12px 24px")).toBeInTheDocument();
    expect(screen.getByText("12px")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Remove class border"));
    expect(onUpdateNode).toHaveBeenCalledWith("frame-main", {
      style: expect.objectContaining({
        customClassName: "bg-card rounded-lg",
      }),
    });

    fireEvent.click(screen.getByLabelText("Remove style padding"));
    expect(onUpdateNode).toHaveBeenCalledWith("frame-main", {
      style: expect.objectContaining({
        padding: undefined,
      }),
    });
  });

  it("shows inline and dynamic extraProps.className bindings on a component node", () => {
    const btn = buildDefaultStudioNode({
      id: "btn-1",
      name: "Submit",
      componentType: "button",
    }) as StudioComponentNode;
    btn.style = {
      customClassName: "shadow-sm",
    };
    btn.propMappings = {
      extraProps: {
        className: {
          mode: "inline",
          value: "w-full tracking-wide",
        },
      },
    };

    const { onUpdateNode, rerender } = renderInspector(btn);

    expect(screen.getByText("shadow-sm")).toBeInTheDocument();
    expect(screen.getByText("w-full")).toBeInTheDocument();
    expect(screen.getByText("tracking-wide")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Remove prop class w-full"));
    expect(onUpdateNode).toHaveBeenCalledWith("btn-1", {
      propMappings: {
        extraProps: {
          className: {
            mode: "inline",
            value: "tracking-wide",
          },
        },
      },
    });

    const dynamicBtn: StudioComponentNode = {
      ...btn,
      propMappings: {
        extraProps: {
          className: {
            mode: "store_var",
            value: "buttonClass",
          },
        },
      },
    };
    rerender(
      <StudioRightInspector
        selectedNode={dynamicBtn}
        studioRoot={buildDefaultPageStudioRoot("Signup", false)}
        isRootNode={false}
        viewport="desktop"
        sections={[]}
        onUpdateNode={onUpdateNode}
        onDeleteNode={vi.fn()}
        onDuplicateNode={vi.fn()}
        onWrapInFrame={vi.fn()}
        onUnwrapFrame={vi.fn()}
        onOpenOverlayArtboard={vi.fn()}
        onSaveAsCustomComponent={vi.fn()}
      />,
    );

    expect(screen.getByText("buttonClass")).toBeInTheDocument();
    expect(screen.getByText("var")).toBeInTheDocument();
  });

  it("renders 4-side Padding inputs in Appearance section for components and updates style.padding", () => {
    const btn = buildDefaultStudioNode({
      id: "btn-pad",
      name: "Submit",
      componentType: "button",
    }) as StudioComponentNode;
    btn.style = { padding: "12px 24px" };
    const { onUpdateNode } = renderInspector(btn);

    expect(screen.getAllByText("Padding (T / R / B / L px)")).toHaveLength(1);
    expect(screen.getByLabelText("Padding top")).toHaveValue(12);
    expect(screen.getByLabelText("Padding right")).toHaveValue(24);
    expect(screen.getByLabelText("Padding bottom")).toHaveValue(12);
    expect(screen.getByLabelText("Padding left")).toHaveValue(24);

    const paddingRightInput = screen.getByLabelText("Padding right");
    fireEvent.change(paddingRightInput, {
      target: { value: "32" },
    });
    fireEvent.blur(paddingRightInput);
    expect(onUpdateNode).toHaveBeenCalledWith("btn-pad", {
      style: expect.objectContaining({ padding: "12px 32px 12px 24px" }),
    });
  });

  it("renders only one 4-side Padding control for frames and updates frameLayout.padding", () => {
    const frame = buildDefaultPageStudioRoot("Card", false);
    const { onUpdateNode } = renderInspector(frame);

    expect(screen.getAllByText("Padding (T / R / B / L px)")).toHaveLength(1);
    expect(screen.queryByPlaceholderText("e.g. 12px 24px")).not.toBeInTheDocument();

    const paddingTopInput = screen.getByLabelText("Padding top");
    fireEvent.change(paddingTopInput, {
      target: { value: "20" },
    });
    fireEvent.blur(paddingTopInput);
    expect(onUpdateNode).toHaveBeenCalledWith(
      frame.id,
      expect.objectContaining({
        frameLayout: expect.objectContaining({
          padding: expect.objectContaining({ top: 20 }),
        }),
      }),
    );
  });

  it("hides Padding inputs for separator components", () => {
    const sep = buildDefaultStudioNode({
      id: "sep-1",
      name: "Divider",
      componentType: "separator",
    }) as StudioComponentNode;
    renderInspector(sep);

    expect(
      screen.queryByText("Padding (T / R / B / L px)"),
    ).not.toBeInTheDocument();
  });
});
