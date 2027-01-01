import { v, type GenericValidator } from "convex/values";

export const eventTargetRefConvexValidator = v.union(
  v.literal("currentTarget"),
  v.literal("target"),
  v.literal("event"),
);

export const frontendFieldSourceConvexValidator = v.union(
  v.object({ kind: v.literal("literal"), value: v.string() }),
  v.object({
    kind: v.literal("state_var"),
    stateKey: v.string(),
    sourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
    storeNodeId: v.optional(v.string()),
    storeName: v.optional(v.string()),
    fieldPath: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("prev_response"),
    stepId: v.string(),
    fieldPath: v.string(),
  }),
  v.object({ kind: v.literal("user_input"), fieldName: v.string() }),
  v.object({ kind: v.literal("route_param"), paramName: v.string() }),
  v.object({ kind: v.literal("query_param"), paramName: v.string() }),
  v.object({ kind: v.literal("session_storage"), key: v.string() }),
  v.object({
    kind: v.literal("event_target"),
    targetRef: v.optional(eventTargetRefConvexValidator),
    propPath: v.string(),
  }),
  v.object({ kind: v.literal("local_storage"), key: v.string() }),
  v.object({ kind: v.literal("cookie"), cookieName: v.string() }),
  v.object({
    kind: v.literal("auth_token"),
    tokenType: v.optional(
      v.union(
        v.literal("session"),
        v.literal("cookie"),
        v.literal("local_storage"),
      ),
    ),
  }),
  v.object({
    kind: v.literal("realtime_payload"),
    fieldPath: v.optional(v.string()),
  }),
);

export const frontendRequestFieldBindingConvexValidator = v.object({
  id: v.string(),
  slot: v.union(
    v.literal("header"),
    v.literal("path_param"),
    v.literal("query_param"),
    v.literal("body"),
  ),
  targetField: v.string(),
  source: frontendFieldSourceConvexValidator,
});

export const frontendTransformBindingConvexValidator = v.object({
  argName: v.string(),
  source: frontendFieldSourceConvexValidator,
});

export const navigationPathParamBindingConvexValidator = v.object({
  paramName: v.string(),
  source: frontendFieldSourceConvexValidator,
});

export const navigationQueryParamBindingConvexValidator = v.object({
  key: v.string(),
  source: frontendFieldSourceConvexValidator,
});

export const queryParamUpdateItemConvexValidator = v.object({
  key: v.string(),
  mode: v.union(v.literal("set"), v.literal("remove"), v.literal("toggle")),
  valueSource: v.optional(frontendFieldSourceConvexValidator),
});

const baseStepFields = {
  id: v.string(),
  order: v.number(),
  name: v.optional(v.string()),
  description: v.optional(v.string()),
  edgeId: v.optional(v.string()),
};

const functionSchemaFieldConvexValidator = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  type: v.string(),
  required: v.optional(v.boolean()),
  isArray: v.optional(v.boolean()),
  description: v.optional(v.string()),
});

const stepFunctionRefConvexValidator = v.object({
  name: v.string(),
  importPath: v.string(),
  signature: v.optional(v.string()),
  isGlobal: v.optional(v.boolean()),
  inputSchema: v.optional(v.array(functionSchemaFieldConvexValidator)),
  returnSchema: v.optional(v.array(functionSchemaFieldConvexValidator)),
});

