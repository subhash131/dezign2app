import { describe, it, expect } from "vitest";
import { BackendNode } from "@workspace/canvas/types";
import { createDefaultStepDraft } from "../pipelineStepFactory";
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
});
