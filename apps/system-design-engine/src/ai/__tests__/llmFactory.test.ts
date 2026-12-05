import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatOpenAICompletions } from "@langchain/openai";
import {
  createChatModel,
  createTieredModels,
  getConfiguredModelInfo,
  resolveLlmConfig,
} from "../llmFactory";

const ENV_KEYS = [
  "LLM_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "LLM_FAST_MODEL",
  "LLM_PROVIDER",
  "LLM_STREAM_USAGE",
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
    const builder = models.builder as ChatOpenAICompletions;

    expect(router).toBeInstanceOf(ChatOpenAICompletions);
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
});
