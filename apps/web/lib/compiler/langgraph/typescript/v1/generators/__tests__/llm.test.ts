import { describe, it, expect } from "vitest";
import { buildIndividualLLMFile } from "../llm";
import type { CompileContext, LLMMeta, ToolMeta } from "../../types";

function makeContext(): CompileContext {
  return {
    input: {
      graphLabel: "TestGraph",
      stateChannels: [],
      inputChannels: [],
      nodes: [],
      edges: [],
    },
    llmNodes: [],
    toolNodes: [],
    agentNodes: [],
    stepNodes: [],
    memoryNodes: [],
    middlewareNodes: [],
    hasMemory: false,
    hasTools: false,
    hasHumanInLoop: false,
    usesMessages: true,
    agentLLMMap: new Map(),
    agentToolsMap: new Map(),
    agentMiddlewareMap: new Map(),
    agentMemoryMap: new Map(),
    routerStepIds: new Set(),
    graphId: "test_graph",
  };
}

describe("buildIndividualLLMFile", () => {
  it("emits apiKey and configuration.baseURL from env with fallback for ChatOpenAI custom provider", () => {
    const code = buildIndividualLLMFile(
      {
        id: "llm_1",
        data: {
          llmId: "llm_1",
          label: "freeai",
          provider: "custom",
          model: "auto/coding:free",
          baseUrl: "https://www.freeai.com/api/v1",
          apiKeyHeader: "Bearer sk-secret-token",
        },
      },
      makeContext(),
      new Map<string, LLMMeta>([["llm_1", { varName: "freeai", fileName: "freeai" }]]),
      new Map<string, ToolMeta>(),
    );

    expect(code).toContain(`new ChatOpenAI({`);
    expect(code).toContain(
      `  apiKey: process.env.CUSTOM_LLM_API_KEY || process.env.OPENAI_API_KEY,`,
    );
    expect(code).toContain(
      `configuration: {\n    baseURL: process.env.FREEAI_BASE_URL || "https://www.freeai.com/api/v1",\n  },`,
    );
    expect(code).not.toContain("sk-secret-token");
    expect(code).not.toMatch(/^  baseURL:/m);
  });

  it("uses custom env var reference in apiKeyHeader when provided", () => {
    const code = buildIndividualLLMFile(
      {
        id: "llm_custom_ref",
        data: {
          llmId: "llm_custom_ref",
          label: "freeai",
          provider: "custom",
          model: "auto/coding:free",
          baseUrl: "https://www.freeai.com/api/v1",
          apiKeyHeader: "FREEAI_API_KEY",
        },
      },
      makeContext(),
      new Map<string, LLMMeta>([["llm_custom_ref", { varName: "freeai", fileName: "freeai" }]]),
      new Map<string, ToolMeta>(),
    );

    expect(code).toContain(
      `  apiKey: process.env.FREEAI_API_KEY || process.env.OPENAI_API_KEY,`,
    );
  });

  it("emits env-aware baseUrl for ChatOllama provider", () => {
    const code = buildIndividualLLMFile(
      {
        id: "llm_2",
        data: {
          llmId: "llm_2",
          label: "localOllama",
          provider: "ollama",
          model: "llama3",
          baseUrl: "http://localhost:11434",
        },
      },
      makeContext(),
      new Map<string, LLMMeta>([["llm_2", { varName: "localOllama", fileName: "localOllama" }]]),
      new Map<string, ToolMeta>(),
    );

    expect(code).toContain(`new ChatOllama({`);
    expect(code).toContain(
      `  baseUrl: process.env.LOCALOLLAMA_BASE_URL || process.env.OLLAMA_BASE_URL || "http://localhost:11434",`,
    );
  });
});
