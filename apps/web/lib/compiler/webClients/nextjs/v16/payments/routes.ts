// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  payments/routes
// PURPOSE: Next.js 16 App Router API handlers for Creem.io payments:
//          checkout, redirect verification, webhooks, portal, subscriptions,
//          products, transactions, discounts, licenses, credits, and meters.
// ═══════════════════════════════════════════════════════════════════════════

import {
  CompiledFile,
  PaymentsCustomFieldConfig,
  PaymentsDiscountConfig,
  PaymentsMeterConfig,
  PaymentsPlanConfig,
} from "@workspace/canvas/types";

function buildSessionResolverBlock(hasAuth: boolean): {
  imports: string;
  resolveSession: string;
} {
  if (!hasAuth) {
    return {
      imports: "",
      resolveSession: `    const sessionUser: { id?: string; email?: string; creemCustomerId?: string } | null = null;`,
    };
  }
  return {
    imports: `import { auth } from "@/lib/auth";\nimport { headers } from "next/headers";\n`,
    resolveSession: `    const session = await auth.api.getSession({ headers: await headers() });
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized: Active user session required" },
        { status: 401 }
      );
    }
    const sessionUser = session.user as { id: string; email: string; creemCustomerId?: string };`,
  };
}

/**
 * Generates Checkout creation route (app/api/billing/checkout/route.ts)
 */
