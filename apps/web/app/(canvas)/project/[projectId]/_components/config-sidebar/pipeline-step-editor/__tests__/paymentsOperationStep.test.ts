import { describe, it, expect, beforeEach } from "vitest";
import { BackendNode } from "@workspace/canvas/types";
import {
  PAYMENTS_ACTION_DEFINITIONS,
  PAYMENTS_OUT_HANDLE,
  getPaymentsActionDefinition,
  getPaymentsDiscountOutHandle,
  getPaymentsProductOutHandle,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { createDefaultStepDraft } from "../pipelineStepFactory";
import { buildDefaultBindingsForAction } from "../PaymentsOperationStepSection";
import {
  handleStepDeleteCanvasEffects,
  handleStepUpdateCanvasEffects,
} from "../pipelineStepCanvasCleanup";
import { resolveStepOutputPaths } from "../source-paths/step-resolvers";
import { STEP_TYPE_META, ADDABLE_STEP_TYPES } from "../stepConstants";

describe("payments_operation pipeline step editor helpers", () => {
  const paymentsNode: BackendNode = {
    id: "pay-1",
    type: "payments",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Creem Payments",
      provider: "creem",
      plans: [
        {
          id: "plan-starter",
          name: "Starter",
          price: "$15",
          interval: "monthly",
          creemProductIdEnv: "CREEM_STARTER_PRODUCT_ID",
        },
      ],
    },
  };

  it("registers payments_operation in STEP_TYPE_META and ADDABLE_STEP_TYPES", () => {
    expect(STEP_TYPE_META.payments_operation).toBeDefined();
    expect(STEP_TYPE_META.payments_operation.label).toBe("Payments");
    expect(ADDABLE_STEP_TYPES).toContain("payments_operation");
  });

  it("creates a default payments_operation step draft wired to the canvas PaymentsNode", () => {
    const draft = createDefaultStepDraft({
      type: "payments_operation",
      stepNumber: 1,
      allNodes: [paymentsNode],
    });

    expect(draft.type).toBe("payments_operation");
    expect(draft.paymentsNodeId).toBe("pay-1");
    expect(draft.paymentsAction).toBe("create_checkout");
    expect(draft.paymentsProductId).toBe("plan-starter");
    expect(draft.outputVariable).toBe("paymentResult1");
    expect(draft.functionRef?.name).toBe("createCheckout");
    expect(draft.inputBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          argName: "productId",
          source: { kind: "env", field: "CREEM_STARTER_PRODUCT_ID" },
        }),
      ]),
    );
  });

  it("exposes action-specific output paths for downstream steps", () => {
    const checkoutPaths = resolveStepOutputPaths(
      {
        id: "s1",
        name: "Checkout",
        type: "payments_operation",
        paymentsAction: "create_checkout",
      },
      [paymentsNode],
    );
    expect(checkoutPaths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["id", "checkoutUrl", "status"]),
    );

    const creditPaths = resolveStepOutputPaths(
      {
        id: "s2",
        name: "Balance",
        type: "payments_operation",
        paymentsAction: "get_credit_balance",
      },
      [paymentsNode],
    );
    expect(creditPaths.map((p) => p.path)).toEqual(
      expect.arrayContaining(["id", "balance", "unit_label"]),
    );
  });

  it("builds valid default bindings for either/or and conditional Creem actions", () => {
    const customerDef = getPaymentsActionDefinition("get_customer")!;
    const customerBuilt = buildDefaultBindingsForAction(customerDef, paymentsNode, []);
    expect(customerBuilt.bindings).toEqual([
      { argName: "email", source: { kind: "req_body", field: "email" } },
    ]);

    const nodeWithDiscount: BackendNode = {
      ...paymentsNode,
      data: {
        ...paymentsNode.data,
        discounts: [
          { id: "disc-1", name: "Launch", code: "LAUNCH20", type: "percentage", percentage: 20 },
        ],
      },
    };
    const getDiscountDef = getPaymentsActionDefinition("get_discount")!;
    const discountBuilt = buildDefaultBindingsForAction(getDiscountDef, nodeWithDiscount, []);
    expect(discountBuilt.paymentsDiscountId).toBe("disc-1");
    expect(discountBuilt.bindings).toEqual([
      { argName: "discountCode", source: { kind: "inline", value: "LAUNCH20" } },
    ]);

    const createDiscountDef = getPaymentsActionDefinition("create_discount")!;
    const createDiscountBuilt = buildDefaultBindingsForAction(createDiscountDef, paymentsNode, []);
    expect(createDiscountBuilt.bindings.map((b) => b.argName)).toEqual(
      expect.arrayContaining(["name", "type", "duration", "percentage"]),
    );
  });

  it("produces non-empty default bindings for every Creem action", () => {
    for (const def of PAYMENTS_ACTION_DEFINITIONS) {
      const built = buildDefaultBindingsForAction(def, paymentsNode, []);
      expect(built.bindings.length).toBeGreaterThan(0);
    }
  });

  describe("canvas edge synchronization", () => {
    const serviceNode: BackendNode = {
      id: "srv-1",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: { label: "Billing Service" },
    };

    const nodeWithDiscount: BackendNode = {
      ...paymentsNode,
      data: {
        ...paymentsNode.data,
        discounts: [
          { id: "disc-1", name: "Launch", code: "LAUNCH20", type: "percentage", percentage: 20 },
        ],
      },
    };

    beforeEach(() => {
      useBackendCanvasStore.setState({
        nodes: [nodeWithDiscount, serviceNode],
        edges: [],
      });
    });

    it("draws and updates edges from Payments node handles to the service endpoint", () => {
      const draft = createDefaultStepDraft({
        type: "payments_operation",
        stepNumber: 1,
        allNodes: [nodeWithDiscount, serviceNode],
        serviceNodeId: "srv-1",
        endpoint: { id: "ep-checkout", name: "/checkout", type: "POST" } as any,
      });

      let edges = useBackendCanvasStore.getState().edges;
      expect(edges).toHaveLength(1);
      expect(edges[0]?.source).toBe("pay-1");
      expect(edges[0]?.target).toBe("srv-1");
      expect(edges[0]?.sourceHandle).toBe(getPaymentsProductOutHandle("plan-starter"));
      expect(edges[0]?.targetHandle).toBe("endpoint-in-ep-checkout");
      expect(edges[0]?.data?.paymentsProductId).toBe("plan-starter");

      // Switch to get_discount -> edge moves to discount handle
      const discountStep = {
        ...draft,
        paymentsAction: "get_discount" as const,
        paymentsProductId: undefined,
        paymentsDiscountId: "disc-1",
      };
      handleStepUpdateCanvasEffects({
        prevStep: draft,
        updatedStep: discountStep,
        remainingSteps: [discountStep],
        serviceNodeId: "srv-1",
        endpointId: "ep-checkout",
        allNodes: [nodeWithDiscount, serviceNode],
        isNested: false,
      });

      edges = useBackendCanvasStore.getState().edges;
      expect(edges).toHaveLength(1);
      expect(edges[0]?.sourceHandle).toBe(getPaymentsDiscountOutHandle("disc-1"));
      expect(edges[0]?.data?.paymentsDiscountCode).toBe("LAUNCH20");

      // Switch to create_portal (no product/discount) -> edge moves to general payments-out handle
      const portalStep = {
        ...discountStep,
        paymentsAction: "create_portal" as const,
        paymentsDiscountId: undefined,
      };
      handleStepUpdateCanvasEffects({
        prevStep: discountStep,
        updatedStep: portalStep,
        remainingSteps: [portalStep],
        serviceNodeId: "srv-1",
        endpointId: "ep-checkout",
        allNodes: [nodeWithDiscount, serviceNode],
        isNested: false,
      });

      edges = useBackendCanvasStore.getState().edges;
      expect(edges).toHaveLength(1);
      expect(edges[0]?.sourceHandle).toBe(PAYMENTS_OUT_HANDLE);
      expect(edges[0]?.targetHandle).toBe("endpoint-in-ep-checkout");

      // Delete step -> edge is cleaned up
      handleStepDeleteCanvasEffects({
        stepToDelete: portalStep,
        remainingSteps: [],
        serviceNodeId: "srv-1",
        endpoint: { id: "ep-checkout", name: "/checkout", type: "POST" } as any,
        connectedTransformers: [],
        isNested: false,
      });

      expect(useBackendCanvasStore.getState().edges).toHaveLength(0);
    });
  });
});
