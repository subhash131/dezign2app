import type { StructuredToolInterface } from "@langchain/core/tools";
import { Annotation } from "@langchain/langgraph";
import type {
  AgentTraceStatus,
  DirectEditPlanStep,
} from "@workspace/types";
import { z } from "zod";
import type { LlmRuntimeOverride } from "../../llmFactory";
import type { FeatureSlice } from "../../agent/featureSlices";
import {
  addWebPageActionTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  upsertStateStoreTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertWebPageSectionTool,
} from "../../tools";

export type StudioIntentRoute =
  | "CHAT"
  | "DIRECT_EDIT"
  | "DESIGN_ROADMAP"
  | "APPROVE_PLAN"
  | "REVISE_PLAN"
  | "CONTINUE_ROADMAP";

export type StudioPlanStatus = "none" | "proposed" | "approved" | "completed";

export interface StudioRequirementsState {
  status: "pending" | "confirmed";
  functional: string[];
  nonFunctional: string[];
  assumptions: string[];
}

export interface StudioAgentEventPayload {
  phase: "start" | "end";
  id: string;
  agent: string;
  label: string;
  isSubagent?: boolean;
  status?: AgentTraceStatus;
  detail?: string;
  summary?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface StudioToolCallEventPayload {
  id?: string;
  name: string;
  message: string;
  agentStepId?: string;
  agent?: string;
  args?: Record<string, unknown>;
}

export interface StudioToolResultEventPayload {
  id?: string;
  name: string;
  message: string;
  status: "success" | "error";
  agentStepId?: string;
  agent?: string;
  error?: string;
  args?: Record<string, unknown>;
  output?: unknown;
}

export interface StudioMentionedComponent {
  nodeId: string;
  name: string;
  kind: "frame" | "component" | "children-slot";
  typeLabel?: string;
  pathLabel?: string;
}

export interface StudioDesignPipelineInput {
  projectId: string;
  nodeId: string;
  pageName: string;
  pageRoute: string;
  prompt: string;
  convexUrl: string;
  token?: string;
  viewport?: "desktop" | "tablet" | "mobile";
  chatHistory?: Array<{ role: string; content: string; plan?: string }>;
  mentionedComponents?: StudioMentionedComponent[];
  llmOverride?: LlmRuntimeOverride;
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onPlan?: (chunk: string) => void;
  onText?: (chunk: string) => void;
  onReasoning?: (chunk: string, node?: string) => void;
  onPlanSteps?: (steps: DirectEditPlanStep[]) => void;
  onAgentEvent?: (event: StudioAgentEventPayload) => void;
  onToolCall?: (event: StudioToolCallEventPayload) => void;
  onToolResult?: (event: StudioToolResultEventPayload) => void;
}

export interface StudioDesignPipelineResult {
  plan: string;
  summary: string;
  reasoning: string;
  studioUpdated: boolean;
  targetNodeId: string;
  intent: StudioIntentRoute;
  planStatus: StudioPlanStatus;
}

export interface InferredStudioPlan {
  planStatus: StudioPlanStatus;
  planContent: string;
  prevAiWasClarification: boolean;
}

export interface StudioPlaceholderFinding {
  nodeId: string;
  name: string;
  componentType: string;
  slotPath: string;
  value: string;
}

export const MAX_STUDIO_VERIFY_RETRIES = 2;
export const MAX_BUILDER_TOOL_ROUNDS = 10;

export const READ_ONLY_STUDIO_TOOLS = new Set([
  "inspect_studio_tree",
  "inspect_studio_components",
]);

export const STUDIO_DESIGN_TOOLS: StructuredToolInterface[] = [
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertWebPageSectionTool,
  addWebPageActionTool,
  upsertStateStoreTool,
];

export const AGENT_NODE_META: Record<
  string,
  { label: string; isSubagent: boolean }
> = {
  intentIdentifier: { label: "Understanding request", isSubagent: false },
  chatAgent: { label: "Studio Design Assistant", isSubagent: false },
  clarifyAgent: { label: "Requirements Clarifier", isSubagent: false },
  designPlannerAgent: { label: "Studio Design Planner", isSubagent: false },
  editPlannerAgent: { label: "Edit Planner", isSubagent: false },
  approvePlanAgent: { label: "Locking approved roadmap", isSubagent: false },
  studioBuilderAgent: { label: "Studio UI Builder", isSubagent: true },
  studioLayoutAgent: { label: "Studio Layout Subagent", isSubagent: true },
  studioThemeAgent: { label: "Studio Theme Subagent", isSubagent: true },
  studioBindingsAgent: { label: "Studio Bindings Subagent", isSubagent: true },
  verifyAgent: { label: "Studio Verifier", isSubagent: false },
  summarizeAgent: { label: "Summary", isSubagent: false },
};

export const StudioAgentAnnotation = Annotation.Root({
  intent: Annotation<StudioIntentRoute>({
    reducer: (_, b) => b,
    default: () => "DIRECT_EDIT",
  }),
  planStatus: Annotation<StudioPlanStatus>({
    reducer: (_, b) => b,
    default: () => "none",
  }),
  planContent: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  requirements: Annotation<StudioRequirementsState>({
    reducer: (_, b) => b,
    default: () => ({
      status: "pending",
      functional: [],
      nonFunctional: [],
      assumptions: [],
    }),
  }),
  directEditPlan: Annotation<DirectEditPlanStep[]>({
    reducer: (_, b) => b,
    default: () => [],
  }),
  editPlanValid: Annotation<boolean>({
    reducer: (_, b) => b,
    default: () => true,
  }),
  activeFeature: Annotation<FeatureSlice | null>({
    reducer: (_, b) => b,
    default: () => null,
  }),
  remainingFeatures: Annotation<FeatureSlice[]>({
    reducer: (_, b) => b,
    default: () => [],
  }),
  studioUpdated: Annotation<boolean>({
    reducer: (a, b) => a || b,
    default: () => false,
  }),
  mutatingSuccessCount: Annotation<number>({
    reducer: (a, b) => a + b,
    default: () => 0,
  }),
  trailingFailures: Annotation<string[]>({
    reducer: (_, b) => b,
    default: () => [],
  }),
  verifyRetries: Annotation<number>({
    reducer: (a, b) => a + b,
    default: () => 0,
  }),
  verificationResult: Annotation<{
    passed: boolean;
    canRetry: boolean;
    missingItems: string[];
    auditWarnings: string[];
    summary: string;
  }>({
    reducer: (_, b) => b,
    default: () => ({
      passed: false,
      canRetry: false,
      missingItems: [],
      auditWarnings: [],
      summary: "",
    }),
  }),
  finalSummary: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  toolSummaries: Annotation<string[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  currentTreeSummary: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  builderFeedback: Annotation<string>({
    reducer: (_, b) => b,
    default: () => "",
  }),
  emittedDirectReply: Annotation<boolean>({
    reducer: (_, b) => b,
    default: () => false,
  }),
});

export type StudioAgentState = typeof StudioAgentAnnotation.State;

export const intentSchema = z.object({
  route: z.enum([
    "CHAT",
    "DIRECT_EDIT",
    "DESIGN_ROADMAP",
    "APPROVE_PLAN",
    "REVISE_PLAN",
    "CONTINUE_ROADMAP",
  ]),
  reason: z.string().optional(),
});

export const clarifySchema = z.object({
  needsClarification: z.boolean().optional(),
  questions: z.array(z.string()).optional(),
  functional: z.array(z.string()).optional(),
  nonFunctional: z.array(z.string()).optional(),
  assumptions: z.array(z.string()).optional(),
});

export const editStepSchema = z.object({
  title: z.string().min(1),
  operation: z.enum(["inspect", "create", "update", "delete", "wire", "verify"]),
  target: z.string().optional(),
});

export const editPlanSchema = z.object({
  isValid: z.boolean(),
  validationMessage: z.string().optional(),
  steps: z.array(editStepSchema).max(10).optional(),
});

export const verifySchema = z.object({
  passed: z.boolean().optional(),
  missingItems: z.array(z.string()).optional(),
  summary: z.string().optional(),
});
