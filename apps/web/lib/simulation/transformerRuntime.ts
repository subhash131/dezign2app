import type {
  BackendNode,
  LangGraphCanvasEdge,
  LangGraphCanvasNode,
  PipelineStepInputBinding,
  PipelineStepInputSource,
  TransformerCanvasNode,
  TransformerParameter,
  TransformerRefCanvasNode,
} from "@workspace/canvas";
import { buildTranspiledTransformerBody } from "@/lib/utils/transpileTypeScriptBrowser";

export type StepStateValue =
  | string
  | number
  | boolean
  | object
  | null
  | undefined;

export type StepStateRecord = Record<string, StepStateValue>;

export type StepExecutionNode = LangGraphCanvasNode | BackendNode;

export type TransformerCapableNode =
  | TransformerCanvasNode
  | TransformerRefCanvasNode
  | BackendNode;

export interface TransformerExecutionConfig {
  id?: string;
  stepId?: string;
  name?: string;
  label?: string;
  code?: string;
  transformerNodeId?: string;
  transformerRef?: string;
  transformerRefNodeId?: string;
  functionRef?: {
    name?: string;
    importPath?: string;
  };
  customCode?: { body?: string } | string;
  inputBindings?: PipelineStepInputBinding[];
  outputVariable?: string;
  stateUpdates?: Array<{ channelKey: string; value?: string | number | boolean }>;
}

export type StepExecutionInputSource =
  | PipelineStepInputSource
  | { kind: "state"; field?: string; stepId?: string; value?: string | number | boolean };

export interface ResolveInputContext {
  state: Record<string, unknown>;
  reqBody?: Record<string, unknown>;
  stepOutputs: Map<string, StepStateValue>;
}

export interface ResolvedTransformerDef {
  id: string;
  name: string;
  code: string;
  isAsync: boolean;
  inputSchema?: TransformerParameter[];
  returnSchema?: TransformerParameter[];
}

function isTransformerCapableNode(
  node: StepExecutionNode,
): node is TransformerCapableNode {
  return node.type === "transformer" || node.type === "transformer_ref";
}

/**
 * Safely traverses nested objects and arrays using dot or bracket notation.
 * e.g. "user.profile.name" or "items[0].id"
 */
export function getNestedValue(
  target: object | null | undefined,
  path: string | undefined,
): StepStateValue {
  if (!target || !path) return target as StepStateValue;
  const parts = path
    .replace(/\[(\w+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
  let current: object | null | undefined = target;
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i];
    if (!key || !current || typeof current !== "object") return undefined;
    const value: StepStateValue = Reflect.get(current, key);
    if (i === parts.length - 1) return value;
    current = typeof value === "object" && value !== null ? value : null;
  }
  return current as StepStateValue;
}

/**
 * Resolves an individual StepSource / binding into an evaluation value.
 * Supports:
 * - "step_output": output from an above step (by step ID or outputVariable)
 * - "req_body" / "req_params" / "req_query" / "req_headers": from `reqBody` (tool input) or `state`
 * - "state": from graph state
 * - "inline": literal constant or template string with ${...} interpolation
 * - "env": process.env value
 */
export function resolveInputValue(
  source: StepExecutionInputSource | undefined,
  ctx: ResolveInputContext,
): StepStateValue {
  if (!source) return undefined;

  switch (source.kind) {
    case "step_output": {
      const stepSource = "stepId" in source ? source : undefined;
      if (!stepSource?.stepId) return undefined;
      const stepVal = ctx.stepOutputs.get(stepSource.stepId);
      if (stepSource.field && typeof stepVal === "object" && stepVal !== null) {
        return getNestedValue(stepVal, stepSource.field);
      }
      return stepVal;
    }
    case "req_body":
    case "req_params":
    case "req_query":
    case "req_headers": {
      const root = ctx.reqBody ?? ctx.state;
      if (source.field) {
        return getNestedValue(root, source.field);
      }
      return root;
    }
    case "state": {
      if (source.field) {
        return getNestedValue(ctx.state, source.field);
      }
      return ctx.state;
    }
    case "auth": {
      const authObj = ctx.state?.auth || ctx.state?.user || {
        username: "johndoe",
        id: "usr_mock_123",
        userId: "usr_mock_123",
        email: "john@example.com",
        role: "user",
        name: "John Doe",
        sessionToken: "sess_mock_token_abc",
        expiresAt: Date.now() + 86400000,
      };
      if (source.field) {
        return getNestedValue(authObj as object, source.field);
      }
      return authObj as StepStateValue;
    }
    case "env": {
      if (source.field && typeof process !== "undefined" && process.env) {
        return process.env[source.field];
      }
      return undefined;
    }
    case "inline": {
      const v = "value" in source ? source.value : undefined;
      if (typeof v === "string") {
        if (/\$\{([^}]+)\}/.test(v)) {
          return v.replace(/\$\{([^}]+)\}/g, (_, expr: string) => {
            const trimmed = expr.trim();
            if (trimmed.startsWith("state.")) {
              const val = getNestedValue(ctx.state, trimmed.replace(/^state\./, ""));
              return val !== undefined ? String(val) : "";
            }
            if (trimmed.startsWith("input.") && ctx.reqBody) {
              const val = getNestedValue(ctx.reqBody, trimmed.replace(/^input\./, ""));
              return val !== undefined ? String(val) : "";
            }
            if (ctx.stepOutputs.has(trimmed)) {
              return String(ctx.stepOutputs.get(trimmed) ?? "");
            }
            const dotIdx = trimmed.indexOf(".");
            if (dotIdx > 0) {
              const head = trimmed.slice(0, dotIdx);
              const tail = trimmed.slice(dotIdx + 1);
              const stepVal = ctx.stepOutputs.get(head);
              if (stepVal && typeof stepVal === "object") {
                const nested = getNestedValue(stepVal, tail);
                if (nested !== undefined) return String(nested);
              }
            }
            if (ctx.reqBody) {
              const fromReq = getNestedValue(ctx.reqBody, trimmed);
              if (fromReq !== undefined) return String(fromReq);
            }
            const fromState = getNestedValue(ctx.state, trimmed);
            if (fromState !== undefined) return String(fromState);
            return "";
          });
        }
        const trimmed = v.trim();
        if (
          (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
          (trimmed.startsWith("[") && trimmed.endsWith("]"))
        ) {
          try {
            return JSON.parse(trimmed);
          } catch {
            return v;
          }
        }
      }
      return v;
    }
    default:
      return undefined;
  }
}

