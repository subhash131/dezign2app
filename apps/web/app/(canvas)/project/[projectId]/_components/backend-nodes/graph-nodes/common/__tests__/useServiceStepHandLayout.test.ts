import { describe, it, expect, beforeEach } from "vitest";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  buildServiceStepHandMap,
  bringServiceStepCardToFront,
  sortServiceStepNodes,
  SERVICE_STEP_NODE_TYPES,
} from "../useServiceStepHandLayout";

describe("buildServiceStepHandMap", () => {
  it("includes langgraph in SERVICE_STEP_NODE_TYPES", () => {
    expect(SERVICE_STEP_NODE_TYPES.has("langgraph")).toBe(true);
  });

  it("builds stacked hand information for multiple LangGraph nodes connected to a service node", () => {
    const serviceNode: BackendNode = {
      id: "service-1",
      type: "service",
      position: { x: 500, y: 200 },
      fractionalIndex: "a0",
      data: {
        label: "Chat Service",
        endpoints: [
          {
            id: "ep-chat",
            name: "/chat",
            type: "POST",
          },
        ],
      },
    };

    const lgNode1: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: { label: "Chat Agent" },
    };

    const lgNode2: BackendNode = {
      id: "lg-2",
      type: "langgraph",
      position: { x: 92, y: 244 },
      fractionalIndex: "a2",
      data: { label: "Research Agent" },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: lgNode1.id,
        target: serviceNode.id,
        sourceHandle: "langgraph-out",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "edge-2",
        source: lgNode2.id,
        target: serviceNode.id,
        sourceHandle: "langgraph-out",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const nodes = [serviceNode, lgNode1, lgNode2];
    const handMap = buildServiceStepHandMap(nodes, edges);

    expect(handMap.size).toBe(2);

    const hand1 = handMap.get("lg-1");
    const hand2 = handMap.get("lg-2");

    expect(hand1).toBeDefined();
    expect(hand2).toBeDefined();

    expect(hand1?.isStacked).toBe(true);
    expect(hand2?.isStacked).toBe(true);

    expect(hand1?.totalCards).toBe(2);
    expect(hand2?.totalCards).toBe(2);

    // lg-1 ("Chat Agent") should be cardIndex 0, lg-2 ("Research Agent") should be cardIndex 1
    expect(hand1?.cardIndex).toBe(0);
    expect(hand2?.cardIndex).toBe(1);
  });

  it("marks isStacked as false when the endpoint stack is expanded in service node data", () => {
    const serviceNode: BackendNode = {
      id: "service-1",
      type: "service",
      position: { x: 500, y: 200 },
      fractionalIndex: "a0",
      data: {
        label: "Chat Service",
        expandedStepStacks: ["ep-chat"],
      },
    };

    const lgNode1: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: { label: "Agent 1" },
    };

    const lgNode2: BackendNode = {
      id: "lg-2",
      type: "langgraph",
      position: { x: 100, y: 560 },
      fractionalIndex: "a2",
      data: { label: "Agent 2" },
    };

    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: lgNode1.id,
        target: serviceNode.id,
        sourceHandle: "langgraph-out",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "edge-2",
        source: lgNode2.id,
        target: serviceNode.id,
        sourceHandle: "langgraph-out",
        targetHandle: "endpoint-in-ep-chat",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const handMap = buildServiceStepHandMap([serviceNode, lgNode1, lgNode2], edges);
    expect(handMap.get("lg-1")?.isStacked).toBe(false);
    expect(handMap.get("lg-2")?.isStacked).toBe(false);
  });

  it("groups and stacks step nodes connected to the same WebSocketNode listener handle", () => {
    const wsNode: BackendNode = {
      id: "ws-1",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a0",
      data: {
        label: "Chat Socket",
        listeners: [
          {
            id: "wsl-1",
            name: "chat.send",
            pipelineSteps: [
              { id: "s1", name: "db", type: "db_operation", dbRefNodeId: "dbref-1" },
              { id: "s2", name: "lg", type: "langgraph_invoke", langGraphTargetNodeId: "lg-1" },
            ],
          },
        ],
      },
    };
    const dbRefNode: BackendNode = {
      id: "dbref-1",
      type: "db_ref",
      position: { x: 100, y: 100 },
      fractionalIndex: "a1",
      data: { label: "Messages" },
    };
    const lgNode: BackendNode = {
      id: "lg-1",
      type: "langgraph",
      position: { x: 100, y: 200 },
      fractionalIndex: "a2",
      data: { label: "Chat Agent" },
    };
    const edges: BackendEdge[] = [
      {
        id: "edge-1",
        source: dbRefNode.id,
        target: wsNode.id,
        sourceHandle: "func-out-createMessage",
        targetHandle: "ws-listen-in-wsl-1",
        type: "connection",
        fractionalIndex: "a0",
      },
      {
        id: "edge-2",
        source: lgNode.id,
        target: wsNode.id,
        sourceHandle: "langgraph-out",
        targetHandle: "ws-listen-in-wsl-1",
        type: "connection",
        fractionalIndex: "a1",
      },
    ];

    const handMap = buildServiceStepHandMap([wsNode, dbRefNode, lgNode], edges);
    expect(handMap.get("dbref-1")).toEqual({
      cardIndex: 0,
      totalCards: 2,
      isStacked: true,
    });
    expect(handMap.get("lg-1")).toEqual({
      cardIndex: 1,
      totalCards: 2,
      isStacked: true,
    });
  });
});

