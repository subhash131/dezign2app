import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { SectionStateObjectsList } from "../SectionStateObjectsList";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, PageSection } from "@/types/canvas";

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

vi.mock("@workspace/ui/components/dialog", () => ({
  Dialog: ({ children, open }: { children?: React.ReactNode; open?: boolean }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({
    children,
    className,
  }: {
    children?: React.ReactNode;
    className?: string;
  }) => (
    <div data-testid="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  SelectValue: () => <span />,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

describe("SectionStateObjectsList handles", () => {
  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [],
      edges: [],
    });
  });

  it("anchors state handles on the outer node edge wrapper rather than inside padded cards", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Sign In Form",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [
        {
          id: "st-email",
          name: "email",
          type: "string",
          storeId: "store-1",
          storeName: "LoginFormStore",
          fieldId: "f-email",
        },
      ],
    };

    const { getByTestId, getByText } = render(
      <SectionStateObjectsList
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={vi.fn()}
      />,
    );

    expect(getByText("Render State")).toBeTruthy();

    const handle = getByTestId("handle-section-state-in-sec-1-st-email");
    expect(handle.className).toContain("-left-[7px]");
    expect(handle.className).toContain("!border-2");
    expect(handle.className).toContain("!border-background");

    // Wrapper holding the handle must be full-width (no px-2.5 inset on the handle's own positioning parent,
    // px-2.5 sits on the wrapper so the inner rounded row card is inset while the handle aligns to the outer border).
    const wrapper = handle.parentElement;
    expect(wrapper?.className).toContain("relative");
    expect(wrapper?.className).toContain("px-2.5");
    // The inner card sibling must not establish its own positioning context
    const innerCard = handle.nextElementSibling;
    expect(innerCard?.className).not.toContain("relative");
  });

  it("opens enlarged Render State picker with Hook Nodes across app and zone scopes", () => {
    const hookNodes: BackendNode[] = [
      {
        id: "hook-app",
        type: "hook",
        position: { x: 0, y: 0 },
        fractionalIndex: "a1",
        data: {
          label: "App Auth Hooks",
          scope: "app",
          reactHooks: [
            { id: "h-app-1", name: "useAppTheme", hookType: "useContext", valueType: "string" },
          ],
        },
      },
      {
        id: "hook-zone",
        type: "hook",
        position: { x: 0, y: 0 },
        fractionalIndex: "a2",
        data: {
          label: "Public Zone Hooks",
          scope: "zone",
          zoneId: "zone-public",
          reactHooks: [
            { id: "h-zone-1", name: "useSidebarOpen", hookType: "useState", valueType: "boolean" },
          ],
        },
      },
      {
        id: "hook-other-zone",
        type: "hook",
        position: { x: 0, y: 0 },
        fractionalIndex: "a3",
        data: {
          label: "Private Zone Hooks",
          scope: "zone",
          zoneId: "zone-private",
          reactHooks: [
            { id: "h-private-1", name: "usePrivateFlag", hookType: "useState", valueType: "boolean" },
          ],
        },
      },
    ];

    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "page-1",
          type: "webPage",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: { label: "/", zoneId: "zone-public" },
        },
        ...hookNodes,
      ],
      edges: [],
    });

    const updateSections = vi.fn();
    const section: PageSection = {
      id: "sec-1",
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
    };

    const { getByTestId, getByText, queryByText, getByTitle } = render(
      <SectionStateObjectsList
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={updateSections}
      />,
    );

    // Open picker
    fireEvent.click(
      getByTitle("Select Zustand store fields or React Hook state to render in this section"),
    );

    const dialog = getByTestId("dialog-content");
    expect(dialog.className).toContain("sm:max-w-[760px]");
    expect(dialog.className).toContain("h-[540px]");

    // Switch to Hooks tab
    fireEvent.click(getByText("Hooks"));

    // Only shared app and zone scopes exist in HookNode filter strip
    expect(getByText("All")).toBeTruthy();
    expect(getByText("App")).toBeTruthy();
    expect(getByText("Zone")).toBeTruthy();
    expect(queryByText("Page")).toBeNull();

    // Another zone's scoped hooks must NOT be listed
    expect(queryByText("Private Zone Hooks")).toBeNull();
    expect(queryByText("usePrivateFlag")).toBeNull();

    // Select a zone-scoped hook variable belonging to this page's zone
    fireEvent.click(getByText("useSidebarOpen"));
    fireEvent.click(getByText("Done"));

    expect(updateSections).toHaveBeenCalled();
    const updatedSections = updateSections.mock.calls.at(-1)?.[0] as PageSection[];
    expect(updatedSections[0]?.stateObjects).toHaveLength(1);
    expect(updatedSections[0]?.stateObjects?.[0]).toMatchObject({
      name: "useSidebarOpen",
      type: "boolean",
      sourceType: "hook",
      hookNodeId: "hook-zone",
      hookId: "h-zone-1",
      hookScope: "zone",
    });
  });

  it("includes section-local hooks in Render State picker without creating canvas edges or external handles", () => {
    const addEdge = vi.fn();
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "page-1",
          type: "webPage",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: { label: "/", zoneId: "zone-public" },
        },
      ],
      edges: [],
      addEdge,
    });

    const updateSections = vi.fn();
    const section: PageSection = {
      id: "sec-1",
      name: "Main",
      renderMode: "client",
      loadStrategy: "eager",
      actions: [],
      stateObjects: [],
      localHooks: [
        {
          id: "lh-1",
          name: "searchQuery",
          hookType: "useState",
          valueType: "string",
          initialValue: "",
        },
      ],
    };

    const { getAllByText, getByText, getByTitle, queryByTestId, rerender } = render(
      <SectionStateObjectsList
        nodeId="page-1"
        section={section}
        sections={[section]}
        updateSections={updateSections}
      />,
    );

    // Open picker and switch to Hooks tab
    fireEvent.click(
      getByTitle("Select Zustand store fields or React Hook state to render in this section"),
    );
    fireEvent.click(getByText("Hooks"));

    // Section filter and section-local hook variable are visible (source label appears in sidebar and header)
    expect(getByText("Section")).toBeTruthy();
    expect(getAllByText("Main Hooks").length).toBeGreaterThanOrEqual(1);
    expect(getByText("searchQuery")).toBeTruthy();

    // Select the section-local hook variable and commit
    fireEvent.click(getByText("searchQuery"));
    fireEvent.click(getByText("Done"));

    expect(updateSections).toHaveBeenCalled();
    const updatedSections = updateSections.mock.calls.at(-1)?.[0] as PageSection[];
    expect(updatedSections[0]?.stateObjects).toHaveLength(1);
    expect(updatedSections[0]?.stateObjects?.[0]).toMatchObject({
      name: "searchQuery",
      type: "string",
      sourceType: "hook",
      hookNodeId: "local:section:sec-1",
      hookId: "lh-1",
      hookName: "Main",
      hookScope: "section",
      hookType: "useState",
    });

    // Must NOT create a bogus canvas edge for a section-local hook
    expect(addEdge).not.toHaveBeenCalled();

    // When rendered as a configured state object, no external left Handle is emitted
    const committedSection = updatedSections[0]!;
    rerender(
      <SectionStateObjectsList
        nodeId="page-1"
        section={committedSection}
        sections={[committedSection]}
        updateSections={updateSections}
      />,
    );
    const createdStateId = committedSection.stateObjects![0]!.id;
    expect(getByText("searchQuery")).toBeTruthy();
    expect(getByText("section: Main")).toBeTruthy();
    expect(queryByTestId(`handle-section-state-in-sec-1-${createdStateId}`)).toBeNull();
    expect(addEdge).not.toHaveBeenCalled();
  });
});
