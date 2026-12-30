import { describe, it, expect } from "vitest";
import { validateGraphConnectivity } from "../graphValidation";
import type { LangGraphCanvasNode, LangGraphCanvasEdge } from "@workspace/canvas";

describe("validateGraphConnectivity", () => {
  it("returns no errors for a valid linear graph (START -> Agent -> END)", () => {
    const nodes = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "agent_1", type: "langgraph_agent", position: { x: 100, y: 0 }, data: { label: "Chat Agent" } },
      { id: "END", type: "end", position: { x: 200, y: 0 }, data: { label: "END" } },
    ] as LangGraphCanvasNode[];

    const edges = [
      { id: "e1", source: "START", target: "agent_1" },
      { id: "e2", source: "agent_1", target: "END" },
    ] as LangGraphCanvasEdge[];

    const errors = validateGraphConnectivity({ nodes, edges });
    expect(errors.size).toBe(0);
  });

  it("flags a completely disconnected agent node even if resource edges (LLM/Tool) are attached", () => {
    const nodes = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "llm_1", type: "langgraph_llm", position: { x: 0, y: 100 }, data: { label: "GPT-4o" } },
      { id: "agent_1", type: "langgraph_agent", position: { x: 100, y: 0 }, data: { label: "Orphan Agent" } },
      { id: "END", type: "end", position: { x: 200, y: 0 }, data: { label: "END" } },
    ] as LangGraphCanvasNode[];

    const edges = [
      { id: "e_res", source: "llm_1", target: "agent_1", targetHandle: "llm_in", sourceHandle: "llm_out" },
    ] as LangGraphCanvasEdge[];

    const errors = validateGraphConnectivity({ nodes, edges });
    expect(errors.size).toBe(1);
    const err = errors.get("agent_1");
    expect(err?.type).toBe("disconnected");
    expect(err?.missingIn).toBe(true);
    expect(err?.missingOut).toBe(true);
  });

  it("flags an agent node that connects to END but is unreachable from START", () => {
    const nodes = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "agent_1", type: "langgraph_node", position: { x: 100, y: 0 }, data: { label: "Unreachable Agent" } },
      { id: "END", type: "end", position: { x: 200, y: 0 }, data: { label: "END" } },
    ] as LangGraphCanvasNode[];

    const edges = [
      { id: "e1", source: "agent_1", target: "END" },
    ] as LangGraphCanvasEdge[];

    const errors = validateGraphConnectivity({ nodes, edges });
    const err = errors.get("agent_1");
    expect(err?.type).toBe("unreachable_from_start");
    expect(err?.missingIn).toBe(true);
    expect(err?.missingOut).toBe(false);
  });

  it("flags a dead-end agent node reachable from START with no path to END", () => {
    const nodes = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "agent_1", type: "langgraph_agent", position: { x: 100, y: 0 }, data: { label: "Dead End Agent" } },
      { id: "END", type: "end", position: { x: 200, y: 0 }, data: { label: "END" } },
    ] as LangGraphCanvasNode[];

    const edges = [
      { id: "e1", source: "START", target: "agent_1" },
    ] as LangGraphCanvasEdge[];

    const errors = validateGraphConnectivity({ nodes, edges });
    const err = errors.get("agent_1");
    expect(err?.type).toBe("cannot_reach_end");
    expect(err?.missingIn).toBe(false);
    expect(err?.missingOut).toBe(true);
  });

  it("resolves AgentRef loop nodes when checking reachability to END", () => {
    const nodes = [
      { id: "START", type: "start", position: { x: 0, y: 0 }, data: { label: "START" } },
      { id: "agent_1", type: "langgraph_agent", position: { x: 100, y: 0 }, data: { label: "Agent A" } },
      { id: "agent_2", type: "langgraph_agent", position: { x: 200, y: 0 }, data: { label: "Agent B" } },
      { id: "agent_ref_1", type: "langgraph_agent_ref", position: { x: 300, y: 0 }, data: { label: "Agent A Ref", agentRef: "agent_1" } },
      { id: "END", type: "end", position: { x: 400, y: 0 }, data: { label: "END" } },
    ] as LangGraphCanvasNode[];

    // START -> agent_1 -> agent_2 -> agent_ref_1 (back to agent_1), and agent_1 -> END
    const edges = [
      { id: "e1", source: "START", target: "agent_1" },
      { id: "e2", source: "agent_1", target: "agent_2" },
      { id: "e3", source: "agent_2", target: "agent_ref_1" },
      { id: "e4", source: "agent_1", target: "END" },
    ] as LangGraphCanvasEdge[];

    const errors = validateGraphConnectivity({ nodes, edges });
    expect(errors.size).toBe(0);
  });

  it("ignores definition nodes (llm, tool, middleware, memory, state)", () => {
    const nodes = [
      { id: "STATE_GLOBAL", type: "state_global", position: { x: 0, y: 0 }, data: { label: "State" } },
      { id: "llm_1", type: "langgraph_llm", position: { x: 0, y: 100 }, data: { label: "LLM" } },
      { id: "tool_1", type: "langgraph_tool", position: { x: 0, y: 200 }, data: { label: "Tool" } },
      { id: "mw_1", type: "langgraph_middleware", position: { x: 0, y: 300 }, data: { label: "MW" } },
      { id: "CHECKPOINTER", type: "langgraph_memory", position: { x: 0, y: 400 }, data: { label: "Memory" } },
    ] as LangGraphCanvasNode[];

    const errors = validateGraphConnectivity({ nodes, edges: [] });
    expect(errors.size).toBe(0);
  });
});
