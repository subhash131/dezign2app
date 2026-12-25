import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { WebPageNode } from "../../WebPageNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode } from "@/types/canvas";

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
  useUpdateNodeInternals: () => vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/lib/stores/sectionCollapseStore", () => ({
  useSectionCollapseStore: vi.fn((selector) => {
    const state = {
      isSectionCollapsed: () => false,
      setSectionCollapsed: vi.fn(),
      toggleSectionCollapsed: vi.fn(),
      deleteSectionCollapseState: vi.fn(),
    };
    return selector ? selector(state) : state;
  }),
}));

vi.mock("@/app/(canvas)/project/[projectId]/_components/NodeDeletionDialog", () => ({
  NodeDeletionDialog: () => null,
}));

describe("WebPageNode direct StateStore -> UI component mapping", () => {
  beforeEach(() => {
    useBackendCanvasStore.getState().reset("proj-direct-map");
  });

  it("omits the Render State section and directly maps StateStore fields to UI components and nested elements", () => {
    const storeNode: BackendNode = {
      id: "store-auth",
      type: "state_store",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "LoginFormStore",
        storeName: "LoginFormStore",
        fields: [
          { id: "f-email", name: "email", type: "string", defaultValue: "" },
          { id: "f-remember", name: "rememberMe", type: "boolean", defaultValue: false },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "page-login",
      type: "webPage",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/login",
        sections: [
          {
            id: "sec-main",
            name: "Login Form",
            renderMode: "client",
            actions: [],
            stateObjects: [
              {
                id: "st-email",
                name: "email",
                type: "string",
                storeId: "store-auth",
                storeName: "LoginFormStore",
                fieldId: "f-email",
              },
            ],
            componentBindings: [
              {
                id: "comp-remember",
                name: "RememberSwitch",
                label: "Remember Me",
                componentType: "switch",
                propMappings: {
                  checkedBinding: "rememberMe",
                  checkedStoreId: "store-auth",
                  checkedStoreName: "LoginFormStore",
                },
              },
              {
                id: "comp-group",
                name: "CredentialsGroup",
                label: "Credentials",
                componentType: "input",
                elements: [
                  {
                    id: "el-email",
                    name: "EmailField",
                    label: "Email",
                    elementType: "input",
                    valueStateName: "email",
                    valueStoreName: "LoginFormStore",
                    valueSourceType: "store",
                  },
                  {
                    id: "el-submit",
                    name: "SubmitBtn",
                    label: "Sign In",
                    elementType: "button",
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const legacyEdge: BackendEdge = {
      id: "edge-legacy-state",
      source: "store-auth",
      target: "page-login",
      sourceHandle: "store-field-out-f-email",
      targetHandle: "section-state-in-sec-main-st-email",
      type: "connection",
      fractionalIndex: "a0",
    };

    useBackendCanvasStore
      .getState()
      .setNodesAndEdges([storeNode, pageNode], [legacyEdge], [], [], [], "proj-direct-map");

    const WebPageNodeComponent = WebPageNode as React.ComponentType<any>;
    render(
      <WebPageNodeComponent
        id="page-login"
        type="webPage"
        data={pageNode.data}
        selected={false}
        isConnectable={true}
        zIndex={1}
        dragging={false}
        draggable={true}
        selectable={true}
        deletable={true}
        positionAbsoluteX={400}
        positionAbsoluteY={0}
      />,
    );

    // Render State subsection and its handles are removed
    expect(screen.queryByText("Render State")).toBeNull();
    expect(screen.queryByTestId("handle-section-state-in-sec-main-st-email")).toBeNull();

    // UI Components & Bindings renders direct target handles on the component and nested element
    expect(screen.getByTestId("handle-component-in:sec-main:comp-remember")).toBeTruthy();
    expect(screen.getByTestId("handle-component-in:sec-main:comp-group:el-email")).toBeTruthy();

    // Direct edges from StateStoreNode fields to the mapped UI component & element are synced,
    // and redundant legacy section-state-in edge for f-email is removed
    const syncedEdges = useBackendCanvasStore.getState().edges;
    expect(
      syncedEdges.some(
        (e) =>
          e.source === "store-auth" &&
          e.target === "page-login" &&
          e.sourceHandle === "store-field-out-f-remember" &&
          e.targetHandle === "component-in:sec-main:comp-remember",
      ),
    ).toBe(true);
    expect(
      syncedEdges.some(
        (e) =>
          e.source === "store-auth" &&
          e.target === "page-login" &&
          e.sourceHandle === "store-field-out-f-email" &&
          e.targetHandle === "component-in:sec-main:comp-group:el-email",
      ),
    ).toBe(true);
    expect(
      syncedEdges.some((e) => e.id === "edge-legacy-state"),
    ).toBe(false);
  });
});
