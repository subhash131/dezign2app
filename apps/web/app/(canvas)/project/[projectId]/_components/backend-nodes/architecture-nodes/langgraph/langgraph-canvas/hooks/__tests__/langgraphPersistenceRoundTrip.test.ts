import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  mergeLangGraphBundleIntoData,
  splitLangGraphNodeData,
  type BackendNode,
  type LangGraphCanvasEdge,
  type LangGraphCanvasNode,
} from "@workspace/canvas";
import { buildGraphData } from "../utils/serializer";
import { buildInitialEdges, buildInitialNodes } from "../utils/initializers";
import { useCanvasPersistence } from "../useCanvasPersistence";
import {
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
} from "../../constants";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

describe("LangGraph Studio persistence & refresh round-trip", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("round-trips configured nodes and edges through buildGraphData -> split -> merge -> buildInitialNodes/Edges", () => {
    const nodes: LangGraphCanvasNode[] = [
      {
        id: "STATE_GLOBAL",
        type: "state_global",
        position: { x: 80, y: 120 },
        data: {
          label: "Global Graph State",
          stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
          customReducers: [],
        },
      },
      {
        id: "CHECKPOINTER",
        type: "langgraph_memory",
        position: { x: 80, y: 360 },
        data: {
          label: "Graph Checkpointer",
          name: "Graph Checkpointer",
          enabled: false,
          checkpointer: "postgres",
        },
      },
      {
        id: "START",
        type: "start",
        position: { x: 460, y: 180 },
        data: {
          label: "INPUT State",
          inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
          stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
        },
      },
      {
        id: "node_agent_1",
        type: "langgraph_node",
        position: { x: 880, y: 240 },
        data: {
          label: "Planner Agent",
          agentId: "node_agent_1",
          name: "Planner Agent",
          systemPrompt: "Plan the work",
          llmConfig: { enabled: true, provider: "openai", model: "gpt-4o" },
          tools: [],
          middleware: [],
        },
      },
      {
        id: "llm_1",
        type: "langgraph_llm",
        position: { x: 560, y: 40 },
        data: {
          label: "OpenAI",
          llmId: "llm_1",
          provider: "openai",
          model: "gpt-4o",
        },
      },
      {
        id: "llm_ref_1",
        type: "langgraph_llm_ref",
        position: { x: 700, y: 80 },
        data: {
          label: "OpenAI (Ref)",
          refId: "llm_ref_1",
          llmRef: "llm_1",
        },
      },
      {
        id: "tool_1",
        type: "langgraph_tool",
        position: { x: 560, y: 420 },
        data: {
          label: "Search",
          toolId: "tool_1",
          name: "search_docs",
          description: "Search docs",
          source: "inline",
        },
      },
      {
        id: "tool_ref_1",
        type: "langgraph_tool_ref",
        position: { x: 700, y: 420 },
        data: {
          label: "Search (Ref)",
          refId: "tool_ref_1",
          toolRef: "tool_1",
          toolRefs: ["tool_1"],
        },
      },
      {
        id: "mw_1",
        type: "langgraph_middleware",
        position: { x: 560, y: 540 },
        data: {
          label: "Summarizer",
          middlewareId: "mw_1",
          name: "summarizer",
          type: "summarization",
          summarizationConfig: { triggerTokens: 4000, keepMessages: 5 },
        },
      },
      {
        id: "mw_ref_1",
        type: "langgraph_middleware_ref",
        position: { x: 700, y: 540 },
        data: {
          label: "Summarizer (Ref)",
          refId: "mw_ref_1",
          middlewareRef: "mw_1",
          middlewareRefs: ["mw_1"],
        },
      },
      {
        id: "state_ref_1",
        type: "langgraph_state_reducer_ref",
        position: { x: 700, y: 660 },
        data: {
          label: "Mutate: messages",
          refId: "state_ref_1",
          targetChannelKey: "messages",
          mode: "append",
        },
      },
      {
        id: "router_1",
        type: "step",
        position: { x: 1120, y: 240 },
        data: {
          label: "Router",
          stepId: "router_1",
          stepType: "router",
          routerConfig: {
            branches: [
              {
                id: "b1",
                label: "Done",
                field: "messages",
                operator: "is_not_null",
                isDefault: true,
              },
            ],
          },
        },
      },
      {
        id: "END",
        type: "end",
        position: { x: 1360, y: 240 },
        data: { label: "END State" },
      },
    ];

    const edges: LangGraphCanvasEdge[] = [
      { id: "e_start_agent", source: "START", sourceHandle: "out", target: "node_agent_1", targetHandle: "in" },
      { id: "e_llm_agent", source: "llm_ref_1", sourceHandle: "llm_out", target: "node_agent_1", targetHandle: "llm_in" },
      { id: "e_tool_agent", source: "tool_ref_1", sourceHandle: "tool_out", target: "node_agent_1", targetHandle: "tool_in" },
      { id: "e_mw_agent", source: "mw_ref_1", sourceHandle: "middleware_out", target: "node_agent_1", targetHandle: "middleware_in" },
      { id: "e_agent_router", source: "node_agent_1", sourceHandle: "out", target: "router_1", targetHandle: "in" },
      { id: "e_router_end", source: "router_1", sourceHandle: "b1", target: "END", targetHandle: "in" },
    ];

    const built = buildGraphData({
      nodes,
      edges,
      inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
      stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
      customReducers: [],
      memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
      data: { label: "Test Graph" },
    });

    const { slimData, bundle } = splitLangGraphNodeData("lg_1", built, 100);
    const rehydrated = mergeLangGraphBundleIntoData(slimData, bundle);

    expect(rehydrated.studioNormalized).toBe(true);

    const restoredNodes = buildInitialNodes(rehydrated);
    const restoredEdges = buildInitialEdges(rehydrated, restoredNodes);

    const restoredNodeIds = new Set(restoredNodes.map((n) => n.id));
    for (const n of nodes) {
      expect(restoredNodeIds.has(n.id)).toBe(true);
    }

    const restoredMw = restoredNodes.find((n) => n.id === "mw_1");
    expect(restoredMw?.type).toBe("langgraph_middleware");
    if (restoredMw?.type === "langgraph_middleware") {
      expect(restoredMw.data.summarizationConfig?.triggerTokens).toBe(4000);
    }

    const restoredStateRef = restoredNodes.find((n) => n.id === "state_ref_1");
    expect(restoredStateRef?.type).toBe("langgraph_state_reducer_ref");
    if (restoredStateRef?.type === "langgraph_state_reducer_ref") {
      expect(restoredStateRef.data.targetChannelKey).toBe("messages");
      expect(restoredStateRef.data.mode).toBe("append");
    }

    const edgeKeys = new Set(
      restoredEdges.map((e) => `${e.source}->${e.target}`),
    );
    expect(edgeKeys.has("START->node_agent_1")).toBe(true);
    expect(edgeKeys.has("llm_ref_1->node_agent_1")).toBe(true);
    expect(edgeKeys.has("tool_ref_1->node_agent_1")).toBe(true);
    expect(edgeKeys.has("mw_ref_1->node_agent_1")).toBe(true);
    expect(edgeKeys.has("node_agent_1->router_1")).toBe(true);
    expect(edgeKeys.has("router_1->END")).toBe(true);
  });

  it("retries failed saves instead of advancing lastSavedDataRef and blocks stale external syncs while saving", async () => {
    const initialNode: BackendNode = {
      id: "lg_1",
      type: "langgraph",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Test Graph",
        studioNormalized: true,
        inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
        stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
        agentDefinitions: [],
        graphSteps: [],
        graphEdges: [],
      },
    };

    const initialNodes = buildInitialNodes(initialNode.data);
    const initialEdges = buildInitialEdges(initialNode.data, initialNodes);

    const persistDiff = vi
      .fn()
      .mockRejectedValueOnce(new Error("Transient Convex validation error"))
      .mockResolvedValueOnce(undefined);
    const updateNode = vi.fn();
    const onClose = vi.fn();
    const onExternalSync = vi.fn(() => ({
      nodes: initialNodes,
      edges: initialEdges,
      inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
      stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
      customReducers: [],
      memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
    }));

    const addedToolNode: LangGraphCanvasNode = {
      id: "tool_new",
      type: "langgraph_tool",
      position: { x: 300, y: 300 },
      data: {
        label: "New Tool",
        toolId: "tool_new",
        name: "new_tool",
        description: "desc",
        source: "inline",
      },
    };

    const { result, rerender } = renderHook(
      (props: {
        node: BackendNode;
        nodes: LangGraphCanvasNode[];
        edges: LangGraphCanvasEdge[];
      }) =>
        useCanvasPersistence({
          node: props.node,
          updateNode,
          persistDiff,
          onClose,
          nodes: props.nodes,
          edges: props.edges,
          inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
          stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
          customReducers: [],
          memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
          onExternalSync,
        }),
      {
        initialProps: {
          node: initialNode,
          nodes: initialNodes,
          edges: initialEdges,
        },
      },
    );

    // Trigger an edit -> first persistDiff rejects
    rerender({
      node: initialNode,
      nodes: [...initialNodes, addedToolNode],
      edges: initialEdges,
    });

    await act(async () => {
      vi.advanceTimersByTime(450);
      await Promise.resolve();
    });

    expect(persistDiff).toHaveBeenCalledTimes(1);
    expect(result.current.saveStatus).toBe("idle");

    // Stale external prop change while pending/dirty should NOT overwrite when handleSave is awaited
    // Clicking Save & Close retries with the original prevData (0 tools) -> nextData (1 tool)
    await act(async () => {
      await result.current.handleSave();
    });

    expect(persistDiff).toHaveBeenCalledTimes(2);
    const [retryPrev, retryNext] = persistDiff.mock.calls[1]!;
    expect(retryPrev.toolDefinitions ?? []).toHaveLength(0);
    expect(retryNext.toolDefinitions).toHaveLength(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
