import { tool } from "@langchain/core/tools";
import { z } from "zod";
import {
  ensureLangGraphDataReachability,
  generateCanvasId,
  HANDLE_TOOL_IN,
  HANDLE_TOOL_OUT,
  splitLangGraphNodeData,
  type LangGraphEdgeConfig,
  type LangGraphStepConfig,
  type NodeLike,
} from "@workspace/canvas";
import {
  customTypeItemSchema,
  langgraphDataSchema,
} from "@workspace/canvas/schemas";
import type {
  EndpointDataForBinding,
  ParamFieldLike,
  PipelineStepLike,
  SourceRefLike,
} from "@workspace/types";
import { computeNextTierPosition } from "../layout/tierLayout";
import {
  convexSyncLangGraphStudio,
  convexUpsertNode,
  fetchCanvasElements,
} from "../utils";
import { isPlainObject, pickNonEmptyString, stripNullishFields } from "./gateway-and-auth/helpers";
import { validateNodeDataAgainstSchema } from "./nodeSchemaContext";
import { resolvePriorStepId } from "./pipeline-steps/bindings";
import { enrichEndpointPipelineSteps } from "./pipeline-steps";
import {
  inputBindingSchema,
  normalizeInputBinding,
  normalizeParamList,
  normalizePipelineStepItem,
  normalizeStepSource,
  paramSchemaField,
  parseJsonIfString,
  pipelineStepToolSchema,
} from "./pipeline-steps/inputNormalization";
import { resolveToolContext, snapshotToCanvasRecords } from "./shared";

const EXTRA_TOOL_STEP_TYPES = new Set([
  "transformer",
  "state_updates",
  "llm_call",
  "tools",
  "structured_output",
  "middleware",
  "streaming",
  "custom_code",
]);

export const langGraphToolStepTypeEnum = z.enum([
  ...pipelineStepToolSchema.shape.type.options,
  "transformer",
  "state_updates",
  "llm_call",
  "tools",
  "structured_output",
  "middleware",
  "streaming",
  "custom_code",
]);

export const langGraphToolPipelineStepSchema = pipelineStepToolSchema
  .extend({
    type: langGraphToolStepTypeEnum.describe(
      "Tool pipeline step type (e.g. 'db_operation', 'redis_operation', 'storage_operation', 'external_call', 'service_call', 'kafka_publish', 'transform', 'transformer', 'variable', 'condition', 'try_catch', 'switch', 'loop', 'parallel', 'custom_code')",
    ),
    label: z.string().optional(),
    pushProtocol: z.enum(["sse", "websocket"]).optional(),
    transformerRef: z.string().optional(),
    systemPrompt: z.string().optional(),
    llmConfig: z
      .object({
        enabled: z.boolean().optional(),
        provider: z.string().optional(),
        model: z.string().optional(),
        temperature: z.number().optional(),
      })
      .optional(),
  })
  .passthrough();

export const langGraphToolInputSchema = z.object({
  id: z.string().optional(),
  toolId: z.string().optional(),
  label: z.string().optional().default("Tool"),
  name: z.string(),
  description: z.string().optional().default(""),
  source: z
    .enum(["inline", "mcp_server", "canvas_edge", "api_endpoint"])
    .optional()
    .default("inline"),
  inputSchema: z.string().optional(),
  inputFields: z.array(paramSchemaField).optional(),
  endpointUrl: z.string().optional(),
  mcpConnectionId: z.string().optional(),
  remoteToolName: z.string().optional(),
  returnDirect: z.boolean().optional(),
  returnType: z
    .enum(["string", "object", "content_blocks", "command"])
    .optional(),
  outputSchema: z.string().optional(),
  outputFields: z.array(paramSchemaField).optional(),
  returnBinding: inputBindingSchema.optional(),
  commandConfig: z
    .object({
      stateUpdates: z.array(
        z.object({
          channelKey: z.string(),
          mode: z.enum(["set", "append", "expression"]).optional(),
          value: z.string().optional(),
        }),
      ),
    })
    .optional(),
  functionBody: z.string().optional(),
  implementationMode: z
    .enum(["pipeline", "natural_language", "code"])
    .optional(),
  prompt: z.string().optional(),
  pipelineSteps: z.array(langGraphToolPipelineStepSchema).optional(),
  executionMode: z.enum(["sandboxed_vm", "disabled"]).optional(),
  headless: z.boolean().optional(),
  contextAccess: z
    .object({
      enabled: z.boolean().optional(),
      fields: z.array(z.string()).optional(),
    })
    .optional(),
  storeAccess: z
    .object({
      enabled: z.boolean().optional(),
      namespace: z.string().optional(),
      operations: z.array(z.enum(["get", "put", "delete", "list"])).optional(),
    })
    .optional(),
  streamWriter: z.boolean().optional(),
  errorHandling: z
    .object({
      enabled: z.boolean().optional(),
      retryCount: z.number().optional(),
      customErrorMessage: z.string().optional(),
    })
    .optional(),
  testCases: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        kind: z.enum(["auto", "manual"]).optional(),
        description: z.string().optional(),
        rawInputJson: z.string().optional(),
        expectedOutput: z.string().optional(),
        expectError: z.boolean().optional(),
      }),
    )
    .optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
});

