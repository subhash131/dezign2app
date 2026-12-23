import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatOpenAICompletions } from "@langchain/openai";
import {
  createChatModel,
  createTieredModels,
  DEFAULT_MAX_OUTPUT_TOKENS,
  discoverModelsFromEndpoint,
  getConfiguredModelInfo,
  resolveDefaultMaxTokens,
  resolveLlmConfig,
  resolveModelMaxOutputTokens,
  resolveThinkingRequestOptions,
} from "../llmFactory";

const ENV_KEYS = [
  "LLM_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "LLM_FAST_MODEL",
  "LLM_PROVIDER",
  "LLM_STREAM_USAGE",
  "LLM_THINKING_ENABLED",
  "LLM_MAX_TOKENS",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_API_BASE",
  "OPENAI_MODEL",
  "OPENAI_LLM_MODEL",
  "OPENAI_FAST_LLM_MODEL",
  "GROQ_API_KEY",
  "GROQ_LLM_MODEL",
  "GROQ_FAST_LLM_MODEL",
] as const;

describe("llmFactory (generic OpenAI-compatible configuration)", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it("works with any OpenAI-compatible URL and model via LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL", () => {
    process.env.LLM_BASE_URL = "https://openrouter.ai/api/v1/";
    process.env.LLM_API_KEY = "or-key-1";
    process.env.LLM_MODEL = "anthropic/claude-3.5-sonnet";
    process.env.LLM_FAST_MODEL = "google/gemini-2.5-flash";

    const info = getConfiguredModelInfo();
    expect(info).toEqual({
      provider: "openrouter",
      model: "anthropic/claude-3.5-sonnet",
      baseURL: "https://openrouter.ai/api/v1",
    });

    const models = createTieredModels();
    const router = models.router as ChatOpenAICompletions;
    const verifier = models.verifier as ChatOpenAICompletions;
    const builder = models.builder as ChatOpenAICompletions;

    expect(router).toBeInstanceOf(ChatOpenAICompletions);
    expect(router.streaming).toBe(false);
    expect(verifier.streaming).toBe(false);
    expect(builder.streaming).toBe(true);
    expect(router.model).toBe("google/gemini-2.5-flash");
    expect(router.clientConfig.baseURL).toBe("https://openrouter.ai/api/v1");
    expect(builder.model).toBe("anthropic/claude-3.5-sonnet");
    expect(builder.clientConfig.baseURL).toBe("https://openrouter.ai/api/v1");
  });

  it("supports local OpenAI-compatible URLs (e.g. Ollama) without requiring an API key", () => {
    process.env.LLM_BASE_URL = "http://localhost:11434/v1";
    process.env.LLM_MODEL = "qwen2.5-coder:14b";

    const config = resolveLlmConfig();
    expect(config.provider).toBe("ollama");
    expect(config.baseURL).toBe("http://localhost:11434/v1");
    expect(config.model).toBe("qwen2.5-coder:14b");
    expect(config.apiKeys).toEqual(["not-needed"]);

    const model = createChatModel() as ChatOpenAICompletions;
    expect(model.model).toBe("qwen2.5-coder:14b");
    expect(model.clientConfig.baseURL).toBe("http://localhost:11434/v1");
  });

  it("respects LLM_PROVIDER override and rotates comma-separated LLM_API_KEY values", () => {
    process.env.LLM_BASE_URL = "https://my-gateway.internal/v1";
    process.env.LLM_API_KEY = "key-a, key-b";
    process.env.LLM_MODEL = "custom-model";
    process.env.LLM_PROVIDER = "litellm";

    expect(getConfiguredModelInfo().provider).toBe("litellm");

    const first = createChatModel() as ChatOpenAICompletions;
    const second = createChatModel() as ChatOpenAICompletions;
    expect(first.apiKey).not.toBe(second.apiKey);
    expect(new Set([first.apiKey, second.apiKey])).toEqual(new Set(["key-a", "key-b"]));
  });

  it("keeps legacy GROQ_API_KEY and GROQ_LLM_MODEL working via Groq OpenAI-compatible URL", () => {
    process.env.GROQ_API_KEY = "gsk_test_123";
    process.env.GROQ_LLM_MODEL = "llama-3.3-70b-versatile";

    const info = getConfiguredModelInfo();
    expect(info).toEqual({
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      baseURL: "https://api.groq.com/openai/v1",
    });

    const model = createChatModel() as ChatOpenAICompletions;
    expect(model.model).toBe("llama-3.3-70b-versatile");
    expect(model.clientConfig.baseURL).toBe("https://api.groq.com/openai/v1");
  });

  it("throws a clear error when neither an API key nor LLM_BASE_URL is configured", () => {
    expect(() => createChatModel()).toThrow(/No AI API key found/i);
  });

  it("supports per-request local Ollama overrides without leaking platform server keys", () => {
    process.env.GROQ_API_KEY = "gsk_server_secret";
    process.env.GROQ_LLM_MODEL = "openai/gpt-oss-20b";

    const models = createTieredModels({
      provider: "ollama",
      baseURL: "http://localhost:11434/v1",
      model: "qwen2.5-coder:14b",
    });

    const router = models.router as ChatOpenAICompletions;
    const builder = models.builder as ChatOpenAICompletions;

    expect(router.model).toBe("qwen2.5-coder:14b");
    expect(builder.model).toBe("qwen2.5-coder:14b");
    expect(builder.clientConfig.baseURL).toBe("http://localhost:11434/v1");
    expect(builder.apiKey).toBe("not-needed");
  });

  it("supports per-request BYOK cloud overrides and never leaks platform keys when user key is missing", () => {
    process.env.GROQ_API_KEY = "gsk_server_secret";
    process.env.GROQ_LLM_MODEL = "openai/gpt-oss-20b";

    expect(() =>
      createTieredModels({
        provider: "openai",
        baseURL: "https://api.openai.com/v1",
        model: "gpt-4o",
      }),
    ).toThrow(/API key is required for openai/i);

    const models = createTieredModels({
      provider: "openai",
      baseURL: "https://api.openai.com/v1",
      model: "gpt-4.1",
      fastModel: "gpt-4.1-mini",
      apiKey: "sk-user-key-123",
    });

    const router = models.router as ChatOpenAICompletions;
    const builder = models.builder as ChatOpenAICompletions;

    expect(router.model).toBe("gpt-4.1-mini");
    expect(builder.model).toBe("gpt-4.1");
    expect(builder.apiKey).toBe("sk-user-key-123");
    expect(builder.clientConfig.baseURL).toBe("https://api.openai.com/v1");
  });

  it("disables streamUsage by default for Anthropic OpenAI-compatible endpoints", () => {
    const config = resolveLlmConfig(
      { GROQ_API_KEY: "gsk_server" },
      {
        provider: "anthropic",
        baseURL: "https://api.anthropic.com/v1",
        model: "claude-sonnet-4-20250514",
        apiKey: "sk-ant-user",
      },
    );

    expect(config.provider).toBe("anthropic");
    expect(config.streamUsage).toBe(false);
    expect(config.apiKeys).toEqual(["sk-ant-user"]);
  });

  it("discovers local Ollama models via /api/tags", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [{ name: "qwen2.5-coder:14b" }, { name: "llama3.3:70b" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const result = await discoverModelsFromEndpoint({
        provider: "ollama",
        baseURL: "http://localhost:11434/v1",
      });

      expect(result.ok).toBe(true);
      expect(result.provider).toBe("ollama");
      expect(result.models.map((m) => m.id)).toEqual([
        "llama3.3:70b",
        "qwen2.5-coder:14b",
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("normalizes full endpoint URLs (e.g. /chat/completions, /messages, /api/chat) for both model calls and discovery", async () => {
    const models = createTieredModels({
      provider: "openai",
      baseURL: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-20b",
      apiKey: "gsk_user_test",
    });

    const builder = models.builder as ChatOpenAICompletions;
    expect(builder.clientConfig.baseURL).toBe("https://api.groq.com/openai/v1");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [{ id: "openai/gpt-oss-20b" }, { id: "llama-3.3-70b-versatile" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const result = await discoverModelsFromEndpoint({
        provider: "openai",
        baseURL: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: "gsk_user_test",
      });

      expect(result.ok).toBe(true);
      expect(result.baseURL).toBe("https://api.groq.com/openai/v1");
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.groq.com/openai/v1/models",
        expect.objectContaining({ method: "GET" }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("filters discovered models to text-generation models only", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: "gpt-6.2-sol" },
            { id: "claude-sonnet-5-5" },
            { id: "whisper-large-v3" },
            { id: "playai-tts" },
            { id: "text-embedding-3-large", object: "embedding" },
            { id: "dall-e-3" },
            { id: "gpt-image-1" },
            { id: "omni-moderation-latest" },
            { id: "meta-llama/llama-prompt-guard-2-86m" },
            { id: "flux-image-gen", architecture: { output_modalities: ["image"] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    try {
      const result = await discoverModelsFromEndpoint({
        provider: "openai",
        baseURL: "https://api.openai.com/v1/chat/completions",
        apiKey: "sk-user-test",
      });

      expect(result.ok).toBe(true);
      expect(result.models.map((m) => m.id)).toEqual([
        "claude-sonnet-5-5",
        "gpt-6.2-sol",
      ]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("maps thinkingEnabled=false cleanly per provider without breaking non-reasoning models", () => {
    expect(resolveThinkingRequestOptions("ollama", "qwen3:8b", true)).toEqual({});
    expect(resolveThinkingRequestOptions("ollama", "qwen3:8b", false)).toEqual({
      modelKwargs: { reasoning_effort: "none" },
    });
    expect(resolveThinkingRequestOptions("ollama", "qwen3.5:4b", false)).toEqual({
      modelKwargs: { reasoning_effort: "none" },
    });
    expect(resolveThinkingRequestOptions("ollama", "gpt-oss:20b", false)).toEqual({
      modelKwargs: { reasoning_effort: "low" },
    });
    expect(
      resolveThinkingRequestOptions("openrouter", "deepseek/deepseek-r1", false),
    ).toEqual({
      modelKwargs: { reasoning: { enabled: false } },
    });
    expect(resolveThinkingRequestOptions("groq", "qwen/qwen3-32b", false)).toEqual({
      modelKwargs: { reasoning_effort: "none" },
    });
    expect(
      resolveThinkingRequestOptions("groq", "openai/gpt-oss-20b", false),
    ).toEqual({
      modelKwargs: { reasoning_effort: "low" },
    });
    expect(resolveThinkingRequestOptions("openai", "gpt-4o-mini", false)).toEqual(
      {},
    );

    const ollamaModel = createChatModel({
      llmOverride: {
        provider: "ollama",
        baseURL: "http://localhost:11434/v1",
        model: "qwen3.5:4b",
      },
    }) as ChatOpenAICompletions;
    expect(ollamaModel.modelKwargs).toEqual({ reasoning_effort: "none" });

    const ollamaWithThinking = createChatModel({
      llmOverride: {
        provider: "ollama",
        baseURL: "http://localhost:11434/v1",
        model: "qwen3.5:4b",
        thinkingEnabled: true,
      },
    }) as ChatOpenAICompletions;
    expect(ollamaWithThinking.modelKwargs).toEqual({});

    const tieredWithThinking = createTieredModels({
      provider: "ollama",
      baseURL: "http://localhost:11434/v1",
      model: "qwen3.5:4b",
      thinkingEnabled: true,
    });
    expect((tieredWithThinking.router as ChatOpenAICompletions).modelKwargs).toEqual({
      reasoning_effort: "none",
    });
    expect((tieredWithThinking.builder as ChatOpenAICompletions).modelKwargs).toEqual({});
  });

  it("serializes reasoning_effort=none on the wire for Ollama Chat Completions", async () => {
    let capturedBody: Record<string, unknown> | undefined;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      if (typeof init?.body === "string") {
        capturedBody = JSON.parse(init.body) as Record<string, unknown>;
      }
      return new Response(
        JSON.stringify({
          id: "chatcmpl-test",
          object: "chat.completion",
          created: 1,
          model: "qwen3.5:4b",
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: "hi" },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    try {
      const model = createChatModel({
        streaming: false,
        llmOverride: {
          provider: "ollama",
          baseURL: "http://localhost:11434/v1",
          model: "qwen3.5:4b",
          thinkingEnabled: false,
        },
      });
      await model.invoke("who are you");

      expect(capturedBody?.model).toBe("qwen3.5:4b");
      expect(capturedBody?.reasoning_effort).toBe("none");
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reuses DEFAULT_MAX_OUTPUT_TOKENS across roles while clamping capped models", () => {
    expect(DEFAULT_MAX_OUTPUT_TOKENS).toBe(100_000);
    expect(resolveModelMaxOutputTokens("openai", "o3")).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveModelMaxOutputTokens("openai", "gpt-5")).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(resolveModelMaxOutputTokens("openai", "gpt-4o")).toBe(16_384);
    expect(resolveModelMaxOutputTokens("anthropic", "claude-sonnet-4-20250514")).toBe(64_000);
    expect(resolveModelMaxOutputTokens("anthropic", "claude-3-5-sonnet-20241022")).toBe(8_192);
    expect(resolveModelMaxOutputTokens("google", "gemini-2.5-pro")).toBe(65_536);
    expect(resolveModelMaxOutputTokens("groq", "qwen/qwen3-32b")).toBe(40_960);

    const o3Models = createTieredModels({
      provider: "openai",
      model: "o3",
      fastModel: "o3",
      apiKey: "sk-test",
      thinkingEnabled: true,
    });
    expect((o3Models.router as ChatOpenAICompletions).maxTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect((o3Models.chat as ChatOpenAICompletions).maxTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect((o3Models.verifier as ChatOpenAICompletions).maxTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect((o3Models.planner as ChatOpenAICompletions).maxTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect((o3Models.builder as ChatOpenAICompletions).maxTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);

    const gpt4oModels = createTieredModels({
      provider: "openai",
      model: "gpt-4o",
      fastModel: "gpt-4o-mini",
      apiKey: "sk-test",
      thinkingEnabled: true,
    });
    expect((gpt4oModels.router as ChatOpenAICompletions).maxTokens).toBe(16_384);
    expect((gpt4oModels.builder as ChatOpenAICompletions).maxTokens).toBe(16_384);

    process.env.LLM_MAX_TOKENS = "50000";
    expect(
      resolveDefaultMaxTokens("builder", {
        provider: "openrouter",
        modelName: "deepseek/deepseek-r1",
        thinkingEnabled: true,
      }),
    ).toBe(50_000);
  });
});
