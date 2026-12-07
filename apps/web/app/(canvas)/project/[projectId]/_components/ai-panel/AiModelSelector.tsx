"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import {
  Brain,
  Check,
  ChevronDown,
  ClipboardList,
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
  AiConnectionSummary,
  AiProviderCategory,
  AiProviderId,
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
import {
  canReachLocalhostEndpoints,
  discoverModelsWithRouting,
} from "@/lib/ai/engineRouting";
import { toast } from "sonner";

interface AiModeToggleProps {
  disabled?: boolean;
  compact?: boolean;
}

function AiModeToggleButton({
  enabled,
  onToggle,
  disabled = false,
  compact = false,
  icon,
  enabledLabel,
  disabledLabel,
  enabledTitle,
  disabledTitle,
}: AiModeToggleProps & {
  enabled: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  enabledLabel: string;
  disabledLabel: string;
  enabledTitle: string;
  disabledTitle: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={enabled}
      onClick={onToggle}
      title={enabled ? enabledTitle : disabledTitle}
      className={`inline-flex items-center gap-1 rounded-md border transition-colors disabled:opacity-50 disabled:pointer-events-none shrink-0 ${
        compact ? "h-6 px-1.5 text-[10px]" : "h-7 px-2 text-[11px]"
      } ${
        enabled
          ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
          : "border-sidebar-border/80 bg-sidebar/80 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
      }`}
    >
      {icon}
      <span className="font-medium">
        {enabled ? enabledLabel : disabledLabel}
      </span>
    </button>
  );
}

export function AiThinkingToggle({
  disabled = false,
  compact = false,
}: AiModeToggleProps) {
  const thinkingEnabled = useAiModelStore((s) => s.thinkingEnabled);
  const toggleThinkingEnabled = useAiModelStore((s) => s.toggleThinkingEnabled);

  return (
    <AiModeToggleButton
      enabled={thinkingEnabled}
      onToggle={toggleThinkingEnabled}
      disabled={disabled}
      compact={compact}
      icon={<Brain className="w-3 h-3 shrink-0" />}
      enabledLabel="Think"
      disabledLabel="No Think"
      enabledTitle="Thinking mode enabled — click to disable reasoning for faster responses"
      disabledTitle="Thinking mode disabled — click to re-enable reasoning"
    />
  );
}

