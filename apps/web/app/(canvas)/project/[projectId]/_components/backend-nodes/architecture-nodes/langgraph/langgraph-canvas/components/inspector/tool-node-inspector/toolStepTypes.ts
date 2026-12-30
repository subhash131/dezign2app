import {
  Database,
  Zap,
  HardDrive,
  Globe,
  Cloud,
  Radio,
  Shuffle,
  Variable,
  GitBranch,
  ShieldAlert,
  GitFork,
  Repeat,
  Layers,
  Terminal,
} from "lucide-react";
import type {
  ToolNodeData,
  ToolImplementationMode,
  LangGraphNodeStepType,
  LangGraphNodePipelineStep,
  LangGraphStateChannel,
  Parameter,
  AvailableSource,
  PipelineStepDraft,
  BackendNode,
} from "@workspace/canvas";
import { resolveStepOutputPaths } from "@/app/(canvas)/project/[projectId]/_components/config-sidebar/pipeline-step-editor/source-paths/step-resolvers";
import {
  parseSchemaJsonToFields,
  schemaFieldsToJsonSchema,
} from "../agent-inspector/AgentStructuredOutputSection";
import { toCamelCase } from "../agent-inspector/AgentPromptVariablePicker";

/**
 * Pipeline step types supported inside a LangGraph Tool.
 * Omits Agent-only steps like `llm_call` and `state_updates`.
 */
export const ADDABLE_TOOL_STEP_TYPES: readonly LangGraphNodeStepType[] = [
  "db_operation",
  "redis_operation",
  "storage_operation",
  "external_call",
  "service_call",
  "kafka_publish",
  "transformer",
  "variable",
  "condition",
  "try_catch",
  "switch",
  "loop",
  "parallel",
];

export const TOOL_STEP_ICON_FALLBACK = {
  db_operation: Database,
  redis_operation: Zap,
  storage_operation: HardDrive,
  external_call: Globe,
  service_call: Cloud,
  kafka_publish: Radio,
  transformer: Shuffle,
  variable: Variable,
  condition: GitBranch,
  try_catch: ShieldAlert,
  switch: GitFork,
  loop: Repeat,
  parallel: Layers,
  custom_code: Terminal,
} as const;

export function isGenericToolPipelineStep(
  step: LangGraphNodePipelineStep,
): step is PipelineStepDraft {
  return (
    step.type !== "custom_code" &&
    step.type !== "transformer" &&
    step.type !== "transform" &&
    step.type !== "llm_call" &&
    step.type !== "state_updates" &&
    step.type !== "streaming" &&
    step.type !== "tools" &&
    step.type !== "structured_output" &&
    step.type !== "middleware"
  );
}

/**
 * Converts LangGraphNodePipelineStep array into strict PipelineStepDraft array
 * without type assertions, mapping `transformer` -> `transform`.
 */
export function toPipelineStepDrafts(
  steps: LangGraphNodePipelineStep[],
): PipelineStepDraft[] {
  const drafts: PipelineStepDraft[] = [];
  for (const step of steps) {
    if (step.type === "transformer") {
      drafts.push({ ...step, type: "transform" });
    } else if (isGenericToolPipelineStep(step)) {
      drafts.push(step);
    }
  }
  return drafts;
}

/**
 * Resolves the effective implementation mode for an inline Tool node,
 * preserving backward compatibility with legacy code / prompt tools.
 */
export function resolveEffectiveToolMode(
  data: ToolNodeData,
): ToolImplementationMode {
  if (data.implementationMode) {
    return data.implementationMode;
  }
  if (data.pipelineSteps && data.pipelineSteps.length > 0) {
    return "pipeline";
  }
  if (data.functionBody && data.functionBody.trim().length > 0) {
    return "code";
  }
  if (data.prompt && data.prompt.trim().length > 0) {
    return "natural_language";
  }
  return "pipeline";
}

/**
 * Derives structured Parameter fields from either explicit `fields`
 * or a serialized JSON Schema string.
 */
export function resolveToolSchemaFields(
  fields?: Parameter[],
  schemaJson?: string,
): Parameter[] {
  if (fields && fields.length > 0) {
    return fields;
  }
  if (schemaJson && schemaJson.trim()) {
    return parseSchemaJsonToFields(schemaJson).fields;
  }
  return [];
}

/**
 * Converts structured Parameter fields back to a JSON Schema string.
 */
export function serializeToolSchemaFields(fields: Parameter[]): string {
  if (!fields || fields.length === 0) {
    return "";
  }
  return schemaFieldsToJsonSchema(fields);
}

/**
 * Builds extraSources passed into AgentGenericPipelineStepContent / useStepRowState
 * so steps inside a tool can bind `input.<field>` (and optionally `state.<channel>`).
 */
export function buildToolExtraSources(
  inputFields?: Parameter[],
  inputSchema?: string,
  stateChannels: LangGraphStateChannel[] = [],
): AvailableSource[] {
  const fields = resolveToolSchemaFields(inputFields, inputSchema);
  const sources: AvailableSource[] = [
    {
      id: "tool_input",
      label: "Tool Input (input)",
      kind: "req_body",
      rootVariableName: "input",
      paths: fields
        .filter((f) => Boolean(f.name?.trim()))
        .map((f) => ({
          path: f.name.trim(),
          type: f.isArray ? `${f.type}[]` : f.type || "string",
          description: f.description || `Tool argument: ${f.name.trim()}`,
        })),
    },
  ];

  if (stateChannels.length > 0) {
    sources.push({
      id: "state",
      label: "Graph State (state)",
      kind: "state",
      rootVariableName: "state",
      paths: stateChannels.map((c) => ({
        path: c.key,
        type: c.type || "string",
        description:
          c.defaultValue !== undefined
            ? String(c.defaultValue)
            : `State channel: ${c.key}`,
      })),
    });
  }

  return sources;
}

