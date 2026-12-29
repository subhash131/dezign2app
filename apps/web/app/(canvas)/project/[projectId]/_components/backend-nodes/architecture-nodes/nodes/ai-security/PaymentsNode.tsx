import React from "react";
import { NodeProps, Handle, Position } from "@xyflow/react";
import { CreditCard, Settings, PlugZap } from "lucide-react";
import { BackendNode } from "@/types/canvas";
import { cn } from "@workspace/ui/lib/utils";
import {
  CANVAS_HANDLE_CLASS,
  CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
  PAYMENTS_OUT_HANDLE,
  findWebAppsForPaymentsNode,
} from "@workspace/canvas";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import {
  NodeHeader,
  PaymentsProductList,
  PaymentsDiscountList,
  PaymentsWebhookList,
  LocalTextarea,
} from "../../common";

export const PaymentsNode = ({
  id,
  data,
  selected,
}: NodeProps<BackendNode>) => {
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const nodes = useBackendCanvasStore((s) => s.nodes);

  const updateData = (changes: Partial<BackendNode["data"]>) =>
    updateNode(id, { data: { ...data, ...changes } });

  const plans = data.plans || [];

  // Find connected AuthNode via injects-plugin edge
  const connectedAuthEdge = edges.find(
    (e) =>
      (e.source === id && e.targetHandle === "payments-plugin-in") ||
      (e.target === id && e.sourceHandle === "injects-plugin-out"),
  );
  const connectedAuthNode = connectedAuthEdge
    ? nodes.find(
        (n) =>
          n.id ===
          (connectedAuthEdge.source === id
            ? connectedAuthEdge.target
            : connectedAuthEdge.source),
      )
    : null;

  const isPluginInjected = Boolean(connectedAuthNode);
  const connectedWebApps = findWebAppsForPaymentsNode(id, nodes, edges);
  const isWebAppWired = connectedWebApps.length > 0;
  const integrationMode = data.integrationMode || "better_auth_plugin";
  const caps = data.capabilities || {};
  const enabledBadges = [
    caps.portal !== false ? "Portal" : null,
    caps.subscriptionManagement !== false ? "Subs" : null,
    caps.discounts ? "Discounts" : null,
    caps.licenses ? "Licenses" : null,
    caps.credits ? "Credits" : null,
    caps.meters ? "Meters" : null,
  ].filter(Boolean) as string[];

  return (
    <div
      className={cn(
        "shadow-xl rounded-xl bg-card border-2 min-w-[290px] max-w-[360px] flex flex-col relative transition-all duration-200",
        selected ? "border-emerald-500" : "border-border",
      )}
    >
      {/* Source output handle (Code-injection edge into Better Auth) */}
      <Handle
        type="source"
        position={Position.Right}
        id="injects-plugin-out"
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-emerald-500 rounded-full border-2 border-background",
        )}
        style={{ top: "18px" }}
        title="injects-plugin edge -> Connect to Auth Server or Web App to wire Creem billing & .env"
      />

      {/* Source output handle (General Payments operations wired to Service endpoints) */}
      <Handle
        type="source"
        position={Position.Right}
        id={PAYMENTS_OUT_HANDLE}
        className={cn(
          CANVAS_HANDLE_CLASS,
          CANVAS_HANDLE_RIGHT_OFFSET_CLASS,
          "!bg-emerald-500/80 rounded-full border-2 border-background",
        )}
        style={{ top: "54px" }}
        title="payments-out -> Connect to Service endpoints for Creem actions"
      />

      <NodeHeader
        id={id}
        data={data}
        nodeType="payments"
        icon={CreditCard}
        title="Payments Service"
        colorClass="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        selected={selected}
        rightElement={
          <button
            onClick={(e) => {
              e.stopPropagation();
              setActiveConfigItem({
                type: "payments",
                id,
                nodeId: id,
              });
            }}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-muted-foreground hover:text-foreground transition-all cursor-pointer flex items-center justify-center nodrag"
            title="Configure Payments Details"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        }
      />

      {/* Info Bar */}
      <div className="px-3 py-1.5 bg-muted/60 border-b flex items-center justify-between gap-2 nodrag text-[10px]">
        <span className="text-muted-foreground font-mono">
          {integrationMode === "better_auth_plugin" ? "Auth Plugin" : "Standalone SDK"}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-mono">
          {plans.length} {plans.length === 1 ? "Product" : "Products"}
        </span>
      </div>

      {/* Description */}
      <div className="px-3 py-2 bg-secondary/5 nodrag">
        <LocalTextarea
          className="min-h-[20px] text-xs bg-transparent border-none shadow-none p-1 resize-none focus-visible:ring-0 placeholder:text-muted-foreground/50"
          placeholder="Billing & subscription payments service..."
          value={data.description || ""}
          onChange={(e) => updateData({ description: e.target.value })}
        />
      </div>

      {/* Section 1: Products / Plans */}
      <PaymentsProductList nodeId={id} title="Products" />

      {/* Section 2: Discounts (Promo codes applicable to selected or all products) */}
      <PaymentsDiscountList nodeId={id} title="Discounts" />

      {/* Section 3: Payment Webhooks (Per-event triggers wired to endpoints/workers/agents) */}
      <PaymentsWebhookList nodeId={id} title="Payment Webhooks" />

      {/* Plugin Injection / WebApp Wiring Indicator */}
      <div className="px-3 py-1.5 border-t border-border/50 bg-background/50 flex items-center justify-between text-[10px] nodrag">
        <span className="flex items-center gap-1 text-muted-foreground font-mono">
          <PlugZap className="w-3 h-3 text-emerald-500" /> Plugin Injection:
        </span>
        <span
          className={cn(
            "px-2 py-0.5 rounded font-medium border text-[10px]",
            isPluginInjected || isWebAppWired
              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
              : "bg-muted text-muted-foreground border-border/40",
          )}
        >
          {isPluginInjected
            ? `Wired to ${connectedAuthNode?.data?.label || "Auth"}`
            : isWebAppWired
              ? `Wired to ${connectedWebApps[0]?.data?.label || "Web App"}${connectedWebApps.length > 1 ? ` +${connectedWebApps.length - 1}` : ""}`
              : "Not Wired"}
        </span>
      </div>

      {/* Capabilities Pills */}
      {enabledBadges.length > 0 && (
        <div className="px-3 py-1.5 border-t border-border/50 flex flex-wrap gap-1 bg-muted/10 nodrag">
          {enabledBadges.map((badge) => (
            <span
              key={badge}
              className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
            >
              {badge}
            </span>
          ))}
        </div>
      )}

      {/* Footer Controls */}
      <div className="p-2 border-t border-border/50 flex items-center justify-between gap-2 bg-muted/20 rounded-b-xl nodrag">
        <span className="text-[10px] text-muted-foreground font-mono px-2">
          {isPluginInjected && integrationMode === "better_auth_plugin"
            ? "@creem_io/better-auth"
            : "creem_io"}
        </span>
      </div>
    </div>
  );
};
