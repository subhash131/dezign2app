import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { BackendNode } from "@workspace/canvas/types";
import { AvailableSource, PipelineStepDraft } from "../types";
import { SocketIoServerSection } from "../websocket/SocketIoServerSection";

vi.mock("@workspace/ui/components/popover", () => {
  const Ctx = React.createContext<{ open: boolean; setOpen: (v: boolean) => void }>({
    open: false,
    setOpen: () => {},
  });
  return {
    Popover: ({ children }: { children?: React.ReactNode }) => {
      const [open, setOpen] = React.useState(false);
      return <Ctx.Provider value={{ open, setOpen }}>{children}</Ctx.Provider>;
    },
    PopoverTrigger: ({ children }: { children?: React.ReactNode }) => {
      const { open, setOpen } = React.useContext(Ctx);
      if (React.isValidElement<{ onClick?: () => void }>(children)) {
        return React.cloneElement(children, {
          onClick: () => setOpen(!open),
        });
      }
      return <>{children}</>;
    },
    PopoverContent: ({ children }: { children?: React.ReactNode }) => {
      const { open } = React.useContext(Ctx);
      return open ? <div>{children}</div> : null;
    },
  };
});

vi.mock("@workspace/ui/components/combobox", () => {
  interface MockComboboxItem {
    label?: string;
    value?: string;
    items?: MockComboboxItem[];
  }
  interface MockComboboxCtx {
    items: MockComboboxItem[];
    value?: MockComboboxItem | null;
    onValueChange?: (val: MockComboboxItem) => void;
  }
  const Ctx = React.createContext<MockComboboxCtx>({ items: [] });
  return {
    Combobox: ({
      items = [],
      value,
      onValueChange,
      children,
    }: {
      items?: MockComboboxItem[];
      value?: MockComboboxItem | null;
      onValueChange?: (val: MockComboboxItem) => void;
      children?: React.ReactNode;
    }) => (
      <Ctx.Provider value={{ items, value, onValueChange }}>
        <div>{children}</div>
      </Ctx.Provider>
    ),
    ComboboxInput: ({
      placeholder,
      disabled,
    }: {
      placeholder?: string;
      disabled?: boolean;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <input
          disabled={disabled}
          placeholder={placeholder}
          value={ctx.value?.label || ""}
          readOnly
        />
      );
    },
    ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxEmpty: () => null,
    ComboboxList: ({
      children,
    }: {
      children?: React.ReactNode | ((item: MockComboboxItem) => React.ReactNode);
    }) => {
      const ctx = React.useContext(Ctx);
      const items = ctx.items || [];
      if (typeof children !== "function") return <div>{children}</div>;
      if (items.length > 0 && Array.isArray(items[0]?.items)) {
        return (
          <div>
            {items.map((g) => (
              <React.Fragment key={g.value || "u"}>{children(g)}</React.Fragment>
            ))}
          </div>
        );
      }
      return <div>{items.map((it) => children(it))}</div>;
    },
    ComboboxGroup: ({
      items = [],
      children,
    }: {
      items?: MockComboboxItem[];
      children?: React.ReactNode;
    }) => (
      <div>
        {React.Children.map(children, (child) =>
          React.isValidElement<{ items?: MockComboboxItem[] }>(child) &&
          typeof child.type === "function" &&
          child.type.name === "ComboboxCollection"
            ? React.cloneElement(child, { items })
            : child,
        )}
      </div>
    ),
    ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxCollection: function ComboboxCollection({
      items = [],
      children,
    }: {
      items?: MockComboboxItem[];
      children: (item: MockComboboxItem) => React.ReactNode;
    }) {
      return <>{items.map((it) => children(it))}</>;
    },
    ComboboxItem: ({
      value,
      children,
    }: {
      value: MockComboboxItem;
      children?: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button type="button" onClick={() => ctx.onValueChange?.(value)}>
          {children}
        </button>
      );
    },
  };
});

