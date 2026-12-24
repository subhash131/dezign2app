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

vi.mock("@workspace/ui/components/dialog", () => ({
  Dialog: ({
    children,
    open,
    onOpenChange,
  }: {
    children: React.ReactNode;
    open: boolean;
    onOpenChange?: (o: boolean) => void;
  }) =>
    open ? (
      <div data-testid="mock-dialog">
        <button type="button" onClick={() => onOpenChange?.(false)}>
          Close Mock Dialog
        </button>
        {children}
      </div>
    ) : null,
  DialogContent: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => (
    <div data-testid="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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
          states: [],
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
      fields: [
        { id: "f-email", name: "email", type: "string", defaultValue: "" },
      ],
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
          states: [{ id: "st-a", name: "heroTitle", type: "string", defaultValue: "Hi" }],
          localHooks: [{ id: "hk-a", name: "heroMemo", hookType: "useMemo", valueType: "string" }],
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
          states: [{ id: "st-b", name: "formInputVal", type: "string", defaultValue: "" }],
          localHooks: [],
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
    const sectionLayer = within(leftSidebar).getByText("Main Section").closest("[data-layer-node-id]");
    expect(sectionLayer).not.toBeNull();
    expect(within(sectionLayer! as HTMLElement).getByText("Section")).toBeInTheDocument();
    expect(within(sectionLayer! as HTMLElement).queryByTitle("Delete")).toBeNull();

    // Selecting section frame allows editing styles/layout, but hides Delete and Ungroup
    fireEvent.click(within(leftSidebar).getByText("Main Section"));
    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    expect(within(rightSidebar).queryByTitle("Delete")).toBeNull();
    expect(within(rightSidebar).queryByRole("button", { name: /Ungroup/i })).toBeNull();
  });

  it("allows adding local state and subscribing store fields in Data & Actions panel", () => {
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
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    fireEvent.change(within(rightSidebar).getByLabelText("New local state name"), {
      target: { value: "searchQuery" },
    });
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Add$/i }));

    const updatedPage = useBackendCanvasStore.getState().nodes.find((n) => n.id === "page-1");
    expect(updatedPage?.data.sections?.[0]?.states).toEqual([
      expect.objectContaining({ name: "searchQuery", type: "string" }),
    ]);

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /email\s*string/i }));
    const afterSub = useBackendCanvasStore.getState().nodes.find((n) => n.id === "page-1");
    expect(afterSub?.data.sections?.[0]?.stateObjects).toEqual([
      expect.objectContaining({
        name: "email",
        storeId: "store-1",
        storeName: "UserStore",
      }),
    ]);
  });

  it("creates actions and opens the Action Flow dialog from Data & Actions and Inspector", () => {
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
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Actions \(1\)/i }));

    expect(within(rightSidebar).getByText("handleSubmit")).toBeInTheDocument();

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Edit Flow/i }));
    expect(screen.getByText(/Action Flow & Data Mapping/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close Mock Dialog" }));
    expect(screen.queryByText(/Action Flow & Data Mapping/i)).not.toBeInTheDocument();

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Inspector/i }));
    const brickEl = container.querySelector('[data-brick-id="btn-1"]');
    expect(brickEl).not.toBeNull();
    fireEvent.click(brickEl!);

    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Data$/i }));
    fireEvent.click(
      within(rightSidebar).getByTitle("Edit action steps, endpoints & store updates"),
    );
    expect(screen.getByText(/Action Flow & Data Mapping/i)).toBeInTheDocument();
  });

  it("opens the From Endpoint generator dialog from Studio", () => {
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
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /From Endpoint/i }));

    expect(
      screen.getByText(/Generate Form & State Store from Endpoint/i),
    ).toBeInTheDocument();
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

    // Select Input inside Form Section (sec-b)
    const inputBrick = container.querySelector('[data-brick-id="input-b"]');
    expect(inputBrick).not.toBeNull();
    fireEvent.click(inputBrick!);

    // In Inspector -> Data, Input sees sec-b's action (onFormChange) and NOT sec-a's action (onHeroClick)
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /^Data$/i }));
    expect(within(rightSidebar).getAllByText("onFormChange").length).toBeGreaterThan(0);
    expect(within(rightSidebar).queryByText("onHeroClick")).toBeNull();

    // Switch to Data & Actions: defaults to Form Section (sec-b)
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));
    expect(within(rightSidebar).getByText("formInputVal")).toBeInTheDocument();
    expect(within(rightSidebar).queryByText("heroTitle")).toBeNull();
    // Global Zustand store field `email` is visible and bindable
    expect(within(rightSidebar).getByLabelText("Map email to prop")).not.toBeDisabled();

    // Select HeroBtn (in Hero Section sec-a) while Data & Actions is still viewing sec-b
    const heroBtn = container.querySelector('[data-brick-id="btn-a"]');
    expect(heroBtn).not.toBeNull();
    fireEvent.click(heroBtn!);

    // Local state from sec-b is disabled for cross-section binding; Zustand store `email` remains enabled
    expect(within(rightSidebar).getByLabelText("Map formInputVal to prop")).toBeDisabled();
    expect(within(rightSidebar).getByLabelText("Map email to prop")).not.toBeDisabled();
  });

  it("maps state variables to specific props (placeholder, className, etc.) and binds matching actions", () => {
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

    // Bind `formInputVal` specifically to `placeholder`
    const propPickerWrap = within(rightSidebar)
      .getByLabelText("Map formInputVal to prop")
      .parentElement!;
    fireEvent.click(
      within(propPickerWrap).getByRole("option", {
        name: "Placeholder (placeholder)",
      }),
    );
    expect(within(rightSidebar).getByText("→ placeholder")).toBeInTheDocument();

    // Bind global Zustand `email` to `className`
    const storePropPickerWrap = within(rightSidebar)
      .getByLabelText("Map email to prop")
      .parentElement!;
    fireEvent.click(
      within(storePropPickerWrap).getByRole("option", {
        name: "CSS Class (className)",
      }),
    );
    expect(within(rightSidebar).getAllByText("→ className").length).toBeGreaterThan(0);

    // Bind matching `onFormChange` (change) action to EmailInput
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Actions \(1\)/i }));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Bind \(change\)/i }));
    expect(within(rightSidebar).getByRole("button", { name: /^Bound$/i })).toBeInTheDocument();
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
});
