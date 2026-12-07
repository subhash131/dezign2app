import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type AiProviderId =
  | "ollama"
  | "lmstudio"
  | "vllm"
  | "local"
  | "openai"
  | "anthropic"
  | "google"
  | "openrouter"
  | "groq"
  | "xai"
  | "deepseek"
  | "custom";

export type AiProviderCategory = "local" | "cloud";

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  category: AiProviderCategory;
  defaultBaseUrl: string;
  requiresApiKey: boolean;
  keyPlaceholder: string;
  description: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: "ollama",
    label: "Ollama (Local)",
    shortLabel: "Ollama",
    category: "local",
    defaultBaseUrl: "http://localhost:11434/v1/chat/completions",
    requiresApiKey: false,
    keyPlaceholder: "Not required for local Ollama",
    description: "Run open-weight models locally on port 11434 with no API key.",
  },
  {
    id: "lmstudio",
    label: "LM Studio (Local)",
    shortLabel: "LM Studio",
    category: "local",
    defaultBaseUrl: "http://localhost:1234/v1/chat/completions",
    requiresApiKey: false,
    keyPlaceholder: "Not required (or lm-studio)",
    description: "Connect to LM Studio's local OpenAI-compatible server on port 1234.",
  },
  {
    id: "vllm",
    label: "vLLM / LocalAI",
    shortLabel: "vLLM",
    category: "local",
    defaultBaseUrl: "http://localhost:8000/v1/chat/completions",
    requiresApiKey: false,
    keyPlaceholder: "Optional API key",
    description: "Connect to a local vLLM, llama.cpp, or LocalAI inference server.",
  },
  {
    id: "local",
    label: "Custom Local Server",
    shortLabel: "Local",
    category: "local",
    defaultBaseUrl: "http://localhost:8080/v1/chat/completions",
    requiresApiKey: false,
    keyPlaceholder: "Optional API key",
    description: "Any locally running OpenAI-compatible endpoint.",
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    category: "cloud",
    defaultBaseUrl: "https://api.openai.com/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "sk-...",
    description: "Connect with your OpenAI API key and fetch available models.",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    shortLabel: "Claude",
    category: "cloud",
    defaultBaseUrl: "https://api.anthropic.com/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "sk-ant-...",
    description: "Connect with your Anthropic API key and fetch Claude models.",
  },
  {
    id: "google",
    label: "Google Gemini",
    shortLabel: "Gemini",
    category: "cloud",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "AIza...",
    description: "Connect with your Google AI Studio / Gemini API key.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    category: "cloud",
    defaultBaseUrl: "https://openrouter.ai/api/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "sk-or-v1-...",
    description: "Access multiple providers and models through OpenRouter.",
  },
  {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    category: "cloud",
    defaultBaseUrl: "https://api.groq.com/openai/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "gsk_...",
    description: "Ultra-fast inference with your own Groq API key.",
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    shortLabel: "xAI",
    category: "cloud",
    defaultBaseUrl: "https://api.x.ai/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "xai-...",
    description: "Connect with your xAI API key for Grok models.",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    category: "cloud",
    defaultBaseUrl: "https://api.deepseek.com/v1/chat/completions",
    requiresApiKey: true,
    keyPlaceholder: "sk-...",
    description: "Connect with your DeepSeek API key.",
  },
  {
    id: "custom",
    label: "Custom OpenAI-Compatible",
    shortLabel: "Custom",
    category: "cloud",
    defaultBaseUrl: "",
    requiresApiKey: false,
    keyPlaceholder: "API key (if required)",
    description: "Any LiteLLM, Azure OpenAI proxy, Together, Fireworks, or custom URL.",
  },
];

