import { beforeEach, describe, expect, it } from "vitest";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  cleanupWebSocketEmitConnection,
  ensureWebSocketEmitConnection,
} from "../reference-connections/webSocketEmitConnection";
import { BackendEdge, BackendNode } from "@workspace/canvas/types";

describe("webSocketEmitConnection left-side wiring", () => {
  const serviceNode: BackendNode = {
    id: "svc-1",
    type: "service",
    position: { x: 400, y: 200 },
    fractionalIndex: "a0",
    data: { label: "API Service" },
  };

  const wsNode: BackendNode = {
    id: "ws-1",
    type: "websocket",
    position: { x: 50, y: 100 },
    fractionalIndex: "a1",
    data: {
      label: "Realtime Socket",
      engine: "socket.io",
      attachMode: "attach",
      emitters: [{ id: "em-1", name: "message.new", action: "emit" }],
      listeners: [],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [serviceNode, wsNode],
      edges: [],
      pendingEdgeUpserts: [],
      pendingEdgeRemovals: [],
    });
  });

  it("creates edge from left-side ws-out-<stepId> and removes legacy right-side endpoint-out-<epId>", () => {
    const legacyEdge: BackendEdge = {
      id: "edge-legacy",
      type: "connection",
      fractionalIndex: "a0",
      source: "svc-1",
      target: "ws-1",
      sourceHandle: "endpoint-out-ep-1",
      targetHandle: "ws-emit-in-em-1",
    };
    useBackendCanvasStore.setState({ edges: [legacyEdge] });

    ensureWebSocketEmitConnection({
      websocketNodeId: "ws-1",
      emitterId: "em-1",
      serviceNodeId: "svc-1",
      endpointId: "ep-1",
      stepId: "step-emit-1",
    });

    const edges = useBackendCanvasStore.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]?.sourceHandle).toBe("ws-out-step-emit-1");
    expect(edges[0]?.targetHandle).toBe("ws-emit-in-em-1");
  });

  it("falls back to left-side endpoint-left-out-<epId> when stepId is not provided", () => {
    ensureWebSocketEmitConnection({
      websocketNodeId: "ws-1",
      emitterId: "em-1",
      serviceNodeId: "svc-1",
      endpointId: "ep-1",
    });

    const edges = useBackendCanvasStore.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]?.sourceHandle).toBe("endpoint-left-out-ep-1");
    expect(edges[0]?.targetHandle).toBe("ws-emit-in-em-1");
  });

  it("cleans up left-side and legacy edges when no remaining step references the emitter", () => {
    useBackendCanvasStore.setState({
      edges: [
        {
          id: "edge-left",
          type: "connection",
          fractionalIndex: "a0",
          source: "svc-1",
          target: "ws-1",
          sourceHandle: "ws-out-step-emit-1",
          targetHandle: "ws-emit-in-em-1",
        },
        {
          id: "edge-legacy",
          type: "connection",
          fractionalIndex: "a1",
          source: "svc-1",
          target: "ws-1",
          sourceHandle: "endpoint-out-ep-1",
          targetHandle: "ws-emit-in-em-1",
        },
      ],
    });

    cleanupWebSocketEmitConnection({
      websocketNodeId: "ws-1",
      emitterId: "em-1",
      serviceNodeId: "svc-1",
      endpointId: "ep-1",
      stepId: "step-emit-1",
      remainingSteps: [],
    });

    expect(useBackendCanvasStore.getState().edges).toHaveLength(0);
  });
});
