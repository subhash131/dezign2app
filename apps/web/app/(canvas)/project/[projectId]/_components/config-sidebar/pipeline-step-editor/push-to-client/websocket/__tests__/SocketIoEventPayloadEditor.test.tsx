import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AvailableSource, StepBinding } from "../../../types";
import {
  SocketIoEventPayloadEditor,
  inferPayloadTypeLabel,
} from "../SocketIoEventPayloadEditor";

vi.mock("../../../BindingSourceEditor", () => ({
  BindingSourceEditor: ({ binding }: { binding: StepBinding }) => (
    <div data-testid="binding-source-editor" data-kind={binding.source.kind} />
  ),
}));

const sampleSources: AvailableSource[] = [
  {
    id: "step:input",
    kind: "step_output",
    stepId: "input",
    variableName: "input",
    rootVariableName: "input",
    label: "Input Fields",
    paths: [
      { path: "userId", type: "string", label: "userId" },
      { path: "count", type: "number", label: "count" },
      { path: "active", type: "boolean", label: "active" },
    ],
  },
  {
    id: "inline",
    kind: "inline",
    label: "Inline Value",
    paths: [],
  },
];

describe("SocketIoEventPayloadEditor", () => {
  it("infers payload type from mapped source and inline literals instead of fixed any", () => {
    expect(inferPayloadTypeLabel([], sampleSources)).toBe("any");

    expect(
      inferPayloadTypeLabel(
        [
          {
            argName: "payload",
            source: { kind: "step_output", stepId: "input", field: "count" },
          },
        ],
        sampleSources,
      ),
    ).toBe("number");

    expect(
      inferPayloadTypeLabel(
        [
          {
            argName: "payload",
            source: { kind: "step_output", stepId: "input", field: "" },
          },
        ],
        sampleSources,
      ),
    ).toBe("object");

    expect(
      inferPayloadTypeLabel(
        [{ argName: "payload", source: { kind: "inline", value: "42" } }],
        sampleSources,
      ),
    ).toBe("number");

    expect(
      inferPayloadTypeLabel(
        [{ argName: "payload", source: { kind: "inline", value: '{"ok":true}' } }],
        sampleSources,
      ),
    ).toBe("object");

    expect(
      inferPayloadTypeLabel(
        [{ argName: "payload", source: { kind: "inline", value: "hello" } }],
        sampleSources,
      ),
    ).toBe("string");
  });

  it("displays inferred type label on the payload row", () => {
    render(
      <SocketIoEventPayloadEditor
        bindings={[
          {
            argName: "payload",
            source: { kind: "step_output", stepId: "input", field: "count" },
          },
        ]}
        availableSources={sampleSources}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText("payload")).toBeDefined();
    expect(screen.getByText("number")).toBeDefined();
    expect(screen.queryByText("any")).toBeNull();
  });

  it("replaces empty placeholder when clicking + Field and supports adding multiple fields", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <SocketIoEventPayloadEditor
        bindings={[
          {
            argName: "payload",
            source: { kind: "inline", value: "" },
          },
        ]}
        availableSources={sampleSources}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByTitle("Map an individual field into this payload object"));
    expect(onChange).toHaveBeenCalledWith([
      {
        argName: "",
        source: { kind: "step_output", stepId: "input", field: "" },
      },
    ]);

    const firstFieldBindings: StepBinding[] = [
      {
        argName: "field1",
        source: { kind: "step_output", stepId: "input", field: "userId" },
      },
    ];
    rerender(
      <SocketIoEventPayloadEditor
        bindings={firstFieldBindings}
        availableSources={sampleSources}
        onChange={onChange}
      />,
    );

    expect(screen.getByText("Payload (1 field)")).toBeDefined();
    fireEvent.click(screen.getByTitle("Map an individual field into this payload object"));
    expect(onChange).toHaveBeenLastCalledWith([
      ...firstFieldBindings,
      {
        argName: "",
        source: { kind: "step_output", stepId: "input", field: "" },
      },
    ]);
  });
});
