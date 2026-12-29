import type { FunctionArgs } from "convex/server";
import type { z } from "zod";
import type { api } from "../_generated/api";
import {
  safeBackendEventSchema,
  safeEndpointSchema,
} from "../schema/validators/pipelineAndServices";

export type ConvexBackendEdgeDataPayload = NonNullable<
  FunctionArgs<typeof api.canvas.upsertBackendEdge>["data"]
>;
export type ConvexBackendEndpointDataPayload = FunctionArgs<
  typeof api.canvas.upsertBackendEndpoint
>["data"];
export type ConvexBackendEventDataPayload = FunctionArgs<
  typeof api.canvas.upsertBackendEvent
>["data"];

function readStr(
  rec: Record<string, unknown>,
  key: string,
): string | undefined {
  const v = rec[key];
  return typeof v === "string" ? v : undefined;
}

function readNum(
  rec: Record<string, unknown>,
  key: string,
): number | undefined {
  const v = rec[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function readBool(
  rec: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const v = rec[key];
  return typeof v === "boolean" ? v : undefined;
}

function readStrArr(
  rec: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const v = rec[key];
  if (!Array.isArray(v)) return undefined;
  return v.filter((x): x is string => typeof x === "string");
}

function readStringRecord(
  rec: Record<string, unknown>,
  key: string,
): Record<string, string> | undefined {
  const v = rec[key];
  if (typeof v !== "object" || v === null || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, item] of Object.entries(v)) {
    if (typeof item === "string") {
      out[k] = item;
    }
  }
  return out;
}

function readLiteral<const T extends readonly string[]>(
  val: unknown,
  allowed: T,
): T[number] | undefined {
  return typeof val === "string" && allowed.includes(val)
    ? (val as T[number])
    : undefined;
}

export function toConvexBackendEdgeData(
  rec: Record<string, unknown>,
): ConvexBackendEdgeDataPayload {
  const sourceCardinality = readLiteral(rec.sourceCardinality, [
    "1",
    "N",
  ] as const);
  const targetCardinality = readLiteral(rec.targetCardinality, [
    "1",
    "N",
  ] as const);
  const hookScope = readLiteral(rec.hookScope, ["app", "zone"] as const);
  const preInvokeLogicMode = readLiteral(rec.preInvokeLogicMode, [
    "natural_language",
    "code",
  ] as const);
  const responseExecutionMode = readLiteral(rec.responseExecutionMode, [
    "sync",
    "stream",
    "async_ack",
  ] as const);
  const responseOutputMode = readLiteral(rec.responseOutputMode, [
    "full",
    "selected",
  ] as const);
  const postInvokeLogicMode = readLiteral(rec.postInvokeLogicMode, [
    "natural_language",
    "code",
  ] as const);
  const redirectUris = readStrArr(rec, "redirectUris");
  const scopes = readStrArr(rec, "scopes");
  const paymentsWebhookEvents = readStrArr(rec, "paymentsWebhookEvents");
  const emailWebhookEvents = readStrArr(rec, "emailWebhookEvents");
  const responseFields = readStrArr(rec, "responseFields");
  const payloadMapping = readStringRecord(rec, "payloadMapping");

  return {
    ...(readStr(rec, "label") !== undefined
      ? { label: readStr(rec, "label") }
      : {}),
    ...(readNum(rec, "sequenceOrder") !== undefined
      ? { sequenceOrder: readNum(rec, "sequenceOrder") }
      : {}),
    ...(sourceCardinality !== undefined ? { sourceCardinality } : {}),
    ...(targetCardinality !== undefined ? { targetCardinality } : {}),
    ...(readStr(rec, "resourceKind") !== undefined
      ? { resourceKind: readStr(rec, "resourceKind") }
      : {}),
    ...(readBool(rec, "isTypeReference") !== undefined
      ? { isTypeReference: readBool(rec, "isTypeReference") }
      : {}),
    ...(readBool(rec, "isExtensionEdge") !== undefined
      ? { isExtensionEdge: readBool(rec, "isExtensionEdge") }
      : {}),
    ...(readStr(rec, "baseTypeName") !== undefined
      ? { baseTypeName: readStr(rec, "baseTypeName") }
      : {}),
    ...(readStr(rec, "extendedTypeName") !== undefined
      ? { extendedTypeName: readStr(rec, "extendedTypeName") }
      : {}),
    ...(readStr(rec, "packageName") !== undefined
      ? { packageName: readStr(rec, "packageName") }
      : {}),
    ...(readBool(rec, "isStateSubscription") !== undefined
      ? { isStateSubscription: readBool(rec, "isStateSubscription") }
      : {}),
    ...(readBool(rec, "isStateMutation") !== undefined
      ? { isStateMutation: readBool(rec, "isStateMutation") }
      : {}),
    ...(readBool(rec, "isHookSubscription") !== undefined
      ? { isHookSubscription: readBool(rec, "isHookSubscription") }
      : {}),
    ...(readStr(rec, "hookId") !== undefined
      ? { hookId: readStr(rec, "hookId") }
      : {}),
    ...(hookScope !== undefined ? { hookScope } : {}),
    ...(readStr(rec, "hookName") !== undefined
      ? { hookName: readStr(rec, "hookName") }
      : {}),
    ...(readStr(rec, "hookType") !== undefined
      ? { hookType: readStr(rec, "hookType") }
      : {}),
    ...(readStr(rec, "storeName") !== undefined
      ? { storeName: readStr(rec, "storeName") }
      : {}),
    ...(readStr(rec, "fieldName") !== undefined
      ? { fieldName: readStr(rec, "fieldName") }
      : {}),
    ...(readStr(rec, "storeId") !== undefined
      ? { storeId: readStr(rec, "storeId") }
      : {}),
    ...(readStr(rec, "fieldId") !== undefined
      ? { fieldId: readStr(rec, "fieldId") }
      : {}),
    ...(readStr(rec, "sectionId") !== undefined
      ? { sectionId: readStr(rec, "sectionId") }
      : {}),
    ...(readStr(rec, "stateObjectId") !== undefined
      ? { stateObjectId: readStr(rec, "stateObjectId") }
      : {}),
    ...(readStr(rec, "componentId") !== undefined
      ? { componentId: readStr(rec, "componentId") }
      : {}),
    ...(readStr(rec, "elementId") !== undefined
      ? { elementId: readStr(rec, "elementId") }
      : {}),
    ...(readBool(rec, "isStoreActionBinding") !== undefined
      ? { isStoreActionBinding: readBool(rec, "isStoreActionBinding") }
      : {}),
    ...(readBool(rec, "isStoreAction") !== undefined
      ? { isStoreAction: readBool(rec, "isStoreAction") }
      : {}),
    ...(readStr(rec, "actionName") !== undefined
      ? { actionName: readStr(rec, "actionName") }
      : {}),
    ...(readStr(rec, "actionType") !== undefined
      ? { actionType: readStr(rec, "actionType") }
      : {}),
    ...(readStr(rec, "bindingId") !== undefined
      ? { bindingId: readStr(rec, "bindingId") }
      : {}),
    ...(readStr(rec, "targetFieldId") !== undefined
      ? { targetFieldId: readStr(rec, "targetFieldId") }
      : {}),
    ...(readStr(rec, "targetFieldName") !== undefined
      ? { targetFieldName: readStr(rec, "targetFieldName") }
      : {}),
    ...(readStr(rec, "protocol") !== undefined
      ? { protocol: readStr(rec, "protocol") }
      : {}),
    ...(readStr(rec, "grantType") !== undefined
      ? { grantType: readStr(rec, "grantType") }
      : {}),
    ...(readStr(rec, "clientId") !== undefined
      ? { clientId: readStr(rec, "clientId") }
      : {}),
    ...(readStr(rec, "clientSecret") !== undefined
      ? { clientSecret: readStr(rec, "clientSecret") }
      : {}),
    ...(redirectUris !== undefined ? { redirectUris } : {}),
    ...(readBool(rec, "pkce") !== undefined
      ? { pkce: readBool(rec, "pkce") }
      : {}),
    ...(scopes !== undefined ? { scopes } : {}),
    ...(readStr(rec, "responseType") !== undefined
      ? { responseType: readStr(rec, "responseType") }
      : {}),
    ...(readStr(rec, "responseMode") !== undefined
      ? { responseMode: readStr(rec, "responseMode") }
      : {}),
    ...(readStr(rec, "notes") !== undefined
      ? { notes: readStr(rec, "notes") }
      : {}),
    ...(readBool(rec, "isStorageOperationBinding") !== undefined
      ? { isStorageOperationBinding: readBool(rec, "isStorageOperationBinding") }
      : {}),
    ...(readStr(rec, "actionId") !== undefined
      ? { actionId: readStr(rec, "actionId") }
      : {}),
    ...(readStr(rec, "operationName") !== undefined
      ? { operationName: readStr(rec, "operationName") }
      : {}),
    ...(readStr(rec, "bucketId") !== undefined
      ? { bucketId: readStr(rec, "bucketId") }
      : {}),
    ...(readStr(rec, "storageNodeId") !== undefined
      ? { storageNodeId: readStr(rec, "storageNodeId") }
      : {}),
    ...(readStr(rec, "refNodeId") !== undefined
      ? { refNodeId: readStr(rec, "refNodeId") }
      : {}),
    ...(readBool(rec, "isServiceCall") !== undefined
      ? { isServiceCall: readBool(rec, "isServiceCall") }
      : {}),
    ...(readStr(rec, "targetServiceId") !== undefined
      ? { targetServiceId: readStr(rec, "targetServiceId") }
      : {}),
    ...(readStr(rec, "targetEndpointId") !== undefined
      ? { targetEndpointId: readStr(rec, "targetEndpointId") }
      : {}),
    ...(readStr(rec, "sourceEndpointId") !== undefined
      ? { sourceEndpointId: readStr(rec, "sourceEndpointId") }
      : {}),
    ...(readStr(rec, "paymentsProductId") !== undefined
      ? { paymentsProductId: readStr(rec, "paymentsProductId") }
      : {}),
    ...(readStr(rec, "paymentsProductName") !== undefined
      ? { paymentsProductName: readStr(rec, "paymentsProductName") }
      : {}),
    ...(readStr(rec, "paymentsDiscountId") !== undefined
      ? { paymentsDiscountId: readStr(rec, "paymentsDiscountId") }
      : {}),
    ...(readStr(rec, "paymentsDiscountCode") !== undefined
      ? { paymentsDiscountCode: readStr(rec, "paymentsDiscountCode") }
      : {}),
    ...(readStr(rec, "paymentsWebhookHandlerId") !== undefined
      ? { paymentsWebhookHandlerId: readStr(rec, "paymentsWebhookHandlerId") }
      : {}),
    ...(readStr(rec, "paymentsWebhookEvent") !== undefined
      ? { paymentsWebhookEvent: readStr(rec, "paymentsWebhookEvent") }
      : {}),
    ...(paymentsWebhookEvents !== undefined ? { paymentsWebhookEvents } : {}),
    ...(readStr(rec, "emailTemplateId") !== undefined
      ? { emailTemplateId: readStr(rec, "emailTemplateId") }
      : {}),
    ...(readStr(rec, "emailTemplateName") !== undefined
      ? { emailTemplateName: readStr(rec, "emailTemplateName") }
      : {}),
    ...(readStr(rec, "emailWebhookHandlerId") !== undefined
      ? { emailWebhookHandlerId: readStr(rec, "emailWebhookHandlerId") }
      : {}),
    ...(readStr(rec, "emailWebhookEvent") !== undefined
      ? { emailWebhookEvent: readStr(rec, "emailWebhookEvent") }
      : {}),
    ...(emailWebhookEvents !== undefined ? { emailWebhookEvents } : {}),
    ...(payloadMapping !== undefined ? { payloadMapping } : {}),
    ...(preInvokeLogicMode !== undefined ? { preInvokeLogicMode } : {}),
    ...(readStr(rec, "preInvokePrompt") !== undefined
      ? { preInvokePrompt: readStr(rec, "preInvokePrompt") }
      : {}),
    ...(readStr(rec, "preInvokeCode") !== undefined
      ? { preInvokeCode: readStr(rec, "preInvokeCode") }
      : {}),
    ...(responseExecutionMode !== undefined ? { responseExecutionMode } : {}),
    ...(responseOutputMode !== undefined ? { responseOutputMode } : {}),
    ...(responseFields !== undefined ? { responseFields } : {}),
    ...(postInvokeLogicMode !== undefined ? { postInvokeLogicMode } : {}),
    ...(readStr(rec, "postInvokePrompt") !== undefined
      ? { postInvokePrompt: readStr(rec, "postInvokePrompt") }
      : {}),
    ...(readStr(rec, "postInvokeCode") !== undefined
      ? { postInvokeCode: readStr(rec, "postInvokeCode") }
      : {}),
  };
}

const convexEndpointZodSchema =
  safeEndpointSchema as z.ZodType<ConvexBackendEndpointDataPayload>;
const convexEventZodSchema =
  safeBackendEventSchema as z.ZodType<ConvexBackendEventDataPayload>;

export function toConvexEndpointData(
  raw: Record<string, unknown>,
): ConvexBackendEndpointDataPayload {
  const parsed = convexEndpointZodSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const issues = parsed.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid endpoint data for Convex mutation: ${issues}`);
}

export function toConvexEventData(
  raw: Record<string, unknown>,
): ConvexBackendEventDataPayload {
  const parsed = convexEventZodSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const issues = parsed.error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.join(".") || "root"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid event data for Convex mutation: ${issues}`);
}