function normalizeToolStepItem(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const rawExplicitType = pickNonEmptyString(
    raw.type,
    raw.stepType,
    raw.actionType,
    raw.kind,
    raw.step_type,
  )
    ?.trim()
    .toLowerCase();

  const normalized = normalizePipelineStepItem(raw);
  if (!isPlainObject(normalized)) return normalized;

  if (rawExplicitType && EXTRA_TOOL_STEP_TYPES.has(rawExplicitType)) {
    // Keep tool-specific types unless a canvas transformer node/functionRef is attached
    const hasCanvasTransformer =
      rawExplicitType === "transformer" &&
      Boolean(
        normalized.transformerNodeId ||
          normalized.transformerRefNodeId ||
          normalized.transformerName ||
          normalized.functionRef,
      );
    if (!hasCanvasTransformer) {
      normalized.type = rawExplicitType;
    }
  }

  return normalized;
}

export function normalizeLangGraphToolInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const name = pickNonEmptyString(next.name, next.toolName, next.label);
  if (name) next.name = name;
  if (next.label === undefined && name) {
    next.label = name;
  }

  const toolId = pickNonEmptyString(next.toolId, next.id);
  if (toolId) {
    next.id = toolId;
    next.toolId = toolId;
  }

  if (next.inputFields !== undefined) {
    next.inputFields = normalizeParamList(next.inputFields);
  }
  if (next.outputFields !== undefined) {
    next.outputFields = normalizeParamList(next.outputFields);
  }

  const rawReturnBinding = parseJsonIfString(next.returnBinding);
  if (isPlainObject(rawReturnBinding)) {
    next.returnBinding = normalizeInputBinding(rawReturnBinding);
  }

  let rawSteps = parseJsonIfString(next.pipelineSteps ?? next.steps);
  if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
  if (Array.isArray(rawSteps)) {
    next.pipelineSteps = rawSteps.map(normalizeToolStepItem);
  }
  delete next.steps;

  return next;
}

function parseToolInputSchemaFields(
  inputFields: unknown,
  inputSchema: unknown,
): ParamFieldLike[] {
  if (Array.isArray(inputFields) && inputFields.length > 0) {
    return inputFields
      .filter((f): f is Record<string, unknown> => isPlainObject(f) && typeof f.name === "string")
      .map((f) => ({
        id: typeof f.id === "string" && f.id.trim() ? f.id : generateCanvasId("param"),
        name: String(f.name).trim(),
        type: typeof f.type === "string" && f.type.trim() ? f.type : "string",
        required: typeof f.required === "boolean" ? f.required : true,
        ...(typeof f.description === "string" ? { description: f.description } : {}),
        ...(typeof f.defaultValue === "string" ? { defaultValue: f.defaultValue } : {}),
      }));
  }

  if (typeof inputSchema === "string" && inputSchema.trim()) {
    try {
      const parsed = JSON.parse(inputSchema) as {
        properties?: Record<string, { type?: string; description?: string }>;
        required?: string[];
      };
      if (parsed && typeof parsed === "object" && isPlainObject(parsed.properties)) {
        const reqSet = new Set(Array.isArray(parsed.required) ? parsed.required : []);
        return Object.entries(parsed.properties).map(([key, prop]) => ({
          id: generateCanvasId("param"),
          name: key,
          type: typeof prop?.type === "string" ? prop.type : "string",
          required: reqSet.size > 0 ? reqSet.has(key) : true,
          ...(typeof prop?.description === "string"
            ? { description: prop.description }
            : {}),
        }));
      }
    } catch {
      // Ignore invalid JSON schema strings
    }
  }
  return [];
}

function normalizeParamFieldsForSchema(
  fields: unknown,
): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(fields)) return undefined;
  return fields
    .filter((f): f is Record<string, unknown> => isPlainObject(f) && typeof f.name === "string" && f.name.trim().length > 0)
    .map((f) => ({
      ...f,
      id: typeof f.id === "string" && f.id.trim() ? f.id : generateCanvasId("param"),
      name: String(f.name).trim(),
      type: typeof f.type === "string" && f.type.trim() ? f.type : "string",
      required: typeof f.required === "boolean" ? f.required : true,
    }));
}

