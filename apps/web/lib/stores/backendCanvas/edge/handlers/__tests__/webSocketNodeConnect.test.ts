import { describe, expect, it, vi } from "vitest";
import { handleWebSocketNodeConnect } from "../webSocketNodeConnect";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";

describe("handleWebSocketNodeConnect", () => {
  it("auto-adds a dedicated `websocket` step and sets hostServiceNodeId when connecting endpoint -> ws emitter", () => {
    const serviceNode: BackendNode = {
      id: "svc-1",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Orders API" },
    };
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "OrderEvents",
        engine: "socket.io",
        attachMode: "attach",
        emitters: [
          {
            id: "em-order",
            name: "order:updated",
            action: "emit",
            rooms: ["orders"],
            payloadSchema: {
              id: "ps-1",
              fields: [{ id: "f-1", name: "orderId", type: "string", required: true }],
            },
          },
        ],
        listeners: [],
      },
    };
    const ep: Endpoint & { nodeId: string } = {
      id: "ep-1",
      nodeId: "svc-1",
      name: "/orders",
      type: "POST",
      pipelineSteps: [
        { id: "ret-1", name: "Return", type: "return_response", enabled: true, statusCode: 200 },
      ],
    };

    const state = {
      nodes: [serviceNode, wsNode],
      edges: [] as BackendEdge[],
      endpoints: [ep],
      events: [] as Array<{ id: string; pipelineSteps?: unknown[] }>,
      updateNode: (nodeId: string, patch: Partial<BackendNode>) => {
        state.nodes = state.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n));
      },
      updateEndpoint: (endpointId: string, patch: Partial<Endpoint>) => {
        state.endpoints = state.endpoints.map((e) =>
          e.id === endpointId ? { ...e, ...patch } : e,
        );
      },
      updateEvent: () => {},
    };
    const set = vi.fn((updater: unknown) => {
      const next = typeof updater === "function" ? updater(state) : updater;
      Object.assign(state, next);
    });
    const get = vi.fn(() => state as never);

    const intercepted = handleWebSocketNodeConnect({
      set: set as never,
      get,
      connection: {
        source: "svc-1",
        target: "ws-1",
        sourceHandle: "endpoint-out-ep-1",
        targetHandle: "ws-emit-in-em-order",
      },
      sourceNode: serviceNode,
      targetNode: wsNode,
      newEdge: {
        id: "edge-1",
        type: "connection",
        fractionalIndex: "a0",
        source: "svc-1",
        target: "ws-1",
        sourceHandle: "endpoint-out-ep-1",
        targetHandle: "ws-emit-in-em-order",
      },
    });

    // Returns false so edgeSlice still persists the visual edge onto the canvas
    expect(intercepted).toBe(false);
    const updatedSteps = state.endpoints[0]?.pipelineSteps || [];
    expect(updatedSteps.map((s) => s.type)).toEqual(["websocket", "return_response"]);
    expect(updatedSteps[0]?.websocketNodeId).toBe("ws-1");
    expect(updatedSteps[0]?.websocketResourceId).toBe("em-order");
    expect(updatedSteps[0]?.clientDeliveryEventName).toBe("order:updated");
    expect(state.nodes.find((n) => n.id === "ws-1")?.data?.hostServiceNodeId).toBe("svc-1");
  });

  it("adds a linked ServiceWebSocketListener when connecting ws listener -> service", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatWS",
        listeners: [
          { id: "ls-1", name: "client:join", namespace: "/chat" },
        ],
      },
    };
    const serviceNode: BackendNode = {
      id: "svc-2",
      type: "service",
      position: { x: 350, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Presence Service", webSocketListeners: [] },
    };

    const state = {
      nodes: [wsNode, serviceNode],
      edges: [] as BackendEdge[],
      endpoints: [] as Endpoint[],
      events: [] as Array<{ id: string; pipelineSteps?: unknown[] }>,
      updateNode: (nodeId: string, patch: Partial<BackendNode>) => {
        state.nodes = state.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n));
      },
      updateEndpoint: () => {},
      updateEvent: () => {},
    };
    const set = vi.fn((updater: unknown) => {
      const next = typeof updater === "function" ? updater(state) : updater;
      Object.assign(state, next);
    });
    const get = vi.fn(() => state as never);

    const intercepted = handleWebSocketNodeConnect({
      set: set as never,
      get,
      connection: {
        source: "ws-1",
        target: "svc-2",
        sourceHandle: "ws-listen-out-ls-1",
        targetHandle: "service-in",
      },
      sourceNode: wsNode,
      targetNode: serviceNode,
      newEdge: {
        id: "edge-2",
        type: "connection",
        fractionalIndex: "a0",
        source: "ws-1",
        target: "svc-2",
        sourceHandle: "ws-listen-out-ls-1",
        targetHandle: "service-in",
      },
    });

    expect(intercepted).toBe(false);
    const updatedSvc = state.nodes.find((n) => n.id === "svc-2");
    expect(updatedSvc?.data?.webSocketListeners).toHaveLength(1);
    expect(updatedSvc?.data?.webSocketListeners?.[0]?.websocketNodeId).toBe("ws-1");
    expect(updatedSvc?.data?.webSocketListeners?.[0]?.websocketListenerId).toBe("ls-1");
  });
});
