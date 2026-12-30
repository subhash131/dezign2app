import { describe, expect, it } from "vitest";
import {
  getDefaultNodeEnvVars,
  getLangGraphLlmBaseUrlEnvKey,
  getLangGraphLlmProviderEnvKey,
  resolveLangGraphEnvVarEntries,
  resolveLangGraphEnvVarValue,
} from "../constants/envVars";

describe("LangGraph env var resolution helpers", () => {
  it("resolves provider env keys consistently including custom provider", () => {
    expect(getLangGraphLlmProviderEnvKey("groq")).toBe("GROQ_API_KEY");
    expect(getLangGraphLlmProviderEnvKey("openai")).toBe("OPENAI_API_KEY");
    expect(getLangGraphLlmProviderEnvKey("anthropic")).toBe("ANTHROPIC_API_KEY");
    expect(getLangGraphLlmProviderEnvKey("google")).toBe("GEMINI_API_KEY");
    expect(getLangGraphLlmProviderEnvKey("ollama")).toBe("OLLAMA_BASE_URL");
    expect(getLangGraphLlmProviderEnvKey("custom")).toBe("CUSTOM_LLM_API_KEY");
  });

  it("extracts keys and values from custom LangGraphCanvasLLMNode config", () => {
    const lgData = {
      customLlmNodes: [
        {
          id: "llm-freeai",
          label: "freeai",
          provider: "custom",
          model: "auto/coding:free",
          baseUrl: "https://www.freeai.com/api/v1",
          apiKeyHeader: "Bearer sk-freeai-secret-123",
        },
      ],
    };

    expect(getLangGraphLlmBaseUrlEnvKey(lgData.customLlmNodes[0]!)).toBe(
      "FREEAI_BASE_URL",
    );

    const entries = resolveLangGraphEnvVarEntries(lgData);
    expect(entries).toEqual([
      expect.objectContaining({
        name: "CUSTOM_LLM_API_KEY",
        value: "sk-freeai-secret-123",
      }),
      expect.objectContaining({
        name: "FREEAI_BASE_URL",
        value: "https://www.freeai.com/api/v1",
      }),
    ]);

    expect(resolveLangGraphEnvVarValue(lgData, "CUSTOM_LLM_API_KEY")).toBe(
      "sk-freeai-secret-123",
    );
    expect(resolveLangGraphEnvVarValue(lgData, "FREEAI_BASE_URL")).toBe(
      "https://www.freeai.com/api/v1",
    );
  });

  it("keeps distinct base URLs for multiple custom LLM nodes", () => {
    const lgData = {
      customLlmNodes: [
        {
          id: "llm-1",
          label: "freeai",
          provider: "custom",
          baseUrl: "https://www.freeai.com/api/v1",
          apiKeyHeader: "sk-first",
        },
        {
          id: "llm-2",
          label: "Local AI",
          provider: "custom",
          url: "http://127.0.0.1:11434/v1",
          apiKeyHeader: "LOCAL_AI_API_KEY",
          apiKey: "sk-second",
        },
      ],
    };

    expect(resolveLangGraphEnvVarValue(lgData, "FREEAI_BASE_URL")).toBe(
      "https://www.freeai.com/api/v1",
    );
    expect(resolveLangGraphEnvVarValue(lgData, "LOCAL_AI_BASE_URL")).toBe(
      "http://127.0.0.1:11434/v1",
    );
    expect(resolveLangGraphEnvVarValue(lgData, "CUSTOM_LLM_API_KEY")).toBe(
      "sk-first",
    );
    expect(resolveLangGraphEnvVarValue(lgData, "LOCAL_AI_API_KEY")).toBe(
      "sk-second",
    );

    const defaults = getDefaultNodeEnvVars("langgraph", lgData);
    expect(defaults.map((d) => d.name)).toEqual([
      "CUSTOM_LLM_API_KEY",
      "FREEAI_BASE_URL",
      "LOCAL_AI_API_KEY",
      "LOCAL_AI_BASE_URL",
    ]);
  });
});