export function generateCreemCheckoutRoute(
  hasAuth: boolean = true,
  options: {
    plans?: PaymentsPlanConfig[];
    successUrl?: string;
    customFields?: PaymentsCustomFieldConfig[];
  } = {},
): CompiledFile {
  const planEnvMap: Record<string, string> = {};
  (options.plans || []).forEach((p) => {
    const slug = (p.name || p.id).toUpperCase().replace(/[^A-Z0-9]+/g, "_");
    const envVar = p.creemProductIdEnv || `CREEM_PRODUCT_ID_${slug}`;
    planEnvMap[p.id] = p.creemProductId || envVar;
  });
  const defaultSuccessPath = options.successUrl || "/billing/success";
  const configuredCustomFields =
    options.customFields && options.customFields.length > 0
      ? options.customFields.slice(0, 3)
      : null;
  const defaultCustomFieldsDecl = configuredCustomFields
    ? `\nconst DEFAULT_CUSTOM_FIELDS = ${JSON.stringify(configuredCustomFields)};\n`
    : "";
  const customFieldsSpread = configuredCustomFields
    ? `customFields: Array.isArray(customFields) && customFields.length > 0
        ? customFields.slice(0, 3)
        : Array.isArray(customField) && customField.length > 0
          ? customField.slice(0, 3)
          : DEFAULT_CUSTOM_FIELDS,`
    : `...(Array.isArray(customFields) && customFields.length > 0
        ? { customFields: customFields.slice(0, 3) }
        : Array.isArray(customField) && customField.length > 0
          ? { customFields: customField.slice(0, 3) }
          : {}),`;

  if (hasAuth) {
    return {
      filename: "app/api/billing/checkout/route.ts",
      language: "typescript",
      content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

const PLAN_PRODUCT_MAP: Record<string, string> = ${JSON.stringify(planEnvMap)};
${defaultCustomFieldsDecl}
function resolveCreemProductId(inputId: string): string {
  const mapped = PLAN_PRODUCT_MAP[inputId];
  if (!mapped) return inputId;
  if (mapped.startsWith("prod_")) return mapped;
  return process.env[mapped] || inputId;
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session?.user?.email) {
      return NextResponse.json(
        { error: "Unauthorized: Active user session required" },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const {
      productId,
      planId,
      units,
      discountCode,
      returnUrl,
      requestId,
      customFields,
      customField,
    } = body;

    const rawProduct = productId || planId;
    if (!rawProduct) {
      return NextResponse.json(
        { error: "Missing required productId" },
        { status: 400 }
      );
    }

    const resolvedProductId = resolveCreemProductId(String(rawProduct));
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const successUrl = returnUrl || \`\${appUrl}${defaultSuccessPath}\`;

    const sessObj = session.session as Record<string, unknown>;
    const userObj = session.user as Record<string, unknown>;
    const existingCustomerId =
      (typeof sessObj.creemCustomerId === "string" && sessObj.creemCustomerId) ||
      (typeof userObj.creemCustomerId === "string" && userObj.creemCustomerId) ||
      undefined;

    const checkout = await creem.checkouts.create({
      productId: resolvedProductId,
      requestId: requestId || \`chk-\${session.user.id}-\${resolvedProductId}-\${Math.floor(Date.now() / 60000)}\`,
      units: typeof units === "number" && units > 0 ? Math.floor(units) : 1,
      ...(discountCode ? { discountCode: String(discountCode) } : {}),
      ${customFieldsSpread}
      successUrl,
      customer: existingCustomerId
        ? { id: existingCustomerId }
        : { email: session.user.email },
      metadata: {
        userId: session.user.id,
        referenceId: session.user.id,
        planId: String(planId || rawProduct),
      },
    });

    return NextResponse.json({
      checkoutId: checkout.id,
      checkoutUrl: checkout.checkoutUrl,
    });
  } catch (error) {
    console.error("Creem checkout session creation error:", error);
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 }
    );
  }
}
`,
    };
  }

  return {
    filename: "app/api/billing/checkout/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";

const PLAN_PRODUCT_MAP: Record<string, string> = ${JSON.stringify(planEnvMap)};
${defaultCustomFieldsDecl}
function resolveCreemProductId(inputId: string): string {
  const mapped = PLAN_PRODUCT_MAP[inputId];
  if (!mapped) return inputId;
  if (mapped.startsWith("prod_")) return mapped;
  return process.env[mapped] || inputId;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const {
      productId,
      planId,
      returnUrl,
      email,
      customerEmail,
      customerId,
      userId,
      units,
      discountCode,
      requestId,
      customFields,
      customField,
    } = body;

    const rawProduct = productId || planId;
    if (!rawProduct) {
      return NextResponse.json(
        { error: "Missing required productId" },
        { status: 400 }
      );
    }

    const targetEmail = email || customerEmail;
    if (!customerId && !targetEmail) {
      return NextResponse.json(
        { error: "Missing required customer email" },
        { status: 400 }
      );
    }

    const resolvedProductId = resolveCreemProductId(String(rawProduct));
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const successUrl = returnUrl || \`\${appUrl}${defaultSuccessPath}\`;

    const checkout = await creem.checkouts.create({
      productId: resolvedProductId,
      requestId: requestId || undefined,
      units: typeof units === "number" && units > 0 ? Math.floor(units) : 1,
      ...(discountCode ? { discountCode: String(discountCode) } : {}),
      ${customFieldsSpread}
      successUrl,
      customer: customerId ? { id: String(customerId) } : { email: String(targetEmail) },
      metadata: {
        userId: userId ?? null,
        referenceId: userId ?? null,
        planId: String(planId || rawProduct),
      },
    });

    return NextResponse.json({
      checkoutId: checkout.id,
      checkoutUrl: checkout.checkoutUrl,
    });
  } catch (error) {
    console.error("Creem checkout session creation error:", error);
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 }
    );
  }
}
`,
  };
}

/**
 * Generates Redirect Verification endpoint (app/api/billing/verify-redirect/route.ts)
 */
export function generateCreemVerifyRedirectRoute(): CompiledFile {
  return {
    filename: "app/api/billing/verify-redirect/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
import { verifyCreemRedirectSignature } from "@/lib/creem/verify-redirect";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const { valid } = verifyCreemRedirectSignature(searchParams);

    if (!valid) {
      return NextResponse.json(
        { verified: false, error: "Invalid Creem redirect signature" },
        { status: 400 }
      );
    }

    const checkoutId = searchParams.get("checkout_id");
    const checkout = checkoutId
      ? await creem.checkouts.get({ checkoutId }).catch(() => null)
      : null;

    return NextResponse.json({
      verified: true,
      checkoutId,
      orderId: searchParams.get("order_id"),
      customerId: searchParams.get("customer_id"),
      subscriptionId: searchParams.get("subscription_id"),
      productId: searchParams.get("product_id"),
      status: checkout?.status || "completed",
    });
  } catch (error) {
    console.error("Redirect verification error:", error);
    return NextResponse.json(
      { verified: false, error: "Failed to verify redirect" },
      { status: 500 }
    );
  }
}
`,
  };
}

/**
 * Generates the Creem Webhook handler with timing-safe HMAC-SHA256 verification,
 * event.id deduplication, and full lifecycle event coverage (app/api/webhooks/creem/route.ts)
 */
export function generateCreemWebhookRoute(
  webhookSecretEnv: string = "CREEM_WEBHOOK_SECRET",
  options: {
    enableCredits?: boolean;
    enableLicenses?: boolean;
    enableOrders?: boolean;
    creditUnitLabel?: string;
    autoGrantOnRenewal?: boolean;
  } = {},
): CompiledFile {
  return {
    filename: "app/api/webhooks/creem/route.ts",
    language: "typescript",
    content: `import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  claimWebhookEvent,
  syncSubscriptionToDatabase,
  syncOrderToDatabase,
  syncLicenseToDatabase,
  adjustLocalCredits,
  getCreditsForPlan,
} from "@/lib/billing/sync-subscription";

export const dynamic = "force-dynamic";

async function verifySignature(payload: string, signature: string, secret: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const expectedHex = Array.from(new Uint8Array(signatureBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expectedHex, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function POST(request: NextRequest) {
  try {
    const payloadString = await request.text();
    const signature = request.headers.get("creem-signature");

    if (!signature) {
      return NextResponse.json({ error: "Missing creem-signature header" }, { status: 400 });
    }

    const webhookSecret = process.env.${webhookSecretEnv};
    if (!webhookSecret) {
      console.error("Webhook secret environment variable ${webhookSecretEnv} is not configured");
      return NextResponse.json({ error: "Server misconfiguration" }, { status: 500 });
    }

    const isValid = await verifySignature(payloadString, signature, webhookSecret);
    if (!isValid) {
      console.error("Invalid Creem webhook signature");
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const event = JSON.parse(payloadString);
    const eventId: string = event.id || "";
    const eventType: string = event.eventType || event.type || "";
    const eventData = event.object || event.data || {};

    const claimed = await claimWebhookEvent(eventId, eventType);
    if (!claimed) {
      return NextResponse.json({ received: true, deduplicated: true });
    }

    const customerObj = typeof eventData.customer === "object" ? eventData.customer : undefined;
    const productObj = typeof eventData.product === "object" ? eventData.product : undefined;
    const subscriptionObj = typeof eventData.subscription === "object" ? eventData.subscription : undefined;

    const customerId = customerObj?.id || (typeof eventData.customer === "string" ? eventData.customer : "");
    const customerEmail = customerObj?.email || "";
    const productId = productObj?.id || (typeof eventData.product === "string" ? eventData.product : "");
    const metadata = eventData.metadata || subscriptionObj?.metadata || {};
    const userId = metadata.userId || metadata.referenceId || undefined;
    const planName = String(
      metadata.planId || productObj?.name || metadata.plan || "pro"
    ).toLowerCase();

    switch (eventType) {
      case "checkout.completed": {
        if (eventData.order?.id) {
          await syncOrderToDatabase({
            userId,
            creemOrderId: eventData.order.id,
            creemTransactionId: eventData.order.transaction,
            creemCustomerId: customerId,
            productId,
            amount: eventData.order.amount,
            currency: eventData.order.currency,
            type: eventData.order.type,
            status: eventData.order.status || "paid",
          });
        }

        // Persist any issued software license keys
        const features = Array.isArray(eventData.feature) ? eventData.feature : [];
        for (const feat of features) {
          if (feat?.license?.key) {
            await syncLicenseToDatabase({
              userId,
              orderId: eventData.order?.id,
              creemLicenseKey: feat.license.key,
              status: feat.license.status || "inactive",
              activationCount: feat.license.activation ?? 0,
              activationLimit: feat.license.activation_limit ?? feat.license.activationLimit ?? null,
              expiresAt: feat.license.expires_at ?? feat.license.expiresAt ?? null,
            });
          }
        }

        if (subscriptionObj?.id) {
          await syncSubscriptionToDatabase({
            userId,
            customerEmail,
            creemCustomerId: customerId,
            creemSubscriptionId: subscriptionObj.id,
            productId,
            plan: planName,
            status: subscriptionObj.status || "active",
            units: eventData.units ?? 1,
            currentPeriodStart: subscriptionObj.current_period_start_date || subscriptionObj.currentPeriodStartDate || Date.now(),
            currentPeriodEnd: subscriptionObj.current_period_end_date || subscriptionObj.currentPeriodEndDate || (Date.now() + 30 * 24 * 60 * 60 * 1000),
          });
        }

        ${options.enableCredits ? `const checkoutCredits = getCreditsForPlan(metadata.planId || planName);
        if (checkoutCredits > 0) {
          await adjustLocalCredits({
            userId,
            creemCustomerId: customerId,
            amount: checkoutCredits,
            type: "grant",
            reference: \`checkout:\${eventData.id || eventId}\`,
            unitLabel: ${JSON.stringify(options.creditUnitLabel || "credits")},
          });
        }` : "// Credits disabled"}
        break;
      }

      case "subscription.active":
      case "subscription.trialing":
      case "subscription.paid":
      case "subscription.update": {
        const mappedStatus =
          eventType === "subscription.trialing"
            ? "trialing"
            : eventData.status === "scheduled_cancel"
            ? "scheduled_cancel"
            : "active";
        await syncSubscriptionToDatabase({
          userId,
          customerEmail,
          creemCustomerId: customerId,
          creemSubscriptionId: eventData.id || "",
          productId,
          plan: planName,
          status: mappedStatus,
          units: eventData.items?.[0]?.units ?? 1,
          currentPeriodStart: eventData.current_period_start_date || eventData.currentPeriodStartDate || Date.now(),
          currentPeriodEnd: eventData.current_period_end_date || eventData.currentPeriodEndDate || (Date.now() + 30 * 24 * 60 * 60 * 1000),
          cancelAtPeriodEnd: mappedStatus === "scheduled_cancel",
        });

        ${options.enableCredits && options.autoGrantOnRenewal !== false ? `if (eventType === "subscription.paid") {
          const renewalCredits = getCreditsForPlan(metadata.planId || planName);
          if (renewalCredits > 0) {
            await adjustLocalCredits({
              userId,
              creemCustomerId: customerId,
              amount: renewalCredits,
              type: "grant",
              reference: \`sub_paid:\${eventId || eventData.last_transaction_id || Date.now()}\`,
              unitLabel: ${JSON.stringify(options.creditUnitLabel || "credits")},
            });
          }
        }` : "// Renewal credits disabled"}
        break;
      }

      case "subscription.scheduled_cancel": {
        await syncSubscriptionToDatabase({
          userId,
          customerEmail,
          creemCustomerId: customerId,
          creemSubscriptionId: eventData.id || "",
          productId,
          plan: planName,
          status: "scheduled_cancel",
          currentPeriodStart: eventData.current_period_start_date || eventData.currentPeriodStartDate,
          currentPeriodEnd: eventData.current_period_end_date || eventData.currentPeriodEndDate,
          cancelAtPeriodEnd: true,
        });
        break;
      }

      case "subscription.paused":
      case "subscription.past_due":
      case "subscription.unpaid":
      case "subscription.canceled":
      case "subscription.expired": {
        const statusMap: Record<string, "paused" | "past_due" | "unpaid" | "canceled" | "expired"> = {
          "subscription.paused": "paused",
          "subscription.past_due": "past_due",
          "subscription.unpaid": "unpaid",
          "subscription.canceled": "canceled",
          "subscription.expired": "expired",
        };
        const nextStatus = statusMap[eventType] || "canceled";
        await syncSubscriptionToDatabase({
          userId,
          customerEmail,
          creemCustomerId: customerId,
          creemSubscriptionId: eventData.id || "",
          productId,
          plan: nextStatus === "expired" || nextStatus === "canceled" || nextStatus === "unpaid" ? "free" : planName,
          status: nextStatus,
          currentPeriodStart: eventData.current_period_start_date || eventData.currentPeriodStartDate,
          currentPeriodEnd: eventData.current_period_end_date || eventData.currentPeriodEndDate,
          cancelAtPeriodEnd: nextStatus === "canceled",
        });
        break;
      }

      case "refund.created":
      case "dispute.created": {
        if (eventData.order) {
          await syncOrderToDatabase({
            userId,
            creemOrderId: String(eventData.order),
            creemTransactionId: eventData.transaction?.id,
            creemCustomerId: customerId,
            status: eventType === "refund.created" ? "refunded" : "disputed",
          });
        }
        const subId = typeof eventData.subscription === "string"
          ? eventData.subscription
          : eventData.subscription?.id;
        if (subId) {
          await syncSubscriptionToDatabase({
            userId,
            customerEmail,
            creemCustomerId: customerId,
            creemSubscriptionId: subId,
            plan: "free",
            status: "canceled",
          });
        }
        break;
      }

      default:
        console.log(\`[Creem] Unhandled event type: \${eventType}\`);
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[Creem Webhook] Processing error:", err);
    return NextResponse.json({ error: "Failed to process webhook" }, { status: 400 });
  }
}
`,
  };
}

/**
 * Generates products catalog API route (app/api/billing/products/route.ts)
 */
export function generateCreemProductsRoute(plans: PaymentsPlanConfig[] = []): CompiledFile {
  return {
    filename: "app/api/billing/products/route.ts",
    language: "typescript",
    content: `import { NextResponse } from "next/server";
import { creem } from "@/lib/creem";

export const revalidate = 3600;

export const SUBSCRIPTION_PLANS = ${JSON.stringify(plans, null, 2)};

export async function GET() {
  try {
    const live = await creem.products.list({ limit: 100 });
    return NextResponse.json({
      plans: SUBSCRIPTION_PLANS,
      creemProducts: live?.items || [],
    });
  } catch {
    return NextResponse.json({
      plans: SUBSCRIPTION_PLANS,
      creemProducts: [],
    });
  }
}
`,
  };
}

/**
 * Generates Customer Portal link API route (app/api/billing/portal/route.ts)
 */
export function generateCreemPortalRoute(hasAuth: boolean = true): CompiledFile {
  const { imports, resolveSession } = buildSessionResolverBlock(hasAuth);
  return {
    filename: "app/api/billing/portal/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const body = await request.json().catch(() => ({}));
    let customerId =
      (sessionUser?.creemCustomerId as string | undefined) ||
      (typeof body?.customerId === "string" ? body.customerId : undefined);

    if (!customerId && sessionUser?.email) {
      const customer = await creem.customers.get({ email: sessionUser.email }).catch(() => null);
      customerId = customer?.id;
    }

    if (!customerId) {
      return NextResponse.json(
        { error: "No Creem customer found for this account" },
        { status: 404 }
      );
    }

    const portal = await creem.customers.createPortal({ customerId });
    return NextResponse.json({ url: portal.customerPortalLink });
  } catch (error) {
    console.error("Creem customer portal error:", error);
    return NextResponse.json(
      { error: "Failed to create customer portal link" },
      { status: 500 }
    );
  }
}
`,
  };
}

/**
 * Generates Subscription status & lifecycle routes (get, upgrade, update, cancel, pause, resume)
 */
export function generateCreemSubscriptionRoutes(hasAuth: boolean = true): CompiledFile[] {
  const { imports, resolveSession } = buildSessionResolverBlock(hasAuth);

  const ownershipGuard = hasAuth
    ? `    const db = (await import("@workspace/db").catch(() => null)) as Record<string, (...a: unknown[]) => unknown> | null;
    if (db && typeof db.findSubscriptionsByUserId === "function" && sessionUser?.id) {
      const userSubs = await Promise.resolve(db.findSubscriptionsByUserId(sessionUser.id));
      if (Array.isArray(userSubs) && userSubs.length > 0) {
        const owns = userSubs.some((s: Record<string, unknown>) => s?.creemSubscriptionId === subscriptionId);
        if (!owns) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 });
        }
      }
    }`
    : "";

  const statusRoute: CompiledFile = {
    filename: "app/api/billing/subscription/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
${resolveSession}
    const querySubId = request.nextUrl.searchParams.get("subscriptionId");
    const db = (await import("@workspace/db").catch(() => null)) as Record<string, (...a: unknown[]) => unknown> | null;

    let localSub: Record<string, unknown> | null = null;
    if (db && typeof db.findSubscriptionsByUserId === "function" && sessionUser?.id) {
      const subs = await Promise.resolve(db.findSubscriptionsByUserId(sessionUser.id));
      localSub = Array.isArray(subs) && subs.length > 0 ? (subs[0] as Record<string, unknown>) : null;
    }

    const subId = querySubId || (localSub?.creemSubscriptionId as string | undefined);
    const liveSub = subId ? await creem.subscriptions.get({ subscriptionId: subId }).catch(() => null) : null;

    return NextResponse.json({
      subscription: liveSub || localSub,
      local: localSub,
    });
  } catch (error) {
    console.error("Get subscription error:", error);
    return NextResponse.json({ error: "Failed to fetch subscription" }, { status: 500 });
  }
}
`,
  };

  const upgradeRoute: CompiledFile = {
    filename: "app/api/billing/subscription/upgrade/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { subscriptionId, productId, updateBehavior = "proration-charge-immediately" } = await request.json();
    if (!subscriptionId || !productId) {
      return NextResponse.json({ error: "Missing subscriptionId or productId" }, { status: 400 });
    }
${ownershipGuard}
    const updated = await creem.subscriptions.upgrade({
      subscriptionId,
      productId,
      updateBehavior,
    });
    return NextResponse.json({ subscription: updated });
  } catch (error) {
    console.error("Upgrade subscription error:", error);
    return NextResponse.json({ error: "Failed to upgrade subscription" }, { status: 500 });
  }
}
`,
  };

  const cancelRoute: CompiledFile = {
    filename: "app/api/billing/subscription/cancel/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { subscriptionId, mode = "scheduled" } = await request.json();
    if (!subscriptionId) {
      return NextResponse.json({ error: "Missing subscriptionId" }, { status: 400 });
    }
${ownershipGuard}
    const canceled = await creem.subscriptions.cancel({ subscriptionId, mode });
    return NextResponse.json({ subscription: canceled });
  } catch (error) {
    console.error("Cancel subscription error:", error);
    return NextResponse.json({ error: "Failed to cancel subscription" }, { status: 500 });
  }
}
`,
  };

  const pauseRoute: CompiledFile = {
    filename: "app/api/billing/subscription/pause/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { subscriptionId } = await request.json();
    if (!subscriptionId) {
      return NextResponse.json({ error: "Missing subscriptionId" }, { status: 400 });
    }
${ownershipGuard}
    const paused = await creem.subscriptions.pause({ subscriptionId });
    return NextResponse.json({ subscription: paused });
  } catch (error) {
    console.error("Pause subscription error:", error);
    return NextResponse.json({ error: "Failed to pause subscription" }, { status: 500 });
  }
}
`,
  };

  const resumeRoute: CompiledFile = {
    filename: "app/api/billing/subscription/resume/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { subscriptionId } = await request.json();
    if (!subscriptionId) {
      return NextResponse.json({ error: "Missing subscriptionId" }, { status: 400 });
    }
${ownershipGuard}
    const resumed = await creem.subscriptions.resume({ subscriptionId });
    return NextResponse.json({ subscription: resumed });
  } catch (error) {
    console.error("Resume subscription error:", error);
    return NextResponse.json({ error: "Failed to resume subscription" }, { status: 500 });
  }
}
`,
  };

  const updateRoute: CompiledFile = {
    filename: "app/api/billing/subscription/update/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { subscriptionId, items, updateBehavior = "proration-charge-immediately" } = await request.json();
    if (!subscriptionId || !Array.isArray(items)) {
      return NextResponse.json({ error: "Missing subscriptionId or items" }, { status: 400 });
    }
${ownershipGuard}
    const updated = await creem.subscriptions.update({
      subscriptionId,
      items,
      updateBehavior,
    });
    return NextResponse.json({ subscription: updated });
  } catch (error) {
    console.error("Update subscription error:", error);
    return NextResponse.json({ error: "Failed to update subscription" }, { status: 500 });
  }
}
`,
  };

  return [statusRoute, upgradeRoute, updateRoute, cancelRoute, pauseRoute, resumeRoute];
}

/**
 * Generates Transactions list route (app/api/billing/transactions/route.ts)
 */
export function generateCreemTransactionsRoute(hasAuth: boolean = true): CompiledFile {
  const { imports, resolveSession } = buildSessionResolverBlock(hasAuth);
  return {
    filename: "app/api/billing/transactions/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
${imports}
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
${resolveSession}
    const queryCustomerId = request.nextUrl.searchParams.get("customerId") || undefined;
    let customerId = sessionUser?.creemCustomerId || queryCustomerId;

    if (!customerId && sessionUser?.email) {
      const customer = await creem.customers.get({ email: sessionUser.email }).catch(() => null);
      customerId = customer?.id;
    }

    if (!customerId) {
      return NextResponse.json({ items: [] });
    }

    const page = Number(request.nextUrl.searchParams.get("page") || 1);
    const limit = Number(request.nextUrl.searchParams.get("limit") || 20);
    const list = await creem.transactions.list({ customerId, page, limit });
    return NextResponse.json(list);
  } catch (error) {
    console.error("Creem transactions list error:", error);
    return NextResponse.json({ error: "Failed to load transactions" }, { status: 500 });
  }
}
`,
  };
}

