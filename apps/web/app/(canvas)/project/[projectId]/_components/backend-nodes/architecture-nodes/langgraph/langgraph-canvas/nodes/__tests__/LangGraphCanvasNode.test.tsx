import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mockSetNodes = vi.fn();
const mockSetEdges = vi.fn();

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className }: { id?: string; className?: string }) => (
    <div data-testid={`handle-${id}`} className={className} />
  ),
  Position: {
    Left: "left",
    Right: "right",
    Top: "top",
    Bottom: "bottom",
  },
  useReactFlow: () => ({
    setNodes: mockSetNodes,
    getNodes: () => [],
    getEdges: () => [],
    setEdges: mockSetEdges,
  }),
}));

import { LangGraphCanvasNode } from "../LangGraphCanvasNode";
import { LANGGRAPH_CANVAS_NODE_NODE } from "../../constants";
import type { CanvasNode } from "@workspace/canvas";

describe("LangGraphCanvasNode delete button", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createProps = (
    data: Partial<CanvasNode["data"]> = {},
  ): React.ComponentProps<typeof LangGraphCanvasNode> =>
    ({
      id: "agentNode",
      type: LANGGRAPH_CANVAS_NODE_NODE,
      selected: false,
      isConnectable: true,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      zIndex: 0,
      dragging: false,
      draggable: true,
      selectable: true,
      deletable: true,
      data: {
        label: "agentNode",
        name: "agentNode",
        llmConfig: { enabled: false },
        middlewareConfig: { enabled: false },
        ...data,
      },
    }) as React.ComponentProps<typeof LangGraphCanvasNode>;

  it("calls data.onDeleteAgent when the delete button is clicked", () => {
    const onDeleteAgent = vi.fn();
    render(<LangGraphCanvasNode {...createProps({ onDeleteAgent })} />);

    const deleteBtn = screen.getByTitle("Delete Node");
    fireEvent.click(deleteBtn);

    expect(onDeleteAgent).toHaveBeenCalledTimes(1);
    expect(mockSetNodes).not.toHaveBeenCalled();
  });

  it("falls back to removing node and connected edges via ReactFlow when onDeleteAgent is absent", () => {
    render(<LangGraphCanvasNode {...createProps({ onDeleteAgent: undefined })} />);

    const deleteBtn = screen.getByTitle("Delete Node");
    fireEvent.click(deleteBtn);

    expect(mockSetNodes).toHaveBeenCalledTimes(1);
    const nodeUpdater = mockSetNodes.mock.calls[0]?.[0] as (
      nds: Array<{ id: string }>,
    ) => Array<{ id: string }>;
    expect(
      nodeUpdater([{ id: "START" }, { id: "agentNode" }, { id: "END" }]),
    ).toEqual([{ id: "START" }, { id: "END" }]);

    expect(mockSetEdges).toHaveBeenCalledTimes(1);
    const edgeUpdater = mockSetEdges.mock.calls[0]?.[0] as (
      eds: Array<{ id: string; source: string; target: string }>,
    ) => Array<{ id: string; source: string; target: string }>;
    expect(
      edgeUpdater([
        { id: "e1", source: "START", target: "agentNode" },
        { id: "e2", source: "agentNode", target: "END" },
        { id: "e3", source: "START", target: "step_1" },
      ]),
    ).toEqual([{ id: "e3", source: "START", target: "step_1" }]);
  });
});
