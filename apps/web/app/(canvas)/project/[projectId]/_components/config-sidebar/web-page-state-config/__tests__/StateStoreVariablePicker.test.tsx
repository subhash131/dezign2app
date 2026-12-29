import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { StateStoreVariablePicker } from "../StateStoreVariablePicker";

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <div data-testid="select-root" data-value={value}>
      <select
        data-testid="select-native"
        value={value}
        onChange={(e) => onValueChange?.(e.target.value)}
      >
        {children}
      </select>
    </div>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectGroup: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  SelectLabel: ({ children }: { children?: React.ReactNode }) => (
    <optgroup label={String(children)} />
  ),
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <option value={value}>{children}</option>
  ),
}));

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

describe("StateStoreVariablePicker", () => {
  it("lists both State Stores and Hook sources (section/zone/app) and exposes hook tokens", () => {
    const onChange = vi.fn();

    const { getByText, getAllByTestId } = render(
      <StateStoreVariablePicker
        label="Value"
        propName="value"
        mode="inline"
        valueBinding=""
        stateStores={[
          {
            id: "store-1",
            name: "AuthStore",
            scope: "global",
            fields: [{ id: "f-1", name: "userName", type: "string" }],
          },
          {
            id: "local:section:sec-1",
            name: "Main Hooks",
            scope: "section",
            sourceKind: "hook",
            fields: [{ id: "lh-1", name: "searchQuery", type: "string" }],
          },
          {
            id: "hook-app",
            name: "App Hooks",
            scope: "app",
            sourceKind: "hook",
            fields: [{ id: "h-1", name: "theme", type: "string" }],
          },
        ]}
        onChange={onChange}
      />,
    );

    // Map ${} popover includes store and hook tokens
    expect(getByText("+ Insert ${userName}")).toBeTruthy();
    expect(getByText("+ Insert ${searchQuery}")).toBeTruthy();
    expect(getByText("+ Insert ${theme}")).toBeTruthy();

    // Selecting a section-local hook source emits its first hook variable
    const [sourceSelect] = getAllByTestId("select-native");
    fireEvent.change(sourceSelect!, { target: { value: "store:local:section:sec-1" } });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        valueBinding: "searchQuery",
        storeName: "Main Hooks",
        storeId: "local:section:sec-1",
        mode: "store_var",
        varType: "string",
        suggestedSetterName: "setSearchQuery",
      }),
    );

    // Clicking the hook token in Map ${} inserts ${searchQuery}
    fireEvent.click(getByText("+ Insert ${searchQuery}"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        valueBinding: "${searchQuery}",
        mode: "inline",
      }),
    );
  });
});
