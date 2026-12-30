import { describe, it, expect } from "vitest";
import { buildAgentNodeFile } from "../nodes";
import type { CompileContext, LLMMeta, NodeMeta, ToolMeta } from "../../types";

function makeContext(overrides?: Partial<CompileContext>): CompileContext {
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
    agentLLMMap: new Map([["agentNode", "llm_1"]]),
    agentToolsMap: new Map([["agentNode", ["tool_add"]]]),
    agentMiddlewareMap: new Map(),
    agentMemoryMap: new Map(),
    routerStepIds: new Set(),
    graphId: "test_graph",
    ...overrides,
  };
}

describe("buildAgentNodeFile", () => {
  const nodeMetaMap = new Map<string, NodeMeta>([
    ["agentNode", { exportName: "agentNode", fileName: "agentNode" }],
  ]);
  const llmMetaMap = new Map<string, LLMMeta>([
    ["llm_1", { varName: "freeai", fileName: "freeai" }],
  ]);
  const toolMetaMap = new Map<string, ToolMeta>([
    ["tool_add", { varName: "add" }],
  ]);

  it("emits an inline tool-calling loop when tools are bound without an external tool_node", () => {
    const code = buildAgentNodeFile(
      {
        id: "agentNode",
        data: {
          agentId: "agentNode",
          name: "agentNode",
          systemPrompt: "Use tools.",
          label: "test"
        },
      },
      makeContext(),
      nodeMetaMap,
      llmMetaMap,
      toolMetaMap,
    );

    expect(code).toContain(`import { add } from "../tools";`);
    expect(code).toContain(`StructuredToolInterface`);
    expect(code).toContain(`new Map<string, StructuredToolInterface>`);
    expect(code).toContain(`ToolMessage`);
    expect(code).toContain(`MAX_TOOL_ITERATIONS`);
    expect(code).toContain(`matchedTool.invoke(tc.args ?? {})`);
    expect(code).toContain(`messages: loopMessages,`);
  });

  it("skips the inline tool loop when an external tool_node step exists in the graph", () => {
    const code = buildAgentNodeFile(
      {
        id: "agentNode",
        data: {
          agentId: "agentNode",
          name: "agentNode",
          systemPrompt: "Use tools.",
          label: "Sub"
        },
      },
      makeContext({
        stepNodes: [
          {
            id: "tools_step",
            data: { stepType: "tool_node", label: "Tools" },
          } as CompileContext["stepNodes"][number],
        ],
      }),
      nodeMetaMap,
      llmMetaMap,
      toolMetaMap,
    );

    expect(code).not.toContain(`MAX_TOOL_ITERATIONS`);
    expect(code).toContain(`const response = await freeai.invoke(messages);`);
    expect(code).toContain(`messages: [response],`);
  });
});
