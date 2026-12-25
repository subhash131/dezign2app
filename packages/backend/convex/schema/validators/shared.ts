import { v, type Infer } from "convex/values";
import type {
  CanvasContextReference,
  TargetedCanvasElementsInput,
} from "@workspace/types";
import { zodToConvex } from "convex-helpers/server/zod";
import { simulationTestCaseSchema } from "@workspace/canvas/schemas";

// Parameter Validator (Headers, Query Params, Path Params, Field Builder)
export const backendParameterValidator = v.object({
  id: v.optional(v.string()),
  name: v.optional(v.string()),
  type: v.optional(v.string()),
  required: v.optional(v.boolean()),
  description: v.optional(v.string()),
  defaultValue: v.optional(v.string()),
  key: v.optional(v.string()),
  value: v.optional(v.string()),
  isArray: v.optional(v.boolean()),
});

// Node Dependency Validator
export const nodeDependencyItemConvexValidator = v.object({
  name: v.string(),
  version: v.optional(v.string()),
  isDev: v.optional(v.boolean()),
  description: v.optional(v.string()),
  category: v.optional(v.string()),
  source: v.optional(
    v.union(
      v.literal("manual"),
      v.literal("ai_inferred"),
      v.literal("canvas_inferred"),
    ),
  ),
});

export const envVarConvexValidator = v.object({
  id: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
});

// Request Body / Schema Model Validator
export const backendRequestBodyValidator = v.object({
  id: v.optional(v.string()),
  fields: v.optional(v.array(backendParameterValidator)),
  rawJson: v.optional(v.string()),
  mode: v.optional(v.union(v.literal("field_builder"), v.literal("raw_json"))),
  requestBodyMode: v.optional(
    v.union(v.literal("field_builder"), v.literal("raw_json")),
  ),
});

// Test Case Data Validator
export const backendTestCaseDataValidator = zodToConvex(
  simulationTestCaseSchema,
);

// Transformer Test Case Data Validator
export const transformerTestCaseDataValidator = v.object({
  id: v.string(),
  label: v.string(),
  inputs: v.record(v.string(), v.any()),
  expectedOutput: v.optional(v.any()),
  expectedPattern: v.optional(v.string()),
  lastOutput: v.optional(v.any()),
  lastError: v.optional(v.string()),
  lastRunAt: v.optional(v.string()),
});

// Edge Data Validator
export const backendEdgeDataValidator = v.object({
  label: v.optional(v.string()),
  sequenceOrder: v.optional(v.number()),
  sourceCardinality: v.optional(v.union(v.literal("1"), v.literal("N"))),
  targetCardinality: v.optional(v.union(v.literal("1"), v.literal("N"))),
  resourceKind: v.optional(v.string()),
  // --- Type Reference Fields ---
  isTypeReference: v.optional(v.boolean()),
  isExtensionEdge: v.optional(v.boolean()),
  baseTypeName: v.optional(v.string()),
  extendedTypeName: v.optional(v.string()),
  packageName: v.optional(v.string()),
  // --- State Store Subscription & Mutation Fields ---
  isStateSubscription: v.optional(v.boolean()),
  isStateMutation: v.optional(v.boolean()),
  isHookSubscription: v.optional(v.boolean()),
  hookId: v.optional(v.string()),
  hookScope: v.optional(
    v.union(v.literal("app"), v.literal("zone")),
  ),
  hookName: v.optional(v.string()),
  hookType: v.optional(v.string()),
  storeName: v.optional(v.string()),
  fieldName: v.optional(v.string()),
  storeId: v.optional(v.string()),
  fieldId: v.optional(v.string()),
  sectionId: v.optional(v.string()),
  stateObjectId: v.optional(v.string()),
  componentId: v.optional(v.string()),
  elementId: v.optional(v.string()),
  // --- State Store Action / Realtime Binding Fields ---
  isStoreActionBinding: v.optional(v.boolean()),
  isStoreAction: v.optional(v.boolean()),
  actionName: v.optional(v.string()),
  actionType: v.optional(v.string()),
  bindingId: v.optional(v.string()),
  targetFieldId: v.optional(v.string()),
  targetFieldName: v.optional(v.string()),
  // --- Identity Connection Fields ---
  protocol: v.optional(v.string()),
  grantType: v.optional(v.string()),
  clientId: v.optional(v.string()),
  clientSecret: v.optional(v.string()),
  redirectUris: v.optional(v.array(v.string())),
  pkce: v.optional(v.boolean()),
  scopes: v.optional(v.array(v.string())),
  responseType: v.optional(v.string()),
  responseMode: v.optional(v.string()),
  notes: v.optional(v.string()),
  // --- Storage Bucket Connection Fields ---
  isStorageOperationBinding: v.optional(v.boolean()),
  actionId: v.optional(v.string()),
  operationName: v.optional(v.string()),
  bucketId: v.optional(v.string()),
  storageNodeId: v.optional(v.string()),
  refNodeId: v.optional(v.string()),
  // --- Service Call Connection Fields ---
  isServiceCall: v.optional(v.boolean()),
  targetServiceId: v.optional(v.string()),
  targetEndpointId: v.optional(v.string()),
  sourceEndpointId: v.optional(v.string()),
  // --- Payments Product, Discount & Webhook Fields ---
  paymentsProductId: v.optional(v.string()),
  paymentsProductName: v.optional(v.string()),
  paymentsDiscountId: v.optional(v.string()),
  paymentsDiscountCode: v.optional(v.string()),
  paymentsWebhookHandlerId: v.optional(v.string()),
  paymentsWebhookEvent: v.optional(v.string()),
  paymentsWebhookEvents: v.optional(v.array(v.string())),
  // --- Email Template & Webhook Fields ---
  emailTemplateId: v.optional(v.string()),
  emailTemplateName: v.optional(v.string()),
  emailWebhookHandlerId: v.optional(v.string()),
  emailWebhookEvent: v.optional(v.string()),
  emailWebhookEvents: v.optional(v.array(v.string())),
  // --- LangGraph Route Invocation ---
  payloadMapping: v.optional(v.record(v.string(), v.string())),
  preInvokeLogicMode: v.optional(
    v.union(v.literal("natural_language"), v.literal("code")),
  ),
  preInvokePrompt: v.optional(v.string()),
  preInvokeCode: v.optional(v.string()),
  responseExecutionMode: v.optional(
    v.union(v.literal("sync"), v.literal("stream"), v.literal("async_ack")),
  ),
  responseOutputMode: v.optional(
    v.union(v.literal("full"), v.literal("selected")),
  ),
  responseFields: v.optional(v.array(v.string())),
  postInvokeLogicMode: v.optional(
    v.union(v.literal("natural_language"), v.literal("code")),
  ),
  postInvokePrompt: v.optional(v.string()),
  postInvokeCode: v.optional(v.string()),
});