const NON_TEXT_MODEL_ID_RE =
  /(?:^|[/:_-])(?:whisper|tts|stt|transcribe|transcription|speech|audio|voice|playai|orpheus|kokoro|bark|dall-e|gpt-image|chatgpt-image|imagen|veo|sora|flux|midjourney|sdxl|stable-diffusion|grok-imagine|grok-2-image|recraft|ideogram|text-embedding|embedding|embeddings|embed|nomic-embed|mxbai-embed|arctic-embed|all-minilm|bge|rerank|reranker|omni-moderation|text-moderation|moderation|llama-guard|prompt-guard|shieldgemma|safeguard|aqa|realtime|computer-use|search-preview)(?:$|[/:_-])|^(?:babbage|davinci|ada|curie)(?:-\d{3})?$|-(?:tts|audio|image|video|realtime|live|transcribe)(?:$|[/:_-])/i;

export function isTextGenerationModelId(modelId: string): boolean {
  const trimmed = modelId.trim();
  if (!trimmed) return false;
  return !NON_TEXT_MODEL_ID_RE.test(trimmed);
}

export function getProviderPreset(id: string): AiProviderPreset {
  return (
    AI_PROVIDER_PRESETS.find((p) => p.id === id) ??
    AI_PROVIDER_PRESETS[AI_PROVIDER_PRESETS.length - 1]!
  );
}

export interface AiConnectionSummary {
  _id: string;
  name: string;
  provider: string;
  category: AiProviderCategory;
  baseURL: string;
  defaultModel: string;
  fastModel?: string;
  hasApiKey: boolean;
  apiKeyHint?: string;
  lastCheckedAt?: number;
  createdAt?: number;
  updatedAt?: number;
}

export type AiModelSelection =
  | { mode: "platform" }
  | { mode: "connection"; connectionId: string; modelId?: string };

export interface PlatformModelInfo {
  available: boolean;
  configured: boolean;
  provider: string;
  model: string;
  fastModel: string;
  isLocal: boolean;
  error?: string;
}

export interface AiLlmRequestConfig {
  connectionId?: string;
  model?: string;
  thinkingEnabled?: boolean;
}

export interface AiModelDisplayInfo {
  mode: "platform" | "local" | "cloud";
  modelLabel: string;
  providerLabel: string;
  hasKeyOrLocal: boolean;
}

export function resolveActiveLlmConfig(
  activeSelection: AiModelSelection,
  connections: AiConnectionSummary[],
  thinkingEnabled = false,
): AiLlmRequestConfig | undefined {
  const thinkingPatch = { thinkingEnabled };

  if (activeSelection.mode !== "connection") {
    return thinkingEnabled ? thinkingPatch : undefined;
  }
  const conn = connections.find((c) => c._id === activeSelection.connectionId);
  if (!conn) {
    return thinkingEnabled ? thinkingPatch : undefined;
  }

  const model = activeSelection.modelId?.trim() || conn.defaultModel.trim();
  return {
    connectionId: conn._id,
    ...(model ? { model } : {}),
    ...thinkingPatch,
  };
}

export function getActiveModelDisplay(
  activeSelection: AiModelSelection,
  connections: AiConnectionSummary[],
  platformInfo: PlatformModelInfo | null,
): AiModelDisplayInfo {
  if (activeSelection.mode === "connection") {
    const conn = connections.find((c) => c._id === activeSelection.connectionId);
    if (conn) {
      const preset = getProviderPreset(conn.provider);
      const modelLabel =
        activeSelection.modelId?.trim() || conn.defaultModel || "Select model";
      return {
        mode: conn.category === "local" ? "local" : "cloud",
        modelLabel,
        providerLabel: conn.name || preset.shortLabel,
        hasKeyOrLocal: conn.category === "local" || conn.hasApiKey,
      };
    }
  }

  return {
    mode: platformInfo?.isLocal ? "local" : "platform",
    modelLabel: platformInfo?.model || "Default Model",
    providerLabel: platformInfo?.provider ? platformInfo.provider.toUpperCase() : "Built-in",
    hasKeyOrLocal: platformInfo ? platformInfo.configured : true,
  };
}

