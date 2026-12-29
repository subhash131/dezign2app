import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("@workspace/ui/components/combobox", () => {
  interface MockComboboxItem {
    label?: string;
    value?: string;
    items?: MockComboboxItem[];
  }
  interface MockComboboxCtx {
    items: MockComboboxItem[];
    query: string;
    setQuery: (q: string) => void;
    onValueChange?: (val: MockComboboxItem) => void;
    filter?: (item: MockComboboxItem, query: string) => boolean;
    displayValue: string;
  }
  const Ctx = React.createContext<MockComboboxCtx>({
    items: [],
    query: "",
    setQuery: () => {},
    displayValue: "",
  });
  return {
    Combobox: ({
      items = [],
      value,
      onValueChange,
      filter,
      itemToStringLabel,
      children,
    }: {
      items?: MockComboboxItem[];
      value?: MockComboboxItem | null;
      onValueChange?: (val: MockComboboxItem) => void;
      filter?: (item: MockComboboxItem, query: string) => boolean;
      itemToStringLabel?: (item: MockComboboxItem) => string;
      children?: React.ReactNode;
    }) => {
      const [query, setQuery] = React.useState("");
      const [hasTyped, setHasTyped] = React.useState(false);
      const displayValue = hasTyped
        ? query
        : value
          ? itemToStringLabel
            ? itemToStringLabel(value)
            : value.label ?? ""
          : "";
      return (
        <Ctx.Provider
          value={{
            items,
            query: hasTyped ? query : "",
            setQuery: (q: string) => {
              setHasTyped(true);
              setQuery(q);
            },
            onValueChange,
            filter,
            displayValue,
          }}
        >
          <div>{children}</div>
        </Ctx.Provider>
      );
    },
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
          value={ctx.displayValue}
          onChange={(e) => ctx.setQuery(e.target.value)}
        />
      );
    },
    ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxEmpty: () => null,
    ComboboxList: ({
      children,
    }: {
      children?: (item: MockComboboxItem) => React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      const filterFn = ctx.filter;
      const items = ctx.items || [];
      if (!children) return null;
      const isGrouped = items.length > 0 && Array.isArray(items[0]?.items);
      if (isGrouped) {
        return (
          <div>
            {items.map((g) => {
              const groupItems = g.items ?? [];
              const matched = filterFn
                ? groupItems.filter((it) => filterFn(it, ctx.query))
                : groupItems;
              if (matched.length === 0) return null;
              return (
                <React.Fragment key={g.value || "ungrouped"}>
                  {children({ ...g, items: matched })}
                </React.Fragment>
              );
            })}
          </div>
        );
      }
      const matched = filterFn ? items.filter((it) => filterFn(it, ctx.query)) : items;
      return <div>{matched.map((it) => children(it))}</div>;
    },
    ComboboxGroup: ({
      items = [],
      children,
    }: {
      items?: MockComboboxItem[];
      children?: React.ReactNode;
    }) => (
      <Ctx.Consumer>
        {() => (
          <div>
            {React.Children.map(children, (child) =>
              React.isValidElement<{ items?: MockComboboxItem[] }>(child) &&
              typeof child.type === "function" &&
              child.type.name === "ComboboxCollection"
                ? React.cloneElement(child, { items })
                : child,
            )}
          </div>
        )}
      </Ctx.Consumer>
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
import {
  resolveServerTargets,
  resolveServerWebhookUrl,
  resolveServerProtocolUrl,
} from "@workspace/canvas";
import { BackendNode } from "@workspace/canvas/types";
import { PushToClientTargetSelector } from "../realtime/PushToClientTargetSelector";
import { PushToClientApiPushSection } from "../realtime/PushToClientApiPushSection";
import { derivePageRealtimeConnections } from "../../web-page-realtime-config";
import { PipelineStepDraft } from "../types";

describe("realtime delivery server target support", () => {
  const nodes: BackendNode[] = [
    {
      id: "svc-origin",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Order Service", port: "4001" },
    },
    {
      id: "svc-billing",
      type: "service",
      position: { x: 300, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "Billing Service",
        port: "4002",
        endpoints: [
          {
            id: "ep-billing-hook",
            name: "Order Callback",
            type: "POST",
            route: "/webhooks/orders",
          },
        ],
      },
    },
    {
      id: "worker-sync",
      type: "worker",
      position: { x: 300, y: 200 },
      fractionalIndex: "a2",
      data: { label: "Inventory Worker" },
    },
    {
      id: "ext-partner",
      type: "external",
      position: { x: 600, y: 0 },
      fractionalIndex: "a3",
      data: {
        label: "Partner API",
        baseUrl: "https://partner.example.com",
        endpointPath: "/events",
        method: "POST",
      },
    },
  ];

  it("resolves server targets excluding the current service node and builds webhook URLs", () => {
    const targets = resolveServerTargets(nodes, "svc-origin");
    expect(targets.map((t) => t.id)).toEqual(["svc-billing", "worker-sync", "ext-partner"]);
    expect(targets[0]?.endpoints).toHaveLength(1);
    expect(resolveServerWebhookUrl(nodes[1], "ep-billing-hook")).toBe(
      "http://localhost:4002/webhooks/orders",
    );
    expect(resolveServerWebhookUrl(nodes[3])).toBe("https://partner.example.com/events");
    expect(resolveServerProtocolUrl(nodes[1], "WEBSOCKET")).toBe("ws://localhost:4002/ws");
    expect(resolveServerProtocolUrl(nodes[1], "WEBSOCKET", { namespace: "/orders" })).toBe(
      "ws://localhost:4002/orders",
    );
    expect(resolveServerProtocolUrl(nodes[1], "SSE")).toBe("http://localhost:4002/events");
  });

  it("renders protocol-aware server target selector when no webApp or webPage nodes exist on canvas", () => {
    const step: PipelineStepDraft = {
      id: "step-push-srv",
      name: "pushToBilling",
      type: "websocket_emit",
      enabled: true,
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "svc-billing",
      inputBindings: [],
    };

    render(
      <PushToClientTargetSelector
        step={step}
        nodes={nodes}
        edges={[]}
        serviceNodeId="svc-origin"
        availableSources={[]}
        onUpdate={vi.fn()}
      />,
    );

    expect(screen.getByText("Target Application / Server")).toBeInTheDocument();
    expect(screen.getByText("Target Server Client")).toBeInTheDocument();
    expect(screen.getByText("ws://localhost:4002/ws")).toBeInTheDocument();
    expect(screen.getAllByText("Service").length).toBeGreaterThan(0);
    expect(screen.queryByText("Connect PageRef")).not.toBeInTheDocument();
  });

  it("derives incoming WebSocket connections on target ServiceNode from websocket_emit steps", () => {
    const derived = derivePageRealtimeConnections({
      nodeId: "svc-billing",
      nodes,
      edges: [],
      events: [],
      endpoints: [
        {
          id: "ep-order-created",
          nodeId: "svc-origin",
          name: "Create Order",
          type: "POST",
          pipelineSteps: [
            {
              id: "step-ws-to-billing",
              name: "emitOrderCreated",
              type: "websocket_emit",
              enabled: true,
              clientDeliveryTargetType: "server",
              clientDeliveryTargetServerId: "svc-billing",
              clientDeliveryEventName: "order.created",
              clientDeliveryRoom: "billing-sync",
              inputBindings: [],
            },
          ],
        },
      ],
    });

    expect(derived).toHaveLength(1);
    expect(derived[0]).toMatchObject({
      id: "step-ws-to-billing",
      protocol: "WEBSOCKET",
      eventName: "order.created",
      room: "billing-sync",
      sourceServiceNodeId: "svc-origin",
      sourceServiceLabel: "Order Service",
      isDerived: true,
    });
  });

  it("renders optional target server picker in webhook_push webhook section", () => {
    const step: PipelineStepDraft = {
      id: "step-webhook-srv",
      name: "webhookToBilling",
      type: "webhook_push",
      enabled: true,
      clientDeliveryTargetType: "server",
      clientDeliveryTargetServerId: "svc-billing",
      clientDeliveryTargetEndpointId: "ep-billing-hook",
      inputBindings: [],
    };

    render(
      <PushToClientApiPushSection
        step={step}
        nodes={nodes}
        serviceNodeId="svc-origin"
        onUpdate={vi.fn()}
      />,
    );

    expect(screen.getByText("Target Server (Optional)")).toBeInTheDocument();
    expect(screen.getByText("Target Server Endpoint")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("http://localhost:4002/webhooks/orders")).toBeInTheDocument();
  });

  it("filters target options by search query in the target combobox and selects matching server", () => {
    const onUpdate = vi.fn();
    const step: PipelineStepDraft = {
      id: "step-search-target",
      name: "pushSearch",
      type: "websocket_emit",
      enabled: true,
      inputBindings: [],
    };

    render(
      <PushToClientTargetSelector
        step={step}
        nodes={nodes}
        edges={[]}
        serviceNodeId="svc-origin"
        availableSources={[]}
        onUpdate={onUpdate}
      />,
    );

    const targetInput = screen.getByPlaceholderText("Search target page, layout, or server…");
    const targetBox = within(targetInput.parentElement!);
    fireEvent.focus(targetInput);
    fireEvent.change(targetInput, { target: { value: "Inventory" } });

    expect(targetBox.getByText("Inventory Worker")).toBeInTheDocument();
    expect(targetBox.queryByText("Billing Service")).not.toBeInTheDocument();

    fireEvent.click(targetBox.getByText("Inventory Worker"));
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        clientDeliveryTargetType: "server",
        clientDeliveryTargetServerId: "worker-sync",
      }),
    );
  });
});
