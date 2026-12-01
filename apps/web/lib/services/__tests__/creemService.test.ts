import { describe, expect, it } from "vitest";
import { mergeImportedCreemProducts, type CreemRemoteProduct } from "../creemService";
import { parsePriceToCents } from "@/app/api/payments/creem/route";
import type { PaymentsPlanConfig } from "@workspace/canvas";

describe("creemService & /api/payments/creem helpers", () => {
  it("parses display prices into cents accurately", () => {
    expect(parsePriceToCents("$0")).toBe(0);
    expect(parsePriceToCents("$29")).toBe(2900);
    expect(parsePriceToCents("$19.99")).toBe(1999);
    expect(parsePriceToCents(4900)).toBe(4900);
  });

  it("links matching canvas plans by name and imports new active Creem products", () => {
    const existing: PaymentsPlanConfig[] = [
      { id: "plan-free", name: "Free Tier", price: "$0", interval: "monthly" },
      { id: "plan-pro", name: "Pro Plan", price: "$29", interval: "monthly" },
    ];
    const remote: CreemRemoteProduct[] = [
      {
        id: "prod_pro_123",
        name: "Pro Plan",
        price: 2900,
        currency: "USD",
        billingType: "recurring",
        billingPeriod: "every-month",
        status: "active",
        mode: "test",
      },
      {
        id: "prod_scale_456",
        name: "Scale Annual",
        price: 49900,
        currency: "USD",
        billingType: "recurring",
        billingPeriod: "every-year",
        status: "active",
        mode: "test",
      },
      {
        id: "prod_old_789",
        name: "Archived Tier",
        price: 1000,
        currency: "USD",
        billingType: "onetime",
        billingPeriod: "once",
        status: "archived",
        mode: "test",
      },
    ];

    const res = mergeImportedCreemProducts(existing, remote);
    expect(res.linkedCount).toBe(1);
    expect(res.addedCount).toBe(1);
    expect(res.plans).toHaveLength(3);
    expect(res.plans[1]?.creemProductId).toBe("prod_pro_123");
    expect(res.plans[2]).toEqual({
      id: "plan-scale-annual",
      name: "Scale Annual",
      price: "$499",
      billingType: "recurring",
      interval: "yearly",
      creemProductId: "prod_scale_456",
    });
  });
});
