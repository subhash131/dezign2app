import type {
  BackendNode,
  LangGraphCanvasEdge,
  LangGraphCanvasNode,
  Parameter,
  ToolNode,
  ToolNodeData,
} from "@workspace/canvas";
import {
  findTransformerNode,
  resolveInputValue,
  runTransformer,
  type StepStateRecord,
  type StepStateValue,
} from "./transformerRuntime";

export interface LLMToolDefinition {
  id: string;
  name: string;
  llmName: string;
  description: string;
  parameters: Record<string, unknown>;
  source?: string;
  node?: ToolNode;
}

export interface LLMToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ToolChatMessage {
  role: string;
  content: string;
  name?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

export interface ExecutedToolCallRecord {
  id: string;
  toolId: string;
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: "success" | "error";
  durationMs: number;
}

export interface AnnotatedToolInfo {
  id: string;
  name: string;
  source?: string;
  used: boolean;
  callCount: number;
}

function parameterTypeToJsonSchema(param: Parameter): Record<string, unknown> {
  if (param.enumValues && param.enumValues.length > 0) {
    const schema: Record<string, unknown> = {
      type: "string",
      enum: param.enumValues,
    };
    if (param.description) schema.description = param.description;
    return schema;
  }

  let baseType = "string";
  switch (param.type) {
    case "number":
      baseType = "number";
      break;
    case "integer":
      baseType = "integer";
      break;
    case "boolean":
      baseType = "boolean";
      break;
    case "array":
      baseType = "array";
      break;
    case "object":
      baseType = "object";
      break;
    default:
      baseType = "string";
      break;
  }

  if (param.isArray && param.type !== "array") {
    const schema: Record<string, unknown> = {
      type: "array",
      items: { type: baseType },
    };
    if (param.description) schema.description = param.description;
    return schema;
  }

  const schema: Record<string, unknown> = { type: baseType };
  if (baseType === "array") {
    schema.items = { type: "string" };
  }
  if (param.description) schema.description = param.description;
  return schema;
}

function parameterFieldsToJsonSchema(fields: Parameter[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];

  for (const field of fields) {
    const key = field.name?.trim();
    if (!key) continue;
    properties[key] = parameterTypeToJsonSchema(field);
    if (field.required !== false) {
      required.push(key);
    }
  }

  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function inferPropTypeFromBody(prop: string, rawBody: string): string {
  const escaped = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`\\bNumber\\(\\s*input\\.${escaped}\\s*\\)`).test(rawBody)) {
    return "number";
  }
  if (new RegExp(`\\bBoolean\\(\\s*input\\.${escaped}\\s*\\)`).test(rawBody)) {
    return "boolean";
  }
  return "string";
}

/**
 * Builds an OpenAI/Anthropic-compatible JSON Schema for a LangGraph Tool node.
 */
