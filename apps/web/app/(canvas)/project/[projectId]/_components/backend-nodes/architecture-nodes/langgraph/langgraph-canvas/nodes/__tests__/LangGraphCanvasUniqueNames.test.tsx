import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Node, Edge } from "@xyflow/react";
import type { LangGraphCanvasNode } from "@workspace/canvas";

const mockSetNodes = vi.fn();
const mockSetEdges = vi.fn();
const mockOpenInspector = vi.fn();
const mockToastError = vi.fn();
let mockNodes: Node[] = [];
let mockEdges: Edge[] = [];

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className }: { id?: string; className?: string }) => (
    <div data-testid={`handle-${id}`} className={className} />
  ),
  Position: { Left: "left", Right: "right", Bottom: "bottom" },
  useStore: (selector: (s: { nodes: Node[]; edges: Edge[] }) => unknown) =>
    selector({ nodes: mockNodes, edges: mockEdges }),
  useReactFlow: () => ({
    setNodes: mockSetNodes,
    setEdges: mockSetEdges,
    getNodes: () => mockNodes,
    getEdges: () => mockEdges,
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    success: vi.fn(),
  },
}));

vi.mock("../shared/StudioNodePrimitives", () => ({
  useStudioInspector: () => mockOpenInspector,
  StudioNodeCard: ({
    children,
    hasError,
  }: {
    children: React.ReactNode;
    hasError?: boolean;
  }) => (
    <div data-testid="studio-card" data-has-error={String(Boolean(hasError))}>
      {children}
    </div>
  ),
  StudioNodeHeader: ({
    label,
    hasError,
    badges,
    isEditing,
    editValue,
    onEditValueChange,
    onStartEdit,
    onSaveEdit,
  }: {
    label: string;
    hasError?: boolean;
    badges?: React.ReactNode;
    isEditing?: boolean;
    editValue?: string;
    onEditValueChange?: (val: string) => void;
    onStartEdit?: () => void;
    onSaveEdit?: () => void;
  }) => (
    <div data-testid="studio-header" data-has-error={String(Boolean(hasError))}>
      {badges}
      {isEditing ? (
        <input
          aria-label="edit-node-name"
          value={editValue}
          onChange={(e) => onEditValueChange?.(e.target.value)}
          onBlur={() => onSaveEdit?.()}
        />
      ) : (
        <button type="button" onClick={() => onStartEdit?.()}>
          {label}
        </button>
      )}
    </div>
  ),
}));

import { LangGraphCanvasToolNode } from "../LangGraphCanvasToolNode";
import { LangGraphCanvasMiddlewareNode } from "../LangGraphCanvasMiddlewareNode";
import { ToolCoreConfigSection } from "../../components/inspector/tool-node-inspector/ToolCoreConfigSection";
import { GeneralMiddlewareConfig } from "../../components/inspector/middleware-configs/GeneralMiddlewareConfig";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
} from "../../constants";

