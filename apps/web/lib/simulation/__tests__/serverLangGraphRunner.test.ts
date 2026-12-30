import { describe, it, expect, vi } from "vitest";
import { executeServerLangGraph, clearServerThread } from "../serverLangGraphRunner";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  LangGraphStateChannel,
  StepNodeData,
} from "@workspace/canvas";

describe("executeServerLangGraph: Official @langchain/langgraph StateGraph Execution", () => {
  it("compiles and executes a custom code step and updates StateGraph state", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "step_calc",
        type: "step",
        position: { x: 200, y: 0 },
        data: {
          label: "Calculator Step",
          stepId: "step_calc",
          stepType: "custom_code",
          customCode: {
            body: "return { count: (state.count || 0) + 10, processed: true };",
          },
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 400, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      {
        id: "e1",
        source: "START",
        target: "step_calc",
      },
      {
        id: "e2",
        source: "step_calc",
        target: "END",
      },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "count", type: "number", reducer: "replace", defaultValue: 0 },
      { key: "processed", type: "boolean", reducer: "replace", defaultValue: false },
    ];

    const result = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { count: 5 },
      threadId: "test-thread-calc",
    });

    expect(result.error).toBeUndefined();
    expect(result.visitedNodes).toEqual(["START", "step_calc", "END"]);
    expect(result.finalState.count).toBe(15);
    expect(result.finalState.processed).toBe(true);
    expect(result.trace.length).toBeGreaterThanOrEqual(3);
  });

  it("handles multi-turn conversation memory with official StateGraph MemorySaver", async () => {
    const threadId = `test-thread-mem-${Date.now()}`;
    clearServerThread(threadId);

    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "step_append",
        type: "step",
        position: { x: 200, y: 0 },
        data: {
          label: "Log Appender",
          stepId: "step_append",
          stepType: "custom_code",
          customCode: {
            body: "return { logs: ['entry_' + (state.stepCount || 0)], stepCount: (state.stepCount || 0) + 1 };",
          },
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 400, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "step_append" },
      { id: "e2", source: "step_append", target: "END" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "logs", type: "array", reducer: "append", defaultValue: [] },
      { key: "stepCount", type: "number", reducer: "replace", defaultValue: 0 },
    ];

    const memoryConfig = { enabled: true, checkpointer: "memory" as const };

    // Turn 1
    const res1 = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: {},
      threadId,
      memoryConfig,
    });

    expect(res1.error).toBeUndefined();
    expect(res1.finalState.stepCount).toBe(1);
    expect(res1.finalState.logs).toEqual(["entry_0"]);

    // Turn 2 in the same thread: Checkpointer must preserve and accumulate previous state!
    const res2 = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: {},
      threadId,
      memoryConfig,
    });

    expect(res2.error).toBeUndefined();
    expect(res2.finalState.stepCount).toBe(2);
    expect(res2.finalState.logs).toEqual(["entry_0", "entry_1"]);

    clearServerThread(threadId);
  });

  it("compiles and executes graphs containing an AgentRef loop node (e.g. Router -> AgentRef -> Master Agent)", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "agent_node",
        type: "step",
        position: { x: 150, y: 0 },
        data: {
          label: "Agent Node",
          stepId: "agent_node",
          stepType: "custom_code",
          customCode: {
            body: "return { count: (state.count || 0) + 1 };",
          },
        },
      },
      {
        id: "router_node",
        type: "step",
        position: { x: 300, y: 0 },
        data: {
          label: "Conditional Router",
          stepId: "router_node",
          stepType: "router",
          routerConfig: {
            branches: [
              { id: "branch_agent", label: "Loop to Agent", field: "count", operator: "eq", value: "1" },
              { id: "branch_end", label: "Exit to END", field: "count", operator: "gte", value: "2" },
            ],
          },
        },
      },
      {
        id: "agent_ref_1",
        type: "langgraph_agent_ref",
        position: { x: 450, y: 100 },
        data: {
          label: "Agent Node Ref",
          refId: "agent_node",
          agentRef: "agent_node",
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 600, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "agent_node" },
      { id: "e2", source: "agent_node", target: "router_node" },
      { id: "e3", source: "router_node", target: "agent_ref_1", sourceHandle: "branch_agent" },
      { id: "e4", source: "router_node", target: "END", sourceHandle: "branch_end" },
      // Reference edge between master node and ref node (present on real canvas)
      { id: "edge-agent-ref-link-agent_node-agent_ref_1", source: "agent_node", target: "agent_ref_1", type: "langgraph-reference" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "count", type: "number", reducer: "replace", defaultValue: 0 },
    ];

    const result = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { count: 0 },
      threadId: "test-thread-agent-ref",
    });

    expect(result.error).toBeUndefined();
    expect(result.finalState.count).toBe(2);
    expect(result.visitedNodes).toContain("agent_ref_1");
    expect(result.visitedNodes[result.visitedNodes.length - 1]).toBe("END");
  });

  it("executes an AgentNode (langgraph_node) with llmConfig.enabled = false as a state mutator without requiring prompt messages", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "node_counter",
        type: "langgraph_node",
        position: { x: 200, y: 0 },
        data: {
          label: "Counter Node",
          name: "Node",
          llmConfig: {
            enabled: false,
          },
          stateUpdates: [
            {
              channelKey: "count",
              source: "expression",
              value: "state.count + 1",
            },
          ],
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 400, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "node_counter" },
      { id: "e2", source: "node_counter", target: "END" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "count", type: "number", reducer: "replace", defaultValue: 0 },
    ];

    const result = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { count: 10 },
      threadId: "test-thread-agent-no-llm",
    });

    expect(result.error).toBeUndefined();
    expect(result.visitedNodes).toEqual(["START", "node_counter", "END"]);
    expect(result.finalState.count).toBe(11);
  });

  it("executes a reusable TransformerNode connected to a StepNode via edge", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "step_transform",
        type: "step",
        position: { x: 200, y: 0 },
        data: {
          label: "Data Transformer Step",
          stepId: "step_transform",
          stepType: "transformer",
          stateUpdates: [
            {
              channelKey: "summary",
              value: "summary",
            },
          ],
        },
      },
      {
        id: "transformer_calc",
        type: "transformer",
        position: { x: 200, y: 200 },
        data: {
          label: "ScoreSummarizer",
          functionName: "scoreSummarizer",
          scope: "global",
          inputSchema: [
            { id: "p1", name: "score", type: "number", required: true },
          ],
          code: `
            return {
              summary: "Score is " + (inputs.score || state.score) + " points",
              passed: (inputs.score || state.score) >= 50,
            };
          `,
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 400, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "step_transform" },
      { id: "e2", source: "step_transform", target: "END" },
      {
        id: "e-tr",
        source: "transformer_calc",
        target: "step_transform",
        sourceHandle: "transformer-out",
        targetHandle: "transformer_in",
      },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "score", type: "number", reducer: "replace", defaultValue: 0 },
      { key: "summary", type: "string", reducer: "replace", defaultValue: "" },
      { key: "passed", type: "boolean", reducer: "replace", defaultValue: false },
    ];

    const result = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { score: 75 },
      threadId: "test-thread-reusable-transformer",
    });

    expect(result.error).toBeUndefined();
    expect(result.visitedNodes).toEqual(["START", "step_transform", "END"]);
    expect(result.finalState.summary).toBe("Score is 75 points");
    expect(result.finalState.passed).toBe(true);
  });

  it("maps output of above steps to below steps using inputBindings in pipelineSteps (similar to PipelineStepEditor)", async () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "START",
        type: "start",
        position: { x: 0, y: 0 },
        data: { label: "START" },
      },
      {
        id: "step_multi",
        type: "step",
        position: { x: 200, y: 0 },
        data: {
          label: "Multi Step Pipeline",
          stepId: "step_multi",
          stepType: "transformer",
          pipelineSteps: [
            // Above step 0: extracts & prepares user payload
            {
              id: "step_extract",
              name: "Extract User",
              type: "transform",
              outputVariable: "extractedUser",
              customCode: `
                return {
                  userId: "usr_99",
                  score: (state.rawScore || 0) * 2,
                  tier: "VIP",
                };
              `,
            },
            // Below step 1: maps output of above step 0 (extractedUser.score and extractedUser.tier)
            {
              id: "step_enrich",
              name: "Enrich & Format",
              type: "transform",
              outputVariable: "enrichedResult",
              inputBindings: [
                {
                  argName: "userScore",
                  source: {
                    kind: "step_output",
                    stepId: "extractedUser",
                    field: "score",
                  },
                },
                {
                  argName: "userTier",
                  source: {
                    kind: "step_output",
                    stepId: "step_extract",
                    field: "tier",
                  },
                },
                {
                  argName: "envPrefix",
                  source: {
                    kind: "inline",
                    value: "STATUS",
                  },
                },
              ],
              customCode: `
                // Inputs destructured into local scope: userScore, userTier, envPrefix
                return {
                  badge: envPrefix + ": " + userTier + " with score " + userScore,
                  eligible: userScore >= 100,
                };
              `,
            },
          ],
          stateUpdates: [
            {
              channelKey: "summary",
              value: "enrichedResult.badge",
            },
          ],
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 400, y: 0 },
        data: { label: "END" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e1", source: "START", target: "step_multi" },
      { id: "e2", source: "step_multi", target: "END" },
    ];

    const stateChannels: LangGraphStateChannel[] = [
      { key: "rawScore", type: "number", reducer: "replace", defaultValue: 0 },
      { key: "summary", type: "string", reducer: "replace", defaultValue: "" },
      { key: "eligible", type: "boolean", reducer: "replace", defaultValue: false },
    ];

    const result = await executeServerLangGraph({
      nodes,
      edges,
      stateChannels,
      inputChannels: [],
      inputValues: { rawScore: 60 },
      threadId: "test-thread-pipeline-steps-mapping",
    });

    expect(result.error).toBeUndefined();
    expect(result.visitedNodes).toEqual(["START", "step_multi", "END"]);
    expect(result.finalState.summary).toBe("STATUS: VIP with score 120");
    expect(result.finalState.eligible).toBe(true);
  });

  it("dereferences langgraph_llm_ref to master langgraph_llm node instead of falling back to groq", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Result from freeai" } }],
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
            baseUrl: "https://www.freeai.com/api/v1",
            apiKeyHeader: "Bearer freeai-secret-token",
            headersJson: JSON.stringify({
              "Content-Type": "application/json",
              Authorization: "Bearer YOUR_API_KEY",
              "X-FreeAI-Client": "dezign2app",
            }),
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

      const result = await executeServerLangGraph({
        nodes,
        edges,
        stateChannels,
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "hi" }] },
        threadId: "test-llm-ref-server",
        provider: "groq",
        modelName: "openai/gpt-oss-120b",
        apiKey: "groq-fallback-key",
      });

      expect(result.error).toBeUndefined();
      expect(result.latestAssistantResponse).toBe("Result from freeai");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toBe("https://www.freeai.com/api/v1/chat/completions");
      expect(calledInit.headers).toMatchObject({
        "Content-Type": "application/json",
        Authorization: "Bearer freeai-secret-token",
        "X-FreeAI-Client": "dezign2app",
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

  it("binds connected tools (via langgraph_tool_ref), executes tool_calls, and marks used vs unused tools", async () => {
    let callCount = 0;
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      callCount++;
      const body = JSON.parse(String(init?.body || "{}"));
      if (callCount === 1) {
        expect(Array.isArray(body.tools)).toBe(true);
        expect(body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual([
          "add",
          "subtract",
          "my_tool",
        ]);
        const sse = [
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_add_1",
                      type: "function",
                      function: { name: "add", arguments: '{"a":1,' },
                    },
                  ],
                },
              },
            ],
          })}\n\n`,
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      function: { arguments: '"b":2}' },
                    },
                  ],
                },
              },
            ],
          })}\n\n`,
          "data: [DONE]\n\n",
        ].join("");
        return new Response(sse, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }

      const toolMsg = body.messages.find((m: { role: string }) => m.role === "tool");
      expect(toolMsg).toBeDefined();
      expect(toolMsg.content).toBe("3");

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "The result of 1 + 2 is 3." } }],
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
            description: "Add two numbers",
            source: "inline",
            inputFields: [
              { id: "p1", name: "a", type: "number", required: true },
              { id: "p2", name: "b", type: "number", required: true },
            ],
            functionBody: "return Number(input.a) + Number(input.b);",
          },
        },
        {
          id: "tool_sub",
          type: "langgraph_tool",
          position: { x: -100, y: 100 },
          data: {
            label: "subtract",
            toolId: "tool_sub",
            name: "subtract",
            description: "Subtract two numbers",
            source: "inline",
            functionBody: "return Number(input.a) - Number(input.b);",
          },
        },
        {
          id: "tool_my",
          type: "langgraph_tool",
          position: { x: 0, y: 100 },
          data: {
            label: "my_tool",
            toolId: "tool_my",
            name: "my_tool",
            description: "Custom tool",
            source: "inline",
            functionBody: "return 'ok';",
          },
        },
        {
          id: "tool_ref_agentNode",
          type: "langgraph_tool_ref",
          position: { x: 100, y: 100 },
          data: {
            label: "tool_ref_agentNode",
            refId: "tool_ref_agentNode",
            toolRefs: ["tool_add", "tool_sub", "tool_my"],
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
        { id: "e_tools", source: "tool_ref_agentNode", sourceHandle: "tool_out", target: "agentNode", targetHandle: "tools_in" },
      ];

      const result = await executeServerLangGraph({
        nodes,
        edges,
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] }],
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "add 1 and 2" }] },
        threadId: "test-tools-server",
      });

      expect(result.error).toBeUndefined();
      expect(result.latestAssistantResponse).toBe("The result of 1 + 2 is 3.");
      expect(fetchMock).toHaveBeenCalledTimes(2);

      const agentTrace = result.trace.find((t) => t.nodeId === "agentNode");
      const out = agentTrace?.output as Record<string, unknown>;
      expect(out.toolCalls).toEqual([
        expect.objectContaining({
          id: "call_add_1",
          toolId: "tool_add",
          name: "add",
          args: { a: 1, b: 2 },
          result: 3,
          status: "success",
        }),
      ]);
      expect(out.tools).toEqual([
        { id: "tool_add", name: "add", source: "inline", used: true, callCount: 1 },
        { id: "tool_sub", name: "subtract", source: "inline", used: false, callCount: 0 },
        { id: "tool_my", name: "my_tool", source: "inline", used: false, callCount: 0 },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("emits real-time node_start, llm_delta, node_complete, and result stream events when stream is enabled, and skips llm_delta when stream is false", async () => {
    const nodes: LangGraphCanvasNode[] = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      {
        id: "llm_1",
        type: "langgraph_llm",
        position: { x: 100, y: 100 },
        data: {
          llmId: "llm_1",
          label: "OpenAI LLM",
          provider: "openai",
          model: "gpt-4o-mini",
          apiKey: "test-key",
        },
      },
      {
        id: "agentNode",
        type: "langgraph_node",
        position: { x: 250, y: 0 },
        data: {
          label: "agentNode",
          name: "agentNode",
          systemPrompt: "Be concise.",
          llmConfig: { enabled: true },
        },
      },
      { id: "END", type: "end", position: { x: 500, y: 0 }, data: { label: "END" } },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e_start", source: "START", target: "agentNode" },
      { id: "e_end", source: "agentNode", target: "END" },
      { id: "e_llm", source: "llm_1", sourceHandle: "llm_out", target: "agentNode", targetHandle: "llm_in" },
    ];

    const encoder = new TextEncoder();
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body || "{}")) as { stream?: boolean };
      if (parsedBody.stream) {
        const sseStream = new ReadableStream<Uint8Array>({
          start(controller) {
            const chunks = ["Hello", " streaming", " world!"];
            for (const delta of chunks) {
              const payload = JSON.stringify({
                choices: [{ delta: { content: delta } }],
              });
              controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
            }
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          },
        });
        return Promise.resolve(
          new Response(sseStream, {
            status: 200,
            headers: { "Content-Type": "text/event-stream" },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Non-streamed response" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    try {
      // 1. Streaming enabled
      const streamedEvents: Array<{ type: string; [key: string]: unknown }> = [];
      const streamRes = await executeServerLangGraph({
        nodes,
        edges,
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] }],
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "hi" }] },
        threadId: "test-stream-on",
        stream: true,
        onStreamEvent: (ev) => streamedEvents.push(ev),
      });

      expect(streamRes.error).toBeUndefined();
      expect(streamRes.latestAssistantResponse).toBe("Hello streaming world!");

      const deltas = streamedEvents
        .filter((e) => e.type === "llm_delta")
        .map((e) => e.delta);
      expect(deltas).toEqual(["Hello", " streaming", " world!"]);
      expect(streamedEvents.some((e) => e.type === "node_start" && e.nodeId === "agentNode")).toBe(true);
      expect(streamedEvents.some((e) => e.type === "node_complete")).toBe(true);
      expect(streamedEvents[streamedEvents.length - 1]?.type).toBe("result");

      // 2. Streaming disabled
      const nonStreamedEvents: Array<{ type: string; [key: string]: unknown }> = [];
      const nonStreamRes = await executeServerLangGraph({
        nodes,
        edges,
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages", defaultValue: [] }],
        inputChannels: [],
        inputValues: { messages: [{ role: "user", content: "hi" }] },
        threadId: "test-stream-off",
        stream: false,
        onStreamEvent: (ev) => nonStreamedEvents.push(ev),
      });

      expect(nonStreamRes.error).toBeUndefined();
      expect(nonStreamRes.latestAssistantResponse).toBe("Non-streamed response");
      expect(nonStreamedEvents.filter((e) => e.type === "llm_delta")).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

