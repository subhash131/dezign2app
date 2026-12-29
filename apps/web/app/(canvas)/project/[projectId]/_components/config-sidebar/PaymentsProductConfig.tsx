import React, { useMemo } from "react";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { LocalInput } from "../backend-nodes/architecture-nodes/common/LocalInput";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import { Switch } from "@workspace/ui/components/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import type { PaymentsPlanConfig } from "@workspace/canvas";
import { Package, Plus, Trash } from "lucide-react";

export const PaymentsProductConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const updateNode = useBackendCanvasStore((s) => s.updateNode);

  const paymentsNode = useMemo(
    () => nodes.find((n) => n.id === nodeId),
    [nodes, nodeId],
  );
  const plans: PaymentsPlanConfig[] = useMemo(
    () => paymentsNode?.data?.plans || [],
    [paymentsNode?.data?.plans],
  );
  const product = useMemo(
    () => plans.find((p) => p.id === id),
    [plans, id],
  );

  if (!product || !paymentsNode) {
    return (
      <div className="p-4 text-xs text-muted-foreground">
        Payment product not found.
      </div>
    );
  }

  const updateProduct = (patch: Partial<PaymentsPlanConfig>) => {
    const nextPlans = plans.map((p) =>
      p.id === id ? { ...p, ...patch } : p,
    );
    updateNode(nodeId, {
      data: {
        ...paymentsNode.data,
        plans: nextPlans,
      },
    });
  };

  const features = product.features || [];

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded border border-emerald-500/30 shadow-sm flex items-center gap-1 shrink-0">
            <Package className="w-3.5 h-3.5" /> PAYMENT PRODUCT
          </span>
          <span className="text-base font-semibold tracking-tight truncate">
            {product.name || "Untitled Product"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Configure Creem product pricing, billing interval, Creem product ID mapping, and entitlements.
        </p>
      </div>

      {/* Core Product Fields */}
      <div className="grid grid-cols-2 gap-3 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Product Name</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs"
            placeholder="Pro Plan"
            value={product.name}
            onChange={(e) => updateProduct({ name: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Internal Plan Key</Label>
          <Input
            className="h-8 text-xs font-mono"
            placeholder="plan-pro"
            value={product.id}
            onChange={(e) => updateProduct({ id: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Display Price</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs font-mono"
            placeholder="$29"
            value={product.price}
            onChange={(e) => updateProduct({ price: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Billing Interval</Label>
          <Select
            value={product.interval}
            onValueChange={(val: PaymentsPlanConfig["interval"]) =>
              updateProduct({
                interval: val,
                billingType: val === "once" ? "onetime" : "recurring",
              })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly" className="text-xs">Monthly</SelectItem>
              <SelectItem value="quarterly" className="text-xs">Quarterly</SelectItem>
              <SelectItem value="semiannual" className="text-xs">6 Months</SelectItem>
              <SelectItem value="yearly" className="text-xs">Yearly</SelectItem>
              <SelectItem value="once" className="text-xs">One-Time</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Creem Product ID</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs font-mono"
            placeholder="prod_..."
            value={product.creemProductId || ""}
            onChange={(e) => updateProduct({ creemProductId: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Product ID Env Var</Label>
          <LocalInput
            debounceMs={300}
            className="h-8 text-xs font-mono"
            placeholder="CREEM_PRODUCT_ID_PRO"
            value={product.creemProductIdEnv || ""}
            onChange={(e) => updateProduct({ creemProductIdEnv: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Trial Days</Label>
          <Input
            type="number"
            min={0}
            className="h-8 text-xs font-mono"
            value={product.trialDays ?? 0}
            onChange={(e) =>
              updateProduct({ trialDays: Math.max(0, Number(e.target.value) || 0) })
            }
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Credits Granted</Label>
          <Input
            type="number"
            min={0}
            className="h-8 text-xs font-mono"
            value={product.creditsGranted ?? 0}
            onChange={(e) =>
              updateProduct({
                creditsGranted: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </div>

        <div className="col-span-2 flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-background border border-border/50">
          <div className="flex flex-col">
            <span className="text-xs font-medium">Seat-Based Billing</span>
            <span className="text-[10.5px] text-muted-foreground">
              Pass quantity / units during checkout for multi-seat workspaces.
            </span>
          </div>
          <Switch
            checked={Boolean(product.seatBased)}
            onCheckedChange={(checked) => updateProduct({ seatBased: checked })}
          />
        </div>
      </div>

      {/* Product Features */}
      <div className="flex flex-col gap-2.5 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold">
            Included Features ({features.length})
          </Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => updateProduct({ features: [...features, "New feature"] })}
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add Feature
          </Button>
        </div>

        {features.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">
            No feature bullets configured for this product.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {features.map((feat, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <Input
                  className="h-7 text-xs flex-1"
                  value={feat}
                  onChange={(e) => {
                    const next = [...features];
                    next[idx] = e.target.value;
                    updateProduct({ features: next });
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    updateProduct({
                      features: features.filter((_, i) => i !== idx),
                    })
                  }
                  className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                  title="Remove feature"
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
