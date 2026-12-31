import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { BackendEdge, BackendNode, ToolNodeData } from "@workspace/canvas";
import { ToolAddStepToolbar } from "../ToolAddStepToolbar";
import { ToolCoreConfigSection } from "../ToolCoreConfigSection";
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
vi.mock("@/lib/stores/backendCanvasStore", () => {
  const state: MockBackendCanvasSlice = { nodes: [], edges: [] };
  const useBackendCanvasStore = (<TResult,>(
    selector: (slice: MockBackendCanvasSlice) => TResult,
  ): TResult => selector(state)) as unknown as {
    <TResult>(selector: (slice: MockBackendCanvasSlice) => TResult): TResult;
    getState: () => MockBackendCanvasSlice;
  };
  useBackendCanvasStore.getState = () => state;
  return {
    useBackendCanvasStore,
    getCombinedCanvasNodes: () => state.nodes,
  };
});

// StepCombobox pulls @base-ui/react which hits dual-React useContext mismatch under Vitest
vi.mock("@workspace/ui/components/combobox", () => ({
  Combobox: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="step-combobox">{children}</div>
  ),
  ComboboxInput: ({ placeholder }: { placeholder?: string }) => (
    <input placeholder={placeholder || "Select"} readOnly />
  ),
  ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxList: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxItem: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxEmpty: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  ComboboxCollection: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock(
  "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/StepCombobox",
  () => ({
    StepCombobox: ({
      value,
      options,
      placeholder,
    }: {
      value?: string;
      options?: Array<{ value: string; label: string }>;
      placeholder?: string;
    }) => {
      const selected = options?.find((opt) => opt.value === value);
      return (
        <div data-testid="step-combobox">
          {selected?.label || value || placeholder || "Select"}
        </div>
      );
    },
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
    expect(sourcesFromFields[0]?.paths[0]?.path).toBe("customer_id");
    expect(sourcesFromFields[1]?.kind).toBe("state");

    const sourcesFromJson = buildToolExtraSources(
      undefined,
      JSON.stringify({
        type: "object",
        properties: { search_query: { type: "string" } },
      }),
      [],
    );
    expect(sourcesFromJson[0]?.paths[0]?.path).toBe("search_query");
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
    expect(updateArg?.implementationMode).toBeUndefined();
    expect(updateArg?.pipelineSteps).toHaveLength(1);
    expect(updateArg?.pipelineSteps?.[0]?.type).toBe("external_call");
  });

  it("renders ToolCoreConfigSection without legacy Source, Endpoint URL, or MCP fields", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    render(
      <ToolCoreConfigSection
        selectedToolData={{
          label: "Order Tool",
          toolId: "tool_order",
          name: "order_tool",
          description: "Orders",
        }}
        onUpdateTool={onUpdateTool}
        nodes={[]}
      />,
    );

    expect(screen.getByText("Name (snake_case)")).toBeDefined();
    expect(screen.getByText("Description")).toBeDefined();
    expect(screen.queryByText("Source")).toBeNull();
    expect(screen.queryByText("Inline Code")).toBeNull();
    expect(screen.queryByText("MCP Server")).toBeNull();
    expect(screen.queryByText("API Endpoint")).toBeNull();
    expect(screen.queryByText("Endpoint URL")).toBeNull();
    expect(screen.queryByText("MCP Connection ID")).toBeNull();
    expect(screen.queryByText("Remote Tool Name")).toBeNull();
  });

  it("displays Unconfigured Inputs warning banner when a tool pipeline step is missing required inputs", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const toolData: ToolNodeData = {
      label: "DB Tool",
      toolId: "tool_db",
      name: "db_tool",
      description: "Queries DB",
      pipelineSteps: [
        {
          id: "step_db_unconfigured",
          type: "db_operation",
          label: "dbOperation1",
          name: "dbOperation1",
          outputVariable: "dbResult1",
          inputBindings: [],
        },
      ],
    };

    render(
      <ToolPipelineSection
        selectedToolData={toolData}
        onUpdateTool={onUpdateTool}
        stateChannels={[]}
      />,
    );

    expect(screen.getByText("Unconfigured Inputs")).toBeDefined();
    expect(
      screen.getByText(
        "Pipeline has steps with unconfigured input variables. Map all required inputs below.",
      ),
    ).toBeDefined();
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

  it("renders TransformerStepSection instead of raw custom code for linked transform steps", () => {
    const onUpdateTool = vi.fn<(changes: Partial<ToolNodeData>) => void>();
    const toolData: ToolNodeData = {
      label: "add",
      toolId: "tool_calc_add",
      name: "add",
      description: "Add two numbers",
      source: "inline",
      implementationMode: "pipeline",
      inputFields: [
        { id: "f1", name: "a", type: "number", required: true },
        { id: "f2", name: "b", type: "number", required: true },
      ],
      pipelineSteps: [
        {
          id: "step_add",
          type: "transform",
          label: "addNumbers",
          name: "addNumbers",
          transformerNodeId: "tr_add",
          functionRef: {
            name: "addNumbers",
            importPath: "@workspace/transformers",
            isGlobal: true,
          },
          outputVariable: "sumResult",
          inputBindings: [
            { argName: "a", source: { kind: "req_body", field: "a" } },
            { argName: "b", source: { kind: "req_body", field: "b" } },
          ],
        },
      ],
    };

    render(
      <ToolPipelineSection
        selectedToolData={toolData}
        onUpdateTool={onUpdateTool}
        stateChannels={[]}
      />,
    );

    expect(screen.getByText("Data Transformer Function")).toBeDefined();
    expect(screen.queryByText("Custom Transform Body")).toBeNull();
    // Should resolve req_body bindings to Tool Input (input), NOT Request Body (body)
    expect(
      screen.queryByText("Input variables for this step are not configured. Map the arguments below."),
    ).toBeNull();
    expect(screen.queryByText("Request Body (body)")).toBeNull();
    expect(screen.getAllByText("Tool Input (input)").length).toBeGreaterThanOrEqual(2);
  });
});
