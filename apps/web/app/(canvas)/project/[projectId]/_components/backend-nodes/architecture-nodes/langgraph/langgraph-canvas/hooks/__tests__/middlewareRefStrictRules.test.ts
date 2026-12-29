import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCanvasConnections } from "../useCanvasConnections";
import { useAgentResourceConnections } from "../useAgentResourceConnections";
import { buildGraphData } from "../utils/serializer";
import { buildInitialNodes, buildInitialEdges } from "../utils/initializers";
import { buildContext } from "@/lib/compiler/langgraph/typescript/v1/context";
import { isDuplicateMiddlewareName } from "../utils/middlewareRefHelpers";
import { isDuplicateToolName } from "../utils/toolRefHelpers";
import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  MiddlewareNode,
  LangGraphMiddlewareRefNode,
  CanvasNode,
  StepNode,
} from "@workspace/canvas";
import {
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
  LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
  LANGGRAPH_CANVAS_NODE_NODE,
  LANGGRAPH_CANVAS_NODE_STEP,
  STEP_TYPE_ROUTER,
  HANDLE_MIDDLEWARE_IN,
  HANDLE_MIDDLEWARE_OUT,
  NODE_ID_START,
  DEFAULT_LLM_PROVIDER,
  DEFAULT_LLM_MODEL,
  DEFAULT_LANGGRAPH_INPUT_CHANNELS,
  DEFAULT_LANGGRAPH_STATE_CHANNELS,
  DEFAULT_LANGGRAPH_MEMORY_CONFIG,
  getMiddlewareRefIds,
} from "../../constants";