/**
 * Builds full availableSources (prior step outputs + tool input + env + inline)
 * for direct use with `BindingSourceEditor` outside `useStepRowState` (e.g. Return Binding).
 */
export function buildToolReturnSources(
  pipelineSteps: LangGraphNodePipelineStep[],
  inputFields?: Parameter[],
  inputSchema?: string,
  stateChannels: LangGraphStateChannel[] = [],
  allNodes: BackendNode[] = [],
): AvailableSource[] {
  const sources: AvailableSource[] = [];

  for (const s of pipelineSteps) {
    if (s.enabled === false) continue;
    const outVar = s.outputVariable?.trim() || toCamelCase(s.label || s.id);
    if (!outVar) continue;

    let resolvedPaths =
      s.type === "transformer" || isGenericToolPipelineStep(s) || s.type === "transform"
        ? resolveStepOutputPaths(
            (s.type === "transformer" ? { ...s, type: "transform" } : s) as PipelineStepDraft,
            allNodes,
          ).filter((p) => Boolean(p.path))
        : [];

    if (resolvedPaths.length === 0 && Array.isArray(s.outputSchema) && s.outputSchema.length > 0) {
      resolvedPaths = s.outputSchema
        .filter((os) => Boolean(os?.name))
        .map((os) => ({ path: os.name, type: os.type || "string" }));
    }

    sources.push({
      id: `step:${s.id}`,
      label: `${s.label || s.type} (${outVar})`,
      kind: "step_output",
      stepId: s.id,
      variableName: outVar,
      rootVariableName: outVar,
      paths: resolvedPaths,
    });
  }

  sources.push(...buildToolExtraSources(inputFields, inputSchema, stateChannels));
  sources.push({
    id: "env",
    label: "Environment Variables (process.env)",
    kind: "env",
    rootVariableName: "process.env",
    paths: [],
  });
  sources.push({
    id: "inline",
    label: "Static / Inline Value",
    kind: "inline",
    paths: [],
  });

  return sources;
}

/**
 * Creates a default pipeline step tailored for LangGraph Tool execution.
 */
export function createDefaultToolStep(
  type: LangGraphNodeStepType,
  existingSteps: LangGraphNodePipelineStep[],
): LangGraphNodePipelineStep {
  const typeCount = existingSteps.filter((s) => s.type === type).length + 1;
  const newStepId = `tool_step_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  let defaultLabel = `step${existingSteps.length + 1}`;
  let stepSpecificProps: Partial<LangGraphNodePipelineStep> = {};

  switch (type) {
    case "db_operation":
      defaultLabel = `dbOperation${typeCount}`;
      stepSpecificProps = {
        outputVariable: `dbResult${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "redis_operation":
      defaultLabel = `redis${typeCount}`;
      stepSpecificProps = {
        outputVariable: `cachedData${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "storage_operation":
      defaultLabel = `storage${typeCount}`;
      stepSpecificProps = {
        outputVariable: `storageResult${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "external_call":
      defaultLabel = `externalApi${typeCount}`;
      stepSpecificProps = {
        outputVariable: `apiResponse${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "service_call":
      defaultLabel = `serviceCall${typeCount}`;
      stepSpecificProps = {
        outputVariable: `serviceResponse${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "kafka_publish":
      defaultLabel = `kafkaPublish${typeCount}`;
      stepSpecificProps = {
        outputVariable: `publishResult${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "transformer":
    case "transform":
      defaultLabel = `transform${typeCount}`;
      stepSpecificProps = {
        outputVariable: `transformedData${typeCount}`,
        declarationKind: "const",
        inputBindings: [],
      };
      break;
    case "variable":
      defaultLabel = `variable${typeCount}`;
      stepSpecificProps = {
        outputVariable: `toolVar${typeCount}`,
        variableOperation: "declare",
        declarationKind: "const",
        variableDataType: "string",
      };
      break;
    case "condition":
      defaultLabel = `ifElse${typeCount}`;
      stepSpecificProps = {
        thenSteps: [],
        elseSteps: [],
      };
      break;
    case "try_catch":
      defaultLabel = `tryCatch${typeCount}`;
      stepSpecificProps = {
        trySteps: [],
        catchSteps: [],
      };
      break;
    case "switch":
      defaultLabel = `switch${typeCount}`;
      stepSpecificProps = {
        switchCases: [],
        switchDefault: [],
      };
      break;
    case "loop":
      defaultLabel = `loop${typeCount}`;
      stepSpecificProps = {
        outputVariable: `loopResults${typeCount}`,
        loopBody: [],
      };
      break;
    case "parallel":
      defaultLabel = `parallel${typeCount}`;
      stepSpecificProps = {
        outputVariable: `parallelResults${typeCount}`,
        parallelBranches: [],
      };
      break;
    case "custom_code":
      defaultLabel = `customCode${typeCount}`;
      stepSpecificProps = {
        outputVariable: `customResult${typeCount}`,
        declarationKind: "const",
        customCode:
          "// TypeScript logic inside tool(async (input) => { ... })\nconst result = { ok: true, input };\n",
      };
      break;
    default:
      stepSpecificProps = {
        outputVariable: `stepResult${existingSteps.length + 1}`,
        declarationKind: "const",
        inputBindings: [],
      };
  }

  return {
    id: newStepId,
    type,
    label: defaultLabel,
    name: defaultLabel,
    enabled: true,
    ...stepSpecificProps,
  };
}
