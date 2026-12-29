import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import type { BackendNode } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebSocketSection } from "../WebSocketSection";
import { syncWebPageWebSocketListenerEdge } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/web-page-event-config/action-flow/actionStepCanvasSync";

describe("WebPageNode WebSocketSection", () => {
  const wsNode: BackendNode = {
    id: "ws-hub-1",
    type: "websocket",
    fractionalIndex: "a0",
    position: { x: 400, y: 0 },
    data: {
      label: "Chat Hub",
      engine: "socket.io",
      clientListeners: [
        {
          id: "wscl-msg-1",
          name: "chat.message",
          listenerMode: "on",
        },
      ],
    },
  };

  const webPageNode: BackendNode = {
    id: "wp-chat",
    type: "webPage",
    fractionalIndex: "a1",
    position: { x: 0, y: 0 },
    data: {
      label: "/chat",
      route: "/chat",
      websocketEnabled: true,
      websocketListeners: [
        {
          id: "wscl-page-1",
          websocketNodeId: "ws-hub-1",
          websocketListenerId: "wscl-msg-1",
          eventName: "chat.message",
        },
      ],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [wsNode, webPageNode],
      edges: [],
      endpoints: [],
      events: [],
      activeConfigItem: null,
    });
  });

  it("generates wscl- IDs and renders ws-client-listen-in/out handles (no rtc- handles)", () => {
    const updateNode = vi.fn();
    const { container } = render(
      <ReactFlowProvider>
        <WebSocketSection
          nodeId="wp-chat"
          enabled={true}
          listeners={webPageNode.data?.websocketListeners}
          updateNode={updateNode}
          data={webPageNode.data!}
        />
      </ReactFlowProvider>,
    );

    expect(
      container.querySelector('[data-handleid="ws-client-listen-in-wscl-page-1"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-handleid="ws-client-listen-out-wscl-page-1"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-handleid^="rtc-"]'),
    ).toBeNull();

    fireEvent.click(screen.getByTitle("Map WebSocket Client Listener"));
    expect(updateNode).toHaveBeenCalledTimes(1);
    const createdCall = updateNode.mock.calls[0]!;
    expect(createdCall[0]).toBe("wp-chat");
    expect(createdCall[1].data.websocketListeners).toHaveLength(2);
    expect(createdCall[1].data.websocketListeners[1].id).toMatch(/^wscl-/);

    const edges = useBackendCanvasStore.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      source: "ws-hub-1",
      target: "wp-chat",
      sourceHandle: "ws-client-listen-out-wscl-msg-1",
      targetHandle: "ws-client-listen-in-wscl-page-1",
      type: "connection",
    });
  });

  it("replaces legacy rtc-out- and reversed ws-client-listen-out- edges when syncing WebPage WebSocket listener edges", () => {
    useBackendCanvasStore.setState({
      edges: [
        {
          id: "edge-legacy-rtc",
          source: "wp-chat",
          target: "ws-hub-1",
          sourceHandle: "rtc-out-wscl-page-1",
          targetHandle: "ws-client-listen-in-wscl-msg-1",
          type: "connection",
          fractionalIndex: "a0",
        },
        {
          id: "edge-legacy-reversed",
          source: "wp-chat",
          target: "ws-hub-1",
          sourceHandle: "ws-client-listen-out-wscl-page-1",
          targetHandle: "ws-client-listen-in-wscl-msg-1",
          type: "connection",
          fractionalIndex: "a1",
        },
      ],
    });

    syncWebPageWebSocketListenerEdge({
      webPageNodeId: "wp-chat",
      listenerMappingId: "wscl-page-1",
      websocketNodeId: "ws-hub-1",
      websocketListenerId: "wscl-msg-1",
      eventName: "chat.message",
    });

    const edges = useBackendCanvasStore.getState().edges;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({
      source: "ws-hub-1",
      target: "wp-chat",
      sourceHandle: "ws-client-listen-out-wscl-msg-1",
      targetHandle: "ws-client-listen-in-wscl-page-1",
    });
  });
});
