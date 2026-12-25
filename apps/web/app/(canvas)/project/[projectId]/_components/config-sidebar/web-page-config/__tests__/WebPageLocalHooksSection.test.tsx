import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { WebPageLocalHooksSection } from "../WebPageLocalHooksSection";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode } from "@workspace/canvas/types";

vi.mock("../../TypeCombobox", () => ({
  TypeCombobox: ({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (val: string) => void;
  }) => (
    <select
      data-testid="type-combobox"
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="string">string</option>
      <option value="number">number</option>
    </select>
  ),
}));

describe("WebPageLocalHooksSection", () => {
  const initialPageNode: BackendNode = {
    id: "page-1",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "/signup",
      localHooks: [
        {
          id: "ph-name",
          name: "name",
          setterName: "setName",
          hookType: "useState",
          valueType: "string",
          initialValue: "",
        },
        {
          id: "ph-email",
          name: "email",
          setterName: "setEmail",
          hookType: "useState",
          valueType: "string",
          initialValue: '""',
        },
      ],
    },
  } as BackendNode;

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [initialPageNode],
      edges: [],
      endpoints: [],
      activeConfigItem: {
        type: "webPage",
        id: "page-1",
        nodeId: "page-1",
        selectedHookId: "ph-name",
      },
    });
  });

  it("auto-expands selectedHookId and preserves user hook selection while typing initial value", () => {
    const Wrapper: React.FC = () => {
      const node = useBackendCanvasStore((s) =>
        s.nodes.find((n) => n.id === "page-1"),
      );
      if (!node) return null;
      return <WebPageLocalHooksSection pageNode={node} />;
    };

    const { getByText, getByPlaceholderText, queryByDisplayValue } = render(
      <Wrapper />,
    );

    // Auto-expanded from activeConfigItem.selectedHookId
    expect(queryByDisplayValue("setName")).toBeTruthy();

    // Switch to another page hook and type into its Initial Value field
    fireEvent.click(getByText("email"));
    expect(queryByDisplayValue("setEmail")).toBeTruthy();
    expect(queryByDisplayValue("setName")).toBeNull();

    const initInput = getByPlaceholderText('""') as HTMLInputElement;
    fireEvent.change(initInput, { target: { value: '"user@example.com"' } });

    expect(queryByDisplayValue("setEmail")).toBeTruthy();
    expect(queryByDisplayValue("setName")).toBeNull();
  });
});