/**
 * Discovers and resolves a reusable TransformerNode or TransformerRefNode
 * either connected via canvas edges or referenced by transformer ID / functionName.
 */
export function findTransformerNode(
  nodeId: string,
  stepConfig: TransformerExecutionConfig,
  nodes: readonly StepExecutionNode[],
  edges: readonly LangGraphCanvasEdge[],
): ResolvedTransformerDef | null {
  const edge = edges.find((e) => {
    if (e.target !== nodeId) return false;
    const srcNode = nodes.find((n) => n.id === e.source);
    if (!srcNode) return false;
    return (
      srcNode.type === "transformer" ||
      srcNode.type === "transformer_ref" ||
      e.sourceHandle === "transformer-out" ||
      e.targetHandle === "transformer_in" ||
      e.targetHandle === "transformer-in"
    );
  });

  let rawNode: TransformerCapableNode | null = null;
  if (edge) {
    const candidate = nodes.find((n) => n.id === edge.source);
    if (candidate && isTransformerCapableNode(candidate)) {
      rawNode = candidate;
    }
  }

  const refCandidates = [
    stepConfig.transformerNodeId,
    stepConfig.transformerRefNodeId,
    stepConfig.transformerRef,
    stepConfig.functionRef?.name,
  ].filter((v): v is string => typeof v === "string" && v.trim().length > 0);

  if (!rawNode && refCandidates.length > 0) {
    for (const refId of refCandidates) {
      const candidate = nodes.find((n) => {
        if (isTransformerCapableNode(n)) {
          return (
            n.id === refId ||
            n.data?.functionName === refId ||
            n.data?.label === refId
          );
        }
        return false;
      });
      if (candidate && isTransformerCapableNode(candidate)) {
        rawNode = candidate;
        break;
      }
    }
  }

  if (!rawNode) return null;

  let masterNode: TransformerCapableNode = rawNode;
  if (rawNode.type === "transformer_ref") {
    const masterRef = rawNode.data?.transformerRef || rawNode.id;
    const foundMaster = nodes.find((n): n is TransformerCapableNode => {
      if (n.type === "transformer") {
        return (
          n.id === masterRef ||
          n.data?.functionName === masterRef ||
          n.data?.label === masterRef
        );
      }
      return false;
    });
    if (foundMaster) {
      masterNode = foundMaster;
    }
  }

  const data = masterNode.data;
  const code = typeof data?.code === "string" ? data.code : "";
  const name =
    data?.functionName ||
    data?.label ||
    masterNode.id;

  return {
    id: masterNode.id,
    name,
    code,
    isAsync: Boolean(data?.isAsync),
    inputSchema: data?.inputSchema,
    returnSchema: data?.returnSchema,
  };
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...fnArgs: unknown[]) => Promise<unknown>;

/**
 * Runs transformer logic in an async sandbox.
 * Destructures mapped inputs into local scope so the code can access
 * arguments directly (e.g. `const { userId, count } = inputs;`), while
 * also exposing `(inputs, state, clone)` for flexibility.
 */
export async function runTransformer(params: {
  code: string;
  name: string;
  inputs: StepStateRecord;
  state: Record<string, unknown>;
  cloneFn: <T>(val: T) => T;
}): Promise<StepStateValue> {
  const { code, name, inputs, state, cloneFn } = params;
  if (!code.trim()) {
    throw new Error(`Transformer "${name}" has an empty function body.`);
  }

  const body = buildTranspiledTransformerBody({
    code,
    functionName: name,
    inputsVarName: "inputs",
    inputKeys: Object.keys(inputs),
    awaitCall: true,
  });

  const runner = new AsyncFunction("inputs", "state", "clone", body);

  return (await runner(inputs, state, cloneFn)) as StepStateValue;
}

/**
 * Merges global `transformer` and `transformer_ref` nodes from the architecture
 * canvas into a LangGraph studio node list without duplicating existing IDs.
 */
export function mergeGlobalTransformerNodes(
  langGraphNodes: readonly LangGraphCanvasNode[],
  backendNodes: readonly BackendNode[],
): StepExecutionNode[] {
  const seen = new Set(langGraphNodes.map((n) => n.id));
  const extraTransformers = backendNodes.filter(
    (n) =>
      (n.type === "transformer" || n.type === "transformer_ref") &&
      !seen.has(n.id),
  );
  return extraTransformers.length > 0
    ? [...langGraphNodes, ...extraTransformers]
    : [...langGraphNodes];
}
