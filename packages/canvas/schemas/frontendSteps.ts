import { z } from "zod";

export const eventTargetRefSchema = z.enum(["currentTarget", "target", "event"]);

export const frontendFieldSourceSchema = z
  .discriminatedUnion("kind", [
    z
      .object({ kind: z.literal("literal"), value: z.string() })
      .describe(
        "Static literal value (pass value: '' to clear/reset a string state variable; do not wrap string literals in extra quotes).",
      ),
    z
      .object({
        kind: z.literal("state_var"),
        stateKey: z.string(),
        sourceType: z.enum(["store", "local"]).optional(),
        storeNodeId: z.string().optional(),
        storeName: z.string().optional(),
        fieldPath: z.string().optional(),
      })
      .describe(
        "Read from a React local hook (sourceType: 'local') or Zustand store field (sourceType: 'store', storeName). Use for form submit/auth/API steps reading bound state like email or password.",
      ),
    z.object({
      kind: z.literal("prev_response"),
      stepId: z.string(),
      fieldPath: z.string(),
    }),
    z.object({ kind: z.literal("user_input"), fieldName: z.string() }),
    z.object({ kind: z.literal("route_param"), paramName: z.string() }),
    z.object({ kind: z.literal("query_param"), paramName: z.string() }),
    z.object({ kind: z.literal("session_storage"), key: z.string() }),
    z
      .object({
        kind: z.literal("event_target"),
        targetRef: eventTargetRefSchema.optional(),
        propPath: z.string(),
      })
      .describe(
        "Read a DOM element/event property on change/input/keydown (e.g. propPath: 'value', 'checked', 'dataset.id', 'key') or 'formData.<field>' on uncontrolled <form> submit — never e.currentTarget.<fieldName>.",
      ),
    z.object({ kind: z.literal("local_storage"), key: z.string() }),
    z.object({ kind: z.literal("cookie"), cookieName: z.string() }),
    z.object({
      kind: z.literal("auth_token"),
      tokenType: z.enum(["session", "cookie", "local_storage"]).optional(),
    }),
    z.object({
      kind: z.literal("realtime_payload"),
      fieldPath: z.string().optional(),
    }),
  ])
  .describe(
    "Value mapping source: use 'state_var' for local useState hooks / Zustand store fields (e.g. email/password on submit), 'event_target' only for DOM event/element properties (value, checked, dataset.*, key, or formData.*), 'prev_response' for prior step output, or 'literal' for constants.",
  );

export const bindingSlotSchema = z.enum([
  "header",
  "path_param",
  "query_param",
  "body",
]);

export const frontendRequestFieldBindingSchema = z.object({
  id: z.string(),
  slot: bindingSlotSchema,
  targetField: z.string(),
  source: frontendFieldSourceSchema,
});

export const frontendTransformBindingSchema = z.object({
  argName: z.string(),
  source: frontendFieldSourceSchema,
});

export const navigationPathParamBindingSchema = z.object({
  paramName: z.string(),
  source: frontendFieldSourceSchema,
});

export const navigationQueryParamBindingSchema = z.object({
  key: z.string(),
  source: frontendFieldSourceSchema,
});

export const queryParamUpdateItemSchema = z.object({
  key: z.string(),
  mode: z.enum(["set", "remove", "toggle"]),
  valueSource: frontendFieldSourceSchema.optional(),
});

export const navigationMethodSchema = z.enum([
  "router_push",
  "router_replace",
  "history_push",
  "history_replace",
]);

const baseStepFields = {
  id: z.string(),
  order: z.number(),
  name: z.string().optional(),
  description: z.string().optional(),
  edgeId: z.string().optional(),
};

const functionSchemaFieldItem = z.object({
  id: z.string().optional(),
  name: z.string(),
  type: z.string(),
  required: z.boolean().optional(),
  isArray: z.boolean().optional(),
  description: z.string().optional(),
});

const stepFunctionRefSchema = z.object({
  name: z.string(),
  importPath: z.string(),
  signature: z.string().optional(),
  isGlobal: z.boolean().optional(),
  inputSchema: z.array(functionSchemaFieldItem).optional(),
  returnSchema: z.array(functionSchemaFieldItem).optional(),
});