export function buildToolJsonSchema(toolData?: ToolNodeData): Record<string, unknown> {
  if (!toolData) {
    return { type: "object", properties: {} };
  }

  if (toolData.inputSchema) {
    try {
      const parsed =
        typeof toolData.inputSchema === "string"
          ? JSON.parse(toolData.inputSchema)
          : toolData.inputSchema;
      if (Array.isArray(parsed)) {
        return parameterFieldsToJsonSchema(parsed as Parameter[]);
      }
      if (parsed && typeof parsed === "object") {
        const rec = parsed as Record<string, unknown>;
        if ("fields" in rec && Array.isArray(rec.fields)) {
          return parameterFieldsToJsonSchema(rec.fields as Parameter[]);
        }
        if ("properties" in rec && rec.properties && typeof rec.properties === "object") {
          return {
            type: "object",
            ...rec,
          };
        }
      }
    } catch {
      // Fall through to inputFields / body inference
    }
  }

  if (Array.isArray(toolData.inputFields) && toolData.inputFields.length > 0) {
    return parameterFieldsToJsonSchema(toolData.inputFields);
  }

  const rawBody = toolData.functionBody?.trim() || "";
  if (rawBody) {
    const inferredProps = new Set<string>();
    const inputPropRegex = /\binput\.([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g;
    let match: RegExpExecArray | null;
    while ((match = inputPropRegex.exec(rawBody)) !== null) {
      if (match[1]) inferredProps.add(match[1]);
    }
    if (inferredProps.size > 0) {
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const prop of inferredProps) {
        properties[prop] = { type: inferPropTypeFromBody(prop, rawBody) };
        required.push(prop);
      }
      return {
        type: "object",
        properties,
        required,
      };
    }
  }

  return { type: "object", properties: {} };
}

function sanitizeToolFunctionName(raw: string, fallbackIdx: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return cleaned || `tool_${fallbackIdx}`;
}

/**
 * Converts resolved connected tools into LLM-callable tool definitions.
 */
export function buildLLMToolDefinitions(
  connectedTools: Array<{
    id: string;
    name: string;
    source?: string;
    node?: ToolNode;
  }>,
): LLMToolDefinition[] {
  const defs: LLMToolDefinition[] = [];
  const usedLlmNames = new Set<string>();

  for (let i = 0; i < connectedTools.length; i++) {
    const t = connectedTools[i]!;
    const toolData = t.node?.data;
    const displayName = toolData?.name || t.name || t.id;
    let llmName = sanitizeToolFunctionName(displayName, i);
    if (usedLlmNames.has(llmName)) {
      llmName = sanitizeToolFunctionName(`${llmName}_${i}`, i);
    }
    usedLlmNames.add(llmName);

    defs.push({
      id: t.id,
      name: displayName,
      llmName,
      description:
        toolData?.description?.trim() ||
        toolData?.prompt?.trim() ||
        `Execute tool ${displayName}`,
      parameters: buildToolJsonSchema(toolData),
      source: t.source ?? toolData?.source,
      node: t.node,
    });
  }

  return defs;
}

export function toOpenAITools(defs: LLMToolDefinition[]) {
  return defs.map((d) => ({
    type: "function" as const,
    function: {
      name: d.llmName,
      description: d.description,
      parameters: d.parameters,
    },
  }));
}

export function toAnthropicTools(defs: LLMToolDefinition[]) {
  return defs.map((d) => ({
    name: d.llmName,
    description: d.description,
    input_schema: d.parameters,
  }));
}

export function toAnthropicMessages(messages: ToolChatMessage[]) {
  const out: Array<{ role: "user" | "assistant"; content: unknown }> = [];

  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      const toolResultBlock = {
        type: "tool_result",
        tool_use_id: m.tool_call_id || "tool_call",
        content: m.content,
      };
      const prev = out[out.length - 1];
      if (prev && prev.role === "user" && Array.isArray(prev.content)) {
        (prev.content as unknown[]).push(toolResultBlock);
      } else {
        out.push({ role: "user", content: [toolResultBlock] });
      }
      continue;
    }

    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const blocks: unknown[] = [];
      if (m.content) {
        blocks.push({ type: "text", text: m.content });
      }
      for (const tc of m.tool_calls) {
        let parsedInput: Record<string, unknown> = {};
        try {
          const parsed = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            parsedInput = parsed as Record<string, unknown>;
          }
        } catch {
          parsedInput = {};
        }
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.function.name,
          input: parsedInput,
        });
      }
      out.push({ role: "assistant", content: blocks });
      continue;
    }

    out.push({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    });
  }

  return out;
}

export interface StreamingToolCallAccumulatorEntry {
  id: string;
  name: string;
  arguments: string;
}

export function accumulateOpenAIToolCalls(
  acc: Map<number, StreamingToolCallAccumulatorEntry>,
  deltaToolCalls: unknown,
): void {
  if (!Array.isArray(deltaToolCalls)) return;
  for (let i = 0; i < deltaToolCalls.length; i++) {
    const rawTc = deltaToolCalls[i] as {
      index?: number;
      id?: string;
      function?: { name?: string; arguments?: string };
    };
    const tcIdx = typeof rawTc.index === "number" ? rawTc.index : i;
    const existing = acc.get(tcIdx) || { id: "", name: "", arguments: "" };
    if (rawTc.id) existing.id = rawTc.id;
    if (rawTc.function?.name) existing.name += rawTc.function.name;
    if (rawTc.function?.arguments) existing.arguments += rawTc.function.arguments;
    acc.set(tcIdx, existing);
  }
}

export function finalizeOpenAIToolCalls(
  acc: Map<number, StreamingToolCallAccumulatorEntry>,
): LLMToolCall[] {
  return Array.from(acc.entries())
    .sort(([a], [b]) => a - b)
    .filter(([, v]) => Boolean(v.name))
    .map(([idx, v]) => ({
      id: v.id || `call_${idx}_${Date.now()}`,
      name: v.name,
      arguments: v.arguments || "{}",
    }));
}

