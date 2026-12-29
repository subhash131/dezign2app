import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { ReactFlowProvider, type NodeProps } from "@xyflow/react";
import type { BackendNode } from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { WebSocketNode } from "../WebSocketNode";

describe("WebSocketNode directional client/server handles", () => {
  const wsNode: BackendNode = {
    id: "ws-slack",
    type: "websocket",
    position: { x: 200, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Slack Realtime Socket",
      engine: "socket.io",
      attachMode: "attach",
      clientEmitters: [{ id: "ce-join", name: "channel.join", action: "emit" }],
      clientListeners: [
        { id: "cl-msg", name: "message.new", listenerMode: "on" },
      ],
      emitters: [{ id: "em-msg", name: "message.new", action: "emit" }],
      listeners: [{ id: "ls-join", name: "channel.join", listenerMode: "on" }],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [wsNode],
      edges: [],
      endpoints: [],
      events: [],
      activeConfigItem: null,
    });
  });

  it("places client handles strictly on the left and server handles strictly on the right", () => {
    const props = {
      id: "ws-slack",
      data: wsNode.data,
      selected: false,
    } as unknown as NodeProps<BackendNode>;

    const { container, getAllByText } = render(
      <ReactFlowProvider>
        <WebSocketNode {...props} />
      </ReactFlowProvider>,
    );

    // Client emitter: left target ONLY
    const ceIn = container.querySelector('[data-handleid="ws-client-emit-in-ce-join"]');
    expect(ceIn).not.toBeNull();
    expect(ceIn?.getAttribute("data-handlepos")).toBe("left");
    expect(
      container.querySelector('[data-handleid="ws-client-emit-out-ce-join"]'),
    ).toBeNull();

    // Client consumer: left source ONLY
    const clOut = container.querySelector('[data-handleid="ws-client-listen-out-cl-msg"]');
    expect(clOut).not.toBeNull();
    expect(clOut?.getAttribute("data-handlepos")).toBe("left");
    expect(
      container.querySelector('[data-handleid="ws-client-listen-in-cl-msg"]'),
    ).toBeNull();

    // Server emitter: right target ONLY
    const emIn = container.querySelector('[data-handleid="ws-emit-in-em-msg"]');
    expect(emIn).not.toBeNull();
    expect(emIn?.getAttribute("data-handlepos")).toBe("right");
    expect(
      container.querySelector('[data-handleid="ws-emit-out-em-msg"]'),
    ).toBeNull();

    // Server consumer: right source ONLY
    const lsOut = container.querySelector('[data-handleid="ws-listen-out-ls-join"]');
    expect(lsOut).not.toBeNull();
    expect(lsOut?.getAttribute("data-handlepos")).toBe("right");
    expect(
      container.querySelector('[data-handleid="ws-listen-in-ls-join"]'),
    ).toBeNull();

    // Node-level ws-node-in on right (server side)
    const wsNodeIn = container.querySelector('[data-handleid="ws-node-in"]');
    expect(wsNodeIn?.getAttribute("data-handlepos")).toBe("right");

    // Inline client <-> server pairing badges
    expect(getAllByText("→ srv").length).toBe(1);
    expect(getAllByText("← cli").length).toBe(1);
    expect(getAllByText("→ cli").length).toBe(1);
    expect(getAllByText("← srv").length).toBe(1);
  });
});