const leafStepValidators = [
  v.object({
    ...baseStepFields,
    type: v.literal("storage_put"),
    storageNodeId: v.optional(v.string()),
    storageRefNodeId: v.optional(v.string()),
    storageServiceNodeId: v.optional(v.string()),
    bucketId: v.optional(v.string()),
    bucketName: v.optional(v.string()),
    presignedUrlSource: v.optional(
      v.object({ stepId: v.string(), fieldPath: v.string() }),
    ),
    fileSource: v.optional(
      v.object({
        kind: v.union(v.literal("state_var"), v.literal("user_input")),
        key: v.string(),
        sourceType: v.optional(v.union(v.literal("store"), v.literal("local"))),
        storeNodeId: v.optional(v.string()),
        storeName: v.optional(v.string()),
      }),
    ),
    contentType: v.optional(v.string()),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("state_mutation"),
    stateTargetKind: v.optional(v.union(v.literal("local"), v.literal("store"))),
    stateStoreNodeId: v.optional(v.string()),
    stateKey: v.optional(v.string()),
    stateUpdateType: v.optional(v.string()),
    stateReducerName: v.optional(v.string()),
    stateActionName: v.optional(v.string()),
    stateTargetFieldId: v.optional(v.string()),
    stateValueSource: v.optional(frontendFieldSourceConvexValidator),
    statePayloadBindings: v.optional(
      v.array(frontendTransformBindingConvexValidator),
    ),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("hook_call"),
    hookNodeId: v.string(),
    hookId: v.optional(v.string()),
    hookName: v.optional(v.string()),
    hookScope: v.optional(v.union(v.literal("app"), v.literal("zone"))),
    hookType: v.optional(v.string()),
    hookCallMode: v.optional(
      v.union(v.literal("setter"), v.literal("dispatch"), v.literal("call")),
    ),
    hookSetterName: v.optional(v.string()),
    hookActionName: v.optional(v.string()),
    hookValueSource: v.optional(frontendFieldSourceConvexValidator),
    hookBindings: v.optional(v.array(frontendTransformBindingConvexValidator)),
    outputVariable: v.optional(v.string()),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("define_hook"),
    defineHookType: v.optional(v.string()),
    defineHookVarName: v.optional(v.string()),
    defineHookSetterName: v.optional(v.string()),
    defineHookValueType: v.optional(v.string()),
    defineHookInitialValue: v.optional(v.string()),
    defineHookDeps: v.optional(v.array(v.string())),
    defineHookCode: v.optional(v.string()),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("navigation"),
    navType: v.optional(v.union(v.literal("route"), v.literal("page"))),
    targetRoute: v.optional(v.string()),
    targetPageId: v.optional(v.string()),
    navCondition: v.optional(
      v.union(
        v.literal("direct"),
        v.literal("on_success"),
        v.literal("on_error"),
      ),
    ),
    navMethod: v.optional(
      v.union(
        v.literal("router_push"),
        v.literal("router_replace"),
        v.literal("history_push"),
        v.literal("history_replace"),
      ),
    ),
    pathParamBindings: v.optional(
      v.array(navigationPathParamBindingConvexValidator),
    ),
    queryParamBindings: v.optional(
      v.array(navigationQueryParamBindingConvexValidator),
    ),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("custom_code"),
    code: v.optional(v.string()),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("notification"),
    notifyType: v.optional(v.union(v.literal("toast"), v.literal("alert"))),
    notifyMessage: v.optional(v.string()),
    notifyLevel: v.optional(
      v.union(
        v.literal("success"),
        v.literal("error"),
        v.literal("info"),
        v.literal("warning"),
      ),
    ),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("reset_form"),
    formTarget: v.optional(v.string()),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("update_query_params"),
    queryParamKey: v.optional(v.string()),
    queryParamMode: v.optional(
      v.union(v.literal("set"), v.literal("remove"), v.literal("toggle")),
    ),
    queryParamValueSource: v.optional(frontendFieldSourceConvexValidator),
    queryParamNavMode: v.optional(
      v.union(v.literal("replace"), v.literal("push")),
    ),
    queryParamScroll: v.optional(v.boolean()),
    queryParamsUpdates: v.optional(v.array(queryParamUpdateItemConvexValidator)),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("transform"),
    transformerNodeId: v.optional(v.string()),
    transformerRefNodeId: v.optional(v.string()),
    transformerName: v.optional(v.string()),
    outputVariable: v.optional(v.string()),
    functionRef: v.optional(stepFunctionRefConvexValidator),
    transformBindings: v.optional(
      v.array(frontendTransformBindingConvexValidator),
    ),
    responseSource: v.optional(
      v.object({ stepId: v.string(), fieldPath: v.optional(v.string()) }),
    ),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("browser_storage"),
    browserStorageNodeId: v.optional(v.string()),
    storageEngine: v.optional(
      v.union(v.literal("localStorage"), v.literal("sessionStorage")),
    ),
    storageOperation: v.optional(
      v.union(
        v.literal("set"),
        v.literal("remove"),
        v.literal("clear"),
        v.literal("toggle"),
        v.literal("append"),
      ),
    ),
    storageKey: v.optional(v.string()),
    storageValueSource: v.optional(frontendFieldSourceConvexValidator),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("websocket_emit"),
    websocketNodeId: v.optional(v.string()),
    websocketEmitterId: v.optional(v.string()),
    websocketEmitterName: v.optional(v.string()),
    websocketBindings: v.optional(
      v.array(frontendTransformBindingConvexValidator),
    ),
    outputVariable: v.optional(v.string()),
    functionRef: v.optional(stepFunctionRefConvexValidator),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("webrtc_emit"),
    webrtcNodeId: v.optional(v.string()),
    webrtcEmitterId: v.optional(v.string()),
    webrtcEmitterName: v.optional(v.string()),
    webrtcBindings: v.optional(v.array(frontendTransformBindingConvexValidator)),
    outputVariable: v.optional(v.string()),
    functionRef: v.optional(stepFunctionRefConvexValidator),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("variable"),
    outputVariable: v.optional(v.string()),
    variableOperation: v.optional(
      v.union(v.literal("declare"), v.literal("mutate")),
    ),
    declarationKind: v.optional(
      v.union(v.literal("const"), v.literal("let")),
    ),
    variableOperator: v.optional(
      v.union(
        v.literal("="),
        v.literal("+="),
        v.literal("-="),
        v.literal("push"),
      ),
    ),
    variableDataType: v.optional(v.string()),
    variableMutationKind: v.optional(
      v.union(
        v.literal("variable"),
        v.literal("property"),
        v.literal("array_push"),
      ),
    ),
    variablePropertyPath: v.optional(v.string()),
    variableSource: v.optional(frontendFieldSourceConvexValidator),
  }),
  v.object({
    ...baseStepFields,
    type: v.literal("early_return"),
    returnValueSource: v.optional(frontendFieldSourceConvexValidator),
  }),
];

