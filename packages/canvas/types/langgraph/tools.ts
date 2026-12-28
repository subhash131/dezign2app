import type { Parameter } from "../simulation";
import type { PipelineStepInputBinding } from "../pipeline";
import type { LangGraphNodePipelineStep } from "./agent";

export type McpServerConnection = {
  id: string;
  name: string;
  url: string;
  transport?: "sse" | "http";
  authRef?: string;
};

export type ToolSource = "inline" | "mcp_server" | "api_endpoint";
export type ToolReturnType = "string" | "object" | "content_blocks" | "command";
export type ToolImplementationMode = "pipeline" | "natural_language" | "code";

export interface ToolTestCase {
  id: string;
  name: string;
  kind?: "auto" | "manual";
  description?: string;
  rawInputJson?: string;
  expectedOutput?: string;
  expectError?: boolean;
  lastStatus?: "passed" | "failed";
  lastOutput?: string;
  lastError?: string;
  lastRunAt?: string;
}
export type StateUpdateMode = "set" | "append" | "expression";
export type StateUpdateSource =
  | "structured_field"
  | "structured_full"
  | "message_content"
  | "message_object"
  | "tool_output"
  | "expression"
  | "literal"
  | "none";

export interface LangGraphStateUpdateItem {
  channelKey: string;
  reducer?: string;
  action?: string;
  source?: StateUpdateSource;
  schemaField?: string;
  mode?: StateUpdateMode;
  value?: string;
}
export type StoreOperation = "get" | "put" | "delete" | "list";

export type LangGraphToolDefinition = {
  id?: string;
  toolId?: string;
  label?: string;
  name: string;
  description: string;
  inputSchema?: string;
  inputFields?: Parameter[];

  source: ToolSource;
  endpointUrl?: string;
  mcpConnectionId?: string;
  remoteToolName?: string;

  returnDirect?: boolean;
  returnType?: ToolReturnType;
  outputSchema?: string;
  outputFields?: Parameter[];
  returnBinding?: PipelineStepInputBinding;
  commandConfig?: {
    stateUpdates: {
      channelKey: string;
      mode?: StateUpdateMode;
      value?: string;
    }[];
  };

  functionBody?: string;
  implementationMode?: ToolImplementationMode;
  prompt?: string;
  pipelineSteps?: LangGraphNodePipelineStep[];
  executionMode?: "sandboxed_vm" | "disabled";
  headless?: boolean;

  contextAccess?: { enabled?: boolean; fields?: string[] };
  storeAccess?: {
    enabled?: boolean;
    namespace?: string;
    operations?: StoreOperation[];
  };
  streamWriter?: boolean;

  errorHandling?: {
    enabled?: boolean;
    retryCount?: number;
    customErrorMessage?: string;
  };

  testCases?: ToolTestCase[];

  position?: { x: number; y: number };
};
