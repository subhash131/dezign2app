import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PushToClientWebSocketSection } from "../websocket/PushToClientWebSocketSection";
import { AvailableSource, PipelineStepDraft } from "../types";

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

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: Object.assign(
    (selector: (s: { nodes: unknown[]; edges: unknown[] }) => unknown) =>
      selector({ nodes: [], edges: [] }),
    {
      getState: () => ({
        nodes: [],
        edges: [],
        updateNode: vi.fn(),
        addEdge: vi.fn(),
        removeEdge: vi.fn(),
      }),
    },
  ),
}));

vi.mock("@/lib/stores/backendCanvas/packageTypesSync", () => ({
  ensureWsPackageInService: vi.fn(),
}));

vi.mock("../BindingSourceEditor", () => ({
  BindingSourceEditor: ({
    binding,
    availableSources,
    placeholder,
    onChange,
  }: {
    binding: { argName: string; source: { kind: string; field?: string; value?: unknown } };
    availableSources: AvailableSource[];
    placeholder?: string;
    onChange: (updated: { argName: string; source: { kind: string; field?: string; value?: unknown; stepId?: string } }) => void;
  }) => (
    <div
      data-testid={`binding-editor-${binding.argName}`}
      data-source-kind={binding.source.kind}
      data-source-field={binding.source.field ?? ""}
      data-source-value={String(binding.source.value ?? "")}
      data-sources-count={availableSources.length}
      data-placeholder={placeholder}
    >
      <button
        type="button"
        data-testid={`select-body-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "req_body", field: `${binding.argName}Field` },
          })
        }
      >
        Select Body
      </button>
      <button
        type="button"
        data-testid={`select-step-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "step_output", stepId: "step-1", field: "channel" },
          })
        }
      >
        Select Step
      </button>
      <button
        type="button"
        data-testid={`select-inline-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "inline", value: "Chat Message" },
          })
        }
      >
        Select Inline
      </button>
      <button
        type="button"
        data-testid={`select-template-${binding.argName}`}
        onClick={() =>
          onChange({
            argName: binding.argName,
            source: { kind: "inline", value: "room:${body.userId}" },
          })
        }
      >
        Select Template
      </button>
    </div>
  ),
}));

const availableSources: AvailableSource[] = [
  { id: "inline", kind: "inline", label: "Inline Value", paths: [] },
  {
    id: "req_body",
    kind: "req_body",
    label: "Request Body",
    rootVariableName: "body",
    paths: [{ path: "eventName", type: "string" }, { path: "userId", type: "string" }],
  },
  {
    id: "step:step-1",
    kind: "step_output",
    stepId: "step-1",
    variableName: "dbResult1",
    label: "Step 1 (dbResult1)",
    paths: [{ path: "channel", type: "string" }],
  },
];

describe("PushToClientWebSocketSection WebSocket event & room mapping", () => {
  it("renders BindingSourceEditor with all availableSources for WebSocket event and room", () => {
    const step: PipelineStepDraft = {
      id: "step-ws",
      name: "pushWs",
      type: "websocket_emit",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "body.eventName",
      clientDeliveryRoom: "dbResult1.channel",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventName: "body.eventName",
        rooms: ["dbResult1.channel"],
      },
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={[]}
        edges={[]}
        availableSources={availableSources}
        onUpdate={vi.fn()}
      />,
    );

    const eventEditor = screen.getByTestId("binding-editor-event_0");
    expect(eventEditor.getAttribute("data-sources-count")).toBe("3");
    expect(eventEditor.getAttribute("data-source-kind")).toBe("req_body");
    expect(eventEditor.getAttribute("data-source-field")).toBe("eventName");

    const roomEditor = screen.getByTestId("binding-editor-room_0");
    expect(roomEditor.getAttribute("data-sources-count")).toBe("3");
    expect(roomEditor.getAttribute("data-source-kind")).toBe("step_output");
    expect(roomEditor.getAttribute("data-source-field")).toBe("channel");
  });

  it("treats static event names and template rooms as inline sources and updates step on change", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-ws",
      name: "pushWs",
      type: "websocket_emit",
      enabled: true,
      clientDeliveryProtocol: "WEBSOCKET",
      clientDeliveryEventName: "chat.message",
      clientDeliveryRoom: "room:lobby",
      clientDeliverySocketIo: {
        scope: "io",
        action: "emit",
        eventName: "chat.message",
        rooms: ["room:lobby"],
      },
    };

    render(
      <PushToClientWebSocketSection
        step={step}
        nodes={[]}
        edges={[]}
        availableSources={availableSources}
        onUpdate={onUpdate}
      />,
    );

    const eventEditor = screen.getByTestId("binding-editor-event_0");
    expect(eventEditor.getAttribute("data-source-kind")).toBe("inline");
    expect(eventEditor.getAttribute("data-source-value")).toBe("chat.message");

    const roomEditor = screen.getByTestId("binding-editor-room_0");
    expect(roomEditor.getAttribute("data-source-kind")).toBe("inline");
    expect(roomEditor.getAttribute("data-source-value")).toBe("room:lobby");

    fireEvent.click(screen.getByTestId("select-body-event_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryEventName: "body.event_0Field" }),
    );

    fireEvent.click(screen.getByTestId("select-inline-event_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryEventName: "Chat.Message" }),
    );

    fireEvent.click(screen.getByTestId("select-step-room_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryRoom: "dbResult1.channel" }),
    );

    fireEvent.click(screen.getByTestId("select-template-room_0"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientDeliveryRoom: "room:${body.userId}" }),
    );
  });
});
