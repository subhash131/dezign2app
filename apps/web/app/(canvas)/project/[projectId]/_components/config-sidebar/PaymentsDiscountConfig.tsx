import React, { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { LocalInput } from "../backend-nodes/architecture-nodes/common/LocalInput";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import type {
  PaymentsDiscountConfig as PaymentsDiscountItem,
  PaymentsPlanConfig,
} from "@workspace/canvas";
import { Check, RefreshCw, Tag, Upload } from "lucide-react";
import { fetchLocalEnvVariable } from "@/lib/utils/localEnvSync";
import { pushCreemDiscount } from "@/lib/services/creemService";
import { toast } from "sonner";

export const PaymentsDiscountConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const params = useParams<{ projectId?: string }>();
  const projectId = params?.projectId;
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const [pushing, setPushing] = useState(false);

  const paymentsNode = useMemo(
    () => nodes.find((n) => n.id === nodeId),
    [nodes, nodeId],
  );
  const discounts: PaymentsDiscountItem[] = useMemo(
    () => paymentsNode?.data?.discounts || [],
    [paymentsNode?.data?.discounts],
  );
  const plans: PaymentsPlanConfig[] = useMemo(
    () => paymentsNode?.data?.plans || [],
    [paymentsNode?.data?.plans],
  );
  const discount = useMemo(
    () => discounts.find((d) => d.id === id),
    [discounts, id],
  );

  if (!discount || !paymentsNode) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Payment discount not found.
      </div>
    );
  }

  const updateDiscount = (patch: Partial<PaymentsDiscountItem>) => {
    const nextDiscounts = discounts.map((d) =>
      d.id === id ? { ...d, ...patch } : d,
    );
    updateNode(nodeId, {
      data: {
        ...paymentsNode.data,
        discounts: nextDiscounts,
      },
    });
  };

  const selectedProductIds = discount.appliesToProducts || [];
  const appliesToAll = selectedProductIds.length === 0;

  const toggleProduct = (planId: string) => {
    const next = selectedProductIds.includes(planId)
      ? selectedProductIds.filter((pid) => pid !== planId)
      : [...selectedProductIds, planId];
    updateDiscount({ appliesToProducts: next });
  };

  const handlePushToCreem = async () => {
    setPushing(true);
    try {
      const apiKeyEnv = paymentsNode.data?.apiKeyEnv || "CREEM_API_KEY";
      const testModeEnv = paymentsNode.data?.testModeEnv || "CREEM_TEST_MODE";
      const [apiKey, testModeRaw] = await Promise.all([
        fetchLocalEnvVariable(apiKeyEnv, projectId),
        fetchLocalEnvVariable(testModeEnv, projectId),
      ]);
      const testMode = testModeRaw ? testModeRaw.toLowerCase() !== "false" : true;
      const res = await pushCreemDiscount(
        { apiKey: apiKey || undefined, apiKeyEnv, testMode, testModeEnv },
        discount,
        plans,
      );
      if (res.success && res.discount) {
        toast.success(`Discount "${res.discount.code}" created in Creem`);
      } else {
        toast.error(res.error || "Failed to create discount in Creem");
      }
    } finally {
      setPushing(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded border border-emerald-500/30 shadow-sm flex items-center gap-1 shrink-0">
              <Tag className="w-3.5 h-3.5" /> PAYMENT DISCOUNT
            </span>
            <span className="text-base font-semibold font-mono tracking-tight truncate">
              {discount.code || discount.name || "Untitled Discount"}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pushing}
            onClick={handlePushToCreem}
            className="h-7 text-xs gap-1.5 shrink-0"
            title="Create this discount code in your connected Creem account"
          >
            {pushing ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <Upload className="w-3 h-3" />
            )}
            Push to Creem
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Configure Creem promo code rules, duration, redemption limits, and applicable products.
        </p>
      </div>

      {/* Core Discount Fields */}
      <div className="grid grid-cols-2 gap-3 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Discount Name</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs"
            placeholder="Launch Promo"
            value={discount.name}
            onChange={(e) => updateDiscount({ name: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Promo Code</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs font-mono uppercase"
            placeholder="LAUNCH20"
            value={discount.code}
            onChange={(e) =>
              updateDiscount({ code: e.target.value.toUpperCase() })
            }
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Discount Type</Label>
          <Select
            value={discount.type}
            onValueChange={(val: "percentage" | "fixed") =>
              updateDiscount({
                type: val,
                ...(val === "percentage"
                  ? { percentage: discount.percentage ?? 20 }
                  : {
                      amount: discount.amount ?? 1000,
                      currency: discount.currency || "USD",
                    }),
              })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="percentage" className="text-xs">
                Percentage (%)
              </SelectItem>
              <SelectItem value="fixed" className="text-xs">
                Fixed Amount
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {discount.type === "percentage" ? (
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-semibold">Percentage (%)</Label>
            <Input
              type="number"
              min={1}
              max={100}
              className="h-8 text-xs font-mono"
              value={discount.percentage ?? 20}
              onChange={(e) =>
                updateDiscount({
                  percentage: Math.min(
                    100,
                    Math.max(1, Number(e.target.value) || 1),
                  ),
                })
              }
            />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-semibold">Amount (Cents)</Label>
              <Input
                type="number"
                min={1}
                className="h-8 text-xs font-mono"
                value={discount.amount ?? 1000}
                onChange={(e) =>
                  updateDiscount({
                    amount: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs font-semibold">Currency</Label>
              <LocalInput
                debounceMs={300}
                className="h-8 text-xs font-mono uppercase"
                placeholder="USD"
                value={discount.currency || "USD"}
                onChange={(e) =>
                  updateDiscount({ currency: e.target.value.toUpperCase() })
                }
              />
            </div>
          </>
        )}

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Duration</Label>
          <Select
            value={discount.duration || "once"}
            onValueChange={(val: "forever" | "once" | "repeating") =>
              updateDiscount({
                duration: val,
                ...(val === "repeating"
                  ? { durationInMonths: discount.durationInMonths ?? 3 }
                  : {}),
              })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="once" className="text-xs">
                Once (First Invoice)
              </SelectItem>
              <SelectItem value="repeating" className="text-xs">
                Repeating (N Months)
              </SelectItem>
              <SelectItem value="forever" className="text-xs">
                Forever
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {(discount.duration || "once") === "repeating" && (
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-semibold">Duration (Months)</Label>
            <Input
              type="number"
              min={1}
              className="h-8 text-xs font-mono"
              value={discount.durationInMonths ?? 3}
              onChange={(e) =>
                updateDiscount({
                  durationInMonths: Math.max(1, Number(e.target.value) || 1),
                })
              }
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Max Redemptions</Label>
          <Input
            type="number"
            min={0}
            placeholder="Unlimited"
            className="h-8 text-xs font-mono"
            value={discount.maxRedemptions ?? ""}
            onChange={(e) => {
              const val = e.target.value.trim();
              updateDiscount({
                maxRedemptions: val ? Math.max(1, Number(val) || 1) : undefined,
              });
            }}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Expiry Date</Label>
          <Input
            type="date"
            className="h-8 text-xs font-mono"
            value={discount.expiryDate || ""}
            onChange={(e) =>
              updateDiscount({ expiryDate: e.target.value || undefined })
            }
          />
        </div>
      </div>

      {/* Applicable Products (1 Discount -> Multiple Products) */}
      <div className="flex flex-col gap-2.5 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            <Label className="text-xs font-semibold">
              Applies to Products (
              {appliesToAll ? "All" : selectedProductIds.length})
            </Label>
            <p className="text-[10.5px] text-muted-foreground">
              Select specific products this code applies to, or leave unrestricted for all products.
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateDiscount({ appliesToProducts: [] })}
            className={cn(
              "px-2 py-1 rounded text-[10.5px] font-medium border transition-colors cursor-pointer shrink-0",
              appliesToAll
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : "bg-background text-muted-foreground border-border/60 hover:text-foreground",
            )}
          >
            All Products
          </button>
        </div>

        {plans.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">
            No products configured on this Payments node yet.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {plans.map((plan) => {
              const isSelected = selectedProductIds.includes(plan.id);
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => toggleProduct(plan.id)}
                  className={cn(
                    "flex items-center justify-between gap-2 px-2.5 py-2 rounded border text-left transition-colors cursor-pointer",
                    isSelected
                      ? "bg-emerald-500/10 border-emerald-500/30 text-foreground"
                      : "bg-background border-border/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0",
                        isSelected
                          ? "bg-emerald-500 border-emerald-500 text-white"
                          : "border-muted-foreground/50",
                      )}
                    >
                      {isSelected && <Check size={10} strokeWidth={3} />}
                    </span>
                    <span className="text-xs font-medium truncate">
                      {plan.name || plan.id}
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                      {plan.price} / {plan.interval}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0">
                    {plan.creemProductId || plan.id}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