function sanitizeToolPipelineStepForSchema(
  step: PipelineStepLike,
  priorSteps: readonly PipelineStepLike[],
): Record<string, unknown> {
  const stepRecord = step as Record<string, unknown>;
  const stepId =
    typeof stepRecord.id === "string" && stepRecord.id.trim()
      ? stepRecord.id
      : generateCanvasId("tool_step");
  const stepLabel =
    (typeof stepRecord.label === "string" && stepRecord.label.trim()) ||
    (typeof stepRecord.name === "string" && stepRecord.name.trim()) ||
    step.type;
  const stepName =
    (typeof stepRecord.name === "string" && stepRecord.name.trim()) ||
    stepLabel;

  const isExtraOnlyType =
    step.type === "state_updates" ||
    step.type === "llm_call" ||
    step.type === "tools" ||
    step.type === "structured_output" ||
    step.type === "middleware" ||
    step.type === "streaming" ||
    step.type === "transformer";

  // Ensure step_output references inside bindings resolve to actual step IDs even for extra types
  const resolvedBindings = Array.isArray(step.inputBindings)
    ? step.inputBindings.map((b) => {
        if (b.source?.kind === "step_output") {
          const srcStepId = typeof b.source.stepId === "string" ? b.source.stepId : undefined;
          const resolvedId = resolvePriorStepId(srcStepId, priorSteps);
          return {
            argName: b.argName,
            source: {
              ...b.source,
              stepId: resolvedId || srcStepId || "",
            },
          };
        }
        return b;
      })
    : undefined;

  if (isExtraOnlyType) {
    const out: Record<string, unknown> = {
      id: stepId,
      name: stepName,
      label: stepLabel,
      type: step.type,
      enabled: step.enabled ?? true,
    };
    for (const k of [
      "description",
      "outputVariable",
      "declarationKind",
      "outputSchema",
      "customCode",
      "transformerRef",
      "transformerNodeId",
      "transformerRefNodeId",
      "transformerName",
      "systemPrompt",
      "pushProtocol",
      "llmConfig",
    ] as const) {
      if (stepRecord[k] !== undefined) out[k] = stepRecord[k];
    }
    if (resolvedBindings !== undefined) out.inputBindings = resolvedBindings;
    return out;
  }

  // Generic pipelineStepSchema step
  const rawFnRef = isPlainObject(stepRecord.functionRef)
    ? { ...stepRecord.functionRef }
    : undefined;
  if (rawFnRef && typeof rawFnRef.name === "string" && typeof rawFnRef.importPath !== "string") {
    rawFnRef.importPath = "";
  }

  const out: Record<string, unknown> = {
    ...stepRecord,
    id: stepId,
    name: stepName,
    label: stepLabel,
    enabled: step.enabled ?? true,
    ...(resolvedBindings !== undefined ? { inputBindings: resolvedBindings } : {}),
    ...(rawFnRef ? { functionRef: rawFnRef } : {}),
  };

  for (const nestedKey of [
    "thenSteps",
    "elseSteps",
    "trySteps",
    "catchSteps",
    "loopBody",
    "cacheMissSteps",
    "switchDefault",
  ] as const) {
    if (Array.isArray(out[nestedKey])) {
      out[nestedKey] = (out[nestedKey] as PipelineStepLike[]).map((nested) =>
        sanitizeToolPipelineStepForSchema(nested, priorSteps),
      );
    }
  }

  if (Array.isArray(out.switchCases)) {
    out.switchCases = (out.switchCases as Array<Record<string, unknown>>).map((c) => ({
      ...c,
      steps: Array.isArray(c.steps)
        ? (c.steps as PipelineStepLike[]).map((ns) =>
            sanitizeToolPipelineStepForSchema(ns, priorSteps),
          )
        : [],
    }));
  }

  if (Array.isArray(out.parallelBranches)) {
    out.parallelBranches = (out.parallelBranches as Array<Record<string, unknown>>).map((b) => ({
      ...b,
      steps: Array.isArray(b.steps)
        ? (b.steps as PipelineStepLike[]).map((ns) =>
            sanitizeToolPipelineStepForSchema(ns, priorSteps),
          )
        : [],
    }));
  }

  return out;
}

export function enrichToolPipelineSteps(params: {
  steps: readonly PipelineStepLike[];
  existingSteps?: readonly PipelineStepLike[];
  nodes: readonly NodeLike[];
  inputFields?: unknown;
  inputSchema?: unknown;
}): PipelineStepLike[] {
  const { steps, existingSteps, nodes, inputFields, inputSchema } = params;
  if (!steps || steps.length === 0) return [];

  const transformerNodes = nodes.filter(
    (n) => n.type === "transformer" || n.type === "transformer_ref",
  );

  const normalizeKey = (v: unknown): string =>
    typeof v === "string" ? v.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() : "";

  const parsedFields = parseToolInputSchemaFields(inputFields, inputSchema);
  const syntheticEndpoint: EndpointDataForBinding = {
    type: "POST",
    name: "langgraph-tool",
    requestBody: {
      fields: parsedFields,
    },
    pipelineSteps: steps.map((s) => {
      const rec = s as Record<string, unknown>;
      const stepName =
        (typeof s.name === "string" && s.name.trim()) ||
        (typeof rec.label === "string" && rec.label.trim()) ||
        s.type;
      const candidateKey = normalizeKey(
        s.functionRef?.name || rec.transformerName || s.operationId || stepName,
      );
      const matchesCanvasTransformer =
        (s.type === "transformer" || s.type === "transform") &&
        transformerNodes.some(
          (tn) =>
            (s.transformerNodeId && tn.id === s.transformerNodeId) ||
            (candidateKey.length > 0 &&
              (normalizeKey(tn.data?.functionName) === candidateKey ||
                normalizeKey(tn.data?.label) === candidateKey)),
        );
      return {
        ...s,
        type: matchesCanvasTransformer ? "transform" : s.type,
        id:
          typeof s.id === "string" && s.id.trim()
            ? s.id
            : generateCanvasId("tool_step"),
        name: stepName,
      };
    }),
  };

  const enriched = enrichEndpointPipelineSteps(syntheticEndpoint, nodes, {
    existingSteps,
  });

  const resultSteps: PipelineStepLike[] = [];
  for (const s of enriched.pipelineSteps || []) {
    const sanitized = sanitizeToolPipelineStepForSchema(s, resultSteps);
    resultSteps.push(sanitized as PipelineStepLike);
  }
  return resultSteps;
}

