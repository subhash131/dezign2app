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
  it("emits configuration.baseURL for ChatOpenAI custom provider", () => {
    const code = buildIndividualLLMFile(
      {
        id: "llm_1",
        data: {
          llmId: "llm_1",
          label: "freeai",
          provider: "custom",
          model: "auto/coding:free",
          baseUrl: "https://www.freeai.com/api/v1",
        },
      },
      makeContext(),
      new Map<string, LLMMeta>([["llm_1", { varName: "freeai", fileName: "freeai" }]]),
      new Map<string, ToolMeta>(),
    );

    expect(code).toContain(`new ChatOpenAI({`);
    expect(code).toContain(`configuration: {\n    baseURL: "https://www.freeai.com/api/v1",\n  },`);
    expect(code).not.toMatch(/^  baseURL:/m);
  });

  it("emits baseUrl for ChatOllama provider", () => {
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
    expect(code).toContain(`  baseUrl: "http://localhost:11434",`);
  });
});
