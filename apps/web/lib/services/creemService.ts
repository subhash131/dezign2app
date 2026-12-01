import type { PaymentsDiscountConfig, PaymentsPlanConfig } from "@workspace/canvas";

export interface CreemRemoteProduct {
  id: string;
  name: string;
  description?: string;
  price: number;
  currency: string;
  billingType: "recurring" | "onetime";
  billingPeriod:
    | "every-month"
    | "every-three-months"
    | "every-six-months"
    | "every-year"
    | "once";
  status: "active" | "archived";
  mode: "test" | "prod" | "sandbox";
}

export interface CreemConnectionResult {
  success: boolean;
  mode?: "test" | "prod";
  latencyMs?: number;
  productsCount?: number;
  products?: CreemRemoteProduct[];
  error?: string;
}

interface CreemAuthContext {
  apiKey?: string;
  apiKeyEnv?: string;
  testMode?: boolean;
  testModeEnv?: string;
}

async function postCreemAction<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/payments/creem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    return {
      ...data,
      success: false,
      error: data.error || `Creem request failed (${res.status})`,
    } as T;
  }
  return data;
}

export async function testCreemConnection(
  auth: CreemAuthContext,
): Promise<CreemConnectionResult> {
  return postCreemAction<CreemConnectionResult>({
    action: "test",
    ...auth,
  });
}

export async function importCreemProducts(
  auth: CreemAuthContext,
): Promise<CreemConnectionResult> {
  return postCreemAction<CreemConnectionResult>({
    action: "import_products",
    ...auth,
  });
}

export async function pushCreemProduct(
  auth: CreemAuthContext,
  plan: PaymentsPlanConfig & { description?: string; successUrl?: string },
): Promise<{ success: boolean; product?: CreemRemoteProduct; error?: string }> {
  return postCreemAction({
    action: "push_product",
    ...auth,
    plan,
  });
}

export async function pushCreemDiscount(
  auth: CreemAuthContext,
  discount: PaymentsDiscountConfig,
  plans: PaymentsPlanConfig[],
): Promise<{
  success: boolean;
  discount?: { id: string; code: string; status: string };
  error?: string;
}> {
  return postCreemAction({
    action: "push_discount",
    ...auth,
    discount,
    plans,
  });
}

const BILLING_PERIOD_TO_INTERVAL: Record<
  CreemRemoteProduct["billingPeriod"],
  PaymentsPlanConfig["interval"]
> = {
  "every-month": "monthly",
  "every-three-months": "quarterly",
  "every-six-months": "semiannual",
  "every-year": "yearly",
  once: "once",
};

/**
 * Merges imported Creem products into existing canvas plans, linking matching
 * names or Creem product IDs and appending newly discovered products.
 */
export function mergeImportedCreemProducts(
  existingPlans: PaymentsPlanConfig[],
  remoteProducts: CreemRemoteProduct[],
): { plans: PaymentsPlanConfig[]; linkedCount: number; addedCount: number } {
  const next = existingPlans.map((p) => ({ ...p }));
  let linkedCount = 0;
  let addedCount = 0;

  for (const remote of remoteProducts) {
    if (remote.status === "archived") continue;

    const byIdIdx = next.findIndex((p) => p.creemProductId === remote.id);
    if (byIdIdx !== -1) continue;

    const byNameIdx = next.findIndex(
      (p) =>
        !p.creemProductId &&
        p.name.trim().toLowerCase() === remote.name.trim().toLowerCase(),
    );
    if (byNameIdx !== -1 && next[byNameIdx]) {
      next[byNameIdx] = {
        ...next[byNameIdx],
        creemProductId: remote.id,
      };
      linkedCount += 1;
      continue;
    }

    const dollars = remote.price / 100;
    const priceLabel =
      remote.currency === "USD" || !remote.currency
        ? `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`
        : `${remote.currency} ${dollars.toFixed(2)}`;

    const slug = remote.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    next.push({
      id: `plan-${slug || remote.id}`,
      name: remote.name,
      price: priceLabel,
      billingType: remote.billingType,
      interval:
        BILLING_PERIOD_TO_INTERVAL[remote.billingPeriod] ||
        (remote.billingType === "onetime" ? "once" : "monthly"),
      creemProductId: remote.id,
    });
    addedCount += 1;
  }

  return { plans: next, linkedCount, addedCount };
}