export function normalizeAndEnrichLangGraphTools(params: {
  tools: Array<Record<string, unknown>>;
  existingTools?: Array<Record<string, unknown>>;
  nodes: readonly NodeLike[];
}): Array<Record<string, unknown>> {
  const { tools, existingTools = [], nodes } = params;

  return tools.map((rawTool) => {
    const normalized = normalizeLangGraphToolInput(rawTool) as Record<string, unknown>;
    const toolId =
      pickNonEmptyString(normalized.toolId, normalized.id) ||
      generateCanvasId("lgtool");
    const toolName =
      pickNonEmptyString(normalized.name, normalized.label) || "my_tool";

    const existingMatch = existingTools.find(
      (et) =>
        (typeof et.toolId === "string" && et.toolId === toolId) ||
        (typeof et.id === "string" && et.id === toolId) ||
        (typeof et.name === "string" &&
          et.name.trim().toLowerCase() === toolName.toLowerCase()),
    );

    const normalizedInputFields = normalizeParamFieldsForSchema(
      normalized.inputFields ?? existingMatch?.inputFields,
    );
    const normalizedOutputFields = normalizeParamFieldsForSchema(
      normalized.outputFields ?? existingMatch?.outputFields,
    );

    const rawSteps = Array.isArray(normalized.pipelineSteps)
      ? (normalized.pipelineSteps as PipelineStepLike[])
      : undefined;
    const existingSteps = Array.isArray(existingMatch?.pipelineSteps)
      ? (existingMatch.pipelineSteps as PipelineStepLike[])
      : [];

    const enrichedSteps =
      rawSteps !== undefined
        ? enrichToolPipelineSteps({
            steps: rawSteps,
            existingSteps,
            nodes,
            inputFields: normalizedInputFields,
            inputSchema: normalized.inputSchema ?? existingMatch?.inputSchema,
          })
        : undefined;

    const effectiveSteps = enrichedSteps ?? existingSteps;

    // Resolve returnBinding.source.stepId against final pipelineSteps
    let resolvedReturnBinding =
      normalized.returnBinding !== undefined
        ? normalized.returnBinding
        : existingMatch?.returnBinding;
    if (isPlainObject(resolvedReturnBinding)) {
      const normalizedSource = normalizeStepSource(resolvedReturnBinding.source) as
        | SourceRefLike
        | undefined;
      if (normalizedSource?.kind === "step_output") {
        const resolvedStepId = resolvePriorStepId(
          typeof normalizedSource.stepId === "string"
            ? normalizedSource.stepId
            : undefined,
          effectiveSteps,
        );
        resolvedReturnBinding = {
          argName:
            typeof resolvedReturnBinding.argName === "string" &&
            resolvedReturnBinding.argName.trim()
              ? resolvedReturnBinding.argName
              : "returnValue",
          source: {
            ...normalizedSource,
            stepId: resolvedStepId || normalizedSource.stepId || "",
          },
        };
      } else if (normalizedSource) {
        resolvedReturnBinding = {
          argName:
            typeof resolvedReturnBinding.argName === "string" &&
            resolvedReturnBinding.argName.trim()
              ? resolvedReturnBinding.argName
              : "returnValue",
          source: normalizedSource,
        };
      }
    }

    const implementationMode =
      normalized.implementationMode ??
      existingMatch?.implementationMode ??
      (effectiveSteps.length > 0 ? "pipeline" : undefined);

    const normalizedTestCases = Array.isArray(normalized.testCases)
      ? normalized.testCases
          .filter((tc): tc is Record<string, unknown> => isPlainObject(tc))
          .map((tc) => ({
            ...tc,
            id:
              typeof tc.id === "string" && tc.id.trim()
                ? tc.id
                : generateCanvasId("tc"),
          }))
      : existingMatch?.testCases;

    return {
      ...(existingMatch || {}),
      ...normalized,
      id: (existingMatch?.id as string | undefined) || toolId,
      toolId: (existingMatch?.toolId as string | undefined) || toolId,
      name: toolName,
      label: pickNonEmptyString(normalized.label, existingMatch?.label, toolName) || "Tool",
      description:
        typeof normalized.description === "string"
          ? normalized.description
          : typeof existingMatch?.description === "string"
            ? existingMatch.description
            : "",
      source:
        normalized.source === "canvas_edge"
          ? "inline"
          : (normalized.source ?? existingMatch?.source ?? "inline"),
      ...(normalizedInputFields !== undefined
        ? { inputFields: normalizedInputFields }
        : {}),
      ...(normalizedOutputFields !== undefined
        ? { outputFields: normalizedOutputFields }
        : {}),
      ...(enrichedSteps !== undefined ? { pipelineSteps: enrichedSteps } : {}),
      ...(resolvedReturnBinding !== undefined
        ? { returnBinding: resolvedReturnBinding }
        : {}),
      ...(implementationMode !== undefined ? { implementationMode } : {}),
      ...(normalizedTestCases !== undefined
        ? { testCases: normalizedTestCases }
        : {}),
    };
  });
}

export function mergeToolDefinitionsByIdOrName(
  existingTools: Array<Record<string, unknown>>,
  incomingTools: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const merged = existingTools.map((t) => ({ ...t }));

  for (const inc of incomingTools) {
    const incId = pickNonEmptyString(inc.toolId, inc.id);
    const incName = pickNonEmptyString(inc.name)?.toLowerCase();

    const matchIdx = merged.findIndex((ex) => {
      const exId = pickNonEmptyString(ex.toolId, ex.id);
      const exName = pickNonEmptyString(ex.name)?.toLowerCase();
      if (incId && exId && incId === exId) return true;
      if (incName && exName && incName === exName) return true;
      return false;
    });

    if (matchIdx >= 0) {
      merged[matchIdx] = {
        ...merged[matchIdx],
        ...inc,
        id: pickNonEmptyString(merged[matchIdx]!.id, inc.id, inc.toolId)!,
        toolId: pickNonEmptyString(merged[matchIdx]!.toolId, inc.toolId, inc.id)!,
      };
    } else {
      merged.push(inc);
    }
  }

  return merged;
}

