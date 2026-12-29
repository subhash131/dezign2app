import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { Node, Edge } from "@xyflow/react";

const mockSetNodes = vi.fn();
const mockSetEdges = vi.fn();
const mockOpenInspector = vi.fn();
let mockNodes: Node[] = [];
let mockEdges: Edge[] = [];

interface MockComboboxCtx {
  items: unknown[];
  value: unknown;
  itemToStringLabel?: (item: unknown) => string;
  onValueChange?: (val: unknown) => void;
}

const MockComboboxContext = React.createContext<MockComboboxCtx>({
  items: [],
  value: null,
});

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className }: { id?: string; className?: string }) => (
    <div data-testid={`handle-${id}`} className={className} />
  ),
  Position: { Left: "left", Bottom: "bottom" },
  useStore: (selector: (s: { nodes: Node[]; edges: Edge[] }) => unknown) =>
    selector({ nodes: mockNodes, edges: mockEdges }),
  useReactFlow: () => ({
    setNodes: mockSetNodes,
    setEdges: mockSetEdges,
    getNodes: () => mockNodes,
    getEdges: () => mockEdges,
  }),
}));

vi.mock("@workspace/ui/components/combobox", () => ({
  Combobox: ({
    children,
    items,
    value,
    itemToStringLabel,
    onValueChange,
  }: {
    children: React.ReactNode;
    items?: unknown[];
    value?: unknown;
    inputValue?: string;
    onInputValueChange?: (val: string, details?: { reason?: string }) => void;
    itemToStringLabel?: (item: unknown) => string;
    onValueChange?: (val: unknown) => void;
  }) => (
    <MockComboboxContext.Provider
      value={{
        items: items ?? [],
        value: value ?? null,
        itemToStringLabel,
        onValueChange,
      }}
    >
      <div data-testid="mock-combobox">{children}</div>
    </MockComboboxContext.Provider>
  ),
  ComboboxInput: ({
    placeholder,
    "aria-label": ariaLabel,
  }: {
    placeholder?: string;
    "aria-label"?: string;
  }) => {
    const { value, itemToStringLabel } = React.useContext(MockComboboxContext);
    const displayValue = value
      ? itemToStringLabel
        ? itemToStringLabel(value)
        : String((value as { label?: string }).label ?? value)
      : "";
    return (
      <input
        data-testid="mock-combobox-input"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={displayValue}
        readOnly
      />
    );
  },
  ComboboxContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ComboboxEmpty: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ComboboxList: ({
    children,
  }: {
    children: React.ReactNode | ((item: unknown) => React.ReactNode);
  }) => {
    const { items } = React.useContext(MockComboboxContext);
    return (
      <div>
        {typeof children === "function"
          ? items.map((item) => children(item))
          : children}
      </div>
    );
  },
  ComboboxItem: ({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: { value?: string } | string;
  }) => {
    const { onValueChange } = React.useContext(MockComboboxContext);
    const itemId =
      typeof value === "object" && value !== null ? value.value : String(value);
    return (
      <button
        type="button"
        data-testid={`item-${itemId}`}
        onClick={() => onValueChange?.(value)}
      >
        {children}
      </button>
    );
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../shared/StudioNodePrimitives", () => ({
  useStudioInspector: () => mockOpenInspector,
  StudioNodeCard: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="studio-card">{children}</div>
  ),
  StudioNodeHeader: ({
    label,
    subtitle,
    badges,
  }: {
    label: string;
    subtitle?: string;
    badges?: React.ReactNode;
  }) => (
    <div>
      <span>{label}</span>
      <span>{subtitle}</span>
      {badges}
    </div>
  ),
}));

import { LangGraphCanvasToolRefNode } from "../LangGraphCanvasToolRefNode";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
} from "../../constants";
import type { LangGraphToolRefNodeData } from "@workspace/canvas";

