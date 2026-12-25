import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { HookItemEditor } from "../HookConfig";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, HookItem } from "@workspace/canvas/types";

vi.mock("../TypeCombobox", () => ({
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
      <option value="boolean">boolean</option>
      <option value="Account">Account</option>
    </select>
  ),
}));

describe("HookItemEditor initial-value type validation", () => {
  const typesNode: BackendNode = {
    id: "types-1",
    type: "types",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Types",
      types: [
        {
          id: "t-account",
          name: "Account",
          kind: "interface",
          fields: [
            { id: "f1", name: "id", type: "string", required: true },
            { id: "f2", name: "balance", type: "number", required: true },
          ],
        },
      ],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({ nodes: [typesNode], edges: [], endpoints: [] });
  });

  it("shows error when useState<Account[]> has empty initialValue", () => {
    const hook: HookItem = {
      id: "h-1",
      name: "test",
      setterName: "setTest",
      hookType: "useState",
      valueType: "Account[]",
      initialValue: "",
    };

    const { getByRole, getByText } = render(
      <HookItemEditor hook={hook} editorScope="section" onChange={vi.fn()} />,
    );

    const alert = getByRole("alert");
    expect(alert.textContent).toContain("Initial value is required for type Account[]");
    expect(getByText(/const \[test, setTest\] = useState<Account\[\]>\(\);/)).toBeTruthy();
  });

  it("shows error for mismatched null/element/object values and clears error when valid", () => {
    const invalidCases: Array<{ valueType: string; initialValue: string }> = [
      { valueType: "Account[]", initialValue: "null" },
      { valueType: "Account[]", initialValue: "[123]" },
      { valueType: "number", initialValue: "abc" },
      { valueType: "boolean", initialValue: "yes" },
      { valueType: "Account", initialValue: "{}" },
    ];

    for (const tc of invalidCases) {
      const { getByRole, unmount } = render(
        <HookItemEditor
          hook={{
            id: "h-test",
            name: "val",
            hookType: "useState",
            valueType: tc.valueType,
            initialValue: tc.initialValue,
          }}
          editorScope="page"
          onChange={vi.fn()}
        />,
      );
      expect(getByRole("alert")).toBeTruthy();
      unmount();
    }

    const { queryByRole } = render(
      <HookItemEditor
        hook={{
          id: "h-ok",
          name: "accounts",
          hookType: "useState",
          valueType: "Account[]",
          initialValue: "[]",
        }}
        editorScope="page"
        onChange={vi.fn()}
      />,
    );
    expect(queryByRole("alert")).toBeNull();
  });

  it("preserves custom initialValue on type change so mismatch error surfaces", () => {
    const onChange = vi.fn();
    const { getByTestId } = render(
      <HookItemEditor
        hook={{
          id: "h-switch",
          name: "count",
          hookType: "useState",
          valueType: "string",
          initialValue: '"hello"',
        }}
        editorScope="section"
        onChange={onChange}
      />,
    );

    fireEvent.change(getByTestId("type-combobox"), { target: { value: "number" } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        valueType: "number",
        initialValue: '"hello"',
      }),
    );
  });
});
