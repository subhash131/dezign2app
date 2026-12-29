import { describe, it, expect, vi } from "vitest";
import { performArchitectureLayout } from "../architectureLayout";
import { getNodeDimensions } from "../nodeDimensions";
import type { LayoutNode, LayoutEdge, PositionNodeChange } from "../types";

function doNodesOverlap(
  posA: { x: number; y: number },
  dimA: { width: number; height: number },
  posB: { x: number; y: number },
  dimB: { width: number; height: number },
): boolean {
  return !(
    posA.x + dimA.width <= posB.x ||
    posB.x + dimB.width <= posA.x ||
    posA.y + dimA.height <= posB.y ||
    posB.y + dimB.height <= posA.y
  );
}

describe("websocketNodeLayout - Auto-Layout for WebSocket Nodes", () => {
  it("places disconnected websocket node outside the service node column in LR layout", () => {
    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 700 },
      data: { label: "conversation" },
    };

    const wsNode: LayoutNode = {
      id: "ws-slack",
      type: "websocket",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 600 },
      data: { label: "Slack Realtime Socket", attachMode: "standalone" },
    };

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, wsNode],
      edges: [],
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-conversation")!;
    const wsPos = posMap.get("ws-slack")!;

    expect(wsPos.x).toBeGreaterThanOrEqual(servicePos.x + 420 + 80);
    expect(servicePos.y).toBeLessThanOrEqual(wsPos.y);
    expect(
      doNodesOverlap(
        servicePos,
        getNodeDimensions(serviceNode),
        wsPos,
        getNodeDimensions(wsNode),
      ),
    ).toBe(false);
  });

  it("places disconnected websocket node below the service node in TB layout", () => {
    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 500 },
      data: { label: "conversation" },
    };

    const wsNode: LayoutNode = {
      id: "ws-slack",
      type: "websocket",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 400 },
      data: { label: "Slack Realtime Socket", attachMode: "standalone" },
    };

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, wsNode],
      edges: [],
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "TB",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-conversation")!;
    const wsPos = posMap.get("ws-slack")!;

    expect(wsPos.y).toBeGreaterThanOrEqual(servicePos.y + 500 + 80);
    expect(
      doNodesOverlap(
        servicePos,
        getNodeDimensions(serviceNode),
        wsPos,
        getNodeDimensions(wsNode),
      ),
    ).toBe(false);
  });

  it("places a websocket node connected to a service to the LEFT of the service and RIGHT of webPage", () => {
    const webPageNode: LayoutNode = {
      id: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      measured: { width: 380, height: 400 },
      data: { label: "/chat", sections: [] },
    };

    const wsNode: LayoutNode = {
      id: "ws-slack",
      type: "websocket",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 600 },
      data: {
        label: "Slack Realtime Socket",
        attachMode: "attach",
        hostServiceNodeId: "service-conversation",
      },
    };

    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 700 },
      data: {
        label: "conversation",
        endpoints: [{ id: "ep-1", name: "POST /api/channels", type: "POST" }],
        webSocketListeners: [{ id: "wsl-1", name: "channel.join" }],
      },
    };

    const edges: LayoutEdge[] = [
      {
        id: "e-page-service",
        source: "page-chat",
        target: "service-conversation",
        targetHandle: "endpoint-in-ep-1",
        type: "connection",
      },
      {
        id: "e-ws-service",
        source: "ws-slack",
        target: "service-conversation",
        sourceHandle: "ws-listen-out-1",
        targetHandle: "ws-listen-in-wsl-1",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [webPageNode, wsNode, serviceNode],
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
      storeEndpoints: [
        { id: "ep-1", nodeId: "service-conversation", name: "POST /api/channels", type: "POST" },
      ],
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const pagePos = posMap.get("page-chat")!;
    const wsPos = posMap.get("ws-slack")!;
    const servicePos = posMap.get("service-conversation")!;

    // WebPage < WebSocket < Service horizontally
    expect(wsPos.x).toBeGreaterThan(pagePos.x + 380);
    expect(wsPos.x + 340).toBeLessThan(servicePos.x);

    expect(
      doNodesOverlap(pagePos, getNodeDimensions(webPageNode), wsPos, getNodeDimensions(wsNode)),
    ).toBe(false);
    expect(
      doNodesOverlap(wsPos, getNodeDimensions(wsNode), servicePos, getNodeDimensions(serviceNode)),
    ).toBe(false);
  });

  it("avoids overlap when a service has both connected db_ref cards and a connected websocket node", () => {
    const serviceNode: LayoutNode = {
      id: "service-conversation",
      type: "service",
      position: { x: 0, y: 0 },
      measured: { width: 420, height: 800 },
      data: {
        label: "conversation",
        endpoints: [{ id: "ep-1", name: "POST /api/channels", type: "POST" }],
        webSocketListeners: [{ id: "wsl-1", name: "channel.join" }],
      },
    };

    const dbRefNode: LayoutNode = {
      id: "db-ref-message",
      type: "db_ref",
      position: { x: 0, y: 0 },
      measured: { width: 320, height: 420 },
      data: { label: "message" },
    };

    const wsNode: LayoutNode = {
      id: "ws-slack",
      type: "websocket",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 600 },
      data: {
        label: "Slack Realtime Socket",
        attachMode: "attach",
        hostServiceNodeId: "service-conversation",
      },
    };

    const edges: LayoutEdge[] = [
      {
        id: "e-db-service",
        source: "db-ref-message",
        target: "service-conversation",
        sourceHandle: "func-out-createMessage",
        targetHandle: "endpoint-in-ep-1",
        type: "connection",
      },
      {
        id: "e-ws-service",
        source: "ws-slack",
        target: "service-conversation",
        sourceHandle: "ws-listen-out-1",
        targetHandle: "ws-listen-in-wsl-1",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [serviceNode, dbRefNode, wsNode],
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
      storeEndpoints: [
        { id: "ep-1", nodeId: "service-conversation", name: "POST /api/channels", type: "POST" },
      ],
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const servicePos = posMap.get("service-conversation")!;
    const dbPos = posMap.get("db-ref-message")!;
    const wsPos = posMap.get("ws-slack")!;

    expect(dbPos.x + 320).toBeLessThan(servicePos.x);
    expect(wsPos.x + 340).toBeLessThan(servicePos.x);
    expect(
      doNodesOverlap(dbPos, getNodeDimensions(dbRefNode), wsPos, getNodeDimensions(wsNode)),
    ).toBe(false);
    expect(
      doNodesOverlap(wsPos, getNodeDimensions(wsNode), servicePos, getNodeDimensions(serviceNode)),
    ).toBe(false);
  });

  it("keeps standalone websocket node connected only to webPage to the right of webPage", () => {
    const webPageNode: LayoutNode = {
      id: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      measured: { width: 380, height: 400 },
      data: { label: "/chat", sections: [] },
    };

    const wsNode: LayoutNode = {
      id: "ws-standalone",
      type: "websocket",
      position: { x: 0, y: 0 },
      measured: { width: 340, height: 500 },
      data: { label: "Standalone WS", attachMode: "standalone" },
    };

    const edges: LayoutEdge[] = [
      {
        id: "e-ws-page",
        source: "ws-standalone",
        target: "page-chat",
        sourceHandle: "ws-client-listen-out-1",
        targetHandle: "rtc-in-1",
        type: "connection",
      },
    ];

    let appliedChanges: PositionNodeChange[] = [];
    performArchitectureLayout({
      nodes: [webPageNode, wsNode],
      edges,
      onNodesChange: (c) => {
        appliedChanges = c;
      },
      fitView: vi.fn(),
      direction: "LR",
    });

    const posMap = new Map(appliedChanges.map((c) => [c.id, c.position]));
    const pagePos = posMap.get("page-chat")!;
    const wsPos = posMap.get("ws-standalone")!;

    expect(wsPos.x).toBeGreaterThan(pagePos.x + 380);
    expect(
      doNodesOverlap(pagePos, getNodeDimensions(webPageNode), wsPos, getNodeDimensions(wsNode)),
    ).toBe(false);
  });
});
