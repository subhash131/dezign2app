import { getDefaultNodeEnvVars } from "../constants/envVars";
import { generateCanvasId } from "../naming";

export function buildLangGraphData(input: {
  label: string;
  description?: string;
  recursionLimit?: number;
  stepTimeoutMs?: number;
  provider?: string;
  model?: string;
  systemPrompt?: string;
  checkpointer?: string;
  checkpointerNodeId?: string;
  stateChannels?: Array<{
    key: string;
    type: "messages" | "string" | "number" | "boolean" | "array" | "object";
    reducer: string;
    defaultValue?: unknown;
  }>;
  inputChannels?: Array<{
    key: string;
    type?: "string" | "messages" | "json" | "number" | "boolean" | "object" | "array";
    required?: boolean;
    stateChannelKey?: string;
  }>;
  outputChannels?: Array<{
    id?: string;
    name: string;
    type?: "sse" | "websocket" | "event" | "webhook" | "rest";
    targetStateChannel?: string;
  }>;
}) {
  const stepId = generateCanvasId("lgstep");
  const customLlmId = generateCanvasId("lgllm");
  const provider = input.provider || "groq";
  const model = input.model || (provider === "openai" ? "gpt-4o-mini" : "llama-3.3-70b-versatile");

  const stateChannels =
    input.stateChannels && input.stateChannels.length > 0
      ? input.stateChannels
      : [
          { key: "messages", type: "messages" as const, reducer: "add_messages", defaultValue: [] },
          { key: "summary", type: "string" as const, reducer: "replace", defaultValue: "" },
          { key: "intent", type: "string" as const, reducer: "replace", defaultValue: "" },
        ];

  const dataForEnv = {
    customLlmNodes: [
      {
        id: customLlmId,
        label: `${provider.toUpperCase()} Model`,
        provider,
        model,
      },
    ],
    memoryConfig: {
      enabled: true,
      checkpointer: input.checkpointer || "memory",
      checkpointerNodeId: input.checkpointerNodeId,
    },
  };

  return {
    label: input.label || "AI Agent Graph",
    ...(input.description ? { description: input.description } : {}),
    version: 2,
    recursionLimit: input.recursionLimit ?? 25,
    stepTimeoutMs: input.stepTimeoutMs ?? 30000,
    stateChannels,
    inputChannels: (input.inputChannels || [
      { key: "message", type: "string" as const, required: true, stateChannelKey: "messages" },
    ]).map((ch) => ({
      key: ch.key,
      type: ch.type || ("string" as const),
      required: ch.required ?? true,
      stateChannelKey: ch.stateChannelKey,
    })),
    outputChannels: (input.outputChannels || []).map((ch) => ({
      id: ch.id || generateCanvasId("lgout"),
      name: ch.name,
      type: ch.type || ("sse" as const),
      ...(ch.targetStateChannel ? { targetStateChannel: ch.targetStateChannel } : {}),
    })),
    outputPorts: [
      { id: "tool_call", label: "Tool Output Port" },
      { id: "human_gate", label: "Human Approval Port" },
      { id: "completed", label: "Completed Output Port" },
      { id: "error", label: "Error Output Port" },
    ],
    customLlmNodes: dataForEnv.customLlmNodes,
    graphSteps: [
      {
        id: stepId,
        name: "Agent Reasoning",
        type: "llm_call" as const,
        modelConfig: {
          provider,
          model,
          temperature: 0.2,
          maxTokens: 4000,
          systemPrompt:
            input.systemPrompt ||
            `You are ${input.label || "a helpful AI assistant"}. Respond clearly and concisely.`,
          customLlmNodeId: customLlmId,
        },
        tools: [],
      },
    ],
    graphEdges: [
      {
        id: generateCanvasId("lgedge"),
        source: "START",
        targets: [{ id: stepId, kind: "step" as const }],
        isDefault: true,
      },
      {
        id: generateCanvasId("lgedge"),
        source: stepId,
        targets: [{ id: "END", kind: "end" as const }],
        isDefault: true,
      },
    ],
    memoryConfig: {
      checkpointer: input.checkpointer || "memory",
      ...(input.checkpointerNodeId ? { checkpointerNodeId: input.checkpointerNodeId } : {}),
      threadScope: "session" as const,
      autoSummarize: true,
      maxWindowMessages: 12,
    },
    envVars: getDefaultNodeEnvVars("langgraph", dataForEnv),
  };
}
