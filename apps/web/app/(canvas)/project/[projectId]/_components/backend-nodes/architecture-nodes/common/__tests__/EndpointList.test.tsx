import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { EndpointRow } from "../EndpointList";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendEdge, BackendNode, Endpoint } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({
    id,
    className,
    title,
  }: {
    id?: string;
    className?: string;
    title?: string;
  }) => (
    <div
      data-testid={id ? `handle-${id}` : "handle"}
      data-handle-id={id}
      className={className}
      title={title}
    />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
  useUpdateNodeInternals: () => vi.fn(),
}));

describe("EndpointRow WebSocket left handle visibility", () => {
  const serviceNode: BackendNode = {
    id: "svc-1",
    type: "service",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "Chat Service" },
  };

  const baseEndpoint: Endpoint = {
    id: "ep-chat",
    name: "/api/chat",
    type: "POST",
    pipelineSteps: [],
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [serviceNode],
      edges: [],
      endpoints: [{ ...baseEndpoint, nodeId: serviceNode.id }],
      events: [],
    });
  });

  function renderRow(endpoint: Endpoint = baseEndpoint) {
    return render(
      <EndpointRow
        nodeId={serviceNode.id}
        item={endpoint}
        isEditing={false}
        setEditingId={vi.fn()}
        setEditingName={vi.fn()}
        setEditingType={vi.fn()}
        handleUpdate={vi.fn()}
        handleDelete={vi.fn()}
        handleUpdateItem={vi.fn()}
        editingName=""
        editingType="POST"
      />,
    );
  }

  it("does not render the cyan endpoint-left-out handle when no socket step or left-out edge exists", () => {
    renderRow();

    expect(screen.getByTestId("handle-endpoint-in-ep-chat")).toBeTruthy();
    expect(screen.getByTestId("handle-endpoint-out-ep-chat")).toBeTruthy();
    expect(screen.queryByTestId("handle-endpoint-left-out-ep-chat")).toBeNull();
  });

  it("renders the cyan ws-out handle when a websocket_emit step is configured, without duplicating endpoint-left-out", () => {
    const endpointWithSocket: Endpoint = {
      ...baseEndpoint,
      pipelineSteps: [
        {
          id: "step-ws-1",
          name: "Emit message",
          type: "websocket_emit",
          enabled: true,
          clientDeliveryEventName: "chat.message",
        },
      ],
    };

    renderRow(endpointWithSocket);

    expect(screen.getByTestId("handle-ws-out-step-ws-1")).toBeTruthy();
    expect(screen.queryByTestId("handle-endpoint-left-out-ep-chat")).toBeNull();
  });

  it("renders endpoint-left-out when an existing edge connects from endpoint-left-out-<endpointId>", () => {
    const leftOutEdge: BackendEdge = {
      id: "edge-ws-left",
      type: "connection",
      fractionalIndex: "a0",
      source: serviceNode.id,
      sourceHandle: "endpoint-left-out-ep-chat",
      target: "ws-1",
      targetHandle: "ws-emit-in-em-1",
    };

    useBackendCanvasStore.setState({ edges: [leftOutEdge] });

    renderRow();

    expect(screen.getByTestId("handle-endpoint-left-out-ep-chat")).toBeTruthy();
  });
});
