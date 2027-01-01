import type { EndpointLikeRecord, NodeLike } from "./canvas";

export type FrontendActionStepType =
  | "api_call"
  | "storage_put"
  | "state_mutation"
  | "hook_call"
  | "define_hook"
  | "navigation"
  | "custom_code"
  | "condition"
  | "notification"
  | "reset_form"
  | "update_query_params"
  | "transform"
  | "browser_storage"
  | "auth"
  | "websocket_emit"
  | "webrtc_emit"
  | "variable"
  | "loop"
  | "try_catch"
  | "parallel"
  | "early_return";

export type QueryParamUpdateItem = {
  key: string;
  mode: "set" | "remove" | "toggle";
  valueSource?: FrontendFieldSource;
};

export type BindingSlot = "header" | "path_param" | "query_param" | "body";

export type EventTargetRef = "currentTarget" | "target" | "event";

export type FrontendFieldSource =
  | { kind: "literal"; value: string }
  | {
    kind: "state_var";
    stateKey: string;
    sourceType?: "store" | "local";
    storeNodeId?: string;
    storeName?: string;
    fieldPath?: string;
  }
  | { kind: "prev_response"; stepId: string; fieldPath: string }
  /** @deprecated Kept for backwards compatibility with older saved flows; prefer `state_var` with `sourceType: "local"`. */
  | { kind: "user_input"; fieldName: string }
  | { kind: "route_param"; paramName: string }
  | { kind: "query_param"; paramName: string }
  | { kind: "session_storage"; key: string }
  | { kind: "event_target"; targetRef?: EventTargetRef; propPath: string }
  | { kind: "local_storage"; key: string }
  | { kind: "cookie"; cookieName: string }
  | {
    kind: "auth_token";
    tokenType?: "session" | "cookie" | "local_storage";
  }
  | {
    kind: "realtime_payload";
    fieldPath?: string;
  };

export type FrontendRequestFieldBinding = {
  id: string;
  slot: BindingSlot;
  targetField: string;
  source: FrontendFieldSource;
};

export type FrontendTransformBinding = {
  argName: string;
  source: FrontendFieldSource;
};

export type NavigationPathParamBinding = {
  paramName: string;
  source: FrontendFieldSource;
};

export type NavigationQueryParamBinding = {
  key: string;
  source: FrontendFieldSource;
};

export type NavigationMethod =
  | "router_push"
  | "router_replace"
  | "history_push"
  | "history_replace";

export type FrontendParallelBranch = {
  id: string;
  label: string;
  steps: FrontendActionStepDraft[];
};