vi.mock("../BindingSourceEditor", () => ({
  BindingSourceEditor: ({
    binding,
    placeholder,
    onChange,
  }: {
    binding: { argName: string; source: { kind: string; field?: string; value?: unknown } };
    placeholder?: string;
    onChange: (updated: {
      argName: string;
      source: { kind: string; field?: string; value?: unknown; stepId?: string };
    }) => void;
  }) => (
    <div
      data-testid={`binding-editor-${binding.argName}`}
      data-source-kind={binding.source.kind}
      data-source-field={binding.source.field ?? ""}
      data-source-value={String(binding.source.value ?? "")}
      data-placeholder={placeholder}
    >
      <button
        type="button"
        data-testid={`set-step-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "step_output", stepId: "step-1", field: "order" },
          })
        }
      >
        Set Step
      </button>
      <button
        type="button"
        data-testid={`rename-inline-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "inline", value: "order.updated" },
          })
        }
      >
        Rename Inline
      </button>
    </div>
  ),
}));

import { PushToClientWebSocketSection } from "../websocket/PushToClientWebSocketSection";
import { formatSocketIoPreview } from "../websocket/socketIoPresets";

const availableSources: AvailableSource[] = [
  { id: "inline", kind: "inline", label: "Inline Value", paths: [] },
  {
    id: "req_body",
    kind: "req_body",
    label: "Request Body",
    rootVariableName: "body",
    paths: [{ path: "id", type: "string" }],
  },
  {
    id: "step:step-1",
    kind: "step_output",
    stepId: "step-1",
    variableName: "orderResult",
    label: "Step 1 (orderResult)",
    paths: [{ path: "order", type: "object" }],
  },
];

const targetNodes: BackendNode[] = [
  {
    id: "page-orders",
    type: "webPage",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: { label: "/orders" },
  },
];