const leafApiCallValidator = v.object({
  ...baseStepFields,
  type: v.literal("api_call"),
  serviceNodeId: v.optional(v.string()),
  endpointId: v.optional(v.string()),
  requestBindings: v.optional(
    v.array(frontendRequestFieldBindingConvexValidator),
  ),
});

function createFrontendActionStepValidator(depth: number): GenericValidator {
  if (depth <= 0) {
    return v.union(...leafStepValidators, leafApiCallValidator);
  }
  const childStep = createFrontendActionStepValidator(depth - 1);
  return v.union(
    ...leafStepValidators,
    v.object({
      ...baseStepFields,
      type: v.literal("api_call"),
      serviceNodeId: v.optional(v.string()),
      endpointId: v.optional(v.string()),
      requestBindings: v.optional(
        v.array(frontendRequestFieldBindingConvexValidator),
      ),
      enableOnExecuting: v.optional(v.boolean()),
      onExecutingSteps: v.optional(v.array(childStep)),
      enableOnSuccess: v.optional(v.boolean()),
      onSuccessSteps: v.optional(v.array(childStep)),
      enableOnError: v.optional(v.boolean()),
      onErrorSteps: v.optional(v.array(childStep)),
    }),
    v.object({
      ...baseStepFields,
      type: v.literal("condition"),
      conditionExpr: v.optional(v.string()),
      thenSteps: v.optional(v.array(childStep)),
      elseSteps: v.optional(v.array(childStep)),
    }),
    v.object({
      ...baseStepFields,
      type: v.literal("auth"),
      authNodeId: v.optional(v.string()),
      authOperation: v.optional(
        v.union(
          v.literal("signOut"),
          v.literal("signInWithEmail"),
          v.literal("signUpWithEmail"),
          // Legacy aliases kept for backwards compatibility with existing stored records
          v.literal("signInEmail"),
          v.literal("signUpEmail"),
          v.literal("signInSocial"),
          v.literal("setActiveOrg"),
          v.literal("leaveOrg"),
          v.literal("getSession"),
        ),
      ),
      authProvider: v.optional(v.string()),
      authEmailSource: v.optional(frontendFieldSourceConvexValidator),
      authPasswordSource: v.optional(frontendFieldSourceConvexValidator),
      authNameSource: v.optional(frontendFieldSourceConvexValidator),
      authOrgIdSource: v.optional(frontendFieldSourceConvexValidator),
      authCallbackUrl: v.optional(v.string()),
      authOutputVariable: v.optional(v.string()),
      enableOnExecuting: v.optional(v.boolean()),
      onExecutingSteps: v.optional(v.array(childStep)),
      enableOnSuccess: v.optional(v.boolean()),
      onSuccessSteps: v.optional(v.array(childStep)),
      enableOnError: v.optional(v.boolean()),
      onErrorSteps: v.optional(v.array(childStep)),
    }),
    v.object({
      ...baseStepFields,
      type: v.literal("loop"),
      loopKind: v.optional(
        v.union(v.literal("for_each"), v.literal("while"), v.literal("for")),
      ),
      loopSource: v.optional(frontendFieldSourceConvexValidator),
      iteratorVariable: v.optional(v.string()),
      loopConditionExpr: v.optional(v.string()),
      loopForStart: v.optional(v.number()),
      loopForEnd: v.optional(v.number()),
      loopForStep: v.optional(v.number()),
      loopMaxIterations: v.optional(v.number()),
      loopSteps: v.optional(v.array(childStep)),
    }),
    v.object({
      ...baseStepFields,
      type: v.literal("try_catch"),
      trySteps: v.optional(v.array(childStep)),
      catchSteps: v.optional(v.array(childStep)),
      catchErrorVariable: v.optional(v.string()),
    }),
    v.object({
      ...baseStepFields,
      type: v.literal("parallel"),
      failureMode: v.optional(
        v.union(v.literal("all"), v.literal("allSettled")),
      ),
      parallelBranches: v.optional(
        v.array(
          v.object({
            id: v.string(),
            label: v.string(),
            steps: v.array(childStep),
          }),
        ),
      ),
    }),
  );
}

/**
 * Bounded-depth (1 level of container nesting) Convex validator for all 21 FrontendActionStep types.
 */
export const frontendActionStepConvexValidator =
  createFrontendActionStepValidator(1);
