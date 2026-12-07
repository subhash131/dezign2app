"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Cpu,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
} from "lucide-react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover";
import {
  AiProviderCategory,
  AiProviderId,
  AiProviderProfile,
  getActiveModelDisplay,
  getProviderPreset,
  isTextGenerationModelId,
  PlatformModelInfo,
  useAiModelStore,
} from "@/lib/stores/aiModelStore";
import {
  AiModelConnectDialog,
  getOptionalAuthBearerToken,
} from "./AiModelConnectDialog";
import { toast } from "sonner";

interface AiModelSelectorProps {
  disabled?: boolean;
  compact?: boolean;
  side?: "top" | "bottom";
  align?: "start" | "end" | "center";
}

export function AiModelSelector({
  disabled = false,
  compact = false,
  side = "top",
  align = "start",
}: AiModelSelectorProps) {
  const activeSelection = useAiModelStore((s) => s.activeSelection);
  const profiles = useAiModelStore((s) => s.profiles);
  const platformInfo = useAiModelStore((s) => s.platformInfo);
  const isLoadingPlatformInfo = useAiModelStore((s) => s.isLoadingPlatformInfo);
  const setPlatformInfo = useAiModelStore((s) => s.setPlatformInfo);
  const setIsLoadingPlatformInfo = useAiModelStore(
    (s) => s.setIsLoadingPlatformInfo,
  );
  const selectPlatformDefault = useAiModelStore((s) => s.selectPlatformDefault);
  const selectProfileModel = useAiModelStore((s) => s.selectProfileModel);
  const upsertProfile = useAiModelStore((s) => s.upsertProfile);

  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<AiProviderProfile | null>(
    null,
  );
  const [dialogCategory, setDialogCategory] =
    useState<AiProviderCategory>("local");
  const [dialogProvider, setDialogProvider] = useState<AiProviderId | undefined>(
    undefined,
  );
  const [isScanningLocal, setIsScanningLocal] = useState(false);

  useEffect(() => {
    if (platformInfo || isLoadingPlatformInfo) return;

    let cancelled = false;
    setIsLoadingPlatformInfo(true);

    (async () => {
      try {
        const token = await getOptionalAuthBearerToken();
        const res = await fetch("/api/ai-models", {
          method: "GET",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as PlatformModelInfo;
        if (!cancelled) {
          setPlatformInfo(data);
        }
      } catch {
        // Non-fatal: selector remains usable for local/BYOK models
      } finally {
        if (!cancelled) {
          setIsLoadingPlatformInfo(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    platformInfo,
    isLoadingPlatformInfo,
    setPlatformInfo,
    setIsLoadingPlatformInfo,
  ]);

  const display = getActiveModelDisplay(activeSelection, profiles, platformInfo);

  const openNewDialog = (
    category: AiProviderCategory = "local",
    provider?: AiProviderId,
  ) => {
    setEditingProfile(null);
    setDialogCategory(category);
    setDialogProvider(provider);
    setOpen(false);
    setDialogOpen(true);
  };

  const openEditDialog = (profile: AiProviderProfile) => {
    setEditingProfile(profile);
    setDialogCategory(profile.category);
    setDialogProvider(profile.provider);
    setOpen(false);
    setDialogOpen(true);
  };

  const handleQuickScanOllama = async () => {
    setIsScanningLocal(true);
    try {
      const token = await getOptionalAuthBearerToken();
      const res = await fetch("/api/ai-models", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          provider: "ollama",
          baseURL: "http://localhost:11434/v1",
          token,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        models?: Array<{ id: string }>;
        error?: string;
      };

      const ids = (data.models ?? [])
        .map((m) => m.id)
        .filter((id) => Boolean(id) && isTextGenerationModelId(id));
      if (!res.ok || !data.ok || ids.length === 0) {
        toast.error(
          data.error ||
            "No local Ollama models detected at localhost:11434. Make sure Ollama is running.",
        );
        return;
      }

      const existingOllama = profiles.find((p) => p.provider === "ollama");
      const preferredModel =
        (existingOllama?.defaultModel && ids.includes(existingOllama.defaultModel)
          ? existingOllama.defaultModel
          : ids[0]) || ids[0]!;

      upsertProfile(
        {
          id: existingOllama?.id,
          name: existingOllama?.name || "Ollama (Local)",
          provider: "ollama",
          category: "local",
          baseURL: existingOllama?.baseURL || "http://localhost:11434/v1",
          apiKey: existingOllama?.apiKey || "",
          defaultModel: preferredModel,
          fastModel: existingOllama?.fastModel,
          availableModels: ids,
          lastCheckedAt: Date.now(),
        },
        true,
      );

      toast.success(
        `Detected ${ids.length} Ollama model${ids.length === 1 ? "" : "s"} · Selected ${preferredModel}`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to scan local Ollama",
      );
    } finally {
      setIsScanningLocal(false);
    }
  };

  const statusDotClass =
    display.mode === "local"
      ? "bg-emerald-500"
      : display.mode === "cloud"
        ? "bg-primary"
        : display.hasKeyOrLocal
          ? "bg-muted-foreground/70"
          : "bg-amber-500";

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            title={`Active AI model: ${display.providerLabel} · ${display.modelLabel}`}
            className={`inline-flex items-center gap-1.5 rounded-md border border-sidebar-border/80 bg-sidebar/80 hover:bg-sidebar-accent text-sidebar-foreground transition-colors disabled:opacity-50 disabled:pointer-events-none min-w-0 ${
              compact
                ? "h-6 px-2 text-[10px] max-w-[190px]"
                : "h-7 px-2 text-[11px] max-w-[205px]"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass}`} />
            {display.mode === "local" ? (
              <Cpu className="w-3 h-3 text-emerald-500 shrink-0" />
            ) : display.mode === "cloud" ? (
              <KeyRound className="w-3 h-3 text-primary shrink-0" />
            ) : (
              <Sparkles className="w-3 h-3 text-muted-foreground shrink-0" />
            )}
            <span className="truncate font-medium">{display.modelLabel}</span>
            <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
          </button>
        </PopoverTrigger>

        <PopoverContent
          side={side}
          align={align}
          sideOffset={6}
          className="w-80 p-2 bg-popover border-border text-popover-foreground gap-2"
        >
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              AI Model Selection
            </span>
            <button
              type="button"
              disabled={isScanningLocal}
              onClick={() => void handleQuickScanOllama()}
              className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-500 hover:text-emerald-400 disabled:opacity-50"
              title="Auto-detect models running in local Ollama (localhost:11434)"
            >
              {isScanningLocal ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              <span>Scan Ollama</span>
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
            {/* Built-in / Platform Default */}
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  selectPlatformDefault();
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${
                  activeSelection.mode === "platform"
                    ? "bg-sidebar-accent text-sidebar-foreground"
                    : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium truncate">
                      Platform Default
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate font-mono">
                      {platformInfo?.available
                        ? `${platformInfo.provider} · ${platformInfo.model || "default"}`
                        : isLoadingPlatformInfo
                          ? "Checking server config..."
                          : "Server default configuration"}
                    </div>
                  </div>
                </div>
                {activeSelection.mode === "platform" && (
                  <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                )}
              </button>
            </div>

            {/* Saved Local & Subscribed Provider Profiles */}
            {profiles.map((profile) => {
              const preset = getProviderPreset(profile.provider);
              const modelId = profile.defaultModel;
              const isSelected =
                activeSelection.mode === "profile" &&
                activeSelection.profileId === profile.id;

              return (
                <div
                  key={profile.id}
                  className={`flex items-center justify-between gap-1 rounded-md px-1.5 py-1 transition-colors ${
                    isSelected
                      ? "bg-sidebar-accent text-sidebar-foreground"
                      : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (modelId) {
                        selectProfileModel(profile.id, modelId);
                      }
                      setOpen(false);
                    }}
                    className="flex items-center justify-between gap-2 min-w-0 flex-1 text-left px-0.5 py-0.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {profile.category === "local" ? (
                        <Server className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5 text-primary shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-medium truncate">
                            {profile.name || preset.shortLabel}
                          </span>
                          <Badge
                            variant="secondary"
                            className={`h-4 px-1 text-[9px] font-medium border-0 shrink-0 ${
                              profile.category === "local"
                                ? "bg-emerald-500/15 text-emerald-500"
                                : "bg-primary/15 text-primary"
                            }`}
                          >
                            {profile.category === "local" ? "LOCAL" : "BYOK"}
                          </Badge>
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate font-mono">
                          {modelId}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditDialog(profile)}
                    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-background/60 shrink-0"
                    title="Edit connection & model"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {profiles.length === 0 && (
              <div className="rounded-md border border-dashed border-border/80 px-2.5 py-2 text-[11px] text-muted-foreground space-y-1.5">
                <p>
                  Connect your local Ollama / LM Studio server or bring your own OpenAI,
                  Claude, Gemini, or OpenRouter key.
                </p>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openNewDialog("local", "ollama")}
                    className="h-6 px-2 text-[10px] gap-1 flex-1"
                  >
                    <Cpu className="w-3 h-3 text-emerald-500" />
                    Local (Ollama)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openNewDialog("cloud", "openai")}
                    className="h-6 px-2 text-[10px] gap-1 flex-1"
                  >
                    <KeyRound className="w-3 h-3 text-primary" />
                    Own API Key
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-border/70 pt-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openNewDialog("local")}
              className="w-full h-7 justify-start px-2 text-[11px] font-medium gap-1.5 text-primary hover:text-primary hover:bg-primary/10"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Connect Local or Subscribed Model...</span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <AiModelConnectDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingProfile={editingProfile}
        initialCategory={dialogCategory}
        initialProvider={dialogProvider}
      />
    </>
  );
}
