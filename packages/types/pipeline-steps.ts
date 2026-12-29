import type { NodeLike } from "./canvas";

export interface BindingSourceLike {
  kind: string;
  field?: string;
  stepId?: string;
  value?: string | number | boolean;
}

export interface StepInputBindingLike {
  argName: string;
  source: BindingSourceLike;
}

export interface ParamFieldLike {
  id?: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  description?: string;
}

export interface SwitchCaseLike<TStep = PipelineStepLike> {
  id?: string;
  value?: string | number | boolean;
  label?: string;
  steps?: TStep[];
  [key: string]: unknown;
}

export interface ParallelBranchLike<TStep = PipelineStepLike> {
  id?: string;
  label?: string;
  steps?: TStep[];
  [key: string]: unknown;
}

export interface PipelineStepLike {
  id?: string;
  name: string;
  label?: string;
  type: string;
  description?: string;
  enabled?: boolean;
  outputVariable?: string;
  databaseId?: string;
  tableNodeId?: string;
  dbRefNodeId?: string;
  serviceId?: string;
  endpointId?: string;
  externalNodeId?: string;
  externalEndpointId?: string;
  emailNodeId?: string;
  emailTemplateId?: string;
  paymentsNodeId?: string;
  storageNodeId?: string;
  bucketId?: string;
  brokerNodeId?: string;
  messagingResourceId?: string;
  websocketNodeId?: string;
  websocketResourceId?: string;
  webrtcNodeId?: string;
  webrtcResourceId?: string;
  transformerNodeId?: string;
  transformerRefNodeId?: string;
  transformerName?: string;
  transformerRef?: string;
  langGraphTargetNodeId?: string;
  pushProtocol?: "sse" | "websocket";
  systemPrompt?: string;
  llmConfig?: {
    enabled?: boolean;
    provider?: string;
    model?: string;
    temperature?: number;
  };
  clientDeliveryTargetWebAppId?: string;
  clientDeliveryTargetPageId?: string;
  clientDeliveryPageRefNodeId?: string;
  clientDeliveryTargetServerId?: string;
  clientDeliveryTargetEndpointId?: string;
  operationId?: string;
  functionRef?: {
    name?: string;
    importPath?: string;
    path?: string;
    signature?: string;
    isGlobal?: boolean;
    inputSchema?: ParamFieldLike[];
    returnSchema?: ParamFieldLike[];
    returnType?: string;
    returnIsArray?: boolean;
  };
  inputBindings?: StepInputBindingLike[];
  thenSteps?: PipelineStepLike[];
  elseSteps?: PipelineStepLike[];
  trySteps?: PipelineStepLike[];
  catchSteps?: PipelineStepLike[];
  cacheMissSteps?: PipelineStepLike[];
  switchCases?: SwitchCaseLike<PipelineStepLike>[];
  switchDefault?: PipelineStepLike[];
  parallelBranches?: ParallelBranchLike<PipelineStepLike>[];
  loopBody?: PipelineStepLike[];
  [key: string]: unknown;
}

export interface EntityColumnLike {
  name: string;
  type?: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
  isNotNull?: boolean;
  isUnique?: boolean;
  defaultValue?: string;
}

export interface AvailableDbOpSummary {
  id: string;
  name: string;
  kind: string;
  signature: string;
  returnIsArray: boolean;
  args: Array<{ name: string; type: string; required: boolean }>;
}

export interface EndpointDataForBinding {
  name?: string;
  type?: string;
  requireAuth?: boolean;
  pathParams?: ParamFieldLike[];
  queryParams?: ParamFieldLike[];
  headers?: ParamFieldLike[];
  requestBody?: { id?: string; fields?: ParamFieldLike[] };
  pipelineSteps?: PipelineStepLike[];
  [key: string]: unknown;
}

export interface SourceRefLike {
  kind?: string;
  stepId?: string;
  field?: string;
  [k: string]: unknown;
}

export interface ConditionClauseLike {
  left?: SourceRefLike;
  right?: SourceRefLike;
  operator?: string;
  [k: string]: unknown;
}

export interface ConditionExprLike {
  mode?: string;
  logic?: string;
  clauses?: ConditionClauseLike[];
  expression?: string;
  [k: string]: unknown;
}

export interface StepConfigContext {
  nodes: readonly NodeLike[];
  priorSteps: readonly PipelineStepLike[];
  endpointData: EndpointDataForBinding;
  headers: ParamFieldLike[];
  legacyIdMap: ReadonlyMap<string, string>;
  serviceNode?: NodeLike;
}

export type StepConfigurator = (
  step: PipelineStepLike,
  ctx: StepConfigContext,
) => PipelineStepLike;
