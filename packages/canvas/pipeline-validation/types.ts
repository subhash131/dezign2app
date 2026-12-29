import type { ParamFieldLike, PipelineStepLike } from "@workspace/types";
import type {
  BackendNodeData,
  Endpoint,
  EndpointLike,
  Parameter,
  PipelineStepDraft,
  Schema,
} from "../types";

export type ValidationNodeData = Partial<BackendNodeData>;

export interface ValidationNodeLike {
  id: string;
  type?: string;
  data?: ValidationNodeData | Record<string, unknown>;
}

export function readValidationNodeData(
  node: ValidationNodeLike | undefined,
): ValidationNodeData | undefined {
  if (!node?.data || typeof node.data !== "object") return undefined;
  return node.data as ValidationNodeData;
}

export type ValidationEndpointLike =
  | Endpoint
  | EndpointLike
  | {
      id?: string;
      nodeId?: string;
      name?: string;
      type?: string;
      variant?: string;
      requireAuth?: boolean;
      headers?: ReadonlyArray<Parameter | ParamFieldLike | Record<string, unknown>>;
      pathParams?: ReadonlyArray<Parameter | ParamFieldLike | Record<string, unknown>>;
      queryParams?: ReadonlyArray<Parameter | ParamFieldLike | Record<string, unknown>>;
      requestBody?: Schema | Record<string, unknown>;
      payloadSchema?: Schema | Record<string, unknown>;
      responseBody?: Schema | Record<string, unknown>;
      responseFields?: ReadonlyArray<Parameter | ParamFieldLike | Record<string, unknown>>;
      body?: string;
      pipelineSteps?: ReadonlyArray<ValidationStepLike>;
      steps?: ReadonlyArray<ValidationStepLike>;
    };

export type ValidationStepLike =
  | PipelineStepDraft
  | PipelineStepLike
  | {
      id?: string;
      name?: string;
      type: string;
      enabled?: boolean;
      [key: string]: unknown;
    };

export interface DeclaredSchemaPath {
  path: string;
  isObjectContainer?: boolean;
  tsType?: string;
  isArray?: boolean;
  isOptional?: boolean;
}

export interface ValidationEdgeLike {
  id?: string;
  edgeId?: string;
  source?: string;
  target?: string;
  type?: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}
