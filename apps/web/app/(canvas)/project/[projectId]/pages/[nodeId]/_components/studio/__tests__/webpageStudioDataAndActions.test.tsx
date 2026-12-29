import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  buildStudioDocsMap,
  deleteStudioNode,
  flattenStudioTreeToRecords,
  hydrateStudioTreeFromRecords,
  unwrapStudioFrame,
  type StudioFrameNode,
} from "@workspace/canvas";
import type { BackendNode } from "@/types/canvas";
import { compileStudioTreeToFiles } from "@/lib/compiler/webClients/nextjs/v16/studioTreeCompiler";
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
    SelectContent: ({
      children,
      onMouseLeave,
    }: {
      children: React.ReactNode;
      onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
    }) => <div onMouseLeave={onMouseLeave}>{children}</div>,
    SelectGroup: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectLabel: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectItem: ({
      value,
      children,
      onMouseEnter,
      onMouseLeave,
      onPointerEnter,
      onFocus,
    }: {
      value: string;
      children: React.ReactNode;
      onMouseEnter?: React.MouseEventHandler<HTMLButtonElement>;
      onMouseLeave?: React.MouseEventHandler<HTMLButtonElement>;
      onPointerEnter?: React.PointerEventHandler<HTMLButtonElement>;
      onFocus?: React.FocusEventHandler<HTMLButtonElement>;
    }) => {
      const { onValueChange } = React.useContext(SelectCtx);
      return (
        <button
          type="button"
          role="option"
          onClick={() => onValueChange?.(value)}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          onPointerEnter={onPointerEnter}
          onFocus={onFocus}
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

    // `formInputVal` element dropdown is scoped to Form Section (includes EmailInput, excludes HeroBtn)
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for formInputVal"));
    const formElPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for formInputVal")
      .parentElement!;
    expect(within(formElPickerWrap).getByRole("option", { name: /Email/i })).toBeInTheDocument();
    expect(within(formElPickerWrap).queryByRole("option", { name: /HeroBtn/i })).toBeNull();

    // Global Zustand `email` element dropdown includes elements from all sections
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for email"));
    const storeElPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for email")
      .parentElement!;
    expect(within(storeElPickerWrap).getByRole("option", { name: /Email\s*<input>/i })).toBeInTheDocument();
    expect(within(storeElPickerWrap).getByRole("option", { name: /Hero\s*<button>/i })).toBeInTheDocument();
  });

  it("maps and unmaps state variables and actions via the 3-step mapping flow (+ -> element -> prop)", () => {
    const { pageNode, storeNode } = makeTwoSectionNodes();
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

    // Switch to Form Section so `formInputVal` and `onFormChange` are visible without clicking canvas
    fireEvent.click(within(rightSidebar).getByRole("option", { name: "Form Section" }));

    // 1. Click + in mapping section for `formInputVal`
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for formInputVal"));
    // Prop dropdown is disabled until an element is selected
    expect(within(rightSidebar).getByLabelText("Select prop for formInputVal")).toBeDisabled();

    // 2. Select the element (`EmailInput`)
    const elPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for formInputVal")
      .parentElement!;
    fireEvent.click(within(elPickerWrap).getByRole("option", { name: /Email/i }));

    // 3. Select the prop (`Placeholder (placeholder)`) then remove it
    const propPickerWrap = within(rightSidebar)
      .getByLabelText("Select prop for formInputVal")
      .parentElement!;
    fireEvent.click(
      within(propPickerWrap).getByRole("option", {
        name: "Placeholder (placeholder)",
      }),
    );
    expect(within(rightSidebar).getByText("→ placeholder")).toBeInTheDocument();
    fireEvent.click(within(rightSidebar).getByLabelText("Remove placeholder mapping on Email"));
    expect(within(rightSidebar).queryByText("→ placeholder")).toBeNull();

    // Bind global Zustand `email` to `Email` -> `CSS Class (className)` then remove it
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for email"));
    const storeElPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for email")
      .parentElement!;
    fireEvent.click(within(storeElPickerWrap).getByRole("option", { name: /Email/i }));
    const storePropPickerWrap = within(rightSidebar)
      .getByLabelText("Select prop for email")
      .parentElement!;
    fireEvent.click(
      within(storePropPickerWrap).getByRole("option", {
        name: "CSS Class (className)",
      }),
    );
    expect(within(rightSidebar).getAllByText("→ className").length).toBeGreaterThan(0);
    fireEvent.click(within(rightSidebar).getAllByLabelText("Remove className mapping on Email")[0]!);
    expect(within(rightSidebar).queryByText("→ className")).toBeNull();

    // Actions tab: + -> select element -> select event prop -> unbind
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Actions \(1\)/i }));
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for onFormChange"));
    const actionElPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for onFormChange")
      .parentElement!;
    fireEvent.click(within(actionElPickerWrap).getByRole("option", { name: /Email/i }));
    const actionPropPickerWrap = within(rightSidebar)
      .getByLabelText("Select prop for onFormChange")
      .parentElement!;
    fireEvent.click(
      within(actionPropPickerWrap).getByRole("option", { name: /On Change \(change\)/i }),
    );
    expect(within(rightSidebar).getByText("→ change")).toBeInTheDocument();
    fireEvent.click(within(rightSidebar).getByLabelText("Remove change mapping on Email"));
    expect(within(rightSidebar).queryByText("→ change")).toBeNull();
  });

  it("highlights the hovered component/tag on the canvas editor when hovering the element dropdown", async () => {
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

    const stageEl = screen.getByTestId("studio-stage-viewport");
    Object.defineProperty(stageEl, "clientWidth", { configurable: true, value: 1000 });
    Object.defineProperty(stageEl, "clientHeight", { configurable: true, value: 700 });
    Object.defineProperty(stageEl, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 0,
        top: 0,
        right: 1000,
        bottom: 700,
        width: 1000,
        height: 700,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }),
    });

    const heroBtnEl = container.querySelector(
      '[data-artboard-id="single-desktop"][data-node-id="btn-a"]',
    ) as HTMLElement | null;
    expect(heroBtnEl).not.toBeNull();
    Object.defineProperty(heroBtnEl!, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        left: 80,
        top: 120,
        right: 220,
        bottom: 160,
        width: 140,
        height: 40,
        x: 80,
        y: 120,
        toJSON: () => ({}),
      }),
    });

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for heroTitle"));

    const elPickerWrap = within(rightSidebar)
      .getByLabelText("Select element for heroTitle")
      .parentElement!;
    const heroOption = within(elPickerWrap).getByRole("option", { name: /Hero\s*<button>/i });

    expect(screen.queryByTestId("overlay-hover-single-desktop-btn-a")).toBeNull();

    fireEvent.mouseEnter(heroOption);
    const hoverOverlay = await screen.findByTestId("overlay-hover-single-desktop-btn-a");
    expect(hoverOverlay).toBeInTheDocument();
    expect(hoverOverlay.className).toContain("border-emerald-500");

    fireEvent.mouseLeave(heroOption);
    expect(screen.queryByTestId("overlay-hover-single-desktop-btn-a")).toBeNull();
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

  it("permanently removes state mappings on top-level and slotted elements without resurrecting on DB round-trip", () => {
    mockSyncPageStudioNodes.mockClear();

    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "Login",
      label: "Login",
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
          id: "sec-login",
          nodeType: "frame",
          name: "Login Form",
          label: "Login Form",
          sectionId: "sec-auth",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-email",
              nodeType: "component",
              componentType: "input",
              name: "Input",
              label: "Input",
              valueStateName: "email",
              valueSourceType: "local",
              bindings: {
                value: { kind: "state", stateName: "email", sourceType: "local" },
              },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
            {
              id: "ig-search",
              nodeType: "component",
              componentType: "input-group",
              name: "Input-group",
              label: "Input-group",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              slots: {
                parts: {
                  id: "ig-parts",
                  nodeType: "frame",
                  name: "Parts",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  frameLayout: {
                    display: "stack-h",
                    gap: 8,
                    wrap: false,
                    padding: { top: 0, right: 0, bottom: 0, left: 0 },
                    alignItems: "center",
                    justifyContent: "start",
                  },
                  children: [
                    {
                      id: "ig-input",
                      nodeType: "component",
                      componentType: "input-group-input",
                      name: "Search...",
                      label: "Search...",
                      valueStateName: "email",
                      valueSourceType: "local",
                      bindings: {
                        value: {
                          kind: "state",
                          stateName: "email",
                          sourceType: "local",
                        },
                      },
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-unbind-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Login",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-auth",
            name: "Login Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [{ id: "hk-1", name: "email", hookType: "useState" }],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
      edges: [],
      endpoints: [],
      events: [],
    });

    vi.useFakeTimers();
    try {
      render(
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

      const rightSidebar = screen.getByTestId("studio-right-sidebar");
      fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

      expect(within(rightSidebar).getByText("Mapping (2)")).toBeInTheDocument();

      fireEvent.click(
        within(rightSidebar).getByLabelText("Remove value mapping on Input"),
      );
      fireEvent.click(
        within(rightSidebar).getByLabelText("Remove value mapping on Search..."),
      );

      expect(within(rightSidebar).queryByText("Mapping (2)")).toBeNull();
      expect(within(rightSidebar).queryByText("Mapping (1)")).toBeNull();

      // Rapid unbindings coalesce into a single debounced Convex sync after 400ms
      expect(mockSyncPageStudioNodes).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(450);
      });
      expect(mockSyncPageStudioNodes).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }

    const lastSyncArgs =
      mockSyncPageStudioNodes.mock.calls[
        mockSyncPageStudioNodes.mock.calls.length - 1
      ]?.[0];
    expect(lastSyncArgs).toBeDefined();

    // Verify synced records omit cleared binding fields and rehydration preserves unbinding
    const syncedInput = lastSyncArgs.nodes.find(
      (n: { nodeId: string }) => n.nodeId === "input-email",
    );
    const syncedSlotInput = lastSyncArgs.nodes.find(
      (n: { nodeId: string }) => n.nodeId === "ig-input",
    );
    expect(syncedInput?.valueStateName).toBeUndefined();
    expect(syncedInput?.bindings).toBeUndefined();
    expect(syncedSlotInput?.valueStateName).toBeUndefined();
    expect(syncedSlotInput?.bindings).toBeUndefined();

    const rehydratedDocs = buildStudioDocsMap(
      [
        {
          nodeId: pageNode.id,
          docType: "page",
          studioSchemaVersion: 2,
          updatedAt: Date.now() + 1000,
        },
      ],
      flattenStudioTreeToRecords(
        pageNode.id,
        hydrateStudioTreeFromRecords(lastSyncArgs.nodes)!,
      ),
    );
    const rehydratedTree = rehydratedDocs[pageNode.id]?.studioRoot;
    expect(rehydratedTree).toBeDefined();
    const rehydratedSec = rehydratedTree!.children[0] as StudioFrameNode;
    const rehydratedInput = rehydratedSec.children[0] as {
      valueStateName?: string;
      bindings?: unknown;
    };
    expect(rehydratedInput.valueStateName).toBeUndefined();
    expect(rehydratedInput.bindings).toBeUndefined();
  });

  it("identifies string[] array hooks, maps Repeat (.map) + loopItem value onto Input, and renders iterated inputs in Device Preview", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "Login",
      label: "Login",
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
          id: "sec-login",
          nodeType: "frame",
          name: "Login Form",
          label: "Login Form",
          sectionId: "sec-auth",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-test",
              nodeType: "component",
              componentType: "input",
              name: "Input",
              label: "Input",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-array-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Login",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-auth",
            name: "Login Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-test",
                name: "test",
                hookType: "useState",
                valueType: "string[]",
                initialValue: '["abc","xyz","pqr"]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // 1. Array type badge (string[]) is displayed on the hook card
    expect(within(rightSidebar).getByText("string[]")).toBeInTheDocument();

    // 2. Map `test` -> Input -> Repeat Loop (.map) · iterate items
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for test"));
    const elTrigger = within(rightSidebar).getByLabelText("Select element for test");
    fireEvent.mouseDown(elTrigger);
    fireEvent.click(within(elTrigger.parentElement!).getByRole("option", { name: /Input\s*<input>/i }));

    const propTrigger = within(rightSidebar).getByLabelText("Select prop for test");
    fireEvent.mouseDown(propTrigger);
    fireEvent.click(
      within(propTrigger.parentElement!).getByRole("option", {
        name: /Repeat Loop \(\.map\) · iterate items/i,
      }),
    );

    // 3. Map loop item (item) -> Input.value
    fireEvent.click(within(rightSidebar).getByLabelText("Map loop item for Input"));
    const loopPropTrigger = within(rightSidebar).getByLabelText("Select loop prop for Input");
    fireEvent.mouseDown(loopPropTrigger);
    fireEvent.click(
      within(loopPropTrigger.parentElement!).getByRole("option", {
        name: /Input Value \(value\)/i,
      }),
    );

    expect(within(rightSidebar).getByText(/item → Input\.value/i)).toBeInTheDocument();

    // 4. Switch to Device Preview and confirm 3 iterated inputs render with "abc", "xyz", "pqr"
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));
    const renderedInputs = Array.from(
      container.querySelectorAll('[data-node-id="input-test"] input'),
    ) as HTMLInputElement[];
    expect(renderedInputs).toHaveLength(3);
    expect(renderedInputs.map((el) => el.value)).toEqual(["abc", "xyz", "pqr"]);
  });

  it("maps single object nested field paths and object-array item fields in Data & Actions and Device Preview", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "Profile",
      label: "Profile",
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
          id: "sec-profile",
          nodeType: "frame",
          name: "Profile Form",
          label: "Profile Form",
          sectionId: "sec-1",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-user-email",
              nodeType: "component",
              componentType: "input",
              name: "EmailInput",
              label: "EmailInput",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
            {
              id: "row-users",
              nodeType: "frame",
              name: "UserRow",
              label: "UserRow",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              frameLayout: {
                display: "stack-h",
                gap: 8,
                wrap: false,
                padding: { top: 4, right: 4, bottom: 4, left: 4 },
                alignItems: "center",
                justifyContent: "start",
              },
              children: [
                {
                  id: "txt-user-name",
                  nodeType: "component",
                  componentType: "text",
                  name: "UserName",
                  label: "UserName",
                  layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
                },
              ],
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-obj-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Profile",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-1",
            name: "Profile Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-profile",
                name: "profile",
                hookType: "useState",
                valueType: "object",
                initialValue: '{"contact":{"email":"alice@example.com"}}',
              },
              {
                id: "hk-users",
                name: "users",
                hookType: "useState",
                valueType: "User[]",
                initialValue: '[{"name":"Bob"},{"name":"Eve"}]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // 1. Type badges for object and User[] are visible
    expect(within(rightSidebar).getByText("object")).toBeInTheDocument();
    expect(within(rightSidebar).getByText("User[]")).toBeInTheDocument();

    // 2. Map `profile.contact.email` -> EmailInput.value using the inferred field chip
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for profile"));
    const elTriggerProfile = within(rightSidebar).getByLabelText("Select element for profile");
    fireEvent.mouseDown(elTriggerProfile);
    fireEvent.click(
      within(elTriggerProfile.parentElement!).getByRole("option", {
        name: /EmailInput\s*<input>/i,
      }),
    );
    fireEvent.click(within(rightSidebar).getByRole("button", { name: ".contact.email" }));
    const propTriggerProfile = within(rightSidebar).getByLabelText("Select prop for profile");
    fireEvent.mouseDown(propTriggerProfile);
    fireEvent.click(
      within(propTriggerProfile.parentElement!).getByRole("option", {
        name: /Input Value \(value\)/i,
      }),
    );
    expect(within(rightSidebar).getByText(/\.contact\.email → value/i)).toBeInTheDocument();

    // 3. Map `users` -> UserRow (Repeat .map) and `item.name` -> UserName.text
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for users"));
    const elTriggerUsers = within(rightSidebar).getByLabelText("Select element for users");
    fireEvent.mouseDown(elTriggerUsers);
    fireEvent.click(
      within(elTriggerUsers.parentElement!).getByRole("option", {
        name: /UserRow\s*<stack-h>/i,
      }),
    );
    const propTriggerUsers = within(rightSidebar).getByLabelText("Select prop for users");
    fireEvent.mouseDown(propTriggerUsers);
    fireEvent.click(
      within(propTriggerUsers.parentElement!).getByRole("option", {
        name: /Repeat Loop \(\.map\) · iterate items/i,
      }),
    );

    fireEvent.click(within(rightSidebar).getByLabelText("Map loop item for UserRow"));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: ".name" }));
    const loopPropTrigger = within(rightSidebar).getByLabelText("Select loop prop for UserRow");
    fireEvent.mouseDown(loopPropTrigger);
    fireEvent.click(
      within(loopPropTrigger.parentElement!).getByRole("option", {
        name: /Text Content \(text\)/i,
      }),
    );
    expect(within(rightSidebar).getByText(/item\.name → UserName\.text/i)).toBeInTheDocument();

    // 4. Switch to Device Preview: EmailInput shows nested email and UserRow repeats Bob & Eve
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));
    const emailInput = container.querySelector(
      '[data-node-id="input-user-email"] input',
    ) as HTMLInputElement | null;
    expect(emailInput?.value).toBe("alice@example.com");

    const repeatedNames = Array.from(
      container.querySelectorAll('[data-node-id="txt-user-name"]'),
    ).map((el) => el.textContent?.trim());
    expect(repeatedNames).toEqual(["Bob", "Eve"]);
  });

  it("highlights array-to-scalar value mismatch and converts Input -> value to Repeat (.map) + item -> value in one click", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "Login",
      label: "Login",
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
          id: "sec-login",
          nodeType: "frame",
          name: "Login Form",
          label: "Login Form",
          sectionId: "sec-auth",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-test",
              nodeType: "component",
              componentType: "input",
              name: "Input",
              label: "Input",
              valueStateName: "test",
              valueSourceType: "local",
              bindings: {
                value: { kind: "state", stateName: "test", sourceType: "local" },
              },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-convert-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Login",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-auth",
            name: "Login Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-test",
                name: "test",
                hookType: "useState",
                valueType: "string[]",
                initialValue: '["abc","xyz","pqr"]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // One-click "Use .map" conversion button is shown on the mismatched scalar chip
    const convertBtn = within(rightSidebar).getByLabelText(
      "Convert Input value mapping to Repeat (.map)",
    );
    fireEvent.click(convertBtn);

    expect(within(rightSidebar).getByText(/item → Input\.value/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));
    const renderedInputs = Array.from(
      container.querySelectorAll('[data-node-id="input-test"] input'),
    ) as HTMLInputElement[];
    expect(renderedInputs).toHaveLength(3);
    expect(renderedInputs.map((el) => el.value)).toEqual(["abc", "xyz", "pqr"]);
  });

  it("supports mapping an indexed array element (test[1]) onto Input and loop index (itemIdx) inside .map()", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "IndexPage",
      label: "IndexPage",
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
          id: "sec-main",
          nodeType: "frame",
          name: "Main",
          label: "Main",
          sectionId: "sec-1",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-indexed",
              nodeType: "component",
              componentType: "input",
              name: "IndexedInput",
              label: "IndexedInput",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
            {
              id: "txt-idx",
              nodeType: "component",
              componentType: "text",
              name: "IndexLabel",
              label: "IndexLabel",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-indexed-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "IndexPage",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-1",
            name: "Main",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-test",
                name: "test",
                hookType: "useState",
                valueType: "string[]",
                initialValue: '["abc","xyz","pqr"]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // 1. Bind test[1] -> IndexedInput.value
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for test"));
    const elTrigger1 = within(rightSidebar).getByLabelText("Select element for test");
    fireEvent.mouseDown(elTrigger1);
    fireEvent.click(
      within(elTrigger1.parentElement!).getByRole("option", {
        name: /IndexedInput\s*<input>/i,
      }),
    );
    fireEvent.click(within(rightSidebar).getByRole("button", { name: "[1]" }));
    const propTrigger1 = within(rightSidebar).getByLabelText("Select prop for test");
    fireEvent.mouseDown(propTrigger1);
    fireEvent.click(
      within(propTrigger1.parentElement!).getByRole("option", {
        name: /Input Value \(value\)/i,
      }),
    );

    expect(within(rightSidebar).getByText(/\[1\] → value/i)).toBeInTheDocument();
    expect(
      within(rightSidebar).queryByLabelText(
        "Convert IndexedInput value mapping to Repeat (.map)",
      ),
    ).toBeNull();

    // 2. Bind test -> IndexLabel (.map) and itemIdx -> IndexLabel.text
    fireEvent.click(within(rightSidebar).getByLabelText("Add mapping for test"));
    const elTrigger2 = within(rightSidebar).getByLabelText("Select element for test");
    fireEvent.mouseDown(elTrigger2);
    fireEvent.click(
      within(elTrigger2.parentElement!).getByRole("option", {
        name: /IndexLabel\s*<text>/i,
      }),
    );
    const propTrigger2 = within(rightSidebar).getByLabelText("Select prop for test");
    fireEvent.mouseDown(propTrigger2);
    fireEvent.click(
      within(propTrigger2.parentElement!).getByRole("option", {
        name: /Repeat Loop \(\.map\) · iterate items/i,
      }),
    );
    fireEvent.click(within(rightSidebar).getByLabelText("Map loop item for IndexLabel"));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /itemIdx \(index\)/i }));
    const loopPropTrigger = within(rightSidebar).getByLabelText(
      "Select loop prop for IndexLabel",
    );
    fireEvent.mouseDown(loopPropTrigger);
    fireEvent.click(
      within(loopPropTrigger.parentElement!).getByRole("option", {
        name: /Text Content \(text\)/i,
      }),
    );

    expect(within(rightSidebar).getByText(/itemIdx → IndexLabel\.text/i)).toBeInTheDocument();

    // 3. Verify Device Preview renders "xyz" in IndexedInput (and updates index 1 on change) + "0","1","2" in IndexLabel
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));
    const indexedInput = container.querySelector(
      '[data-node-id="input-indexed"] input',
    ) as HTMLInputElement | null;
    expect(indexedInput?.value).toBe("xyz");
    fireEvent.change(indexedInput!, { target: { value: "updated" } });
    expect(indexedInput?.value).toBe("updated");

    const renderedIndices = Array.from(
      container.querySelectorAll('[data-node-id="txt-idx"]'),
    ).map((el) => el.textContent?.trim());
    expect(renderedIndices).toEqual(["0", "1", "2"]);
  });

  it("configures React key prop on Repeat (.map) via Data & Actions and compiles stable keys in TSX", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "KeyPage",
      label: "KeyPage",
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
          id: "sec-main",
          nodeType: "frame",
          name: "Main",
          label: "Main",
          sectionId: "sec-1",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 12,
            wrap: false,
            padding: { top: 16, right: 16, bottom: 16, left: 16 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "input-user",
              nodeType: "component",
              componentType: "input",
              name: "UserInput",
              label: "UserInput",
              repeat: {
                enabled: true,
                arrayStateName: "users",
                itemAlias: "user",
              },
              bindings: {
                value: { kind: "loopItem", itemAlias: "user", fieldPath: "name" },
              },
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-key-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "KeyPage",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-1",
            name: "Main",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-users",
                name: "users",
                hookType: "useState",
                valueType: "User[]",
                initialValue: '[{"id":"u1","name":"Bob"},{"id":"u2","name":"Eve"}]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    expect(within(rightSidebar).getByText(/userIdx/)).toBeInTheDocument();

    // Map React Key (key) -> user.id
    fireEvent.click(within(rightSidebar).getByLabelText("Map loop item for UserInput"));
    fireEvent.click(within(rightSidebar).getByRole("button", { name: ".id" }));
    const loopPropTrigger = within(rightSidebar).getByLabelText("Select loop prop for UserInput");
    fireEvent.mouseDown(loopPropTrigger);
    fireEvent.click(
      within(loopPropTrigger.parentElement!).getByRole("option", {
        name: /React Key \(loop key\)/i,
      }),
    );

    expect(within(rightSidebar).getByText(/user\.id/)).toBeInTheDocument();

    // Verify compiler output uses readStudioField(user, "id") ?? userIdx and $item
    const compiledWithField = compileStudioTreeToFiles({
      rootFrame: {
        ...studioRoot,
        children: [
          {
            ...(studioRoot.children[0] as StudioFrameNode),
            children: [
              {
                ...(studioRoot.children[0] as StudioFrameNode).children[0]!,
                repeat: {
                  enabled: true,
                  arrayStateName: "users",
                  itemAlias: "user",
                  keyField: "id",
                },
              },
            ],
          },
        ],
      },
      outputDir: "components/keypage",
      compName: "KeyPageView",
      sections: pageNode.data.sections,
    });
    const tsxField = compiledWithField.find((f) => f.filename.endsWith("KeyPageView.tsx"))!.content;
    expect(tsxField).toContain('key={String(readStudioField(user, "id") ?? userIdx)}');

    const compiledWithItem = compileStudioTreeToFiles({
      rootFrame: {
        ...studioRoot,
        children: [
          {
            ...(studioRoot.children[0] as StudioFrameNode),
            children: [
              {
                ...(studioRoot.children[0] as StudioFrameNode).children[0]!,
                repeat: {
                  enabled: true,
                  arrayStateName: "users",
                  itemAlias: "user",
                  keyField: "$item",
                },
              },
            ],
          },
        ],
      },
      outputDir: "components/keypage",
      compName: "KeyPageView",
      sections: pageNode.data.sections,
    });
    const tsxItem = compiledWithItem.find((f) => f.filename.endsWith("KeyPageView.tsx"))!.content;
    expect(tsxItem).toContain("key={String(user ?? userIdx)}");
  });

  it("allows mapping multiple child elements sequentially inside .map without closing the builder", () => {
    const studioRoot: StudioFrameNode = {
      id: "root",
      nodeType: "frame",
      name: "MultiMapPage",
      label: "MultiMapPage",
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
          id: "sec-form",
          nodeType: "frame",
          name: "Login Form",
          label: "Login Form",
          sectionId: "sec-1",
          repeat: {
            enabled: true,
            arrayStateName: "test",
            itemAlias: "item",
          },
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: {
            display: "stack-v",
            gap: 8,
            wrap: false,
            padding: { top: 8, right: 8, bottom: 8, left: 8 },
            alignItems: "stretch",
            justifyContent: "start",
          },
          children: [
            {
              id: "el-idx-text",
              nodeType: "component",
              componentType: "text",
              name: "RowIndex",
              label: "RowIndex",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
            },
            {
              id: "el-val-input",
              nodeType: "component",
              componentType: "input",
              name: "RowInput",
              label: "RowInput",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
          ],
        },
      ],
    };

    const pageNode: BackendNode = {
      id: "page-multimap-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "MultiMapPage",
        studioSchemaVersion: 2,
        studioRoot,
        sections: [
          {
            id: "sec-1",
            name: "Login Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-test",
                name: "test",
                hookType: "useState",
                valueType: "string[]",
                initialValue: '["abc","xyz","pqr"]',
              },
            ],
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [pageNode],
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
        allNodes={[pageNode]}
        allEdges={[]}
        outputDir=""
      />,
    );

    const rightSidebar = screen.getByTestId("studio-right-sidebar");
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Data & Actions/i }));

    // Open "+ Map item" once and map TWO different elements in sequence
    fireEvent.click(within(rightSidebar).getByLabelText("Map loop item for Login Form"));

    // 1. RowIndex.text = itemIdx
    const childTrigger1 = within(rightSidebar).getByLabelText(
      "Select loop target element for Login Form",
    );
    fireEvent.mouseDown(childTrigger1);
    fireEvent.click(
      within(childTrigger1.parentElement!).getByRole("option", { name: /RowIndex/i }),
    );
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /itemIdx \(index\)/i }));
    const propTrigger1 = within(rightSidebar).getByLabelText(
      "Select loop prop for Login Form",
    );
    fireEvent.mouseDown(propTrigger1);
    fireEvent.click(
      within(propTrigger1.parentElement!).getByRole("option", { name: /Text Content \(text\)/i }),
    );

    // Builder stays open ("Done") so we can immediately map RowInput.value = item
    expect(within(rightSidebar).getByText(/itemIdx → RowIndex\.text/i)).toBeInTheDocument();
    const childTrigger2 = within(rightSidebar).getByLabelText(
      "Select loop target element for Login Form",
    );
    fireEvent.mouseDown(childTrigger2);
    fireEvent.click(
      within(childTrigger2.parentElement!).getByRole("option", { name: /RowInput/i }),
    );
    const propTrigger2 = within(rightSidebar).getByLabelText(
      "Select loop prop for Login Form",
    );
    fireEvent.mouseDown(propTrigger2);
    fireEvent.click(
      within(propTrigger2.parentElement!).getByRole("option", { name: /Input Value \(value\)/i }),
    );

    expect(within(rightSidebar).getByText(/item → RowInput\.value/i)).toBeInTheDocument();

    // Close builder with Done
    fireEvent.click(within(rightSidebar).getByRole("button", { name: /Done/i }));

    // Verify Device Preview renders 3 indices and 3 inputs
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));
    const indices = Array.from(container.querySelectorAll('[data-node-id="el-idx-text"]')).map(
      (el) => el.textContent?.trim(),
    );
    const values = Array.from(
      container.querySelectorAll('[data-node-id="el-val-input"] input'),
    ).map((el) => (el as HTMLInputElement).value);
    expect(indices).toEqual(["0", "1", "2"]);
    expect(values).toEqual(["abc", "xyz", "pqr"]);
  });
});
