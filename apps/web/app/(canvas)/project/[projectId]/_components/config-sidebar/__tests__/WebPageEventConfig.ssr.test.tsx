import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WebPageEventConfig } from "../WebPageEventConfig";
import {
  getClientOnlySsrBlockers,
  formatSsrDisabledReason,
} from "../web-page-event-config/ssrCompatibility";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import type { BackendNode, FrontendActionStepDraft } from "@workspace/canvas";

vi.mock("../web-page-event-config/action-flow", () => ({
  ActionFlowCombobox: ({
    value,
    onChange,
    placeholder,
  }: {
    value?: string;
    onChange: (val: string) => void;
    placeholder?: string;
  }) => (
    <input
      data-testid="mock-action-flow-combobox"
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
    />
  ),
  resolveItemPropsFromState: () => [],
  extractBaseTypeName: (t?: string) => t || "",
}));

vi.mock("@workspace/ui/components/accordion", () => ({
  Accordion: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AccordionItem: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AccordionTrigger: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  AccordionContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/checkbox", () => ({
  Checkbox: ({
    checked,
    onCheckedChange,
    id,
  }: {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
    id?: string;
  }) => (
    <input
      type="checkbox"
      id={id}
      checked={Boolean(checked)}
      onChange={(e) => onCheckedChange?.(e.target.checked)}
    />
  ),
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-testid="mock-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-value={value}>{children}</div>
  ),
}));

vi.mock("../web-page-event-config", async () => {
  const { MountExecutionStrategySection } = await import(
    "../web-page-event-config/MountExecutionStrategySection"
  );
  return {
    ActionFlowEditor: ({
      onSave,
    }: {
      onSave: (drafts: FrontendActionStepDraft[]) => void;
    }) => (
      <div data-testid="mock-action-flow-editor">
        <button
          type="button"
          data-testid="add-client-step-btn"
          onClick={() =>
            onSave([
              {
                id: "step-browser-1",
                order: 1,
                type: "browser_storage",
                storageEngine: "localStorage",
                storageOperation: "set",
                storageKey: "token",
              },
            ])
          }
        >
          AddBrowserStorageStep
        </button>
        <button
          type="button"
          data-testid="add-server-step-btn"
          onClick={() =>
            onSave([
              {
                id: "step-api-1",
                order: 1,
                type: "api_call",
                requestBindings: [
                  {
                    id: "b1",
                    slot: "query_param",
                    targetField: "page",
                    source: { kind: "query_param", paramName: "page" },
                  },
                ],
              },
            ])
          }
        >
          AddApiCallStep
        </button>
        <button
          type="button"
          data-testid="clear-steps-btn"
          onClick={() => onSave([])}
        >
          ClearSteps
        </button>
      </div>
    ),
    EventNavigationSection: () => <div data-testid="mock-event-nav" />,
    ActionSimulator: () => <div data-testid="mock-action-simulator" />,
    EffectVariableMappingSection: () => <div data-testid="mock-effect-variable-mapping" />,
    MountExecutionStrategySection,
  };
});

describe("ssrCompatibility helpers", () => {
  it("allows server-compatible api_call and transform steps without blockers", () => {
    const steps: FrontendActionStepDraft[] = [
      {
        id: "s1",
        order: 1,
        type: "api_call",
        requestBindings: [
          {
            id: "b1",
            slot: "header",
            targetField: "Authorization",
            source: { kind: "auth_token", tokenType: "session" },
          },
          {
            id: "b2",
            slot: "query_param",
            targetField: "limit",
            source: { kind: "literal", value: "20" },
          },
        ],
      },
      {
        id: "s2",
        order: 2,
        type: "transform",
        transformBindings: [
          {
            argName: "items",
            source: { kind: "prev_response", stepId: "s1", fieldPath: "data" },
          },
        ],
      },
    ];

    expect(getClientOnlySsrBlockers(steps)).toEqual([]);
  });

  it("detects direct, nested, and client-source blockers", () => {
    const steps: FrontendActionStepDraft[] = [
      {
        id: "s1",
        order: 1,
        type: "condition",
        conditionExpr: "Boolean(res)",
        thenSteps: [
          {
            id: "s1a",
            order: 1,
            type: "state_mutation",
            stateKey: "items",
          },
        ],
      },
      {
        id: "s2",
        order: 2,
        type: "api_call",
        requestBindings: [
          {
            id: "b1",
            slot: "header",
            targetField: "X-Token",
            source: { kind: "local_storage", key: "token" },
          },
        ],
      },
    ];

    const blockers = getClientOnlySsrBlockers(steps);
    expect(blockers.length).toBe(2);
    const reason = formatSsrDisabledReason(blockers);
    expect(reason).toContain("Mutate State");
    expect(reason).toContain("reads from browser localStorage");
  });
});

