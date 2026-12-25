import { z } from "zod";

export const baseEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  resourceKind: z.string().optional(),
});

export const foreignKeyEdgeDataSchema = z.object({
  label: z.string().optional(),
  sourceCardinality: z.enum(["1", "N"]).optional(),
  targetCardinality: z.enum(["1", "N"]).optional(),
});

export const databaseEdgeDataSchema = z.object({
  label: z.string().optional(),
  isDbOperation: z.boolean().optional(),
  dbRefNodeId: z.string().optional(),
  tableRef: z.string().optional(),
  stepId: z.string().optional(),
  endpointId: z.string().optional(),
});

export const typeReferenceEdgeDataSchema = z.object({
  label: z.string().optional(),
  isTypeReference: z.boolean().optional(),
  isExtensionEdge: z.boolean().optional(),
  baseTypeName: z.string().optional(),
  extendedTypeName: z.string().optional(),
  packageName: z.string().optional(),
});

export const stateStoreEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  isStateSubscription: z.boolean().optional(),
  isStateMutation: z.boolean().optional(),
  isStoreActionBinding: z.boolean().optional(),
  isStoreAction: z.boolean().optional(),
  storeName: z.string().optional(),
  fieldName: z.string().optional(),
  storeId: z.string().optional(),
  fieldId: z.string().optional(),
  sectionId: z.string().optional(),
  stateObjectId: z.string().optional(),
  componentId: z.string().optional(),
  elementId: z.string().optional(),
  actionName: z.string().optional(),
  actionType: z.string().optional(),
  bindingId: z.string().optional(),
  targetFieldId: z.string().optional(),
  targetFieldName: z.string().optional(),
});

export const identityEdgeDataSchema = z.object({
  label: z.string().optional(),
  protocol: z.string().optional(),
  grantType: z.string().optional(),
  clientId: z.string().optional(),
  clientSecret: z.string().optional(),
  redirectUris: z.array(z.string()).optional(),
  pkce: z.boolean().optional(),
  scopes: z.array(z.string()).optional(),
  responseType: z.string().optional(),
  responseMode: z.string().optional(),
  notes: z.string().optional(),
});

export const storageEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  isStorageOperationBinding: z.boolean().optional(),
  actionId: z.string().optional(),
  operationName: z.string().optional(),
  bucketId: z.string().optional(),
  storageNodeId: z.string().optional(),
  refNodeId: z.string().optional(),
});

export const serviceCallEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  isServiceCall: z.boolean().optional(),
  isPushToClient: z.boolean().optional(),
  targetServiceId: z.string().optional(),
  targetEndpointId: z.string().optional(),
  sourceEndpointId: z.string().optional(),
});

export const paymentsEdgeDataSchema = z.object({
  label: z.string().optional(),
  paymentsProductId: z.string().optional(),
  paymentsProductName: z.string().optional(),
  paymentsDiscountId: z.string().optional(),
  paymentsDiscountCode: z.string().optional(),
  paymentsWebhookHandlerId: z.string().optional(),
  paymentsWebhookEvent: z.string().optional(),
  paymentsWebhookEvents: z.array(z.string()).optional(),
});

export const emailEdgeDataSchema = z.object({
  label: z.string().optional(),
  emailTemplateId: z.string().optional(),
  emailTemplateName: z.string().optional(),
  emailWebhookHandlerId: z.string().optional(),
  emailWebhookEvent: z.string().optional(),
  emailWebhookEvents: z.array(z.string()).optional(),
});

export const langGraphEdgeDataSchema = z.object({
  label: z.string().optional(),
  // Maps HTTP body / event payload fields -> LangGraph state channel keys.
  payloadMapping: z.record(z.string(), z.string()).optional(),
  preInvokeLogicMode: z.enum(["natural_language", "code"]).optional(),
  preInvokePrompt: z.string().optional(),
  preInvokeCode: z.string().optional(),
  // Response & Output configuration
  responseExecutionMode: z.enum(["sync", "stream", "async_ack"]).optional(),
  responseOutputMode: z.enum(["full", "selected"]).optional(),
  responseFields: z.array(z.string()).optional(),
  postInvokeLogicMode: z.enum(["natural_language", "code"]).optional(),
  postInvokePrompt: z.string().optional(),
  postInvokeCode: z.string().optional(),
});

export const messagingEdgeDataSchema = z.object({
  label: z.string().optional(),
  resourceKind: z.string().optional(),
});

export const websocketEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  isPushToClient: z.boolean().optional(),
});

export const webrtcEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
  webrtcNodeId: z.string().optional(),
  webrtcEmitterId: z.string().optional(),
});

export const actionFlowEdgeDataSchema = z.object({
  label: z.string().optional(),
  sequenceOrder: z.number().optional(),
});

export const EDGE_DATA_SCHEMAS = {
  base: baseEdgeDataSchema,
  foreignKey: foreignKeyEdgeDataSchema,
  database: databaseEdgeDataSchema,
  typeReference: typeReferenceEdgeDataSchema,
  stateStore: stateStoreEdgeDataSchema,
  identity: identityEdgeDataSchema,
  storage: storageEdgeDataSchema,
  serviceCall: serviceCallEdgeDataSchema,
  payments: paymentsEdgeDataSchema,
  email: emailEdgeDataSchema,
  langGraph: langGraphEdgeDataSchema,
  messaging: messagingEdgeDataSchema,
  websocket: websocketEdgeDataSchema,
  webrtc: webrtcEdgeDataSchema,
  actionFlow: actionFlowEdgeDataSchema,
} as const;

export const edgeDataSchema = z.object({
  ...baseEdgeDataSchema.shape,
  ...foreignKeyEdgeDataSchema.shape,
  ...databaseEdgeDataSchema.shape,
  ...typeReferenceEdgeDataSchema.shape,
  ...stateStoreEdgeDataSchema.shape,
  ...identityEdgeDataSchema.shape,
  ...storageEdgeDataSchema.shape,
  ...serviceCallEdgeDataSchema.shape,
  ...paymentsEdgeDataSchema.shape,
  ...emailEdgeDataSchema.shape,
  ...langGraphEdgeDataSchema.shape,
  ...messagingEdgeDataSchema.shape,
  ...websocketEdgeDataSchema.shape,
  ...webrtcEdgeDataSchema.shape,
  ...actionFlowEdgeDataSchema.shape,
});
