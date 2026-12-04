import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import type { NodeProps } from "@xyflow/react";
import { EntityNode } from "../EntityNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, ...rest }: any) => (
    <div data-testid={`handle-${id}`} data-handle-id={id} {...rest} />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children, value }: any) => (
    <div data-testid="mock-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children, disabled }: any) => (
    <button type="button" disabled={disabled}>
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: any) => <span>{placeholder}</span>,
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children, value }: any) => (
    <div data-value={value}>{children}</div>
  ),
}));

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: any) => <div>{children}</div>,
  PopoverTrigger: ({ children }: any) => <div>{children}</div>,
  PopoverContent: ({ children }: any) => <div>{children}</div>,
  PopoverHeader: ({ children }: any) => <div>{children}</div>,
  PopoverTitle: ({ children }: any) => <div>{children}</div>,
}));

describe("EntityNode read-only protection for BetterAuth tables", () => {
  const userAuthEntity: BackendNode = {
    id: "entity-user-1",
    type: "entity",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "user",
      tableName: "user",
      dbType: "relational",
      columns: [
        { name: "id", type: "UUID", isPrimaryKey: true, isNotNull: true },
        { name: "email", type: "TEXT", isUnique: true, isNotNull: true },
      ],
      indexes: [{ name: "idx_user_email", columns: "email", isUnique: true }],
    },
  };

  let updateNodeSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    updateNodeSpy = vi.fn();
    useBackendCanvasStore.setState({
      nodes: [userAuthEntity],
      edges: [],
      updateNode: updateNodeSpy,
      deleteNode: vi.fn(),
      deleteNodes: vi.fn(),
      requestDeleteNode: vi.fn(),
      setActiveConfigItem: vi.fn(),
      setNodesPendingDeletion: vi.fn(),
    });
  });

  it("locks canonical BetterAuth entity against renaming, column edits, index edits, and deletion", () => {
    const nodeProps = {
      id: userAuthEntity.id,
      type: "entity",
      data: userAuthEntity.data,
      selected: false,
      isConnectable: true,
      zIndex: 1,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      dragging: false,
      deletable: true,
      selectable: true,
      draggable: true,
    } as unknown as NodeProps<BackendNode>;

    const { container, queryByTitle, getByText } = render(
      <EntityNode {...nodeProps} />,
    );

    // System badge, lock indicator, and fixed-schema warning banner are shown
    expect(getByText("auth")).toBeDefined();
    expect(
      getByText(
        "Fixed BetterAuth schema — do not alter columns or indexes or execution will fail.",
      ),
    ).toBeDefined();
    expect(
      queryByTitle("Auth schema is fixed by BetterAuth (Read-only)"),
    ).not.toBeNull();

    // Node delete, Add Column, Delete Column, Delete Index buttons are hidden
    expect(queryByTitle("Delete Node")).toBeNull();
    expect(queryByTitle("Add Column")).toBeNull();
    expect(queryByTitle("Delete Column")).toBeNull();
    expect(queryByTitle("Delete Index")).toBeNull();

    // Clicking table name does NOT open inline title input
    fireEvent.click(getByText("user"));
    expect(container.querySelector("input")).toBeNull();

    // Clicking column name does NOT open inline column editor
    fireEvent.click(getByText("email"));
    expect(container.querySelector("input")).toBeNull();

    // Clicking index name does NOT open inline index editor
    fireEvent.click(getByText("idx_user_email"));
    expect(container.querySelector("input")).toBeNull();

    expect(updateNodeSpy).not.toHaveBeenCalled();
  });

  it("locks canonical LangGraph checkpointer entity read-only with fixed-schema warning", () => {
    const checkpointEntity: BackendNode = {
      id: "entity-checkpoints-1",
      type: "entity",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "checkpoints",
        tableName: "checkpoints",
        dbType: "relational",
        columns: [
          { name: "thread_id", type: "TEXT", isPrimaryKey: true, isNotNull: true },
          { name: "checkpoint", type: "JSON", isNotNull: true },
        ],
        indexes: [{ name: "idx_checkpoints_thread_id", columns: "thread_id" }],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [checkpointEntity],
      edges: [],
    });

    const nodeProps = {
      id: checkpointEntity.id,
      type: "entity",
      data: checkpointEntity.data,
      selected: false,
      isConnectable: true,
      zIndex: 1,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      dragging: false,
      deletable: true,
      selectable: true,
      draggable: true,
    } as unknown as NodeProps<BackendNode>;

    const { container, queryByTitle, getByText } = render(
      <EntityNode {...nodeProps} />,
    );

    expect(getByText("langgraph")).toBeDefined();
    expect(
      getByText(
        "Fixed LangGraph checkpointer schema — do not alter columns or indexes or execution will fail.",
      ),
    ).toBeDefined();
    expect(
      queryByTitle("Checkpointer schema is fixed by LangGraph (Read-only)"),
    ).not.toBeNull();
    expect(queryByTitle("Delete Node")).toBeNull();
    expect(queryByTitle("Add Column")).toBeNull();

    fireEvent.click(getByText("checkpoints"));
    expect(container.querySelector("input")).toBeNull();
  });
});
