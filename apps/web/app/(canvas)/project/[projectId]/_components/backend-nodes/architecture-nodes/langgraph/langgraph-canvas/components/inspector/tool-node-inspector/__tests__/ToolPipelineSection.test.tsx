import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { BackendEdge, BackendNode, ToolNodeData } from "@workspace/canvas";
import { ToolAddStepToolbar } from "../ToolAddStepToolbar";
import { ToolPipelineSection } from "../ToolPipelineSection";
import { ToolTestCasesSection } from "../ToolTestCasesSection";
import { ToolNodeInspector } from "../../ToolNodeInspector";
import {
  ADDABLE_TOOL_STEP_TYPES,
  buildToolExtraSources,
} from "../toolStepTypes";

interface MockBackendCanvasSlice {
  nodes: BackendNode[];
  edges: BackendEdge[];
}

// Mock heavy store / sub-hooks not under test in unit isolation
vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: <TResult,>(
    selector: (state: MockBackendCanvasSlice) => TResult,
  ): TResult => selector({ nodes: [], edges: [] }),
}));

// StepCombobox pulls @base-ui/react which hits dual-React useContext mismatch under Vitest
vi.mock(
  "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/StepCombobox",
  () => ({
    StepCombobox: ({ placeholder }: { placeholder?: string }) => (
      <div data-testid="step-combobox">{placeholder || "Select"}</div>
    ),
  }),
);

describe("toolStepTypes, ToolPipelineSection, ToolTestCasesSection & ToolNodeInspector", () => {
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

  it("renders ToolAddStepToolbar with pipeline steps only (no Prompt/Code/Agent-only steps)", () => {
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
    expect(screen.queryByText("Custom Code")).toBeNull();
    expect(screen.queryByText("LLM Agent")).toBeNull();
    expect(screen.queryByText("State Updates")).toBeNull();
    expect(ADDABLE_TOOL_STEP_TYPES).toContain("db_operation");

    fireEvent.click(screen.getByText("DB Operation"));
    expect(onAddStep).toHaveBeenCalledWith("db_operation");
  });

  it("always renders Pipeline Steps (no Code/Prompt toggle) and adds steps", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const toolData: ToolNodeData = {
      label: "Order Tool",
      toolId: "tool_order",
      name: "order_tool",
      description: "Orders",
      source: "inline",
      pipelineSteps: [],
    };

    render(
      <ToolPipelineSection
        selectedToolData={toolData}
        onUpdateTool={onUpdateTool}
        stateChannels={[]}
      />,
    );

    expect(screen.queryByText("Prompt")).toBeNull();
    expect(screen.queryByText("Code")).toBeNull();

    fireEvent.click(screen.getByText("External API Call"));

    expect(onUpdateTool).toHaveBeenCalledTimes(1);
    const updateArg = onUpdateTool.mock.calls[0]?.[0];
    expect(updateArg?.implementationMode).toBe("pipeline");
    expect(updateArg?.pipelineSteps).toHaveLength(1);
    expect(updateArg?.pipelineSteps?.[0]?.type).toBe("external_call");
  });

  it("renders sequential flow: Input Schema -> Pipeline Steps -> Output -> Test Cases", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const onDeleteTool = vi.fn<() => void>();
    const toolData: ToolNodeData = {
      label: "Order Tool",
      toolId: "tool_order",
      name: "order_tool",
      description: "Orders",
      source: "inline",
      pipelineSteps: [],
    };

    const { container } = render(
      <ToolNodeInspector
        selectedToolData={toolData}
        onDeleteTool={onDeleteTool}
        onUpdateTool={onUpdateTool}
        stateChannels={[]}
      />,
    );

    const text = container.textContent || "";
    const inputIdx = text.indexOf("Input Schema");
    const pipelineIdx = text.indexOf("Pipeline Steps");
    const outputIdx = text.indexOf("Output");
    const headlessIdx = text.indexOf("Headless Tool");
    const advancedIdx = text.indexOf("Advanced Server Config");
    const errorIdx = text.indexOf("Error Handling");
    const testIdx = text.indexOf("Test Cases");

    expect(inputIdx).toBeGreaterThan(-1);
    expect(pipelineIdx).toBeGreaterThan(inputIdx);
    expect(outputIdx).toBeGreaterThan(pipelineIdx);
    expect(headlessIdx).toBeGreaterThan(outputIdx);
    expect(advancedIdx).toBeGreaterThan(headlessIdx);
    expect(errorIdx).toBeGreaterThan(advancedIdx);
    expect(testIdx).toBeGreaterThan(errorIdx);
  });

  it("auto-generates and validates Tool test cases from inputFields", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const toolData: ToolNodeData = {
      label: "Order Tool",
      toolId: "tool_order",
      name: "order_tool",
      description: "Orders",
      source: "inline",
      inputFields: [
        { id: "f1", name: "orderId", type: "string", required: true },
      ],
      pipelineSteps: [],
    };

    render(
      <ToolTestCasesSection
        selectedToolData={toolData}
        onUpdateTool={onUpdateTool}
      />,
    );

    fireEvent.click(screen.getByText("Auto-Generate"));
    expect(onUpdateTool).toHaveBeenCalledTimes(1);
    const updated = onUpdateTool.mock.calls[0]?.[0];
    expect(updated?.testCases).toHaveLength(2);
    expect(updated?.testCases?.[0]?.name).toContain("Happy Path");
    expect(updated?.testCases?.[1]?.expectError).toBe(true);
  });
});