const leafStepSchemas = [
  z.object({
    ...baseStepFields,
    type: z.literal("storage_put"),
    storageNodeId: z.string().optional(),
    storageRefNodeId: z.string().optional(),
    storageServiceNodeId: z.string().optional(),
    bucketId: z.string().optional(),
    bucketName: z.string().optional(),
    presignedUrlSource: z
      .object({ stepId: z.string(), fieldPath: z.string() })
      .optional(),
    fileSource: z
      .object({
        kind: z.enum(["state_var", "user_input"]),
        key: z.string(),
        sourceType: z.enum(["store", "local"]).optional(),
        storeNodeId: z.string().optional(),
        storeName: z.string().optional(),
      })
      .optional(),
    contentType: z.string().optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("state_mutation"),
    stateTargetKind: z
      .enum(["local", "store"])
      .optional()
      .describe("Target state scope: 'store' for shared StateStoreNode or 'local' for component/page state"),
    stateStoreNodeId: z
      .string()
      .optional()
      .describe("Target StateStoreNode ID when stateTargetKind is 'store'"),
    stateKey: z
      .string()
      .optional()
      .describe("Target field name in the StateStoreNode (or local state key)"),
    stateUpdateType: z
      .string()
      .optional()
      .describe("Mutation operation / dispatch action (should match stateActionName for store targets)"),
    stateReducerName: z
      .string()
      .optional()
      .describe("Target field's reducer name on the StateStoreNode (e.g. 'messages_reducer')"),
    stateActionName: z
      .string()
      .optional()
      .describe(
        "Reducer action to dispatch for the target StateStoreNode field (e.g. 'set', 'replace', 'append', 'toggle', 'increment', 'reset', or custom action name)",
      ),
    stateTargetFieldId: z
      .string()
      .optional()
      .describe("Target field ID on the StateStoreNode"),
    stateValueSource: frontendFieldSourceSchema
      .optional()
      .describe("Value source assigned/dispatched to the target state field"),
    statePayloadBindings: z
      .array(frontendTransformBindingSchema)
      .optional()
      .describe(
        "Structured payload field bindings matching the target StateStore field's reducerInputFields",
      ),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("hook_call"),
    hookNodeId: z.string(),
    hookId: z.string().optional(),
    hookName: z.string().optional(),
    hookScope: z.enum(["app", "zone"]).optional(),
    hookType: z.string().optional(),
    hookCallMode: z.enum(["setter", "dispatch", "call"]).optional(),
    hookSetterName: z.string().optional(),
    hookActionName: z.string().optional(),
    hookValueSource: frontendFieldSourceSchema.optional(),
    hookBindings: z.array(frontendTransformBindingSchema).optional(),
    outputVariable: z.string().optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("define_hook"),
    defineHookType: z.string().optional(),
    defineHookVarName: z.string().optional(),
    defineHookSetterName: z.string().optional(),
    defineHookValueType: z.string().optional(),
    defineHookInitialValue: z.string().optional(),
    defineHookDeps: z.array(z.string()).optional(),
    defineHookCode: z.string().optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("navigation"),
    navType: z.enum(["route", "page"]).optional(),
    targetRoute: z.string().optional(),
    targetPageId: z.string().optional(),
    navCondition: z.enum(["direct", "on_success", "on_error"]).optional(),
    navMethod: navigationMethodSchema.optional(),
    pathParamBindings: z.array(navigationPathParamBindingSchema).optional(),
    queryParamBindings: z.array(navigationQueryParamBindingSchema).optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("custom_code"),
    code: z.string().optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("notification"),
    notifyType: z.enum(["toast", "alert"]).optional(),
    notifyMessage: z.string().optional(),
    notifyLevel: z.enum(["success", "error", "info", "warning"]).optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("reset_form"),
    formTarget: z.string().optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("update_query_params"),
    queryParamKey: z.string().optional(),
    queryParamMode: z.enum(["set", "remove", "toggle"]).optional(),
    queryParamValueSource: frontendFieldSourceSchema.optional(),
    queryParamNavMode: z.enum(["replace", "push"]).optional(),
    queryParamScroll: z.boolean().optional(),
    queryParamsUpdates: z.array(queryParamUpdateItemSchema).optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("transform"),
    transformerNodeId: z.string().optional(),
    transformerRefNodeId: z.string().optional(),
    transformerName: z.string().optional(),
    outputVariable: z.string().optional(),
    functionRef: stepFunctionRefSchema.optional(),
    transformBindings: z.array(frontendTransformBindingSchema).optional(),
    responseSource: z
      .object({ stepId: z.string(), fieldPath: z.string().optional() })
      .optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("browser_storage"),
    browserStorageNodeId: z.string().optional(),
    storageEngine: z.enum(["localStorage", "sessionStorage"]).optional(),
    storageOperation: z
      .enum(["set", "remove", "clear", "toggle", "append"])
      .optional(),
    storageKey: z.string().optional(),
    storageValueSource: frontendFieldSourceSchema.optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("websocket_emit"),
    websocketNodeId: z.string().optional(),
    websocketEmitterId: z.string().optional(),
    websocketEmitterName: z.string().optional(),
    websocketBindings: z.array(frontendTransformBindingSchema).optional(),
    outputVariable: z.string().optional(),
    functionRef: stepFunctionRefSchema.optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("webrtc_emit"),
    webrtcNodeId: z.string().optional(),
    webrtcEmitterId: z.string().optional(),
    webrtcEmitterName: z.string().optional(),
    webrtcBindings: z.array(frontendTransformBindingSchema).optional(),
    outputVariable: z.string().optional(),
    functionRef: stepFunctionRefSchema.optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("variable"),
    outputVariable: z.string().optional(),
    variableOperation: z.enum(["declare", "mutate"]).optional(),
    declarationKind: z.enum(["const", "let"]).optional(),
    variableOperator: z.enum(["=", "+=", "-=", "push"]).optional(),
    variableDataType: z.string().optional(),
    variableMutationKind: z
      .enum(["variable", "property", "array_push"])
      .optional(),
    variablePropertyPath: z.string().optional(),
    variableSource: frontendFieldSourceSchema.optional(),
  }),
  z.object({
    ...baseStepFields,
    type: z.literal("early_return"),
    returnValueSource: frontendFieldSourceSchema.optional(),
  }),
] as const;

