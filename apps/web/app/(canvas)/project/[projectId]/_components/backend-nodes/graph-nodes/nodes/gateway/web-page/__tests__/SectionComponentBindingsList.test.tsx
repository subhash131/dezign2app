import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PageSection, StudioFrameNode } from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { SectionComponentBindingsList } from "../SectionComponentBindingsList";
import { StudioComponentInspectorSection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-component-config/StudioComponentInspectorSection";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className, style, title, type, position }: any) => (
    <div
      data-testid={`handle-${id}`}
      data-handle-type={type}
      data-handle-position={position}
      className={className}
      style={style}
      title={title}
    />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

describe("SectionComponentBindingsList (read-only stacked view) & StudioComponentInspectorSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useBackendCanvasStore.setState({
      projectId: "proj-1",
      nodes: [],
      edges: [],
      activeConfigItem: null,
    });
  });

  it("renders read-only stacked components & nested elements without mutating buttons and opens sidebar with selectedElementId", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [
        {
          id: "act-pw",
          name: "handlePasswordChange",
          event: "change",
        },
      ],
      stateObjects: [],
      componentBindings: [
        {
          id: "comp-input",
          name: "Input",
          label: "Input",
          componentType: "input",
          actionId: "act-pw",
          actionName: "handlePasswordChange",
          triggerEvent: "change",
        },
        {
          id: "group-1",
          name: "Input-group",
          label: "Input-group",
          componentType: "input",
          elements: [
            {
              id: "el-email",
              name: "EmailField",
              label: "EmailField",
              elementType: "input",
              valueStateName: "email",
            },
            {
              id: "el-submit",
              name: "SubmitBtn",
              label: "SubmitBtn",
              elementType: "button",
              actionId: "act-pw",
              actionName: "handlePasswordChange",
              triggerEvent: "click",
            },
          ],
        },
      ],
    };

    render(<SectionComponentBindingsList nodeId="page-1" section={section} />);

    // Read-only: no add, generate, rename, play, gear, Studio, or delete buttons
    expect(screen.queryByTitle("Add a UI component")).toBeNull();
    expect(screen.queryByTitle(/Auto-generate form/i)).toBeNull();
    expect(screen.queryByTitle("Rename component")).toBeNull();
    expect(screen.queryByTitle("Simulate action flow")).toBeNull();
    expect(screen.queryByTitle("Configure component properties")).toBeNull();
    expect(screen.queryByTitle("Delete component mapping")).toBeNull();
    expect(screen.queryByTitle("Edit in Webpage Studio")).toBeNull();

    // Standalone and nested elements are shown in stacked view
    expect(screen.getByText("Input")).toBeTruthy();
    expect(screen.getByText("Input-group")).toBeTruthy();
    expect(screen.getByText("2 elements")).toBeTruthy();
    expect(screen.getByText("EmailField")).toBeTruthy();
    expect(screen.getByText("SubmitBtn")).toBeTruthy();

    // Direct target handles are rendered flush on the node edge for standalone components and nested elements
    const standaloneHandle = screen.getByTestId("handle-component-in:sec-1:comp-input");
    expect(standaloneHandle.className).toContain("-left-[7px]");
    const nestedEmailHandle = screen.getByTestId("handle-component-in:sec-1:group-1:el-email");
    expect(nestedEmailHandle.className).toContain("-left-[7px]");
    expect(nestedEmailHandle.parentElement?.className).toContain("relative");
    expect(nestedEmailHandle.parentElement?.parentElement?.className).not.toContain("pl-4");

    // Clicking standalone component opens sectionComponent without selectedElementId
    fireEvent.click(screen.getByText("Input"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "comp-input",
      nodeId: "page-1",
      sectionId: "sec-1",
    });

    // Clicking nested element opens sectionComponent with selectedElementId
    fireEvent.click(screen.getByText("SubmitBtn"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "group-1",
      nodeId: "page-1",
      sectionId: "sec-1",
      selectedElementId: "el-submit",
    });
  });

  it("renders Studio preview, nested element tree, pre-selects initialElementId, and supports inline element rename", () => {
    const groupNode: StudioFrameNode = {
      id: "group-1",
      nodeType: "frame",
      name: "Input-group",
      label: "Input-group",
      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
      frameLayout: { display: "stack-h", gap: 8 },
      children: [
        {
          id: "el-email",
          nodeType: "component",
          componentType: "input",
          name: "Input",
          label: "Input",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
        },
        {
          id: "el-submit",
          nodeType: "component",
          componentType: "button",
          name: "Button",
          label: "Submit",
          layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
        },
      ],
    };

    const studioRoot: StudioFrameNode = {
      id: "root-page-1",
      nodeType: "frame",
      name: "Page Root",
      label: "Page Root",
      layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
      frameLayout: { display: "stack-v", gap: 16 },
      children: [groupNode],
    };

    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LoginPage",
        sections: [
          {
            id: "sec-1",
            name: "Main",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            stateObjects: [],
            componentBindings: [],
          },
        ],
      },
    };

    const onUpdateStudioNode = vi.fn();

    render(
      <StudioComponentInspectorSection
        projectId="proj-1"
        componentId="group-1"
        nodeId="page-1"
        sectionId="sec-1"
        initialElementId="el-submit"
        studioRoot={studioRoot}
        targetStudioNode={groupNode}
        effectivePageNode={pageNode}
        effectiveWebAppNode={null}
        effectiveAllNodes={[pageNode]}
        allEdges={[]}
        onUpdateStudioNode={onUpdateStudioNode}
        onEnsureStateSubscribed={vi.fn()}
        onNavigateBack={vi.fn()}
        onNavigateToPage={vi.fn()}
        onNavigateToSection={vi.fn()}
      />,
    );

    // Studio preview and Elements tree are both rendered
    expect(screen.getByText("Studio Preview")).toBeTruthy();
    expect(screen.getByText("Elements")).toBeTruthy();

    // initialElementId ("el-submit" / "Submit") is pre-selected in inspector AND highlighted in Studio Preview
    expect(screen.getByText("Populate Fake Data")).toBeTruthy();
    const selectedPreviewNode = document.querySelector('[data-node-id="el-submit"]');
    expect(selectedPreviewNode?.querySelector(".ring-violet-500")).toBeTruthy();

    // Clicking another element in the preview/tree selects it and allows inline rename
    const renameButtons = screen.getAllByTitle("Rename element");
    fireEvent.click(renameButtons[1]!); // el-email ("Input")

    const renameInput = screen.getByDisplayValue("Input");
    fireEvent.change(renameInput, { target: { value: "EmailInput" } });
    fireEvent.keyDown(renameInput, { key: "Enter" });

    expect(onUpdateStudioNode).toHaveBeenCalledWith("el-email", {
      name: "EmailInput",
      label: "EmailInput",
    });
  });
});
