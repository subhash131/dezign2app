import { beforeEach, describe, expect, it } from "vitest";
import {
  getActiveModelDisplay,
  isTextGenerationModelId,
  resolveActiveLlmConfig,
  useAiModelStore,
} from "../aiModelStore";

describe("aiModelStore", () => {
  beforeEach(() => {
    useAiModelStore.setState({
      activeSelection: { mode: "platform" },
      profiles: [],
      platformInfo: null,
      isLoadingPlatformInfo: false,
    });
  });

  it("returns undefined llmConfig when platform default is active", () => {
    const store = useAiModelStore.getState();
    expect(store.getActiveLlmConfig()).toBeUndefined();
    expect(
      getActiveModelDisplay(store.activeSelection, store.profiles, {
        available: true,
        configured: true,
        provider: "groq",
        model: "openai/gpt-oss-20b",
        fastModel: "openai/gpt-oss-20b",
        isLocal: false,
      }),
    ).toEqual({
      mode: "platform",
      modelLabel: "openai/gpt-oss-20b",
      providerLabel: "GROQ",
      hasKeyOrLocal: true,
    });
  });

  it("saves and activates local Ollama and cloud BYOK profiles", () => {
    const ollamaId = useAiModelStore.getState().upsertProfile({
      name: "Ollama (Local)",
      provider: "ollama",
      category: "local",
      baseURL: "http://localhost:11434/v1/",
      apiKey: "",
      defaultModel: "qwen3.8:27b",
      availableModels: ["qwen3.8:27b", "llama4:16x17b"],
    });

    let state = useAiModelStore.getState();
    expect(state.activeSelection).toEqual({
      mode: "profile",
      profileId: ollamaId,
      modelId: "qwen3.8:27b",
    });
    expect(state.getActiveLlmConfig()).toEqual({
      provider: "ollama",
      baseURL: "http://localhost:11434/v1",
      model: "qwen3.8:27b",
    });

    state.selectProfileModel(ollamaId, "llama4:16x17b");
    state = useAiModelStore.getState();
    expect(state.getActiveLlmConfig()?.model).toBe("llama4:16x17b");

    const openAiId = state.upsertProfile({
      name: "My OpenAI",
      provider: "openai",
      category: "cloud",
      baseURL: "https://api.openai.com/v1",
      apiKey: "sk-test-123",
      defaultModel: "gpt-6.2-sol",
      fastModel: "gpt-6-luna",
      availableModels: ["gpt-6.2-sol", "gpt-6.2-astra"],
    });

    state = useAiModelStore.getState();
    expect(
      resolveActiveLlmConfig(state.activeSelection, state.profiles),
    ).toEqual({
      provider: "openai",
      baseURL: "https://api.openai.com/v1",
      model: "gpt-6.2-sol",
      fastModel: "gpt-6-luna",
      apiKey: "sk-test-123",
    });

    // Removing the active profile falls back to platform default
    state.removeProfile(openAiId);
    state = useAiModelStore.getState();
    expect(state.activeSelection).toEqual({ mode: "platform" });
    expect(state.getActiveLlmConfig()).toBeUndefined();
  });

  it("filters out non-text models (embeddings, audio/TTS, image, moderation)", () => {
    expect(isTextGenerationModelId("gpt-6.2-sol")).toBe(true);
    expect(isTextGenerationModelId("claude-sonnet-5-5")).toBe(true);
    expect(isTextGenerationModelId("qwen3.8:27b")).toBe(true);
    expect(isTextGenerationModelId("gemini-4-hydrogen")).toBe(true);

    expect(isTextGenerationModelId("whisper-large-v3")).toBe(false);
    expect(isTextGenerationModelId("playai-tts")).toBe(false);
    expect(isTextGenerationModelId("text-embedding-3-small")).toBe(false);
    expect(isTextGenerationModelId("nomic-embed-text:latest")).toBe(false);
    expect(isTextGenerationModelId("gpt-image-1")).toBe(false);
    expect(isTextGenerationModelId("omni-moderation-latest")).toBe(false);
  });
});
