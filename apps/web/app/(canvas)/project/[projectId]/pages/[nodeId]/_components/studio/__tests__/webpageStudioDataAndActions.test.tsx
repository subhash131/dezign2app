import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  deleteStudioNode,
  unwrapStudioFrame,
  type StudioFrameNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockPatchNodeData = vi.fn().mockResolvedValue(undefined);
const mockSyncPageStudioNodes = vi.fn().mockResolvedValue(undefined);
const mockUpsertStudioDocument = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@workspace/backend/_generated/api", () => ({
  api: {
    canvas: {
      getStudioDocumentsByProject: "canvas:getStudioDocumentsByProject",
      getStudioNodesByProject: "canvas:getStudioNodesByProject",
      upsertStudioDocument: "canvas:upsertStudioDocument",
      syncPageStudioNodes: "canvas:syncPageStudioNodes",
      patchNodeData: "canvas:patchNodeData",
    },
  },
}));

vi.mock("convex/react", () => ({
  useQuery: () => [],
  useMutation: (fnRef: unknown) => {
    const key = String(fnRef ?? "");
    if (key.includes("patchNodeData")) return mockPatchNodeData;
    if (key.includes("syncPageStudioNodes")) return mockSyncPageStudioNodes;
    return mockUpsertStudioDocument;
  },
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@workspace/ui/components/select", () => {
  const SelectCtx = React.createContext<{
    value?: string;
    disabled?: boolean;
    onValueChange?: (v: string) => void;
  }>({});
  return {
    Select: ({
      value,
      disabled,
      onValueChange,
      children,
    }: {
      value?: string;
      disabled?: boolean;
      onValueChange?: (v: string) => void;
      children: React.ReactNode;
    }) => (
      <SelectCtx.Provider value={{ value, disabled, onValueChange }}>
        <div>{children}</div>
      </SelectCtx.Provider>
    ),
    SelectTrigger: ({
      children,
      disabled,
      title,
      "aria-label": ariaLabel,
      className,
    }: {
      children: React.ReactNode;
      disabled?: boolean;
      title?: string;
      "aria-label"?: string;
      className?: string;
    }) => {
      const ctx = React.useContext(SelectCtx);
      return (
        <button
          type="button"
          disabled={Boolean(disabled ?? ctx.disabled)}
          title={title}
          aria-label={ariaLabel}
          className={className}
        >
          {children}
        </button>
      );
    },
    SelectValue: ({ placeholder }: { placeholder?: string }) => {
      const { value } = React.useContext(SelectCtx);
      return <span>{value || placeholder || ""}</span>;
    },
    SelectContent: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectGroup: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectLabel: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectItem: ({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) => {
      const { onValueChange } = React.useContext(SelectCtx);
      return (
        <button
          type="button"
          role="option"
          onClick={() => onValueChange?.(value)}
        >
          {children}
        </button>
      );
    },
  };
});

function makeTestNodes() {
  const storeNode: BackendNode = {
    id: "store-1",
    type: "state_store",
    position: { x: 400, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "UserStore",
      storeName: "UserStore",
      fields: [
        { id: "f-email", name: "email", type: "string", defaultValue: "" },
        { id: "f-users", name: "users", type: "array", defaultValue: [] },
      ],
      actions: [{ id: "act-reset", name: "reset", actionType: "reset" }],
    },
  };

  const pageNode: BackendNode = {
    id: "page-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Home",
      sections: [
        {
          id: "sec-1",
          name: "Main Section",
          renderMode: "client",
          loadStrategy: "eager",
          localHooks: [
            { id: "st-1", name: "searchQuery", hookType: "useState", valueType: "string" },
          ],
          stateObjects: [],
          actions: [
            {
              id: "evt-submit",
              name: "handleSubmit",
              event: "click",
            },
          ],
          componentBindings: [
            {
              id: "btn-1",
              name: "SaveBtn",
              label: "Save",
              componentType: "button",
              variant: "default",
              actionId: "evt-submit",
              actionName: "handleSubmit",
              triggerEvent: "click",
              grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
              interactionKind: "flow",
              stackTier: "flow",
            },
          ],
        },
      ],
    },
  };

  return { pageNode, storeNode };
}

function makeTwoSectionNodes() {
  const storeNode: BackendNode = {
    id: "store-1",
    type: "state_store",
    position: { x: 400, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "UserStore",
      storeName: "UserStore",
      fields: [{ id: "f-email", name: "email", type: "string", defaultValue: "" }],
      actions: [],
    },
  };

  const pageNode: BackendNode = {
    id: "page-2",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "MultiSection",
      sections: [
        {
          id: "sec-a",
          name: "Hero Section",
          renderMode: "client",
          loadStrategy: "eager",
          localHooks: [
            { id: "st-a", name: "heroTitle", hookType: "useState", valueType: "string" },
            { id: "hk-a", name: "heroMemo", hookType: "useMemo", valueType: "string" },
          ],
          stateObjects: [],
          actions: [{ id: "act-a", name: "onHeroClick", event: "click" }],
          componentBindings: [
            {
              id: "btn-a",
              name: "HeroBtn",
              label: "Hero",
              componentType: "button",
              grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
            },
          ],
        },
        {
          id: "sec-b",
          name: "Form Section",
          renderMode: "client",
          loadStrategy: "eager",
          localHooks: [
            { id: "st-b", name: "formInputVal", hookType: "useState", valueType: "string" },
          ],
          stateObjects: [],
          actions: [{ id: "act-b", name: "onFormChange", event: "change" }],
          componentBindings: [
            {
              id: "input-b",
              name: "EmailInput",
              label: "Email",
              componentType: "input",
              grid: { colStart: 1, colSpan: 6, rowStart: 1, rowSpan: 1 },
            },
          ],
        },
      ],
    },
  };

  return { pageNode, storeNode };
}

