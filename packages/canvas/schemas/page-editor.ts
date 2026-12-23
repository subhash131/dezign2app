import { z } from "zod";

export const pageEditorStatusEventSchema = z.object({
  type: z.literal("status"),
  message: z.string(),
  resetTrace: z.boolean().optional(),
});

export const pageEditorTokenEventSchema = z.object({
  type: z.literal("token"),
  content: z.string(),
});

export const pageEditorPlanEventSchema = z.object({
  type: z.literal("plan"),
  content: z.string(),
});

export const pageEditorPlanStepSchema = z.object({
  id: z.string(),
  order: z.number(),
  title: z.string(),
  operation: z.enum(["inspect", "create", "update", "delete", "wire", "verify"]),
  target: z.string().optional(),
  status: z.enum(["pending", "in_progress", "done", "failed", "skipped"]),
});

export const pageEditorTextEventSchema = z.object({
  type: z.literal("text"),
  content: z.string(),
});

export const pageEditorReasoningEventSchema = z.object({
  type: z.literal("reasoning"),
  content: z.string(),
  node: z.string().optional(),
});

export const pageEditorPlanStepsEventSchema = z.object({
  type: z.literal("plan_steps"),
  steps: z.array(pageEditorPlanStepSchema),
});

export const pageEditorAgentEventSchema = z.object({
  type: z.literal("agent_event"),
  phase: z.enum(["start", "end"]),
  id: z.string(),
  agent: z.string(),
  label: z.string(),
  isSubagent: z.boolean().optional(),
  status: z.enum(["running", "done", "error"]).optional(),
  detail: z.string().optional(),
  summary: z.string().optional(),
  startedAt: z.number().optional(),
  finishedAt: z.number().optional(),
});

export const pageEditorToolCallEventSchema = z.object({
  type: z.literal("tool_call"),
  id: z.string().optional(),
  name: z.string(),
  message: z.string(),
  agentStepId: z.string().optional(),
  agent: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
});

export const pageEditorToolResultEventSchema = z.object({
  type: z.literal("tool_result"),
  id: z.string().optional(),
  name: z.string(),
  message: z.string(),
  status: z.enum(["success", "error"]),
  agentStepId: z.string().optional(),
  agent: z.string().optional(),
  error: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  output: z.unknown().optional(),
});

export const pageEditorDoneEventSchema = z.object({
  type: z.literal("done"),
  code: z.string(),
  plan: z.string().optional(),
  thinking: z.string().optional(),
  conversationId: z.string().optional(),
  messageId: z.string().optional(),
  mode: z.enum(["code", "design"]).optional(),
  targetNodeId: z.string().optional(),
  studioUpdated: z.boolean().optional(),
});

export const pageEditorErrorEventSchema = z.object({
  type: z.literal("error"),
  message: z.string(),
});

export const pageEditorStreamEventSchema = z.discriminatedUnion("type", [
  pageEditorStatusEventSchema,
  pageEditorTokenEventSchema,
  pageEditorPlanEventSchema,
  pageEditorTextEventSchema,
  pageEditorReasoningEventSchema,
  pageEditorPlanStepsEventSchema,
  pageEditorAgentEventSchema,
  pageEditorToolCallEventSchema,
  pageEditorToolResultEventSchema,
  pageEditorDoneEventSchema,
  pageEditorErrorEventSchema,
]);

export type PageEditorStatusEvent = z.infer<typeof pageEditorStatusEventSchema>;
export type PageEditorTokenEvent = z.infer<typeof pageEditorTokenEventSchema>;
export type PageEditorPlanEvent = z.infer<typeof pageEditorPlanEventSchema>;
export type PageEditorTextEvent = z.infer<typeof pageEditorTextEventSchema>;
export type PageEditorReasoningEvent = z.infer<typeof pageEditorReasoningEventSchema>;
export type PageEditorPlanStepsEvent = z.infer<typeof pageEditorPlanStepsEventSchema>;
export type PageEditorAgentEvent = z.infer<typeof pageEditorAgentEventSchema>;
export type PageEditorToolCallEvent = z.infer<typeof pageEditorToolCallEventSchema>;
export type PageEditorToolResultEvent = z.infer<typeof pageEditorToolResultEventSchema>;
export type PageEditorDoneEvent = z.infer<typeof pageEditorDoneEventSchema>;
export type PageEditorErrorEvent = z.infer<typeof pageEditorErrorEventSchema>;
export type PageEditorStreamEvent = z.infer<typeof pageEditorStreamEventSchema>;

export const pageEditorChatMessageSchema = z.object({
  role: z.string(),
  content: z.string(),
});

export type PageEditorChatMessage = z.infer<typeof pageEditorChatMessageSchema>;

export const pageEditorMentionedComponentSchema = z.object({
  nodeId: z.string(),
  name: z.string(),
  kind: z.enum(["frame", "component", "children-slot"]),
  typeLabel: z.string().optional(),
  pathLabel: z.string().optional(),
});

export type PageEditorMentionedComponent = z.infer<
  typeof pageEditorMentionedComponentSchema
>;

export const pageEditorRequestBodySchema = z.object({
  nodeId: z.string(),
  projectId: z.string(),
  mode: z.enum(["code", "design"]).optional(),
  targetNodeId: z.string().optional(),
  viewport: z.enum(["desktop", "tablet", "mobile"]).optional(),
  currentCode: z.string().optional(),
  prompt: z.string(),
  pageName: z.string().optional(),
  pageRoute: z.string().optional(),
  convexUrl: z.string().optional(),
  token: z.string().optional(),
  conversationId: z.string().optional(),
  chatHistory: z.array(pageEditorChatMessageSchema).optional(),
  mentionedComponents: z.array(pageEditorMentionedComponentSchema).optional(),
  llmConfig: z.record(z.string(), z.unknown()).optional(),
});

export type PageEditorRequestBody = z.infer<typeof pageEditorRequestBodySchema>;
