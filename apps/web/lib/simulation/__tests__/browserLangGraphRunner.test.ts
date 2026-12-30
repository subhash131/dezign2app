import { describe, it, expect, vi } from "vitest";
import { executeBrowserLangGraph } from "../browserLangGraphRunner";
import type { LangGraphCanvasNode, LangGraphCanvasEdge, LangGraphStateChannel } from "@workspace/canvas";

// Mock indexedDB checkpointer
vi.mock("../indexedDBCheckpointer", () => ({
  saveBrowserCheckpoint: vi.fn().mockResolvedValue(undefined),
  getLatestBrowserCheckpoint: vi.fn().mockResolvedValue(null),
}));

describe("browserLangGraphRunner: Infinite Loop Guard", () => {
  it("flags an infinite loop when steps exceed safety limit without reaching END", async () => {
    // START -> Agent A -> AgentRef (loops back to Agent A)
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "step_a",
        type: "step",
        position: { x: 100, y: 0 },
        data: {
          label: "Step A",
          stepId: "step_a",
          stepType: "custom_code",
          customCode: { body: "return { count: (state.count || 0) + 1 };" },
        },
      },
      {
        id: "ref_a",
        type: "langgraph_node_ref",
        position: { x: 200, y: 0 },
        data: {
          label: "Step A Ref",
          refId: "step_a",
          nodeRef: "step_a",
        },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "step_a" },
      { id: "e2", source: "step_a", target: "ref_a" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
      { key: "count", type: "number", reducer: "replace", defaultValue: 0 },
    ];

    const result = await executeBrowserLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { count: 0, messages: [{ role: "user", content: "hello" }] },
      threadId: "test-infinite-loop-thread",
    });

    expect(result.error).toBeDefined();
    expect(result.error).toContain("Infinite loop detected");
    expect(result.trace.some((t) => t.status === "failed")).toBe(true);
    // Should NOT falsely report END as reached
    expect(result.visitedNodes[result.visitedNodes.length - 1]).not.toBe("END");
  });

  it("dispatches inputChannel reducerAction through state reducer on START", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "END",
        type: "end",
        position: { x: 200, y: 0 },
        data: { label: "END" },
      },
    ];
    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "END" },
    ];
    const stateChannels: LangGraphStateChannel[] = [
      { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
      {
        key: "count",
        type: "number",
        reducer: "counterReducer",
        defaultValue: 10,
        customReducerCode: `(prev, next) => { if (next?.action === "increment") return (prev || 0) + (next.value ?? 1); return next; }`,
      },
      { key: "notes", type: "string", reducer: "replace", defaultValue: "stale" },
    ];

    const result = await executeBrowserLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [
        {
          id: "inp-inc",
          key: "stepAmount",
          type: "number",
          source: "request",
          stateChannelKey: "count",
          reducerAction: "increment",
        },
        {
          id: "inp-clear",
          key: "clearNotes",
          type: "string",
          source: "request",
          stateChannelKey: "notes",
          reducerAction: "reset",
        },
      ],
      inputValues: { stepAmount: 5 },
      threadId: "test-reducer-action-thread",
    });

    expect(result.finalState.count).toBe(15);
    expect(result.finalState.notes).toBe("");
  });

  it("dereferences langgraph_llm_ref to master langgraph_llm node in browser execution", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Browser freeai response" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const nodes: LangGraphCanvasNode[] = [
        {
          id: "START",
          type: "start",
          position: { x: 0, y: 0 },
          data: { label: "START" },
        },
        {
          id: "llm_freeai",
          type: "langgraph_llm",
          position: { x: -200, y: -150 },
          data: {
            label: "freeai",
            llmId: "llm_freeai",
            provider: "custom",
            model: "auto/coding:free",
            url: "https://www.freeai.com/api/v1",
            apiKeyHeader: "freeai-browser-token",
          },
        },
        {
          id: "llm_ref_1",
          type: "langgraph_llm_ref",
          position: { x: 100, y: -100 },
          data: {
            label: "freeai (Ref)",
            refId: "llm_ref_1",
            llmRef: "llm_freeai",
          },
        },
        {
          id: "agentNode",
          type: "langgraph_node",
          position: { x: 250, y: 0 },
          data: {
            label: "agentNode",
            name: "agentNode",
            systemPrompt: "You are a precise Calculator Agent.",
            llmConfig: { enabled: true },
          },
        },
        {
          id: "END",
          type: "end",
          position: { x: 500, y: 0 },
          data: { label: "END" },
        },
      ];

      const edges: LangGraphCanvasEdge[] = [
        { id: "e_start", source: "START", target: "agentNode" },
        { id: "e_end", source: "agentNode", target: "END" },
        {
          id: "e_llm",
          source: "llm_ref_1",
          sourceHandle: "llm_out",
          target: "agentNode",
          targetHandle: "llm_in",
        },
      ];

      const stateChannels: LangGraphStateChannel[] = [
        { key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] },
      ];

      const result = await executeBrowserLangGraph({
        nodes,
        edges,
        stateChannels,
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "hi" }] },
        threadId: "test-llm-ref-browser",
        provider: "groq",
        modelName: "openai/gpt-oss-120b",
        apiKey: "groq-fallback-key",
      });

      expect(result.error).toBeUndefined();
      expect(result.latestAssistantResponse).toBe("Browser freeai response");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toBe("https://www.freeai.com/api/v1/chat/completions");
      expect(calledInit.headers).toMatchObject({
        "Content-Type": "application/json",
        Authorization: "Bearer freeai-browser-token",
      });
      const parsedBody = JSON.parse(String(calledInit.body));
      expect(parsedBody.model).toBe("auto/coding:free");

      const agentTrace = result.trace.find((t) => t.nodeId === "agentNode");
      expect(agentTrace?.output).toMatchObject({
        llmRequest: {
          provider: "custom",
          model: "auto/coding:free",
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("executes connected tools in browser runner and marks used vs unused tools", async () => {
    let callCount = 0;
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      callCount++;
      const body = JSON.parse(String(init?.body || "{}"));
      if (callCount === 1) {
        expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual([
          "add",
          "multiply",
        ]);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "",
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: { name: "add", arguments: '{"a":4,"b":5}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      const toolMsg = body.messages.find((m: { role: string }) => m.role === "tool");
      expect(toolMsg?.content).toBe("9");
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "9" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const nodes: LangGraphCanvasNode[] = [
        { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
        {
          id: "llm_1",
          type: "langgraph_llm",
          position: { x: 0, y: -150 },
          data: {
            label: "freeai",
            llmId: "llm_1",
            provider: "custom",
            model: "auto/coding:free",
            url: "https://www.freeai.com/api/v1",
            apiKeyHeader: "token",
          },
        },
        {
          id: "tool_add",
          type: "langgraph_tool",
          position: { x: -200, y: 100 },
          data: {
            label: "add",
            toolId: "tool_add",
            name: "add",
            description: "Add numbers",
            source: "inline",
            functionBody: "return Number(input.a) + Number(input.b);",
          },
        },
        {
          id: "tool_mul",
          type: "langgraph_tool",
          position: { x: -100, y: 100 },
          data: {
            label: "multiply",
            toolId: "tool_mul",
            name: "multiply",
            description: "Multiply numbers",
            source: "inline",
            functionBody: "return Number(input.a) * Number(input.b);",
          },
        },
        {
          id: "tool_ref_1",
          type: "langgraph_tool_ref",
          position: { x: 100, y: 100 },
          data: {
            label: "tool_ref_1",
            refId: "tool_ref_1",
            toolRefs: ["tool_add", "tool_mul"],
          },
        },
        {
          id: "agentNode",
          type: "langgraph_node",
          position: { x: 250, y: 0 },
          data: {
            label: "agentNode",
            name: "agentNode",
            systemPrompt: "Always use tools.",
            llmConfig: { enabled: true },
          },
        },
        { id: "END", type: "end", position: { x: 500, y: 0 }, data: { label: "END" } },
      ];

      const edges: LangGraphCanvasEdge[] = [
        { id: "e_start", source: "START", target: "agentNode" },
        { id: "e_end", source: "agentNode", target: "END" },
        { id: "e_llm", source: "llm_1", sourceHandle: "llm_out", target: "agentNode", targetHandle: "llm_in" },
        { id: "e_tools", source: "tool_ref_1", sourceHandle: "tool_out", target: "agentNode", targetHandle: "tools_in" },
      ];

      const result = await executeBrowserLangGraph({
        nodes,
        edges,
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] }],
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "add 4 and 5" }] },
        threadId: "test-tools-browser",
      });

      expect(result.error).toBeUndefined();
      expect(result.latestAssistantResponse).toBe("9");

      const agentTrace = result.trace.find((t) => t.nodeId === "agentNode");
      const out = agentTrace?.output as Record<string, unknown>;
      expect(out.tools).toEqual([
        { id: "tool_add", name: "add", source: "inline", used: true, callCount: 1 },
        { id: "tool_mul", name: "multiply", source: "inline", used: false, callCount: 0 },
      ]);
      expect(out.toolCalls).toEqual([
        expect.objectContaining({
          id: "call_1",
          toolId: "tool_add",
          name: "add",
          args: { a: 4, b: 5 },
          result: 9,
          status: "success",
        }),
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
