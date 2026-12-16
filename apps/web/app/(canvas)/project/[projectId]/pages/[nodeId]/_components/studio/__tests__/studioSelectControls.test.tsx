import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import type { PageSection, StudioComponentNode } from "@workspace/canvas";
import { buildDefaultPageStudioRoot, buildDefaultStudioNode } from "@workspace/canvas";
import { StudioRightInspector } from "../StudioRightInspector";
import { StudioDesignStage } from "../StudioDesignStage";

describe("Studio shadcn Select controls", () => {
  const sampleNode: StudioComponentNode = {
    ...(buildDefaultStudioNode({
      id: "btn-1",
      name: "SubmitBtn",
      componentType: "button",
    }) as StudioComponentNode),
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
      states: [{ id: "st-1", name: "isSubmitting", type: "boolean", defaultValue: false }],
      actions: [{ id: "act-1", name: "submitForm", event: "onClick", actionType: "custom" }],
    },
  ];

  it("renders shadcn Select triggers and zero native <select> elements across all StudioRightInspector tabs", () => {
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
    expect(container.querySelectorAll('[data-slot="select-trigger"]').length).toBeGreaterThan(0);
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(0);
    expect(screen.getByText("Relative (Flow)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tokens/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll('[data-slot="select-trigger"]').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Data/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll('[data-slot="select-trigger"]').length).toBeGreaterThan(0);
    expect(screen.getByText("isSubmitting (local)")).toBeInTheDocument();
    expect(screen.getByText("submitForm")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Motion/i }));
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll('[data-slot="select-trigger"]').length).toBeGreaterThan(0);
    expect(screen.getByText("None (Static)")).toBeInTheDocument();
  });

  it("renders shadcn Select for child page preview in StudioDesignStage without native <select>", () => {
    const layoutRoot = buildDefaultPageStudioRoot("Root", true);
    const layoutNode: BackendNode = {
      id: "layout-root",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Root Layout",
        isLayout: true,
        layoutScope: "root",
        studioSchemaVersion: 2,
        studioRoot: layoutRoot,
      },
    };
    const childPage: BackendNode = {
      id: "page-child",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/dashboard",
        studioSchemaVersion: 2,
        studioRoot: buildDefaultPageStudioRoot("Dashboard", false),
      },
    };

    const { container } = render(
      <StudioDesignStage
        activeTargetNode={layoutNode}
        segmentChain={[
          {
            id: layoutNode.id,
            node: layoutNode,
            kind: "root-layout",
            label: "app/layout.tsx",
            appFilePath: "app/layout.tsx",
            routeGroupPath: "",
          },
        ]}
        studioRoot={layoutRoot}
        childPagesForLayout={[childPage]}
        selectedNodeId={null}
        activeOverlayNodeId={null}
        viewport="desktop"
        darkPreview={false}
        motionReplayKey={0}
        customComponents={[]}
        onSelectTargetNode={vi.fn()}
        onSelectNode={vi.fn()}
        onUpdateNode={vi.fn()}
        onInsertIntoFrame={vi.fn()}
        onMoveNode={vi.fn()}
        onOpenOverlay={vi.fn()}
        onCloseOverlay={vi.fn()}
      />,
    );

    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.querySelectorAll('[data-slot="select-trigger"]').length).toBe(1);
    expect(screen.getByText("{children} slot")).toBeInTheDocument();
  });
});