describe("PushToClientWebSocketSection per-event payload & target", () => {
  it("renders event name, payload editor, and target selector for each event and updates eventPayloads", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-1",
      name: "pushWs",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    expect(screen.getByTestId("binding-editor-event_0")).toBeInTheDocument();
    expect(screen.getByTestId("binding-editor-event_1")).toBeInTheDocument();
    const payloadButtons = screen.getAllByTestId("set-step-payload");
    expect(payloadButtons).toHaveLength(2);
    expect(screen.getAllByText("Target")).toHaveLength(3); // top-level Target + 2 event row Target labels

    fireEvent.click(payloadButtons[0]!);
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventPayloads: {
            "order.created": [
              {
                argName: "payload",
                source: { kind: "step_output", stepId: "step-1", field: "order" },
              },
            ],
          },
        }),
      }),
    );
  });

  it("supports adding individual payload fields per event and migrating eventPayloads on event rename", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-2",
      name: "pushWs",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created"],
        eventPayloads: {
          "order.created": [
            {
              argName: "payload",
              source: { kind: "step_output", stepId: "step-1", field: "order" },
            },
          ],
        },
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /field/i }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventPayloads: {
            "order.created": [
              {
                argName: "payload",
                source: { kind: "step_output", stepId: "step-1", field: "order" },
              },
              {
                argName: "",
                source: { kind: "req_body", field: "" },
              },
            ],
          },
        }),
      }),
    );

    fireEvent.click(screen.getByTestId("rename-inline-event_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventNames: ["order.updated"],
          eventPayloads: {
            "order.updated": [
              {
                argName: "payload",
                source: { kind: "step_output", stepId: "step-1", field: "order" },
              },
            ],
          },
        }),
      }),
    );
  });

  it("formats per-event payloads in Socket.IO call preview", () => {
    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        eventPayloads: {
          "order.created": [
            { argName: "payload", source: { kind: "step_output", stepId: "step-1", field: "order" } },
          ],
          "audit.logged": [
            { argName: "id", source: { kind: "req_body", field: "id" } },
            { argName: "kind", source: { kind: "inline", value: '"audit"' } },
          ],
        },
      },
      "payload",
    );

    expect(preview).toContain('io.emit("order.created", step-1.order)');
    expect(preview).toContain('io.emit("audit.logged", { id: body.id, kind: "audit" })');
  });

  it("renders room name, payload editor, and target selector for each room and updates roomPayloads", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-rooms",
      name: "pushWsRooms",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        rooms: ["room:admins", "room:public"],
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    expect(screen.getByTestId("binding-editor-room_0")).toBeInTheDocument();
    expect(screen.getByTestId("binding-editor-room_1")).toBeInTheDocument();
    // 1 payload editor for event + 2 payload editors for rooms
    const payloadButtons = screen.getAllByTestId("set-step-payload");
    expect(payloadButtons).toHaveLength(3);

    fireEvent.click(payloadButtons[1]!);
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          roomPayloads: {
            "room:admins": [
              {
                argName: "payload",
                source: { kind: "step_output", stepId: "step-1", field: "order" },
              },
            ],
          },
        }),
      }),
    );
  });

  it("formats per-room payloads in Socket.IO call preview", () => {
    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        rooms: ["room:admins", "room:public"],
        roomPayloads: {
          "room:admins": [
            { argName: "admin", source: { kind: "inline", value: "true" } },
          ],
        },
      },
      "payload",
    );

    expect(preview).toContain('io.to("room:admins").emit("order.updated", { admin: true })');
    expect(preview).toContain('io.to("room:public").emit("order.updated", payload)');
  });

  it("renders Delivery Flags & Acknowledgements per event and migrates eventDeliveryOptions on rename", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-per-event-flags",
      name: "pushWsFlags",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        eventDeliveryOptions: {
          "order.created": {
            volatile: true,
          },
        },
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    const flagsButtons = screen.getAllByRole("button", {
      name: /Delivery Flags & Acknowledgements/i,
    });
    expect(flagsButtons).toHaveLength(2);
    expect(within(flagsButtons[0]!).getByText("1 active")).toBeInTheDocument();
    expect(within(flagsButtons[1]!).queryByText(/active/i)).toBeNull();

    // Open second event's Delivery Flags & Acknowledgements and enable Expect Acknowledgement
    fireEvent.click(flagsButtons[1]!);
    const eventFlagSwitches = screen
      .getAllByRole("switch")
      .filter((el) => !(el.getAttribute("aria-label") || "").startsWith("Enable "));
    // Switches inside event #2's opened panel: Volatile, Disable compression, Local node only, Expect Acknowledgement
    fireEvent.click(eventFlagSwitches[eventFlagSwitches.length - 1]!);

    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventDeliveryOptions: {
            "order.created": { volatile: true },
            "audit.logged": {
              ack: {
                enabled: true,
                mode: "emitWithAck",
                resultVariable: "ackResponse",
                receiverCallbackExpr: undefined,
              },
            },
          },
        }),
      }),
    );

    // Renaming event #1 migrates its eventDeliveryOptions key
    fireEvent.click(screen.getByTestId("rename-inline-event_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventNames: ["order.updated", "audit.logged"],
          eventDeliveryOptions: {
            "order.updated": { volatile: true },
          },
        }),
      }),
    );
  });

  it("formats per-event delivery flags and acknowledgements in Socket.IO call preview", () => {
    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        eventNames: ["cursor.move", "order.created"],
        eventDeliveryOptions: {
          "cursor.move": {
            volatile: true,
            compress: false,
          },
          "order.created": {
            localOnly: true,
            timeoutMs: 5000,
            ack: {
              enabled: true,
              mode: "emitWithAck",
              resultVariable: "orderAck",
            },
          },
        },
      },
      "payload",
    );

    expect(preview).toContain('io.volatile.compress(false).emit("cursor.move", payload)');
    expect(preview).toContain(
      'const orderAck = await io.local.timeout(5000).emitWithAck("order.created", payload)',
    );
  });

  it("renders Delivery Flags & Acknowledgements per room and migrates roomDeliveryOptions on rename", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-per-room-flags",
      name: "pushWsRoomFlags",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        rooms: ["room:admins", "room:viewers"],
        roomDeliveryOptions: {
          "room:admins": {
            timeoutMs: 5000,
          },
        },
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    // 1 event flags button + 2 room flags buttons
    const flagsButtons = screen.getAllByRole("button", {
      name: /Delivery Flags & Acknowledgements/i,
    });
    expect(flagsButtons).toHaveLength(3);
    expect(within(flagsButtons[1]!).getByText("1 active")).toBeInTheDocument();
    expect(within(flagsButtons[2]!).queryByText(/active/i)).toBeNull();

    // Open room #2's Delivery Flags & Acknowledgements and toggle Volatile packet
    fireEvent.click(flagsButtons[2]!);
    const switches = screen.getAllByRole("switch");
    fireEvent.click(switches[0]!);

    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          roomDeliveryOptions: {
            "room:admins": { timeoutMs: 5000 },
            "room:viewers": { volatile: true },
          },
        }),
      }),
    );

    // Renaming room #1 migrates its roomDeliveryOptions key
    fireEvent.click(screen.getByTestId("rename-inline-room_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          rooms: ["order.updated", "room:viewers"],
          roomDeliveryOptions: {
            "order.updated": { timeoutMs: 5000 },
          },
        }),
      }),
    );
  });

  it("formats per-room delivery flags and acknowledgements in Socket.IO call preview", () => {
    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        eventNames: ["order.updated"],
        eventDeliveryOptions: {
          "order.updated": {
            volatile: true,
          },
        },
        rooms: ["room:admins", "room:viewers"],
        roomDeliveryOptions: {
          "room:admins": {
            volatile: false,
            timeoutMs: 5000,
            ack: {
              enabled: true,
              mode: "emitWithAck",
              resultVariable: "adminAck",
            },
          },
          "room:viewers": {
            compress: false,
          },
        },
      },
      "payload",
    );

    expect(preview).toContain(
      'const adminAck = await io.to("room:admins").timeout(5000).emitWithAck("order.updated", payload)',
    );
    expect(preview).toContain(
      'io.to("room:viewers").volatile.compress(false).emit("order.updated", payload)',
    );
  });

  it("supports enabling/disabling Server (io) & Socket Hooks and showing its info popover", () => {
    const onUpdateConfig = vi.fn();

    const { rerender } = render(
      <SocketIoServerSection
        config={{ scope: "io", action: "emit" }}
        onUpdateConfig={onUpdateConfig}
      />,
    );

    // Info button opens explanation popover
    fireEvent.click(screen.getByRole("button", { name: /Explain Server \(io\) & Socket Hooks/i }));
    expect(screen.getByText(/When to use Server \(io\) & Socket Hooks/i)).toBeInTheDocument();

    // Switch starts disabled and body is hidden
    const serverSwitch = screen.getByRole("switch", {
      name: /Enable Server \(io\) & Socket Hooks/i,
    });
    expect(serverSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByPlaceholderText("/socket.io")).toBeNull();

    // Enabling turns on server.enabled and opens section
    fireEvent.click(serverSwitch);
    expect(onUpdateConfig).toHaveBeenLastCalledWith({
      server: { enabled: true },
    });

    rerender(
      <SocketIoServerSection
        config={{
          scope: "io",
          action: "emit",
          server: { enabled: true, adapter: "redis" },
        }}
        onUpdateConfig={onUpdateConfig}
      />,
    );

    expect(screen.getByPlaceholderText("/socket.io")).toBeInTheDocument();

    // Disabling preserves configured server fields with enabled: false
    fireEvent.click(
      screen.getByRole("switch", { name: /Enable Server \(io\) & Socket Hooks/i }),
    );
    expect(onUpdateConfig).toHaveBeenLastCalledWith({
      server: { enabled: false, adapter: "redis" },
    });
  });

  it("does not expose consumer socket (Client) scope or Client Manager config in the emitter section", () => {
    const step: PipelineStepDraft = {
      id: "step-ws-emitter-only",
      name: "pushWsEmitterOnly",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={vi.fn()}
      />,
    );

    expect(screen.queryByText("socket (Client)")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Enable Client \(socket & socket\.io Manager\)/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Enable Server \(io\) & Socket Hooks/i }),
    ).not.toBeInTheDocument();
  });

  it("supports per-event and per-room exceptRooms in UI and Socket.IO preview", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-per-row-except",
      name: "pushWsPerRowExcept",
      type: "websocket_emit",
      enabled: true,
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        rooms: ["admins", "viewers"],
        exceptRooms: ["muted"],
        eventDeliveryOptions: {
          "order.created": { exceptRooms: ["suspended"] },
        },
        roomDeliveryOptions: {
          viewers: { exceptRooms: [] },
        },
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    const exceptButtons = screen.getAllByTitle("Add except entry for this row");
    // 2 event rows + 2 room rows = 4 per-row "+ Except" buttons
    expect(exceptButtons).toHaveLength(4);

    // Click "+ Except" on event #2 (audit.logged, which inherits ["muted"])
    fireEvent.click(exceptButtons[1]!);
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventDeliveryOptions: expect.objectContaining({
            "audit.logged": expect.objectContaining({
              exceptRooms: ["muted", ""],
            }),
          }),
        }),
      }),
    );

    // Click "+ Except" on room #1 (admins)
    fireEvent.click(exceptButtons[2]!);
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          roomDeliveryOptions: expect.objectContaining({
            admins: expect.objectContaining({
              exceptRooms: ["muted", ""],
            }),
          }),
        }),
      }),
    );

    // Live preview reflects per-event & per-room exceptRooms precedence
    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        eventNames: ["order.created", "audit.logged"],
        rooms: ["admins", "viewers"],
        exceptRooms: ["muted"],
        eventDeliveryOptions: {
          "order.created": { exceptRooms: ["suspended"] },
        },
        roomDeliveryOptions: {
          viewers: { exceptRooms: [] },
        },
      },
      "payload",
    );
    expect(preview).toContain('io.to("admins").except("suspended").emit("order.created", payload)');
    expect(preview).toContain('io.to("viewers").emit("order.created", payload)');
    expect(preview).toContain('io.to("admins").except("muted").emit("audit.logged", payload)');
    expect(preview).toContain('io.to("viewers").emit("audit.logged", payload)');
  });

  it("configures and previews per-event and per-room namespace overrides", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws-ns",
      name: "Emit",
      type: "websocket_emit",
            clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        namespace: "/default",
        eventNames: ["order.created"],
        rooms: ["room:ops"],
      },
      inputBindings: [],
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={targetNodes}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    const nsInputs = screen.getAllByPlaceholderText(/Inherited \(\/default\)/i);
    expect(nsInputs).toHaveLength(2);

    fireEvent.change(nsInputs[0]!, { target: { value: "/orders" } });
    fireEvent.blur(nsInputs[0]!);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          eventDeliveryOptions: expect.objectContaining({
            "order.created": expect.objectContaining({ namespace: "/orders" }),
          }),
        }),
      }),
    );

    fireEvent.change(nsInputs[1]!, { target: { value: "/admin" } });
    fireEvent.blur(nsInputs[1]!);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        clientDeliverySocketIo: expect.objectContaining({
          roomDeliveryOptions: expect.objectContaining({
            "room:ops": expect.objectContaining({ namespace: "/admin" }),
          }),
        }),
      }),
    );

    const preview = formatSocketIoPreview(
      {
        scope: "io",
        action: "emit",
        namespace: "/default",
        eventNames: ["order.created", "audit.logged"],
        rooms: ["room:public", "room:ops"],
        eventDeliveryOptions: {
          "audit.logged": { namespace: "/audit" },
        },
        roomDeliveryOptions: {
          "room:ops": { namespace: "/admin" },
        },
      },
      "payload",
    );
    expect(preview).toContain('io.of("/default").to("room:public").emit("order.created", payload)');
    expect(preview).toContain('io.of("/admin").to("room:ops").emit("order.created", payload)');
    expect(preview).toContain('io.of("/audit").to("room:public").emit("audit.logged", payload)');
    expect(preview).toContain('io.of("/admin").to("room:ops").emit("audit.logged", payload)');
  });

  it("formats dynamic room expressions and template strings as code instead of quoted strings", () => {
    expect(
      formatSocketIoPreview({
        scope: "socket",
        action: "join",
        rooms: ["input.room_id"],
      }),
    ).toBe("socket.join(input.room_id)");

    expect(
      formatSocketIoPreview({
        scope: "socket",
        action: "join",
        rooms: ["room:${input.room_id}"],
      }),
    ).toBe("socket.join(`room:${input.room_id}`)");

    expect(
      formatSocketIoPreview({
        scope: "socket",
        action: "join",
        rooms: ["admins", "input.room_id"],
      }),
    ).toBe('socket.join(["admins", input.room_id])');

    expect(
      formatSocketIoPreview({
        scope: "socket",
        action: "join",
        rooms: ["global"],
      }),
    ).toBe('socket.join("global")');

    expect(
      formatSocketIoPreview({
        scope: "socket",
        action: "join",
        rooms: ["inline:input.room_id"],
      }),
    ).toBe('socket.join("input.room_id")');

    expect(
      formatSocketIoPreview(
        {
          scope: "io",
          action: "emit",
          eventNames: ["chat.message"],
          rooms: ["body.room_id"],
          exceptRooms: ["auth.userId"],
        },
        "payload",
      ),
    ).toBe('io.to(body.room_id).except(auth.userId).emit("chat.message", payload)');
  });
});
