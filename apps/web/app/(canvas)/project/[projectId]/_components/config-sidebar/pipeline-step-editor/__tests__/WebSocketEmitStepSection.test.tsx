import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WebSocketEmitStepSection } from "../WebSocketEmitStepSection";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode, ServiceWebSocketListener } from "@workspace/canvas/types";
import { PipelineStepDraft } from "../types";

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <div data-testid="mock-select" data-value={value}>
      <select
        aria-label="mock-select"
        value={value}
        onChange={(e) => onValueChange?.(e.target.value)}
      >
        <option value="__none__">__none__</option>
        <option value="__create_emitter__">__create_emitter__</option>
        <option value="ws-1">ws-1</option>
      </select>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <option value={value}>{children}</option>
  ),
}));

vi.mock("../reference-connections/webSocketEmitConnection", () => ({
  cleanupWebSocketEmitConnection: vi.fn(),
  ensureWebSocketEmitConnection: vi.fn(),
}));

describe("WebSocketEmitStepSection", () => {
  const wsNode: BackendNode = {
    id: "ws-1",
    type: "websocket",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "WebSocket",
      engine: "socket.io",
      attachMode: "attach",
      hostServiceNodeId: "svc-1",
      emitters: [],
      listeners: [],
    },
  };

  const baseStep: PipelineStepDraft = {
    id: "step-1",
    name: "Emit Event",
    type: "websocket_emit",
    enabled: true,
    inputBindings: [],
    outputVariable: "emitResult",
  };

  const webSocketListener: ServiceWebSocketListener = {
    id: "wsl-1",
    name: "chat.send",
    engine: "socket.io",
    listenerMode: "on",
    websocketNodeId: "ws-1",
    websocketListenerId: "wsl-1",
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [wsNode],
      edges: [],
    });
  });

  it("shows New Node outside WebSocketNode event handler and Create New Emitter under Select emitter", () => {
    const onChange = vi.fn();
    render(
      <WebSocketEmitStepSection
        step={baseStep}
        allNodes={[wsNode]}
        serviceNodeId="svc-1"
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("button", { name: /New Node/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Create New Emitter/i })).toBeTruthy();
  });

  it("hides New Node inside WebSocketNode event handler and creates a new Socket.IO server emitter under Select emitter", () => {
    const onChange = vi.fn();
    render(
      <WebSocketEmitStepSection
        step={baseStep}
        allNodes={[wsNode]}
        serviceNodeId="svc-1"
        webSocketListener={webSocketListener}
        onChange={onChange}
      />,
    );

    expect(screen.queryByRole("button", { name: /New Node/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Create New Emitter/i }));

    const input = screen.getByPlaceholderText(/New Socket\.IO server emitter name/i);
    fireEvent.change(input, { target: { value: "message.sent" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create$/i }));

    const updatedWsNode = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-1");
    expect(updatedWsNode?.data?.emitters).toHaveLength(1);
    expect(updatedWsNode?.data?.emitters?.[0]?.name).toBe("message.sent");
    expect(updatedWsNode?.data?.emitters?.[0]?.socketIo?.scope).toBe("io");

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        websocketNodeId: "ws-1",
        websocketResourceId: updatedWsNode?.data?.emitters?.[0]?.id,
        name: "Emit message.sent",
      }),
    );
  });

  it("renders Client Event Handlers on selected emitter and creates a paired client listener", () => {
    const wsWithEmitter: BackendNode = {
      ...wsNode,
      data: {
        ...wsNode.data,
        emitters: [
          {
            id: "em-1",
            name: "Notify Client",
            eventNames: ["notify.client"],
            action: "emit",
          },
        ],
        clientListeners: [],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [wsWithEmitter],
      edges: [],
      activeConfigItem: null,
    });

    render(
      <WebSocketEmitStepSection
        step={{
          ...baseStep,
          websocketNodeId: "ws-1",
          websocketResourceId: "em-1",
        }}
        allNodes={[wsWithEmitter]}
        serviceNodeId="svc-1"
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Client Event Handlers")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Create Client Listener" }),
    );

    const state = useBackendCanvasStore.getState();
    const updatedWsNode = state.nodes.find((n) => n.id === "ws-1");
    expect(updatedWsNode?.data?.clientListeners).toHaveLength(1);
    const created = updatedWsNode?.data?.clientListeners?.[0];
    expect(created?.name).toBe("Handle Notify Client");
    expect(created?.eventName).toBe("notify.client");
    expect(created?.sourceEmitterId).toBe("em-1");
    expect(state.activeConfigItem).toEqual({
      type: "webSocketEvent",
      id: created?.id,
      nodeId: "ws-1",
      sectionId: "clientListener",
    });
  });
});