function normalizeUpsertLangGraphToolPipelineStepsInput(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const next = stripNullishFields(raw);

  const nodeId = pickNonEmptyString(
    next.nodeId,
    next.langGraphNodeId,
    next.langgraphNodeId,
    next.agentNodeId,
  );
  if (nodeId) next.nodeId = nodeId;

  const toolId = pickNonEmptyString(next.toolId, next.id);
  if (toolId) next.toolId = toolId;

  const toolName = pickNonEmptyString(next.toolName, next.name, next.label);
  if (toolName) next.toolName = toolName;

  if (next.inputFields !== undefined) {
    next.inputFields = normalizeParamList(next.inputFields);
  }
  if (next.outputFields !== undefined) {
    next.outputFields = normalizeParamList(next.outputFields);
  }

  const rawReturnBinding = parseJsonIfString(next.returnBinding);
  if (isPlainObject(rawReturnBinding)) {
    next.returnBinding = normalizeInputBinding(rawReturnBinding);
  }

  let rawSteps = parseJsonIfString(next.pipelineSteps ?? next.steps);
  if (isPlainObject(rawSteps)) rawSteps = [rawSteps];
  if (Array.isArray(rawSteps)) {
    next.pipelineSteps = rawSteps.map(normalizeToolStepItem);
  }
  delete next.steps;

  return next;
}

export const upsertLangGraphToolPipelineStepsBaseSchema = z.object({
  nodeId: z
    .string()
    .optional()
    .describe("Existing `langgraph` node ID (optional if only one `langgraph` node exists on canvas)"),
  toolId: z
    .string()
    .optional()
    .describe("Existing tool ID (`id` / `toolId`) on the LangGraph node"),
  toolName: z
    .string()
    .optional()
    .describe("Tool function name (e.g. 'lookup_order'); matches existing tool or creates one if missing"),
  description: z.string().optional().describe("Tool description (recommended when creating a new tool)"),
  inputFields: z
    .array(paramSchemaField)
    .optional()
    .describe("Typed tool input arguments exposed as `input.*` (`req_body` source in steps)"),
  inputSchema: z.string().optional().describe("Optional JSON Schema string for tool inputs"),
  returnType: z
    .enum(["string", "object", "content_blocks", "command"])
    .optional(),
  outputFields: z.array(paramSchemaField).optional(),
  outputSchema: z.string().optional(),
  returnBinding: inputBindingSchema
    .optional()
    .describe("Explicit return expression binding (e.g. { argName: 'returnValue', source: { kind: 'step_output', stepId: 'fetchOrder' } })"),
  commandConfig: z
    .object({
      stateUpdates: z.array(
        z.object({
          channelKey: z.string(),
          mode: z.enum(["set", "append", "expression"]).optional(),
          value: z.string().optional(),
        }),
      ),
    })
    .optional(),
  attachToStepId: z
    .string()
    .optional()
    .describe("Optional graphStep ID (e.g. `llm_call` or `tool_node`) to wire this tool to via ToolRef"),
  mode: z
    .enum(["replace", "append"])
    .default("replace")
    .describe("'replace' overwrites this tool's pipelineSteps[], 'append' adds steps to the end"),
  pipelineSteps: z
    .array(langGraphToolPipelineStepSchema)
    .min(1)
    .describe("Ordered pipeline steps for the LangGraphCanvasToolNode"),
});

function normalizeChannelDefaultValue(
  val: unknown,
): string | number | boolean | string[] | Record<string, string | number | boolean> | undefined {
  if (
    typeof val === "string" ||
    typeof val === "number" ||
    typeof val === "boolean"
  ) {
    return val;
  }
  if (Array.isArray(val) && val.every((item) => typeof item === "string")) {
    return val;
  }
  if (isPlainObject(val)) {
    const out: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(val)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        out[k] = v;
      }
    }
    return out;
  }
  return undefined;
}

function normalizeCustomTypeItem(raw: unknown) {
  const parsed = customTypeItemSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  return {
    ...parsed.data,
    fields: parsed.data.fields?.map((f, idx) => ({
      ...f,
      id: f.id || `field_${idx}`,
    })),
  };
}

function normalizeCustomTypesNodeList(
  list: z.infer<typeof langgraphDataSchema>["customTypesNodes"],
) {
  return list?.map((node) => ({
    ...node,
    types: node.types
      ?.map((item) => normalizeCustomTypeItem(item))
      .filter(
        (item): item is NonNullable<ReturnType<typeof normalizeCustomTypeItem>> =>
          item !== undefined,
      ),
  }));
}

