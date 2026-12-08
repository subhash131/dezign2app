import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { BackendNode } from "@/types/canvas";
import { useCanvasPersistence } from "../useCanvasPersistence";
import { buildInitialNodes, buildInitialEdges } from "../utils/initializers";
import {
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
} from "@workspace/canvas/constants";

function makeLangGraphNode(
  steps: Array<{ id: string; name: string; type: "llm_call" | "summarizer" }> = [],
): BackendNode {
  return {
    id: "lg_1",
    type: "langgraph",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Support Agent",
      graphSteps: steps,
      graphEdges: [],
      inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
      stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
      customReducers: [],
      memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
    },
  };
}

describe("useCanvasPersistence external sync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("re-hydrates via onExternalSync when AI/Convex updates node.data externally without echoing a save", () => {
    const initialNode = makeLangGraphNode([
      { id: "step_1", name: "Planner", type: "llm_call" },
    ]);
    const initialNodes = buildInitialNodes(initialNode.data);
    const initialEdges = buildInitialEdges(initialNode.data, initialNodes);
    const updateNode = vi.fn();
    const onClose = vi.fn();

    let currentNodes = initialNodes;
    let currentEdges = initialEdges;
    let currentInputChannels = [...DEFAULT_LANGGRAPH_INPUT_CHANNELS];
    let currentStateChannels = [...DEFAULT_LANGGRAPH_STATE_CHANNELS];

    const onExternalSync = vi.fn((nextData: BackendNode["data"]) => {
      currentNodes = buildInitialNodes(nextData);
      currentEdges = buildInitialEdges(nextData, currentNodes);
      currentInputChannels = [...(nextData.inputChannels || DEFAULT_LANGGRAPH_INPUT_CHANNELS)];
      currentStateChannels = [...(nextData.stateChannels || DEFAULT_LANGGRAPH_STATE_CHANNELS)];
      return {
        nodes: currentNodes,
        edges: currentEdges,
        inputChannels: currentInputChannels,
        stateChannels: currentStateChannels,
        customReducers: nextData.customReducers || [],
        memoryConfig: {
          ...DEFAULT_LANGGRAPH_MEMORY_CONFIG,
          ...(nextData.memoryConfig || {}),
        },
      };
    });

    const { rerender } = renderHook(
      ({ node, nodes, edges }) =>
        useCanvasPersistence({
          node,
          updateNode,
          onClose,
          nodes,
          edges,
          inputChannels: currentInputChannels,
          stateChannels: currentStateChannels,
          customReducers: [],
          memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
          onExternalSync,
        }),
      {
        initialProps: {
          node: initialNode,
          nodes: currentNodes,
          edges: currentEdges,
        },
      },
    );

    // Simulate external update from Convex (AI added step_2)
    const externalNode = makeLangGraphNode([
      { id: "step_1", name: "Planner", type: "llm_call" },
      { id: "step_2", name: "Summarizer", type: "summarizer" },
    ]);

    rerender({
      node: externalNode,
      nodes: currentNodes,
      edges: currentEdges,
    });

    expect(onExternalSync).toHaveBeenCalledTimes(1);
    expect(currentNodes.some((n) => n.id === "step_2")).toBe(true);

    // Re-render with the synced nodes & edges and advance past debounce
    rerender({
      node: externalNode,
      nodes: currentNodes,
      edges: currentEdges,
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(updateNode).not.toHaveBeenCalled();
  });

  it("ignores echoed node.data after a local auto-save", () => {
    const initialNode = makeLangGraphNode([
      { id: "step_1", name: "Planner", type: "llm_call" },
    ]);
    const initialNodes = buildInitialNodes(initialNode.data);
    const initialEdges = buildInitialEdges(initialNode.data, initialNodes);
    const updateNode = vi.fn();
    const onClose = vi.fn();
    const onExternalSync = vi.fn();

    const { rerender } = renderHook(
      ({ node, nodes }) =>
        useCanvasPersistence({
          node,
          updateNode,
          onClose,
          nodes,
          edges: initialEdges,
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
        },
      },
    );

    // Local user edit: move step_1
    const movedNodes = initialNodes.map((n) =>
      n.id === "step_1" ? { ...n, position: { x: 420, y: 260 } } : n,
    );

    rerender({ node: initialNode, nodes: movedNodes });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(updateNode).toHaveBeenCalledTimes(1);
    const savedPayload = updateNode.mock.calls[0]?.[1] as {
      data: BackendNode["data"];
    };

    // Convex echoes back the saved payload as a fresh object reference
    rerender({
      node: {
        ...initialNode,
        data: JSON.parse(JSON.stringify(savedPayload.data)),
      },
      nodes: movedNodes,
    });

    expect(onExternalSync).not.toHaveBeenCalled();
  });
});
