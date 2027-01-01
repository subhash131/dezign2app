// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReducerInputFieldsSection } from "../ReducerInputFieldsSection";

vi.mock("@/app/(canvas)/project/[projectId]/_components/config-sidebar/TypeCombobox", () => ({
  TypeCombobox: ({
    value,
    onValueChange,
  }: {
    value: string;
    onValueChange: (val: string) => void;
  }) => (
    <select
      aria-label={`type-${value}`}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      <option value="any">any</option>
      <option value="string">string</option>
      <option value="number">number</option>
      <option value="boolean">boolean</option>
      <option value="object">object</option>
      <option value="enum">enum</option>
    </select>
  ),
}));

describe("ReducerInputFieldsSection", () => {
  it("shows action and an open payload object section where users freely add fields without a forced variable-type value row", () => {
    const onChange = vi.fn();
    render(
      <ReducerInputFieldsSection
        variableType="number"
        actions={["set", "increment", "reset"]}
        onActionsChange={vi.fn()}
        fields={[]}
        onChange={onChange}
      />,
    );

    expect(screen.getByText(/payload: \{ \.\.\. \}/)).toBeDefined();

    fireEvent.click(screen.getByText("Next / Action Input Schema"));

    const actionInput = screen.getByDisplayValue("action") as HTMLInputElement;
    expect(actionInput.disabled).toBe(true);
    expect(screen.getByText("payload")).toBeDefined();
    expect(screen.getByText("next.payload.*")).toBeDefined();
    expect(screen.queryByDisplayValue("value")).toBeNull();

    fireEvent.click(screen.getByText("Add Field"));
    expect(onChange).toHaveBeenCalledWith([
      { name: "field_1", type: "string", required: true },
    ]);
  });

  it("renders user-defined payload fields with any type and summarizes them in the header", () => {
    const onChange = vi.fn();
    render(
      <ReducerInputFieldsSection
        variableType="number"
        actions={["parse", "reset"]}
        onActionsChange={vi.fn()}
        fields={[
          { name: "text", type: "string", required: true },
          { name: "radix", type: "number", required: false },
        ]}
        onChange={onChange}
      />,
    );

    expect(screen.getByText(/payload: \{ text, radix \}/)).toBeDefined();
    expect(screen.getByDisplayValue("text")).toBeDefined();
    expect(screen.getByDisplayValue("radix")).toBeDefined();

    fireEvent.click(screen.getByText("Add Field"));
    expect(onChange).toHaveBeenCalledWith([
      { name: "text", type: "string", required: true },
      { name: "radix", type: "number", required: false },
      { name: "field_3", type: "string", required: true },
    ]);
  });
});
