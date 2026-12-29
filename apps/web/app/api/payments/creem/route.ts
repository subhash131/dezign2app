import { NextRequest, NextResponse } from "next/server";
import { createCreem } from "creem_io";

type IntervalType = "monthly" | "quarterly" | "semiannual" | "yearly" | "once";
type CreemBillingPeriod =
  | "every-month"
  | "every-three-months"
  | "every-six-months"
  | "every-year"
  | "once";

const INTERVAL_TO_BILLING_PERIOD: Record<IntervalType, CreemBillingPeriod> = {
  monthly: "every-month",
  quarterly: "every-three-months",
  semiannual: "every-six-months",
  yearly: "every-year",
  once: "once",
};

export function parsePriceToCents(price: string | number): number {
  if (typeof price === "number") {
    return Number.isFinite(price) ? Math.round(price) : 0;
  }
  const cleaned = String(price || "").replace(/[^0-9.]/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function resolveCreemClient(body: {
  apiKey?: string;
  apiKeyEnv?: string;
  testMode?: boolean;
  testModeEnv?: string;
}) {
  const apiKey =
    (body.apiKey && body.apiKey.trim()) ||
    (body.apiKeyEnv ? process.env[body.apiKeyEnv] : undefined) ||
    process.env.CREEM_API_KEY ||
    "";

  if (!apiKey) {
    return {
      error: "Creem API key is missing. Enter your API key or save it to .env first.",
    };
  }

  let testMode = body.testMode;
  if (testMode === undefined) {
    const envName = body.testModeEnv || "CREEM_TEST_MODE";
    const envVal = process.env[envName];
    testMode =
      envVal !== undefined
        ? envVal.toLowerCase() !== "false"
        : apiKey.startsWith("creem_test_");
  }

  return {
    creem: createCreem({ apiKey, testMode }),
    testMode,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "test");
    const resolved = resolveCreemClient(body || {});

    if ("error" in resolved) {
      return NextResponse.json(
        { success: false, error: resolved.error },
        { status: 400 },
      );
    }

    const { creem, testMode } = resolved;

    if (action === "test" || action === "import_products") {
      const start = Date.now();
      const list = await creem.products.list({ page: 1, limit: 50 });
      const latencyMs = Date.now() - start;
      const products = (list.items || []).map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        currency: p.currency,
        billingType: p.billingType,
        billingPeriod: p.billingPeriod,
        status: p.status,
        mode: p.mode,
      }));
      return NextResponse.json({
        success: true,
        mode: testMode ? "test" : "prod",
        latencyMs,
        productsCount: products.length,
        products,
      });
    }

    if (action === "push_product") {
      const plan = body.plan as
        | {
            id: string;
            name: string;
            price: string;
            billingType?: "recurring" | "onetime";
            interval?: IntervalType;
            description?: string;
            successUrl?: string;
          }
        | undefined;
      if (!plan?.name) {
        return NextResponse.json(
          { success: false, error: "Product name is required" },
          { status: 400 },
        );
      }

      const priceCents = parsePriceToCents(plan.price);
      if (priceCents < 100) {
        return NextResponse.json(
          {
            success: false,
            error: `Cannot push "${plan.name}" (${plan.price || "$0"}) to Creem: paid Creem products must be at least $1.00 (100 cents). Free tiers are handled locally.`,
          },
          { status: 400 },
        );
      }

      const interval: IntervalType = plan.interval || "monthly";
      const billingType: "recurring" | "onetime" =
        plan.billingType || (interval === "once" ? "onetime" : "recurring");
      const billingPeriod = INTERVAL_TO_BILLING_PERIOD[interval] || "every-month";

      const created = await creem.products.create({
        name: plan.name,
        description: plan.description || `${plan.name} subscription plan`,
        price: priceCents,
        currency: "USD",
        billingType,
        ...(billingType === "recurring" ? { billingPeriod } : {}),
        ...(plan.successUrl ? { defaultSuccessUrl: plan.successUrl } : {}),
      });

      return NextResponse.json({
        success: true,
        mode: testMode ? "test" : "prod",
        product: created,
      });
    }

    if (action === "push_discount") {
      const discount = body.discount as
        | {
            id: string;
            name?: string;
            code: string;
            type: "percentage" | "fixed";
            percentage?: number;
            amount?: number;
            currency?: string;
            duration?: "forever" | "once" | "repeating";
            durationInMonths?: number;
            maxRedemptions?: number;
            expiryDate?: string;
            appliesToProducts?: string[];
          }
        | undefined;
      const plans = (body.plans || []) as Array<{
        id: string;
        name: string;
        creemProductId?: string;
      }>;

      if (!discount?.code && !discount?.name) {
        return NextResponse.json(
          { success: false, error: "Discount name or code is required" },
          { status: 400 },
        );
      }

      const planMap = new Map(plans.map((p) => [p.id, p]));
      const unresolvedPlans: string[] = [];
      const creemProductIds: string[] = [];
      for (const pid of discount.appliesToProducts || []) {
        if (pid.startsWith("prod_")) {
          creemProductIds.push(pid);
          continue;
        }
        const matched = planMap.get(pid);
        if (matched?.creemProductId) {
          creemProductIds.push(matched.creemProductId);
        } else {
          unresolvedPlans.push(matched?.name || pid);
        }
      }

      if (unresolvedPlans.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Sync or set Creem Product IDs first for: ${unresolvedPlans.join(", ")}`,
          },
          { status: 400 },
        );
      }

      const expiryIso = discount.expiryDate
        ? discount.expiryDate.includes("T")
          ? discount.expiryDate
          : `${discount.expiryDate}T23:59:59Z`
        : undefined;

      const discountPayload: Parameters<typeof creem.discounts.create>[0] = {
        name: discount.name || discount.code,
        code: discount.code || undefined,
        type: discount.type,
        ...(discount.type === "percentage"
          ? { percentage: discount.percentage ?? 20 }
          : {
              amount: discount.amount ?? 1000,
              currency: discount.currency || "USD",
            }),
        duration: discount.duration || "once",
        ...(discount.duration === "repeating" && discount.durationInMonths
          ? { durationInMonths: discount.durationInMonths }
          : {}),
        ...(discount.maxRedemptions ? { maxRedemptions: discount.maxRedemptions } : {}),
        ...(creemProductIds.length > 0 ? { appliesToProducts: creemProductIds } : {}),
      };
      // creem_io@1.0.0 dist/index.d.ts declares expiryDate?: Date while dist/index.js enforces isString(params.expiryDate).
      if (expiryIso) {
        Object.assign(discountPayload, { expiryDate: expiryIso });
      }
      const created = await creem.discounts.create(discountPayload);

      return NextResponse.json({
        success: true,
        mode: testMode ? "test" : "prod",
        discount: created,
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported action: ${action}` },
      { status: 400 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to connect to Creem API",
      },
      { status: 500 },
    );
  }
}