/**
 * Generates Discount validation route (app/api/billing/discounts/validate/route.ts)
 */
export function generateCreemDiscountsRoute(
  discounts: PaymentsDiscountConfig[] = [],
  plans: PaymentsPlanConfig[] = [],
): CompiledFile {
  const planById = new Map(plans.map((p) => [p.id, p]));
  const discountScopeMap = Object.fromEntries(
    discounts
      .filter((d) => d.code)
      .map((d) => {
        const expanded = Array.from(
          new Set(
            (d.appliesToProducts || []).flatMap((pid) => {
              const plan = planById.get(pid);
              return plan?.creemProductId ? [pid, plan.creemProductId] : [pid];
            }),
          ),
        );
        return [d.code.trim().toUpperCase(), expanded];
      }),
  );

  return {
    filename: "app/api/billing/discounts/validate/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";

const CONFIGURED_DISCOUNT_PRODUCTS: Record<string, string[]> = ${JSON.stringify(discountScopeMap, null, 2)};

export async function POST(request: NextRequest) {
  try {
    const { code, productId } = await request.json();
    if (!code) {
      return NextResponse.json({ error: "Missing discount code" }, { status: 400 });
    }
    const normalizedCode = String(code).trim();
    const discount = await creem.discounts.get({ discountCode: normalizedCode });
    const configuredProducts = CONFIGURED_DISCOUNT_PRODUCTS[normalizedCode.toUpperCase()];
    const appliesToProducts =
      Array.isArray(discount.appliesToProducts) && discount.appliesToProducts.length > 0
        ? discount.appliesToProducts
        : configuredProducts || [];
    const productEligible =
      !productId ||
      appliesToProducts.length === 0 ||
      appliesToProducts.includes(String(productId));
    const isValid = discount.status === "active" && productEligible;
    return NextResponse.json({
      valid: isValid,
      ...(productId && !productEligible
        ? { error: "Discount code does not apply to this product" }
        : {}),
      discount: {
        id: discount.id,
        code: discount.code,
        type: discount.type,
        percentage: discount.percentage,
        amount: discount.amount,
        currency: discount.currency,
        duration: discount.duration,
        status: discount.status,
        appliesToProducts,
      },
    });
  } catch {
    return NextResponse.json({ valid: false, error: "Invalid or expired discount code" }, { status: 404 });
  }
}
`,
  };
}

/**
 * Generates License Key routes (activate, deactivate, validate)
 */
export function generateCreemLicenseRoutes(): CompiledFile[] {
  const activate: CompiledFile = {
    filename: "app/api/licenses/activate/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
import { syncLicenseToDatabase } from "@/lib/billing/sync-subscription";

export async function POST(request: NextRequest) {
  try {
    const { key, instanceName } = await request.json();
    if (!key || !instanceName) {
      return NextResponse.json({ error: "Missing key or instanceName" }, { status: 400 });
    }
    const license = await creem.licenses.activate({ key, instanceName });
    await syncLicenseToDatabase({
      creemLicenseKey: license.key,
      instanceId: license.instance?.id,
      instanceName: license.instance?.name || instanceName,
      status: license.status,
      activationCount: license.activation,
      activationLimit: license.activationLimit,
      expiresAt: license.expiresAt,
    });
    return NextResponse.json({ license });
  } catch (error) {
    console.error("License activation error:", error);
    return NextResponse.json({ error: "Failed to activate license" }, { status: 400 });
  }
}
`,
  };

  const deactivate: CompiledFile = {
    filename: "app/api/licenses/deactivate/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";
import { syncLicenseToDatabase } from "@/lib/billing/sync-subscription";

export async function POST(request: NextRequest) {
  try {
    const { key, instanceId } = await request.json();
    if (!key || !instanceId) {
      return NextResponse.json({ error: "Missing key or instanceId" }, { status: 400 });
    }
    const license = await creem.licenses.deactivate({ key, instanceId });
    await syncLicenseToDatabase({
      creemLicenseKey: license.key,
      instanceId: "",
      status: license.status,
      activationCount: license.activation,
      activationLimit: license.activationLimit,
      expiresAt: license.expiresAt,
    });
    return NextResponse.json({ license });
  } catch (error) {
    console.error("License deactivation error:", error);
    return NextResponse.json({ error: "Failed to deactivate license" }, { status: 400 });
  }
}
`,
  };

  const validate: CompiledFile = {
    filename: "app/api/licenses/validate/route.ts",
    language: "typescript",
    content: `import { NextRequest, NextResponse } from "next/server";
import { creem } from "@/lib/creem";

export async function POST(request: NextRequest) {
  try {
    const { key, instanceId } = await request.json();
    if (!key || !instanceId) {
      return NextResponse.json({ error: "Missing key or instanceId" }, { status: 400 });
    }
    const license = await creem.licenses.validate({ key, instanceId });
    return NextResponse.json({ valid: license.status === "active", license });
  } catch {
    return NextResponse.json({ valid: false, error: "Invalid license key or instance" }, { status: 400 });
  }
}
`,
  };

  return [activate, deactivate, validate];
}

/**
 * Generates Customer Credits & Usage Meters API routes
 */
export function generateCreemCreditsAndMetersRoutes(
  hasAuth: boolean = true,
  options: {
    enableCredits?: boolean;
    enableMeters?: boolean;
    creditUnitLabel?: string;
    meters?: PaymentsMeterConfig[];
  } = {},
): CompiledFile[] {
  const { imports, resolveSession } = buildSessionResolverBlock(hasAuth);
  const files: CompiledFile[] = [];

  if (options.enableCredits) {
    files.push({
      filename: "app/api/billing/credits/route.ts",
      language: "typescript",
      content: `import { NextRequest, NextResponse } from "next/server";
import { adjustLocalCredits } from "@/lib/billing/sync-subscription";
import { createCreemCreditAccount, creditCreemAccount, debitCreemAccount } from "@/lib/creem/rest";
${imports}
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
${resolveSession}
    const userId = sessionUser?.id || request.nextUrl.searchParams.get("userId") || "";
    const db = (await import("@workspace/db").catch(() => null)) as Record<string, (...a: unknown[]) => unknown> | null;
    if (db && userId) {
      const list =
        (await Promise.resolve(db.findAllCreditAccounts?.(500, 0))) ||
        (await Promise.resolve(db.findAllCredit_accounts?.(500, 0)));
      if (Array.isArray(list)) {
        const account = list.find((a: Record<string, unknown>) => a?.userId === userId);
        if (account) return NextResponse.json({ account });
      }
    }
    return NextResponse.json({ account: { userId, balance: 0, unitLabel: ${JSON.stringify(options.creditUnitLabel || "credits")} } });
  } catch (error) {
    console.error("Get credits error:", error);
    return NextResponse.json({ error: "Failed to load credits" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { action = "debit", amount, reference, creemAccountId } = await request.json();
    const numericAmount = Math.abs(Number(amount) || 0);
    if (numericAmount <= 0 || !reference) {
      return NextResponse.json({ error: "Invalid amount or reference" }, { status: 400 });
    }

    if (creemAccountId) {
      if (action === "grant") {
        await creditCreemAccount(creemAccountId, numericAmount, String(reference));
      } else {
        await debitCreemAccount(creemAccountId, numericAmount, String(reference));
      }
    } else if (action === "init" && sessionUser?.creemCustomerId) {
      const created = await createCreemCreditAccount({
        customerId: sessionUser.creemCustomerId,
        unitLabel: ${JSON.stringify(options.creditUnitLabel || "credits")},
      });
      return NextResponse.json({ creemAccount: created });
    }

    const result = await adjustLocalCredits({
      userId: sessionUser?.id,
      creemCustomerId: sessionUser?.creemCustomerId,
      amount: action === "grant" ? numericAmount : -numericAmount,
      type: action === "grant" ? "grant" : "debit",
      reference: String(reference),
      unitLabel: ${JSON.stringify(options.creditUnitLabel || "credits")},
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("Credits mutation error:", error);
    return NextResponse.json({ error: "Failed to update credits" }, { status: 500 });
  }
}
`,
    });
  }

  if (options.enableMeters) {
    files.push({
      filename: "app/api/billing/meters/route.ts",
      language: "typescript",
      content: `import { NextRequest, NextResponse } from "next/server";
import { recordCreemMeterEvent } from "@/lib/creem/rest";
${imports}
export const CONFIGURED_METERS = ${JSON.stringify(options.meters || [], null, 2)};

export async function POST(request: NextRequest) {
  try {
${resolveSession}
    const { eventName, customerId, value = 1, idempotencyKey, metadata } = await request.json();
    const targetCustomerId = customerId || sessionUser?.creemCustomerId;
    if (!eventName || !targetCustomerId) {
      return NextResponse.json({ error: "Missing eventName or customerId" }, { status: 400 });
    }
    const res = await recordCreemMeterEvent({
      eventName: String(eventName),
      customerId: String(targetCustomerId),
      value: Number(value) || 1,
      idempotencyKey,
      metadata,
    });
    return NextResponse.json({ ok: true, result: res });
  } catch (error) {
    console.error("Record meter event error:", error);
    return NextResponse.json({ error: "Failed to record meter event" }, { status: 500 });
  }
}
`,
    });
  }

  return files;
}