export const canvasContextReferenceValidator = v.union(
  v.object({
    kind: v.literal("node"),
    id: v.string(),
    name: v.string(),
    nodeType: v.string(),
  }),
  v.object({
    kind: v.literal("endpoint"),
    id: v.string(),
    name: v.string(),
    parentNodeId: v.string(),
    parentNodeName: v.string(),
    method: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("event"),
    id: v.string(),
    name: v.string(),
    parentNodeId: v.string(),
    parentNodeName: v.string(),
    variant: v.optional(v.union(v.literal("publish"), v.literal("consume"))),
  }),
  v.object({
    kind: v.literal("testCase"),
    id: v.string(),
    name: v.string(),
    targetNodeId: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("identityProvider"),
    id: v.string(),
    name: v.string(),
    parentNodeId: v.string(),
    parentNodeName: v.string(),
  }),
  v.object({
    kind: v.literal("subItem"),
    subKind: v.union(
      v.literal("section"),
      v.literal("sectionAction"),
      v.literal("sectionState"),
      v.literal("sectionComponent"),
      v.literal("pipelineStep"),
      v.literal("actionStep"),
      v.literal("zone"),
      v.literal("graphStep"),
      v.literal("stateChannel"),
      v.literal("column"),
      v.literal("index"),
      v.literal("storeField"),
      v.literal("storeAction"),
      v.literal("storageKey"),
      v.literal("typeItem"),
      v.literal("topic"),
      v.literal("bucket"),
      v.literal("paymentPlan"),
      v.literal("paymentDiscount"),
      v.literal("webhookHandler"),
      v.literal("emailTemplate"),
    ),
    id: v.string(),
    name: v.string(),
    path: v.string(),
    parentNodeId: v.string(),
    parentNodeName: v.string(),
    parentNodeType: v.string(),
    ancestorIds: v.optional(v.array(v.string())),
  }),
);

type AssertExact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _assertCanvasContextRefValidator: AssertExact<
  Infer<typeof canvasContextReferenceValidator>,
  CanvasContextReference
> = true;
void _assertCanvasContextRefValidator;

export const targetedCanvasElementsFilterValidators = {
  nodeIds: v.optional(v.array(v.string())),
  endpointRefs: v.optional(
    v.array(v.object({ nodeId: v.string(), endpointId: v.string() })),
  ),
  eventRefs: v.optional(
    v.array(v.object({ nodeId: v.string(), eventId: v.string() })),
  ),
  testCaseIds: v.optional(v.array(v.string())),
  identityProviderRefs: v.optional(
    v.array(v.object({ nodeId: v.string(), providerId: v.string() })),
  ),
  includeConnectedEdges: v.optional(v.boolean()),
};

const targetedCanvasElementsFilterObjectValidator = v.object(
  targetedCanvasElementsFilterValidators,
);
const _assertTargetedCanvasInputValidator: AssertExact<
  Infer<typeof targetedCanvasElementsFilterObjectValidator>,
  TargetedCanvasElementsInput
> = true;
void _assertTargetedCanvasInputValidator;
