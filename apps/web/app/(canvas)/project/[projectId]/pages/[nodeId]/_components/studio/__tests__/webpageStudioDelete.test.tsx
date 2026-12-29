import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockUpdateNode = vi.fn();
const mockUpsertStudioDocument = vi.fn().mockResolvedValue(undefined);
const mockOtherMutation = vi.fn().mockResolvedValue(undefined);
const mockToastInfo = vi.fn();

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
  useMutation: (mutationRef: unknown) =>
    String(mutationRef).includes("syncPageStudioNodes")
      ? mockUpsertStudioDocument
      : mockOtherMutation,
}));

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: Object.assign(
    (selector: (s: { updateNode: typeof mockUpdateNode }) => unknown) =>
      selector({ updateNode: mockUpdateNode }),
    {
      getState: () => ({
        nodes: [],
        updateNode: mockUpdateNode,
      }),
    },
  ),
}));

vi.mock("sonner", () => ({
  toast: {
    info: (...args: unknown[]) => mockToastInfo(...args),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("WebpageStudioWorkspace Delete key handling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockUpdateNode.mockClear();
    mockUpsertStudioDocument.mockClear();
    mockToastInfo.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makePageNode(locked = false): BackendNode {
    return {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Home",
        sections: [
          {
            id: "sec-1",
            name: "Main Board",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            separateUiAndCode: true,
            componentBindings: [
              {
                id: "brick-1",
                name: "SubmitBtn",
                label: "Submit",
                componentType: "button",
                variant: "default",
                locked,
                grid: { colStart: 1, colSpan: 3, rowStart: 1, rowSpan: 1 },
                interactionKind: "flow",
                stackTier: "flow",
              },
            ],
          },
        ],
      },
    };
  }

  it("deletes the selected component when pressing Delete", () => {
    const pageNode = makePageNode(false);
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

    const brick = container.querySelector('[data-brick-id="brick-1"]') as HTMLElement;
    expect(brick).toBeTruthy();
    fireEvent.click(brick);

    fireEvent.keyDown(window, { key: "Delete" });

    // Debounced: does not immediately fire on keyDown, flushes after 400ms
    expect(mockUpsertStudioDocument).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(450);
    });

    // Studio UI edits persist strictly to webpage_studio_documents / webpage_studio_nodes, never canvas_architecture_nodes
    expect(mockUpdateNode).not.toHaveBeenCalled();
    expect(mockUpsertStudioDocument).toHaveBeenCalledTimes(1);
    const payload = mockUpsertStudioDocument.mock.calls[0]![0];
    expect(payload.pageNodeId).toBe("page-1");
    expect(payload.studioSchemaVersion).toBe(2);
    expect(JSON.stringify(payload.nodes)).not.toContain("brick-1");
  });

  it("does not delete when pressing Delete inside an input field", () => {
    const pageNode = makePageNode(false);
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

    const brick = container.querySelector('[data-brick-id="brick-1"]') as HTMLElement;
    fireEvent.click(brick);

    const input = container.querySelector("aside input") as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.keyDown(input, { key: "Delete" });

    expect(mockUpdateNode).not.toHaveBeenCalled();
    expect(mockUpsertStudioDocument).not.toHaveBeenCalled();
  });

  it("does not delete a locked component on Delete key", () => {
    const pageNode = makePageNode(true);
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

    const brick = container.querySelector('[data-brick-id="brick-1"]') as HTMLElement;
    fireEvent.click(brick);

    fireEvent.keyDown(window, { key: "Delete" });

    expect(mockUpdateNode).not.toHaveBeenCalled();
    expect(mockToastInfo).toHaveBeenCalledTimes(1);
  });
});
