import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { WebPageNode } from "../../WebPageNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode } from "@/types/canvas";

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

    render(
      <WebPageNode
        id="page-login"
        data={pageNode.data}
        selected={false}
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

  it("shows type mismatch banner and action error badge when action references field missing from store endpoint response", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App", zones: [{ id: "public", name: "Public", accessType: "public", handleId: "public-in" }] },
    };
    const svcNode: BackendNode = {
      id: "svc-calc",
      type: "service",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Calculator API" },
    };
    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 150, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/",
        route: "/",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            actions: [
              {
                id: "act-submit",
                name: "handleChatSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "astep-api",
                    order: 1,
                    type: "api_call",
                    serviceNodeId: "svc-calc",
                    endpointId: "ep-chat",
                  },
                  {
                    id: "astep-set",
                    order: 2,
                    type: "state_mutation",
                    stateKey: "display",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "astep-api",
                      fieldPath: "calculatorDisplay",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const storeEndpoint = {
      id: "ep-chat",
      nodeId: "svc-calc",
      name: "/api/agent/chat",
      type: "POST",
      responseBody: {
        id: "rb-chat",
        fields: [
          { id: "f-reply", name: "reply", type: "string", required: true },
          { id: "f-disp", name: "calculatorDisplay", type: "string", required: true },
        ],
      },
      pipelineSteps: [
        { id: "invoke_agent", name: "Invoke Agent", type: "langgraph_invoke", enabled: true },
        {
          id: "return_200",
          name: "Return Agent Response",
          type: "return_response",
          enabled: true,
          inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "invoke_agent" } }],
        },
      ],
    };

    useBackendCanvasStore
      .getState()
      .setNodesAndEdges(
        [webAppNode, svcNode, pageNode],
        [],
        [storeEndpoint as never],
        [],
        [],
        "proj-mismatch-ui",
      );

    render(
      <WebPageNode
        id="page-home"
        data={pageNode.data}
        selected={false}
      />,
    );

    expect(
      screen.getByText(/Type mismatch \(1\): Action "handleChatSubmit" state mutation "display" references field "calculatorDisplay"/),
    ).toBeTruthy();
  });

  it("surfaces Studio tree repeat/binding residues referencing deleted StateStore fields on WebPageNode", () => {
    const storeNode: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "fld-disp", name: "display", type: "string", defaultValue: "0" },
        ],
      },
    };
    const pageNode: BackendNode = {
      id: "page-home",
      type: "webPage",
      fractionalIndex: "a1",
      position: { x: 200, y: 0 },
      data: {
        label: "/",
        route: "/",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            stateObjects: [],
            actions: [],
            componentBindings: [],
          },
        ],
      },
    };

    useBackendCanvasStore
      .getState()
      .setNodesAndEdges([storeNode, pageNode], [], [], [], [], "proj-studio-residue");
    useBackendCanvasStore.getState().setStudioRootsByPageId({
      "page-home": {
        id: "root-page-home",
        nodeType: "frame",
        name: "/",
        layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
        frameLayout: { display: "stack-v", gap: 16 },
        children: [
          {
            id: "chat-messages-list",
            nodeType: "frame",
            name: "Messages List",
            layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            frameLayout: { display: "stack-v", gap: 8 },
            repeat: {
              enabled: true,
              arrayStateName: "messages",
              itemAlias: "msg",
              storeName: "useAppStore",
            },
            children: [],
          },
        ],
      },
    });

    render(
      <WebPageNode
        id="page-home"
        data={pageNode.data}
        selected={false}
      />,
    );

    expect(
      screen.getByText(/Type mismatch \(1\): Studio frame "Messages List" \(repeat\) references missing field "messages" on StateStore "useAppStore"\./),
    ).toBeTruthy();
  });
});
