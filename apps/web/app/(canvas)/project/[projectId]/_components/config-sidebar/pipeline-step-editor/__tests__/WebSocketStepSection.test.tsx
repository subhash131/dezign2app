import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WebSocketStepSection } from "../WebSocketStepSection";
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
        <option value="__custom__">__custom__</option>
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

vi.mock("../push-to-client", () => ({
  PushToClientTargetSelector: () => <div data-testid="target-selector" />,
  PushToClientWebSocketSection: () => <div data-testid="ws-section" />,
  PushToClientEventRoomMappings: () => <div data-testid="event-room-mappings" />,
}));

describe("WebSocketStepSection", () => {
  const wsNode: BackendNode = {
    id: "ws-1",
    type: "websocket",
    position: { x: 0, y: 0 },
    data: {
      label: "Chat Socket",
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
    type: "websocket",
    enabled: true,
    inputBindings: [],
    outputVariable: "wsResult",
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

  it("shows New Node button when not inside a WebSocketNode event handler", () => {
    const onChange = vi.fn();
    render(
      <WebSocketStepSection
        step={baseStep}
        allNodes={[wsNode]}
        allEdges={[]}
        serviceNodeId="svc-1"
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("button", { name: /New Node/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /New Server Emitter/i })).toBeNull();
  });

  it("asks to create a new Socket.IO server emitter when inside a WebSocketNode event handler", () => {
    const onChange = vi.fn();
    render(
      <WebSocketStepSection
        step={baseStep}
        allNodes={[wsNode]}
        allEdges={[]}
        serviceNodeId="svc-1"
        webSocketListener={webSocketListener}
        onChange={onChange}
      />,
    );

    expect(screen.queryByRole("button", { name: /New Node/i })).toBeNull();
    const newEmitterBtn = screen.getByRole("button", { name: /New Server Emitter/i });
    fireEvent.click(newEmitterBtn);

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
        clientDeliveryEventName: "message.sent",
        clientDeliveryProtocol: "WEBSOCKET",
      }),
    );
  });
});