describe("WebpageStudioWorkspace Data & Actions mapping", () => {
  beforeEach(() => {
    mockPatchNodeData.mockClear();
    mockSyncPageStudioNodes.mockClear();
    mockUpsertStudioDocument.mockClear();
    const { pageNode, storeNode } = makeTestNodes();
    useBackendCanvasStore.setState({
      nodes: [pageNode, storeNode],
      edges: [],
      endpoints: [],
      events: [],
    });
  });

  it("protects WebPageNode section containers from deletion and ungrouping while keeping them editable", () => {
    const { pageNode, storeNode } = makeTestNodes();
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "Home",
      label: "Home",
      layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
      frameLayout: {
        display: "stack-v",
        gap: 16,
        wrap: false,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        alignItems: "stretch",
        justifyContent: "start",
      },
      children: [
        {
          id: "sec-frame-sec-1",
          nodeType: "frame",
          name: "Main Section",
          label: "Main Section",
          sectionId: "sec-1",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 16,
            wrap: false,
            padding: { top: 20, right: 20, bottom: 20, left: 20 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [],
        },
      ],
    };

    expect(deleteStudioNode(studioRoot, "sec-frame-sec-1")).toBe(studioRoot);
    expect(unwrapStudioFrame(studioRoot, "sec-frame-sec-1")).toBe(studioRoot);

    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const leftSidebar = screen.getByTestId("studio-left-sidebar");
    const sectionLayer = within(leftSidebar)
      .getByText("Main Section")
      .closest("[data-layer-node-id]");
    expect(sectionLayer).not.toBeNull();
    expect(within(sectionLayer! as HTMLElement).getByText("Section")).toBeInTheDocument();
    expect(within(sectionLayer! as HTMLElement).queryByTitle("Delete")).toBeNull();

    fireEvent.click(within(leftSidebar).getByText("Main Section"));
    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    expect(within(rightSidebar).queryByTitle("Delete")).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /Ungroup/i })).toBeNull();
  });

  it("shows available WebPageNode state and actions as read-only without add/edit/delete options", () => {
    const { pageNode, storeNode } = makeTestNodes();
    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // Available state & stores are displayed
    expect(within(rightSidebar).getByText("searchQuery")).toBeInTheDocument();
    expect(within(rightSidebar).getByText("UserStore")).toBeInTheDocument();

    // No WebPageNode editing/creation controls in Data tab
    expect(within(rightSidebar).queryByLabelText("New local state name")).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /From Endpoint/i })).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /Stores & Schema/i })).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /Manage Hooks/i })).toBeNull();

    // Switch to Actions tab: displays available actions without New Action / Edit Flow / Delete
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Actions \(1\)/i }));
    expect(within(rightSidebar).getByText("handleSubmit")).toBeInTheDocument();
    expect(within(rightSidebar).queryByRole("button", { name: /New Action/i })).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /Edit Flow/i })).toBeNull();

    // Inspector -> Data tab also does not expose New Action or Flow editing
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Inspector/i }));
    const brickEl = container.querySelector('[data-brick-id="btn-1"]');
    expect(brickEl).not.toBeNull();
    fireEvent.click(brickEl!);
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Data$/i }));
    expect(within(rightSidebar).queryByRole("button", { name: /New Action/i })).toBeNull();
    expect(within(rightSidebar).queryByTitle("Edit action steps, endpoints & store updates")).toBeNull();
  });

  it("scopes section actions and local/hook states to the component's section while keeping Zustand stores global", () => {
    const { pageNode, storeNode } = makeTwoSectionNodes();
    useBackendCanvasStore.setState({
      nodes: [pageNode, storeNode],
      edges: [],
      endpoints: [],
      events: [],
    });

    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");

    const inputBrick = container.querySelector('[data-brick-id="input-b"]');
    expect(inputBrick).not.toBeNull();
    fireEvent.click(inputBrick!);

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Data$/i }));
    expect(within(rightSidebar).getAllByText("onFormChange").length).toBeGreaterThan(0);
    expect(within(rightSidebar).queryByText("onHeroClick")).toBeNull();

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));
    expect(within(rightSidebar).getByText("formInputVal")).toBeInTheDocument();
    expect(within(rightSidebar).queryByText("heroTitle")).toBeNull();
    expect(within(rightSidebar).getByLabelText("Map email to prop")).not.toBeDisabled();

    const heroBtn = container.querySelector('[data-brick-id="btn-a"]');
    expect(heroBtn).not.toBeNull();
    fireEvent.click(heroBtn!);

    expect(within(rightSidebar).getByLabelText("Map formInputVal to prop")).toBeDisabled();
    expect(within(rightSidebar).getByLabelText("Map email to prop")).not.toBeDisabled();
  });

  it("maps and unmaps state variables to specific props and binds/unbinds matching actions", () => {
    const { pageNode, storeNode } = makeTwoSectionNodes();
    useBackendCanvasStore.setState({
      nodes: [pageNode, storeNode],
      edges: [],
      endpoints: [],
      events: [],
    });

    const { container } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const inputBrick = container.querySelector('[data-brick-id="input-b"]');
    expect(inputBrick).not.toBeNull();
    fireEvent.click(inputBrick!);

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // Bind `formInputVal` specifically to `placeholder` then remove it
    const propPickerWrap = within(rightSidebar)
      .getByLabelText("Map formInputVal to prop")
      .parentElement!;
    fireEvent.click(
      within(propPickerWrap).getByRole("option", {
        name: "Placeholder (placeholder)",
      }),
    );
    expect(within(rightSidebar).getByText("→ placeholder")).toBeInTheDocument();
    fireEvent.click(within(rightSidebar).getByLabelText("Remove placeholder binding"));
    expect(within(rightSidebar).queryByText("→ placeholder")).toBeNull();

    // Bind global Zustand `email` to `className` then remove it
    const storePropPickerWrap = within(rightSidebar)
      .getByLabelText("Map email to prop")
      .parentElement!;
    fireEvent.click(
      within(storePropPickerWrap).getByRole("option", {
        name: "CSS Class (className)",
      }),
    );
    expect(within(rightSidebar).getAllByText("→ className").length).toBeGreaterThan(0);
    fireEvent.click(within(rightSidebar).getAllByLabelText("Remove className binding")[0]!);
    expect(within(rightSidebar).queryByText("→ className")).toBeNull();

    // Bind matching `onFormChange` (change) action to EmailInput, then unbind it
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Actions \(1\)/i }));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Bind \(change\)/i }));
    const boundBtn = within(rightSidebar).getByRole("button", { name: /^Bound$/i });
    expect(boundBtn).toBeInTheDocument();
    fireEvent.click(boundBtn);
    expect(within(rightSidebar).getByRole("button", { name: /Bind \(change\)/i })).toBeInTheDocument();
  });

  it("configures Frame Repeat (.map) inside Inspector Data tab", () => {
    const { pageNode, storeNode } = makeTestNodes();
    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(screen.getByText("Main Section"));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Data$/i }));

    const repeatHeading = within(rightSidebar).getByText("Repeat (.map)");
    const repeatRow = repeatHeading.closest("div")?.parentElement;
    expect(repeatRow).not.toBeNull();
    const repeatSwitch = within(repeatRow!).getByRole("switch");
    fireEvent.click(repeatSwitch);

    expect(within(rightSidebar).getByLabelText("Repeat array state name")).toBeInTheDocument();
    expect(within(rightSidebar).getByLabelText("Repeat item alias")).toBeInTheDocument();
  });

  it("shows only section hooks (localHooks + hookRefs) and Zustand stores without Local State (useState)", () => {
    const storeNode: BackendNode = {
      id: "store-auth",
      type: "state_store",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "AuthStore",
        storeName: "AuthStore",
        fields: [{ id: "f-token", name: "token", type: "string", defaultValue: "" }],
        actions: [],
      },
    };
    const pageNode: BackendNode = {
      id: "page-hooks-only",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Sign In",
        sections: [
          {
            id: "sec-auth",
            name: "Sign In Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              { id: "hk-1", name: "email", hookType: "useState" },
              { id: "hk-2", name: "loading", hookType: "useState", valueType: "boolean" },
              { id: "hk-3", name: "derivedValid", hookType: "useMemo", valueType: "boolean" },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode, storeNode],
      edges: [],
      endpoints: [],
      events: [],
    });

    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="Test"
        pageNode={pageNode}
        webAppNode={null}
        allNodes={[pageNode, storeNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    expect(within(rightSidebar).queryByText("Local State (useState)")).toBeNull();
    expect(within(rightSidebar).getByRole("button", { name: /Data \(3\)/i })).toBeInTheDocument();

    const hooksHeading = within(rightSidebar).getByText("Hooks (3)");
    const hooksBlock = hooksHeading.parentElement!.parentElement!;
    expect(within(hooksBlock).getByText("email")).toBeInTheDocument();
    expect(within(hooksBlock).getByText("loading")).toBeInTheDocument();
    expect(within(hooksBlock).getByText("derivedValid")).toBeInTheDocument();

    expect(within(rightSidebar).getByText("AuthStore")).toBeInTheDocument();
    expect(within(rightSidebar).getByText("token")).toBeInTheDocument();
  });
});
