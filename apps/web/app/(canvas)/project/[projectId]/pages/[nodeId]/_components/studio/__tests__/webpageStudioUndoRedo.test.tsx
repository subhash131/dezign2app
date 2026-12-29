import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import { WebpageStudioWorkspace } from "../WebpageStudioWorkspace";

const mockSyncPageStudioNodes = vi.fn().mockResolvedValue(undefined);
const mockOtherMutation = vi.fn().mockResolvedValue(undefined);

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
      ? mockSyncPageStudioNodes
      : mockOtherMutation,
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("WebpageStudioWorkspace Undo / Redo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSyncPageStudioNodes.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makePageNode(id = "page-1", label = "Home", brickId = "brick-1"): BackendNode {
    return {
      id,
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label,
        sections: [
          {
            id: `sec-${id}`,
            name: "Main Board",
            renderMode: "client",
            loadStrategy: "eager",
            actions: [],
            separateUiAndCode: true,
            componentBindings: [
              {
                id: brickId,
                name: "SubmitBtn",
                label: "Submit",
                componentType: "button",
                variant: "default",
                locked: false,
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

  it("supports Undo and Redo via toolbar buttons after deleting a component", () => {
    const pageNode = makePageNode();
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

    const undoBtn = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redoBtn = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);

    // Select and delete brick-1
    const brick = container.querySelector('[data-brick-id="brick-1"]') as HTMLElement;
    expect(brick).toBeTruthy();
    fireEvent.click(brick);
    fireEvent.keyDown(window, { key: "Delete" });

    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);
    expect(mockSyncPageStudioNodes).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(mockSyncPageStudioNodes).toHaveBeenCalledTimes(1);

    // Undo restores brick-1
    fireEvent.click(undoBtn);
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeTruthy();
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(false);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(mockSyncPageStudioNodes).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(mockSyncPageStudioNodes.mock.calls[1]![0].nodes)).toContain("brick-1");

    // Redo removes brick-1 again
    fireEvent.click(redoBtn);
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(450);
    });
    expect(mockSyncPageStudioNodes).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(mockSyncPageStudioNodes.mock.calls[2]![0].nodes)).not.toContain("brick-1");
  });

  it("supports keyboard shortcuts Ctrl+Z, Ctrl+Shift+Z, and Ctrl+Y", () => {
    const pageNode = makePageNode();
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
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();

    // Ctrl+Z -> Undo
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeTruthy();

    // Ctrl+Shift+Z -> Redo
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();

    // Cmd+Z -> Undo
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeTruthy();

    // Ctrl+Y -> Redo
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();
  });

  it("clears the redo stack when a new edit is made after undoing", () => {
    const pageNode = makePageNode();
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

    const undoBtn = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redoBtn = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;

    const brick = container.querySelector('[data-brick-id="brick-1"]') as HTMLElement;
    fireEvent.click(brick);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);

    // Undo
    fireEvent.click(undoBtn);
    expect(redoBtn.disabled).toBe(false);

    // Insert a new Text node from the quick-insert toolbar
    const insertTextBtn = screen.getByTitle("Insert Text");
    fireEvent.click(insertTextBtn);

    expect(undoBtn.disabled).toBe(false);
    expect(redoBtn.disabled).toBe(true);
  });

  it("does not trigger studio undo when pressing Ctrl+Z inside an input field", () => {
    const pageNode = makePageNode();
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
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();

    const input = container.querySelector("aside input") as HTMLInputElement;
    expect(input).toBeTruthy();
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });

    // brick-1 should remain deleted
    expect(container.querySelector('[data-brick-id="brick-1"]')).toBeNull();
  });
});
