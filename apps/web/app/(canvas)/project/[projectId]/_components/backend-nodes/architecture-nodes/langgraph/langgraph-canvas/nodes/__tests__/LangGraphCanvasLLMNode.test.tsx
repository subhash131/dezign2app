import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mockSetNodes = vi.fn();
const mockSetEdges = vi.fn();
vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className }: { id?: string; className?: string }) => (
    <div data-testid={`handle-${id}`} className={className} />
  ),
  Position: { Right: "right" },
  useReactFlow: () => ({
    setNodes: mockSetNodes,
    setEdges: mockSetEdges,
  }),
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <div data-testid="mock-select" data-value={value}>
      <button
        data-testid="select-custom-trigger"
        onClick={() => onValueChange?.("__custom__")}
      >
        Trigger Custom
      </button>
      <button
        data-testid="select-preset-trigger"
        onClick={() => onValueChange?.("openai/gpt-oss-20b")}
      >
        Trigger 20b
      </button>
      {children}
    </div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectLabel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children: React.ReactNode; value: string }) => (
    <div data-testid={`item-${value}`}>{children}</div>
  ),
  SelectSeparator: () => <hr />,
}));

vi.mock("@/lib/utils/localEnvSync", () => ({
  saveLocalEnvVariable: vi.fn().mockResolvedValue({ success: true }),
  getLocalEnvVariable: vi.fn().mockReturnValue(""),
  fetchLocalEnvVariable: vi.fn().mockResolvedValue(""),
}));

const mockStoreUpdateNode = vi.fn();
const mockStoreState = {
  nodes: [] as Array<{ id: string; type: string; data: Record<string, unknown> }>,
  edges: [] as Array<{ id: string; source: string; target: string }>,
  endpoints: [] as Array<{ id: string; nodeId: string; pipelineSteps?: unknown[] }>,
  updateNode: mockStoreUpdateNode,
};