describe("bringServiceStepCardToFront", () => {
  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [],
      edges: [],
      endpoints: [],
      events: [],
    });
  });

  it("moves a stacked db_ref card to the top of its stack and selects it", () => {
    const serviceNode: BackendNode = {
      id: "svc-1",
      type: "service",
      position: { x: 500, y: 200 },
      fractionalIndex: "a0",
      data: { label: "Conversation", endpoints: [] },
    };
    const dbRef1: BackendNode = {
      id: "dbref-channel",
      type: "db_ref",
      position: { x: 100, y: 200 },
      fractionalIndex: "a1",
      data: { label: "channel", stackOrder: 0 },
    };
    const dbRef2: BackendNode = {
      id: "dbref-message",
      type: "db_ref",
      position: { x: 92, y: 244 },
      fractionalIndex: "a2",
      data: { label: "message", stackOrder: 1 },
    };
    const dbRef3: BackendNode = {
      id: "dbref-member",
      type: "db_ref",
      position: { x: 84, y: 288 },
      fractionalIndex: "a3",
      data: { label: "channelMember", stackOrder: 2 },
    };
    const edges: BackendEdge[] = [
      {
        id: "e-1",
        source: "dbref-channel",
        target: "svc-1",
        type: "connection",
        fractionalIndex: "e0",
      },
      {
        id: "e-2",
        source: "dbref-message",
        target: "svc-1",
        type: "connection",
        fractionalIndex: "e1",
      },
      {
        id: "e-3",
        source: "dbref-member",
        target: "svc-1",
        type: "connection",
        fractionalIndex: "e2",
      },
    ];

    useBackendCanvasStore.setState({
      nodes: [serviceNode, dbRef1, dbRef2, dbRef3],
      edges,
    });

    const handled = bringServiceStepCardToFront("dbref-channel");
    expect(handled).toBe(true);

    const updatedNodes = useBackendCanvasStore.getState().nodes;
    const channelNode = updatedNodes.find((n) => n.id === "dbref-channel");
    const messageNode = updatedNodes.find((n) => n.id === "dbref-message");
    const memberNode = updatedNodes.find((n) => n.id === "dbref-member");
    const svc = updatedNodes.find((n) => n.id === "svc-1");

    expect(messageNode?.data?.stackOrder).toBe(0);
    expect(memberNode?.data?.stackOrder).toBe(1);
    expect(channelNode?.data?.stackOrder).toBe(2);
    expect(channelNode?.selected).toBe(true);
    expect(memberNode?.selected).toBe(false);
    expect(svc?.selected).toBe(false);
  });
});