describe("WebPageEventConfig SSR compatibility guard", () => {
  function setupNode(
    mountStrategy: "client" | "ssr",
    actionSteps: FrontendActionStepDraft[] = [],
  ) {
    const webPageNode: BackendNode = {
      id: "web-node-1",
      type: "webPage",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "/dashboard",
        sections: [
          {
            id: "sec-1",
            name: "MainSection",
            actions: [
              {
                id: "act-mount-1",
                name: "loadDashboard",
                event: "onMount",
                mountConfig: {
                  strategy: mountStrategy,
                  cacheMode: "no-store",
                },
                actionSteps,
              },
            ],
          },
        ],
      },
    };

    useBackendCanvasStore.setState({
      nodes: [webPageNode],
      edges: [],
      endpoints: [],
    });
  }

  beforeEach(() => {
    setupNode("client", []);
  });

  it("disables SSR and shows reason when a client step is already configured", () => {
    setupNode("client", [
      {
        id: "step-1",
        order: 1,
        type: "notification",
        notifyLevel: "info",
        notifyMessage: "Welcome",
      },
    ]);

    render(<WebPageEventConfig id="act-mount-1" nodeId="web-node-1" />);

    expect(screen.getByText("SSR Disabled")).toBeDefined();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Server-Side (SSR) is disabled");
    expect(alert.textContent).toContain("Toast / Alert");

    const ssrButton = screen.getByText("Server-Side (SSR)").closest('[role="button"]');
    expect(ssrButton?.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(ssrButton!);

    const action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("client");
  });

  it("auto-switches SSR to client and disables SSR when user adds a client step", () => {
    setupNode("ssr", []);

    render(<WebPageEventConfig id="act-mount-1" nodeId="web-node-1" />);

    // Initially SSR is active
    expect(screen.getByText("Server (SSR)")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();

    // User adds a client-only Browser Storage step
    fireEvent.click(screen.getByTestId("add-client-step-btn"));

    const action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("client");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Auto-switched to Client (useEffect) — SSR disabled");
    expect(alert.textContent).toContain("Browser Storage");

    const ssrButton = screen.getByText("Server-Side (SSR)").closest('[role="button"]');
    expect(ssrButton?.getAttribute("aria-disabled")).toBe("true");
  });

  it("auto-switches to client on mount when an existing SSR action already contains a client step", () => {
    setupNode("ssr", [
      {
        id: "step-state-1",
        order: 1,
        type: "state_mutation",
        stateKey: "loaded",
      },
    ]);

    render(<WebPageEventConfig id="act-mount-1" nodeId="web-node-1" />);

    const action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("client");

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Auto-switched to Client (useEffect) — SSR disabled");
    expect(alert.textContent).toContain("Mutate State");
  });

  it("auto-switches back to SSR once client steps that forced Client are removed", () => {
    setupNode("ssr", []);

    render(<WebPageEventConfig id="act-mount-1" nodeId="web-node-1" />);

    fireEvent.click(screen.getByTestId("add-client-step-btn"));
    expect(screen.getByRole("alert")).toBeDefined();

    let action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("client");

    fireEvent.click(screen.getByTestId("clear-steps-btn"));
    expect(screen.queryByRole("alert")).toBeNull();

    action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("ssr");

    const ssrButton = screen.getByText("Server-Side (SSR)").closest('[role="button"]');
    expect(ssrButton?.getAttribute("aria-disabled")).toBeNull();
  });

  it("stays on Client when user explicitly chose Client and has no client steps", () => {
    setupNode("client", []);

    render(<WebPageEventConfig id="act-mount-1" nodeId="web-node-1" />);

    fireEvent.click(screen.getByTestId("add-server-step-btn"));
    const action = useBackendCanvasStore
      .getState()
      .nodes.find((n) => n.id === "web-node-1")
      ?.data?.sections?.[0]?.actions?.[0];
    expect(action?.mountConfig?.strategy).toBe("client");
  });
});
