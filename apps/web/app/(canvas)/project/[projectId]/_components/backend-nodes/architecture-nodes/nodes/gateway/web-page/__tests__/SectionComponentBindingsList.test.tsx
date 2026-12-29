import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { PageSection, StudioFrameNode } from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { SectionComponentBindingsList } from "../SectionComponentBindingsList";
import { StudioComponentInspectorSection } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-component-config/StudioComponentInspectorSection";
import { SectionComponentBindingsTab } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-section-config/SectionComponentBindingsTab";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("convex/react", () => ({
  useQuery: () => undefined,
  useMutation: () => vi.fn(() => Promise.resolve()),
}));

vi.mock("@xyflow/react", () => ({
  Handle: ({
    id,
    className,
    style,
    title,
    type,
    position,
  }: {
    id?: string;
    className?: string;
    style?: React.CSSProperties;
    title?: string;
    type?: string;
    position?: string;
  }) => (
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

  it("renders stacked components & nested elements without mutating buttons and opens sidebar via row click or row/element gear buttons", () => {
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

    // Read-only: no add, generate, rename, play, Studio, or delete buttons
    expect(screen.queryByTitle("Add a UI component")).toBeNull();
    expect(screen.queryByTitle(/Auto-generate form/i)).toBeNull();
    expect(screen.queryByTitle("Rename component")).toBeNull();
    expect(screen.queryByTitle("Simulate action flow")).toBeNull();
    expect(screen.queryByTitle("Delete component mapping")).toBeNull();
    expect(screen.queryByTitle("Edit in Webpage Studio")).toBeNull();

    // Header gear opens section sidebar on UI Bind ("components") tab
    fireEvent.click(screen.getByTitle("Configure UI components & bindings"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "pageSection",
      id: "sec-1",
      nodeId: "page-1",
      initialTab: "components",
    });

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

    // Clicking standalone component gear opens sectionComponent without selectedElementId
    fireEvent.click(screen.getByLabelText("Configure Input"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "comp-input",
      nodeId: "page-1",
      sectionId: "sec-1",
    });

    // Clicking nested element gear opens sectionComponent with selectedElementId
    fireEvent.click(screen.getByLabelText("Configure SubmitBtn"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "group-1",
      nodeId: "page-1",
      sectionId: "sec-1",
      selectedElementId: "el-submit",
    });

    // Clicking standalone component row still opens sectionComponent without selectedElementId
    fireEvent.click(screen.getByText("Input"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "comp-input",
      nodeId: "page-1",
      sectionId: "sec-1",
    });

    // Clicking nested element row still opens sectionComponent with selectedElementId
    fireEvent.click(screen.getByText("EmailField"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "sectionComponent",
      id: "group-1",
      nodeId: "page-1",
      sectionId: "sec-1",
      selectedElementId: "el-email",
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

  it("renders full section UI preview and prop mapping inside SectionComponentBindingsTab and inspects selected elements", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
      componentBindings: [
        {
          id: "comp-input",
          name: "EmailInput",
          label: "EmailInput",
          componentType: "input",
          valueStateName: "email",
        },
        {
          id: "comp-btn",
          name: "SubmitButton",
          label: "SubmitButton",
          componentType: "button",
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LoginPage",
        sections: [section],
      },
    };

    useBackendCanvasStore.setState({
      projectId: "proj-1",
      nodes: [pageNode],
      edges: [],
      activeConfigItem: { type: "pageSection", id: "sec-1", nodeId: "page-1", initialTab: "components" },
    });

    render(
      <SectionComponentBindingsTab
        nodeId="page-1"
        section={section}
        onUpdateSection={vi.fn()}
      />,
    );

    // Full section UI preview & Elements tree are rendered inline without breadcrumbs
    expect(screen.queryByText("Back to Section")).toBeNull();
    expect(screen.getByText("Studio Preview")).toBeTruthy();
    expect(screen.getByText("Elements")).toBeTruthy();

    // Both components from the section appear in the full section preview/elements tree,
    // and the first component's prop mappings are shown immediately
    expect(document.querySelector('[data-node-id="comp-input"]')).toBeTruthy();
    expect(document.querySelector('[data-node-id="comp-btn"]')).toBeTruthy();
    expect(screen.getByText("Populate Fake Data")).toBeTruthy();

    // Clicking SubmitButton in the full section preview selects it for prop mapping inspection
    const submitPreviewEl = document.querySelector('[data-node-id="comp-btn"]') as HTMLElement;
    fireEvent.click(submitPreviewEl);
    expect(document.querySelector('[data-node-id="comp-btn"] .ring-violet-500')).toBeTruthy();
  });

  it("displays only mapped components & nested elements by default with a collapsible toggle for unmapped items", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Auth",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [{ id: "act-submit", name: "handleSignIn", event: "submit" }],
      stateObjects: [],
      componentBindings: [
        {
          id: "comp-icon",
          name: "BrandIcon",
          label: "Brand Icon",
          componentType: "badge",
        },
        {
          id: "comp-title",
          name: "Heading",
          label: "My Web App",
          componentType: "card-title",
        },
        {
          id: "comp-card",
          name: "SignInCard",
          label: "Sign in to your workspace",
          componentType: "card",
          elements: [
            {
              id: "el-welcome",
              name: "Welcome",
              label: "Welcome back",
              elementType: "card-title",
            },
            {
              id: "el-error",
              name: "ErrorAlert",
              label: "Error Alert",
              elementType: "alert",
              visibilityRule: { mode: "state_truthy", stateName: "error" },
            },
            {
              id: "el-show-pw",
              name: "ShowPassword",
              label: "Show password",
              elementType: "checkbox",
              valueStateName: "showPassword",
            },
            {
              id: "el-submit",
              name: "SubmitBtn",
              label: "Sign in to workspace",
              elementType: "button",
              disabledStateName: "loading",
              actionId: "act-submit",
              actionName: "handleSignIn",
            },
          ],
        },
      ],
    };

    render(<SectionComponentBindingsList nodeId="page-1" section={section} />);

    // Mapped component & mapped nested elements are visible by default
    expect(screen.getByText("Sign in to your workspace")).toBeTruthy();
    expect(screen.getByText("3/4 mapped")).toBeTruthy();
    expect(screen.getByText("Error Alert")).toBeTruthy();
    expect(screen.getByText("Show password")).toBeTruthy();
    expect(screen.getByText("Sign in to workspace")).toBeTruthy();
    expect(screen.getByText("(1/3)")).toBeTruthy();

    // Unmapped components & unmapped nested elements are hidden by default
    expect(screen.queryByText("Brand Icon")).toBeNull();
    expect(screen.queryByText("My Web App")).toBeNull();
    expect(screen.queryByText("Welcome back")).toBeNull();

    // Hidden target handles stay mounted on the header so React Flow edges never detach
    expect(screen.getByTestId("handle-component-in:sec-1:comp-icon")).toBeTruthy();
    expect(screen.getByTestId("handle-component-in:sec-1:comp-card:el-welcome")).toBeTruthy();

    // Clicking the collapsible button reveals all unmapped components & nested elements
    const expandBtn = screen.getByText("Show 2 unmapped (+1 nested)");
    fireEvent.click(expandBtn);

    expect(screen.getByText("Brand Icon")).toBeTruthy();
    expect(screen.getByText("My Web App")).toBeTruthy();
    expect(screen.getByText("Welcome back")).toBeTruthy();
    expect(screen.getByText("4 elements")).toBeTruthy();
    expect(screen.getByText("(3)")).toBeTruthy();

    // Clicking again collapses unmapped items back down
    fireEvent.click(screen.getByText("Hide unmapped (1 mapped)"));
    expect(screen.queryByText("Brand Icon")).toBeNull();
    expect(screen.queryByText("Welcome back")).toBeNull();

    // Searching finds unmapped components even while collapsed
    fireEvent.click(screen.getByTitle("Search components"));
    const searchInput = screen.getByPlaceholderText("Filter components...");
    fireEvent.change(searchInput, { target: { value: "Brand" } });
    expect(screen.getByText("Brand Icon")).toBeTruthy();
  });

  it("shows empty-mapped message and collapsible button when all components are unmapped", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Static",
      renderMode: "server",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
      componentBindings: [
        { id: "c1", name: "Title", label: "Hero Title", componentType: "card-title" },
        { id: "c2", name: "Desc", label: "Hero Subtitle", componentType: "card-description" },
      ],
    };

    render(<SectionComponentBindingsList nodeId="page-1" section={section} />);

    expect(screen.getByText("No components with state, hook, or function mappings.")).toBeTruthy();
    expect(screen.queryByText("Hero Title")).toBeNull();

    fireEvent.click(screen.getByText("Show 2 unmapped"));
    expect(screen.getByText("Hero Title")).toBeTruthy();
    expect(screen.getByText("Hero Subtitle")).toBeTruthy();
  });
});
