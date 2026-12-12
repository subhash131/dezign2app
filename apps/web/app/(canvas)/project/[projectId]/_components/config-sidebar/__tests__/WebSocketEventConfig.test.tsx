import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WebSocketEventConfig } from "../WebSocketEventConfig";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode } from "@/types/canvas";

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
  PopoverContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@workspace/ui/components/combobox", () => ({
  Combobox: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string | null) => void;
  }) => (
    <div data-testid="combobox" data-value={value}>
      <input
        aria-label="mock-combobox-input"
        value={value || ""}
        onChange={(e) => onValueChange?.(e.target.value)}
      />
      {children}
    </div>
  ),
  ComboboxInput: () => null,
  ComboboxContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ComboboxList: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ComboboxItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => <div data-value={value}>{children}</div>,
  ComboboxEmpty: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("../TypeCombobox", () => ({
  TypeCombobox: ({
    value,
    onValueChange,
  }: {
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <input
      aria-label="mock-type-combobox"
      value={value || "string"}
      onChange={(e) => onValueChange?.(e.target.value)}
    />
  ),
}));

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
        <option value="io">io</option>
        <option value="socket">socket</option>
        <option value="emit">emit</option>
        <option value="emitWithAck">emitWithAck</option>
        <option value="broadcast">broadcast</option>
        <option value="__custom__">__custom__</option>
        <option value="client-em-join">client-em-join</option>
      </select>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => (
    <span>{placeholder}</span>
  ),
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => <div data-value={value}>{children}</div>,
}));

vi.mock("@workspace/ui/components/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
  }: {
    checked?: boolean;
    onCheckedChange?: (c: boolean) => void;
  }) => (
    <input
      type="checkbox"
      checked={Boolean(checked)}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
    />
  ),
}));

describe("WebSocketEventConfig (Emitter)", () => {
  const wsNode: BackendNode = {
    id: "ws-node-1",
    type: "websocket",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "ChatHub",
      engine: "socket.io",
      emitters: [
        {
          id: "em-1",
          name: "chat.message",
          action: "emit",
          rooms: ["input.roomId"],
          payloadSchema: {
            id: "schema-1",
            fields: [
              { id: "f-1", name: "roomId", type: "string", required: true },
              { id: "f-2", name: "text", type: "string", required: true },
            ],
          },
        },
      ],
      listeners: [],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [structuredClone(wsNode)],
      edges: [],
    });
  });

  it("renders Input Fields above full Socket.IO step controls (Presets, Events, Rooms, Call Preview, Mappings)", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    const inputHeader = screen.getByText("Input Fields (2)");
    const presetsHeader = screen.getByText("Socket.IO v4 Presets");
    const eventsHeader = screen.getByText("Events (1)");
    const roomsHeader = screen.getByText("Target Rooms (1)");
    const mappingsHeader = screen.getByText("Event & Room Client Mappings");
    const previewHeader = screen.getByText("Socket.IO Call Preview");

    expect(
      inputHeader.compareDocumentPosition(presetsHeader) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(eventsHeader).toBeDefined();
    expect(roomsHeader).toBeDefined();
    expect(mappingsHeader).toBeDefined();
    expect(previewHeader).toBeDefined();
    expect(screen.getAllByText(/Configured Input Fields/i).length).toBeGreaterThanOrEqual(1);
  });

  it("supports adding Events, Rooms, applying Presets, and syncing emitter.socketIo", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    // Add a second event via + Event
    fireEvent.click(screen.getByRole("button", { name: "Event" }));
    // Add a second room via + Room
    fireEvent.click(screen.getByRole("button", { name: "Room" }));
    // Apply "Volatile" preset
    fireEvent.click(screen.getByRole("button", { name: "Volatile" }));

    const updatedEmitter = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-1")?.data?.emitters?.[0];

    expect(updatedEmitter?.eventNames).toEqual(["chat.message", ""]);
    expect(updatedEmitter?.rooms).toEqual(["input.roomId", ""]);
    expect(updatedEmitter?.deliveryOptions?.volatile).toBe(true);
    expect(updatedEmitter?.socketIo?.volatile).toBe(true);
    expect(updatedEmitter?.socketIo?.compress).toBe(false);
  });

  it("supports adding per-event client target mappings", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    const updatedEmitter = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-1")?.data?.emitters?.[0];
    expect(updatedEmitter?.targetMappings).toHaveLength(1);
    expect(updatedEmitter?.targetMappings?.[0]?.eventName).toBe("chat.message");
  });
});

describe("WebSocketEventConfig (Consumer)", () => {
  const wsNode: BackendNode = {
    id: "ws-node-2",
    type: "websocket",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "RoomHub",
      engine: "socket.io",
      emitters: [],
      clientEmitters: [
        {
          id: "client-em-join",
          name: "room.join",
          action: "join",
          rooms: ["room_id"],
          payloadSchema: {
            id: "schema-join",
            fields: [
              { id: "f-room", name: "room_id", type: "string", required: true },
            ],
          },
        },
      ],
      listeners: [
        {
          id: "wsl-1",
          name: "",
          listenerMode: "on",
        },
      ],
      clientListeners: [],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [structuredClone(wsNode)],
      edges: [],
    });
  });

  it("lists client emitters in Server Consumer dropdown, keeps pipeline steps blank, and renders PipelineStepEditor", () => {
    render(
      <WebSocketEventConfig
        id="wsl-1"
        nodeId="ws-node-2"
        sectionId="listener"
      />,
    );

    expect(screen.getByText("Source Client Emitter (optional)")).toBeDefined();
    expect(screen.getByText(/room\.join \(join\) @room_id/)).toBeDefined();
    expect(screen.getByText("On Event Handling (Pipeline Steps)")).toBeDefined();

    const selects = screen.getAllByLabelText("mock-select");
    fireEvent.change(selects[0]!, { target: { value: "client-em-join" } });

    const updatedListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0];

    expect(updatedListener?.sourceEmitterId).toBe("client-em-join");
    expect(updatedListener?.name).toBe("room.join");
    expect(updatedListener?.rooms).toEqual(["room_id"]);
    expect(updatedListener?.payloadSchema?.fields?.[0]?.name).toBe("room_id");
    expect(updatedListener?.pipelineSteps).toBeUndefined();
  });
});
