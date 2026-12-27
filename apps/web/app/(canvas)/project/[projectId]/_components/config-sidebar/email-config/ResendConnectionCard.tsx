import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { cn } from "@workspace/ui/lib/utils";
import {
  fetchLocalEnvVariable,
  getEmailApiKeyError,
  getLocalEnvVariable,
  saveLocalEnvVariable,
} from "@/lib/utils/localEnvSync";
import { useLocalEnvValue } from "../../hooks/useLocalEnvValue";
import {
  importResendDomains,
  testResendConnection,
  type ResendConnectionResult,
  type ResendRemoteDomain,
} from "@/lib/services/resendService";
import { toast } from "sonner";

interface ResendConnectionCardProps {
  projectId?: string;
  targetAppSlugs?: string[];
  apiKeyEnv: string;
  webhookSecretEnv: string;
  fromEmailEnv: string;
  receivingDomainEnv: string;
  defaultFromEmail?: string;
  receivingDomain?: string;
  onSyncEnvVarsToConnected?: () => number;
  onApplyDomain?: (domain: ResendRemoteDomain) => void;
}

type SavedField = "apiKey" | "webhookSecret" | null;

export const ResendConnectionCard: React.FC<ResendConnectionCardProps> = ({
  projectId,
  targetAppSlugs,
  apiKeyEnv,
  webhookSecretEnv,
  fromEmailEnv,
  receivingDomainEnv,
  defaultFromEmail,
  receivingDomain,
  onSyncEnvVarsToConnected,
  onApplyDomain,
}) => {
  const savedApiKeyVal = useLocalEnvValue(apiKeyEnv, projectId);
  const [apiKey, setApiKey] = useState(() => getLocalEnvVariable(apiKeyEnv));
  const [webhookSecret, setWebhookSecret] = useState(() =>
    getLocalEnvVariable(webhookSecretEnv),
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [savedField, setSavedField] = useState<SavedField>(null);
  const [testing, setTesting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState<ResendConnectionResult | null>(null);

  useEffect(() => {
    if (savedApiKeyVal) {
      setApiKey((prev) => (prev ? prev : savedApiKeyVal));
    }
  }, [savedApiKeyVal]);

  const missingApiKeyError = getEmailApiKeyError(savedApiKeyVal, apiKeyEnv);

  useEffect(() => {
    let cancelled = false;
    fetchLocalEnvVariable(apiKeyEnv, projectId).then((val) => {
      if (!cancelled && val) setApiKey(val);
    });
    fetchLocalEnvVariable(webhookSecretEnv, projectId).then((val) => {
      if (!cancelled && val) setWebhookSecret(val);
    });
    return () => {
      cancelled = true;
    };
  }, [apiKeyEnv, webhookSecretEnv, projectId]);

  const handleSaveEnv = async (
    envKey: string,
    val: string,
    field: Exclude<SavedField, null>,
  ) => {
    await saveLocalEnvVariable(envKey, val.trim(), projectId, targetAppSlugs);
    onSyncEnvVarsToConnected?.();
    setSavedField(field);
    toast.success(
      targetAppSlugs && targetAppSlugs.length > 0
        ? `Saved ${envKey} to ${targetAppSlugs.map((s) => `apps/${s}/.env`).join(", ")}`
        : `Saved ${envKey} to local .env`,
    );
    setTimeout(() => setSavedField((prev) => (prev === field ? null : prev)), 1800);
  };

  const ensureCredentialsSaved = async () => {
    const entries: Array<[string, string]> = [
      [apiKeyEnv, apiKey],
      [webhookSecretEnv, webhookSecret],
      [fromEmailEnv, defaultFromEmail || ""],
      [receivingDomainEnv, receivingDomain || ""],
    ];
    for (const [envKey, rawVal] of entries) {
      if (rawVal.trim()) {
        await saveLocalEnvVariable(envKey, rawVal.trim(), projectId, targetAppSlugs);
      }
    }
    onSyncEnvVarsToConnected?.();
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      await ensureCredentialsSaved();
      const res = await testResendConnection({
        apiKey: apiKey.trim() || undefined,
        apiKeyEnv,
      });
      setStatus(res);
      if (res.success) {
        toast.success(
          res.permission === "sending_only"
            ? "Connected to Resend (Sending-only API key)"
            : `Connected to Resend (${res.domainsCount ?? 0} domains)`,
        );
      } else {
        toast.error(res.error || "Resend connection failed");
      }
    } finally {
      setTesting(false);
    }
  };

  const handleImportDomains = async () => {
    setImporting(true);
    try {
      await ensureCredentialsSaved();
      const res = await importResendDomains({
        apiKey: apiKey.trim() || undefined,
        apiKeyEnv,
      });
      setStatus(res);
      if (!res.success) {
        toast.error(res.error || "Failed to fetch domains from Resend");
        return;
      }
      if (res.permission === "sending_only") {
        toast.info(res.note || "Sending-only API keys cannot list domains.");
        return;
      }
      const domains = res.domains || [];
      toast.success(
        domains.length > 0
          ? `Fetched ${domains.length} domain${domains.length === 1 ? "" : "s"} from Resend`
          : "Connected — no custom domains configured in Resend yet",
      );
    } finally {
      setImporting(false);
    }
  };

  const isConnected = status?.success === true;
  const isFailed = status?.success === false;
  const domains = status?.domains || [];

  return (
    <div
      className={cn(
        "rounded-xl border p-3.5 transition-all space-y-3",
        isConnected
          ? "bg-sky-500/5 border-sky-500/30 dark:bg-sky-950/10"
          : isFailed || missingApiKeyError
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
                ? "bg-sky-500/20 text-sky-500 border-sky-500/30"
                : isFailed || missingApiKeyError
                  ? "bg-destructive/20 text-destructive border-destructive/30"
                  : "bg-muted text-muted-foreground border-border/50",
            )}
          >
            <KeyRound size={14} className={testing ? "animate-pulse" : ""} />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-bold leading-tight">
              Connect to Resend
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
              className="bg-sky-500/15 border-sky-500/40 text-sky-600 dark:text-sky-400 text-[10px] font-semibold gap-1 py-0.5 px-2"
            >
              <CheckCircle2 size={11} className="text-sky-500" />
              {status.permission === "sending_only" ? "Sending Key" : "Connected"}
            </Badge>
          ) : isFailed ? (
            <Badge
              variant="outline"
              className="bg-destructive/15 border-destructive/40 text-destructive text-[10px] font-semibold gap-1 py-0.5 px-2"
            >
              <XCircle size={11} />
              Failed
            </Badge>
          ) : missingApiKeyError ? (
            <Badge
              variant="outline"
              className="bg-destructive/15 border-destructive/40 text-destructive text-[10px] font-semibold gap-1 py-0.5 px-2"
            >
              <AlertCircle size={11} />
              Missing Key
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
                className={cn(
                  "h-8 text-xs font-mono pr-8",
                  missingApiKeyError &&
                    "border-destructive focus-visible:ring-destructive",
                )}
                placeholder="re_..."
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
          {missingApiKeyError && (
            <div
              role="alert"
              className="flex items-start gap-1.5 text-[11px] text-destructive leading-snug"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {apiKey.trim()
                  ? `${apiKeyEnv} is entered above but not saved to .env yet. Click Save or Test Connection.`
                  : missingApiKeyError}
              </span>
            </div>
          )}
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
        <div className="text-[10.5px] font-mono text-sky-600 dark:text-sky-400 flex items-center justify-between gap-2 px-2 py-1 rounded bg-sky-500/10 border border-sky-500/20">
          <span className="truncate">
            {status.note
              ? status.note
              : `${status.domainsCount ?? 0} ${status.domainsCount === 1 ? "domain" : "domains"} found`}
          </span>
          {status.latencyMs !== undefined && (
            <span className="shrink-0">{status.latencyMs}ms</span>
          )}
        </div>
      )}

      {/* Discovered Resend Domains (click to apply) */}
      {domains.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-medium text-muted-foreground">
            Click a Resend domain to apply it to Default From &amp; Receiving Domain:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {domains.map((dom) => (
              <button
                key={dom.id}
                type="button"
                onClick={() => {
                  onApplyDomain?.(dom);
                  toast.success(`Applied domain ${dom.name}`);
                }}
                className="px-2 py-1 rounded text-[10px] font-mono border border-sky-500/30 bg-background hover:bg-sky-500/10 text-foreground flex items-center gap-1 cursor-pointer transition-colors"
                title={`Status: ${dom.status} • Region: ${dom.region} • Send: ${dom.sending} • Receive: ${dom.receiving}`}
              >
                <Globe className="w-3 h-3 text-sky-500" />
                <span>{dom.name}</span>
                <span className="text-[9px] text-muted-foreground">
                  ({dom.status})
                </span>
              </button>
            ))}
          </div>
          {missingApiKeyError && (
            <div
              role="alert"
              className="flex items-start gap-1.5 text-[11px] text-destructive leading-snug"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {apiKey.trim()
                  ? `${apiKeyEnv} is entered above but not saved to .env yet. Click Save or Test Connection.`
                  : missingApiKeyError}
              </span>
            </div>
          )}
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
          className="h-7 text-xs gap-1.5 bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border-sky-500/30"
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
          onClick={handleImportDomains}
          className="h-7 text-xs gap-1.5"
          title="Fetch domains from Resend"
        >
          {importing ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Download className="w-3 h-3" />
          )}
          Import Domains
        </Button>

        {onSyncEnvVarsToConnected && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await ensureCredentialsSaved();
              const count = onSyncEnvVarsToConnected();
              toast.success(
                count > 0
                  ? `Synced Resend .env vars to ${count} connected node${count === 1 ? "" : "s"}`
                  : "Resend .env vars synced to local .env",
              );
            }}
            className="h-7 text-xs gap-1.5"
            title="Import Resend env var definitions & saved .env values to connected Service and WebApp nodes"
          >
            <CheckCircle2 className="w-3 h-3 text-sky-500" />
            Sync .env to Connected
          </Button>
        )}
      </div>
    </div>
  );
};