export function AiPlanModeToggle({
  disabled = false,
  compact = false,
}: AiModeToggleProps) {
  const planModeEnabled = useAiModelStore((s) => s.planModeEnabled);
  const togglePlanModeEnabled = useAiModelStore((s) => s.togglePlanModeEnabled);

  return (
    <AiModeToggleButton
      enabled={planModeEnabled}
      onToggle={togglePlanModeEnabled}
      disabled={disabled}
      compact={compact}
      icon={<ClipboardList className="w-3 h-3 shrink-0" />}
      enabledLabel="Plan"
      disabledLabel="Direct"
      enabledTitle="Plan mode enabled — follows Specs & Design workflow before building (click for Direct command mode)"
      disabledTitle="Plan mode disabled — executes your commands directly on the canvas (click to enable Plan mode)"
    />
  );
}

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
  const convexConnections = useQuery(api.ai.connections.list);
  const upsertConnection = useMutation(api.ai.connections.upsert);

  const activeSelection = useAiModelStore((s) => s.activeSelection);
  const connections = useAiModelStore((s) => s.connections);
  const setConnections = useAiModelStore((s) => s.setConnections);
  const platformInfo = useAiModelStore((s) => s.platformInfo);
  const isLoadingPlatformInfo = useAiModelStore((s) => s.isLoadingPlatformInfo);
  const setPlatformInfo = useAiModelStore((s) => s.setPlatformInfo);
  const setIsLoadingPlatformInfo = useAiModelStore(
    (s) => s.setIsLoadingPlatformInfo,
  );
  const selectPlatformDefault = useAiModelStore((s) => s.selectPlatformDefault);
  const selectConnection = useAiModelStore((s) => s.selectConnection);

  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingConnection, setEditingConnection] =
    useState<AiConnectionSummary | null>(null);
  const [dialogCategory, setDialogCategory] =
    useState<AiProviderCategory>("local");
  const [dialogProvider, setDialogProvider] = useState<AiProviderId | undefined>(
    undefined,
  );
  const [isScanningLocal, setIsScanningLocal] = useState(false);

  // Sync Convex vault list into the store and guard against deleted selections
  useEffect(() => {
    if (!convexConnections) return;
    setConnections(convexConnections as AiConnectionSummary[]);

    if (
      activeSelection.mode === "connection" &&
      !convexConnections.some((c) => c._id === activeSelection.connectionId)
    ) {
      selectPlatformDefault();
    }
  }, [convexConnections, activeSelection, setConnections, selectPlatformDefault]);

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

  const display = getActiveModelDisplay(
    activeSelection,
    connections,
    platformInfo,
  );

  const openNewDialog = (
    category: AiProviderCategory = "local",
    provider?: AiProviderId,
  ) => {
    setEditingConnection(null);
    setDialogCategory(category);
    setDialogProvider(provider);
    setOpen(false);
    setDialogOpen(true);
  };

  const openEditDialog = (connection: AiConnectionSummary) => {
    setEditingConnection(connection);
    setDialogCategory(connection.category);
    setDialogProvider(
      (AI_PROVIDER_PRESETS_IDS.has(connection.provider)
        ? connection.provider
        : "custom") as AiProviderId,
    );
    setOpen(false);
    setDialogOpen(true);
  };

  const handleQuickScanOllama = async () => {
    setIsScanningLocal(true);
    try {
      const token = await getOptionalAuthBearerToken();
      const data = await discoverModelsWithRouting({
        provider: "ollama",
        baseURL: "http://localhost:11434/v1/chat/completions",
        token,
      });

      const ids = (data.models ?? [])
        .map((m) => m.id)
        .filter((id) => Boolean(id) && isTextGenerationModelId(id));
      if (!data.ok || ids.length === 0) {
        toast.error(
          data.error ||
            "No local Ollama text models detected at localhost:11434. Make sure Ollama is running.",
        );
        return;
      }

      const existingOllama = connections.find((c) => c.provider === "ollama");
      const preferredModel =
        (existingOllama?.defaultModel && ids.includes(existingOllama.defaultModel)
          ? existingOllama.defaultModel
          : ids[0]) || ids[0]!;

      const saved = await upsertConnection({
        ...(existingOllama
          ? { connectionId: existingOllama._id as Id<"user_ai_connections"> }
          : {}),
        name: existingOllama?.name || "Ollama (Local)",
        provider: "ollama",
        category: "local",
        baseURL:
          existingOllama?.baseURL || "http://localhost:11434/v1/chat/completions",
        defaultModel: preferredModel,
        ...(existingOllama?.fastModel
          ? { fastModel: existingOllama.fastModel }
          : {}),
        lastCheckedAt: Date.now(),
      });

      selectConnection(saved.id, preferredModel);
      toast.success(
        `Detected ${ids.length} Ollama text model${ids.length === 1 ? "" : "s"} · Selected ${preferredModel}`,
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
              title={
                canReachLocalhostEndpoints()
                  ? "Auto-detect models running in local Ollama (localhost:11434)"
                  : "Localhost Ollama scanning requires the Dezign2App Desktop app"
              }
            >
              {isScanningLocal ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              <span>Scan Ollama</span>
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
            {/* Built-in / Platform Default */}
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

            {/* Saved Local & Encrypted Vault Provider Connections */}
            {connections.map((conn) => {
              const preset = getProviderPreset(conn.provider);
              const modelId = conn.defaultModel;
              const isSelected =
                activeSelection.mode === "connection" &&
                activeSelection.connectionId === conn._id;

              return (
                <div
                  key={conn._id}
                  className={`flex items-center justify-between gap-1 rounded-md px-1.5 py-1 transition-colors ${
                    isSelected
                      ? "bg-sidebar-accent text-sidebar-foreground"
                      : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      selectConnection(conn._id, modelId);
                      setOpen(false);
                    }}
                    className="flex items-center justify-between gap-2 min-w-0 flex-1 text-left px-0.5 py-0.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {conn.category === "local" ? (
                        <Server className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <KeyRound className="w-3.5 h-3.5 text-primary shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-medium truncate">
                            {conn.name || preset.shortLabel}
                          </span>
                          <Badge
                            variant="secondary"
                            className={`h-4 px-1 text-[9px] font-medium border-0 shrink-0 ${
                              conn.category === "local"
                                ? "bg-emerald-500/15 text-emerald-500"
                                : "bg-primary/15 text-primary"
                            }`}
                          >
                            {conn.category === "local" ? "LOCAL" : "BYOK"}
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
                    onClick={() => openEditDialog(conn)}
                    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-background/60 shrink-0"
                    title="Edit connection & model"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {connections.length === 0 && (
              <div className="rounded-md border border-dashed border-border/80 px-2.5 py-2 text-[11px] text-muted-foreground space-y-1.5">
                <p>
                  Connect your local Ollama / LM Studio server or save an encrypted
                  OpenAI, Claude, Gemini, or OpenRouter API key.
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
        editingConnection={editingConnection}
        initialCategory={dialogCategory}
        initialProvider={dialogProvider}
      />
    </>
  );
}

const AI_PROVIDER_PRESETS_IDS = new Set([
  "ollama",
  "lmstudio",
  "vllm",
  "local",
  "openai",
  "anthropic",
  "google",
  "openrouter",
  "groq",
  "xai",
  "deepseek",
  "custom",
]);
