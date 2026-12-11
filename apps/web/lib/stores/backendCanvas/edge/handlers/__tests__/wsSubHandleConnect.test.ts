import { describe, it, expect, beforeEach } from "vitest";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";

describe("handleWsSubHandleConnect", () => {
  const serviceNodeId = "svc-1";
  const endpointId = "ep-1";
  const stepId = "step-ws-1";
  const webPageId = "wp-1";
  const pageRefId = "pref-1";

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: serviceNodeId,
          type: "service",
          position: { x: 100, y: 100 },
          fractionalIndex: "a0",
          data: { label: "Chat Service" },
        },
        {
          id: webPageId,
          type: "webPage",
          position: { x: 600, y: 100 },
          fractionalIndex: "a1",
          data: { label: "/chat", isRoot: false },
        },
        {
          id: pageRefId,
          type: "page_ref",
          position: { x: 400, y: 250 },
          fractionalIndex: "a2",
          data: { label: "/chat", targetPageId: webPageId },
        },
      ],
      edges: [],
      pendingEdgeUpserts: [],
      endpoints: [
        {
          id: endpointId,
          nodeId: serviceNodeId,
          name: "Send Message",
          type: "POST",
          pipelineSteps: [
            {
              id: stepId,
              name: "Broadcast WS",
              type: "push_to_client",
              enabled: true,
              clientDeliveryProtocol: "WEBSOCKET",
              clientDeliveryEventName: "body.eventName",
              clientDeliveryRoom: "room:${params.roomId}",
            },
          ],
        },
      ],
      events: [],
    });
  });

  it("connects ws-out-<stepId> directly to a WebPageNode and derives the realtimeConnection", () => {
    useBackendCanvasStore.getState().onConnect({
      source: serviceNodeId,
      target: webPageId,
      sourceHandle: `ws-out-${stepId}`,
      targetHandle: `rtc-in-${stepId}`,
    });

    const state = useBackendCanvasStore.getState();
    const ep = state.endpoints.find((e) => e.id === endpointId);
    const step = ep?.pipelineSteps?.find((s) => s.id === stepId);
    expect(step?.clientDeliveryTargetPageId).toBe(webPageId);

    const edge = state.edges.find((e) => e.sourceHandle === `ws-out-${stepId}`);
    expect(edge).toBeDefined();
    expect(edge?.target).toBe(webPageId);
    expect(edge?.targetHandle).toBe(`rtc-in-${stepId}`);

    const wp = state.nodes.find((n) => n.id === webPageId);
    const conn = wp?.data?.realtimeConnections?.find((c) => c.id === stepId);
    expect(conn).toBeDefined();
    expect(conn?.protocol).toBe("WEBSOCKET");
    expect(conn?.eventName).toBe("body.eventName");
    expect(conn?.room).toBe("room:${params.roomId}");
  });

  it("connects ws-out-<stepId> to a PageRefNode and links both pageRef and targetPageId", () => {
    useBackendCanvasStore.getState().onConnect({
      source: serviceNodeId,
      target: pageRefId,
      sourceHandle: `ws-out-${stepId}`,
      targetHandle: null,
    });

    const state = useBackendCanvasStore.getState();
    const ep = state.endpoints.find((e) => e.id === endpointId);
    const step = ep?.pipelineSteps?.find((s) => s.id === stepId);
    expect(step?.clientDeliveryPageRefNodeId).toBe(pageRefId);
    expect(step?.clientDeliveryTargetPageId).toBe(webPageId);

    const edge = state.edges.find((e) => e.sourceHandle === `ws-out-${stepId}`);
    expect(edge).toBeDefined();
    expect(edge?.target).toBe(pageRefId);
    expect(edge?.targetHandle).toBe("page-ref-in");
  });
});