interface AiModelStoreState {
  activeSelection: AiModelSelection;
  connections: AiConnectionSummary[];
  platformInfo: PlatformModelInfo | null;
  isLoadingPlatformInfo: boolean;
  thinkingEnabled: boolean;
  planModeEnabled: boolean;

  setConnections: (connections: AiConnectionSummary[]) => void;
  setPlatformInfo: (info: PlatformModelInfo | null) => void;
  setIsLoadingPlatformInfo: (loading: boolean) => void;

  selectPlatformDefault: () => void;
  selectConnection: (connectionId: string, modelId?: string) => void;
  setThinkingEnabled: (enabled: boolean) => void;
  toggleThinkingEnabled: () => void;
  setPlanModeEnabled: (enabled: boolean) => void;
  togglePlanModeEnabled: () => void;
  getActiveLlmConfig: () => AiLlmRequestConfig | undefined;
}

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const useAiModelStore = create<AiModelStoreState>()(
  persist(
    (set, get) => ({
      activeSelection: { mode: "platform" },
      connections: [],
      platformInfo: null,
      isLoadingPlatformInfo: false,
      thinkingEnabled: false,
      planModeEnabled: false,

      setConnections: (connections) => set({ connections }),
      setPlatformInfo: (platformInfo) => set({ platformInfo }),
      setIsLoadingPlatformInfo: (isLoadingPlatformInfo) =>
        set({ isLoadingPlatformInfo }),

      selectPlatformDefault: () =>
        set({ activeSelection: { mode: "platform" } }),

      selectConnection: (connectionId, modelId) =>
        set({
          activeSelection: {
            mode: "connection",
            connectionId,
            ...(modelId ? { modelId } : {}),
          },
        }),

      setThinkingEnabled: (thinkingEnabled) => set({ thinkingEnabled }),

      toggleThinkingEnabled: () =>
        set((state) => ({ thinkingEnabled: !state.thinkingEnabled })),

      setPlanModeEnabled: (planModeEnabled) => set({ planModeEnabled }),

      togglePlanModeEnabled: () =>
        set((state) => ({ planModeEnabled: !state.planModeEnabled })),

      getActiveLlmConfig: () => {
        const { activeSelection, connections, thinkingEnabled } = get();
        return resolveActiveLlmConfig(
          activeSelection,
          connections,
          thinkingEnabled,
        );
      },
    }),
    {
      name: "dezign2app-ai-model-config",
      version: 5,
      storage: createJSONStorage(() =>
        typeof window !== "undefined" && typeof window.localStorage !== "undefined"
          ? window.localStorage
          : noopStorage,
      ),
      migrate: (persistedState: unknown, version: number) => {
        const raw =
          persistedState && typeof persistedState === "object"
            ? (persistedState as {
                activeSelection?: unknown;
                thinkingEnabled?: unknown;
                planModeEnabled?: unknown;
              })
            : {};
        const thinkingEnabled =
          version >= 4 && typeof raw.thinkingEnabled === "boolean"
            ? raw.thinkingEnabled
            : false;
        const planModeEnabled =
          version >= 5 && typeof raw.planModeEnabled === "boolean"
            ? raw.planModeEnabled
            : false;
        const sel = raw.activeSelection as
          | { mode?: string; connectionId?: string; modelId?: string }
          | undefined;
        if (sel?.mode === "connection" && typeof sel.connectionId === "string") {
          return {
            activeSelection: {
              mode: "connection" as const,
              connectionId: sel.connectionId,
              ...(typeof sel.modelId === "string" ? { modelId: sel.modelId } : {}),
            },
            thinkingEnabled,
            planModeEnabled,
          };
        }
        return {
          activeSelection: { mode: "platform" as const },
          thinkingEnabled,
          planModeEnabled,
        };
      },
      // Only persist the active selection ID and mode preferences — API keys live encrypted in Convex.
      partialize: (state) => ({
        activeSelection: state.activeSelection,
        thinkingEnabled: state.thinkingEnabled,
        planModeEnabled: state.planModeEnabled,
      }),
    },
  ),
);
