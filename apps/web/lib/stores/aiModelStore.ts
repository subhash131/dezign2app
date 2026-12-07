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

export function getProviderPreset(id: AiProviderId): AiProviderPreset {
  return (
    AI_PROVIDER_PRESETS.find((p) => p.id === id) ??
    AI_PROVIDER_PRESETS[AI_PROVIDER_PRESETS.length - 1]!
  );
}

export interface AiProviderProfile {
  id: string;
  name: string;
  provider: AiProviderId;
  category: AiProviderCategory;
  baseURL: string;
  apiKey: string;
  defaultModel: string;
  fastModel?: string;
  availableModels: string[];
  lastCheckedAt?: number;
}

export type AiModelSelection =
  | { mode: "platform" }
  | { mode: "profile"; profileId: string; modelId: string };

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
  provider: string;
  baseURL: string;
  model: string;
  fastModel?: string;
  apiKey?: string;
}

export interface AiModelDisplayInfo {
  mode: "platform" | "local" | "cloud";
  modelLabel: string;
  providerLabel: string;
  hasKeyOrLocal: boolean;
}

export function resolveActiveLlmConfig(
  activeSelection: AiModelSelection,
  profiles: AiProviderProfile[],
): AiLlmRequestConfig | undefined {
  if (activeSelection.mode !== "profile") return undefined;
  const profile = profiles.find((p) => p.id === activeSelection.profileId);
  if (!profile) return undefined;
  const model = activeSelection.modelId.trim() || profile.defaultModel.trim();
  if (!model) return undefined;

  return {
    provider: profile.provider,
    baseURL: profile.baseURL.trim(),
    model,
    ...(profile.fastModel?.trim() ? { fastModel: profile.fastModel.trim() } : {}),
    ...(profile.apiKey.trim() ? { apiKey: profile.apiKey.trim() } : {}),
  };
}

export function getActiveModelDisplay(
  activeSelection: AiModelSelection,
  profiles: AiProviderProfile[],
  platformInfo: PlatformModelInfo | null,
): AiModelDisplayInfo {
  if (activeSelection.mode === "profile") {
    const profile = profiles.find((p) => p.id === activeSelection.profileId);
    if (profile) {
      const preset = getProviderPreset(profile.provider);
      const modelLabel = activeSelection.modelId || profile.defaultModel || "Select model";
      return {
        mode: profile.category === "local" ? "local" : "cloud",
        modelLabel,
        providerLabel: profile.name || preset.shortLabel,
        hasKeyOrLocal: profile.category === "local" || Boolean(profile.apiKey.trim()),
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
  profiles: AiProviderProfile[];
  platformInfo: PlatformModelInfo | null;
  isLoadingPlatformInfo: boolean;

  setPlatformInfo: (info: PlatformModelInfo | null) => void;
  setIsLoadingPlatformInfo: (loading: boolean) => void;

  selectPlatformDefault: () => void;
  selectProfileModel: (profileId: string, modelId: string) => void;
  upsertProfile: (
    profile: Omit<AiProviderProfile, "id"> & { id?: string },
    selectAfterSave?: boolean,
  ) => string;
  removeProfile: (profileId: string) => void;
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
      profiles: [],
      platformInfo: null,
      isLoadingPlatformInfo: false,

      setPlatformInfo: (platformInfo) => set({ platformInfo }),
      setIsLoadingPlatformInfo: (isLoadingPlatformInfo) =>
        set({ isLoadingPlatformInfo }),

      selectPlatformDefault: () =>
        set({ activeSelection: { mode: "platform" } }),

      selectProfileModel: (profileId, modelId) =>
        set({
          activeSelection: { mode: "profile", profileId, modelId },
        }),

      upsertProfile: (input, selectAfterSave = true) => {
        const id =
          input.id ||
          (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `llm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

        const dedupedModels = Array.from(
          new Set(
            [input.defaultModel, ...input.availableModels]
              .map((m) => m.trim())
              .filter((m) => Boolean(m) && isTextGenerationModelId(m)),
          ),
        );

        const nextProfile: AiProviderProfile = {
          ...input,
          id,
          name: input.name.trim() || getProviderPreset(input.provider).label,
          baseURL: input.baseURL.trim().replace(/\/+$/, ""),
          apiKey: input.apiKey.trim(),
          defaultModel: input.defaultModel.trim() || dedupedModels[0] || "",
          fastModel: input.fastModel?.trim() || undefined,
          availableModels: dedupedModels,
        };

        set((state) => {
          const exists = state.profiles.some((p) => p.id === id);
          const nextProfiles = exists
            ? state.profiles.map((p) => (p.id === id ? nextProfile : p))
            : [...state.profiles, nextProfile];

          const nextSelection: AiModelSelection = selectAfterSave
            ? {
                mode: "profile",
                profileId: id,
                modelId: nextProfile.defaultModel,
              }
            : state.activeSelection;

          return {
            profiles: nextProfiles,
            activeSelection: nextSelection,
          };
        });

        return id;
      },

      removeProfile: (profileId) =>
        set((state) => {
          const nextProfiles = state.profiles.filter((p) => p.id !== profileId);
          const isRemovingActive =
            state.activeSelection.mode === "profile" &&
            state.activeSelection.profileId === profileId;

          return {
            profiles: nextProfiles,
            activeSelection: isRemovingActive
              ? { mode: "platform" }
              : state.activeSelection,
          };
        }),

      getActiveLlmConfig: () => {
        const { activeSelection, profiles } = get();
        return resolveActiveLlmConfig(activeSelection, profiles);
      },
    }),
    {
      name: "dezign2app-ai-model-config",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" && typeof window.localStorage !== "undefined"
          ? window.localStorage
          : noopStorage,
      ),
      partialize: (state) => ({
        activeSelection: state.activeSelection,
        profiles: state.profiles,
      }),
    },
  ),
);
