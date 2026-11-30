// ═══════════════════════════════════════════════════════════════════════════
// MODULE:  payments/ui
// PURPOSE: Next.js 16 React UI components & pages for Creem.io payments:
//          PricingPlans, CustomerPortalButton, SubscriptionManager,
//          CreditsWidget, LicenseActivator, and /billing/success verification.
// ═══════════════════════════════════════════════════════════════════════════

import { CompiledFile, PaymentsPlanConfig } from "@workspace/canvas/types";

/**
 * Generates modern pricing cards component (components/billing/pricing-plans.tsx)
 */
export function generatePricingPlansComponent(
  plans: PaymentsPlanConfig[] = [],
  options: { enableDiscounts?: boolean } = {},
): CompiledFile {
  const defaultPlans =
    plans.length > 0
      ? plans.map((p) => ({
          ...p,
          features: p.features && p.features.length > 0
            ? p.features
            : [
                "Full feature access",
                "Real-time database sync",
                "Dedicated email support",
              ],
          isPopular: p.id.includes("pro"),
        }))
      : [
          {
            id: "plan-free",
            name: "Free Tier",
            price: "$0",
            billingType: "recurring",
            interval: "monthly",
            features: ["Community access", "Basic analytics", "Standard support"],
          },
          {
            id: "plan-pro",
            name: "Pro Plan",
            price: "$29",
            billingType: "recurring",
            interval: "monthly",
            isPopular: true,
            features: ["Unlimited access", "Priority SLA support", "Custom webhooks"],
          },
          {
            id: "plan-enterprise",
            name: "Enterprise",
            price: "$199",
            billingType: "recurring",
            interval: "monthly",
            features: ["Dedicated account manager", "Custom domain", "99.99% uptime SLA"],
          },
        ];

  return {
    filename: "components/billing/pricing-plans.tsx",
    language: "typescript",
    content: `"use client";

import React, { useState } from "react";
import { Check, Loader2, Tag } from "lucide-react";

export interface PlanItem {
  id: string;
  name: string;
  price: string;
  billingType?: "recurring" | "onetime";
  interval: "monthly" | "quarterly" | "semiannual" | "yearly" | "once";
  creemProductId?: string;
  seatBased?: boolean;
  creditsGranted?: number;
  features?: string[];
  isPopular?: boolean;
}

const DEFAULT_PLANS: PlanItem[] = ${JSON.stringify(defaultPlans, null, 2)};

export function PricingPlans({ plans = DEFAULT_PLANS }: { plans?: PlanItem[] }) {
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [discountCode, setDiscountCode] = useState("");
  const [unitsByPlan, setUnitsByPlan] = useState<Record<string, number>>({});

  const filteredPlans = plans.filter(
    (p) => p.interval === billingCycle || p.interval === "once" || p.billingType === "onetime",
  );
  const displayPlans = filteredPlans.length > 0 ? filteredPlans : plans;

  const handleCheckout = async (plan: PlanItem) => {
    try {
      setLoadingPlanId(plan.id);
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: plan.creemProductId || plan.id,
          planId: plan.id,
          units: plan.seatBased ? unitsByPlan[plan.id] || 1 : 1,
          ...(discountCode.trim() ? { discountCode: discountCode.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
      } else {
        alert(data.error || "Failed to initiate checkout");
      }
    } catch (err) {
      console.error("Checkout error:", err);
      alert("An unexpected error occurred. Please try again.");
    } finally {
      setLoadingPlanId(null);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto py-12 px-4 sm:px-6 lg:px-8">
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-10">
        <div className="relative flex p-1 bg-muted/60 rounded-xl border border-border/50">
          <button
            type="button"
            onClick={() => setBillingCycle("monthly")}
            className={\`px-4 py-2 text-xs font-semibold rounded-lg transition-all \${
              billingCycle === "monthly"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }\`}
          >
            Monthly Billing
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle("yearly")}
            className={\`px-4 py-2 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 \${
              billingCycle === "yearly"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }\`}
          >
            Annual Billing
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
              Save 20%
            </span>
          </button>
        </div>

        ${
          options.enableDiscounts
            ? `<div className="flex items-center gap-2 border border-border/60 rounded-xl px-3 py-1.5 bg-background">
          <Tag className="w-3.5 h-3.5 text-muted-foreground" />
          <input
            type="text"
            value={discountCode}
            onChange={(e) => setDiscountCode(e.target.value)}
            placeholder="Promo / discount code"
            className="text-xs bg-transparent outline-none w-36"
          />
        </div>`
            : `{/* Promo code optional */}`
        }
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {displayPlans.map((plan) => {
          const isLoading = loadingPlanId === plan.id;
          return (
            <div
              key={plan.id}
              className={\`relative flex flex-col p-6 rounded-2xl border transition-all duration-200 \${
                plan.isPopular
                  ? "border-emerald-500 bg-card shadow-xl ring-1 ring-emerald-500/20"
                  : "border-border bg-card/60 shadow-sm hover:shadow-md"
              }\`}
            >
              {plan.isPopular && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 text-[11px] font-bold tracking-wide uppercase bg-emerald-500 text-white rounded-full shadow-sm">
                  Most Popular
                </span>
              )}

              <div className="mb-6">
                <h3 className="text-lg font-bold text-foreground">{plan.name}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold tracking-tight text-foreground">
                    {plan.price}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {plan.interval === "once" ? "one-time" : \`/\${plan.interval}\`}
                  </span>
                </div>
                {plan.creditsGranted ? (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
                    Includes {plan.creditsGranted.toLocaleString()} credits
                  </p>
                ) : null}
              </div>

              <ul className="flex-1 space-y-3 mb-6 text-xs text-muted-foreground">
                {(plan.features || ["Full feature access", "Real-time updates"]).map(
                  (feature, fIdx) => (
                    <li key={fIdx} className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>{feature}</span>
                    </li>
                  )
                )}
              </ul>

              {plan.seatBased && (
                <div className="flex items-center justify-between text-xs mb-3 px-2 py-1.5 rounded-lg bg-muted/40 border border-border/50">
                  <span>Seats</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={unitsByPlan[plan.id] || 1}
                    onChange={(e) =>
                      setUnitsByPlan((prev) => ({
                        ...prev,
                        [plan.id]: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-16 text-right bg-background border border-border rounded px-1.5 py-0.5 text-xs"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={isLoading}
                onClick={() => handleCheckout(plan)}
                className={\`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 \${
                  plan.isPopular
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                } disabled:opacity-50\`}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Redirecting to checkout...
                  </>
                ) : plan.price === "$0" ? (
                  "Get Started Free"
                ) : (
                  \`Upgrade to \${plan.name}\`
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
`,
  };
}