export function toLangGraphSplitInput(
  parsedData: z.infer<typeof langgraphDataSchema>,
  fallbackLabel: string,
) {
  const {
    techStack: _dropTechStack,
    techVersion: _dropTechVersion,
    dbEngine: _dropDbEngine,
    dbEngineVersion: _dropDbEngineVersion,
    tools: _dropTools,
    inputChannels,
    stateChannels,
    customTypesNodes,
    typesDefinitions,
    toolDefinitions,
    agentDefinitions,
    graphEdges,
    ...rest
  } = parsedData;
  void _dropTechStack;
  void _dropTechVersion;
  void _dropDbEngine;
  void _dropDbEngineVersion;
  void _dropTools;
  return {
    ...rest,
    label: rest.label ?? fallbackLabel,
    ...(toolDefinitions
      ? {
          toolDefinitions: toolDefinitions.map((t) => ({
            ...t,
            source:
              t.source === "canvas_edge"
                ? ("inline" as const)
                : t.source,
            pipelineSteps: t.pipelineSteps?.map((step) => ({
              ...step,
              name: step.name ?? step.label ?? step.id,
            })),
          })),
        }
      : {}),
    ...(inputChannels
      ? {
          inputChannels: inputChannels.map((ch) => ({
            ...ch,
            type: ch.type === "json" ? ("object" as const) : ch.type,
            defaultValue: normalizeChannelDefaultValue(ch.defaultValue),
          })),
        }
      : {}),
    ...(stateChannels
      ? {
          stateChannels: stateChannels.map((ch) => ({
            ...ch,
            defaultValue: normalizeChannelDefaultValue(ch.defaultValue),
            customTypeSchema: ch.customTypeSchema
              ? normalizeCustomTypeItem(ch.customTypeSchema)
              : undefined,
          })),
        }
      : {}),
    ...(customTypesNodes
      ? { customTypesNodes: normalizeCustomTypesNodeList(customTypesNodes) }
      : {}),
    ...(typesDefinitions
      ? { typesDefinitions: normalizeCustomTypesNodeList(typesDefinitions) }
      : {}),
    ...(agentDefinitions
      ? {
          agentDefinitions: agentDefinitions.map((agent) => {
            const rawMc = isPlainObject(agent.modelConfig)
              ? agent.modelConfig
              : undefined;
            const modelConfig = rawMc
              ? {
                  provider:
                    typeof rawMc.provider === "string" ? rawMc.provider : "",
                  model: typeof rawMc.model === "string" ? rawMc.model : "",
                  ...(typeof rawMc.temperature === "number"
                    ? { temperature: rawMc.temperature }
                    : {}),
                  ...(typeof rawMc.maxTokens === "number"
                    ? { maxTokens: rawMc.maxTokens }
                    : {}),
                  ...(typeof rawMc.systemPrompt === "string"
                    ? { systemPrompt: rawMc.systemPrompt }
                    : {}),
                  ...(typeof rawMc.customLlmNodeId === "string"
                    ? { customLlmNodeId: rawMc.customLlmNodeId }
                    : {}),
                }
              : undefined;
            const stateUpdates = agent.stateUpdates?.map((su) => ({
              channelKey: su.channelKey,
              ...(su.value !== undefined ? { value: su.value } : {}),
              mode:
                su.mode === "append"
                  ? ("append" as const)
                  : su.mode === "replace"
                    ? ("set" as const)
                    : su.mode !== undefined
                      ? ("expression" as const)
                      : undefined,
            }));
            return {
              ...agent,
              modelConfig,
              stateUpdates,
              responseFormat: agent.responseFormat
                ? {
                    ...agent.responseFormat,
                    schemaType:
                      agent.responseFormat.schemaType === "custom"
                        ? ("json_schema" as const)
                        : agent.responseFormat.schemaType,
                  }
                : undefined,
            };
          }),
        }
      : {}),
    ...(graphEdges
      ? {
          graphEdges: graphEdges.map((edge) => ({
            ...edge,
            condition:
              edge.condition &&
              ("field" in edge.condition || "operator" in edge.condition)
                ? {
                    ...("field" in edge.condition &&
                    edge.condition.field !== undefined
                      ? { field: edge.condition.field }
                      : {}),
                    ...("operator" in edge.condition &&
                    typeof edge.condition.operator === "string"
                      ? { operator: edge.condition.operator }
                      : {}),
                    ...("value" in edge.condition &&
                    edge.condition.value !== undefined
                      ? { value: edge.condition.value }
                      : {}),
                  }
                : undefined,
          })),
        }
      : {}),
  };
}

