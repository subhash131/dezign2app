"use client";

import { useEffect, useState } from "react";
import { BillingCycle, PlanCard, type Plan } from "./plan-card";

type PricingProps = {
  hideHeader?: boolean;
  hideToggle?: boolean;
  externalBilling?: BillingCycle;
};

interface CreemProductItem {
  id: string;
  name: string;
  description?: string;
  price?: number;
  billing_type?: string;
  billingType?: string;
  billing_period?: string;
  billingPeriod?: string;
  billing_cycle?: string;
  billingCycle?: string;
  interval?: string;
  period?: string;
  metadata?: Record<string, string | undefined>;
}

function normalizeBillingPeriod(
  item: CreemProductItem,
): "every-month" | "every-year" {
  const period = String(
    item.billing_period ||
      item.billingPeriod ||
      item.billing_cycle ||
      item.billingCycle ||
      item.interval ||
      item.period ||
      item.metadata?.billing_period ||
      item.metadata?.billingPeriod ||
      "",
  ).toLowerCase();

  if (
    period.includes("year") ||
    period.includes("annual") ||
    period === "every-year" ||
    period === "every_year"
  ) {
    return "every-year";
  }
  return "every-month";
}

const TARGET_PRODUCT_ID = process.env.NEXT_PUBLIC_BETA_PRODUCT_ID;
const FALLBACK_PRODUCT_ID = "prod_3SqZz0dwcsNP45v1pDXguW";

const Pricing = ({
  hideHeader = false,
  hideToggle = false,
  externalBilling,
}: PricingProps) => {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPlans = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout/subscription/products");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.warn("Failed to load products from Creem:", data?.error || res.statusText);
        setError(data?.error || "Unable to load live pricing from Creem right now.");
        setPlans([]);
        return;
      }
      const rawItems: CreemProductItem[] = data.items || [];

      if (rawItems.length === 0) {
        throw new Error("No products returned from Creem");
      }

      // Match configured product ID, fallback to known beta ID, beta name, or first recurring plan
      const targetItem =
        (TARGET_PRODUCT_ID
          ? rawItems.find((item: CreemProductItem) => item.id === TARGET_PRODUCT_ID)
          : undefined) ||
        rawItems.find((item: CreemProductItem) => item.id === FALLBACK_PRODUCT_ID) ||
        rawItems.find((item: CreemProductItem) =>
          String(item.name || "").toLowerCase().includes("beta")
        ) ||
        rawItems.find((item: CreemProductItem) =>
          String(item.billing_type || item.billingType || "").toLowerCase() === "recurring"
        ) ||
        rawItems[0];

      if (!targetItem || typeof targetItem.price !== "number") {
        throw new Error("Invalid product data returned from Creem");
      }

      // 1. Parse features from Creem metadata OR markdown bullets in description
      let featuresList: string[] = targetItem.metadata?.features
        ? targetItem.metadata.features
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

      if (featuresList.length === 0 && targetItem.description) {
        const bulletMatches = targetItem.description
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.startsWith("*") || line.startsWith("-"))
          .map((line) => line.replace(/^[\*\-]\s+/, "").replace(/\*\*/g, "").trim())
          .filter(Boolean);

        if (bulletMatches.length > 0) {
          featuresList = bulletMatches;
        }
      }

      if (featuresList.length === 0) {
        featuresList = [
          "Full-Stack Monorepo Code Generation",
          "Visual Architecture Graph to Code Compiler",
          "Data Flow Simulation (Load test system designs before shipping)",
          "Priority Implementation of Your Custom Stack & Products",
        ];
      }

      // 2. Parse clean description from Creem, discarding raw markdown headers
      let cleanDesc =
        "Everything you need to compile system architecture into production code.";
      if (targetItem.description) {
        const firstLine = targetItem.description
          .split("\n")
          .map((line) => line.trim())
          .find((line) => line && !line.startsWith("#") && !line.startsWith("*") && !line.startsWith("-"));
        if (firstLine && firstLine.length > 10) {
          cleanDesc = firstLine;
        }
      }

      const planName = (targetItem.name || "").trim() || "Beta Access";
      const paymentUrl =
        targetItem.id === TARGET_PRODUCT_ID && process.env.NEXT_PUBLIC_CREEM_PAYMENT_URL
          ? process.env.NEXT_PUBLIC_CREEM_PAYMENT_URL
          : `https://www.creem.io/payment/${targetItem.id}`;

      setPlans([
        {
          id: targetItem.id,
          name: planName,
          desc: cleanDesc,
          price: targetItem.price / 100,
          billingPeriod: normalizeBillingPeriod(targetItem),
          featured: true,
          features: featuresList,
          paymentUrl,
        },
      ]);
    } catch (err) {
      console.warn("Failed to fetch plans from Creem:", err);
      setError("Unable to load live pricing from Creem right now.");
      setPlans([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  return (
    <section className="w-full bg-transparent text-white relative overflow-hidden py-12 scroll-mt-14">
      {/* Subtle radial bg */}
      <div
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] z-0"
        style={{
          background:
            "radial-gradient(ellipse, rgba(0,0,0,0.04) 0%, transparent 70%)",
        }}
      />

      {/* Cards */}
      <div className="relative z-10 flex flex-wrap justify-center gap-5 px-6 min-h-[300px]">
        {loading ? (
          <div className="flex items-center justify-center w-full mt-16">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-zinc-700 border-t-white rounded-full animate-spin" />
              <p className="text-sm text-zinc-400">Loading pricing...</p>
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 w-full mt-12 text-center">
            <p className="text-sm text-zinc-400">{error}</p>
            <button
              onClick={fetchPlans}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
            >
              Retry
            </button>
          </div>
        ) : (
          plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} />
          ))
        )}
      </div>
    </section>
  );
};

export default Pricing;
