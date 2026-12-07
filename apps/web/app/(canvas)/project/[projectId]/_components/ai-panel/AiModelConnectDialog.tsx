"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  Trash2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog";
import { authClient } from "@/lib/auth-client";
import {
  AI_PROVIDER_PRESETS,
  AiConnectionSummary,
  AiProviderCategory,
  AiProviderId,
  getProviderPreset,
  isTextGenerationModelId,
  useAiModelStore,
} from "@/lib/stores/aiModelStore";
import {
  canReachLocalhostEndpoints,
  discoverModelsWithRouting,
  isLocalEndpointUrl,
} from "@/lib/ai/engineRouting";
import { toast } from "sonner";

interface AiModelConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingConnection?: AiConnectionSummary | null;
  initialCategory?: AiProviderCategory;
  initialProvider?: AiProviderId;
}

export async function getOptionalAuthBearerToken(): Promise<string | undefined> {
  try {
    const tokenRes = await authClient.convex.token({
      fetchOptions: { throw: false },
    });
    return tokenRes?.data?.token || undefined;
  } catch {
    return undefined;
  }
}

export function AiModelConnectDialog({
  open,
  onOpenChange,
  editingConnection,
  initialCategory = "local",
  initialProvider,
}: AiModelConnectDialogProps) {
  const upsertConnection = useMutation(api.ai.connections.upsert);
  const removeConnection = useMutation(api.ai.connections.remove);
  const selectConnection = useAiModelStore((s) => s.selectConnection);
  const activeSelection = useAiModelStore((s) => s.activeSelection);
  const selectPlatformDefault = useAiModelStore((s) => s.selectPlatformDefault);

  const [category, setCategory] = useState<AiProviderCategory>(initialCategory);
  const [provider, setProvider] = useState<AiProviderId>(
    initialProvider ?? (initialCategory === "local" ? "ollama" : "openai"),
  );
  const [name, setName] = useState("");
  const [baseURL, setBaseURL] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [defaultModel, setDefaultModel] = useState("");
  const [fastModel, setFastModel] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);

  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;

    if (editingConnection) {
      setCategory(editingConnection.category);
      setProvider(
        (AI_PROVIDER_PRESETS.some((p) => p.id === editingConnection.provider)
          ? editingConnection.provider
          : "custom") as AiProviderId,
      );
      setName(editingConnection.name);
      setBaseURL(editingConnection.baseURL);
      setApiKey("");
      setDefaultModel(editingConnection.defaultModel);
      setFastModel(editingConnection.fastModel ?? "");
      setShowAdvanced(Boolean(editingConnection.fastModel));
      setDiscoveredModels([]);
      setTestResult(null);
      setShowApiKey(false);
      return;
    }

    const nextCategory = initialCategory;
    const nextProvider =
      initialProvider ?? (nextCategory === "local" ? "ollama" : "openai");
    const preset = getProviderPreset(nextProvider);
    setCategory(preset.category);
    setProvider(preset.id);
    setName(preset.label);
    setBaseURL(preset.defaultBaseUrl);
    setApiKey("");
    setDefaultModel("");
    setFastModel("");
    setShowAdvanced(false);
    setDiscoveredModels([]);
    setTestResult(null);
    setShowApiKey(false);
  }, [open, editingConnection, initialCategory, initialProvider]);

  const activePreset = useMemo(() => getProviderPreset(provider), [provider]);

  const categoryPresets = useMemo(
    () => AI_PROVIDER_PRESETS.filter((p) => p.category === category),
    [category],
  );

  const modelChoices = useMemo(() => {
    return Array.from(
      new Set(
        discoveredModels
          .map((m) => m.trim())
          .filter((m) => Boolean(m) && isTextGenerationModelId(m)),
      ),
    );
  }, [discoveredModels]);

  const handleSelectCategory = (nextCategory: AiProviderCategory) => {
    setCategory(nextCategory);
    setTestResult(null);
    const matchingPresets = AI_PROVIDER_PRESETS.filter(
      (p) => p.category === nextCategory,
    );
    if (!matchingPresets.some((p) => p.id === provider)) {
      const nextPreset = matchingPresets[0];
      if (nextPreset) {
        handleSelectPreset(nextPreset.id);
      }
    }
  };

  const handleSelectPreset = (nextProviderId: AiProviderId) => {
    const preset = getProviderPreset(nextProviderId);
    setProvider(preset.id);
    setCategory(preset.category);
    setName(preset.label);
    setBaseURL(preset.defaultBaseUrl);
    setDefaultModel("");
    setDiscoveredModels([]);
    setTestResult(null);
  };

  const hasSavedKeyForEdit = Boolean(editingConnection?.hasApiKey);

  const handleTestAndFetch = async () => {
    const trimmedUrl = baseURL.trim();
    if (!trimmedUrl) {
      setTestResult({ ok: false, message: "Enter an Endpoint URL first." });
      return;
    }
    if (
      activePreset.requiresApiKey &&
      !apiKey.trim() &&
      !hasSavedKeyForEdit
    ) {
      setTestResult({
        ok: false,
        message: `Enter your ${activePreset.shortLabel} API key to test and fetch models.`,
      });
      return;
    }

    setIsTesting(true);
    setTestResult(null);

    try {
      const token = await getOptionalAuthBearerToken();
      const data = await discoverModelsWithRouting({
        ...(editingConnection && !apiKey.trim()
          ? { connectionId: editingConnection._id }
          : {}),
        provider,
        baseURL: trimmedUrl,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        token,
      });

      if (!data.ok) {
        setTestResult({
          ok: false,
          message: data.error || `Connection failed (HTTP ${data.httpStatus})`,
        });
        return;
      }

      const ids = (data.models ?? [])
        .map((m) => m.id)
        .filter((id) => Boolean(id) && isTextGenerationModelId(id));
      setDiscoveredModels(ids);
      if (ids.length > 0 && !defaultModel.trim()) {
        setDefaultModel(ids[0]!);
      }
      setTestResult({
        ok: true,
        message:
          ids.length > 0
            ? `Connected · ${ids.length} text model${ids.length === 1 ? "" : "s"} available`
            : "Connected, but the server returned no text models. Type a model ID below.",
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error ? err.message : "Failed to test connection",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = baseURL.trim();
    const trimmedModel = defaultModel.trim();
    const trimmedKey = apiKey.trim();

    if (!trimmedUrl) {
      toast.error("Endpoint URL is required");
      return;
    }
    if (!trimmedModel) {
      toast.error("Please enter or select a Model ID");
      return;
    }
    if (
      category === "cloud" &&
      activePreset.requiresApiKey &&
      !trimmedKey &&
      !hasSavedKeyForEdit
    ) {
      toast.error(`API key is required for ${activePreset.shortLabel}`);
      return;
    }

    setIsSaving(true);
    try {
      const result = await upsertConnection({
        ...(editingConnection
          ? { connectionId: editingConnection._id as Id<"user_ai_connections"> }
          : {}),
        name: name.trim() || activePreset.label,
        provider,
        category,
        baseURL: trimmedUrl.replace(/\/+$/, ""),
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
        defaultModel: trimmedModel,
        ...(fastModel.trim() ? { fastModel: fastModel.trim() } : {}),
        ...(testResult?.ok
          ? { lastCheckedAt: Date.now() }
          : editingConnection?.lastCheckedAt
            ? { lastCheckedAt: editingConnection.lastCheckedAt }
            : {}),
      });

      setApiKey("");
      selectConnection(result.id, trimmedModel);
      toast.success(`Switched AI Architect to ${trimmedModel}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save AI connection",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingConnection) return;
    setIsDeleting(true);
    try {
      await removeConnection({
        connectionId: editingConnection._id as Id<"user_ai_connections">,
      });
      if (
        activeSelection.mode === "connection" &&
        activeSelection.connectionId === editingConnection._id
      ) {
        selectPlatformDefault();
      }
      toast.info(`Removed connection "${editingConnection.name}"`);
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to remove AI connection",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto p-5 gap-4">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            {category === "local" ? (
              <Cpu className="w-4 h-4 text-emerald-500" />
            ) : (
              <KeyRound className="w-4 h-4 text-primary" />
            )}
            {editingConnection
              ? "Edit AI Model Connection"
              : "Connect Local or Subscribed AI Model"}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Run AI Architect against your local inference server (Ollama, LM Studio, vLLM)
            or your own API subscription (OpenAI, Claude, Gemini, OpenRouter, Groq).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          {/* Category Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-muted/60 border border-border/70">
            <button
              type="button"
              onClick={() => handleSelectCategory("local")}
              className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-all ${
                category === "local"
                  ? "bg-background text-foreground shadow-xs border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Server className="w-3.5 h-3.5 text-emerald-500" />
              <span>Local Model</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectCategory("cloud")}
              className={`flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium transition-all ${
                category === "cloud"
                  ? "bg-background text-foreground shadow-xs border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5 text-primary" />
              <span>Subscribed API (BYOK)</span>
            </button>
          </div>

          {/* Provider Presets */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-medium text-muted-foreground">
              Provider
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {categoryPresets.map((preset) => {
                const selected = provider === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border/80 bg-muted/30 text-muted-foreground hover:text-foreground hover:bg-muted/60"
                    }`}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {activePreset.description}
            </p>
            {category === "local" &&
              isLocalEndpointUrl(baseURL) &&
              !canReachLocalhostEndpoints() && (
                <div className="flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    <code>localhost</code> endpoints require the Dezign2App Desktop app. In a web browser, enter a public HTTPS tunnel URL (e.g. Cloudflare Tunnel or ngrok).
                  </span>
                </div>
              )}
          </div>

          {/* Name & Endpoint URL */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ai-conn-name" className="text-[11px] font-medium">
                Connection Name
              </Label>
              <Input
                id="ai-conn-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={activePreset.label}
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label htmlFor="ai-conn-url" className="text-[11px] font-medium">
                  Endpoint URL
                </Label>
                {activePreset.defaultBaseUrl &&
                  baseURL !== activePreset.defaultBaseUrl && (
                    <button
                      type="button"
                      onClick={() => setBaseURL(activePreset.defaultBaseUrl)}
                      className="text-[10px] text-primary hover:underline"
                    >
                      Reset default
                    </button>
                  )}
              </div>
              <Input
                id="ai-conn-url"
                value={baseURL}
                onChange={(e) => setBaseURL(e.target.value)}
                placeholder={
                  category === "local"
                    ? "http://localhost:11434/v1/chat/completions"
                    : "https://api.openai.com/v1/chat/completions"
                }
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          {/* API Key (Encrypted in Convex Vault) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="ai-conn-key" className="text-[11px] font-medium">
                API Key{" "}
                {!activePreset.requiresApiKey && (
                  <span className="text-muted-foreground font-normal">
                    (optional for local servers)
                  </span>
                )}
              </Label>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-500">
                <Lock className="w-2.5 h-2.5" />
                AES-GCM encrypted vault
              </span>
            </div>
            <div className="relative flex items-center">
              <Input
                id="ai-conn-key"
                type={showApiKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  hasSavedKeyForEdit
                    ? `Saved (${editingConnection?.apiKeyHint || "••••••••"}) · leave blank to keep`
                    : activePreset.keyPlaceholder
                }
                autoComplete="off"
                className="h-8 text-xs font-mono pr-8"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="absolute right-2 text-muted-foreground hover:text-foreground p-0.5"
                title={showApiKey ? "Hide API key" : "Show API key"}
              >
                {showApiKey ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            {category === "cloud" && (
              <p className="text-[10px] text-muted-foreground">
                Encrypted server-side with AES-256-GCM; never stored in browser storage or sent with chat messages.
              </p>
            )}
          </div>

          {/* Test Connection & Fetch Models */}
          <div className="rounded-lg border border-border/80 bg-muted/25 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                Discover Available Models
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isTesting || isSaving}
                onClick={() => void handleTestAndFetch()}
                className="h-7 px-2.5 text-[11px] gap-1.5"
              >
                {isTesting ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>{isTesting ? "Checking..." : "Test & Fetch Models"}</span>
              </Button>
            </div>

            {testResult && (
              <div
                className={`flex items-start gap-1.5 text-[11px] rounded-md px-2 py-1.5 ${
                  testResult.ok
                    ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/30"
                    : "bg-destructive/10 text-destructive border border-destructive/30"
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span className="break-words">{testResult.message}</span>
              </div>
            )}
          </div>

          {/* Model ID Input + Discovered Models */}
          <div className="space-y-1.5">
            <Label htmlFor="ai-conn-model" className="text-[11px] font-medium">
              Model ID
            </Label>
            <Input
              id="ai-conn-model"
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              placeholder="Click Test & Fetch Models above, or type a model ID"
              className="h-8 text-xs font-mono"
            />

            {modelChoices.length > 0 ? (
              <div className="space-y-1 pt-0.5">
                <div className="text-[10px] text-muted-foreground">
                  Detected text models (click to select):
                </div>
                <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pr-1">
                  {modelChoices.map((modelId) => {
                    const isSelected = defaultModel.trim() === modelId;
                    return (
                      <button
                        key={modelId}
                        type="button"
                        onClick={() => setDefaultModel(modelId)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/15 text-foreground"
                            : "border-border/70 bg-background/60 text-muted-foreground hover:text-foreground hover:bg-muted/60"
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 text-primary" />}
                        <span className="truncate max-w-[200px]">{modelId}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                Use &ldquo;Test &amp; Fetch Models&rdquo; above to discover available text models from your endpoint.
              </p>
            )}
          </div>

          {/* Advanced: Optional Fast/Router Model */}
          <div className="border-t border-border/60 pt-2">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              {showAdvanced ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Advanced: Fast / Router Model (optional)</span>
            </button>

            {showAdvanced && (
              <div className="mt-2 space-y-1">
                <Input
                  value={fastModel}
                  onChange={(e) => setFastModel(e.target.value)}
                  placeholder="Leave blank to use primary model for all steps"
                  className="h-8 text-xs font-mono"
                />
                <p className="text-[10px] text-muted-foreground">
                  Used for lightweight intent classification, chat, and verification passes.
                </p>
              </div>
            )}
          </div>

          <DialogFooter className="pt-2 flex items-center justify-between sm:justify-between gap-2">
            <div>
              {editingConnection && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isDeleting || isSaving}
                  onClick={() => void handleDelete()}
                  className="h-8 px-2.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                >
                  {isDeleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Remove</span>
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving || isDeleting}
                className="h-8 text-xs gap-1.5"
              >
                {isSaving && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>Save &amp; Use Model</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
