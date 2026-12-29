import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCanvasConnections } from "../useCanvasConnections";
import { useAgentResourceConnections } from "../useAgentResourceConnections";
import { buildGraphData } from "../utils/serializer";
import { buildInitialNodes, buildInitialEdges } from "../utils/initializers";
import { compileLangGraph } from "@/lib/compiler";
import { resolveConnectedToolsForNode } from "@/lib/simulation/langgraph";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  ToolNode,
  LangGraphToolRefNode,
  LangGraphLLMNode,
  CanvasNode,
  StepNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_TOOL,
  LANGGRAPH_CANVAS_NODE_TOOL_REF,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_STEP,
  STEP_TYPE_ROUTER,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  HANDLE_LLM_IN,
  NODE_ID_START,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
  getToolRefIds,
} from "../../constants";

function makeTool(id: string, name: string): ToolNode {
  return {
    id,
    type: LANGGRAPH_CANVAS_NODE_TOOL,
    position: { x: 100, y: 100 },
    data: {
      label: name,
      toolId: id,
      name,
      description: `${name} description`,
      source: "inline",
      returnType: "string",
    },
  };
}

function makeAgent(id = "agent_1"): CanvasNode {
  return {
    id,
    type: LANGGRAPH_CANVAS_NODE_NODE,
    position: { x: 600, y: 100 },
    data: {
      name: "Agent 1",
      label: "Agent 1",
      subType: "agent",
      llmConfig: {
        enabled: false,
        provider: DEFAULT_LLM_PROVIDER,
        model: DEFAULT_LLM_MODEL,
      },
    },
  };
}

function makeToolRef(
  id: string,
  toolRefs: string[] = [],
  legacyToolRef?: string,
): LangGraphToolRefNode {
  return {
    id,
    type: LANGGRAPH_CANVAS_NODE_TOOL_REF,
    position: { x: 350, y: 100 },
    data: {
      label: "Tool Ref",
      refId: id,
      toolRefs,
      ...(legacyToolRef ? { toolRef: legacyToolRef } : {}),
    },
  };
}

