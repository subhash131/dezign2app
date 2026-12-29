import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@workspace/ui/components/combobox", () => ({
  Combobox: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxInput: ({
    placeholder,
    disabled,
  }: {
    placeholder?: string;
    disabled?: boolean;
  }) => <input disabled={disabled} placeholder={placeholder} readOnly value="" />,
  ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxEmpty: () => null,
  ComboboxList: () => null,
  ComboboxGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxCollection: () => null,
  ComboboxItem: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
}));

import { ReactFlowProvider } from "@xyflow/react";
import type { BackendNode } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { ServiceWebSocketList } from "../ServiceWebSocketList";
import { syncServiceWsListenerEdge } from "../serviceWebSocketUtils";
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
              type: "websocket_emit",
              enabled: true,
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

  it("adds a new server WebSocket listener and immediately opens ServiceWebSocketConfig", () => {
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

    fireEvent.click(screen.getByTitle("Import WebSocket Listener"));
    expect(updateNode).toHaveBeenCalledTimes(1);
    const createdCall = updateNode.mock.calls[0]!;
    expect(createdCall[0]).toBe("svc-billing");
    expect(createdCall[1].data.webSocketListeners).toHaveLength(2);
    expect(createdCall[1].data.webSocketListeners[1].id).toMatch(/^wsl-/);
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "serviceWebSocket",
      id: createdCall[1].data.webSocketListeners[1].id,
      nodeId: "svc-billing",
    });
  });

  it("renders simplistic import-only UI in ServiceWebSocketConfig without duplicated logic fields", () => {
    const attachedWsNode: BackendNode = {
      id: "ws-hub-1",
      type: "websocket",
      fractionalIndex: "a2",
      position: { x: 200, y: 200 },
      data: {
        label: "RealtimeHub",
        engine: "socket.io",
        attachMode: "attach",
        hostServiceNodeId: "svc-billing",
        listeners: [
          {
            id: "ws-srv-1",
            name: "typing.start",
            eventName: "typing.start",
            listenerMode: "on",
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [orderService, billingService, attachedWsNode],
    });

    render(
      <ServiceWebSocketConfig
        id="wsl-manual-1"
        nodeId="svc-billing"
      />,
    );

    expect(screen.getByText(/Imported WebSocket Listener on/i)).toBeInTheDocument();
    expect(screen.getByText("Import Predefined Listener")).toBeInTheDocument();
    expect(screen.getByText("WebSocket Node")).toBeInTheDocument();
    expect(screen.getByText("Predefined Server Listener")).toBeInTheDocument();

    // Duplicated logic fields should NOT be rendered — all logic lives on WebSocketNode
    expect(screen.queryByText("Upstream Server (Canvas)")).not.toBeInTheDocument();
    expect(screen.queryByText("Handshake Auth, Reconnect & Ack")).not.toBeInTheDocument();
    expect(screen.queryByText("Received Payload Schema")).not.toBeInTheDocument();
    expect(screen.queryByText("Server Pipeline Steps")).not.toBeInTheDocument();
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
    expect(screen.queryByText("Server Pipeline Steps")).not.toBeInTheDocument();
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

  it("maps attached WebSocketNode server listeners onto host ServiceNode ServiceWebSocketList", () => {
    const attachedWsNode: BackendNode = {
      id: "ws-hub-1",
      type: "websocket",
      fractionalIndex: "a2",
      position: { x: 200, y: 200 },
      data: {
        label: "RealtimeHub",
        engine: "socket.io",
        attachMode: "attach",
        hostServiceNodeId: "svc-billing",
        listeners: [
          {
            id: "ws-srv-1",
            name: "typing.start",
            eventName: "typing.start",
            listenerMode: "on",
            rooms: ["chat-room"],
          },
        ],
      },
    };

    const standaloneWsNode: BackendNode = {
      id: "ws-standalone",
      type: "websocket",
      fractionalIndex: "a3",
      position: { x: 300, y: 300 },
      data: {
        label: "StandaloneHub",
        engine: "socket.io",
        attachMode: "standalone",
        hostServiceNodeId: "svc-billing",
        listeners: [
          {
            id: "ws-srv-ignored",
            name: "ignored.event",
            listenerMode: "on",
          },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [orderService, billingService, attachedWsNode, standaloneWsNode],
    });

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

    expect(screen.getByText("typing.start")).toBeInTheDocument();
    expect(screen.getByText("@chat-room")).toBeInTheDocument();
    expect(screen.getByText("← RealtimeHub")).toBeInTheDocument();
    expect(screen.queryByText("ignored.event")).not.toBeInTheDocument();

    const edges = useBackendCanvasStore.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      source: "ws-hub-1",
      target: "svc-billing",
      sourceHandle: "ws-listen-out-ws-srv-1",
      targetHandle: "ws-listen-in-wsl-ws-hub-1-ws-srv-1",
      type: "connection",
    });
  });

  it("syncs and replaces canvas edges when importing or clearing a WebSocketNode listener", () => {
    const wsNode: BackendNode = {
      id: "ws-hub-1",
      type: "websocket",
      fractionalIndex: "a2",
      position: { x: 200, y: 200 },
      data: {
        label: "RealtimeHub",
        engine: "socket.io",
        listeners: [
          { id: "ws-srv-1", name: "typing.start", listenerMode: "on" },
          { id: "ws-srv-2", name: "typing.stop", listenerMode: "on" },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [orderService, billingService, wsNode],
      edges: [],
    });

    syncServiceWsListenerEdge({
      serviceNodeId: "svc-billing",
      serviceListenerId: "wsl-manual-1",
      websocketNodeId: "ws-hub-1",
      websocketListenerId: "ws-srv-1",
    });

    expect(useBackendCanvasStore.getState().edges).toHaveLength(1);
    expect(useBackendCanvasStore.getState().edges[0]).toMatchObject({
      source: "ws-hub-1",
      target: "svc-billing",
      sourceHandle: "ws-listen-out-ws-srv-1",
      targetHandle: "ws-listen-in-wsl-manual-1",
      type: "connection",
    });

    // Switching to ws-srv-2 replaces the stale edge
    syncServiceWsListenerEdge({
      serviceNodeId: "svc-billing",
      serviceListenerId: "wsl-manual-1",
      websocketNodeId: "ws-hub-1",
      websocketListenerId: "ws-srv-2",
    });

    expect(useBackendCanvasStore.getState().edges).toHaveLength(1);
    expect(useBackendCanvasStore.getState().edges[0]).toMatchObject({
      source: "ws-hub-1",
      target: "svc-billing",
      sourceHandle: "ws-listen-out-ws-srv-2",
      targetHandle: "ws-listen-in-wsl-manual-1",
    });

    // Clearing the link removes the edge
    syncServiceWsListenerEdge({
      serviceNodeId: "svc-billing",
      serviceListenerId: "wsl-manual-1",
    });

    expect(useBackendCanvasStore.getState().edges).toHaveLength(0);
  });

  it("renders mapped WebSocketNode server listener summary in ServiceWebSocketConfig with Edit on WebSocket Node link", () => {
    const attachedWsNode: BackendNode = {
      id: "ws-hub-1",
      type: "websocket",
      fractionalIndex: "a2",
      position: { x: 200, y: 200 },
      data: {
        label: "RealtimeHub",
        engine: "socket.io",
        attachMode: "attach",
        hostServiceNodeId: "svc-billing",
        listeners: [
          {
            id: "ws-srv-1",
            name: "typing.start",
            eventName: "typing.start",
            listenerMode: "on",
            rooms: ["chat-room"],
            pipelineSteps: [
              {
                id: "ws-step-1",
                name: "demo",
                type: "websocket_emit",
                enabled: true,
                inputBindings: [],
              },
            ],
          },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [orderService, billingService, attachedWsNode],
    });

    render(
      <ServiceWebSocketConfig
        id="wsl-ws-hub-1-ws-srv-1"
        nodeId="svc-billing"
      />,
    );

    expect(screen.getByText("Linked to RealtimeHub")).toBeInTheDocument();
    expect(screen.getByText("Edit on WebSocket Node")).toBeInTheDocument();
    expect(screen.getByText("@chat-room")).toBeInTheDocument();
    expect(screen.getByText("1 step")).toBeInTheDocument();
    expect(screen.queryByText("Server Pipeline Steps")).not.toBeInTheDocument();

    // Clicking Edit on WebSocket Node navigates directly to the WebSocketNode listener config
    fireEvent.click(screen.getByText("Edit on WebSocket Node"));
    expect(useBackendCanvasStore.getState().activeConfigItem).toEqual({
      type: "webSocketEvent",
      id: "ws-srv-1",
      nodeId: "ws-hub-1",
      sectionId: "listener",
    });

    // Delete should remove it from the attached WebSocketNode's listeners
    fireEvent.click(screen.getByTitle("Delete WebSocket listener"));
    const updatedWsNode = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-hub-1");
    expect(updatedWsNode?.data?.listeners).toHaveLength(0);
  });
});
