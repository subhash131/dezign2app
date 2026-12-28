import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type {
  BackendEdge,
  BackendNode,
  ToolNodeData,
} from "@workspace/canvas";
import { ToolAddStepToolbar } from "../ToolAddStepToolbar";
import { ToolPipelineSection } from "../ToolPipelineSection";
import {
  ADDABLE_TOOL_STEP_TYPES,
  buildToolExtraSources,
  resolveEffectiveToolMode,
} from "../toolStepTypes";

interface MockBackendCanvasSlice {
  nodes: BackendNode[];
  edges: BackendEdge[];
}

// Mock heavy pipeline-step-editor / canvas store dependencies for isolated UI unit tests
vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: <TResult,>(
    selector: (state: MockBackendCanvasSlice) => TResult,
  ): TResult => selector({ nodes: [], edges: [] }),
}));

describe("toolStepTypes & ToolPipelineSection", () => {
  it("builds Tool Input (input) as req_body extraSource from inputFields or inputSchema", () => {
    const sourcesFromFields = buildToolExtraSources(
      [{ id: "f1", name: "customer_id", type: "string", required: true }],
      undefined,
      [{ key: "messages", type: "messages", reducer: "append" }],
    );

    expect(sourcesFromFields).toHaveLength(2);
    expect(sourcesFromFields[0]).toMatchObject({
      id: "tool_input",
      kind: "req_body",
      rootVariableName: "input",
    });
    expect(sourcesFromFields[0]?.paths[0]?.path).toBe("customerId");
    expect(sourcesFromFields[1]?.kind).toBe("state");

    const sourcesFromJson = buildToolExtraSources(
      undefined,
      JSON.stringify({
        type: "object",
        properties: { search_query: { type: "string" } },
      }),
      [],
    );
    expect(sourcesFromJson[0]?.paths[0]?.path).toBe("searchQuery");
  });

  it("defaults new inline tools to pipeline mode while preserving legacy code/prompt tools", () => {
    const base: ToolNodeData = {
      label: "Tool",
      toolId: "tool_1",
      name: "my_tool",
      description: "",
      source: "inline",
    };

    expect(resolveEffectiveToolMode(base)).toBe("pipeline");
    expect(
      resolveEffectiveToolMode({ ...base, functionBody: "return 42;" }),
    ).toBe("code");
    expect(
      resolveEffectiveToolMode({ ...base, prompt: "Look up user" }),
    ).toBe("natural_language");
  });

  it("renders ToolAddStepToolbar without Agent-only LLM or State Updates buttons", () => {
    const onAddStep = vi.fn();
    render(
      <ToolAddStepToolbar stepCount={0} steps={[]} onAddStep={onAddStep} />,
    );

    expect(screen.getByText("DB Operation")).toBeDefined();
    expect(screen.getByText("Redis")).toBeDefined();
    expect(screen.getByText("Storage")).toBeDefined();
    expect(screen.getByText("External API Call")).toBeDefined();
    expect(screen.getByText("Service Call")).toBeDefined();
    expect(screen.getByText("Transformer")).toBeDefined();
    expect(screen.getByText("If / Else")).toBeDefined();
    expect(screen.getByText("Custom Code")).toBeDefined();
    expect(screen.queryByText("LLM Agent")).toBeNull();
    expect(screen.queryByText("State Updates")).toBeNull();
    expect(ADDABLE_TOOL_STEP_TYPES).toContain("db_operation");

    fireEvent.click(screen.getByText("DB Operation"));
    expect(onAddStep).toHaveBeenCalledWith("db_operation");
  });

  it("adds a pipeline step when clicking a step button inside ToolPipelineSection", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const setBodyText = vi.fn<(val: string) => void>();
    const toolData: ToolNodeData = {
      label: "Order Tool",
      toolId: "tool_order",
      name: "order_tool",
      description: "Orders",
      source: "inline",
      implementationMode: "pipeline",
      pipelineSteps: [],
    };

    render(
      <ToolPipelineSection
        selectedToolData={toolData}
        onUpdateTool={onUpdateTool}
        stateChannels={[]}
        bodyText=""
        setBodyText={setBodyText}
      />,
    );

    fireEvent.click(screen.getByText("External API Call"));

    expect(onUpdateTool).toHaveBeenCalledTimes(1);
    const updateArg = onUpdateTool.mock.calls[0]?.[0];
    expect(updateArg?.implementationMode).toBe("pipeline");
    expect(updateArg?.pipelineSteps).toHaveLength(1);
    expect(updateArg?.pipelineSteps?.[0]?.type).toBe("external_call");
  });
});
