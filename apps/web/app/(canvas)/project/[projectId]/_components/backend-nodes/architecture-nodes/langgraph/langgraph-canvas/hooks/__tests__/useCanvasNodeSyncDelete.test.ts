import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type {
  CanvasNode,
  LangGraphCanvasEdge,
  LangGraphCanvasNode,
} from "@workspace/canvas";
import { useCanvasNodeSync } from "../useCanvasNodeSync";
import {
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
  LANGGRAPH_CANVAS_NODE_AGENT,
  LANGGRAPH_CANVAS_NODE_NODE,
} from "../../constants";

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: {
    getState: () => ({
      nodes: [],
      edges: [],
    }),
  },
}));

describe("useCanvasNodeSync agent deletion callback", () => {
  it("attaches onDeleteAgent to langgraph_node and langgraph_agent nodes and deletes node, edges, and selection", () => {
    const agentNode: CanvasNode = {
      id: "agentNode",
      type: LANGGRAPH_CANVAS_NODE_NODE,
      position: { x: 880, y: 240 },
      data: {
        label: "agentNode",
        name: "agentNode",
      },
    };
    const legacyAgentNode: LangGraphCanvasNode = {
      id: "agent_legacy",
      type: LANGGRAPH_CANVAS_NODE_AGENT,
      position: { x: 1000, y: 240 },
      data: {
        label: "Legacy Agent",
        name: "Legacy Agent",
      },
    };

    let currentNodes: LangGraphCanvasNode[] = [agentNode, legacyAgentNode];
    let currentEdges: LangGraphCanvasEdge[] = [
      { id: "e_start_agent", source: "START", target: "agentNode" },
      { id: "e_agent_end", source: "agentNode", target: "END" },
      { id: "e_other", source: "START", target: "agent_legacy" },
    ];
    let selectedNodeId: string | null = "agentNode";

    const setNodes = vi.fn((updater) => {
      currentNodes =
        typeof updater === "function" ? updater(currentNodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      currentEdges =
        typeof updater === "function" ? updater(currentEdges) : updater;
    });
    const setSelectedNodeId = vi.fn((updater) => {
      selectedNodeId =
        typeof updater === "function" ? updater(selectedNodeId) : updater;
    });

    renderHook(() =>
      useCanvasNodeSync({
        nodes: currentNodes,
        setNodes,
        setEdges,
        inputChannels: [...DEFAULT_LANGGRAPH_INPUT_CHANNELS],
        stateChannels: [...DEFAULT_LANGGRAPH_STATE_CHANNELS],
        memoryConfig: { ...DEFAULT_LANGGRAPH_MEMORY_CONFIG },
        setSelectedNodeId,
        setActiveSideTab: vi.fn(),
        handleAddChannel: vi.fn(),
      }),
    );

    const syncedAgentNode = currentNodes.find((n) => n.id === "agentNode");
    const syncedLegacyAgent = currentNodes.find((n) => n.id === "agent_legacy");

    const onDeleteAgent = (
      syncedAgentNode?.data as { onDeleteAgent?: () => void } | undefined
    )?.onDeleteAgent;
    const onDeleteLegacyAgent = (
      syncedLegacyAgent?.data as { onDeleteAgent?: () => void } | undefined
    )?.onDeleteAgent;

    expect(typeof onDeleteAgent).toBe("function");
    expect(typeof onDeleteLegacyAgent).toBe("function");

    act(() => {
      onDeleteAgent?.();
    });

    expect(currentNodes.some((n) => n.id === "agentNode")).toBe(false);
    expect(currentNodes.some((n) => n.id === "agent_legacy")).toBe(true);
    expect(currentEdges).toEqual([
      { id: "e_other", source: "START", target: "agent_legacy" },
    ]);
    expect(selectedNodeId).toBeNull();
  });
});
