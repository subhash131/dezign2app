import React from "react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

import { getFunctionName } from "convex/server";

const mockUpsertStudioDocument = vi.fn().mockResolvedValue(undefined);
const EMPTY_ARRAY: unknown[] = [];
const mockStudioDocs = [
  {
    nodeId: "webapp-1",
    docType: "webapp" as const,
    studioSchemaVersion: 2,
    customComponents: [
      {
        id: "msg-bubble",
        name: "Message Bubble",
        mode: "prefab" as const,
        defaultGrid: { colSpan: 1, rowSpan: 1 },
        elements: [],
      },
    ],
    updatedAt: 1700000000000,
  },
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("convex/react", () => ({
  useQuery: (queryRef: unknown, args: unknown) => {
    if (args === "skip") return undefined;
    try {
      if (getFunctionName(queryRef as Parameters<typeof getFunctionName>[0]) === "canvas:getStudioDocumentsByProject") {
        return mockStudioDocs;
      }
    } catch {
      // Ignore non-convex function references
    }
    return EMPTY_ARRAY;
  },
  useMutation: () => mockUpsertStudioDocument,
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("WebpageStudioWorkspace theme config persistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockUpsertStudioDocument.mockClear();
    useBackendCanvasStore.getState().reset("proj-1");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves themeTokens to studio documents and updates backend store without leaking studioSchemaVersion", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WhatsApp Web App",
        appSlug: "whats-app-web-app",
      },
    };
    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 240, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        route: "/",
        sections: [],
      },
    };
    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: "webapp-1",
        target: "page-1",
        type: "connection",
        fractionalIndex: "a0",
      },
    ];

    useBackendCanvasStore.setState({
      nodes: [webAppNode, pageNode],
      edges,
      pendingNodeUpserts: [],
    });

    render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="WhatsApp"
        pageNode={pageNode}
        webAppNode={webAppNode}
        allNodes={[webAppNode, pageNode]}
        allEdges={edges}
        outputDir=""
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Theme$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Emerald/i }));

    // Debounced: Convex mutation hasn't fired immediately before 400ms
    expect(mockUpsertStudioDocument).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(mockUpsertStudioDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "proj-1",
        nodeId: "webapp-1",
        docType: "webapp",
        studioSchemaVersion: 2,
        themeTokens: expect.objectContaining({
          presetId: "emerald",
        }),
      }),
    );

    const storeState = useBackendCanvasStore.getState();
    const updatedStoreWebApp = storeState.nodes.find((n) => n.id === "webapp-1");
    expect(updatedStoreWebApp?.data.themeTokens).toEqual(
      expect.objectContaining({ presetId: "emerald" }),
    );
    expect("studioSchemaVersion" in (updatedStoreWebApp?.data ?? {})).toBe(false);
    expect("customComponents" in (updatedStoreWebApp?.data ?? {})).toBe(false);

    const pendingWebApp = storeState.pendingNodeUpserts.find(
      (n) => n.id === "webapp-1",
    );
    expect(pendingWebApp).toBeDefined();
    expect("studioSchemaVersion" in (pendingWebApp?.data ?? {})).toBe(false);
    expect("customComponents" in (pendingWebApp?.data ?? {})).toBe(false);
  });

  it("coalesces rapid consecutive theme updates and flushes pending save on unmount", () => {
    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "WhatsApp Web App", appSlug: "whats-app-web-app" },
    };
    const pageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 240, y: 0 },
      fractionalIndex: "a1",
      data: { label: "/", route: "/", sections: [] },
    };
    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: "webapp-1",
        target: "page-1",
        type: "connection",
        fractionalIndex: "a0",
      },
    ];
    useBackendCanvasStore.setState({
      nodes: [webAppNode, pageNode],
      edges,
      pendingNodeUpserts: [],
    });

    const { unmount } = render(
      <WebpageStudioWorkspace
        projectId="proj-1"
        projectName="WhatsApp"
        pageNode={pageNode}
        webAppNode={webAppNode}
        allNodes={[webAppNode, pageNode]}
        allEdges={edges}
        outputDir=""
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Theme$/i }));
    fireEvent.click(screen.getByRole("button", { name: /Emerald/i }));
    fireEvent.click(screen.getByRole("button", { name: /Violet/i }));

    // Neither click has flushed yet inside the 400ms window
    expect(mockUpsertStudioDocument).not.toHaveBeenCalled();

    // Unmounting before 400ms flushes the latest coalesced theme once
    unmount();
    expect(mockUpsertStudioDocument).toHaveBeenCalledTimes(1);
    expect(mockUpsertStudioDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        nodeId: "webapp-1",
        themeTokens: expect.objectContaining({
          presetId: "violet",
        }),
      }),
    );
  });
});
