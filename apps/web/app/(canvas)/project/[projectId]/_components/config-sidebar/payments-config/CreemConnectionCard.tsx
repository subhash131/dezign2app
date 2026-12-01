import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Upload,
  XCircle,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Switch } from "@workspace/ui/components/switch";
import { cn } from "@workspace/ui/lib/utils";
import type { PaymentsPlanConfig } from "@workspace/canvas";
import {
  fetchLocalEnvVariable,
  getLocalEnvVariable,
  saveLocalEnvVariable,
} from "@/lib/utils/localEnvSync";
import {
  importCreemProducts,
  mergeImportedCreemProducts,
  pushCreemProduct,
  testCreemConnection,
  type CreemConnectionResult,
} from "@/lib/services/creemService";
import { toast } from "sonner";

interface CreemConnectionCardProps {
  projectId?: string;
  targetAppSlugs?: string[];
  apiKeyEnv: string;
  webhookSecretEnv: string;
  testModeEnv: string;
  successUrl?: string;
  plans: PaymentsPlanConfig[];
  onPlansChange: (nextPlans: PaymentsPlanConfig[]) => void;
}

export const CreemConnectionCard: React.FC<CreemConnectionCardProps> = ({
  projectId,
  targetAppSlugs,
  apiKeyEnv,
  webhookSecretEnv,
  testModeEnv,
  successUrl,
  plans,
  onPlansChange,
}) => {
  const [apiKey, setApiKey] = useState(() => getLocalEnvVariable(apiKeyEnv));
  const [webhookSecret, setWebhookSecret] = useState(() =>
    getLocalEnvVariable(webhookSecretEnv),
  );
  const [testMode, setTestMode] = useState(() => {
    const cached = getLocalEnvVariable(testModeEnv);
    return cached ? cached.toLowerCase() !== "false" : true;
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [savedField, setSavedField] = useState<"apiKey" | "webhookSecret" | null>(
    null,
  );
  const [testing, setTesting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [status, setStatus] = useState<CreemConnectionResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLocalEnvVariable(apiKeyEnv, projectId).then((val) => {
      if (!cancelled && val) setApiKey(val);
    });
    fetchLocalEnvVariable(webhookSecretEnv, projectId).then((val) => {
      if (!cancelled && val) setWebhookSecret(val);
    });
    fetchLocalEnvVariable(testModeEnv, projectId).then((val) => {
      if (!cancelled && val) setTestMode(val.toLowerCase() !== "false");
    });
    return () => {
      cancelled = true;
    };
  }, [apiKeyEnv, webhookSecretEnv, testModeEnv, projectId]);

  const handleSaveEnv = async (
    envKey: string,
    val: string,
    field: "apiKey" | "webhookSecret",
  ) => {
    await saveLocalEnvVariable(envKey, val.trim(), projectId, targetAppSlugs);
    setSavedField(field);
    toast.success(
      targetAppSlugs && targetAppSlugs.length > 0
        ? `Saved ${envKey} to ${targetAppSlugs.map((s) => `apps/${s}/.env`).join(", ")}`
        : `Saved ${envKey} to local .env`,
    );
    setTimeout(() => setSavedField((prev) => (prev === field ? null : prev)), 1800);
  };

  const handleToggleTestMode = async (checked: boolean) => {
    setTestMode(checked);
    await saveLocalEnvVariable(
      testModeEnv,
      checked ? "true" : "false",
      projectId,
      targetAppSlugs,
    );
  };

  const ensureCredentialsSaved = async () => {
    if (apiKey.trim()) {
      await saveLocalEnvVariable(apiKeyEnv, apiKey.trim(), projectId, targetAppSlugs);
    }
    if (webhookSecret.trim()) {
      await saveLocalEnvVariable(
        webhookSecretEnv,
        webhookSecret.trim(),
        projectId,
        targetAppSlugs,
      );
    }
    await saveLocalEnvVariable(
      testModeEnv,
      testMode ? "true" : "false",
      projectId,
      targetAppSlugs,
    );
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      await ensureCredentialsSaved();
      const res = await testCreemConnection({
        apiKey: apiKey.trim() || undefined,
        apiKeyEnv,
        testMode,
        testModeEnv,
      });
      setStatus(res);
      if (res.success) {
        toast.success(
          `Connected to Creem (${res.mode === "test" ? "Test Sandbox" : "Production"})`,
        );
      } else {
        toast.error(res.error || "Creem connection failed");
      }
    } finally {
      setTesting(false);
    }
  };

  const handleImportProducts = async () => {
    setImporting(true);
    try {
      await ensureCredentialsSaved();
      const res = await importCreemProducts({
        apiKey: apiKey.trim() || undefined,
        apiKeyEnv,
        testMode,
        testModeEnv,
      });
      setStatus(res);
      if (!res.success || !res.products) {
        toast.error(res.error || "Failed to fetch products from Creem");
        return;
      }
      const merged = mergeImportedCreemProducts(plans, res.products);
      onPlansChange(merged.plans);
      toast.success(
        `Synced with Creem: ${merged.linkedCount} linked, ${merged.addedCount} imported`,
      );
    } finally {
      setImporting(false);
    }
  };

  const handlePushUnlinkedProducts = async () => {
    const candidates = plans.filter((p) => {
      if (p.creemProductId) return false;
      const numeric = Number(String(p.price || "").replace(/[^0-9.]/g, "")) || 0;
      return numeric >= 1;
    });

    if (candidates.length === 0) {
      toast.info("All paid products already have a Creem Product ID");
      return;
    }

    setPushing(true);
    try {
      await ensureCredentialsSaved();
      const nextPlans = plans.map((p) => ({ ...p }));
      let pushedCount = 0;

      for (const candidate of candidates) {
        const res = await pushCreemProduct(
          {
            apiKey: apiKey.trim() || undefined,
            apiKeyEnv,
            testMode,
            testModeEnv,
          },
          { ...candidate, successUrl },
        );
        if (res.success && res.product?.id) {
          const idx = nextPlans.findIndex((p) => p.id === candidate.id);
          if (idx !== -1 && nextPlans[idx]) {
            nextPlans[idx] = {
              ...nextPlans[idx],
              creemProductId: res.product.id,
            };
            pushedCount += 1;
          }
        } else {
          toast.error(
            res.error || `Failed to push "${candidate.name}" to Creem`,
          );
        }
      }

      if (pushedCount > 0) {
        onPlansChange(nextPlans);
        toast.success(`Created ${pushedCount} product(s) in Creem`);
      }
    } finally {
      setPushing(false);
    }
  };

  const isConnected = status?.success === true;
  const isFailed = status?.success === false;

  return (
    <div
      className={cn(
        "rounded-xl border p-3.5 transition-all space-y-3",
        isConnected
          ? "bg-emerald-500/5 border-emerald-500/30 dark:bg-emerald-950/10"
          : isFailed
            ? "bg-destructive/5 border-destructive/30 dark:bg-destructive/10"
            : "bg-muted/20 border-border/40",
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={cn(
              "p-1.5 rounded-lg border shrink-0",
              isConnected
                ? "bg-emerald-500/20 text-emerald-500 border-emerald-500/30"
                : isFailed
                  ? "bg-destructive/20 text-destructive border-destructive/30"
                  : "bg-muted text-muted-foreground border-border/50",
            )}
          >
            <KeyRound size={14} className={testing ? "animate-pulse" : ""} />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-bold leading-tight">
              Connect to Creem
            </span>
            <span className="text-[10px] text-muted-foreground truncate">
              Stored locally in <code className="font-mono">.env</code> (not saved to DB)
            </span>
          </div>
        </div>

        <div className="shrink-0">
          {isConnected ? (
            <Badge
              variant="outline"
              className="bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold gap-1 py-0.5 px-2"
            >
              <CheckCircle2 size={11} className="text-emerald-500" />
              Connected ({status.mode === "test" ? "Test" : "Live"})
            </Badge>
          ) : isFailed ? (
            <Badge
              variant="outline"
              className="bg-destructive/15 border-destructive/40 text-destructive text-[10px] font-semibold gap-1 py-0.5 px-2"
            >
              <XCircle size={11} />
              Failed
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="bg-muted text-muted-foreground border-border/50 text-[10px] font-medium py-0.5 px-2"
            >
              Not Tested
            </Badge>
          )}
        </div>
      </div>

      {/* Mode Switch */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-background border border-border/50">
        <div className="flex flex-col">
          <span className="text-[11px] font-medium">
            Creem Test Sandbox ({testModeEnv})
          </span>
          <span className="text-[10px] text-muted-foreground">
            {testMode
              ? "Using https://test-api.creem.io/v1"
              : "Using https://api.creem.io/v1"}
          </span>
        </div>
        <Switch checked={testMode} onCheckedChange={handleToggleTestMode} />
      </div>

      {/* API Key & Webhook Secret Inputs */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="flex flex-col gap-1">
          <Label className="text-[10.5px] font-semibold text-muted-foreground font-mono">
            {apiKeyEnv}
          </Label>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Input
                type={showApiKey ? "text" : "password"}
                className="h-8 text-xs font-mono pr-8"
                placeholder="creem_test_... or creem_live_..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                title={showApiKey ? "Hide API key" : "Show API key"}
              >
                {showApiKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs shrink-0"
              onClick={() => handleSaveEnv(apiKeyEnv, apiKey, "apiKey")}
            >
              {savedField === "apiKey" ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                "Save"
              )}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Label className="text-[10.5px] font-semibold text-muted-foreground font-mono">
            {webhookSecretEnv}
          </Label>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Input
                type={showWebhookSecret ? "text" : "password"}
                className="h-8 text-xs font-mono pr-8"
                placeholder="whsec_..."
                value={webhookSecret}
                onChange={(e) => setWebhookSecret(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowWebhookSecret((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                title={showWebhookSecret ? "Hide webhook secret" : "Show webhook secret"}
              >
                {showWebhookSecret ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs shrink-0"
              onClick={() =>
                handleSaveEnv(webhookSecretEnv, webhookSecret, "webhookSecret")
              }
            >
              {savedField === "webhookSecret" ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                "Save"
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Live Status Details */}
      {isConnected && (
        <div className="text-[10.5px] font-mono text-emerald-600 dark:text-emerald-400 flex items-center justify-between px-2 py-1 rounded bg-emerald-500/10 border border-emerald-500/20">
          <span>
            {status.productsCount ?? 0}{" "}
            {status.productsCount === 1 ? "product" : "products"} found
          </span>
          {status.latencyMs !== undefined && <span>{status.latencyMs}ms</span>}
        </div>
      )}

      {isFailed && status?.error && (
        <div className="text-[11px] text-destructive px-2.5 py-1.5 rounded bg-destructive/10 border border-destructive/20 break-words">
          {status.error}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={testing}
          onClick={handleTestConnection}
          className="h-7 text-xs gap-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
        >
          {testing ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Activity className="w-3 h-3" />
          )}
          {testing ? "Connecting..." : "Test Connection"}
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={importing}
          onClick={handleImportProducts}
          className="h-7 text-xs gap-1.5"
          title="Fetch products from Creem and link/import them into this node"
        >
          {importing ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Download className="w-3 h-3" />
          )}
          Import Products
        </Button>

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pushing}
          onClick={handlePushUnlinkedProducts}
          className="h-7 text-xs gap-1.5"
          title="Create paid canvas products in Creem and save their Creem Product IDs"
        >
          {pushing ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Upload className="w-3 h-3" />
          )}
          Push Products
        </Button>
      </div>
    </div>
  );
};
