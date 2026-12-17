import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

  it("renders interactive switches, checkboxes, pagination, and chat in devicePreview", () => {
    const switchNode = buildDefaultStudioNode({
      id: "sw-1",
      name: "Notifications",
      componentType: "switch",
    }) as StudioComponentNode;
    switchNode.label = "Notifications";

    const paginationNode = buildDefaultStudioNode({
      id: "pg-1",
      name: "Pagination",
      componentType: "pagination",
    }) as StudioComponentNode;

    const chatNode = buildDefaultStudioNode({
      id: "ch-1",
      name: "Assistant",
      componentType: "chat",
    }) as StudioComponentNode;

    render(
      <div>
        <StudioBrickRenderer binding={switchNode} studioNode={switchNode} devicePreview />
        <StudioBrickRenderer binding={paginationNode} studioNode={paginationNode} devicePreview />
        <StudioBrickRenderer binding={chatNode} studioNode={chatNode} devicePreview />
      </div>,
    );

    const switchEl = screen.getByRole("switch");
    expect(switchEl).toHaveAttribute("aria-checked", "true");
    fireEvent.click(switchEl);
    expect(switchEl).toHaveAttribute("aria-checked", "false");

    const page2 = screen.getByText("2");
    fireEvent.click(page2);
    expect(page2.closest("a")).toHaveAttribute("data-active", "true");

    const chatInput = screen.getByPlaceholderText("Type a message...") as HTMLInputElement;
    expect(chatInput.readOnly).toBe(false);
    fireEvent.change(chatInput, { target: { value: "Hello preview" } });
    fireEvent.submit(chatInput.closest("form")!);
    expect(screen.getByText("Hello preview")).toBeInTheDocument();
  });
});