describe("Strict Tool -> ToolRef -> Agent Connection Rules & Multi-Tool List", () => {
  it("blocks direct ToolNode -> AgentNode connections and allows ToolNode -> ToolRefNode -> AgentNode", () => {
    const tool1 = makeTool("tool_1", "search_web");
    const tool2 = makeTool("tool_2", "fetch_url");
    const toolRef = makeToolRef("tool_ref_1", []);
    const toolRef2 = makeToolRef("tool_ref_2", []);
    const agent = makeAgent("agent_1");
    const router: StepNode = {
      id: "router_1",
      type: LANGGRAPH_CANVAS_NODE_STEP,
      position: { x: 800, y: 100 },
      data: {
        label: "Router",
        stepId: "router_1",
        stepType: STEP_TYPE_ROUTER,
      },
    };

    let nodes: LangGraphCanvasNode[] = [
      tool1,
      tool2,
      toolRef,
      toolRef2,
      agent,
      router,
    ];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result, rerender } = renderHook(() =>
      useCanvasConnections({ nodes, edges, setNodes, setEdges }),
    );

    // 1. Master Tool -> Agent MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "tool_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "agent_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(false);

    act(() => {
      result.current.onConnect({
        source: "tool_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "agent_1",
        targetHandle: HANDLE_TOOL_IN,
      });
    });
    expect(edges).toHaveLength(0);

    // 2. ToolRef -> another ToolRef MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "tool_ref_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_2",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(false);

    // 3. ToolRef -> Router MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "tool_ref_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "router_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(false);

    // 4. Master Tool 1 -> ToolRef MUST succeed and add tool_1 to list
    expect(
      result.current.isValidConnection({
        source: "tool_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "tool_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_1",
        targetHandle: HANDLE_TOOL_IN,
      });
    });

    rerender();

    let updatedRef = nodes.find(
      (n) => n.id === "tool_ref_1",
    ) as LangGraphToolRefNode;
    expect(getToolRefIds(updatedRef.data)).toEqual(["tool_1"]);

    // 5. Duplicate Master Tool 1 -> same ToolRef MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "tool_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(false);

    // 6. Master Tool 2 -> same ToolRef MUST succeed and append to list (not overwrite!)
    expect(
      result.current.isValidConnection({
        source: "tool_2",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "tool_2",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "tool_ref_1",
        targetHandle: HANDLE_TOOL_IN,
      });
    });

    rerender();

    updatedRef = nodes.find(
      (n) => n.id === "tool_ref_1",
    ) as LangGraphToolRefNode;
    expect(getToolRefIds(updatedRef.data)).toEqual(["tool_1", "tool_2"]);
    expect(updatedRef.data.label).toBe("Tool Ref");

    // 7. ToolRef -> AgentNode MUST succeed
    expect(
      result.current.isValidConnection({
        source: "tool_ref_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "agent_1",
        targetHandle: HANDLE_TOOL_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "tool_ref_1",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "agent_1",
        targetHandle: HANDLE_TOOL_IN,
      });
    });

    expect(edges).toHaveLength(1);
    expect(edges[0]?.source).toBe("tool_ref_1");
    expect(edges[0]?.target).toBe("agent_1");
    expect(edges[0]?.targetHandle).toBe(HANDLE_TOOL_IN);
  });

  it("appends multiple tools into a single unshared ToolRefNode via useAgentResourceConnections", () => {
    const tool1 = makeTool("tool_1", "search_web");
    const tool2 = makeTool("tool_2", "calc_math");
    const tool3 = makeTool("tool_3", "send_email");
    const agent = makeAgent("agent_1");

    let nodes: LangGraphCanvasNode[] = [tool1, tool2, tool3, agent];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result, rerender } = renderHook(() =>
      useAgentResourceConnections({ nodes, edges, setEdges, setNodes }),
    );

    // Add first tool
    act(() => {
      result.current.handleAddToolRefForAgent("agent_1", "tool_1");
    });
    rerender();

    let refNodes = nodes.filter(
      (n): n is LangGraphToolRefNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(getToolRefIds(refNodes[0]!.data)).toEqual(["tool_1"]);
    expect(edges).toHaveLength(1);

    const refId = refNodes[0]!.id;

    // Add second and third tools -> should reuse the same ToolRefNode!
    act(() => {
      result.current.handleAddToolRefForAgent("agent_1", "tool_2");
    });
    rerender();
    act(() => {
      result.current.handleToggleToolForAgent("agent_1", "tool_3", true);
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphToolRefNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(refNodes[0]!.id).toBe(refId);
    expect(getToolRefIds(refNodes[0]!.data)).toEqual([
      "tool_1",
      "tool_2",
      "tool_3",
    ]);
    expect(edges).toHaveLength(1);

    // Remove one tool from the ToolRefNode list -> keeps the other 2
    act(() => {
      result.current.handleRemoveToolRefForAgent(refId, "tool_2");
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphToolRefNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(getToolRefIds(refNodes[0]!.data)).toEqual(["tool_1", "tool_3"]);
    expect(edges).toHaveLength(1);

    // Remove remaining tools -> cleans up the empty ToolRefNode and edge
    act(() => {
      result.current.handleRemoveToolRefForAgent(refId, "tool_1");
    });
    rerender();
    act(() => {
      result.current.handleRemoveToolRefForAgent(refId, "tool_3");
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphToolRefNode => n.type === LANGGRAPH_CANVAS_NODE_TOOL_REF,
    );
    expect(refNodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
  });

  it("serializes, re-hydrates, simulates, and compiles multi-tool ToolRef nodes", () => {
    const tool1 = makeTool("tool_1", "searchWeb");
    const tool2 = makeTool("tool_2", "fetchDocs");
    const toolRef = makeToolRef("tool_ref_bundle", ["tool_1", "tool_2"]);
    const llm: LangGraphLLMNode = {
      id: "llm_1",
      type: LANGGRAPH_CANVAS_NODE_LLM,
      position: { x: 100, y: 300 },
      data: {
        label: "llmMain",
        llmId: "llm_1",
        provider: "openai",
        model: "gpt-4o-mini",
      },
    };
    const agent = makeAgent("agent_1");
    const nodes: LangGraphCanvasNode[] = [tool1, tool2, toolRef, llm, agent];
    const edges: LangGraphCanvasEdge[] = [
      {
        id: "e_llm",
        source: "llm_1",
        target: "agent_1",
        targetHandle: HANDLE_LLM_IN,
      },
      {
        id: "e_tool_ref",
        source: "tool_ref_bundle",
        sourceHandle: HANDLE_TOOL_OUT,
        target: "agent_1",
        targetHandle: HANDLE_TOOL_IN,
      },
      {
        id: "e_start",
        source: NODE_ID_START,
        target: "agent_1",
      },
    ];

    // 1. Serialization -> Rehydration round-trip
    const serialized = buildGraphData({
      nodes,
      edges,
      inputChannels: DEFAULT_LANGGRAPH_INPUT_CHANNELS,
      stateChannels: DEFAULT_LANGGRAPH_STATE_CHANNELS,
      memoryConfig: DEFAULT_LANGGRAPH_MEMORY_CONFIG,
      data: { label: "Multi Tool Graph" },
    });

    expect(serialized.customToolRefNodes).toHaveLength(1);
    expect(serialized.customToolRefNodes?.[0]?.toolRefs).toEqual([
      "tool_1",
      "tool_2",
    ]);

    const rehydratedNodes = buildInitialNodes(serialized);
    const rehydratedRef = rehydratedNodes.find(
      (n) => n.id === "tool_ref_bundle",
    ) as LangGraphToolRefNode;
    expect(rehydratedRef).toBeDefined();
    expect(getToolRefIds(rehydratedRef.data)).toEqual(["tool_1", "tool_2"]);
    const rehydratedEdges = buildInitialEdges(serialized, rehydratedNodes);
    expect(
      rehydratedEdges.some(
        (e) =>
          e.source === "tool_ref_bundle" &&
          e.target === "agent_1" &&
          e.targetHandle === HANDLE_TOOL_IN,
      ),
    ).toBe(true);

    // 2. Simulation helper resolves all tools from ToolRef list
    const resolvedSimTools = resolveConnectedToolsForNode(
      "agent_1",
      nodes,
      edges,
    );
    expect(resolvedSimTools.map((t) => t.id)).toEqual(["tool_1", "tool_2"]);
    expect(resolvedSimTools.map((t) => t.name)).toEqual([
      "searchWeb",
      "fetchDocs",
    ]);

    // 3. Compiler binds all tools in ToolRef list to the agent LLM
    const compiled = compileLangGraph({
      graphLabel: "Multi Tool Graph",
      stateChannels: DEFAULT_LANGGRAPH_STATE_CHANNELS,
      inputChannels: DEFAULT_LANGGRAPH_INPUT_CHANNELS,
      nodes,
      edges,
    });
    const llmFile = compiled.find((f) => f.filename === "src/llm/llmMain.ts");
    expect(llmFile?.content).toContain("bindTools([searchWeb, fetchDocs])");
  });
});
