import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { SectionStateObjectsList } from "../SectionStateObjectsList";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, PageSection } from "@/types/canvas";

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

vi.mock("@workspace/ui/components/dialog", () => ({
  Dialog: ({ children, open }: any) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, className }: any) => (
    <div data-testid="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogFooter: ({ children }: any) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children }: any) => <div>{children}</div>,
  SelectTrigger: ({ children }: any) => <button type="button">{children}</button>,
  SelectValue: () => <span />,
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children }: any) => <div>{children}</div>,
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

  it("opens enlarged Render State picker with Hook Nodes across app, zone, and page scopes", () => {
    const hookNodes: BackendNode[] = [
      {
        id: "hook-app",
        type: "hook",
        position: { x: 0, y: 0 },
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
        data: {
          label: "Dashboard Zone Hooks",
          scope: "zone",
          zoneId: "zone-public",
          reactHooks: [
            { id: "h-zone-1", name: "useSidebarOpen", hookType: "useState", valueType: "boolean" },
          ],
        },
      },
      {
        id: "hook-page",
        type: "hook",
        position: { x: 0, y: 0 },
        data: {
          label: "Profile Page Hooks",
          scope: "page",
          targetPageId: "page-1",
          reactHooks: [
            { id: "h-page-1", name: "useEditMode", hookType: "useState", valueType: "boolean" },
          ],
        },
      },
      {
        id: "hook-other-page",
        type: "hook",
        position: { x: 0, y: 0 },
        data: {
          label: "Chat Page Hooks",
          scope: "page",
          targetPageId: "page-chat",
          reactHooks: [
            { id: "h-chat-1", name: "useChatMessages", hookType: "useState", valueType: "string" },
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

    // All 3 scopes should be visible in the filter strip
    expect(getByText("All")).toBeTruthy();
    expect(getByText("App")).toBeTruthy();
    expect(getByText("Zone")).toBeTruthy();
    expect(getByText("Page")).toBeTruthy();

    // Another page's scoped hooks must NOT be listed
    expect(queryByText("Chat Page Hooks")).toBeNull();
    expect(queryByText("useChatMessages")).toBeNull();

    // Select a page-scoped hook variable belonging to this page
    fireEvent.click(getByText("useEditMode"));
    fireEvent.click(getByText("Done"));

    expect(updateSections).toHaveBeenCalled();
    const updatedSections = updateSections.mock.calls.at(-1)?.[0] as PageSection[];
    expect(updatedSections[0]?.stateObjects).toHaveLength(1);
    expect(updatedSections[0]?.stateObjects?.[0]).toMatchObject({
      name: "useEditMode",
      type: "boolean",
      sourceType: "hook",
      hookNodeId: "hook-page",
      hookId: "h-page-1",
      hookScope: "page",
    });
  });
});