/**
 * Generates Customer Portal button component (components/billing/customer-portal-button.tsx)
 */
export function generateCustomerPortalButtonComponent(): CompiledFile {
  return {
    filename: "components/billing/customer-portal-button.tsx",
    language: "typescript",
    content: `"use client";

import React, { useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";

export function CustomerPortalButton({
  customerId,
  label = "Manage Billing & Invoices",
  className = "",
}: {
  customerId?: string;
  label?: string;
  className?: string;
}) {
  const [loading, setLoading] = useState(false);

  const openPortal = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        alert(data.error || "Unable to open billing portal");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      disabled={loading}
      onClick={openPortal}
      className={\`inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium transition-colors disabled:opacity-50 \${className}\`}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
      <span>{label}</span>
    </button>
  );
}
`,
  };
}

/**
 * Generates Subscription & Transactions Manager component (components/billing/subscription-manager.tsx)
 */
export function generateSubscriptionManagerComponent(
  options: { enablePortal?: boolean; enableTransactions?: boolean } = {},
): CompiledFile {
  return {
    filename: "components/billing/subscription-manager.tsx",
    language: "typescript",
    content: `"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Pause, Play, XCircle } from "lucide-react";
${options.enablePortal !== false ? `import { CustomerPortalButton } from "./customer-portal-button";\n` : ""}
export function SubscriptionManager() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [subscription, setSubscription] = useState<Record<string, unknown> | null>(null);
  const [transactions, setTransactions] = useState<Array<Record<string, unknown>>>([]);

  const loadBilling = async () => {
    setLoading(true);
    try {
      const subRes = await fetch("/api/billing/subscription");
      if (subRes.ok) {
        const subData = await subRes.json();
        setSubscription(subData.subscription || null);
      }
      ${
        options.enableTransactions !== false
          ? `const txRes = await fetch("/api/billing/transactions");
      if (txRes.ok) {
        const txData = await txRes.json();
        setTransactions(Array.isArray(txData.items) ? txData.items : []);
      }`
          : ""
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadBilling();
  }, []);

  const runAction = async (endpoint: string, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        await loadBilling();
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground p-4">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading subscription...
      </div>
    );
  }

  const subId = (subscription?.id || subscription?.creemSubscriptionId) as string | undefined;
  const status = String(subscription?.status || "free");

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Subscription</h3>
            <p className="text-xs text-muted-foreground capitalize">Status: {status}</p>
          </div>
          ${options.enablePortal !== false ? `<CustomerPortalButton />` : ""}
        </div>

        {subId && (
          <div className="flex flex-wrap gap-2">
            {status === "paused" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction("/api/billing/subscription/resume", { subscriptionId: subId })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium"
              >
                <Play className="w-3.5 h-3.5" /> Resume
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction("/api/billing/subscription/pause", { subscriptionId: subId })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium"
              >
                <Pause className="w-3.5 h-3.5" /> Pause
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction("/api/billing/subscription/cancel", { subscriptionId: subId, mode: "scheduled" })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-destructive/40 text-destructive text-xs font-medium"
            >
              <XCircle className="w-3.5 h-3.5" /> Cancel at Period End
            </button>
          </div>
        )}
      </div>

      ${
        options.enableTransactions !== false
          ? `{transactions.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h4 className="text-xs font-semibold uppercase text-muted-foreground">Invoices & Transactions</h4>
          <div className="divide-y divide-border text-xs">
            {transactions.map((tx) => (
              <div key={String(tx.id)} className="py-2 flex items-center justify-between">
                <span>{String(tx.description || tx.type || "Payment")}</span>
                <span className="font-mono">
                  {((Number(tx.amount) || 0) / 100).toFixed(2)} {String(tx.currency || "USD")} ({String(tx.status)})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}`
          : ""
      }
    </div>
  );
}
`,
  };
}

/**
 * Generates Checkout Success Verification Page (app/billing/success/page.tsx)
 */
export function generateBillingSuccessPage(successPath: string = "/billing/success"): CompiledFile {
  const cleanPath = successPath.replace(/^\/+/, "").replace(/\/+$/, "");
  const routeFile = cleanPath ? `app/${cleanPath}/page.tsx` : "app/billing/success/page.tsx";
  return {
    filename: routeFile,
    language: "typescript",
    content: `"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, ShieldAlert } from "lucide-react";

export default function BillingSuccessPage() {
  const [state, setState] = useState<"verifying" | "verified" | "invalid">("verifying");

  useEffect(() => {
    const query = window.location.search;
    fetch(\`/api/billing/verify-redirect\${query}\`)
      .then((res) => res.json())
      .then((data) => setState(data?.verified ? "verified" : "invalid"))
      .catch(() => setState("invalid"));
  }, []);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 text-center space-y-4">
        {state === "verifying" && (
          <>
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-primary" />
            <h1 className="text-lg font-bold">Confirming your Creem checkout...</h1>
          </>
        )}
        {state === "verified" && (
          <>
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
            <h1 className="text-lg font-bold">Payment Verified</h1>
            <p className="text-xs text-muted-foreground">
              Your subscription and entitlements are syncing via Creem webhooks.
            </p>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
            >
              Continue to Dashboard
            </Link>
          </>
        )}
        {state === "invalid" && (
          <>
            <ShieldAlert className="w-10 h-10 mx-auto text-amber-500" />
            <h1 className="text-lg font-bold">Could Not Verify Redirect</h1>
            <p className="text-xs text-muted-foreground">
              Access is granted automatically once Creem confirms your payment webhook.
            </p>
            <Link
              href="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg border border-border text-xs font-semibold"
            >
              Return Home
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
`,
  };
}

/**
 * Generates Credits balance & License activator widgets when enabled
 */
export function generateCreditsWidgetComponent(unitLabel: string = "credits"): CompiledFile {
  return {
    filename: "components/billing/credits-widget.tsx",
    language: "typescript",
    content: `"use client";

import React, { useEffect, useState } from "react";
import { Coins } from "lucide-react";

export function CreditsWidget() {
  const [balance, setBalance] = useState<number>(0);

  useEffect(() => {
    fetch("/api/billing/credits")
      .then((r) => r.json())
      .then((d) => setBalance(Number(d?.account?.balance || 0)))
      .catch(() => {});
  }, []);

  return (
    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-card text-xs">
      <Coins className="w-3.5 h-3.5 text-emerald-500" />
      <span className="font-mono font-semibold">{balance.toLocaleString()}</span>
      <span className="text-muted-foreground">${unitLabel}</span>
    </div>
  );
}
`,
  };
}

export function generateLicenseActivatorComponent(): CompiledFile {
  return {
    filename: "components/billing/license-activator.tsx",
    language: "typescript",
    content: `"use client";

import React, { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";

export function LicenseActivator() {
  const [key, setKey] = useState("");
  const [instanceName, setInstanceName] = useState("My Device");
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const activate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/licenses/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, instanceName }),
      });
      const data = await res.json();
      setStatus(res.ok ? \`Activated (\${data.license?.status || "active"})\` : data.error || "Failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={activate} className="rounded-xl border border-border bg-card p-4 space-y-3 max-w-md">
      <div className="flex items-center gap-2 text-xs font-semibold">
        <KeyRound className="w-4 h-4 text-emerald-500" /> Activate Software License
      </div>
      <input
        className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background font-mono"
        placeholder="creem_lic_..."
        value={key}
        onChange={(e) => setKey(e.target.value)}
        required
      />
      <input
        className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background"
        placeholder="Instance name"
        value={instanceName}
        onChange={(e) => setInstanceName(e.target.value)}
        required
      />
      <button
        type="submit"
        disabled={loading}
        className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2"
      >
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        Activate License
      </button>
      {status && <p className="text-xs text-muted-foreground">{status}</p>}
    </form>
  );
}
`,
  };
}