const leafApiCallSchema = z.object({
  ...baseStepFields,
  type: z.literal("api_call"),
  serviceNodeId: z.string().optional(),
  endpointId: z.string().optional(),
  requestBindings: z.array(frontendRequestFieldBindingSchema).optional(),
});

function createFrontendActionStepSchema(depth: number): z.ZodTypeAny {
  if (depth <= 0) {
    return z.discriminatedUnion("type", [...leafStepSchemas, leafApiCallSchema]);
  }
  const childStep = createFrontendActionStepSchema(depth - 1);
  return z.discriminatedUnion("type", [
    ...leafStepSchemas,
    leafApiCallSchema.extend({
      enableOnExecuting: z.boolean().optional(),
      onExecutingSteps: z.array(childStep).optional(),
      enableOnSuccess: z.boolean().optional(),
      onSuccessSteps: z.array(childStep).optional(),
      enableOnError: z.boolean().optional(),
      onErrorSteps: z.array(childStep).optional(),
    }),
    z.object({
      ...baseStepFields,
      type: z.literal("condition"),
      conditionExpr: z.string().optional(),
      thenSteps: z.array(childStep).optional(),
      elseSteps: z.array(childStep).optional(),
    }),
    z.object({
      ...baseStepFields,
      type: z.literal("auth"),
      authNodeId: z.string().optional(),
      authOperation: z
        .enum([
          "signOut",
          "signInWithEmail",
          "signUpWithEmail",
          // Legacy aliases kept for backwards compatibility with existing stored records
          "signInEmail",
          "signUpEmail",
          "signInSocial",
          "setActiveOrg",
          "leaveOrg",
          "getSession",
        ])
        .optional(),
      authProvider: z.string().optional(),
      authEmailSource: frontendFieldSourceSchema
        .optional()
        .describe(
          "Email value source for signInWithEmail/signUpWithEmail (typically { kind: 'state_var', stateKey: 'email', sourceType: 'local' } or 'store'; never event_target e.currentTarget.email).",
        ),
      authPasswordSource: frontendFieldSourceSchema
        .optional()
        .describe(
          "Password value source for signInWithEmail/signUpWithEmail (typically { kind: 'state_var', stateKey: 'password', sourceType: 'local' } or 'store'; never event_target e.currentTarget.password).",
        ),
      authNameSource: frontendFieldSourceSchema
        .optional()
        .describe(
          "Display name value source for signUpWithEmail (typically { kind: 'state_var', stateKey: 'name', sourceType: 'local' } or 'store').",
        ),
      authOrgIdSource: frontendFieldSourceSchema
        .optional()
        .describe(
          "Organization ID value source for setActiveOrg/leaveOrg (e.g. state_var, route_param, or prev_response).",
        ),
      authCallbackUrl: z.string().optional(),
      authOutputVariable: z.string().optional(),
      enableOnExecuting: z.boolean().optional(),
      onExecutingSteps: z.array(childStep).optional(),
      enableOnSuccess: z.boolean().optional(),
      onSuccessSteps: z.array(childStep).optional(),
      enableOnError: z.boolean().optional(),
      onErrorSteps: z.array(childStep).optional(),
    }),
    z.object({
      ...baseStepFields,
      type: z.literal("loop"),
      loopKind: z.enum(["for_each", "while", "for"]).optional(),
      loopSource: frontendFieldSourceSchema.optional(),
      iteratorVariable: z.string().optional(),
      loopConditionExpr: z.string().optional(),
      loopForStart: z.number().optional(),
      loopForEnd: z.number().optional(),
      loopForStep: z.number().optional(),
      loopMaxIterations: z.number().optional(),
      loopSteps: z.array(childStep).optional(),
    }),
    z.object({
      ...baseStepFields,
      type: z.literal("try_catch"),
      trySteps: z.array(childStep).optional(),
      catchSteps: z.array(childStep).optional(),
      catchErrorVariable: z.string().optional(),
    }),
    z.object({
      ...baseStepFields,
      type: z.literal("parallel"),
      failureMode: z.enum(["all", "allSettled"]).optional(),
      parallelBranches: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
            steps: z.array(childStep),
          }),
        )
        .optional(),
    }),
  ]);
}

export const frontendActionStepSchema: z.ZodTypeAny =
  createFrontendActionStepSchema(1);

export type FrontendActionStepSchemaType = z.infer<
  typeof frontendActionStepSchema
>;
