import type {
  LangGraphCanvasNode,
  LangGraphCanvasEdge,
  LangGraphStateChannel,
  LangGraphInputChannel,
  LangGraphCustomReducer,
  LangGraphMemoryConfig,
  LangGraphLLMNodeData,
  LangGraphAgentResponseFormatConfig,
} from "@workspace/canvas";
import type { SimulationTraceEntry, SimulationStepLogEntry } from "../types";
import type { BrowserCheckpoint } from "../indexedDBCheckpointer";

export type LangGraphSimulationProvider = NonNullable<LangGraphLLMNodeData["provider"]>;

export interface BrowserExecutionParams {
  nodes: LangGraphCanvasNode[];
  edges: LangGraphCanvasEdge[];
  stateChannels: LangGraphStateChannel[];
  inputChannels: LangGraphInputChannel[];
  customReducers?: LangGraphCustomReducer[];
  memoryConfig?: LangGraphMemoryConfig;
  inputValues: Record<string, unknown>;
  threadId: string;
  provider?: LangGraphSimulationProvider;
  apiKey?: string;
  modelName?: string;
  onStepStart?: (nodeId: string, nodeName: string, state: Record<string, unknown>) => void;
  onStepEnd?: (
    nodeId: string,
    nodeName: string,
    outputDelta: Record<string, unknown>,
    durationMs: number,
  ) => void;
  onCheckpoint?: (checkpoint: BrowserCheckpoint) => void;
}

export interface BrowserLLMStreamBatch {
  index: number;
  delta: string;
  content: string;
  timestamp: string;
  raw?: unknown;
}

import type {
  LLMToolCall,
  LLMToolDefinition,
  ToolChatMessage,
} from "../toolCalling";

export interface BrowserLLMResult {
  text: string;
  streamBatches: BrowserLLMStreamBatch[];
  toolCalls?: LLMToolCall[];
}

export interface BrowserExecutionResult {
  finalState: Record<string, unknown>;
  trace: SimulationTraceEntry[];
  logs?: SimulationStepLogEntry[];
  totalDurationMs: number;
  visitedNodes: string[];
  latestAssistantResponse?: string;
  error?: string;
}

export type GraphChatMessage = ToolChatMessage;

export interface CallBrowserLLMArgs {
  provider: LangGraphSimulationProvider;
  apiKey?: string;
  modelName: string;
  systemPrompt: string;
  messages: GraphChatMessage[];
  customUrl?: string;
  method?: string;
  headersJson?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: LangGraphAgentResponseFormatConfig;
  streamEnabled?: boolean;
  tools?: LLMToolDefinition[];
}

export interface ConnectedToolInfo {
  id: string;
  name: string;
  source?: string;
}

export interface ConnectedMiddlewareInfo {
  id: string;
  name: string;
  type?: string;
}

export interface AppliedStateUpdateRecord {
  channelKey: string;
  previousValue: unknown;
  newValue: unknown;
  reducer: string;
  action?: string;
  source: string;
  sourceField?: string;
}

export type BrowserAddLogFn = (
  level: SimulationStepLogEntry["level"],
  message: string,
  details?: unknown,
) => void;

export interface ExecuteBrowserAgentParams {
  node: LangGraphCanvasNode;
  nodeName: string;
  state: Record<string, unknown> & { messages: GraphChatMessage[] };
  nodes: LangGraphCanvasNode[];
  edges: LangGraphCanvasEdge[];
  stateChannels: LangGraphStateChannel[];
  threadId: string;
  provider?: LangGraphSimulationProvider;
  apiKey?: string;
  modelName?: string;
  latestAssistantResponse?: string;
  latestStructuredResponse?: Record<string, unknown>;
  addLog: BrowserAddLogFn;
}

export interface ExecuteBrowserAgentResult {
  outputDelta: Record<string, unknown>;
  latestAssistantResponse?: string;
  latestStructuredResponse?: Record<string, unknown>;
}

export interface ExecuteBrowserStepParams {
  node: LangGraphCanvasNode;
  nodeName: string;
  currentNodeId: string;
  state: Record<string, unknown> & { messages: GraphChatMessage[] };
  nodes: LangGraphCanvasNode[];
  edges: LangGraphCanvasEdge[];
  flowEdges: LangGraphCanvasEdge[];
  stateChannels: LangGraphStateChannel[];
  threadId: string;
  provider?: LangGraphSimulationProvider;
  apiKey?: string;
  modelName?: string;
  latestAssistantResponse?: string;
  latestStructuredResponse?: Record<string, unknown>;
  addLog: BrowserAddLogFn;
}

export interface ExecuteBrowserStepResult {
  outputDelta: Record<string, unknown>;
  latestAssistantResponse?: string;
}

