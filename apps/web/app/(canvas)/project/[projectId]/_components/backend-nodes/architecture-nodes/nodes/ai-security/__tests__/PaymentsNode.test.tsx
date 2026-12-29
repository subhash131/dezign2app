import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import type { NodeProps } from "@xyflow/react";
import { PaymentsNode } from "../PaymentsNode";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { BackendNode } from "@/types/canvas";

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, ...rest }: React.HTMLAttributes<HTMLDivElement> & { id?: string }) => (
    <div data-testid={`handle-${id}`} data-handle-id={id} {...rest} />
  ),
  Position: { Left: "left", Right: "right", Top: "top", Bottom: "bottom" },
}));

vi.mock("sonner", () => ({
  toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));

vi.mock("@workspace/ui/components/alert-dialog", () => ({
  AlertDialog: ({ children, open }: { children?: React.ReactNode; open?: boolean }) =>
    open ? <div>{children}</div> : null,
  AlertDialogContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AlertDialogTitle: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AlertDialogDescription: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AlertDialogFooter: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AlertDialogCancel: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
  AlertDialogAction: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>{children}</button>
  ),
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-testid="mock-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => <button type="button">{children}</button>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-value={value}>{children}</div>
  ),
}));

describe("PaymentsNode", () => {
  const paymentsNode: BackendNode = {
    id: "node-payments-1",
    type: "payments",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Creem Payments",
      provider: "creem",
      version: "v1.0",
      plans: [
        { id: "plan-free", name: "Free Tier", price: "$0", interval: "monthly" },
        { id: "plan-pro", name: "Pro Plan", price: "$29", interval: "monthly" },
      ],
      capabilities: {
        discounts: true,
      },
      discounts: [
        {
          id: "disc-1",
          name: "Launch 20",
          code: "LAUNCH20",
          type: "percentage",
          percentage: 20,
          appliesToProducts: ["plan-pro"],
        },
      ],
      webhookHandlers: [
        {
          id: "pwh-1",
          events: ["checkout.completed", "subscription.active"],
        },
      ],
    },
  };

  beforeEach(() => {
    useBackendCanvasStore.setState({
      nodes: [paymentsNode],
      edges: [],
      updateNode: vi.fn(),
      updateEdge: vi.fn(),
      deleteEdge: vi.fn(),
      deleteNode: vi.fn(),
      deleteNodes: vi.fn(),
      requestDeleteNode: vi.fn(),
      setActiveConfigItem: vi.fn(),
    });
  });

  it("renders provider/version dropdowns, Products section, and Payment Webhooks section", () => {
    const nodeProps = {
      id: "node-payments-1",
      type: "payments",
      data: paymentsNode.data,
      selected: false,
      isConnectable: true,
      zIndex: 0,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      dragging: false,
      draggable: true,
      deletable: true,
      selectable: true,
    } as NodeProps<BackendNode>;
    const { getAllByTestId, getAllByText, getByText, getByTestId, getByTitle } = render(
      <PaymentsNode {...nodeProps} />,
    );

    const selects = getAllByTestId("mock-select");
    expect(selects).toHaveLength(2);
    expect(selects[0]?.getAttribute("data-value")).toBe("creem");
    expect(selects[1]?.getAttribute("data-value")).toBe("v1.0");

    expect(getByText("Products")).toBeTruthy();
    expect(getByText("Free Tier")).toBeTruthy();
    expect(getByText("Pro Plan")).toBeTruthy();
    expect(getByTestId("handle-payments-out-product-plan-free")).toBeTruthy();
    expect(getByTestId("handle-payments-out-product-plan-pro")).toBeTruthy();

    expect(getAllByText("Discounts").length).toBeGreaterThanOrEqual(2);
    expect(getByText("20%")).toBeTruthy();
    expect(getByText("LAUNCH20")).toBeTruthy();
    expect(getByText("(1 product)")).toBeTruthy();
    expect(getByTestId("handle-payments-out-discount-disc-1")).toBeTruthy();

    expect(getByText("Payment Webhooks")).toBeTruthy();
    expect(getByText("checkout.completed")).toBeTruthy();
    expect(getByText("subscription.active")).toBeTruthy();
    expect(getByTestId("handle-payments-out-webhook-pwh-1")).toBeTruthy();

    // Clicking + on Payment Webhooks opens the Creem webhook event picker
    fireEvent.click(getByTitle("Add webhook listener group"));
    expect(getByText("subscription.paid")).toBeTruthy();
    expect(getByText("refund.created")).toBeTruthy();
  });
});