export type FrontendActionStepDraft = {
  id: string;
  order: number;
  type: FrontendActionStepType;
  name?: string;
  description?: string;
  edgeId?: string;

  // --- For type === "api_call" ---
  serviceNodeId?: string;
  endpointId?: string;
  requestBindings?: FrontendRequestFieldBinding[];

  // --- For type === "storage_put" ---
  storageNodeId?: string;
  storageRefNodeId?: string;
  storageServiceNodeId?: string;
  bucketId?: string;
  bucketName?: string;
  presignedUrlSource?: {
    stepId: string;
    fieldPath: string;
  };
  fileSource?: {
    kind: "state_var" | "user_input";
    key: string;
    sourceType?: "store" | "local";
    storeNodeId?: string;
    storeName?: string;
  };
  contentType?: string;

  // --- For type === "state_mutation" ---
  stateTargetKind?: "local" | "store";
  stateStoreNodeId?: string;
  stateKey?: string;
  stateUpdateType?: "set" | "toggle" | "increment" | "reset" | string;
  stateReducerName?: string;
  stateActionName?: string;
  stateTargetFieldId?: string;
  stateValueSource?: FrontendFieldSource;
  statePayloadBindings?: FrontendTransformBinding[];

  // --- For type === "navigation" ---
  navType?: "route" | "page";
  targetRoute?: string;
  targetPageId?: string;
  navCondition?: "direct" | "on_success" | "on_error";
  navMethod?: NavigationMethod;
  pathParamBindings?: NavigationPathParamBinding[];
  queryParamBindings?: NavigationQueryParamBinding[];

  // --- For type === "custom_code" ---
  code?: string;

  // --- For type === "condition" ---
  conditionExpr?: string;
  thenSteps?: FrontendActionStepDraft[];
  elseSteps?: FrontendActionStepDraft[];

  // --- For type === "notification" ---
  notifyType?: "toast" | "alert";
  notifyMessage?: string;
  notifyLevel?: "success" | "error" | "info" | "warning";

  // --- For type === "reset_form" ---
  formTarget?: string;

  // --- For type === "update_query_params" ---
  queryParamKey?: string;
  queryParamMode?: "set" | "remove" | "toggle";
  queryParamValueSource?: FrontendFieldSource;
  queryParamNavMode?: "replace" | "push";
  queryParamScroll?: boolean;
  queryParamsUpdates?: QueryParamUpdateItem[];

  // --- For type === "transform" ---
  transformerNodeId?: string;
  transformerRefNodeId?: string;
  transformerName?: string;
  outputVariable?: string;
  functionRef?: {
    name: string;
    importPath: string;
    signature?: string;
    isGlobal?: boolean;
    inputSchema?: Array<{ name: string; type: string; required?: boolean }>;
    returnSchema?: Array<{ name: string; type: string; required?: boolean }>;
  };
  transformBindings?: FrontendTransformBinding[];
  responseSource?: {
    stepId: string;
    fieldPath?: string;
  };

  // --- For type === "browser_storage" ---
  browserStorageNodeId?: string;
  storageEngine?: "localStorage" | "sessionStorage";
  storageOperation?: "set" | "remove" | "clear" | "toggle" | "append";
  storageKey?: string;
  storageValueSource?: FrontendFieldSource;

  // --- For type === "auth" ---
  authOperation?:
  | "signOut"
  | "signInWithEmail"
  | "signUpWithEmail"
  | "signInEmail"
  | "signUpEmail"
  | "signInSocial"
  | "setActiveOrg"
  | "leaveOrg"
  | "getSession";
  authProvider?: string;
  authEmailSource?: FrontendFieldSource;
  authPasswordSource?: FrontendFieldSource;
  authNameSource?: FrontendFieldSource;
  authOrgIdSource?: FrontendFieldSource;
  authCallbackUrl?: string;
  authOutputVariable?: string;
  enableOnExecuting?: boolean;
  onExecutingSteps?: FrontendActionStepDraft[];
  enableOnSuccess?: boolean;
  onSuccessSteps?: FrontendActionStepDraft[];
  enableOnError?: boolean;
  onErrorSteps?: FrontendActionStepDraft[];

  // --- For type === "websocket_emit" ---
  websocketNodeId?: string;
  websocketEmitterId?: string;
  websocketEmitterName?: string;
  websocketBindings?: FrontendTransformBinding[];

  // --- For type === "webrtc_emit" ---
  webrtcNodeId?: string;
  webrtcEmitterId?: string;
  webrtcEmitterName?: string;
  webrtcBindings?: FrontendTransformBinding[];

  // --- For type === "variable" ---
  variableOperation?: "declare" | "mutate";
  declarationKind?: "const" | "let";
  variableOperator?: "=" | "+=" | "-=" | "push";
  variableDataType?: string;
  variableMutationKind?: "variable" | "property" | "array_push";
  variablePropertyPath?: string;
  variableSource?: FrontendFieldSource;

  // --- For type === "loop" ---
  loopKind?: "for_each" | "while" | "for";
  loopSource?: FrontendFieldSource;
  iteratorVariable?: string;
  loopConditionExpr?: string;
  loopForStart?: number;
  loopForEnd?: number;
  loopForStep?: number;
  loopMaxIterations?: number;
  loopSteps?: FrontendActionStepDraft[];

  // --- For type === "try_catch" ---
  trySteps?: FrontendActionStepDraft[];
  catchSteps?: FrontendActionStepDraft[];
  catchErrorVariable?: string;

  // --- For type === "parallel" ---
  failureMode?: "all" | "allSettled";
  parallelBranches?: FrontendParallelBranch[];

  // --- For type === "hook_call" ---
  hookNodeId?: string;
  hookId?: string;
  hookName?: string;
  hookScope?: "app" | "zone";
  hookType?: string;
  hookCallMode?: "setter" | "dispatch" | "call";
  hookSetterName?: string;
  hookActionName?: string;
  hookValueSource?: FrontendFieldSource;
  hookBindings?: FrontendTransformBinding[];

  // --- For type === "define_hook" ---
  defineHookType?: string;
  defineHookVarName?: string;
  defineHookSetterName?: string;
  defineHookValueType?: string;
  defineHookInitialValue?: string;
  defineHookDeps?: string[];
  defineHookCode?: string;

  // --- For type === "early_return" ---
  returnValueSource?: FrontendFieldSource;
};

export type EndpointRecordLike = EndpointLikeRecord;

export type FrontendActionStepLike = Omit<
  Partial<FrontendActionStepDraft>,
  | "type"
  | "thenSteps"
  | "elseSteps"
  | "onExecutingSteps"
  | "onSuccessSteps"
  | "onErrorSteps"
  | "loopSteps"
  | "trySteps"
  | "catchSteps"
  | "parallelBranches"
  | "requestBindings"
  | "stateValueSource"
  | "statePayloadBindings"
  | "functionRef"
> & {
  type: FrontendActionStepType | (string & {});
  method?: string;
  route?: string;
  requestBindings?: Array<{
    id?: string;
    slot: string;
    targetField: string;
    source: { kind: string;[k: string]: unknown };
  }>;
  stateValueSource?: { kind: string;[k: string]: unknown };
  statePayloadBindings?: Array<{
    id?: string;
    argName: string;
    source: { kind: string;[k: string]: unknown };
  }>;
  functionRef?: { name?: string; importPath?: string;[k: string]: unknown };
  thenSteps?: FrontendActionStepLike[];
  elseSteps?: FrontendActionStepLike[];
  onExecutingSteps?: FrontendActionStepLike[];
  onSuccessSteps?: FrontendActionStepLike[];
  onErrorSteps?: FrontendActionStepLike[];
  loopSteps?: FrontendActionStepLike[];
  trySteps?: FrontendActionStepLike[];
  catchSteps?: FrontendActionStepLike[];
  parallelBranches?: Array<{
    id: string;
    label: string;
    steps: FrontendActionStepLike[];
  }>;
  [key: string]: unknown;
};

export interface FrontendStepContext {
  nodes: readonly NodeLike[];
  endpoints: readonly EndpointRecordLike[];
  sectionStates: ReadonlyArray<{ id?: string; name?: string }>;
}
