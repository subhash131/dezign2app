import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PushToClientStepSection } from "../PushToClientStepSection";
import { AvailableSource, PipelineStepDraft } from "../types";

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: Object.assign(
    (selector: (s: { nodes: unknown[]; edges: unknown[] }) => unknown) =>
      selector({ nodes: [], edges: [] }),
    {
      getState: () => ({
        nodes: [],
        edges: [],
        updateNode: vi.fn(),
        addEdge: vi.fn(),
        removeEdge: vi.fn(),
      }),
    },
  ),
}));

vi.mock("@/lib/stores/backendCanvas/packageTypesSync", () => ({
  ensureWsPackageInService: vi.fn(),
}));

vi.mock("../BindingSourceEditor", () => ({
  BindingSourceEditor: ({
    binding,
    availableSources,
    placeholder,
    onChange,
  }: {
    binding: { argName: string; source: { kind: string; field?: string; value?: unknown } };
    availableSources: AvailableSource[];
    placeholder?: string;
    onChange: (updated: { argName: string; source: { kind: string; field?: string; value?: unknown; stepId?: string } }) => void;
  }) => (
    <div
      data-testid={`binding-editor-${binding.argName}`}
      data-source-kind={binding.source.kind}
      data-source-field={binding.source.field ?? ""}
      data-source-value={String(binding.source.value ?? "")}
      data-sources-count={availableSources.length}
      data-placeholder={placeholder}
    >
      <button
        type="button"
        data-testid={`select-body-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "req_body", field: `${binding.argName}Field` },
          })
        }
      >
        Select Body
      </button>
      <button
        type="button"
        data-testid={`select-step-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "step_output", stepId: "step-1", field: "channel" },
          })
        }
      >
        Select Step
      </button>
      <button
        type="button"
        data-testid={`select-inline-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "inline", value: "Chat Message" },
          })
        }
      >
        Select Inline
      </button>
      <button
        type="button"
        data-testid={`select-template-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "inline", value: "room:${body.userId}" },
          })
        }
      >
        Select Template
      </button>
    </div>
  ),
}));

const availableSources: AvailableSource[] = [
  { id: "inline", kind: "inline", label: "Inline Value", paths: [] },
  {
    id: "req_body",
    kind: "req_body",
    label: "Request Body",
    rootVariableName: "body",
    paths: [{ path: "eventName", type: "string" }, { path: "userId", type: "string" }],
  },
  {
    id: "step:step-1",
    kind: "step_output",
    stepId: "step-1",
    variableName: "dbResult1",
    label: "Step 1 (dbResult1)",
    paths: [{ path: "channel", type: "string" }],
  },
];

describe("PushToClientStepSection WebSocket event & room mapping", () => {
  it("renders BindingSourceEditor with all availableSources for WebSocket event and room", () => {
    const step: PipelineStepDraft = {
      id: "step-ws",
      name: "pushWs",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "body.eventName",
      clientDeliveryRoom: "dbResult1.channel",
    };

    render(
      <PushToClientStepSection
        step={step}
        allNodes={[]}
        allEdges={[]}
        availableSources={availableSources}
        onChange={vi.fn()}
      />,
    );

    const eventEditor = screen.getByTestId("binding-editor-event");
    expect(eventEditor.getAttribute("data-sources-count")).toBe("3");
    expect(eventEditor.getAttribute("data-source-kind")).toBe("req_body");
    expect(eventEditor.getAttribute("data-source-field")).toBe("eventName");

    const roomEditor = screen.getByTestId("binding-editor-room");
    expect(roomEditor.getAttribute("data-sources-count")).toBe("3");
    expect(roomEditor.getAttribute("data-source-kind")).toBe("step_output");
    expect(roomEditor.getAttribute("data-source-field")).toBe("channel");
  });

  it("treats static event names and template rooms as inline sources and updates step on change", () => {
    const onChange = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws",
      name: "pushWs",
      type: "push_to_client",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "chat.message",
      clientDeliveryRoom: "room:lobby",
    };

    render(
      <PushToClientStepSection
        step={step}
        allNodes={[]}
        allEdges={[]}
        availableSources={availableSources}
        onChange={onChange}
      />,
    );

    const eventEditor = screen.getByTestId("binding-editor-event");
    expect(eventEditor.getAttribute("data-source-kind")).toBe("inline");
    expect(eventEditor.getAttribute("data-source-value")).toBe("chat.message");

    const roomEditor = screen.getByTestId("binding-editor-room");
    expect(roomEditor.getAttribute("data-source-kind")).toBe("inline");
    expect(roomEditor.getAttribute("data-source-value")).toBe("room:lobby");

    fireEvent.click(screen.getByTestId("select-body-event"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryEventName: "body.eventField" }),
    );

    fireEvent.click(screen.getByTestId("select-inline-event"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryEventName: "chat.message" }),
    );

    fireEvent.click(screen.getByTestId("select-step-room"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryRoom: "dbResult1.channel" }),
    );

    fireEvent.click(screen.getByTestId("select-template-room"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryRoom: "room:${body.userId}" }),
    );
  });
});
