import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useAgentResourceConnections } from "../useAgentResourceConnections";
import { useCanvasConnections } from "../useCanvasConnections";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  LangGraphLLMNode,
  CanvasNode,
  MiddlewareNode,
  LangGraphMiddlewareRefNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  HANDLE_LLM_IN,
  HANDLE_LLM_OUT,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
} from "../../constants";

describe("LLM Ref Node Attachment Behavior", () => {
  const masterLLM: LangGraphLLMNode = {
    id: "llm_master_1",
    type: LANGGRAPH_CANVAS_NODE_LLM,
    position: { x: 100, y: 100 },
    data: {
      label: "GPT-4o Master",
      llmId: "llm_master_1",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o",
      apiKeyHeader: "OPENAI_API_KEY",
      temperature: 0.7,
    },
  };

  const agentNode: CanvasNode = {
    id: "agent_node_1",
    type: LANGGRAPH_CANVAS_NODE_NODE,
    position: { x: 500, y: 100 },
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

  it("creates an LLM ref node and connects it when a master LLM is selected for an agent", () => {
    let nodes: LangGraphCanvasNode[] = [masterLLM, agentNode];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useAgentResourceConnections({
        nodes,
        edges,
        setEdges,
        setNodes,
      }),
    );

    act(() => {
      result.current.handleSelectLLMForAgent("agent_node_1", "llm_master_1");
    });

    // An LLM Ref node should have been created
    const refNode = nodes.find(
      (n) =>
        n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
        (n.data as { llmRef?: string }).llmRef === "llm_master_1",
    );
    expect(refNode).toBeDefined();
    expect(refNode?.id).toMatch(/^llm_ref_/);
    expect((refNode?.data as { label?: string }).label).toBe("GPT-4o Master (Ref)");

    // An edge should connect refNode to agent_node_1
    const edge = edges.find(
      (e) =>
        e.source === refNode?.id &&
        e.target === "agent_node_1" &&
        e.targetHandle === HANDLE_LLM_IN,
    );
    expect(edge).toBeDefined();
    expect(edge?.sourceHandle).toBe(HANDLE_LLM_OUT);

    // Agent node llmConfig should be enabled with resolved modelConfig
    const updatedAgent = nodes.find((n) => n.id === "agent_node_1") as CanvasNode;
    expect(updatedAgent.data.llmConfig?.enabled).toBe(true);
    expect(updatedAgent.data.modelConfig?.model).toBe("gpt-4o");
    expect(updatedAgent.data.modelConfig?.provider).toBe("openai");
  });

  it("disconnects and removes the LLM ref node when unbinding LLM", () => {
    const refNode: LangGraphCanvasNode = {
      id: "llm_ref_test",
      type: LANGGRAPH_CANVAS_NODE_LLM_REF,
      position: { x: 200, y: 100 },
      data: {
        label: "GPT-4o Master (Ref)",
        refId: "llm_ref_test",
        llmRef: "llm_master_1",
      },
    };

    const edge: LangGraphCanvasEdge = {
      id: "xy-edge__llm_ref_test-agent_node_1",
      source: "llm_ref_test",
      sourceHandle: HANDLE_LLM_OUT,
      target: "agent_node_1",
      targetHandle: HANDLE_LLM_IN,
    };

    let nodes: LangGraphCanvasNode[] = [masterLLM, refNode, agentNode];
    let edges: LangGraphCanvasEdge[] = [edge];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useAgentResourceConnections({
        nodes,
        edges,
        setEdges,
        setNodes,
      }),
    );

    act(() => {
      result.current.handleSelectLLMForAgent("agent_node_1", null);
    });

    // Edge should be removed
    expect(edges).toHaveLength(0);

    // Ref node should be cleaned up from nodes
    const foundRef = nodes.find((n) => n.id === "llm_ref_test");
    expect(foundRef).toBeUndefined();

    // Agent node llmConfig should be disabled
    const updatedAgent = nodes.find((n) => n.id === "agent_node_1") as CanvasNode;
    expect(updatedAgent.data.llmConfig?.enabled).toBe(false);
    expect(updatedAgent.data.modelConfig).toBeUndefined();
  });

  it("automatically generates an LLM Ref node when dragging connection from Master LLM to Agent Node", () => {
    let nodes: LangGraphCanvasNode[] = [masterLLM, agentNode];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useCanvasConnections({
        nodes,
        edges,
        setNodes,
        setEdges,
      }),
    );

    act(() => {
      result.current.onConnect({
        source: "llm_master_1",
        sourceHandle: HANDLE_LLM_OUT,
        target: "agent_node_1",
        targetHandle: HANDLE_LLM_IN,
      });
    });

    // Should create an LLM Ref node
    const refNode = nodes.find(
      (n) =>
        n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
        (n.data as { llmRef?: string }).llmRef === "llm_master_1",
    );
    expect(refNode).toBeDefined();

    // The edge source should point to the generated ref node, not the master
    expect(edges.length).toBeGreaterThan(0);
    const connectingEdge = edges[0];
    expect(connectingEdge?.source).toBe(refNode?.id);
    expect(connectingEdge?.target).toBe("agent_node_1");
  });

  it("blocks direct Middleware -> Agent edges and links via Middleware Ref in handleAddMiddlewareRefForAgent", () => {
    const masterMw: MiddlewareNode = {
      id: "mw_master_1",
      type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
      position: { x: 100, y: 300 },
      data: {
        label: "Logging & Tracing",
        name: "Logging & Tracing",
        middlewareId: "mw_master_1",
        type: "logging_tracing",
      },
    };

    let nodes: LangGraphCanvasNode[] = [masterMw, agentNode];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useCanvasConnections({
        nodes,
        edges,
        setNodes,
        setEdges,
      }),
    );

    // Direct master Middleware -> Agent connection is strictly rejected
    expect(
      result.current.isValidConnection({
        source: "mw_master_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_node_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(false);

    act(() => {
      result.current.onConnect({
        source: "mw_master_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_node_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      });
    });
    expect(edges).toHaveLength(0);

    // Adding via resource helper creates a Middleware Ref node with middlewareRefs and binds it to Agent
    const { result: resourceResult } = renderHook(() =>
      useAgentResourceConnections({
        nodes,
        edges,
        setEdges,
        setNodes,
      }),
    );

    act(() => {
      resourceResult.current.handleAddMiddlewareRefForAgent(
        "agent_node_1",
        "mw_master_1",
      );
    });

    const refNode = nodes.find(
      (n) =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF &&
        (n.data as { middlewareRefs?: string[] }).middlewareRefs?.includes(
          "mw_master_1",
        ),
    );
    expect(refNode).toBeDefined();
    expect(refNode?.id).toMatch(/^mw_ref_/);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.source).toBe(refNode?.id);
    expect(edges[0]?.target).toBe("agent_node_1");
  });

  it("availableLLMNodes only includes master LLM nodes, excluding LLM ref nodes", () => {
    const refNode: LangGraphCanvasNode = {
      id: "llm_ref_1",
      type: LANGGRAPH_CANVAS_NODE_LLM_REF,
      position: { x: 200, y: 100 },
      data: {
        label: "GPT-4o Master (Ref)",
        refId: "llm_ref_1",
        llmRef: "llm_master_1",
      },
    };

    const nodes: LangGraphCanvasNode[] = [masterLLM, refNode, agentNode];
    const edges: LangGraphCanvasEdge[] = [];
    const setEdges = vi.fn();
    const setNodes = vi.fn();

    const { result } = renderHook(() =>
      useAgentResourceConnections({
        nodes,
        edges,
        setEdges,
        setNodes,
      }),
    );

    // Only masterLLM should be returned, NOT refNode
    expect(result.current.availableLLMNodes).toHaveLength(1);
    expect(result.current.availableLLMNodes[0]?.id).toBe("llm_master_1");
    expect(result.current.availableLLMNodes[0]?.type).toBe(LANGGRAPH_CANVAS_NODE_LLM);
  });

  it("automatically generates an LLM Ref node when dragging connection from Agent Node to Master LLM Node (reverse direction)", () => {
    let nodes: LangGraphCanvasNode[] = [masterLLM, agentNode];
    let edges: LangGraphCanvasEdge[] = [];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useCanvasConnections({
        nodes,
        edges,
        setNodes,
        setEdges,
      }),
    );

    act(() => {
      // Connect from agent node to master LLM node
      result.current.onConnect({
        source: "agent_node_1",
        target: "llm_master_1",
      });
    });

    // Should create an LLM Ref node
    const refNode = nodes.find(
      (n) =>
        n.type === LANGGRAPH_CANVAS_NODE_LLM_REF &&
        (n.data as { llmRef?: string }).llmRef === "llm_master_1",
    );
    expect(refNode).toBeDefined();

    // The edge source should point to the generated ref node, target should be agent node
    expect(edges.length).toBeGreaterThan(0);
    const connectingEdge = edges[0];
    expect(connectingEdge?.source).toBe(refNode?.id);
    expect(connectingEdge?.target).toBe("agent_node_1");
    expect(connectingEdge?.targetHandle).toBe(HANDLE_LLM_IN);

    // Agent node llmConfig should be enabled
    const updatedAgent = nodes.find((n) => n.id === "agent_node_1") as CanvasNode;
    expect(updatedAgent.data.llmConfig?.enabled).toBe(true);
    expect(updatedAgent.data.modelConfig?.model).toBe("gpt-4o");
  });

  it("reuses and updates existing LLM Ref node when connecting another Master LLM to an Agent with an existing ref node", () => {
    const existingRefNode: LangGraphCanvasNode = {
      id: "llm_ref_existing",
      type: LANGGRAPH_CANVAS_NODE_LLM_REF,
      position: { x: 200, y: 100 },
      data: {
        label: "Old Master (Ref)",
        refId: "llm_ref_existing",
        llmRef: "old_llm_master",
      },
    };

    const existingEdge: LangGraphCanvasEdge = {
      id: `xy-edge__llm_ref_existing${HANDLE_LLM_OUT}-agent_node_1${HANDLE_LLM_IN}`,
      source: "llm_ref_existing",
      sourceHandle: HANDLE_LLM_OUT,
      target: "agent_node_1",
      targetHandle: HANDLE_LLM_IN,
    };

    let nodes: LangGraphCanvasNode[] = [masterLLM, existingRefNode, agentNode];
    let edges: LangGraphCanvasEdge[] = [existingEdge];

    const setNodes = vi.fn((updater) => {
      nodes = typeof updater === "function" ? updater(nodes) : updater;
    });
    const setEdges = vi.fn((updater) => {
      edges = typeof updater === "function" ? updater(edges) : updater;
    });

    const { result } = renderHook(() =>
      useCanvasConnections({
        nodes,
        edges,
        setNodes,
        setEdges,
      }),
    );

    act(() => {
      result.current.onConnect({
        source: "llm_master_1",
        sourceHandle: HANDLE_LLM_OUT,
        target: "agent_node_1",
        targetHandle: HANDLE_LLM_IN,
      });
    });

    // Should NOT create a second ref node; should update existing ref node
    const refNodes = nodes.filter((n) => n.type === LANGGRAPH_CANVAS_NODE_LLM_REF);
    expect(refNodes).toHaveLength(1);
    expect(refNodes[0]?.id).toBe("llm_ref_existing");
    expect((refNodes[0]?.data as { llmRef?: string }).llmRef).toBe("llm_master_1");
    expect((refNodes[0]?.data as { label?: string }).label).toBe("GPT-4o Master (Ref)");

    // Only one edge should exist pointing from existing ref to agent
    expect(edges).toHaveLength(1);
    expect(edges[0]?.source).toBe("llm_ref_existing");
    expect(edges[0]?.target).toBe("agent_node_1");
  });
});

