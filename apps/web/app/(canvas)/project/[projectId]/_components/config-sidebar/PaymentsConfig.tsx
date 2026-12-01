import React from "react";
import { useParams } from "next/navigation";
import { useBackendCanvasStore } from "@/lib/stores/backendCanvasStore";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Button } from "@workspace/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  CreditCard,
  Plus,
  Settings,
  Tag,
  Trash,
  PlugZap,
  ShieldCheck,
  Database,
  Table as TableIcon,
  CheckCircle2,
  Webhook,
} from "lucide-react";
import {
  PaymentsPlanConfig,
  PaymentsDiscountConfig,
  PaymentsCapabilitiesConfig,
  PaymentsMeterConfig,
  PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
  PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
  PAYMENTS_ORDER_TABLE_DEFINITION,
  PAYMENTS_LICENSE_TABLE_DEFINITION,
  PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION,
  PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION,
  PAYMENT_PROVIDER_OPTIONS,
  PAYMENT_PROVIDER_CREEM,
  CREEM_VERSIONS,
  DEFAULT_PAYMENT_PROVIDER,
  DEFAULT_CREEM_VERSION,
  SUBSCRIPTION_STATUSES,
  DEFAULT_DATABASE_NODE_LABEL,
  DEFAULT_DATABASE_ENGINE,
  DEFAULT_DATABASE_ENV_VARS,
  findWebAppsForPaymentsNode,
  getUniqueNodeLabel,
  resolveBetterAuthTableColumns,
} from "@workspace/canvas";
import { Switch } from "@workspace/ui/components/switch";
import { CreemConnectionCard } from "./payments-config/CreemConnectionCard";

