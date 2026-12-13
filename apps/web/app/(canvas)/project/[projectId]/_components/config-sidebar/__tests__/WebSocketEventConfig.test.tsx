import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  WebSocketClientEmitterConfig,
  WebSocketClientListenerConfig,
  WebSocketEventConfig,
  WebSocketServerEmitterConfig,
  WebSocketServerListenerConfig,
} from "../WebSocketEventConfig";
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
    items,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string | { value: string; label: string } | null;
    items?: Array<{ value: string; label: string }>;
    onValueChange?: (val: unknown) => void;
  }) => {
    const strVal =
      value && typeof value === "object" && "value" in value
        ? value.value
        : (value ?? "");
    return (
      <div data-testid="combobox" data-value={strVal}>
        <input
          aria-label="mock-combobox-input"
          value={strVal}
          onChange={(e) => {
            const next = e.target.value;
            if (Array.isArray(items)) {
              const found = items.find((it) => it.value === next);
              onValueChange?.(found || { value: next, label: next });
            } else {
              onValueChange?.(next);
            }
          }}
        />
        {Array.isArray(items) && (
          <div data-testid="mock-combobox-items">
            {items.map((it) => (
              <span key={it.value}>{it.label}</span>
            ))}
          </div>
        )}
        {children}
      </div>
    );
  },
  ComboboxInput: () => null,
  ComboboxContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  ComboboxList: ({ children }: { children?: React.ReactNode | ((item: unknown) => React.ReactNode) }) => (
    <div>{typeof children === "function" ? null : children}</div>
  ),
  ComboboxItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => <div data-value={String(value)}>{children}</div>,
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
        <option value="client">client</option>
        <option value="connect">connect</option>
        <option value="close">close</option>
        <option value="emit">emit</option>
        <option value="emitWithAck">emitWithAck</option>
        <option value="broadcast">broadcast</option>
        <option value="join">join</option>
        <option value="__custom__">__custom__</option>
        <option value="client-em-join">client-em-join</option>
        <option value="srv-em-chat">srv-em-chat</option>
        <option value="on">on</option>
        <option value="once">once</option>
        <option value="connect_error">connect_error</option>
        <option value="ioOn">ioOn</option>
        <option value="ioOnce">ioOnce</option>
        <option value="reconnect_attempt">reconnect_attempt</option>
        <option value="reconnect_error">reconnect_error</option>
        <option value="connection">connection</option>
        <option value="disconnect">disconnect</option>
        <option value="disconnecting">disconnecting</option>
        <option value="new_namespace">new_namespace</option>
        <option value="listening">listening</option>
        <option value="headers">headers</option>
        <option value="wsClientError">wsClientError</option>
        <option value="wssClose">wssClose</option>
        <option value="wssError">wssError</option>
        <option value="message">message</option>
        <option value="open">open</option>
        <option value="error">error</option>
        <option value="ping">ping</option>
        <option value="pong">pong</option>
        <option value="upgrade">upgrade</option>
        <option value="unexpected-response">unexpected-response</option>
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
  SelectGroup: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectLabel: ({ children }: { children?: React.ReactNode }) => (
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
    "aria-label": ariaLabel,
  }: {
    checked?: boolean;
    onCheckedChange?: (c: boolean) => void;
    "aria-label"?: string;
  }) => (
    <input
      type="checkbox"
      aria-label={ariaLabel}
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
          eventNames: ["chat.message"],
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
    expect(screen.getAllByText("string | string[]").length).toBe(2);

    const eventInfoBtn = screen.getByRole("button", {
      name: "Explain event mapping types",
    });
    fireEvent.click(eventInfoBtn);
    expect(screen.getByText("Event Mapping (string or string[])")).toBeDefined();

    const roomInfoBtn = screen.getByRole("button", {
      name: "Explain room mapping types",
    });
    fireEvent.click(roomInfoBtn);
    expect(screen.getByText("Room Mapping (string or string[])")).toBeDefined();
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

  it("treats emitter title as heading without overwriting eventNames", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    const titleBtn = screen.getByTitle("Click to rename");
    fireEvent.click(titleBtn);
    const input = screen.getAllByDisplayValue("chat.message")[0]!;
    fireEvent.change(input, { target: { value: "Notify Chat Room" } });
    fireEvent.blur(input);

    const updatedEmitter = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-1")?.data?.emitters?.[0];

    expect(updatedEmitter?.name).toBe("Notify Chat Room");
    expect(updatedEmitter?.eventNames).toEqual(["chat.message"]);
  });

  it("does not map emitter title to eventNames and shows an error when event name is blank", () => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          ...structuredClone(wsNode),
          data: {
            ...structuredClone(wsNode.data),
            emitters: [
              {
                id: "em-blank",
                name: "Notify Room",
                action: "emit",
              },
            ],
          },
        },
      ],
      edges: [],
    });

    render(
      <WebSocketEventConfig
        id="em-blank"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    expect(screen.getByText("Events (0)")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("Event name is required.");

    fireEvent.click(screen.getByRole("button", { name: "Event" }));
    expect(screen.getByText("Event name cannot be blank.")).toBeDefined();
  });

  it("formats inline event names and validates inline event arrays", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    const eventInput = screen.getByDisplayValue("chat.message");
    fireEvent.change(eventInput, { target: { value: "event name" } });
    fireEvent.blur(eventInput);

    let updatedEmitter = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-1")?.data?.emitters?.[0];
    expect(updatedEmitter?.eventNames).toEqual(["event.name"]);

    fireEvent.change(eventInput, {
      target: { value: '["event name1", "event name2"]' },
    });
    fireEvent.blur(eventInput);

    updatedEmitter = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-1")?.data?.emitters?.[0];
    expect(updatedEmitter?.eventNames).toEqual(["event.name1", "event.name2"]);

    const firstArrayInput = screen.getByDisplayValue("event.name1");
    fireEvent.change(firstArrayInput, { target: { value: '["bad", 123]' } });
    fireEvent.blur(firstArrayInput);
    expect(
      screen.getByText(/Invalid event array/i),
    ).toBeDefined();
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

  it("exposes Server Function Registry grouped by purpose for server emitter", () => {
    render(
      <WebSocketEventConfig
        id="em-1"
        nodeId="ws-node-1"
        sectionId="emitter"
      />,
    );

    expect(screen.getByText("Server Function")).toBeDefined();
    expect(screen.getByText("Connection Management")).toBeDefined();
    expect(screen.getByText("Event Communication")).toBeDefined();
    expect(screen.getByText("Room Management")).toBeDefined();
    expect(screen.getByText("Broadcasting")).toBeDefined();
    expect(screen.getByText("socket.join(room)")).toBeDefined();
    expect(screen.getByText("socket.broadcast.emit()")).toBeDefined();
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
      serverConfig: {
        namespaces: ["/chat", "/admin"],
      },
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
    expect(updatedListener?.defaultRoomsEnabled).toBe(true);
    expect(updatedListener?.rooms).toEqual(["room_id"]);
    expect(updatedListener?.payloadSchema?.fields?.[0]?.name).toBe("room_id");
    expect(updatedListener?.pipelineSteps).toBeUndefined();
  });

  it("toggles Default Rooms on/off and supports adding dynamic room mappings", () => {
    render(
      <WebSocketEventConfig
        id="wsl-1"
        nodeId="ws-node-2"
        sectionId="listener"
      />,
    );

    const payloadHeader = screen.getByText("Expected Payload Schema (0)");
    const roomsLabel = screen.getByText("Default Rooms", { selector: "label" });
    expect(
      payloadHeader.compareDocumentPosition(roomsLabel) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const toggle = screen.getByLabelText("Enable Default Rooms") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Room" })).toBeNull();

    // Enable Default Rooms
    fireEvent.click(toggle);
    expect(
      useBackendCanvasStore
        .getState()
        .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0]
        ?.defaultRoomsEnabled,
    ).toBe(true);

    // Add a room mapping row
    fireEvent.click(screen.getByRole("button", { name: "Room" }));
    expect(
      useBackendCanvasStore
        .getState()
        .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0]?.rooms,
    ).toEqual([""]);

    // Disable Default Rooms clears rooms
    fireEvent.click(screen.getByLabelText("Enable Default Rooms"));
    const afterDisable = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0];
    expect(afterDisable?.defaultRoomsEnabled).toBe(false);
    expect(afterDisable?.rooms).toBeUndefined();
  });

  it("populates Namespace combobox from serverConfig.namespaces and updates listener.namespace", () => {
    render(
      <WebSocketEventConfig
        id="wsl-1"
        nodeId="ws-node-2"
        sectionId="listener"
      />,
    );

    expect(screen.getByText("/chat")).toBeDefined();
    expect(screen.getByText("/admin")).toBeDefined();

    const comboboxInputs = screen.getAllByLabelText("mock-combobox-input");
    fireEvent.change(comboboxInputs[0]!, { target: { value: "/chat" } });

    const updatedListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0];
    expect(updatedListener?.namespace).toBe("/chat");

    fireEvent.change(comboboxInputs[0]!, { target: { value: "/" } });
    const resetListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-2")?.data?.listeners?.[0];
    expect(resetListener?.namespace).toBeUndefined();
  });

  it("exposes only Client Function Registry options for clientEmitter and hides server-only room functions", () => {
    render(
      <WebSocketEventConfig
        id="client-em-join"
        nodeId="ws-node-2"
        sectionId="clientEmitter"
      />,
    );

    expect(screen.getByText("Client Function")).toBeDefined();
    expect(screen.getByText("Connection Management")).toBeDefined();
    expect(screen.getByText("Event Communication")).toBeDefined();
    expect(screen.getByText("socket.connect()")).toBeDefined();
    expect(screen.getByText("socket.close()")).toBeDefined();
    expect(screen.getByText("socket.emit(event, data)")).toBeDefined();

    // Server-only categories & functions must not appear on clientEmitter
    expect(screen.queryByText("Room Management")).toBeNull();
    expect(screen.queryByText("Broadcasting")).toBeNull();
    expect(screen.queryByText("socket.join(room)")).toBeNull();
    expect(screen.queryByText("socket.broadcast.emit()")).toBeNull();
    expect(screen.queryByText("io.fetchSockets()")).toBeNull();
    expect(screen.getByText("io(url, options)")).toBeDefined();
    expect(screen.getByText("new Manager(url, options)")).toBeDefined();
    expect(screen.getByText("manager.socket(nsp, options)")).toBeDefined();
    expect(screen.getByText("socket.io.open()")).toBeDefined();
    expect(screen.getByText("socket.open()")).toBeDefined();
  });

  it("renders explicit io(url, options) connection configuration and updates call preview", () => {
    useBackendCanvasStore.setState({
      nodes: [
        {
          id: "svc-ws-1",
          type: "service",
          position: { x: 0, y: 0 },
          fractionalIndex: "a0",
          data: {
            label: "Realtime API",
            port: "4000",
          },
        } as BackendNode,
        {
          id: "ws-node-io",
          type: "websocket",
          position: { x: 0, y: 0 },
          fractionalIndex: "a1",
          data: {
            label: "InitHub",
            engine: "socket.io",
            hostServiceNodeId: "svc-ws-1",
            serverConfig: {
              namespaces: ["/", "/chat"],
            },
            clientEmitters: [
              {
                id: "client-em-io",
                name: "init connection",
                action: "io",
                namespace: "/chat",
                socketIo: {
                  scope: "client",
                  action: "io",
                  namespace: "/chat",
                  client: {
                    urlOverride: "http://localhost:3001",
                    path: "/ws",
                    autoConnect: false,
                    authBindings: { token: "input.token" },
                  },
                },
              },
            ],
          },
        } as BackendNode,
      ],
      edges: [],
    });

    render(
      <WebSocketEventConfig
        id="client-em-io"
        nodeId="ws-node-io"
        sectionId="clientEmitter"
      />,
    );

    expect(screen.getByText(/Connection Configuration/i)).toBeDefined();
    expect(screen.getByText(/Realtime API \(http:\/\/localhost:4000\)/)).toBeDefined();
    expect(screen.getByDisplayValue("http://localhost:3001")).toBeDefined();
    expect(screen.getByDisplayValue("/ws")).toBeDefined();
    expect(
      screen.getByText(/const socket = io\("http:\/\/localhost:3001\/chat"/),
    ).toBeDefined();
    expect(screen.getByText(/autoConnect: false/)).toBeDefined();
    expect(screen.getByText(/path: "\/ws"/)).toBeDefined();
    expect(screen.queryByText(/Connection & Error Handling/i)).toBeNull();
  });
});

