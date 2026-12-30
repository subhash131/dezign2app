import { describe, expect, it, vi } from "vitest";
import { handleWebSocketNodeConnect } from "../webSocketNodeConnect";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";
import {
  useBackendCanvasStore,
  type BackendCanvasState,
} from "@/lib/stores/backendCanvasStore";
import type { CanvasStoreGet, CanvasStoreSet } from "../../types";

function createMockStoreHandlers(initial: {
  nodes: BackendNode[];
  edges?: BackendEdge[];
  endpoints?: Array<Endpoint & { nodeId: string }>;
}) {
  const baseState = useBackendCanvasStore.getState();
  const state: BackendCanvasState = {
    ...baseState,
    nodes: initial.nodes,
    edges: initial.edges ?? [],
    endpoints: initial.endpoints ?? [],
    events: [],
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
  const set: CanvasStoreSet = vi.fn((updater) => {
    const next = typeof updater === "function" ? updater(state) : updater;
    Object.assign(state, next);
  });
  const get: CanvasStoreGet = vi.fn(() => state);
  return { state, set, get };
}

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

    const { state, set, get } = createMockStoreHandlers({
      nodes: [serviceNode, wsNode],
      endpoints: [ep],
    });

    const intercepted = handleWebSocketNodeConnect({
      set,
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
    expect(updatedSteps.map((s) => s.type)).toEqual(["websocket_emit", "return_response"]);
    expect(updatedSteps[0]?.websocketNodeId).toBe("ws-1");
    expect(updatedSteps[0]?.websocketResourceId).toBe("em-order");
    expect(updatedSteps[0]?.functionRef?.name).toBeTruthy();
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

    const { state, set, get } = createMockStoreHandlers({
      nodes: [wsNode, serviceNode],
    });

    const intercepted = handleWebSocketNodeConnect({
      set,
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

  it("syncs clientListeners when mapping server emitter -> client consumer and server listeners when mapping client emitter -> server consumer", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "RealtimeHub",
        engine: "socket.io",
        emitters: [
          { id: "em-1", name: "order:paid", namespace: "/orders", rooms: ["vip"] },
        ],
        listeners: [{ id: "ls-1", name: "" }],
        clientEmitters: [
          { id: "ce-1", name: "order:subscribe", namespace: "/orders" },
        ],
        clientListeners: [{ id: "cl-1", name: "" }],
      },
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [wsNode],
    });

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-1",
        target: "ws-1",
        sourceHandle: "ws-emit-out-em-1",
        targetHandle: "ws-client-listen-in-cl-1",
      },
      sourceNode: wsNode,
      targetNode: wsNode,
      newEdge: {
        id: "edge-map-1",
        type: "connection",
        fractionalIndex: "a0",
        source: "ws-1",
        target: "ws-1",
        sourceHandle: "ws-emit-out-em-1",
        targetHandle: "ws-client-listen-in-cl-1",
      },
    });

    const afterSrvToCli = state.nodes.find((n) => n.id === "ws-1");
    expect(afterSrvToCli?.data?.clientListeners?.[0]?.name).toBe("order:paid");
    expect(afterSrvToCli?.data?.clientListeners?.[0]?.namespace).toBe("/orders");
    expect(afterSrvToCli?.data?.clientListeners?.[0]?.rooms).toEqual(["vip"]);

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-1",
        target: "ws-1",
        sourceHandle: "ws-client-emit-out-ce-1",
        targetHandle: "ws-listen-in-ls-1",
      },
      sourceNode: afterSrvToCli!,
      targetNode: afterSrvToCli!,
      newEdge: {
        id: "edge-map-2",
        type: "connection",
        fractionalIndex: "a1",
        source: "ws-1",
        target: "ws-1",
        sourceHandle: "ws-client-emit-out-ce-1",
        targetHandle: "ws-listen-in-ls-1",
      },
    });

    const afterCliToSrv = state.nodes.find((n) => n.id === "ws-1");
    expect(afterCliToSrv?.data?.listeners?.[0]?.name).toBe("order:subscribe");
    expect(afterCliToSrv?.data?.listeners?.[0]?.namespace).toBe("/orders");
  });

  it("wires ws-client-listen-out to WebPage realtimeConnections and does not add emit steps when wiring ws-listen-out to an endpoint", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatWS",
        engine: "socket.io",
        listeners: [{ id: "ls-1", name: "client:typing" }],
        clientListeners: [
          { id: "cl-1", name: "chat:message", namespace: "/chat", rooms: ["lobby"] },
        ],
      },
    };
    const webPageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Chat", realtimeConnections: [] },
    };
    const serviceNode: BackendNode = {
      id: "svc-1",
      type: "service",
      position: { x: 400, y: 200 },
      fractionalIndex: "a2",
      data: { label: "Chat API" },
    };
    const ep: Endpoint & { nodeId: string } = {
      id: "ep-1",
      nodeId: "svc-1",
      name: "/typing",
      type: "POST",
      pipelineSteps: [],
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [wsNode, webPageNode, serviceNode],
      edges: [
        {
          id: "edge-cl-wp",
          type: "connection",
          fractionalIndex: "a0",
          source: "ws-1",
          target: "page-1",
          sourceHandle: "ws-client-listen-out-cl-1",
          targetHandle: "page-in",
        },
      ],
      endpoints: [ep],
    });

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-1",
        target: "page-1",
        sourceHandle: "ws-client-listen-out-cl-1",
        targetHandle: "page-in",
      },
      sourceNode: wsNode,
      targetNode: webPageNode,
      newEdge: state.edges[0]!,
    });

    const updatedPage = state.nodes.find((n) => n.id === "page-1");
    expect(updatedPage?.data?.realtimeConnections).toHaveLength(1);
    expect(updatedPage?.data?.realtimeConnections?.[0]?.eventName).toBe("chat:message");
    expect(updatedPage?.data?.realtimeConnections?.[0]?.websocketNodeId).toBe("ws-1");
    expect(updatedPage?.data?.realtimeConnections?.[0]?.websocketEmitterId).toBe("cl-1");

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-1",
        target: "svc-1",
        sourceHandle: "ws-listen-out-ls-1",
        targetHandle: "endpoint-in-ep-1",
      },
      sourceNode: wsNode,
      targetNode: serviceNode,
      newEdge: {
        id: "edge-ls-ep",
        type: "connection",
        fractionalIndex: "a1",
        source: "ws-1",
        target: "svc-1",
        sourceHandle: "ws-listen-out-ls-1",
        targetHandle: "endpoint-in-ep-1",
      },
    });

    expect(state.endpoints[0]?.pipelineSteps).toHaveLength(0);
  });

  it("maps WebPage websocketListeners when wiring WebSocketNode client listener -> WebPage ws-client-listen-in", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 300, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatWS",
        engine: "socket.io",
        clientListeners: [{ id: "cl-1", name: "message.new", listenerMode: "on" }],
      },
    };
    const webPageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Chat",
        websocketEnabled: false,
        websocketListeners: [],
      },
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [wsNode, webPageNode],
    });

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-1",
        target: "page-1",
        sourceHandle: "ws-client-listen-out-cl-1",
        targetHandle: "ws-client-listen-in-wscl-map-1",
      },
      sourceNode: wsNode,
      targetNode: webPageNode,
      newEdge: {
        id: "edge-ws-to-page",
        type: "connection",
        fractionalIndex: "a0",
        source: "ws-1",
        target: "page-1",
        sourceHandle: "ws-client-listen-out-cl-1",
        targetHandle: "ws-client-listen-in-wscl-map-1",
      },
    });

    const updatedPage = state.nodes.find((n) => n.id === "page-1");
    expect(updatedPage?.data?.websocketEnabled).toBe(true);
    expect(updatedPage?.data?.websocketListeners).toEqual([
      {
        id: "wscl-map-1",
        websocketNodeId: "ws-1",
        websocketListenerId: "cl-1",
        eventName: "message.new",
      },
    ]);
  });

  it("auto-adds `websocket_emit` to the targeted endpoint when connecting from left-side endpoint-left-out-<epId>", () => {
    const serviceNode: BackendNode = {
      id: "svc-left",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Chat API" },
    };
    const wsNode: BackendNode = {
      id: "ws-left",
      type: "websocket",
      position: { x: -300, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "ChatSocket",
        engine: "socket.io",
        attachMode: "attach",
        emitters: [{ id: "em-msg", name: "message.new", action: "emit" }],
        listeners: [],
      },
    };
    const ep1: Endpoint & { nodeId: string } = {
      id: "ep-health",
      nodeId: "svc-left",
      name: "/health",
      type: "GET",
      pipelineSteps: [],
    };
    const ep2: Endpoint & { nodeId: string } = {
      id: "ep-msg",
      nodeId: "svc-left",
      name: "/messages",
      type: "POST",
      pipelineSteps: [
        { id: "ret-2", name: "Return", type: "return_response", enabled: true, statusCode: 201 },
      ],
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [serviceNode, wsNode],
      endpoints: [ep1, ep2],
    });

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "svc-left",
        target: "ws-left",
        sourceHandle: "endpoint-left-out-ep-msg",
        targetHandle: "ws-emit-in-em-msg",
      },
      sourceNode: serviceNode,
      targetNode: wsNode,
      newEdge: {
        id: "edge-left-1",
        type: "connection",
        fractionalIndex: "a0",
        source: "svc-left",
        target: "ws-left",
        sourceHandle: "endpoint-left-out-ep-msg",
        targetHandle: "ws-emit-in-em-msg",
      },
    });

    expect(state.endpoints[0]?.pipelineSteps).toEqual([]);
    const targetSteps = state.endpoints[1]?.pipelineSteps || [];
    expect(targetSteps.map((s) => s.type)).toEqual(["websocket_emit", "return_response"]);
    expect(targetSteps[0]?.websocketNodeId).toBe("ws-left");
    expect(targetSteps[0]?.websocketResourceId).toBe("em-msg");
  });

  it("rewires a connected endpoint-out -> ws-emit-in edge to ws-out-<stepId> after creating the websocket_emit step", () => {
    const serviceNode: BackendNode = {
      id: "svc-rewire",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Chat API" },
    };
    const wsNode: BackendNode = {
      id: "ws-rewire",
      type: "websocket",
      position: { x: -300, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "ChatSocket",
        engine: "socket.io",
        attachMode: "attach",
        emitters: [{ id: "em-msg", name: "message.new", action: "emit" }],
        listeners: [],
      },
    };
    const ep: Endpoint & { nodeId: string } = {
      id: "ep-msg",
      nodeId: "svc-rewire",
      name: "/messages",
      type: "POST",
      pipelineSteps: [
        { id: "ret-1", name: "Return", type: "return_response", enabled: true, statusCode: 201 },
      ],
    };
    const initialEdge: BackendEdge = {
      id: "edge-rewire-1",
      type: "connection",
      fractionalIndex: "a0",
      source: "svc-rewire",
      target: "ws-rewire",
      sourceHandle: "endpoint-out-ep-msg",
      targetHandle: "ws-emit-in-em-msg",
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [serviceNode, wsNode],
      edges: [initialEdge],
      endpoints: [ep],
    });
    state.pendingEdgeUpserts = [initialEdge];

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "svc-rewire",
        target: "ws-rewire",
        sourceHandle: "endpoint-out-ep-msg",
        targetHandle: "ws-emit-in-em-msg",
      },
      sourceNode: serviceNode,
      targetNode: wsNode,
      newEdge: initialEdge,
    });

    const createdStep = state.endpoints[0]?.pipelineSteps?.[0];
    expect(createdStep?.type).toBe("websocket_emit");
    expect(state.edges[0]?.sourceHandle).toBe(`ws-out-${createdStep?.id}`);
    expect(state.pendingEdgeUpserts[0]?.sourceHandle).toBe(`ws-out-${createdStep?.id}`);
  });

  it("creates a websocket_emit step and rewires ws-out-<stepId> when connecting a WebSocket listener to an emitter", () => {
    const wsNode: BackendNode = {
      id: "ws-loop",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatSocket",
        engine: "socket.io",
        listeners: [{ id: "ls-send", name: "message.send", listenerMode: "on" }],
        emitters: [{ id: "em-new", name: "message.new", action: "emit" }],
      },
    };
    const edge: BackendEdge = {
      id: "edge-ws-ws-1",
      type: "connection",
      fractionalIndex: "a0",
      source: "ws-loop",
      target: "ws-loop",
      sourceHandle: "ws-listen-out-ls-send",
      targetHandle: "ws-emit-in-em-new",
    };

    const { state, set, get } = createMockStoreHandlers({
      nodes: [wsNode],
      edges: [edge],
    });
    state.pendingEdgeUpserts = [edge];

    handleWebSocketNodeConnect({
      set,
      get,
      connection: {
        source: "ws-loop",
        target: "ws-loop",
        sourceHandle: "ws-listen-out-ls-send",
        targetHandle: "ws-emit-in-em-new",
      },
      sourceNode: wsNode,
      targetNode: wsNode,
      newEdge: edge,
    });

    const updatedWs = state.nodes.find((n) => n.id === "ws-loop");
    const listenerSteps = updatedWs?.data?.listeners?.[0]?.pipelineSteps || [];
    expect(listenerSteps).toHaveLength(1);
    expect(listenerSteps[0]?.type).toBe("websocket_emit");
    expect(listenerSteps[0]?.websocketNodeId).toBe("ws-loop");
    expect(listenerSteps[0]?.websocketResourceId).toBe("em-new");
    expect(state.edges[0]?.sourceHandle).toBe(`ws-out-${listenerSteps[0]?.id}`);
  });

  it("creates a websocket_emit step when a websocket emit edge is added via store.addEdge", () => {
    const serviceNode: BackendNode = {
      id: "svc-add",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Chat API" },
    };
    const wsNode: BackendNode = {
      id: "ws-add",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "ChatSocket",
        engine: "socket.io",
        attachMode: "attach",
        emitters: [{ id: "em-chat", name: "chat.reply", action: "emit" }],
        listeners: [],
      },
    };
    const ep: Endpoint & { nodeId: string } = {
      id: "ep-chat",
      nodeId: "svc-add",
      name: "/api/chat",
      type: "POST",
      pipelineSteps: [
        { id: "ret-chat", name: "Return", type: "return_response", enabled: true, statusCode: 200 },
      ],
    };

    useBackendCanvasStore.setState({
      nodes: [serviceNode, wsNode],
      schemaNodes: [],
      edges: [],
      endpoints: [ep],
      events: [],
      pendingEdgeUpserts: [],
      pendingEdgeRemovals: [],
    });

    useBackendCanvasStore.getState().addEdge({
      id: "edge-add-ws-1",
      type: "connection",
      source: "svc-add",
      target: "ws-add",
      sourceHandle: "endpoint-out-ep-chat",
      targetHandle: "ws-emit-in-em-chat",
    });

    const nextState = useBackendCanvasStore.getState();
    const steps = nextState.endpoints.find((e) => e.id === "ep-chat")?.pipelineSteps || [];
    expect(steps.map((s) => s.type)).toEqual(["websocket_emit", "return_response"]);
    expect(steps[0]?.websocketNodeId).toBe("ws-add");
    expect(steps[0]?.websocketResourceId).toBe("em-chat");
    expect(nextState.edges[0]?.sourceHandle).toBe(`ws-out-${steps[0]?.id}`);
  });
});
