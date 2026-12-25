import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import {
  StudioComponentNode,
  buildDefaultPageStudioRoot,
  buildDefaultStudioNode,
  insertStudioNode,
} from "@workspace/canvas";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";
import { StudioBrickRenderer } from "../StudioBrickRenderer";

const mockUpsertStudioDocument = vi.fn().mockResolvedValue(undefined);
const mockSyncPageStudioNodes = vi.fn().mockResolvedValue(undefined);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("convex/react", () => ({
  useQuery: () => [],
  useMutation: () => mockUpsertStudioDocument,
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("Device Preview pure functional app mode", () => {
  beforeEach(() => {
    mockUpsertStudioDocument.mockClear();
    mockSyncPageStudioNodes.mockClear();
  });

  it("hides editor selection overlay on Device Preview, blocks Delete shortcuts, and navigates links between pages", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const homeRootBase = buildDefaultPageStudioRoot("Home", false);
    const goBtn = buildDefaultStudioNode({
      id: "btn-go-settings",
      name: "GoSettings",
      componentType: "button",
    }) as StudioComponentNode;
    goBtn.label = "Open Settings";
    goBtn.linkTo = "/settings";

    const emailInput = buildDefaultStudioNode({
      id: "inp-email",
      name: "Email",
      componentType: "input",
    }) as StudioComponentNode;
    emailInput.label = "Email Address";

    let homeRoot = insertStudioNode(homeRootBase, homeRootBase.id, goBtn, 0);
    homeRoot = insertStudioNode(homeRoot, homeRoot.id, emailInput, 1);

    const homePage: BackendNode = {
      id: "page-home",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        studioRoot: homeRoot,
      },
    };

    const settingsRootBase = buildDefaultPageStudioRoot("Settings", false);
    const settingsHeading = buildDefaultStudioNode({
      id: "txt-settings",
      name: "SettingsHeading",
      componentType: "text",
    }) as StudioComponentNode;
    settingsHeading.label = "Settings Workspace";
    const settingsRoot = insertStudioNode(settingsRootBase, settingsRootBase.id, settingsHeading, 0);

    const settingsPage: BackendNode = {
      id: "page-settings",
      type: "webPage",
      position: { x: 100, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/settings",
        studioSchemaVersion: 2,
        studioRoot: settingsRoot,
      },
    };

    const allEdges: BackendEdge[] = [
      {
        id: "e1",
        source: "webapp-1",
        target: "page-home",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "e2",
        source: "webapp-1",
        target: "page-settings",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="App"
        pageNode={homePage}
        webAppNode={webAppNode}
        allNodes={[webAppNode, homePage, settingsPage]}
        allEdges={allEdges}
        outputDir=""
      />,
    );

    // Editor overlay is present in edit mode
    expect(screen.getByTestId("studio-editor-overlay")).toBeInTheDocument();

    // Toggle Device Preview on
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));

    // Selection overlay & Inline Rings toggle are removed
    expect(screen.queryByTestId("studio-editor-overlay")).toBeNull();
    expect(screen.queryByRole("button", { name: /Inline Rings/i })).toBeNull();

    const stageViewport = screen.getByTestId("studio-stage-viewport");
    const deviceViewport = stageViewport.querySelector('[data-device-viewport-clip="true"]') as HTMLElement;
    expect(deviceViewport).toBeTruthy();

    // Input inside Device Preview is editable (not readOnly / not pointer-events-none)
    const inputEl = within(deviceViewport).getByPlaceholderText(/Enter Email Address/i) as HTMLInputElement;
    expect(inputEl.readOnly).toBe(false);
    expect(inputEl).not.toHaveClass("pointer-events-none");
    fireEvent.change(inputEl, { target: { value: "user@example.com" } });
    expect(inputEl.value).toBe("user@example.com");

    // Delete key does NOT delete selected studio node while in Device Preview
    fireEvent.keyDown(window, { key: "Delete" });
    expect(within(deviceViewport).getByRole("button", { name: "Open Settings" })).toBeInTheDocument();

    // Clicking a linked button navigates inside the previewed app
    const navBtn = within(deviceViewport).getByRole("button", { name: "Open Settings" });
    expect(navBtn).not.toHaveClass("pointer-events-none");
    fireEvent.click(navBtn);
    expect(within(deviceViewport).getByText("Settings Workspace")).toBeInTheDocument();
  });

  it("renders interactive switches and pagination in devicePreview", () => {
    const switchNode = buildDefaultStudioNode({
      id: "sw-1",
      name: "Notifications",
      componentType: "switch",
    }) as StudioComponentNode;
    switchNode.label = "Notifications";
    switchNode.propMappings = { defaultChecked: true };

    const paginationNode = buildDefaultStudioNode({
      id: "pg-1",
      name: "Pagination",
      componentType: "pagination",
    }) as StudioComponentNode;

    render(
      <div>
        <StudioBrickRenderer binding={switchNode} studioNode={switchNode} devicePreview />
        <StudioBrickRenderer binding={paginationNode} studioNode={paginationNode} devicePreview />
      </div>,
    );

    const switchEl = screen.getByRole("switch");
    expect(switchEl).toHaveAttribute("aria-checked", "true");
    fireEvent.click(switchEl);
    expect(switchEl).toHaveAttribute("aria-checked", "false");

    const page2 = screen.getByText("2");
    fireEvent.click(page2);
    expect(page2.closest("a")).toHaveAttribute("data-active", "true");
  });

  it("seeds default state values, syncs two-way inputs, and executes action steps and mount effects in Device Preview", async () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "App" },
    };

    const loginRootBase = buildDefaultPageStudioRoot("Login", false);
    const emailInput = buildDefaultStudioNode({
      id: "inp-email",
      name: "EmailInput",
      componentType: "input",
    }) as StudioComponentNode;
    emailInput.label = "Email";
    emailInput.bindings = {
      value: { kind: "state", stateName: "email", sourceType: "local" },
    };
    emailInput.valueStateName = "email";

    const mirrorText = buildDefaultStudioNode({
      id: "txt-mirror",
      name: "MirrorText",
      componentType: "text",
    }) as StudioComponentNode;
    mirrorText.bindings = {
      text: { kind: "state", stateName: "statusMsg", sourceType: "local" },
    };
    mirrorText.visibilityRule = {
      mode: "state_truthy",
      stateName: "showBanner",
    };

    const submitBtn = buildDefaultStudioNode({
      id: "btn-submit",
      name: "SubmitBtn",
      componentType: "button",
    }) as StudioComponentNode;
    submitBtn.label = "Sign In";
    submitBtn.eventBindings = {
      click: {
        event: "click",
        targetKind: "action",
        actionId: "act-submit",
        actionName: "handleSubmit",
      },
    };

    let loginRoot = insertStudioNode(loginRootBase, loginRootBase.id, emailInput, 0);
    loginRoot = insertStudioNode(loginRoot, loginRoot.id, mirrorText, 1);
    loginRoot = insertStudioNode(loginRoot, loginRoot.id, submitBtn, 2);

    const loginPage: BackendNode = {
      id: "page-login",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/login",
        studioSchemaVersion: 2,
        studioRoot: loginRoot,
        sections: [
          {
            id: "sec-login",
            name: "Login Form",
            renderMode: "client",
            loadStrategy: "eager",
            localHooks: [
              {
                id: "hk-email",
                name: "email",
                hookType: "useState",
                valueType: "string",
                initialValue: "demo mail",
              },
              {
                id: "hk-status",
                name: "statusMsg",
                hookType: "useState",
                valueType: "string",
                initialValue: "idle",
              },
              {
                id: "hk-banner",
                name: "showBanner",
                hookType: "useState",
                valueType: "boolean",
                initialValue: "false",
              },
              {
                id: "hk-mount",
                name: "initEffect",
                hookType: "useEffect",
                effectTrigger: "mount",
                actionSteps: [
                  {
                    id: "st-mount-1",
                    order: 0,
                    type: "state_mutation",
                    stateTargetKind: "local",
                    stateKey: "statusMsg",
                    stateUpdateType: "set",
                    stateValueSource: { kind: "literal", value: "Ready to sign in" },
                  },
                ],
              },
            ],
            actions: [
              {
                id: "act-submit",
                name: "handleSubmit",
                event: "click",
                actionSteps: [
                  {
                    id: "st-1",
                    order: 0,
                    type: "condition",
                    conditionExpr: 'email === "alice@example.com"',
                    thenSteps: [
                      {
                        id: "st-then-1",
                        order: 0,
                        type: "state_mutation",
                        stateTargetKind: "local",
                        stateKey: "showBanner",
                        stateUpdateType: "set",
                        stateValueSource: { kind: "literal", value: "true" },
                      },
                      {
                        id: "st-then-2",
                        order: 1,
                        type: "state_mutation",
                        stateTargetKind: "local",
                        stateKey: "statusMsg",
                        stateUpdateType: "set",
                        stateValueSource: { kind: "state_var", stateKey: "email" },
                      },
                      {
                        id: "st-then-3",
                        order: 2,
                        type: "notification",
                        notifyLevel: "success",
                        notifyMessage: "Welcome back!",
                      },
                      {
                        id: "st-then-4",
                        order: 3,
                        type: "navigation",
                        targetRoute: "/dashboard",
                      },
                    ],
                    elseSteps: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const dashRootBase = buildDefaultPageStudioRoot("Dashboard", false);
    const dashHeading = buildDefaultStudioNode({
      id: "txt-dash",
      name: "DashHeading",
      componentType: "text",
    }) as StudioComponentNode;
    dashHeading.label = "Dashboard Home";
    const dashRoot = insertStudioNode(dashRootBase, dashRootBase.id, dashHeading, 0);

    const dashPage: BackendNode = {
      id: "page-dash",
      type: "webPage",
      position: { x: 100, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "/dashboard",
        studioSchemaVersion: 2,
        studioRoot: dashRoot,
      },
    };

    const allEdges: BackendEdge[] = [
      { id: "e1", source: "webapp-1", target: "page-login", type: "connection", fractionalIndex: "a0" },
      { id: "e2", source: "webapp-1", target: "page-dash", type: "connection", fractionalIndex: "a1" },
    ];

    useBackendCanvasStore.setState({
      nodes: [webAppNode, loginPage, dashPage],
      edges: allEdges,
      endpoints: [],
      events: [],
    });

    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="App"
        pageNode={loginPage}
        webAppNode={webAppNode}
        allNodes={[webAppNode, loginPage, dashPage]}
        allEdges={allEdges}
        outputDir=""
      />,
    );

    // Enter Device Preview
    fireEvent.click(screen.getByRole("button", { name: /Device Preview/i }));

    const stageViewport = screen.getByTestId("studio-stage-viewport");
    const deviceViewport = stageViewport.querySelector('[data-device-viewport-clip="true"]') as HTMLElement;

    // 1. Default initialValue ("demo mail") appears inside the bound Input
    const inputEl = within(deviceViewport).getByPlaceholderText(/Enter Email/i) as HTMLInputElement;
    expect(inputEl.value).toBe("demo mail");

    // 2. Conditional element (`showBanner` = false) is hidden in Device Preview
    expect(within(deviceViewport).queryByText("Ready to sign in")).toBeNull();

    // 3. Typing updates bound state and action step condition navigates + fires toast
    fireEvent.change(inputEl, { target: { value: "alice@example.com" } });
    expect(inputEl.value).toBe("alice@example.com");

    await act(async () => {
      fireEvent.click(within(deviceViewport).getByRole("button", { name: "Sign In" }));
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Welcome back!");
      expect(within(deviceViewport).getByText("Dashboard Home")).toBeInTheDocument();
    });
  });
});