export const PaymentsConfig = ({
  id,
  nodeId,
}: {
  id: string;
  nodeId: string;
}) => {
  const params = useParams<{ projectId?: string }>();
  const projectId = params?.projectId;
  const node = useBackendCanvasStore((s) =>
    s.nodes.find((n) => n.id === nodeId),
  );
  const updateNode = useBackendCanvasStore((s) => s.updateNode);
  const setActiveConfigItem = useBackendCanvasStore(
    (s) => s.setActiveConfigItem,
  );
  const edges = useBackendCanvasStore((s) => s.edges);
  const nodes = useBackendCanvasStore((s) => s.nodes);
  const addNode = useBackendCanvasStore((s) => s.addNode);
  const addEdge = useBackendCanvasStore((s) => s.addEdge);

  if (!node) return null;

  const data = node.data;

  const updateData = (changes: Partial<typeof data>) => {
    updateNode(nodeId, { data: { ...data, ...changes } });
  };

  const plans: PaymentsPlanConfig[] = data.plans || [
    { id: "plan-free", name: "Free Tier", price: "$0", billingType: "recurring", interval: "monthly" },
    { id: "plan-pro", name: "Pro Plan", price: "$29", billingType: "recurring", interval: "monthly" },
    { id: "plan-enterprise", name: "Enterprise", price: "$199", billingType: "recurring", interval: "monthly" },
  ];

  const capabilities: PaymentsCapabilitiesConfig = {
    portal: true,
    subscriptionManagement: true,
    transactions: true,
    discounts: false,
    licenses: false,
    credits: false,
    meters: false,
    ...(data.capabilities || {}),
  };

  const meters: PaymentsMeterConfig[] = data.meters || [];
  const discounts: PaymentsDiscountConfig[] = data.discounts || [];

  const updateCapability = (key: keyof PaymentsCapabilitiesConfig, value: boolean) => {
    updateData({
      capabilities: {
        ...capabilities,
        [key]: value,
      },
    });
  };

  // Connected Auth Server node via injects-plugin edge
  const connectedAuthEdge = edges.find(
    (e) =>
      (e.source === nodeId && e.targetHandle === "payments-plugin-in") ||
      (e.target === nodeId && e.sourceHandle === "injects-plugin-out"),
  );
  const connectedAuthNode = connectedAuthEdge
    ? nodes.find(
        (n) =>
          n.id ===
          (connectedAuthEdge.source === nodeId
            ? connectedAuthEdge.target
            : connectedAuthEdge.source),
      )
    : null;

  const connectedWebApps = findWebAppsForPaymentsNode(nodeId, nodes, edges);
  const connectedWebAppSlugs = connectedWebApps.map(
    (w) =>
      (typeof w.data?.appSlug === "string"
        ? w.data.appSlug.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
        : "") ||
      (typeof w.data?.label === "string"
        ? w.data.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
        : "") ||
      "web-app",
  );

  const subscriptionEntity = nodes.find(
    (n) =>
      (n.type === "entity" || n.type === "db_ref") &&
      (n.data?.label?.toLowerCase() === "subscription" ||
        n.data?.label?.toLowerCase() === "subscriptions"),
  );

  const handleAddBillingTables = () => {
    let dbNode = nodes.find((n) => n.type === "database" && n.data?.dbEngine !== "redis");
    let dbId = dbNode?.id;

    if (!dbId) {
      dbId = crypto.randomUUID();
      const dbLabel = getUniqueNodeLabel(nodes, DEFAULT_DATABASE_NODE_LABEL, "database");
      addNode({
        id: dbId,
        type: "database",
        position: { x: (node.position?.x ?? 0) - 250, y: (node.position?.y ?? 0) + 250 },
        data: {
          label: dbLabel,
          dbEngine: DEFAULT_DATABASE_ENGINE,
          dbType: "relational",
          dbCategory: "sql",
          dbConnectionType: "env_var",
          connectionStringEnv: DEFAULT_DATABASE_ENV_VARS.connectionStringEnv,
          dbFilePathEnv: DEFAULT_DATABASE_ENV_VARS.dbFilePathEnv,
          color: "#f59e0b",
          isDefault: true,
        },
      });
    }

    const targetDb = dbId ? nodes.find((n) => n.id === dbId) : nodes.find((n) => n.type === "database");
    const targetEngine = targetDb?.data?.dbEngine || DEFAULT_DATABASE_ENGINE;

    const defsToEnsure = [
      PAYMENTS_SUBSCRIPTION_TABLE_DEFINITION,
      PAYMENTS_WEBHOOK_EVENT_TABLE_DEFINITION,
      ...(capabilities.transactions !== false ? [PAYMENTS_ORDER_TABLE_DEFINITION] : []),
      ...(capabilities.licenses ? [PAYMENTS_LICENSE_TABLE_DEFINITION] : []),
      ...(capabilities.credits
        ? [PAYMENTS_CREDIT_ACCOUNT_TABLE_DEFINITION, PAYMENTS_CREDIT_LEDGER_TABLE_DEFINITION]
        : []),
    ];

    defsToEnsure.forEach((def, index) => {
      const exists = nodes.some(
        (n) =>
          (n.type === "entity" || n.type === "db_ref") &&
          n.data?.label?.toLowerCase() === def.name.toLowerCase(),
      );
      if (exists) return;

      const resolvedColumns = resolveBetterAuthTableColumns(def.defaultColumns, targetEngine);
      const tableId = `entity-${Date.now()}-${def.name}`;
      addNode({
        id: tableId,
        type: "entity",
        position: { x: (node.position?.x ?? 0) + index * 240, y: (node.position?.y ?? 0) + 250 },
        data: {
          label: def.name,
          description: def.description,
          columns: resolvedColumns,
          indexes: def.defaultIndexes ? [...def.defaultIndexes] : [],
          databaseId: dbId,
        },
      });

      if (dbId) {
        addEdge({
          id: `edge-${dbId}-${tableId}`,
          source: dbId,
          target: tableId,
          sourceHandle: "database-source",
          targetHandle: "database-entity-target",
          type: "database-connection",
        });
      }
    });
  };

  return (
    <div className="flex flex-col gap-6 mt-4 pb-12 text-foreground">
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-border/50 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 rounded border border-emerald-500/30 shadow-sm flex items-center gap-1 shrink-0">
              <CreditCard className="w-3.5 h-3.5" /> PAYMENTS SERVICE
            </span>
            <span className="text-lg font-semibold tracking-tight text-foreground truncate">
              {data.label || "Creem Payments"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Select
              value={data.provider || DEFAULT_PAYMENT_PROVIDER}
              onValueChange={(val) =>
                updateData({
                  provider: val,
                  version:
                    val === PAYMENT_PROVIDER_CREEM
                      ? data.version || DEFAULT_CREEM_VERSION
                      : data.version,
                })
              }
            >
              <SelectTrigger className="h-7 w-[100px] text-xs font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_PROVIDER_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(data.provider || DEFAULT_PAYMENT_PROVIDER) === PAYMENT_PROVIDER_CREEM && (
              <Select
                value={data.version || DEFAULT_CREEM_VERSION}
                onValueChange={(val) => updateData({ version: val })}
              >
                <SelectTrigger className="h-7 w-[76px] text-xs font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="font-mono">
                  {CREEM_VERSIONS.map((ver) => (
                    <SelectItem key={ver.value} value={ver.value} className="text-xs font-mono">
                      {ver.value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Configure Creem.io subscription plans, webhook event mapping, and plugin injection settings.
        </p>
      </div>

      {/* Code Injection & WebApp Env Connection Status */}
      <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <PlugZap className="w-3.5 h-3.5 text-emerald-500" /> Better Auth & WebApp Connection
          </Label>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-medium border ${
              connectedAuthNode || connectedWebApps.length > 0
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : "bg-muted text-muted-foreground border-border/40"
            }`}
          >
            {connectedAuthNode
              ? "Wired via Auth"
              : connectedWebApps.length > 0
                ? `Wired to ${connectedWebApps.length} WebApp`
                : "Not Wired"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          Connect Payments → Auth or directly to a WebApp to inject <code className="font-mono">@creem_io/better-auth</code> and create Creem <code className="font-mono">.env</code> variables on{" "}
          {connectedWebAppSlugs.length > 0 ? (
            <span className="font-mono text-emerald-500">
              {connectedWebAppSlugs.map((s) => `apps/${s}/.env`).join(", ")}
            </span>
          ) : (
            "the connected WebApp"
          )}
          .
        </p>
      </div>

      {/* Live Creem Account Connection & Sync */}
      <CreemConnectionCard
        projectId={projectId}
        targetAppSlugs={connectedWebAppSlugs}
        apiKeyEnv={data.apiKeyEnv || "CREEM_API_KEY"}
        webhookSecretEnv={data.webhookSecretEnv || "CREEM_WEBHOOK_SECRET"}
        testModeEnv={data.testModeEnv || "CREEM_TEST_MODE"}
        successUrl={data.successUrl}
        plans={plans}
        onPlansChange={(nextPlans) => updateData({ plans: nextPlans })}
      />

      {/* Environment Secret & Runtime Config */}
      <div className="grid grid-cols-2 gap-3 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">API Key Env Reference</Label>
          <Input
            className="h-8 text-xs font-mono"
            value={data.apiKeyEnv || "CREEM_API_KEY"}
            onChange={(e) => updateData({ apiKeyEnv: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Webhook Secret Env Ref</Label>
          <Input
            className="h-8 text-xs font-mono"
            value={data.webhookSecretEnv || "CREEM_WEBHOOK_SECRET"}
            onChange={(e) => updateData({ webhookSecretEnv: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Integration Mode</Label>
          <Select
            value={data.integrationMode || "better_auth_plugin"}
            onValueChange={(val: "better_auth_plugin" | "standalone_sdk") =>
              updateData({ integrationMode: val })
            }
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="better_auth_plugin" className="text-xs">
                @creem_io/better-auth Plugin
              </SelectItem>
              <SelectItem value="standalone_sdk" className="text-xs">
                Standalone creem_io SDK
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Checkout Success Path</Label>
          <Input
            className="h-8 text-xs font-mono"
            value={data.successUrl || "/billing/success"}
            onChange={(e) => updateData({ successUrl: e.target.value })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Past-Due Grace Period (Days)</Label>
          <Input
            type="number"
            min={0}
            max={30}
            className="h-8 text-xs font-mono"
            value={data.gracePeriodDays ?? 3}
            onChange={(e) => updateData({ gracePeriodDays: Math.max(0, Number(e.target.value) || 0) })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label className="text-xs font-semibold">Test Mode Env Ref</Label>
          <Input
            className="h-8 text-xs font-mono"
            value={data.testModeEnv || "CREEM_TEST_MODE"}
            onChange={(e) => updateData({ testModeEnv: e.target.value })}
          />
        </div>
      </div>

      {/* Creem.io Capabilities */}
      <div className="flex flex-col gap-2.5 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <Label className="text-xs font-semibold">Creem.io Features to Compile</Label>
        <div className="grid grid-cols-2 gap-2.5">
          {([
            ["portal", "Customer Portal"],
            ["subscriptionManagement", "Sub Upgrade / Cancel / Pause"],
            ["transactions", "Transactions & Orders"],
            ["discounts", "Promo & Discount Codes"],
            ["licenses", "Software License Keys"],
            ["credits", "Customer Credit Wallets"],
            ["meters", "Usage-Based Meters"],
          ] as const).map(([key, label]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-background border border-border/50"
            >
              <span className="text-[11px] font-medium">{label}</span>
              <Switch
                checked={Boolean(capabilities[key])}
                onCheckedChange={(checked) => updateCapability(key, checked)}
              />
            </div>
          ))}
        </div>

        {capabilities.credits && (
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/40">
            <div className="flex flex-col gap-1">
              <Label className="text-[11px]">Credit Unit Label</Label>
              <Input
                className="h-7 text-xs font-mono"
                value={data.creditsConfig?.unitLabel || "credits"}
                onChange={(e) =>
                  updateData({
                    creditsConfig: {
                      ...data.creditsConfig,
                      unitLabel: e.target.value,
                    },
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-4">
              <Label className="text-[11px]">Auto-Grant on Renewal</Label>
              <Switch
                checked={data.creditsConfig?.autoGrantOnRenewal !== false}
                onCheckedChange={(checked) =>
                  updateData({
                    creditsConfig: {
                      ...data.creditsConfig,
                      autoGrantOnRenewal: checked,
                    },
                  })
                }
              />
            </div>
          </div>
        )}

        {capabilities.meters && (
          <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] font-semibold">Usage Meters</Label>
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[11px]"
                onClick={() =>
                  updateData({
                    meters: [
                      ...meters,
                      {
                        id: `meter-${Date.now()}`,
                        name: "API Calls",
                        eventName: "api_call",
                        aggregation: "count",
                        unitLabel: "calls",
                      },
                    ],
                  })
                }
              >
                <Plus className="w-3 h-3 mr-1" /> Add Meter
              </Button>
            </div>
            {meters.map((m, idx) => (
              <div key={m.id} className="grid grid-cols-12 gap-1.5 items-center">
                <Input
                  className="col-span-4 h-7 text-xs"
                  value={m.name}
                  placeholder="Meter Name"
                  onChange={(e) => {
                    const next = [...meters];
                    if (next[idx]) {
                      next[idx] = { ...next[idx], name: e.target.value };
                      updateData({ meters: next });
                    }
                  }}
                />
                <Input
                  className="col-span-4 h-7 text-xs font-mono"
                  value={m.eventName}
                  placeholder="event_name"
                  onChange={(e) => {
                    const next = [...meters];
                    if (next[idx]) {
                      next[idx] = { ...next[idx], eventName: e.target.value };
                      updateData({ meters: next });
                    }
                  }}
                />
                <Input
                  className="col-span-3 h-7 text-xs font-mono"
                  value={m.unitLabel}
                  placeholder="units"
                  onChange={(e) => {
                    const next = [...meters];
                    if (next[idx]) {
                      next[idx] = { ...next[idx], unitLabel: e.target.value };
                      updateData({ meters: next });
                    }
                  }}
                />
                <button
                  onClick={() => updateData({ meters: meters.filter((_, i) => i !== idx) })}
                  className="col-span-1 p-1 text-muted-foreground hover:text-destructive flex justify-end"
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Subscription Plans Table */}
      <div className="flex flex-col gap-3 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold">Subscription Plan Tiers</Label>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              const updated = [
                ...plans,
                { id: `plan-${Date.now()}`, name: "New Plan", price: "$49", interval: "monthly" as const },
              ];
              updateData({ plans: updated });
            }}
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add Plan
          </Button>
        </div>

        <div className="flex flex-col gap-2">
          {plans.map((plan, idx) => (
            <div
              key={plan.id}
              className="grid grid-cols-12 gap-2 items-center p-2 rounded bg-background border border-border/50 text-xs"
            >
              <div className="col-span-3">
                <Input
                  className="h-7 text-xs font-mono"
                  value={plan.id}
                  placeholder="plan-id"
                  onChange={(e) => {
                    const updated = [...plans];
                    if (updated[idx]) {
                      updated[idx].id = e.target.value;
                      updateData({ plans: updated });
                    }
                  }}
                />
              </div>
              <div className="col-span-4">
                <Input
                  className="h-7 text-xs font-medium"
                  value={plan.name}
                  placeholder="Plan Name"
                  onChange={(e) => {
                    const updated = [...plans];
                    if (updated[idx]) {
                      updated[idx].name = e.target.value;
                      updateData({ plans: updated });
                    }
                  }}
                />
              </div>
              <div className="col-span-2">
                <Input
                  className="h-7 text-xs font-mono"
                  value={plan.price}
                  placeholder="$29"
                  onChange={(e) => {
                    const updated = [...plans];
                    if (updated[idx]) {
                      updated[idx].price = e.target.value;
                      updateData({ plans: updated });
                    }
                  }}
                />
              </div>
              <div className="col-span-2">
                <Select
                  value={plan.interval}
                  onValueChange={(val: PaymentsPlanConfig["interval"]) => {
                    const updated = [...plans];
                    if (updated[idx]) {
                      updated[idx].interval = val;
                      updateData({ plans: updated });
                    }
                  }}
                >
                  <SelectTrigger className="h-7 text-xs">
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
              <div className="col-span-1 flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "paymentsProduct",
                      id: plan.id,
                      nodeId,
                    })
                  }
                  className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  title="Configure product details"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const updated = plans.filter((_, i) => i !== idx);
                    updateData({ plans: updated });
                  }}
                  className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Subscriptions Table & Customization */}
      <div className="flex flex-col gap-3 p-3.5 bg-muted/20 rounded-lg border border-border/40">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-500" />
            <Label className="text-xs font-semibold">Subscriptions Database Table</Label>
          </div>
          {subscriptionEntity ? (
            <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-medium">
              <CheckCircle2 className="w-3 h-3" /> Added to Schema           </span>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
              onClick={handleAddBillingTables}
            >
              <TableIcon className="w-3.5 h-3.5 mr-1" /> Add Tables to Canvas
            </Button>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {subscriptionEntity
            ? "The subscription entity is on your canvas. Click the table node on the canvas to add custom fields (e.g. seats, metadata, billing details)."
            : "Add the subscriptions table as a visual entity node on the canvas to customize fields, or let the compiler synthesize standard fields automatically."}
        </p>

        {/* Predefined Statuses */}
        <div className="flex flex-col gap-1.5 pt-1">
          <Label className="text-[11px] font-semibold text-muted-foreground uppercase">
            Predefined Subscription Statuses
          </Label>
          <div className="flex flex-wrap gap-1">
            {SUBSCRIPTION_STATUSES.map((status) => (
              <span
                key={status}
                className="px-1.5 py-0.5 rounded bg-background text-[10px] font-mono text-muted-foreground border border-border/60"
              >
                {status}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Promo & Discount Codes */}
      <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-emerald-500" /> Discounts ({discounts.length})
          </Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              const newId = `disc-${Date.now()}`;
              const next: PaymentsDiscountConfig = {
                id: newId,
                name: "Promo Code",
                code: `PROMO${discounts.length + 1}`,
                type: "percentage",
                percentage: 20,
                duration: "once",
                appliesToProducts: [],
              };
              updateData({
                capabilities: {
                  ...capabilities,
                  discounts: true,
                },
                discounts: [...discounts, next],
              });
              setActiveConfigItem({
                type: "paymentsDiscount",
                id: newId,
                nodeId,
              });
            }}
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add Discount
          </Button>
        </div>
        {discounts.length === 0 ? (
          <p className="text-[10.5px] text-muted-foreground leading-relaxed">
            No discount codes configured yet. Add a promo code and choose which products it applies to.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {discounts.map((disc) => {
              const scopeCount = disc.appliesToProducts?.length || 0;
              const valueLabel =
                disc.type === "fixed"
                  ? `${disc.currency || "$"}${((disc.amount ?? 1000) / 100).toFixed(0)}`
                  : `${disc.percentage ?? 20}%`;
              return (
                <div
                  key={disc.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-background border border-border/50 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      {valueLabel}
                    </span>
                    <span className="font-mono font-medium truncate">
                      {disc.code}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      ({scopeCount === 0 ? "All products" : `${scopeCount} ${scopeCount === 1 ? "product" : "products"}`})
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveConfigItem({
                          type: "paymentsDiscount",
                          id: disc.id,
                          nodeId,
                        })
                      }
                      className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Configure discount"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateData({
                          discounts: discounts.filter((d) => d.id !== disc.id),
                        })
                      }
                      className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                      title="Delete discount"
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Payment Webhooks */}
      <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-xs font-semibold flex items-center gap-1.5">
            <Webhook className="w-3.5 h-3.5 text-amber-500" /> Payment Webhooks ({(data.webhookHandlers || []).length})
          </Label>
          <span className="text-[10px] font-mono text-muted-foreground">
            /api/webhooks/creem
          </span>
        </div>
        {(data.webhookHandlers || []).length === 0 ? (
          <p className="text-[10.5px] text-muted-foreground leading-relaxed">
            No custom webhook listener groups configured yet. Click <code className="font-mono">+</code> on the Payment Webhooks section of the Payments node to subscribe to Creem events and wire custom pipelines.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {(data.webhookHandlers || []).map((handler) => (
              <div
                key={handler.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-background border border-border/50 text-xs"
              >
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  {handler.events.map((evt) => (
                    <span
                      key={evt}
                      className="text-[10px] font-mono px-1.5 py-0 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                    >
                      {evt}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setActiveConfigItem({
                      type: "paymentsWebhook",
                      id: handler.id,
                      nodeId,
                    })
                  }
                  className="p-1 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                  title="Configure webhook pipeline"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Exposed Claims Contract */}
      <div className="flex flex-col gap-2 p-3 bg-muted/20 border border-border/40 rounded-lg">
        <Label className="text-xs font-semibold flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" /> Published Claims Contract (Read-Only)
        </Label>
        <p className="text-xs text-muted-foreground">
          Claims exposed to Auth Server and downstream WebApp Access Conditions:
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {[
            "hasAccess",
            "accessExpiresAt",
            "subscriptionStatus",
            "planId",
            "inGracePeriod",
            ...(capabilities.credits ? ["creditsBalance"] : []),
          ].map((claim) => (
            <span key={claim} className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[11px] border border-emerald-500/20">
              {claim}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