export function extractOpenAIMessageToolCalls(message: unknown): LLMToolCall[] {
  if (!message || typeof message !== "object") return [];
  const rawCalls = (message as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(rawCalls)) return [];
  return rawCalls
    .map((tc, idx) => {
      const rec = tc as {
        id?: string;
        function?: { name?: string; arguments?: string };
      };
      if (!rec.function?.name) return null;
      return {
        id: rec.id || `call_${idx}_${Date.now()}`,
        name: rec.function.name,
        arguments: rec.function.arguments || "{}",
      };
    })
    .filter((x): x is LLMToolCall => x !== null);
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...fnArgs: unknown[]) => Promise<unknown>;

function resolveToolDefinitionForCall(
  callName: string,
  toolDefs: LLMToolDefinition[],
): LLMToolDefinition | undefined {
  return (
    toolDefs.find((d) => d.llmName === callName || d.name === callName || d.id === callName) ||
    toolDefs.find((d) => d.name.toLowerCase() === callName.toLowerCase())
  );
}

/**
 * Executes a single LLM-requested tool call against the connected ToolNode definition.
 */
export async function executeConnectedToolCall(params: {
  toolCall: LLMToolCall;
  toolDefs: LLMToolDefinition[];
  state: Record<string, unknown>;
  cloneFn: <T>(val: T) => T;
  nodes?: readonly (LangGraphCanvasNode | BackendNode)[];
  edges?: readonly LangGraphCanvasEdge[];
}): Promise<ExecutedToolCallRecord> {
  const { toolCall, toolDefs, state, cloneFn } = params;
  const startedAt = Date.now();
  const def = resolveToolDefinitionForCall(toolCall.name, toolDefs);

  let parsedArgs: Record<string, unknown> = {};
  if (toolCall.arguments && toolCall.arguments.trim()) {
    try {
      const parsed = JSON.parse(toolCall.arguments);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        parsedArgs = parsed as Record<string, unknown>;
      } else {
        parsedArgs = { value: parsed };
      }
    } catch (parseErr) {
      return {
        id: toolCall.id,
        toolId: def?.id || toolCall.name,
        name: def?.name || toolCall.name,
        args: {},
        error: `Invalid tool arguments JSON: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
        status: "error",
        durationMs: Date.now() - startedAt,
      };
    }
  }

  if (!def) {
    return {
      id: toolCall.id,
      toolId: toolCall.name,
      name: toolCall.name,
      args: parsedArgs,
      error: `Tool "${toolCall.name}" is not connected to this agent node.`,
      status: "error",
      durationMs: Date.now() - startedAt,
    };
  }

  const toolData = def.node?.data;

  try {
    let result: unknown;

    if (toolData?.source === "api_endpoint") {
      if (!toolData.endpointUrl) {
        throw new Error(`Tool "${def.name}" has no endpoint URL configured.`);
      }
      const res = await fetch(toolData.endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsedArgs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      }
      const contentType = res.headers.get("content-type") || "";
      result = contentType.includes("application/json")
        ? await res.json()
        : await res.text();
    } else if (toolData?.source === "mcp_server") {
      throw new Error(
        `Tool "${def.name}" is an MCP server tool (${toolData.mcpConnectionId || "remote"}) and requires a backend MCP bridge.`,
      );
    } else if (
      (toolData?.source || "inline") === "inline" &&
      !toolData?.headless &&
      Array.isArray(toolData?.pipelineSteps) &&
      toolData.pipelineSteps.length > 0 &&
      (toolData.implementationMode === "pipeline" || !toolData.functionBody?.trim())
    ) {
      const stepOutputs = new Map<string, StepStateValue>();
      const canvasNodes = params.nodes ?? [];
      const canvasEdges = params.edges ?? [];
      let lastVal: unknown = undefined;
      let hasExecutedStep = false;

      for (const step of toolData.pipelineSteps) {
        if (step.enabled === false) continue;
        hasExecutedStep = true;

        if (step.type === "transform" || step.type === "transformer") {
          const trDef = findTransformerNode(def.id, step, canvasNodes, canvasEdges);
          const code =
            trDef?.code ||
            (typeof step.customCode === "string" ? step.customCode : "") ||
            "";
          const trName =
            trDef?.name ||
            step.functionRef?.name ||
            step.transformerName ||
            step.label ||
            step.name ||
            "Transformer";

          if (!code.trim()) {
            throw new Error(
              `Transformer "${trName}" in tool "${def.name}" has an empty function body or could not be found.`,
            );
          }

          const inputs: StepStateRecord = {};
          if (Array.isArray(step.inputBindings) && step.inputBindings.length > 0) {
            for (const b of step.inputBindings) {
              if (b && b.argName) {
                inputs[b.argName] = resolveInputValue(b.source, {
                  state,
                  reqBody: parsedArgs,
                  stepOutputs,
                });
              }
            }
          } else if (trDef?.inputSchema && trDef.inputSchema.length > 0) {
            for (const param of trDef.inputSchema) {
              if (!param?.name) continue;
              if (stepOutputs.has(param.name)) {
                inputs[param.name] = stepOutputs.get(param.name);
              } else if (parsedArgs[param.name] !== undefined) {
                inputs[param.name] = parsedArgs[param.name] as StepStateValue;
              } else if (state[param.name] !== undefined) {
                inputs[param.name] = state[param.name] as StepStateValue;
              }
            }
          } else {
            for (const [k, v] of Object.entries(parsedArgs)) {
              inputs[k] = v as StepStateValue;
            }
          }

          lastVal = await runTransformer({
            code,
            name: trName,
            inputs,
            state,
            cloneFn,
          });
        } else if (step.type === "custom_code" && step.customCode?.trim()) {
          const fn = new AsyncFunction("input", "state", "clone", "steps", step.customCode);
          lastVal = await fn(parsedArgs, state, cloneFn, Object.fromEntries(stepOutputs));
        } else if (step.type === "variable") {
          const valBinding = step.inputBindings?.find(
            (b) => b.argName === "value" || b.argName === "val",
          );
          const src = valBinding?.source || step.variableSource;
          lastVal = resolveInputValue(src, {
            state,
            reqBody: parsedArgs,
            stepOutputs,
          });
        } else if (step.type === "return_response" || step.type === "early_return") {
          const bodyBinding = step.inputBindings?.find(
            (b) => b.argName === "body" || b.argName === "returnValue",
          );
          lastVal = bodyBinding
            ? resolveInputValue(bodyBinding.source, {
                state,
                reqBody: parsedArgs,
                stepOutputs,
              })
            : lastVal;
        }

        const outKey = step.outputVariable?.trim() || step.id;
        const stepVal = lastVal as StepStateValue;
        stepOutputs.set(step.id, stepVal);
        stepOutputs.set(outKey, stepVal);
        if (step.label?.trim()) {
          stepOutputs.set(step.label.trim(), stepVal);
        }
      }

      if (toolData.returnBinding?.source) {
        result = resolveInputValue(toolData.returnBinding.source, {
          state,
          reqBody: parsedArgs,
          stepOutputs,
        });
      } else {
        result = hasExecutedStep ? lastVal : { success: true };
      }
    } else if (toolData?.functionBody?.trim()) {
      const fn = new AsyncFunction("input", "state", "clone", toolData.functionBody);
      result = await fn(parsedArgs, state, cloneFn);
    } else {
      result = "Tool execution success";
    }

    return {
      id: toolCall.id,
      toolId: def.id,
      name: def.name,
      args: parsedArgs,
      result,
      status: "success",
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      id: toolCall.id,
      toolId: def.id,
      name: def.name,
      args: parsedArgs,
      error: err instanceof Error ? err.message : String(err),
      status: "error",
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Annotates connected tools with runtime `used` and `callCount` status from executed tool calls.
 */
export function annotateToolsUsage(
  connectedTools: Array<{ id: string; name: string; source?: string }>,
  executedToolCalls: ExecutedToolCallRecord[] = [],
): {
  tools: AnnotatedToolInfo[];
  usedTools: AnnotatedToolInfo[];
  unusedTools: AnnotatedToolInfo[];
} {
  const countsById = new Map<string, number>();
  const countsByName = new Map<string, number>();

  for (const tc of executedToolCalls) {
    if (tc.toolId) {
      countsById.set(tc.toolId, (countsById.get(tc.toolId) || 0) + 1);
    }
    if (tc.name) {
      countsByName.set(tc.name, (countsByName.get(tc.name) || 0) + 1);
    }
  }

  const tools: AnnotatedToolInfo[] = connectedTools.map((t) => {
    const callCount = countsById.get(t.id) ?? countsByName.get(t.name) ?? 0;
    return {
      id: t.id,
      name: t.name,
      ...(t.source !== undefined ? { source: t.source } : {}),
      used: callCount > 0,
      callCount,
    };
  });

  return {
    tools,
    usedTools: tools.filter((t) => t.used),
    unusedTools: tools.filter((t) => !t.used),
  };
}