export const upsertLangGraphToolPipelineStepsTool = tool(
  async (input, config) => {
    const { projectId, convex } = resolveToolContext(config);
    const snapshot = await fetchCanvasElements(convex, projectId);
    const { nodes } = snapshotToCanvasRecords(snapshot);

    const lgNodes = nodes.filter((n) => n.type === "langgraph");
    const existing = input.nodeId
      ? lgNodes.find((n) => n.id === input.nodeId)
      : lgNodes.length === 1
        ? lgNodes[0]
        : undefined;

    if (!existing) {
      return JSON.stringify({
        ok: false,
        error: "langgraph_node_not_found",
        message: input.nodeId
          ? `LangGraph node "${input.nodeId}" not found.`
          : lgNodes.length === 0
            ? "No `langgraph` node found on canvas. Create one first with `upsert_langgraph_agent`."
            : "Multiple `langgraph` nodes exist on canvas. Pass `nodeId` to specify which one.",
      });
    }

    const existingData = (existing.data || {}) as Record<string, unknown>;
    const existingTools = Array.isArray(existingData.toolDefinitions)
      ? (existingData.toolDefinitions as Array<Record<string, unknown>>)
      : [];

    const matchedTool = existingTools.find((t) => {
      if (input.toolId && (t.toolId === input.toolId || t.id === input.toolId)) {
        return true;
      }
      if (
        input.toolName &&
        typeof t.name === "string" &&
        t.name.trim().toLowerCase() === input.toolName.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    if (!matchedTool && !input.toolName && !input.toolId) {
      return JSON.stringify({
        ok: false,
        error: "tool_identifier_required",
        message:
          "Provide `toolId` or `toolName` to identify which LangGraph Tool node to update (or create).",
      });
    }

    const resolvedToolId =
      pickNonEmptyString(matchedTool?.toolId, matchedTool?.id, input.toolId) ||
      generateCanvasId("lgtool");
    const resolvedToolName =
      pickNonEmptyString(input.toolName, matchedTool?.name, matchedTool?.label) ||
      "my_tool";

    const existingSteps = Array.isArray(matchedTool?.pipelineSteps)
      ? (matchedTool.pipelineSteps as PipelineStepLike[])
      : [];
    const incomingSteps = input.pipelineSteps as unknown as PipelineStepLike[];
    const combinedRawSteps =
      input.mode === "append"
        ? [...existingSteps, ...incomingSteps]
        : incomingSteps;

    const updatedToolInput: Record<string, unknown> = {
      ...(matchedTool || {}),
      id: resolvedToolId,
      toolId: resolvedToolId,
      name: resolvedToolName,
      label: pickNonEmptyString(matchedTool?.label, resolvedToolName) || "Tool",
      description:
        input.description ??
        (typeof matchedTool?.description === "string" ? matchedTool.description : ""),
      source:
        matchedTool?.source === "canvas_edge"
          ? "inline"
          : (matchedTool?.source ?? "inline"),
      implementationMode: "pipeline",
      pipelineSteps: combinedRawSteps,
      ...(input.inputFields !== undefined ? { inputFields: input.inputFields } : {}),
      ...(input.inputSchema !== undefined ? { inputSchema: input.inputSchema } : {}),
      ...(input.returnType !== undefined ? { returnType: input.returnType } : {}),
      ...(input.outputFields !== undefined ? { outputFields: input.outputFields } : {}),
      ...(input.outputSchema !== undefined ? { outputSchema: input.outputSchema } : {}),
      ...(input.returnBinding !== undefined ? { returnBinding: input.returnBinding } : {}),
      ...(input.commandConfig !== undefined ? { commandConfig: input.commandConfig } : {}),
    };

    const enrichedToolList = normalizeAndEnrichLangGraphTools({
      tools: [updatedToolInput],
      existingTools,
      nodes,
    });
    const mergedTools = mergeToolDefinitionsByIdOrName(
      existingTools,
      enrichedToolList,
    );

    const existingStepsOnGraph =
      (existingData.graphSteps as LangGraphStepConfig[] | undefined) || [];
    const existingEdgesOnGraph =
      (existingData.graphEdges as LangGraphEdgeConfig[] | undefined) || [];
    const existingToolRefs = Array.isArray(existingData.customToolRefNodes)
      ? (existingData.customToolRefNodes as Array<{
          id: string;
          label?: string;
          toolRef?: string;
          toolRefs?: string[];
          position?: { x: number; y: number };
        }>).map((r) => ({ ...r }))
      : [];
    const existingAgents = Array.isArray(existingData.agentDefinitions)
      ? (existingData.agentDefinitions as Array<Record<string, unknown>>).map((a) => ({ ...a }))
      : [];

    let updatedGraphSteps = existingStepsOnGraph;
    const updatedEdges = [...existingEdgesOnGraph];

    if (input.attachToStepId) {
      const targetStep = existingStepsOnGraph.find(
        (s) =>
          s.id === input.attachToStepId ||
          s.name.toLowerCase() === input.attachToStepId!.toLowerCase(),
      );
      const targetAgent = existingAgents.find(
        (a) =>
          a.agentId === input.attachToStepId ||
          a.id === input.attachToStepId ||
          (typeof a.name === "string" &&
            a.name.toLowerCase() === input.attachToStepId!.toLowerCase()),
      );
      const ownerId =
        targetStep?.id ||
        (typeof targetAgent?.agentId === "string"
          ? targetAgent.agentId
          : typeof targetAgent?.id === "string"
            ? targetAgent.id
            : undefined);

      if (ownerId) {
        const ownerToolIds = targetStep
          ? Array.isArray(targetStep.tools)
            ? targetStep.tools
            : []
          : Array.isArray(targetAgent?.tools)
            ? (targetAgent.tools as string[])
            : [];
        const existingRef = existingToolRefs.find(
          (r) => ownerToolIds.includes(r.id) || r.id === `tool_ref_${ownerId}`,
        );
        const bridgeId = existingRef?.id || `tool_ref_${ownerId}`;
        if (!existingRef) {
          existingToolRefs.push({
            id: bridgeId,
            label: "Tool Ref",
            toolRef: resolvedToolId,
            toolRefs: [resolvedToolId],
            position: { x: 820, y: 350 },
          });
        } else {
          const refs = Array.from(
            new Set([
              ...(existingRef.toolRefs ||
                (existingRef.toolRef ? [existingRef.toolRef] : [])),
              resolvedToolId,
            ]),
          );
          existingRef.toolRefs = refs;
          existingRef.toolRef = refs[0];
        }

        if (
          !updatedEdges.some(
            (e) =>
              e.source === resolvedToolId &&
              e.targets.some((t) => t.id === bridgeId),
          )
        ) {
          updatedEdges.push({
            id: `edge_${resolvedToolId}_${bridgeId}`,
            source: resolvedToolId,
            sourceHandle: HANDLE_TOOL_OUT,
            targetHandle: HANDLE_TOOL_IN,
            targets: [
              { id: bridgeId, kind: "step", targetHandle: HANDLE_TOOL_IN },
            ],
          });
        }
        if (
          !updatedEdges.some(
            (e) =>
              e.source === bridgeId && e.targets.some((t) => t.id === ownerId),
          )
        ) {
          updatedEdges.push({
            id: `edge_${bridgeId}_${ownerId}`,
            source: bridgeId,
            sourceHandle: HANDLE_TOOL_OUT,
            targetHandle: HANDLE_TOOL_IN,
            targets: [
              { id: ownerId, kind: "step", targetHandle: HANDLE_TOOL_IN },
            ],
          });
        }

        if (targetStep) {
          updatedGraphSteps = existingStepsOnGraph.map((s) =>
            s.id === ownerId
              ? {
                  ...s,
                  tools: Array.from(new Set([...(s.tools || []), bridgeId])),
                }
              : s,
          );
        } else if (targetAgent) {
          targetAgent.tools = Array.from(
            new Set([...ownerToolIds, bridgeId]),
          );
        }
      }
    }

    const mergedData = ensureLangGraphDataReachability({
      ...existingData,
      toolDefinitions: mergedTools,
      ...(input.attachToStepId
        ? {
            graphSteps: updatedGraphSteps,
            graphEdges: updatedEdges,
            customToolRefNodes: existingToolRefs,
            ...(existingAgents.length > 0
              ? { agentDefinitions: existingAgents }
              : {}),
          }
        : {}),
    });
    const schemaCheck = validateNodeDataAgainstSchema("langgraph", mergedData);
    if (!schemaCheck.ok) {
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: schemaCheck.message,
      });
    }

    const parsedLangGraph = langgraphDataSchema.safeParse(mergedData);
    if (!parsedLangGraph.success) {
      const details = parsedLangGraph.error.issues
        .slice(0, 4)
        .map((iss) => `${iss.path.join(".") || "data"}: ${iss.message}`)
        .join("; ");
      return JSON.stringify({
        ok: false,
        error: "invalid_langgraph_schema",
        message: details,
      });
    }

    const splitBase = toLangGraphSplitInput(
      parsedLangGraph.data,
      String(existingData.label || "AI Agent Graph"),
    );

    const { slimData, bundle } = splitLangGraphNodeData(existing.id, {
      ...splitBase,
      // Preserve rich Convex/UI fields that Zod strips or defaults during validation
      ...(isPlainObject(existingData.memoryConfig)
        ? {
            memoryConfig: existingData.memoryConfig as typeof splitBase.memoryConfig,
          }
        : {}),
      ...(Array.isArray(existingData.inputChannels)
        ? {
            inputChannels: existingData.inputChannels as typeof splitBase.inputChannels,
          }
        : {}),
      ...(Array.isArray(existingData.memoryDefinitions)
        ? {
            memoryDefinitions: existingData.memoryDefinitions as typeof splitBase.memoryDefinitions,
          }
        : {}),
      ...(Array.isArray(existingData.envVars)
        ? { envVars: existingData.envVars as typeof splitBase.envVars }
        : {}),
    });

    await convexUpsertNode(
      convex,
      projectId,
      existing.id,
      "langgraph",
      existing.position || computeNextTierPosition(nodes, "langgraph"),
      {
        ...slimData,
        studioNormalized: true,
      },
    );
    await convexSyncLangGraphStudio(convex, projectId, bundle);

    const savedTool = (parsedLangGraph.data.toolDefinitions || []).find(
      (t) => t.toolId === resolvedToolId || t.id === resolvedToolId,
    );
    const savedSteps = Array.isArray(savedTool?.pipelineSteps)
      ? savedTool.pipelineSteps
      : [];

    return JSON.stringify({
      ok: true,
      nodeId: existing.id,
      toolId: resolvedToolId,
      toolName: savedTool?.name || resolvedToolName,
      implementationMode: savedTool?.implementationMode || "pipeline",
      pipelineStepsCount: savedSteps.length,
      steps: savedSteps.map((s) => ({
        id: s.id,
        name: s.name ?? ("label" in s ? s.label : undefined) ?? s.type,
        type: s.type,
        outputVariable: s.outputVariable,
      })),
    });
  },
  {
    name: "upsert_langgraph_tool_pipeline_steps",
    description:
      "Add or update declarative `pipelineSteps[]` (such as `db_operation`, `redis_operation`, `storage_operation`, `external_call`, `service_call`, `kafka_publish`, `transform`, `variable`, `condition`, `try_catch`, `switch`, `loop`, `parallel`) on a `LangGraphCanvasToolNode` (`toolDefinitions[]`) inside an existing `langgraph` node, preserving all sibling tools and graph edges. For custom calculations or TypeScript transformations, create a `TransformerNode` via `upsert_transformer` first and reference it with `type: \"transform\"` (`transformerNodeId` / `functionRef.name`) rather than writing inline `customCode`.",
    verboseParsingErrors: true,
    schema: z.preprocess(
      normalizeUpsertLangGraphToolPipelineStepsInput,
      upsertLangGraphToolPipelineStepsBaseSchema,
    ),
  },
);