vi.mock("@/lib/stores/backendCanvasStore", () => ({
  useBackendCanvasStore: {
    getState: () => mockStoreState,
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import { LangGraphCanvasLLMNode } from "../LangGraphCanvasLLMNode";
import { LLMNodeInspector } from "../../components/inspector/LLMNodeInspector";
import {
  LANGGRAPH_CANVAS_NODE_LLM,
  LANGGRAPH_CANVAS_NODE_LLM_REF,
} from "../../constants";
import type { LangGraphLLMNodeData } from "@workspace/canvas";

describe("LangGraphCanvasLLMNode - Custom LLM Model Configuration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createProps = (
    data: Partial<LangGraphLLMNodeData> = {},
  ): React.ComponentProps<typeof LangGraphCanvasLLMNode> => ({
    id: "llm_1",
    data: {
      label: "LLM Config",
      llmId: "llm_1",
      provider: "groq",
      model: "openai/gpt-oss-120b",
      ...data,
    },
    selected: false,
  });

  it("renders preset model selection by default for Groq", () => {
    render(<LangGraphCanvasLLMNode {...createProps()} />);

    expect(screen.getByText("Model Identifier")).toBeInTheDocument();
    expect(screen.getByText("Custom")).toBeInTheDocument();
    expect(screen.getAllByTitle("Configure custom model").length).toBeGreaterThan(0);
  });

  it("keeps API key password input blank by default", () => {
    render(<LangGraphCanvasLLMNode {...createProps()} />);

    const passwordInput = screen.getByPlaceholderText(/Bearer sk-... or secret token/i);
    expect(passwordInput).toHaveValue("");
  });

  it("switches to custom model input when clicking the Custom button", () => {
    render(<LangGraphCanvasLLMNode {...createProps()} />);

    const customBtn = screen.getByText("Custom");
    fireEvent.click(customBtn);

    const input = screen.getByPlaceholderText(/custom-model/i);
    expect(input).toBeInTheDocument();
    expect(screen.getAllByText("Presets").length).toBeGreaterThan(0);
  });

  it("switches to custom model mode when selecting Custom Model... in dropdown", () => {
    render(<LangGraphCanvasLLMNode {...createProps()} />);

    const triggerBtns = screen.getAllByTestId("select-custom-trigger");
    const targetBtn = triggerBtns[triggerBtns.length - 1];
    if (!targetBtn) throw new Error("Trigger button not found");
    fireEvent.click(targetBtn);

    const input = screen.getByPlaceholderText(/custom-model/i);
    expect(input).toBeInTheDocument();
  });

  it("updates model when typing into the custom model input", () => {
    render(<LangGraphCanvasLLMNode {...createProps({ model: "openai/gpt-oss-120b" })} />);

    const customBtn = screen.getByText("Custom");
    fireEvent.click(customBtn);

    const input = screen.getByPlaceholderText(/custom-model/i);
    fireEvent.change(input, { target: { value: "llama-3.3-70b-versatile" } });
    fireEvent.blur(input);

    expect(mockSetNodes).toHaveBeenCalled();
    const updater = mockSetNodes.mock.calls[mockSetNodes.mock.calls.length - 1]?.[0];
    const updated = updater?.([
      { id: "llm_1", type: LANGGRAPH_CANVAS_NODE_LLM, data: { model: "openai/gpt-oss-120b" } },
    ]);
    expect(updated?.[0]?.data.model).toBe("llama-3.3-70b-versatile");
  });

  it("automatically enters custom mode if the model is not in provider presets", () => {
    render(<LangGraphCanvasLLMNode {...createProps({ model: "deepseek-r1-distill-llama-70b" })} />);

    const input = screen.getByDisplayValue("deepseek-r1-distill-llama-70b");
    expect(input).toBeInTheDocument();
    expect(screen.getAllByText("Presets").length).toBeGreaterThan(0);
  });

  it("switches back to preset mode when clicking Presets button", () => {
    render(<LangGraphCanvasLLMNode {...createProps({ model: "deepseek-r1-distill-llama-70b" })} />);

    const presetsBtn = screen.getByTitle("Switch back to preset models");
    fireEvent.click(presetsBtn);

    expect(mockSetNodes).toHaveBeenCalled();
    const updater = mockSetNodes.mock.calls[mockSetNodes.mock.calls.length - 1]?.[0];
    const updated = updater?.([
      { id: "llm_1", type: LANGGRAPH_CANVAS_NODE_LLM, data: { model: "deepseek-r1-distill-llama-70b" } },
    ]);
    expect(updated?.[0]?.data.model).toBe("openai/gpt-oss-120b");
  });

  it("renders delete button even when onDeleteLLM is undefined and deletes node on click", () => {
    render(<LangGraphCanvasLLMNode {...createProps({ onDeleteLLM: undefined })} />);

    const deleteBtn = screen.getByTitle("Delete LLM");
    expect(deleteBtn).toBeInTheDocument();

    fireEvent.click(deleteBtn);

    expect(mockSetNodes).toHaveBeenCalled();
    const nodeUpdater = mockSetNodes.mock.calls[mockSetNodes.mock.calls.length - 1]?.[0];
    const initialNodes = [
      { id: "llm_1", type: LANGGRAPH_CANVAS_NODE_LLM, data: {} },
      {
        id: "ref_1",
        type: LANGGRAPH_CANVAS_NODE_LLM_REF,
        data: { llmRef: "llm_1", label: "LLM (Ref)" },
      },
      { id: "other_node", type: "other", data: {} },
    ];
    const remainingNodes = nodeUpdater?.(initialNodes);
    expect(remainingNodes).toHaveLength(2);
    expect(remainingNodes?.find((n: { id: string }) => n.id === "llm_1")).toBeUndefined();
    // Verify llmRef on referencing ref node is cleared
    const updatedRefNode = remainingNodes?.find((n: { id: string }) => n.id === "ref_1");
    expect(updatedRefNode?.data.llmRef).toBeUndefined();

    expect(mockSetEdges).toHaveBeenCalled();
    const edgeUpdater = mockSetEdges.mock.calls[mockSetEdges.mock.calls.length - 1]?.[0];
    const initialEdges = [
      { id: "e1", source: "llm_1", target: "ref_1" },
      { id: "e2", source: "start", target: "step_1" },
    ];
    const remainingEdges = edgeUpdater?.(initialEdges);
    expect(remainingEdges).toEqual([{ id: "e2", source: "start", target: "step_1" }]);
  });

  it("calls data.onDeleteLLM callback if provided when delete button is clicked", () => {
    const onDeleteLLM = vi.fn();
    render(<LangGraphCanvasLLMNode {...createProps({ onDeleteLLM })} />);

    const deleteBtn = screen.getByTitle("Delete LLM");
    fireEvent.click(deleteBtn);

    expect(onDeleteLLM).toHaveBeenCalledTimes(1);
    expect(mockSetNodes).toHaveBeenCalled();
    expect(mockSetEdges).toHaveBeenCalled();
  });
});

describe("LLMNodeInspector - Custom LLM Model Configuration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const defaultData: LangGraphLLMNodeData = {
    label: "LLM Config",
    llmId: "llm_1",
    provider: "groq",
    model: "openai/gpt-oss-120b",
  };

  it("renders custom model toggle button in inspector", () => {
    render(
      <LLMNodeInspector
        selectedLLMData={defaultData}
        onDeleteStep={vi.fn()}
        onUpdateLLM={vi.fn()}
      />
    );

    expect(screen.getByText("Model Identifier")).toBeInTheDocument();
    expect(screen.getByText("Custom model")).toBeInTheDocument();
  });

  it("switches to custom model input and updates model in inspector", () => {
    const onUpdateLLM = vi.fn();
    render(
      <LLMNodeInspector
        selectedLLMData={defaultData}
        onDeleteStep={vi.fn()}
        onUpdateLLM={onUpdateLLM}
      />
    );

    const customBtn = screen.getByText("Custom model");
    fireEvent.click(customBtn);

    const input = screen.getByPlaceholderText(/custom-model/i);
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "qwen/qwen3.8-27b" } });
    fireEvent.blur(input);

    expect(onUpdateLLM).toHaveBeenCalledWith(
      expect.objectContaining({ model: "qwen/qwen3.8-27b" })
    );
  });
});

