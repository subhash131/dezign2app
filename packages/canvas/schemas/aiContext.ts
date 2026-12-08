import { z } from "zod";
import type {
  CanvasContextReference,
  CanvasEndpointReference,
  CanvasEventReference,
  CanvasIdentityProviderReference,
  CanvasNodeReference,
  CanvasTestCaseReference,
  TargetedCanvasElementsInput,
} from "@workspace/types";

export const canvasNodeReferenceSchema = z.object({
  kind: z.literal("node"),
  id: z.string().min(1),
  name: z.string(),
  nodeType: z.string(),
}) satisfies z.ZodType<CanvasNodeReference>;

export const canvasEndpointReferenceSchema = z.object({
  kind: z.literal("endpoint"),
  id: z.string().min(1),
  name: z.string(),
  parentNodeId: z.string().min(1),
  parentNodeName: z.string(),
  method: z.string().optional(),
}) satisfies z.ZodType<CanvasEndpointReference>;

export const canvasEventReferenceSchema = z.object({
  kind: z.literal("event"),
  id: z.string().min(1),
  name: z.string(),
  parentNodeId: z.string().min(1),
  parentNodeName: z.string(),
  variant: z.enum(["publish", "consume"]).optional(),
}) satisfies z.ZodType<CanvasEventReference>;

export const canvasTestCaseReferenceSchema = z.object({
  kind: z.literal("testCase"),
  id: z.string().min(1),
  name: z.string(),
  targetNodeId: z.string().optional(),
}) satisfies z.ZodType<CanvasTestCaseReference>;

export const canvasIdentityProviderReferenceSchema = z.object({
  kind: z.literal("identityProvider"),
  id: z.string().min(1),
  name: z.string(),
  parentNodeId: z.string().min(1),
  parentNodeName: z.string(),
}) satisfies z.ZodType<CanvasIdentityProviderReference>;

export const canvasContextReferenceSchema = z.discriminatedUnion("kind", [
  canvasNodeReferenceSchema,
  canvasEndpointReferenceSchema,
  canvasEventReferenceSchema,
  canvasTestCaseReferenceSchema,
  canvasIdentityProviderReferenceSchema,
]) satisfies z.ZodType<CanvasContextReference>;

export const targetedCanvasElementsInputSchema = z.object({
  nodeIds: z.array(z.string()).optional(),
  endpointRefs: z
    .array(z.object({ nodeId: z.string(), endpointId: z.string() }))
    .optional(),
  eventRefs: z
    .array(z.object({ nodeId: z.string(), eventId: z.string() }))
    .optional(),
  testCaseIds: z.array(z.string()).optional(),
  identityProviderRefs: z
    .array(z.object({ nodeId: z.string(), providerId: z.string() }))
    .optional(),
  includeConnectedEdges: z.boolean().optional(),
}) satisfies z.ZodType<TargetedCanvasElementsInput>;
