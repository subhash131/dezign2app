// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import type { LangGraphCanvasNode, LangGraphCanvasEdge } from "@workspace/canvas";
import type { SimulationTraceEntry } from "@/lib/simulation/types";
import type { TraceViewMode, BatchFormatMode } from "../types";
import { TraceStepItem } from "./TraceStepItem";

describe("TraceStepItem used vs unused tools visibility", () => {
  const nodes: LangGraphCanvasNode[] = [
    {
      id: "tool_add",
      type: "langgraph_tool",
      position: { x: 0, y: 0 },
      data: { label: "add", toolId: "tool_add", name: "add", description: "Add", source: "inline" },
    },
    {
      id: "tool_sub",
      type: "langgraph_tool",
      position: { x: 0, y: 50 },
      data: { label: "subtract", toolId: "tool_sub", name: "subtract", description: "Sub", source: "inline" },
    },
    {
      id: "tool_ref_agentNode",
      type: "langgraph_tool_ref",
      position: { x: 100, y: 0 },
      data: { label: "tool_ref_agentNode", refId: "tool_ref_agentNode", toolRefs: ["tool_add", "tool_sub"] },
    },
    {
      id: "agentNode",
      type: "langgraph_node",
      position: { x: 250, y: 0 },
      data: {
        label: "agentNode",
        name: "agentNode",
        systemPrompt: "Calculator agent",
        llmConfig: { enabled: true },
      },
    },
  ];

  const edges: LangGraphCanvasEdge[] = [
    {
      id: "e_tools",
      source: "tool_ref_agentNode",
      sourceHandle: "tool_out",
      target: "agentNode",
      targetHandle: "tools_in",
    },
  ];

  it("shows used vs unused tools without counting langgraph_tool_ref as a tool", () => {
    const step: SimulationTraceEntry = {
      id: "trace_1",
      kind: "step",
      label: "agentNode",
      status: "completed",
      nodeId: "agentNode",
      output: {
        response: "3",
        tools: [
          { id: "tool_add", name: "add", source: "inline", used: true, callCount: 1 },
          { id: "tool_sub", name: "subtract", source: "inline", used: false, callCount: 0 },
        ],
        toolCalls: [
          {
            id: "call_1",
            toolId: "tool_add",
            name: "add",
            args: { a: 1, b: 2 },
            result: 3,
            status: "success",
            durationMs: 4,
          },
        ],
      },
    };

    const traceNodeViews: Record<number, TraceViewMode> = {};
    const setTraceNodeViews = vi.fn((updater) => {
      if (typeof updater === "function") {
        Object.assign(traceNodeViews, updater(traceNodeViews));
      }
    });

    const { rerender } = render(
      <TraceStepItem
        step={step}
        idx={0}
        nodes={nodes}
        edges={edges}
        expandedTraceNodes={{}}
        setExpandedTraceNodes={vi.fn()}
        traceNodeViews={traceNodeViews}
        setTraceNodeViews={setTraceNodeViews}
        batchFormatViews={{}}
        setBatchFormatViews={vi.fn() as React.Dispatch<React.SetStateAction<Record<number, BatchFormatMode>>>}
        expandedBatchRaw={{}}
        expandedLogDetails={{}}
        setExpandedLogDetails={vi.fn()}
        provider="custom"
        modelName="auto/coding:free"
      />,
    );

    expect(screen.getByText("1/2 Tools Used")).toBeInTheDocument();
    expect(screen.getByText("Tools (1 used · 1 unused)")).toBeInTheDocument();
    expect(screen.queryByText(/tool_ref_agentNode/)).not.toBeInTheDocument();
    expect(screen.getByText("unused")).toBeInTheDocument();

    const toolsTab = screen.getByRole("button", { name: /Tools \(1\/2\)/i });
    fireEvent.click(toolsTab);

    rerender(
      <TraceStepItem
        step={step}
        idx={0}
        nodes={nodes}
        edges={edges}
        expandedTraceNodes={{}}
        setExpandedTraceNodes={vi.fn()}
        traceNodeViews={{ 0: "tools" }}
        setTraceNodeViews={setTraceNodeViews}
        batchFormatViews={{}}
        setBatchFormatViews={vi.fn() as React.Dispatch<React.SetStateAction<Record<number, BatchFormatMode>>>}
        expandedBatchRaw={{}}
        expandedLogDetails={{}}
        setExpandedLogDetails={vi.fn()}
        provider="custom"
        modelName="auto/coding:free"
      />,
    );

    expect(screen.getByText("Used Tools (1)")).toBeInTheDocument();
    expect(screen.getByText("Unused Tools (1)")).toBeInTheDocument();
    expect(screen.getByText('{"a":1,"b":2}')).toBeInTheDocument();
  });
});