describe("Unique name validation errors for Tool and Middleware nodes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNodes = [];
    mockEdges = [];
  });

  it("shows header error on ToolNode when another tool has the same name without toast or numeric suffix", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 0, y: 0 },
        data: { toolId: "tool_1", name: "my_tool", label: "my_tool" },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 0, y: 120 },
        data: { toolId: "tool_2", name: "my_tool", label: "my_tool" },
      },
    ];

    const { rerender } = render(
      <LangGraphCanvasToolNode
        {...({
          id: "tool_2",
          type: LANGGRAPH_CANVAS_NODE_TOOL,
          data: {
            toolId: "tool_2",
            name: "my_tool",
            label: "my_tool",
            description: "",
            source: "inline",
          },
          selected: false,
        } as React.ComponentProps<typeof LangGraphCanvasToolNode>)}
      />,
    );

    expect(screen.getByText("DUPLICATE NAME")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      'Name "my_tool" must be unique',
    );

    // Renaming tool_2 inline to a duplicate name saves without toast/suffix and triggers header error
    mockNodes[1]!.data.name = "fetch_api";
    rerender(
      <LangGraphCanvasToolNode
        {...({
          id: "tool_2",
          type: LANGGRAPH_CANVAS_NODE_TOOL,
          data: {
            toolId: "tool_2",
            name: "fetch_api",
            label: "fetch_api",
            description: "",
            source: "inline",
          },
          selected: false,
        } as React.ComponentProps<typeof LangGraphCanvasToolNode>)}
      />,
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("fetch_api"));
    const input = screen.getByPlaceholderText("Enter tool name...");
    fireEvent.change(input, { target: { value: "my_tool" } });

    expect(screen.getByText("DUPLICATE NAME")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      'Name "my_tool" must be unique',
    );

    fireEvent.keyDown(input, { key: "Enter" });
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockSetNodes).toHaveBeenCalled();
  });

  it("shows header error on MiddlewareNode when another middleware has the same name without toast or numeric suffix", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 0, y: 0 },
        data: {
          middlewareId: "mw_1",
          name: "middleware",
          label: "middleware",
          type: "summarization",
        },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 0, y: 120 },
        data: {
          middlewareId: "mw_2",
          name: "middleware",
          label: "middleware",
          type: "summarization",
        },
      },
    ];

    const { rerender } = render(
      <LangGraphCanvasMiddlewareNode
        {...({
          id: "mw_2",
          type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
          data: {
            middlewareId: "mw_2",
            name: "middleware",
            label: "middleware",
            type: "summarization",
          },
          selected: false,
        } as React.ComponentProps<typeof LangGraphCanvasMiddlewareNode>)}
      />,
    );

    expect(screen.getByTestId("studio-card")).toHaveAttribute(
      "data-has-error",
      "true",
    );
    expect(screen.getByTestId("studio-header")).toHaveAttribute(
      "data-has-error",
      "true",
    );
    expect(screen.getByText("DUPLICATE NAME")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      'Name "middleware" must be unique',
    );

    // Renaming mw_2 to another middleware's name saves without toast and triggers header error
    mockNodes[1]!.data.name = "rate_guard";
    rerender(
      <LangGraphCanvasMiddlewareNode
        {...({
          id: "mw_2",
          type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
          data: {
            middlewareId: "mw_2",
            name: "rate_guard",
            label: "rate_guard",
            type: "summarization",
          },
          selected: false,
        } as React.ComponentProps<typeof LangGraphCanvasMiddlewareNode>)}
      />,
    );

    expect(screen.getByTestId("studio-header")).toHaveAttribute(
      "data-has-error",
      "false",
    );
    fireEvent.click(screen.getByText("rate_guard"));
    const input = screen.getByLabelText("edit-node-name");
    fireEvent.change(input, { target: { value: "middleware" } });

    expect(screen.getByTestId("studio-header")).toHaveAttribute(
      "data-has-error",
      "true",
    );
    expect(screen.getByText("DUPLICATE NAME")).toBeInTheDocument();

    fireEvent.blur(input);
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockSetNodes).toHaveBeenCalled();
  });

  it("shows unique name error in both Tool and Middleware inspector sections without toast or auto-numbering", () => {
    const canvasNodes: LangGraphCanvasNode[] = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 0, y: 0 },
        data: {
          toolId: "tool_1",
          name: "my_tool",
          label: "my_tool",
          description: "",
          source: "inline",
        },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 0, y: 100 },
        data: {
          toolId: "tool_2",
          name: "my_tool",
          label: "my_tool",
          description: "",
          source: "inline",
        },
      },
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 200, y: 0 },
        data: {
          middlewareId: "mw_1",
          name: "middleware",
          label: "middleware",
          type: "summarization",
        },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 200, y: 100 },
        data: {
          middlewareId: "mw_2",
          name: "middleware",
          label: "middleware",
          type: "rate_limit",
        },
      },
    ];

    const onUpdateTool = vi.fn();
    render(
      <ToolCoreConfigSection
        selectedToolData={{
          toolId: "tool_2",
          name: "my_tool",
          label: "my_tool",
          description: "",
          source: "inline",
        }}
        onUpdateTool={onUpdateTool}
        nodes={canvasNodes}
        nodeId="tool_2"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      'A tool named "my_tool" already exists. Tool names must be unique.',
    );

    const onUpdateMiddleware = vi.fn();
    render(
      <GeneralMiddlewareConfig
        selectedMiddlewareData={{
          middlewareId: "mw_2",
          name: "middleware",
          label: "middleware",
          type: "rate_limit",
        }}
        onDeleteMiddleware={vi.fn()}
        onUpdateMiddleware={onUpdateMiddleware}
        nodes={canvasNodes}
        nodeId="mw_2"
      />,
    );

    expect(screen.getAllByRole("alert")[1]).toHaveTextContent(
      'A middleware named "middleware" already exists. Middleware names must be unique.',
    );
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
