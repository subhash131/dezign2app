import type {
  CustomAgentRefNodeDefinition,
  CustomLLMNodeDefinition,
  CustomLLMRefNodeDefinition,
  CustomMemoryRefNodeDefinition,
  CustomMiddlewareRefNodeDefinition,
  CustomNodeRefNodeDefinition,
  CustomStateReducerRefNodeDefinition,
  CustomToolRefNodeDefinition,
  CustomTransformerNodeDefinition,
  CustomTransformerRefNodeDefinition,
  CustomTypesNodeDefinition,
  CustomTypesRefNodeDefinition,
  LangGraphAgentDefinition,
  LangGraphAgentResponseFormatConfig,
  LangGraphEndNodeDefinition,
} from "./agent";
import type {
  LangGraphCustomReducer,
  LangGraphInputChannel,
  LangGraphOutputPort,
  LangGraphStateChannel,
  OutputChannelConfig,
} from "./channels";
import type {
  LangGraphMemoryConfig,
  LangGraphMemoryDefinition,
} from "./memory";
import type { LangGraphMiddlewareDefinition } from "./middleware";
import type { LangGraphEdgeConfig, LangGraphStepConfig } from "./steps";
import type {
  LangGraphToolDefinition,
  McpServerConnection,
} from "./tools";

export interface LangGraphPosition {
  x: number;
  y: number;
}

export interface LangGraphGraphRecord {
  nodeId: string;
  version?: number;
  recursionLimit?: number;
  stepTimeoutMs?: number;
  trackTokenUsage?: boolean;
  langGraphTrackTokenUsage?: boolean;
  inputChannels: LangGraphInputChannel[];
  stateChannels: LangGraphStateChannel[];
  customReducers?: LangGraphCustomReducer[];
  outputChannels?: OutputChannelConfig[];
  outputPorts?: LangGraphOutputPort[];
  memoryConfig?: LangGraphMemoryConfig;
  mcpServerConnections?: McpServerConnection[];
  startNodePosition?: LangGraphPosition;
  stateNodePosition?: LangGraphPosition;
  checkpointerNodePosition?: LangGraphPosition;
  endNodePosition?: LangGraphPosition;
  agentNodePosition?: LangGraphPosition;
  endNodes?: LangGraphEndNodeDefinition[];
  updatedAt?: number;
}

export interface LangGraphToolRecord extends LangGraphToolDefinition {
  nodeId: string;
  toolId: string;
  updatedAt?: number;
}

export interface LangGraphAgentRecord extends LangGraphAgentDefinition {
  nodeId: string;
  agentId: string;
  updatedAt?: number;
}

export interface LangGraphStepRecord extends LangGraphStepConfig {
  nodeId: string;
  stepId: string;
  updatedAt?: number;
}

export interface LangGraphEdgeRecord extends LangGraphEdgeConfig {
  nodeId: string;
  edgeId: string;
  updatedAt?: number;
}

export type LangGraphResourceKind =
  | "llm"
  | "llm_ref"
  | "tool_ref"
  | "middleware"
  | "middleware_ref"
  | "memory"
  | "memory_ref"
  | "agent_ref"
  | "node_ref"
  | "state_reducer_ref"
  | "transformer"
  | "transformer_ref"
  | "types"
  | "types_ref";

export type LangGraphResourcePayload =
  | {
      kind: "llm";
      llm: CustomLLMNodeDefinition;
    }
  | {
      kind: "llm_ref";
      llmRef: CustomLLMRefNodeDefinition;
    }
  | {
      kind: "tool_ref";
      toolRef: CustomToolRefNodeDefinition;
    }
  | {
      kind: "middleware";
      middleware: LangGraphMiddlewareDefinition;
    }
  | {
      kind: "middleware_ref";
      middlewareRef: CustomMiddlewareRefNodeDefinition;
    }
  | {
      kind: "memory";
      memory: LangGraphMemoryDefinition;
    }
  | {
      kind: "memory_ref";
      memoryRef: CustomMemoryRefNodeDefinition;
    }
  | {
      kind: "agent_ref";
      agentRef: CustomAgentRefNodeDefinition;
    }
  | {
      kind: "node_ref";
      nodeRef: CustomNodeRefNodeDefinition;
    }
  | {
      kind: "state_reducer_ref";
      stateReducerRef: CustomStateReducerRefNodeDefinition;
    }
  | {
      kind: "transformer";
      transformer: CustomTransformerNodeDefinition;
    }
  | {
      kind: "transformer_ref";
      transformerRef: CustomTransformerRefNodeDefinition;
    }
  | {
      kind: "types";
      typesNode: CustomTypesNodeDefinition;
    }
  | {
      kind: "types_ref";
      typesRef: CustomTypesRefNodeDefinition;
    };

export interface LangGraphResourceRecord {
  nodeId: string;
  resourceId: string;
  kind: LangGraphResourceKind;
  label?: string;
  position?: LangGraphPosition;
  payload: LangGraphResourcePayload;
  updatedAt?: number;
}

export interface LangGraphBundleRecord {
  nodeId: string;
  graph?: LangGraphGraphRecord;
  tools: LangGraphToolRecord[];
  agents: LangGraphAgentRecord[];
  resources: LangGraphResourceRecord[];
  steps: LangGraphStepRecord[];
  edges: LangGraphEdgeRecord[];
}

export interface LangGraphSlimStepSummary {
  id: string;
  name: string;
  type: LangGraphStepConfig["type"];
  hasUpdates?: boolean;
}

export interface LangGraphSlimAgentSummary {
  id: string;
  name: string;
  hasUpdates?: boolean;
  responseFormat?: LangGraphAgentResponseFormatConfig;
}

export interface LangGraphSlimSummary {
  nodeId: string;
  inputChannels?: LangGraphInputChannel[];
  stateChannels?: LangGraphStateChannel[];
  outputChannels?: OutputChannelConfig[];
  memoryConfig?: LangGraphMemoryConfig;
  summarySteps: LangGraphSlimStepSummary[];
  summaryAgents: LangGraphSlimAgentSummary[];
}