describe("LangGraphCanvasLLMNode & LLMNodeInspector - .env key and value sync to ServiceNode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStoreState.nodes = [
      {
        id: "lg-1",
        type: "langgraph",
        data: {
          label: "LangGraph Agent",
          customLlmNodes: [
            {
              id: "llm_1",
              label: "freeai",
              provider: "custom",
              url: "http://localhost:8080/v1",
              baseUrl: "http://localhost:8080/v1",
            },
          ],
          envVars: [],
        },
      },
      {
        id: "srv-1",
        type: "service",
        data: {
          label: "API Service",
          envVars: [],
        },
      },
    ];
    mockStoreState.edges = [
      { id: "edge-1", source: "lg-1", target: "srv-1" },
    ];
    mockStoreState.endpoints = [];
  });

  it("syncs custom provider API key and base URL from LangGraphCanvasLLMNode to local .env, LangGraphNode, and connected ServiceNode", async () => {
    const { saveLocalEnvVariable } = await import("@/lib/utils/localEnvSync");

    render(
      <LangGraphCanvasLLMNode
        id="llm_1"
        selected={false}
        data={{
          label: "freeai",
          llmId: "llm_1",
          provider: "custom",
          model: "custom-model",
          url: "http://localhost:8080/v1",
          baseUrl: "http://localhost:8080/v1",
        }}
      />,
    );

    const urlInput = screen.getByDisplayValue("http://localhost:8080/v1");
    fireEvent.change(urlInput, {
      target: { value: "https://www.freeai.com/api/v1" },
    });
    fireEvent.blur(urlInput);

    expect(saveLocalEnvVariable).toHaveBeenCalledWith(
      "FREEAI_BASE_URL",
      "https://www.freeai.com/api/v1",
      undefined,
    );

    const keyInput = screen.getByPlaceholderText(/Bearer sk-... or secret token/i);
    fireEvent.change(keyInput, {
      target: { value: "Bearer sk-freeai-999" },
    });
    fireEvent.blur(keyInput);

    expect(saveLocalEnvVariable).toHaveBeenCalledWith(
      "CUSTOM_LLM_API_KEY",
      "sk-freeai-999",
      undefined,
    );

    const srvCalls = mockStoreUpdateNode.mock.calls.filter(
      ([nodeId]) => nodeId === "srv-1",
    );
    expect(srvCalls.length).toBeGreaterThan(0);
    const updatedEnvNames = (
      srvCalls[srvCalls.length - 1]?.[1]?.data?.envVars || []
    ).map((v: { name: string }) => v.name);
    expect(updatedEnvNames).toContain("FREEAI_BASE_URL");
    expect(updatedEnvNames).toContain("CUSTOM_LLM_API_KEY");
  });

  it("syncs custom base URL changes from LLMNodeInspector to FREEAI_BASE_URL and connected ServiceNode", async () => {
    const { saveLocalEnvVariable } = await import("@/lib/utils/localEnvSync");
    const onUpdateLLM = vi.fn();

    render(
      <LLMNodeInspector
        selectedLLMData={{
          id: "llm_1",
          llmId: "llm_1",
          label: "freeai",
          provider: "custom",
          model: "custom-model",
          baseUrl: "http://localhost:8080/v1",
        }}
        onDeleteStep={vi.fn()}
        onUpdateLLM={onUpdateLLM}
      />,
    );

    const urlInput = screen.getByDisplayValue("http://localhost:8080/v1");
    fireEvent.change(urlInput, {
      target: { value: "https://api.freeai.dev/v1" },
    });
    fireEvent.blur(urlInput);

    expect(saveLocalEnvVariable).toHaveBeenCalledWith(
      "FREEAI_BASE_URL",
      "https://api.freeai.dev/v1",
      undefined,
    );
    expect(mockStoreUpdateNode).toHaveBeenCalledWith(
      "srv-1",
      expect.objectContaining({
        data: expect.objectContaining({
          envVars: expect.arrayContaining([
            expect.objectContaining({ name: "FREEAI_BASE_URL" }),
          ]),
        }),
      }),
    );
  });
});
