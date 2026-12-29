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
    onOpenChange?: (open: boolean) => void;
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

import { LangGraphCanvasMiddlewareRefNode } from "../LangGraphCanvasMiddlewareRefNode";
import {
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
} from "../../constants";
import type { LangGraphMiddlewareRefNodeData } from "@workspace/canvas";

describe("LangGraphCanvasMiddlewareRefNode - Multi-Middleware List", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockNodes = [];
    mockEdges = [];
  });

  const createProps = (
    data: Partial<LangGraphMiddlewareRefNodeData> = {},
  ): React.ComponentProps<typeof LangGraphCanvasMiddlewareRefNode> =>
    ({
      id: "mw_ref_1",
      type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
      data: {
        label: "Middleware Ref",
        refId: "mw_ref_1",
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
    }) as React.ComponentProps<typeof LangGraphCanvasMiddlewareRefNode>;

  it("renders a list of multiple referenced middlewares and allows adding more without limiting to 1", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "rate_limiter", type: "rate_limit" },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 200 },
        data: { name: "pii_guard", type: "pii_detection" },
      },
      {
        id: "mw_3",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 300 },
        data: { name: "audit_log", type: "logging_tracing" },
      },
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Middleware Ref",
          refId: "mw_ref_1",
          middlewareRefs: ["mw_1", "mw_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1", "mw_2"] })}
      />,
    );

    expect(screen.getByText("2 MIDDLEWARES")).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Select middleware for rate_limiter" }),
    ).toHaveAttribute("placeholder", "rate_limiter");
    expect(
      screen.getByRole("textbox", { name: "Select middleware for pii_guard" }),
    ).toHaveAttribute("placeholder", "pii_guard");

    const addPicker = screen.getByTestId("middleware-ref-add-picker");
    expect(within(addPicker).queryByTestId("item-mw_1")).not.toBeInTheDocument();
    expect(within(addPicker).queryByTestId("item-mw_2")).not.toBeInTheDocument();

    fireEvent.click(within(addPicker).getByTestId("item-mw_3"));

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "mw_ref_1");
      return (
        Array.isArray(ref?.data?.middlewareRefs) &&
        ref.data.middlewareRefs.includes("mw_3")
      );
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "mw_ref_1");
    expect(updatedRef?.data?.middlewareRefs).toEqual(["mw_1", "mw_2", "mw_3"]);
  });

  it("renders each referenced middleware row as a combobox showing only unconfigured middlewares and replaces in-place", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "middleware", type: "summarization" },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 200 },
        data: { name: "middleware_2", type: "summarization" },
      },
      {
        id: "mw_3",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 300 },
        data: { name: "middleware_3", type: "rate_limit" },
      },
      {
        id: "mw_4",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 400 },
        data: { name: "middleware_4", type: "pii_detection" },
      },
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Middleware Ref",
          refId: "mw_ref_1",
          middlewareRefs: ["mw_1", "mw_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1", "mw_2"] })}
      />,
    );

    const row1 = screen.getByTestId("middleware-ref-row-mw_1");
    const row2 = screen.getByTestId("middleware-ref-row-mw_2");

    for (const row of [row1, row2]) {
      const rowItems = within(row)
        .getAllByRole("button")
        .filter((el) => el.dataset.testid?.startsWith("item-"))
        .map((el) => el.dataset.testid);
      expect(rowItems).toEqual(["item-mw_3", "item-mw_4"]);
    }

    fireEvent.click(within(row1).getByTestId("item-mw_3"));

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "mw_ref_1");
      return ref?.data?.middlewareRefs?.[0] === "mw_3";
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "mw_ref_1");
    expect(updatedRef?.data?.middlewareRefs).toEqual(["mw_3", "mw_2"]);
  });

  it("removes a single middleware from the list while preserving other middlewares", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "rate_limiter", type: "rate_limit" },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 200 },
        data: { name: "pii_guard", type: "pii_detection" },
      },
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "Middleware Ref",
          refId: "mw_ref_1",
          middlewareRefs: ["mw_1", "mw_2"],
        },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1", "mw_2"] })}
      />,
    );

    const removeBtn = screen.getByTitle("Remove rate_limiter from list");
    fireEvent.click(removeBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      const ref = updated?.find((n: Node) => n.id === "mw_ref_1");
      return (
        Array.isArray(ref?.data?.middlewareRefs) &&
        ref.data.middlewareRefs.length === 1
      );
    });
    expect(nodeUpdater).toBeDefined();
    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "mw_ref_1");
    expect(updatedRef?.data?.middlewareRefs).toEqual(["mw_2"]);
  });

  it("creates reference edges for every referenced master middleware in middlewareRefs", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "rate_limiter", type: "rate_limit" },
      },
      {
        id: "mw_2",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 200 },
        data: { name: "pii_guard", type: "pii_detection" },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1", "mw_2"] })}
      />,
    );

    const edgeUpdater = mockSetEdges.mock.calls[0]?.[0];
    expect(typeof edgeUpdater).toBe("function");
    const nextEdges = edgeUpdater([]);
    expect(nextEdges).toHaveLength(2);
    expect(nextEdges.map((e: Edge) => e.source)).toEqual(["mw_1", "mw_2"]);
    expect(nextEdges.every((e: Edge) => e.type === "langgraph-reference")).toBe(
      true,
    );
  });

  it("shows Add Another Middleware plus button when all canvas middlewares are added and creates a new MiddlewareNode", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "middleware", type: "summarization" },
      },
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 450, y: 120 },
        data: {
          label: "middleware (Ref)",
          refId: "mw_ref_1",
          middlewareRefs: ["mw_1"],
        },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1"] })}
      />,
    );

    const addBtn = screen.getByRole("button", { name: /Add Another Middleware/i });
    fireEvent.click(addBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      return (
        Array.isArray(updated) &&
        updated.filter(
          (n: Node) => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        ).length === 2
      );
    });
    expect(nodeUpdater).toBeDefined();

    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const newMw = updatedNodes?.find(
      (n: Node) =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE && n.id !== "mw_1",
    );
    expect(newMw).toBeDefined();
    expect(newMw?.data?.name).toBe("middleware_2");

    const updatedRef = updatedNodes?.find((n: Node) => n.id === "mw_ref_1");
    expect(updatedRef?.data?.middlewareRefs).toEqual(["mw_1", newMw?.id]);
  });

  it("shows Add Middleware Node button when no master middlewares exist on canvas", () => {
    mockNodes = [
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 450, y: 120 },
        data: {
          label: "Middleware Ref",
          refId: "mw_ref_1",
          middlewareRefs: [],
        },
      },
    ];

    render(
      <LangGraphCanvasMiddlewareRefNode {...createProps({ middlewareRefs: [] })} />,
    );

    const addBtn = screen.getByRole("button", { name: /Add Middleware Node/i });
    fireEvent.click(addBtn);

    const nodeUpdater = mockSetNodes.mock.calls.find((call) => {
      const updated = call[0]?.(mockNodes);
      return (
        Array.isArray(updated) &&
        updated.some((n: Node) => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE)
      );
    });
    expect(nodeUpdater).toBeDefined();

    const updatedNodes = nodeUpdater?.[0]?.(mockNodes);
    const newMw = updatedNodes?.find(
      (n: Node) => n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    );
    expect(newMw?.data?.name).toBe("middleware");
    const updatedRef = updatedNodes?.find((n: Node) => n.id === "mw_ref_1");
    expect(updatedRef?.data?.middlewareRefs).toEqual([newMw?.id]);
  });

  it("allows selecting a target Agent node via dropdown and syncs middlewareConfig", () => {
    mockNodes = [
      {
        id: "mw_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
        position: { x: 100, y: 100 },
        data: { name: "middleware", type: "summarization" },
      },
      {
        id: "mw_ref_1",
        type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
        position: { x: 350, y: 100 },
        data: {
          label: "middleware (Ref)",
          refId: "mw_ref_1",
          middlewareRefs: ["mw_1"],
        },
      },
      {
        id: "agent_1",
        type: "langgraph_node",
        position: { x: 650, y: 100 },
        data: { name: "agentNode", label: "agentNode" },
      },
    ];
    mockEdges = [];

    const { rerender } = render(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1"] })}
      />,
    );

    const addAgentPicker = screen.getByTestId("target-agent-add-picker");
    fireEvent.click(within(addAgentPicker).getByTestId("item-agent_1"));

    const bindEdgeUpdater = mockSetEdges.mock.calls.find((call) => {
      const next = call[0]?.(mockEdges);
      return Array.isArray(next) && next.some((e: Edge) => e.target === "agent_1");
    });
    expect(bindEdgeUpdater).toBeDefined();
    mockEdges = bindEdgeUpdater?.[0]?.(mockEdges);
    expect(mockEdges).toHaveLength(1);
    expect(mockEdges[0]?.source).toBe("mw_ref_1");
    expect(mockEdges[0]?.target).toBe("agent_1");

    // Enabling middlewareConfig on agent_1 should also be triggered
    const enableAgentUpdater = mockSetNodes.mock.calls.find((call) => {
      const next = call[0]?.(mockNodes);
      const ag = next?.find((n: Node) => n.id === "agent_1");
      return ag?.data?.middlewareConfig?.enabled === true;
    });
    expect(enableAgentUpdater).toBeDefined();

    // Disconnect via unlink button
    mockSetEdges.mockClear();
    rerender(
      <LangGraphCanvasMiddlewareRefNode
        {...createProps({ middlewareRefs: ["mw_1"] })}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Disconnect from agentNode" }),
    );
    const unbindUpdater = mockSetEdges.mock.calls.find((call) => {
      const next = call[0]?.(mockEdges);
      return Array.isArray(next) && next.length === 0;
    });
    expect(unbindUpdater).toBeDefined();
  });
});