function makeMiddleware(id: string, name: string): MiddlewareNode {
  return {
    id,
    type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE,
    position: { x: 100, y: 100 },
    data: {
      label: name,
      middlewareId: id,
      name,
      type: "rate_limit",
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

function makeMiddlewareRef(
  id: string,
  middlewareRefs: string[] = [],
  legacyMiddlewareRef?: string,
): LangGraphMiddlewareRefNode {
  return {
    id,
    type: LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    position: { x: 350, y: 100 },
    data: {
      label: "Middleware Ref",
      refId: id,
      middlewareRefs,
      ...(legacyMiddlewareRef ? { middlewareRef: legacyMiddlewareRef } : {}),
    },
  };
}

describe("Strict Middleware -> MiddlewareRef -> Agent Connection Rules & Multi-Middleware List", () => {
  it("blocks direct MiddlewareNode -> AgentNode connections and allows MiddlewareNode -> MiddlewareRefNode -> AgentNode", () => {
    const mw1 = makeMiddleware("mw_1", "rate_limit");
    const mw2 = makeMiddleware("mw_2", "audit_log");
    const mwRef = makeMiddlewareRef("mw_ref_1", []);
    const mwRef2 = makeMiddlewareRef("mw_ref_2", []);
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
      mw1,
      mw2,
      mwRef,
      mwRef2,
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

    // 1. Master Middleware -> Agent MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "mw_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(false);

    act(() => {
      result.current.onConnect({
        source: "mw_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      });
    });
    expect(edges).toHaveLength(0);

    // 2. MiddlewareRef -> another MiddlewareRef MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "mw_ref_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_2",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(false);

    // 3. MiddlewareRef -> Router MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "mw_ref_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "router_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(false);

    // 4. Master Middleware 1 -> MiddlewareRef MUST succeed and add mw_1 to list
    expect(
      result.current.isValidConnection({
        source: "mw_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "mw_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      });
    });

    rerender();

    let updatedRef = nodes.find(
      (n) => n.id === "mw_ref_1",
    ) as LangGraphMiddlewareRefNode;
    expect(getMiddlewareRefIds(updatedRef.data)).toEqual(["mw_1"]);

    // 5. Duplicate Master Middleware 1 -> same MiddlewareRef MUST be rejected
    expect(
      result.current.isValidConnection({
        source: "mw_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(false);

    // 6. Master Middleware 2 -> same MiddlewareRef MUST succeed and append to list
    expect(
      result.current.isValidConnection({
        source: "mw_2",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "mw_2",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "mw_ref_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      });
    });

    rerender();

    updatedRef = nodes.find(
      (n) => n.id === "mw_ref_1",
    ) as LangGraphMiddlewareRefNode;
    expect(getMiddlewareRefIds(updatedRef.data)).toEqual(["mw_1", "mw_2"]);
    expect(updatedRef.data.label).toBe("Middleware Ref");

    // 7. MiddlewareRef -> AgentNode MUST succeed
    expect(
      result.current.isValidConnection({
        source: "mw_ref_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      }),
    ).toBe(true);

    act(() => {
      result.current.onConnect({
        source: "mw_ref_1",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      });
    });

    expect(edges).toHaveLength(1);
    expect(edges[0]?.source).toBe("mw_ref_1");
    expect(edges[0]?.target).toBe("agent_1");
    expect(edges[0]?.targetHandle).toBe(HANDLE_MIDDLEWARE_IN);
  });

  it("appends multiple middlewares into a single unshared MiddlewareRefNode via useAgentResourceConnections", () => {
    const mw1 = makeMiddleware("mw_1", "rate_limit");
    const mw2 = makeMiddleware("mw_2", "pii_guard");
    const mw3 = makeMiddleware("mw_3", "audit_log");
    const agent = makeAgent("agent_1");

    let nodes: LangGraphCanvasNode[] = [mw1, mw2, mw3, agent];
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

    act(() => {
      result.current.handleAddMiddlewareRefForAgent("agent_1", "mw_1");
    });
    rerender();

    let refNodes = nodes.filter(
      (n): n is LangGraphMiddlewareRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(getMiddlewareRefIds(refNodes[0]!.data)).toEqual(["mw_1"]);
    expect(edges).toHaveLength(1);

    const refId = refNodes[0]!.id;

    act(() => {
      result.current.handleAddMiddlewareRefForAgent("agent_1", "mw_2");
    });
    rerender();
    act(() => {
      result.current.handleToggleMiddlewareForAgent("agent_1", "mw_3", true);
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphMiddlewareRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(refNodes[0]!.id).toBe(refId);
    expect(getMiddlewareRefIds(refNodes[0]!.data)).toEqual([
      "mw_1",
      "mw_2",
      "mw_3",
    ]);
    expect(edges).toHaveLength(1);

    // Remove one middleware from the list -> keeps the other 2
    act(() => {
      result.current.handleRemoveMiddlewareRefForAgent(refId, "mw_2");
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphMiddlewareRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );
    expect(refNodes).toHaveLength(1);
    expect(getMiddlewareRefIds(refNodes[0]!.data)).toEqual(["mw_1", "mw_3"]);
    expect(edges).toHaveLength(1);

    // Remove remaining middlewares -> cleans up the empty MiddlewareRefNode and edge
    act(() => {
      result.current.handleRemoveMiddlewareRefForAgent(refId, "mw_1");
    });
    rerender();
    act(() => {
      result.current.handleRemoveMiddlewareRefForAgent(refId, "mw_3");
    });
    rerender();

    refNodes = nodes.filter(
      (n): n is LangGraphMiddlewareRefNode =>
        n.type === LANGGRAPH_CANVAS_NODE_MIDDLEWARE_REF,
    );
    expect(refNodes).toHaveLength(0);
    expect(edges).toHaveLength(0);
  });

  it("serializes, re-hydrates, and compiles multi-middleware MiddlewareRef nodes", () => {
    const mw1 = makeMiddleware("mw_1", "rateLimit");
    const mw2 = makeMiddleware("mw_2", "piiGuard");
    const mwRef = makeMiddlewareRef("mw_ref_bundle", ["mw_1", "mw_2"]);
    const agent = makeAgent("agent_1");
    const nodes: LangGraphCanvasNode[] = [mw1, mw2, mwRef, agent];
    const edges: LangGraphCanvasEdge[] = [
      {
        id: "e_mw_ref",
        source: "mw_ref_bundle",
        sourceHandle: HANDLE_MIDDLEWARE_OUT,
        target: "agent_1",
        targetHandle: HANDLE_MIDDLEWARE_IN,
      },
      {
        id: "e_start",
        source: NODE_ID_START,
        target: "agent_1",
      },
    ];

    const serialized = buildGraphData({
      nodes,
      edges,
      inputChannels: DEFAULT_LANGGRAPH_INPUT_CHANNELS,
      stateChannels: DEFAULT_LANGGRAPH_STATE_CHANNELS,
      memoryConfig: DEFAULT_LANGGRAPH_MEMORY_CONFIG,
      data: { label: "Multi Middleware Graph" },
    });

    expect(serialized.customMiddlewareRefNodes).toHaveLength(1);
    expect(serialized.customMiddlewareRefNodes?.[0]?.middlewareRefs).toEqual([
      "mw_1",
      "mw_2",
    ]);

    const rehydratedNodes = buildInitialNodes(serialized);
    const rehydratedRef = rehydratedNodes.find(
      (n) => n.id === "mw_ref_bundle",
    ) as LangGraphMiddlewareRefNode;
    expect(rehydratedRef).toBeDefined();
    expect(getMiddlewareRefIds(rehydratedRef.data)).toEqual(["mw_1", "mw_2"]);
    const rehydratedEdges = buildInitialEdges(serialized, rehydratedNodes);
    expect(
      rehydratedEdges.some(
        (e) =>
          e.source === "mw_ref_bundle" &&
          e.target === "agent_1" &&
          e.targetHandle === HANDLE_MIDDLEWARE_IN,
      ),
    ).toBe(true);

    const ctx = buildContext({
      graphLabel: "Multi Middleware Graph",
      stateChannels: DEFAULT_LANGGRAPH_STATE_CHANNELS,
      inputChannels: DEFAULT_LANGGRAPH_INPUT_CHANNELS,
      nodes,
      edges,
    });
    expect(ctx.agentMiddlewareMap.get("agent_1")).toEqual(["mw_1", "mw_2"]);
  });

  it("detects duplicate tool and middleware names case-insensitively without auto-numbering", () => {
    const existing: LangGraphCanvasNode[] = [
      makeMiddleware("mw_1", "middleware"),
      makeMiddleware("mw_2", "Rate_Limit"),
      {
        id: "tool_1",
        type: "langgraph_tool",
        position: { x: 100, y: 100 },
        data: {
          label: "my_tool",
          toolId: "tool_1",
          name: "my_tool",
          description: "desc",
          source: "inline",
        },
      },
    ];

    expect(isDuplicateMiddlewareName("middleware", existing)).toBe(true);
    expect(isDuplicateMiddlewareName("MIDDLEWARE", existing)).toBe(true);
    expect(isDuplicateMiddlewareName("rate_limit", existing)).toBe(true);
    expect(isDuplicateMiddlewareName("audit_log", existing)).toBe(false);
    expect(isDuplicateMiddlewareName("middleware", existing, "mw_1")).toBe(
      false,
    );

    expect(isDuplicateToolName("my_tool", existing)).toBe(true);
    expect(isDuplicateToolName("MY_TOOL", existing)).toBe(true);
    expect(isDuplicateToolName("other_tool", existing)).toBe(false);
    expect(isDuplicateToolName("my_tool", existing, "tool_1")).toBe(false);
  });
});