describe("Dedicated Server & Client Emitter/Listener WebSocket Configs", () => {
  const wsNode: BackendNode = {
    id: "ws-node-dedicated",
    type: "websocket",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "SplitHub",
      engine: "socket.io",
      emitters: [
        {
          id: "srv-em-1",
          name: "server.notify",
          action: "emit",
        },
      ],
      listeners: [
        {
          id: "srv-ls-1",
          name: "client.ping",
          listenerMode: "on",
        },
      ],
      clientEmitters: [
        {
          id: "cli-em-1",
          name: "client.ping",
          action: "emit",
        },
      ],
      clientListeners: [
        {
          id: "cli-ls-1",
          name: "server.notify",
          listenerMode: "on",
        },
      ],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [structuredClone(wsNode)],
      edges: [],
    });
  });

  it("renders WebSocketServerEmitterConfig and WebSocketServerListenerConfig directly", () => {
    const { rerender } = render(
      <WebSocketServerEmitterConfig
        id="srv-em-1"
        nodeId="ws-node-dedicated"
      />,
    );
    expect(screen.getByText("SERVER EMITTER")).toBeDefined();
    expect(screen.getByText("Server Function")).toBeDefined();

    rerender(
      <WebSocketServerListenerConfig
        id="srv-ls-1"
        nodeId="ws-node-dedicated"
      />,
    );
    expect(screen.getByText("SERVER CONSUMER")).toBeDefined();
    expect(screen.getByText("Source Client Emitter (optional)")).toBeDefined();
  });

  it("renders WebSocketClientEmitterConfig and WebSocketClientListenerConfig directly", () => {
    const { rerender } = render(
      <WebSocketClientEmitterConfig
        id="cli-em-1"
        nodeId="ws-node-dedicated"
      />,
    );
    expect(screen.getByText("CLIENT EMITTER")).toBeDefined();
    expect(screen.getByText("Client Function")).toBeDefined();
    expect(screen.queryByText("Event & Room Client Mappings")).toBeNull();

    rerender(
      <WebSocketClientListenerConfig
        id="cli-ls-1"
        nodeId="ws-node-dedicated"
      />,
    );
    expect(screen.getByText("CLIENT CONSUMER")).toBeDefined();
    expect(screen.getByText("Source Server Emitter (optional)")).toBeDefined();
  });

  it("toggles array [] on input field types in WebSocketEventConfig", () => {
    const emitterNode: BackendNode = {
      id: "ws-node-array",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ArrayHub",
        engine: "socket.io",
        emitters: [
          {
            id: "em-arr-1",
            name: "tags.update",
            eventNames: ["tags.update"],
            action: "emit",
            payloadSchema: {
              id: "schema-arr-1",
              fields: [
                { id: "f-arr-1", name: "tags", type: "string", required: true },
              ],
            },
          },
        ],
        listeners: [],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [structuredClone(emitterNode)],
      edges: [],
    });

    render(
      <WebSocketEventConfig
        id="em-arr-1"
        nodeId="ws-node-array"
        sectionId="emitter"
      />,
    );

    const arrayBtn = screen.getByRole("button", {
      name: /single type \(click to make array \[\]\)/i,
    });
    expect(arrayBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(arrayBtn);

    let updatedField = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-array")
      ?.data?.emitters?.[0]?.payloadSchema?.fields?.[0];
    expect(updatedField?.type).toBe("string[]");
    expect(updatedField?.isArray).toBe(true);

    const activeArrayBtn = screen.getByRole("button", {
      name: /array active \(click to make single\)/i,
    });
    expect(activeArrayBtn.getAttribute("aria-pressed")).toBe("true");

    const typeInput = screen.getByLabelText("mock-type-combobox");
    expect((typeInput as HTMLInputElement).value).toBe("string");

    fireEvent.change(typeInput, { target: { value: "number" } });
    updatedField = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-array")
      ?.data?.emitters?.[0]?.payloadSchema?.fields?.[0];
    expect(updatedField?.type).toBe("number[]");
    expect(updatedField?.isArray).toBe(true);

    fireEvent.click(
      screen.getByRole("button", {
        name: /array active \(click to make single\)/i,
      }),
    );
    updatedField = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-array")
      ?.data?.emitters?.[0]?.payloadSchema?.fields?.[0];
    expect(updatedField?.type).toBe("number");
    expect(updatedField?.isArray).toBe(false);
  });

  it("decouples consumer title and eventName without replacing spaces with dots", () => {
    const decoupledNode: BackendNode = {
      id: "ws-node-decoupled",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "DecoupledHub",
        engine: "socket.io",
        emitters: [
          {
            id: "srv-em-chat",
            name: "Broadcast Chat",
            eventNames: ["chat.message"],
            action: "emit",
          },
        ],
        listeners: [
          {
            id: "srv-ls-chat",
            name: "Handle Typing",
            eventName: "typing.start",
            listenerMode: "on",
          },
        ],
        clientListeners: [
          {
            id: "cli-ls-chat",
            name: "Receive Chat",
            listenerMode: "on",
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [structuredClone(decoupledNode)],
      edges: [],
    });

    const { rerender } = render(
      <WebSocketServerListenerConfig
        id="srv-ls-chat"
        nodeId="ws-node-decoupled"
      />,
    );

    // Edit title with spaces -> preserved without dot formatting, eventName unchanged
    fireEvent.click(screen.getByText("Handle Typing"));
    const titleInput = screen.getByDisplayValue("Handle Typing");
    fireEvent.change(titleInput, { target: { value: "Handle User Typing" } });
    fireEvent.blur(titleInput);

    let srvListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-decoupled")?.data?.listeners?.[0];
    expect(srvListener?.name).toBe("Handle User Typing");
    expect(srvListener?.eventName).toBe("typing.start");

    // Edit eventName with spaces -> preserved without dot formatting, title unchanged
    const eventInput = screen.getByPlaceholderText("e.g. typing.start");
    fireEvent.change(eventInput, { target: { value: "typing event" } });
    fireEvent.blur(eventInput);

    srvListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-decoupled")?.data?.listeners?.[0];
    expect(srvListener?.name).toBe("Handle User Typing");
    expect(srvListener?.eventName).toBe("typing event");

    // Client consumer: selecting source emitter updates eventName without overwriting custom title
    rerender(
      <WebSocketClientListenerConfig
        id="cli-ls-chat"
        nodeId="ws-node-decoupled"
      />,
    );

    const selects = screen.getAllByLabelText("mock-select");
    fireEvent.change(selects[0]!, { target: { value: "srv-em-chat" } });

    const cliListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-decoupled")
      ?.data?.clientListeners?.[0];
    expect(cliListener?.name).toBe("Receive Chat");
    expect(cliListener?.eventName).toBe("chat.message");
  });

  it("exposes grouped socket and socket.io (Manager) event listeners on client listeners and updates signature/eventName", () => {
    render(
      <WebSocketEventConfig
        id="cli-ls-1"
        nodeId="ws-node-dedicated"
        sectionId="clientListener"
      />,
    );

    // Both socket.* and socket.io.* (Manager) listener groups and modes are present
    expect(screen.getByText("Socket Listeners (socket.*)")).toBeDefined();
    expect(screen.getByText("Socket Events (socket.on)")).toBeDefined();
    expect(screen.getByText("IO / Manager Listeners (socket.io.*)")).toBeDefined();
    expect(screen.getByText("IO / Manager Events (socket.io.on)")).toBeDefined();
    expect(screen.getByText("socket.io.on(event)")).toBeDefined();
    expect(screen.getByText("socket.io.once(event)")).toBeDefined();
    expect(screen.getByText("socket.io.off(event)")).toBeDefined();
    expect(screen.getByText("socket.io.removeAllListeners()")).toBeDefined();
    expect(screen.getByText('socket.io.on("reconnect_attempt")')).toBeDefined();
    expect(screen.getByText('socket.io.on("reconnect_error")')).toBeDefined();
    expect(screen.getByText('socket.io.on("reconnect_failed")')).toBeDefined();
    expect(screen.getByText('socket.io.on("ping")')).toBeDefined();
    expect(screen.getByText('socket.io.on("open")')).toBeDefined();
    expect(screen.getByText('socket.io.on("close")')).toBeDefined();
    expect(screen.getByText('socket.io.on("packet")')).toBeDefined();

    // Select built-in Manager (io) event listener "reconnect_attempt"
    const selects = screen.getAllByLabelText("mock-select");
    // selects[0] is Source Server Emitter, selects[1] is Listener Mode
    fireEvent.change(selects[1]!, { target: { value: "reconnect_attempt" } });

    let updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.clientListeners?.[0];
    expect(updated?.listenerMode).toBe("reconnect_attempt");
    expect(updated?.eventName).toBe("reconnect_attempt");
    expect(screen.getByText("socket.io")).toBeDefined();
    expect(
      screen.getByText('socket.io.on("reconnect_attempt", (attempt: number) => { ... })'),
    ).toBeDefined();
    expect(screen.queryByText("Source Server Emitter (optional)")).toBeNull();
    expect(screen.queryByText("Acknowledgement Reply")).toBeNull();

    // Switch to custom Manager listener mode "ioOn" -> clears built-in eventName and allows custom input
    const modeSelectAfter = screen.getByLabelText("mock-select");
    fireEvent.change(modeSelectAfter, { target: { value: "ioOn" } });

    updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.clientListeners?.[0];
    expect(updated?.listenerMode).toBe("ioOn");
    expect(updated?.eventName).toBe("");

    const eventInput = screen.getByPlaceholderText("e.g. reconnect_attempt");
    fireEvent.change(eventInput, { target: { value: "custom_mgr_event" } });
    fireEvent.blur(eventInput);

    updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.clientListeners?.[0];
    expect(updated?.eventName).toBe("custom_mgr_event");
    expect(
      screen.getByText('socket.io.on("custom_mgr_event", (payload) => { ... })'),
    ).toBeDefined();
  });

  it("exposes Socket.IO server built-in events (connection, disconnecting, disconnect, error) on server listeners", () => {
    render(
      <WebSocketEventConfig
        id="srv-ls-1"
        nodeId="ws-node-dedicated"
        sectionId="listener"
      />,
    );

    expect(screen.getByText("Socket Listeners (socket.*)")).toBeDefined();
    expect(screen.getByText("Server Events (io.on)")).toBeDefined();
    expect(screen.getByText("Socket Events (socket.on)")).toBeDefined();
    expect(screen.getByText('io.on("connection")')).toBeDefined();
    expect(screen.getByText('io.on("new_namespace")')).toBeDefined();
    expect(screen.getByText('socket.on("disconnect")')).toBeDefined();
    expect(screen.getByText('socket.on("disconnecting")')).toBeDefined();
    expect(screen.getByText('socket.on("error")')).toBeDefined();

    const selects = screen.getAllByLabelText("mock-select");
    // selects[0] is Source Client Emitter, selects[1] is Listener Mode
    fireEvent.change(selects[1]!, { target: { value: "connection" } });

    let updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.listeners?.[0];
    expect(updated?.listenerMode).toBe("connection");
    expect(updated?.eventName).toBe("connection");
    expect(
      screen.getByText(/Socket\.IO Server \(io\) lifecycle listener on/),
    ).toBeDefined();
    expect(
      screen.getByText('io.on("connection", (socket: Socket) => { ... })'),
    ).toBeDefined();
    expect(screen.queryByText("Source Client Emitter (optional)")).toBeNull();
    expect(screen.queryByText("Acknowledgement Reply")).toBeNull();

    // Switch to socket built-in event "disconnecting"
    const modeSelectAfter = screen.getByLabelText("mock-select");
    fireEvent.change(modeSelectAfter, { target: { value: "disconnecting" } });

    updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.listeners?.[0];
    expect(updated?.listenerMode).toBe("disconnecting");
    expect(updated?.eventName).toBe("disconnecting");
    expect(
      screen.getByText('socket.on("disconnecting", (reason: DisconnectReason) => { ... })'),
    ).toBeDefined();

    // Switch back to "on" -> clears built-in eventName
    fireEvent.change(screen.getByLabelText("mock-select"), {
      target: { value: "on" },
    });
    updated = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-dedicated")
      ?.data?.listeners?.[0];
    expect(updated?.listenerMode).toBe("on");
    expect(updated?.eventName).toBe("");
  });

  it("exposes native ws predefined WebSocketServer & WebSocket events when engine is ws", () => {
    const rawWsNode: BackendNode = {
      id: "ws-node-raw",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "RawWsHub",
        engine: "ws",
        listeners: [
          {
            id: "raw-srv-ls-1",
            name: "Handle Connection",
            listenerMode: "on",
          },
        ],
        clientListeners: [
          {
            id: "raw-cli-ls-1",
            name: "Handle Ws Lifecycle",
            listenerMode: "on",
          },
        ],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [structuredClone(rawWsNode)],
      edges: [],
    });

    const { rerender } = render(
      <WebSocketServerListenerConfig
        id="raw-srv-ls-1"
        nodeId="ws-node-raw"
      />,
    );

    // Server shows WebSocketServer (wss) and WebSocket (ws) predefined events, not Socket.IO
    expect(screen.getByText("WebSocket Listeners (ws.*)")).toBeDefined();
    expect(screen.getByText("WebSocketServer Events (wss.on)")).toBeDefined();
    expect(screen.getByText("WebSocket Events (ws.on)")).toBeDefined();
    expect(screen.getByText('wss.on("connection")')).toBeDefined();
    expect(screen.getByText('wss.on("listening")')).toBeDefined();
    expect(screen.getByText('wss.on("headers")')).toBeDefined();
    expect(screen.getByText('wss.on("wsClientError")')).toBeDefined();
    expect(screen.getByText('ws.on("message")')).toBeDefined();
    expect(screen.getByText('ws.on("ping")')).toBeDefined();
    expect(screen.getByText('ws.on("pong")')).toBeDefined();
    expect(screen.queryByText("socket.onAny(*)")).toBeNull();

    // Select wssClose -> builtInEvent resolves to "close" with wss receiver
    const srvSelects = screen.getAllByLabelText("mock-select");
    fireEvent.change(srvSelects[1]!, { target: { value: "wssClose" } });

    const updatedSrv = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-raw")
      ?.data?.listeners?.[0];
    expect(updatedSrv?.listenerMode).toBe("wssClose");
    expect(updatedSrv?.eventName).toBe("close");
    expect(screen.getByText("wss")).toBeDefined();
    expect(screen.getByText('wss.on("close", () => { ... })')).toBeDefined();

    // Client shows ws client predefined events (open, message, close, error, ping, pong, upgrade, unexpected-response)
    rerender(
      <WebSocketClientListenerConfig
        id="raw-cli-ls-1"
        nodeId="ws-node-raw"
      />,
    );

    expect(screen.getByText('ws.on("open")')).toBeDefined();
    expect(screen.getByText('ws.on("message")')).toBeDefined();
    expect(screen.getByText('ws.on("upgrade")')).toBeDefined();
    expect(screen.getByText('ws.on("unexpected-response")')).toBeDefined();
    expect(screen.queryByText("IO / Manager Events (socket.io.on)")).toBeNull();

    const cliSelects = screen.getAllByLabelText("mock-select");
    fireEvent.change(cliSelects[1]!, {
      target: { value: "unexpected-response" },
    });

    const updatedCli = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-raw")
      ?.data?.clientListeners?.[0];
    expect(updatedCli?.listenerMode).toBe("unexpected-response");
    expect(updatedCli?.eventName).toBe("unexpected-response");
    expect(
      screen.getByText(
        'ws.on("unexpected-response", (request: ClientRequest, response: IncomingMessage) => { ... })',
      ),
    ).toBeDefined();
  });

  it("creates and opens paired event and lifecycle listeners directly from Server and Client Emitters", () => {
    const emitterHubNode: BackendNode = {
      id: "ws-node-quick-create",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "QuickHub",
        engine: "socket.io",
        emitters: [
          {
            id: "srv-em-notify",
            name: "Order Updated",
            eventNames: ["order.updated"],
            action: "emit",
            rooms: ["orders"],
            payloadSchema: {
              id: "ps-order",
              fields: [{ id: "f1", name: "orderId", type: "string", required: true }],
            },
          },
        ],
        clientEmitters: [
          {
            id: "cli-em-io",
            name: "init connection",
            action: "io",
            namespace: "/chat",
            socketIo: {
              scope: "client",
              action: "io",
              namespace: "/chat",
            },
          },
        ],
        listeners: [],
        clientListeners: [],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [structuredClone(emitterHubNode)],
      edges: [],
      activeConfigItem: null,
    });

    const { rerender } = render(
      <WebSocketServerEmitterConfig
        id="srv-em-notify"
        nodeId="ws-node-quick-create"
      />,
    );

    expect(screen.getByText("Client Event Handlers")).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Create Client Listener" }),
    );

    let state = useBackendCanvasStore.getState();
    let updatedNode = state.nodes.find((n) => n.id === "ws-node-quick-create");
    expect(updatedNode?.data?.clientListeners).toHaveLength(1);
    const createdClientListener = updatedNode?.data?.clientListeners?.[0];
    expect(createdClientListener?.name).toBe("Handle Order Updated");
    expect(createdClientListener?.eventName).toBe("order.updated");
    expect(createdClientListener?.sourceEmitterId).toBe("srv-em-notify");
    expect(createdClientListener?.rooms).toEqual(["orders"]);
    expect(createdClientListener?.payloadSchema?.fields?.[0]?.name).toBe("orderId");
    expect(state.activeConfigItem).toEqual({
      type: "webSocketEvent",
      id: createdClientListener?.id,
      nodeId: "ws-node-quick-create",
      sectionId: "clientListener",
    });

    // Client emitter with io(url, options) offers Lifecycle Event Handlers
    rerender(
      <WebSocketClientEmitterConfig
        id="cli-em-io"
        nodeId="ws-node-quick-create"
      />,
    );

    expect(screen.getByText("Lifecycle Event Handlers")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Client: connect" }));

    state = useBackendCanvasStore.getState();
    updatedNode = state.nodes.find((n) => n.id === "ws-node-quick-create");
    expect(updatedNode?.data?.clientListeners).toHaveLength(2);
    const connectListener = updatedNode?.data?.clientListeners?.[1];
    expect(connectListener?.listenerMode).toBe("connect");
    expect(connectListener?.eventName).toBe("connect");
    expect(connectListener?.namespace).toBe("/chat");
    expect(state.activeConfigItem).toEqual({
      type: "webSocketEvent",
      id: connectListener?.id,
      nodeId: "ws-node-quick-create",
      sectionId: "clientListener",
    });

    fireEvent.click(screen.getByRole("button", { name: "Server: connection" }));
    state = useBackendCanvasStore.getState();
    updatedNode = state.nodes.find((n) => n.id === "ws-node-quick-create");
    expect(updatedNode?.data?.listeners).toHaveLength(1);
    const serverConnectionListener = updatedNode?.data?.listeners?.[0];
    expect(serverConnectionListener?.listenerMode).toBe("connection");
    expect(serverConnectionListener?.eventName).toBe("connection");
    expect(serverConnectionListener?.namespace).toBe("/chat");
    expect(state.activeConfigItem).toEqual({
      type: "webSocketEvent",
      id: serverConnectionListener?.id,
      nodeId: "ws-node-quick-create",
      sectionId: "listener",
    });

    // Expand to serverSideEmit (creates server listener) & join (creates room.join server listener)
    const extraNode: BackendNode = {
      id: "ws-node-extra-emitters",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "ExtraHub",
        engine: "socket.io",
        emitters: [
          {
            id: "srv-em-cluster",
            name: "Cluster Sync",
            eventNames: ["cluster.sync"],
            action: "serverSideEmit",
          },
        ],
        clientEmitters: [
          {
            id: "cli-em-join",
            name: "Join Lobby",
            action: "join",
            rooms: ["lobby"],
          },
        ],
        listeners: [],
        clientListeners: [],
      },
    };
    useBackendCanvasStore.setState({
      nodes: [structuredClone(extraNode)],
      edges: [],
      activeConfigItem: null,
    });

    rerender(
      <WebSocketServerEmitterConfig
        id="srv-em-cluster"
        nodeId="ws-node-extra-emitters"
      />,
    );
    expect(screen.getByText("Server Event Handlers")).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Create Server Listener" }),
    );
    const clusterListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-extra-emitters")?.data?.listeners?.[0];
    expect(clusterListener?.eventName).toBe("cluster.sync");

    rerender(
      <WebSocketClientEmitterConfig
        id="cli-em-join"
        nodeId="ws-node-extra-emitters"
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Create Server Listener" }),
    );
    const roomListener = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "ws-node-extra-emitters")?.data?.listeners?.[1];
    expect(roomListener?.eventName).toBe("room.join");
    expect(roomListener?.rooms).toEqual(["lobby"]);
  });
});
