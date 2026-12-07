import { beforeEach, describe, expect, it } from "vitest";
import {
  AiConnectionSummary,
  getActiveModelDisplay,
  isTextGenerationModelId,
  resolveActiveLlmConfig,
  useAiModelStore,
} from "../aiModelStore";

const MOCK_CONNECTIONS: AiConnectionSummary[] = [
  {
    _id: "conn_ollama_1",
    name: "Ollama (Local)",
    provider: "ollama",
    category: "local",
    baseURL: "http://localhost:11434/v1/chat/completions",
    defaultModel: "qwen3.8:27b",
    hasApiKey: false,
  },
  {
    _id: "conn_openai_1",
    name: "My OpenAI",
    provider: "openai",
    category: "cloud",
    baseURL: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-5",
    fastModel: "gpt-5-mini",
    hasApiKey: true,
    apiKeyHint: "sk-p••••1234",
  },
];

describe("aiModelStore", () => {
  beforeEach(() => {
    useAiModelStore.setState({
      activeSelection: { mode: "platform" },
      connections: [],
      platformInfo: null,
      isLoadingPlatformInfo: false,
    });
  });

  it("returns undefined llmConfig when platform default is active", () => {
    const store = useAiModelStore.getState();
    expect(store.getActiveLlmConfig()).toBeUndefined();
    expect(
      getActiveModelDisplay(store.activeSelection, store.connections, {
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

  it("resolves only connectionId and model without ever storing or passing API keys on the client", () => {
    useAiModelStore.getState().setConnections(MOCK_CONNECTIONS);
    useAiModelStore.getState().selectConnection("conn_openai_1", "gpt-5");

    const state = useAiModelStore.getState();
    const llmConfig = resolveActiveLlmConfig(
      state.activeSelection,
      state.connections,
    );

    expect(llmConfig).toEqual({
      connectionId: "conn_openai_1",
      model: "gpt-5",
    });
    expect("apiKey" in (llmConfig ?? {})).toBe(false);

    expect(
      getActiveModelDisplay(state.activeSelection, state.connections, null),
    ).toEqual({
      mode: "cloud",
      modelLabel: "gpt-5",
      providerLabel: "My OpenAI",
      hasKeyOrLocal: true,
    });

    // Unknown connectionId falls back to undefined
    state.selectConnection("conn_deleted");
    expect(useAiModelStore.getState().getActiveLlmConfig()).toBeUndefined();
  });

  it("filters out non-text models (embeddings, audio/TTS, image, moderation)", () => {
    expect(isTextGenerationModelId("gpt-5")).toBe(true);
    expect(isTextGenerationModelId("claude-sonnet-4-5")).toBe(true);
    expect(isTextGenerationModelId("qwen3.8:27b")).toBe(true);

    expect(isTextGenerationModelId("whisper-large-v3")).toBe(false);
    expect(isTextGenerationModelId("playai-tts")).toBe(false);
    expect(isTextGenerationModelId("text-embedding-3-small")).toBe(false);
    expect(isTextGenerationModelId("nomic-embed-text:latest")).toBe(false);
    expect(isTextGenerationModelId("gpt-image-1")).toBe(false);
    expect(isTextGenerationModelId("omni-moderation-latest")).toBe(false);
  });
});
