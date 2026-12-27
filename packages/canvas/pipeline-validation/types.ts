import type { Endpoint, EndpointLike, PipelineStepDraft } from "../types";

export interface ValidationNodeLike {
  id: string;
  type?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: any;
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
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      headers?: any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pathParams?: any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      queryParams?: any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      requestBody?: any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      payloadSchema?: any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pipelineSteps?: any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      steps?: any[];
    };

export type ValidationStepLike =
  | PipelineStepDraft
  | {
      id?: string;
      name?: string;
      type: string;
      enabled?: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      [key: string]: any;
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
