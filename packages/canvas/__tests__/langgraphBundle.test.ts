import { describe, expect, it } from "vitest";
import {
  buildLangGraphData,
  hasLegacyEmbeddedLangGraphData,
  langgraphDataSchema,
  mergeLangGraphBundleIntoData,
  mergeLangGraphBundlesIntoNodes,
  mergeLangGraphSummariesIntoNodes,
  splitLangGraphNodeData,
  type BackendNode,
  type LangGraphMemoryDefinition,
  type LangGraphMiddlewareDefinition,
  type LangGraphToolDefinition,
  type SplitLangGraphInput,
} from "../index";

describe("langgraphBundle split & merge helpers", () => {
  it("splits embedded langgraph data into slim node data + normalized bundle and round-trips losslessly", () => {
    const toolDef: LangGraphToolDefinition = {
      id: "tool_lookup",
      toolId: "tool_lookup",
      label: "Lookup",
      name: "lookupTicket",
      description: "Fetches ticket",
      source: "inline",
      inputFields: [{ id: "param_1", name: "ticketId", type: "string", required: true }],
    };
    const middlewareDef: LangGraphMiddlewareDefinition = {
      id: "mw_1",
      middlewareId: "mw_1",
      name: "rateLimiter",
      type: "rate_limit",
      rateLimitConfig: { requestsPerMinute: 60 },
    };
    const memoryDef: LangGraphMemoryDefinition = {
      id: "mem_1",
      memoryId: "mem_1",
      name: "SessionSaver",
      checkpointer: "postgres",
    };

    const built = buildLangGraphData({
      label: "Support Agent",
      description: "Handles support tickets",
      provider: "openai",
      model: "gpt-4o-mini",
      systemPrompt: "Be helpful",
      checkpointer: "postgres",
      recursionLimit: 30,
      stepTimeoutMs: 45000,
      graphSteps: [
        { id: "step_agent", name: "Planner", type: "llm_call" },
        { id: "step_tools", name: "Tools", type: "tool_node", tools: ["tool_lookup"] },
      ],
      graphEdges: [
        {
          id: "edge_start",
          source: "START",
          targets: [{ id: "step_agent", kind: "step" }],
          isDefault: true,
        },
        {
          id: "edge_tools",
          source: "step_agent",
          targets: [{ id: "step_tools", kind: "step" }],
          isDefault: true,
        },
        {
          id: "edge_end",
          source: "step_tools",
          targets: [{ id: "END", kind: "end" }],
          isDefault: true,
        },
      ],
    });

    const nodeData: SplitLangGraphInput = {
      ...built,
      toolDefinitions: [toolDef],
      middlewareDefinitions: [middlewareDef],
      memoryDefinitions: [memoryDef],
      agentDefinitions: [],
      customNodeRefNodes: [{ id: "noderef_1", label: "Node Ref", nodeRef: "step_agent" }],
      customStateReducerRefNodes: [
        { id: "redref_1", label: "Reducer Ref", reducerRef: "red_1" },
      ],
    };

    expect(hasLegacyEmbeddedLangGraphData(nodeData)).toBe(true);

    const { slimData, bundle } = splitLangGraphNodeData("lg_1", nodeData, 12345);

    expect(slimData.label).toBe("Support Agent");
    expect(slimData.recursionLimit).toBe(30);
    expect(slimData.stepTimeoutMs).toBe(45000);
    expect(slimData.toolDefinitions).toBeUndefined();
    expect(slimData.graphSteps).toBeUndefined();
    expect(slimData.graphEdges).toBeUndefined();
    expect(slimData.customLlmNodes).toBeUndefined();

    expect(bundle.nodeId).toBe("lg_1");
    expect(bundle.tools).toHaveLength(1);
    expect(bundle.tools[0]?.toolId).toBe("tool_lookup");
    expect(bundle.steps).toHaveLength(2);
    expect(bundle.edges).toHaveLength(3);
    expect(bundle.resources.map((r) => r.kind)).toEqual(
      expect.arrayContaining(["llm", "middleware", "memory", "node_ref", "state_reducer_ref"]),
    );

    const rehydrated = mergeLangGraphBundleIntoData(slimData, bundle);
    expect(rehydrated.studioNormalized).toBe(true);
    expect(rehydrated.toolDefinitions).toHaveLength(1);
    expect(rehydrated.middlewareDefinitions).toHaveLength(1);
    expect(rehydrated.graphSteps).toHaveLength(2);
    expect(rehydrated.graphEdges).toHaveLength(3);
    expect(rehydrated.customNodeRefNodes).toHaveLength(1);
    expect(rehydrated.customStateReducerRefNodes).toHaveLength(1);
    expect(rehydrated.inputChannels).toEqual(nodeData.inputChannels);
    expect(rehydrated.stateChannels).toEqual(nodeData.stateChannels);
  });

  it("applies slim summaries onto ArchitectureView nodes without hydrating heavy tool/agent payloads", () => {
    const slimNodes: BackendNode[] = [
      {
        id: "lg_1",
        type: "langgraph",
        position: { x: 0, y: 0 },
        fractionalIndex: "a0",
        data: { label: "Support Agent" },
      },
    ];

    const summarized = mergeLangGraphSummariesIntoNodes(slimNodes, {
      lg_1: {
        nodeId: "lg_1",
        inputChannels: [{ id: "in_1", key: "message", type: "string" }],
        stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
        outputChannels: [{ id: "out_1", name: "default", type: "sse" }],
        summarySteps: [{ id: "s1", name: "LLM", type: "llm_call" }],
        summaryAgents: [{ id: "ag1", name: "Support" }],
        memoryConfig: { enabled: true, checkpointer: "postgres" },
      },
    });

    const node = summarized[0]!;
    expect(node.data.graphSteps).toHaveLength(1);
    expect(node.data.agentDefinitions).toHaveLength(1);
    expect(node.data.toolDefinitions).toBeUndefined();

    // Preserves non-langgraph nodes and falls back safely
    const fullMerged = mergeLangGraphBundlesIntoNodes(slimNodes, {});
    expect(fullMerged[0]?.data.label).toBe("Support Agent");
  });

  it("preserves studioNormalized, inputChannel ids/sources, and stateReducerRef nodes through langgraphDataSchema and bundle hydration", () => {
    const parsed = langgraphDataSchema.parse({
      label: "Support Agent",
      studioNormalized: true,
      inputChannels: [
        { id: "in_1", key: "message", type: "string", source: "request" },
      ],
      customReducers: [
        {
          id: "red_1",
          name: "appendUnique",
          code: "(a, b) => a",
          targetField: "items",
        },
      ],
      customStateReducerRefNodes: [
        {
          id: "state_ref_1",
          label: "Mutate: messages",
          targetChannelKey: "messages",
          mode: "append",
          position: { x: 100, y: 200 },
        },
      ],
    });

    expect(parsed.studioNormalized).toBe(true);
    expect(parsed.inputChannels[0]?.id).toBe("in_1");
    expect(parsed.inputChannels[0]?.source).toBe("request");
    expect(parsed.customReducers[0]?.targetField).toBe("items");
    expect(parsed.customStateReducerRefNodes[0]?.targetChannelKey).toBe(
      "messages",
    );

    const hydratedWithoutFlag = mergeLangGraphBundleIntoData(
      { label: "Support Agent" },
      {
        nodeId: "lg_1",
        graph: {
          nodeId: "lg_1",
          inputChannels: [{ id: "in_1", key: "message", type: "string" }],
          stateChannels: [
            { key: "messages", type: "messages", reducer: "add_messages" },
          ],
          updatedAt: 1,
        },
        tools: [],
        agents: [],
        resources: [],
        steps: [],
        edges: [],
      },
    );
    expect(hydratedWithoutFlag.studioNormalized).toBe(true);
  });
});