describe("LangGraphCanvasToolRefNode - Multi-Tool List", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNodes = [];
    mockEdges = [];
  });

  const createProps = (
    data: Partial<LangGraphToolRefNodeData> = {},
  ): React.ComponentProps<typeof LangGraphCanvasToolRefNode> =>
    ({
      id: "tool_ref_1",
      type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
      data: {
        label: "Tool Ref",
        refId: "tool_ref_1",
        ...data,
      },
      selected: false,
      isConnectable: true,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      zIndex: 0,
      dragging: false,
      draggable: true,
      selectable: true,
      deletable: true,
    }) as React.ComponentProps<typeof LangGraphCanvasToolRefNode>;

  it("renders a list of multiple referenced tools and allows adding more without limiting to 1", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "search_web", source: "inline", returnType: "string" },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 200 },
        data: { name: "fetch_api", source: "api_endpoint", returnType: "object" },
      },
      {
        id: "tool_3",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 300 },
        data: { name: "mcp_read", source: "mcp_server", returnType: "string" },
      },
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Tool Ref",
          refId: "tool_ref_1",
          toolRefs: ["tool_1", "tool_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasToolRefNode
        {...createProps({ toolRefs: ["tool_1", "tool_2"] })}
      />,
    );

    expect(screen.getByText("2 TOOLS")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Select tool for search_web" }),
    ).toHaveAttribute("placeholder", "search_web");
    expect(
      screen.getByRole("textbox", { name: "Select tool for fetch_api" }),
    ).toHaveAttribute("placeholder", "fetch_api");

    // In the add-tool combobox, tools already on this ToolRef node must be excluded
    const addPicker = screen.getByTestId("tool-ref-add-picker");
    expect(within(addPicker).queryByTestId("item-tool_1")).not.toBeInTheDocument();
    expect(within(addPicker).queryByTestId("item-tool_2")).not.toBeInTheDocument();

    // Unselected tool_3 should be available to add in the combobox picker
    const addTool3Option = within(addPicker).getByTestId("item-tool_3");
    fireEvent.click(addTool3Option);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "tool_ref_1");
      return (
        Array.isArray(ref?.data?.toolRefs) &&
        ref.data.toolRefs.includes("tool_3")
      );
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "tool_ref_1");
    expect(updatedRef?.data?.toolRefs).toEqual(["tool_1", "tool_2", "tool_3"]);
  });

  it("renders each referenced tool row as a combobox showing only tools not configured on that node and replaces in-place", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "my_tool", source: "inline", returnType: "string" },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 200 },
        data: { name: "my_tool_2", source: "inline", returnType: "string" },
      },
      {
        id: "tool_3",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 300 },
        data: { name: "my_tool_3", source: "inline", returnType: "string" },
      },
      {
        id: "tool_4",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 400 },
        data: { name: "my_tool_4", source: "inline", returnType: "string" },
      },
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Tool Ref",
          refId: "tool_ref_1",
          toolRefs: ["tool_1", "tool_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasToolRefNode
        {...createProps({ toolRefs: ["tool_1", "tool_2"] })}
      />,
    );

    const row1 = screen.getByTestId("tool-ref-row-tool_1");
    const row2 = screen.getByTestId("tool-ref-row-tool_2");

    // Both rows exclude tools already configured on this ToolRef node (tool_1 and tool_2)
    for (const row of [row1, row2]) {
      const rowItems = within(row)
        .getAllByRole("button")
        .filter((el) => el.dataset.testid?.startsWith("item-"))
        .map((el) => el.dataset.testid);
      expect(rowItems).toEqual(["item-tool_3", "item-tool_4"]);
    }

    // Selecting unselected tool_3 in row 1 replaces tool_1 in-place
    fireEvent.click(within(row1).getByTestId("item-tool_3"));

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "tool_ref_1");
      return ref?.data?.toolRefs?.[0] === "tool_3";
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "tool_ref_1");
    expect(updatedRef?.data?.toolRefs).toEqual(["tool_3", "tool_2"]);
  });

  it("removes a single tool from the list while preserving other tools", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "search_web", source: "inline", returnType: "string" },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 200 },
        data: { name: "fetch_api", source: "api_endpoint", returnType: "object" },
      },
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Tool Ref",
          refId: "tool_ref_1",
          toolRefs: ["tool_1", "tool_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasToolRefNode
        {...createProps({ toolRefs: ["tool_1", "tool_2"] })}
      />,
    );

    const removeBtn = screen.getByTitle("Remove search_web from list");
    fireEvent.click(removeBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "tool_ref_1");
      return (
        Array.isArray(ref?.data?.toolRefs) &&
        ref.data.toolRefs.length === 1
      );
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "tool_ref_1");
    expect(updatedRef?.data?.toolRefs).toEqual(["tool_2"]);
  });

  it("creates reference edges for every referenced master tool in toolRefs", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "search_web", source: "inline" },
      },
      {
        id: "tool_2",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 200 },
        data: { name: "fetch_api", source: "inline" },
      },
    ];

    render(
      <LangGraphCanvasToolRefNode
        {...createProps({ toolRefs: ["tool_1", "tool_2"] })}
      />,
    );

    const edgeUpdater = mockSetEdges.mock.calls[0]?.[0];
    expect(typeof edgeUpdater).toBe("function");
    const nextEdges = edgeUpdater([]);
    expect(nextEdges).toHaveLength(2);
    expect(nextEdges.map((e: Edge) => e.source)).toEqual(["tool_1", "tool_2"]);
    expect(nextEdges.every((e: Edge) => e.type === "langgraph-reference")).toBe(
      true,
    );
  });

  it("shows Add Another Tool plus button when all canvas tools are added and creates a new ToolNode", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "my_tool", source: "inline", returnType: "string" },
      },
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 450, y: 120 },
        data: {
          label: "my_tool (Ref)",
          refId: "tool_ref_1",
          toolRefs: ["tool_1"],
        },
      },
    ];

    render(
      <LangGraphCanvasToolRefNode
        {...createProps({ toolRefs: ["tool_1"] })}
      />,
    );

    const addBtn = screen.getByRole("button", { name: /Add Another Tool/i });
    fireEvent.click(addBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      return (
        Array.isArray(updated) &&
        updated.filter((n: Node) => n.type === LANGGRAPH_CANVAS_NODE_TOOL)
          .length === 2
      );
    });
    expect(nodeUpdater).toBeDefined();

    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const newTool = updatedNodes?.find(
      (n: Node) =>
        n.type === LANGGRAPH_CANVAS_NODE_TOOL && n.id !== "tool_1",
    );
    expect(newTool).toBeDefined();
    expect(newTool?.data?.name).toBe("my_tool_2");

    const updatedRef = updatedNodes?.find((n: Node) => n.id === "tool_ref_1");
    expect(updatedRef?.data?.toolRefs).toEqual(["tool_1", newTool?.id]);
  });

  it("shows Add Tool Node button when no master tools exist on canvas", () => {
    mockNodes = [
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 450, y: 120 },
        data: { label: "Tool Ref", refId: "tool_ref_1", toolRefs: [] },
      },
    ];

    render(<LangGraphCanvasToolRefNode {...createProps({ toolRefs: [] })} />);

    const addBtn = screen.getByRole("button", { name: /Add Tool Node/i });
    fireEvent.click(addBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      return (
        Array.isArray(updated) &&
        updated.some((n: Node) => n.type === LANGGRAPH_CANVAS_NODE_TOOL)
      );
    });
    expect(nodeUpdater).toBeDefined();

    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const newTool = updatedNodes?.find(
      (n: Node) => n.type === LANGGRAPH_CANVAS_NODE_TOOL,
    );
    expect(newTool?.data?.name).toBe("my_tool");
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "tool_ref_1");
    expect(updatedRef?.data?.toolRefs).toEqual([newTool?.id]);
  });

  it("allows selecting, replacing, and disconnecting target Agent nodes via dropdown", () => {
    mockNodes = [
      {
        id: "tool_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL,
        position: { x: 100, y: 100 },
        data: { name: "search_web", source: "inline", returnType: "string" },
      },
      {
        id: "tool_ref_1",
        type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
        position: { x: 350, y: 100 },
        data: { label: "Tool Ref", refId: "tool_ref_1", toolRefs: ["tool_1"] },
      },
      {
        id: "agent_1",
        type: "langgraph_node",
        position: { x: 650, y: 100 },
        data: { name: "Agent One", label: "Agent One" },
      },
      {
        id: "agent_2",
        type: "langgraph_node",
        position: { x: 650, y: 260 },
        data: { name: "Agent Two", label: "Agent Two" },
      },
    ];
    mockEdges = [];

    const { rerender } = render(
      <LangGraphCanvasToolRefNode {...createProps({ toolRefs: ["tool_1"] })} />,
    );

    // 1. Bind to agent_1 from the Target Agent dropdown
    const addAgentPicker = screen.getByTestId("target-agent-add-picker");
    fireEvent.click(within(addAgentPicker).getByTestId("item-agent_1"));

    const bindEdgeUpdater = mockSetEdges.mock.calls.find((call) => {
      const next = call[0]?.(mockEdges);
      return Array.isArray(next) && next.some((e: Edge) => e.target === "agent_1");
    });
    expect(bindEdgeUpdater).toBeDefined();
    mockEdges = bindEdgeUpdater?.[0]?.(mockEdges);
    expect(mockEdges).toHaveLength(1);
    expect(mockEdges[0]?.source).toBe("tool_ref_1");
    expect(mockEdges[0]?.target).toBe("agent_1");

    // 2. Re-render with agent_1 connected: agent_1 row shows dropdown to switch to agent_2
    mockSetEdges.mockClear();
    rerender(
      <LangGraphCanvasToolRefNode {...createProps({ toolRefs: ["tool_1"] })} />,
    );
    const agentRow1 = screen.getByTestId("target-agent-row-agent_1");
    expect(within(agentRow1).queryByTestId("item-agent_1")).not.toBeInTheDocument();
    fireEvent.click(within(agentRow1).getByTestId("item-agent_2"));

    const replaceEdgeUpdater = mockSetEdges.mock.calls.find((call) => {
      const next = call[0]?.(mockEdges);
      return Array.isArray(next) && next.some((e: Edge) => e.target === "agent_2");
    });
    expect(replaceEdgeUpdater).toBeDefined();
    mockEdges = replaceEdgeUpdater?.[0]?.(mockEdges);
    expect(mockEdges).toHaveLength(1);
    expect(mockEdges[0]?.target).toBe("agent_2");

    // 3. Re-render with agent_2 connected and disconnect via button
    mockSetEdges.mockClear();
    rerender(
      <LangGraphCanvasToolRefNode {...createProps({ toolRefs: ["tool_1"] })} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Disconnect from Agent Two" }),
    );
    const unbindUpdater = mockSetEdges.mock.calls.find((call) => {
      const next = call[0]?.(mockEdges);
      return Array.isArray(next) && next.length === 0;
    });
    expect(unbindUpdater).toBeDefined();
  });
});
