import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@workspace/ui/components/combobox", () => ({
  Combobox: ({ children }: any) => <div>{children}</div>,
  ComboboxInput: ({ placeholder, disabled }: any) => (
    <input disabled={disabled} placeholder={placeholder} readOnly value="" />
  ),
  ComboboxContent: ({ children }: any) => <div>{children}</div>,
  ComboboxEmpty: () => null,
  ComboboxList: () => null,
  ComboboxGroup: ({ children }: any) => <div>{children}</div>,
  ComboboxLabel: ({ children }: any) => <div>{children}</div>,
  ComboboxCollection: () => null,
  ComboboxItem: ({ children }: any) => <button type="button">{children}</button>,
}));

import { ReactFlowProvider } from "@xyflow/react";
import type { BackendNode } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ServiceWebSocketList } from "../ServiceWebSocketList";
import { ServiceWebSocketConfig } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/ServiceWebSocketConfig";
import { RealtimeConnectionList } from "../../gateway/web-page/RealtimeConnectionList";

describe("ServiceNode dedicated WebSocket Listeners section and config", () => {
  const orderService: BackendNode = {
    id: "svc-orders",
    type: "service",
    fractionalIndex: "a0",
    position: { x: 0, y: 0 },
    data: {
      label: "Order Service",
      port: "4001",
    },
  };

  const billingService: BackendNode = {
    id: "svc-billing",
    type: "service",
    fractionalIndex: "a1",
    position: { x: 400, y: 0 },
    data: {
      label: "Billing Service",
      port: "4002",
      webSocketListeners: [
        {
          id: "wsl-manual-1",
          name: "invoice.sync",
          engine: "socket.io",
          listenerMode: "on",
          sourceServiceNodeId: "svc-orders",
          rooms: ["billing-room"],
          authBindings: { token: "process.env.WS_TOKEN" },
          payloadSchema: {
            id: "schema-1",
            fields: [
              { id: "f1", name: "invoiceId", type: "string", required: true },
              { id: "f2", name: "amount", type: "number", required: true },
            ],
          },
          pipelineSteps: [
            {
              id: "step-var-1",
              name: "syncInvoice",
              type: "variable",
              enabled: true,
              outputVariable: "syncResult",
              inputBindings: [],
            },
          ],
        },
      ],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [orderService, billingService],
      edges: [],
      endpoints: [
        {
          id: "ep-order-create",
          nodeId: "svc-orders",
          name: "/orders",
          type: "POST",
          pipelineSteps: [
            {
              id: "step-ws-push",
              name: "notifyBilling",
              type: "push_to_client",
              enabled: true,
              clientDeliveryProtocol: "WEBSOCKET",
              clientDeliveryTargetType: "server",
              clientDeliveryTargetServerId: "svc-billing",
              clientDeliveryEventName: "order.created",
              clientDeliveryRoom: "orders-stream",
              inputBindings: [],
            },
          ],
        },
      ],
      events: [],
      activeConfigItem: null,
    });
  });

  it("renders dedicated WebSocket Listeners section on ServiceNode with derived upstream push and manual listener", () => {
    render(
      <ReactFlowProvider>
        <ServiceWebSocketList
          nodeId="svc-billing"
          listeners={billingService.data?.webSocketListeners}
          data={billingService.data!}
          updateNode={vi.fn()}
        />
      </ReactFlowProvider>,
    );

    expect(screen.getByText("WebSocket Listeners")).toBeInTheDocument();
    expect(screen.queryByText("Real-Time Connections")).not.toBeInTheDocument();
    expect(screen.queryByText("WebSocket & Real-Time")).not.toBeInTheDocument();

    // Derived incoming WebSocket event from Order Service
    expect(screen.getByText("order.created")).toBeInTheDocument();
    expect(screen.getByText("@orders-stream")).toBeInTheDocument();

    // Manual WebSocket listener on Billing Service
    expect(screen.getByText("invoice.sync")).toBeInTheDocument();
    expect(screen.getByText("@billing-room")).toBeInTheDocument();
    expect(screen.getByText("1 step")).toBeInTheDocument();
  });

  it("adds a new server WebSocket listener and opens ServiceWebSocketConfig on save", () => {
    const updateNode = vi.fn();
    render(
      <ReactFlowProvider>
        <ServiceWebSocketList
          nodeId="svc-billing"
          listeners={billingService.data?.webSocketListeners}
          data={billingService.data!}
          updateNode={updateNode}
        />
      </ReactFlowProvider>,
    );

    fireEvent.click(screen.getByTitle("Add Server WebSocket Event Listener"));
    expect(updateNode).toHaveBeenCalledTimes(1);
    const createdCall = updateNode.mock.calls[0]!;
    expect(createdCall[0]).toBe("svc-billing");
    expect(createdCall[1].data.webSocketListeners).toHaveLength(2);
    expect(createdCall[1].data.webSocketListeners[1].id).toMatch(/^wsl-/);
  });

  it("renders server-specific listener configuration and backend PipelineStepEditor in ServiceWebSocketConfig", () => {
    render(
      <ServiceWebSocketConfig
        id="wsl-manual-1"
        nodeId="svc-billing"
      />,
    );

    expect(screen.getByText(/Server WebSocket Listener on/i)).toBeInTheDocument();
    expect(screen.getByText("Upstream Connection & Listener")).toBeInTheDocument();
    expect(screen.getByText("Handshake Auth, Reconnect & Ack")).toBeInTheDocument();
    expect(screen.getByText("Received Payload Schema")).toBeInTheDocument();
    expect(screen.getByText("Server Pipeline Steps")).toBeInTheDocument();

    // Should NOT render WebPage client concepts like Zustand store bindings or WebRTC mic/camera
    expect(screen.queryByText("Store Action Binding")).not.toBeInTheDocument();
    expect(screen.queryByText("WebRTC Media Capabilities")).not.toBeInTheDocument();
  });

  it("renders derived upstream push in ServiceWebSocketConfig with Edit Emitter Step link", () => {
    render(
      <ServiceWebSocketConfig
        id="step-ws-push"
        nodeId="svc-billing"
      />,
    );

    expect(screen.getByText("Upstream Server Push Listener")).toBeInTheDocument();
    expect(screen.getByText("Edit Emitter Step")).toBeInTheDocument();
    expect(screen.getByText("ws://localhost:4001/ws")).toBeInTheDocument();
    expect(screen.getByText("Server Pipeline Steps")).toBeInTheDocument();
  });

  it("keeps RealtimeConnectionList strictly for WebPageNode", () => {
    const webPage: BackendNode = {
      id: "wp-1",
      type: "webPage",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: { label: "Dashboard", realtimeConnections: [] },
    };
    render(
      <ReactFlowProvider>
        <RealtimeConnectionList
          nodeId="wp-1"
          connections={[]}
          updateNode={vi.fn()}
          data={webPage.data!}
        />
      </ReactFlowProvider>,
    );

    expect(screen.getByText("Real-Time Connections")).toBeInTheDocument();
  });
});
