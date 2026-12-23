import {
  AIMessage,
  BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { Annotation, StateGraph } from "@langchain/langgraph";
import { logger } from "@workspace/logger";
import type { StudioFrameNode, StudioNode } from "@workspace/canvas";
import type {
  AgentTraceStatus,
  DirectEditPlanStep,
} from "@workspace/types";
import { z } from "zod";
import {
  createTieredModels,
  resolveLlmConfig,
  type LlmRuntimeOverride,
  type SupportedChatModel,
} from "../llmFactory";
import {
  extractChunkReasoningAndText,
  extractVisibleTextFromMessage,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../reasoningStream";
import {
  getMessageToolCalls,
  invokeStructuredOutputLLM,
  invokeTextOnlyLLM,
  invokeWithToolsRecovery,
} from "../agent/utils";
import {
  ensureFeatureRoadmapInPlan,
  getActiveFeatureProgress,
  markFeatureCompletedInPlan,
  type FeatureSlice,
} from "../agent/featureSlices";
import { isGenericContinuationText } from "../agent/proposalConfirmation";
import {
  addWebPageActionTool,
  inspectStudioTreeTool,
  mutateStudioNodeTool,
  upsertStateStoreTool,
  upsertStudioThemeAndComponentsTool,
  upsertStudioTreeTool,
  upsertWebPageSectionTool,
} from "../tools";
import {
  fetchProjectStudioState,
  isLayoutWebPageNode,
  resolveStudioRootForNode,
  summarizeStudioTree,
} from "../tools/gateway-and-auth/web-page/studioHelpers";
import {
  fetchCanvasElements,
  formatToolErrorSummary,
  getConvexClient,
} from "../utils";
import { snapshotToCanvasRecords } from "../tools/shared";
import { formatStudioComponentCatalog } from "./componentRegistry";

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
  mentionedComponents?: Array<{
    nodeId: string;
    name: string;
    kind: "frame" | "component" | "children-slot";
    typeLabel?: string;
    pathLabel?: string;
  }>;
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

export const MAX_STUDIO_VERIFY_RETRIES = 2;
const MAX_BUILDER_TOOL_ROUNDS = 10;

const READ_ONLY_STUDIO_TOOLS = new Set([
  "inspect_studio_tree",
  "inspect_studio_components",
]);

const STUDIO_DESIGN_TOOLS: StructuredToolInterface[] = [
  inspectStudioTreeTool,
  upsertStudioTreeTool,
  mutateStudioNodeTool,
  upsertStudioThemeAndComponentsTool,
  upsertWebPageSectionTool,
  addWebPageActionTool,
  upsertStateStoreTool,
];

const AGENT_NODE_META: Record<string, { label: string; isSubagent: boolean }> = {
  intentIdentifier: { label: "Understanding request", isSubagent: false },
  chatAgent: { label: "Studio Design Assistant", isSubagent: false },
  clarifyAgent: { label: "Requirements Clarifier", isSubagent: false },
  designPlannerAgent: { label: "Studio Design Planner", isSubagent: false },
  editPlannerAgent: { label: "Edit Planner", isSubagent: false },
  approvePlanAgent: { label: "Locking approved roadmap", isSubagent: false },
  studioBuilderAgent: { label: "Studio UI Builder", isSubagent: true },
  verifyAgent: { label: "Studio Verifier", isSubagent: false },
  summarizeAgent: { label: "Summary", isSubagent: false },
};

const StudioAgentAnnotation = Annotation.Root({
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

export interface InferredStudioPlan {
  planStatus: StudioPlanStatus;
  planContent: string;
  prevAiWasClarification: boolean;
}

const MINI_DESIGN_CARD_MARKER_RE = /<!--\s*MINI_DESIGN_CARD\s*-->/i;
const STUDIO_ROADMAP_APPROVED_MARKER_RE = /<!--\s*STUDIO_ROADMAP_APPROVED\s*-->/i;
const ROADMAP_REPLY_APPROVE_RE =
  /Reply\s+\*{0,2}approve\*{0,2}\s+to\s+implement\s+this\s+design/i;
const UNCHECKED_FEATURE_LINE_RE = /^\s*[-*]\s*\[\s\]\s+/m;
const CHECKED_FEATURE_LINE_RE = /^\s*[-*]\s*\[[xX]\]\s+/m;

function stripStudioMarkers(text: string): string {
  return text
    .replace(/<!--\s*(?:MINI_DESIGN_CARD|STUDIO_ROADMAP_APPROVED|AGENT_TRACE:[\s\S]*?|PLAN_STEPS:[\s\S]*?)\s*-->/g, "")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*\*?(?:🔧\s*Tool used:|⏳\s*Tool running:|❌\s*Tool failed:)/i.test(
          line,
        ),
    )
    .join("\n")
    .trim();
}

/**
 * Infers any active proposed design card, approved roadmap, or pending
 * clarification question directly from prior conversation history so no
 * Convex schema migration is needed.
 */
export function inferStudioPlanFromHistory(
  history?: ReadonlyArray<{ role: string; content: string; plan?: string }>,
): InferredStudioPlan {
  if (!history || history.length === 0) {
    return {
      planStatus: "none",
      planContent: "",
      prevAiWasClarification: false,
    };
  }

  let prevAiWasClarification = false;
  let checkedLatestAi = false;

  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    if (!msg) continue;
    const role = msg.role.toLowerCase();
    if (role !== "assistant" && role !== "ai") continue;

    const raw = msg.content || "";
    const planField = (msg.plan || "").trim();
    const cleaned = stripStudioMarkers(raw);

    if (!checkedLatestAi) {
      checkedLatestAi = true;
      if (
        cleaned &&
        !MINI_DESIGN_CARD_MARKER_RE.test(raw) &&
        !STUDIO_ROADMAP_APPROVED_MARKER_RE.test(raw) &&
        (/Before drafting the Studio design/i.test(cleaned) ||
          (cleaned.includes("?") &&
            !/Reply\s+\*{0,2}approve\*{0,2}/i.test(cleaned) &&
            /\b(?:clarify|which|would you prefer|should (?:it|we|this)|do you want)\b/i.test(
              cleaned,
            )))
      ) {
        prevAiWasClarification = true;
      }
    }

    if (
      STUDIO_ROADMAP_APPROVED_MARKER_RE.test(raw) ||
      (planField && CHECKED_FEATURE_LINE_RE.test(planField))
    ) {
      const candidatePlan = planField || cleaned;
      const hasUnchecked = UNCHECKED_FEATURE_LINE_RE.test(candidatePlan);
      return {
        planStatus: hasUnchecked ? "approved" : "completed",
        planContent: candidatePlan,
        prevAiWasClarification,
      };
    }

    if (
      MINI_DESIGN_CARD_MARKER_RE.test(raw) ||
      ROADMAP_REPLY_APPROVE_RE.test(cleaned)
    ) {
      return {
        planStatus: "proposed",
        planContent: cleaned,
        prevAiWasClarification,
      };
    }
  }

  return {
    planStatus: "none",
    planContent: "",
    prevAiWasClarification,
  };
}

function containsChildrenSlot(node: StudioNode): boolean {
  if (node.nodeType === "children-slot") return true;
  if (node.nodeType === "frame") {
    return node.children.some((c) => containsChildrenSlot(c));
  }
  if (node.nodeType === "component" && node.slots) {
    return Object.values(node.slots).some((s) => containsChildrenSlot(s));
  }
  return false;
}

/**
 * Deterministic structural checks for a Studio v2 tree after edits.
 */
export function auditStudioTreeInvariants(
  root: StudioFrameNode | null | undefined,
  isLayout: boolean,
): string[] {
  const warnings: string[] = [];
  if (!root) {
    warnings.push("Studio root frame is missing or could not be loaded.");
    return warnings;
  }
  if (root.nodeType !== "frame") {
    warnings.push("Studio root node must be a frame.");
  }
  if (isLayout && !containsChildrenSlot(root)) {
    warnings.push(
      "Layout node is missing a required `children-slot` node. Restore a `nodeType: 'children-slot'` child.",
    );
  }
  return warnings;
}

function truncatePreview(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    if (depth >= 4) return `[Array(${value.length})]`;
    const out = value.slice(0, 12).map((item) => truncatePreview(item, depth + 1));
    if (value.length > 12) out.push(`… (+${value.length - 12} more)`);
    return out;
  }
  if (typeof value === "object") {
    if (depth >= 4) return "{…}";
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries.slice(0, 24)) {
      if (v === undefined) continue;
      out[k] = truncatePreview(v, depth + 1);
    }
    if (entries.length > 24) out.__truncatedKeys = entries.length - 24;
    return out;
  }
  return String(value);
}

function sanitizeArgsPreview(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  return truncatePreview(raw) as Record<string, unknown>;
}

/**
 * Formats a concise human-readable summary for a Studio tool call.
 */
export function formatStudioToolSummary(
  toolName: string,
  args?: Record<string, unknown>,
): string {
  const a = args ?? {};
  switch (toolName) {
    case "inspect_studio_tree":
      return "Inspecting Studio v2 tree";
    case "inspect_studio_components":
      return "Inspecting Studio component catalog";
    case "mutate_studio_node": {
      const op = typeof a.operation === "string" ? a.operation : "update";
      const target =
        typeof a.targetNodeId === "string"
          ? a.targetNodeId
          : typeof a.parentFrameId === "string"
            ? a.parentFrameId
            : "node";
      return `${op.charAt(0).toUpperCase() + op.slice(1)} ${target}`;
    }
    case "upsert_studio_tree":
      return "Updating Studio layout tree";
    case "upsert_studio_theme_and_components":
      return "Updating theme tokens & custom components";
    case "upsert_web_page_section":
      return `Upserting section "${String(a.sectionName || a.name || "section")}"`;
    case "add_web_page_action":
      return `Adding action "${String(a.actionName || a.name || "action")}"`;
    case "upsert_state_store":
      return `Updating state store "${String(a.storeName || a.name || "store")}"`;
    default:
      return toolName.replace(/_/g, " ");
  }
}

function formatHistory(
  history?: Array<{ role: string; content: string; plan?: string }>,
): string {
  if (!history || history.length === 0) return "";
  return history
    .slice(-10)
    .map((m) => `- **${m.role.toUpperCase()}**: ${stripStudioMarkers(m.content).slice(0, 1200)}`)
    .filter((line) => line.length > 10)
    .join("\n");
}

function formatMentionedComponents(
  mentioned?: StudioDesignPipelineInput["mentionedComponents"],
): string {
  if (!mentioned || mentioned.length === 0) return "";
  const lines = mentioned.map((m) => {
    const kindInfo = m.typeLabel ? `${m.kind}:${m.typeLabel}` : m.kind;
    const pathInfo = m.pathLabel ? ` (path: ${m.pathLabel})` : "";
    return `- [${kindInfo}] "${m.name}" -> targetNodeId: \`${m.nodeId}\`${pathInfo}`;
  });
  return `### Explicitly @Mentioned Target Components\nFocus edits on these exact Studio node IDs unless the user says otherwise:\n${lines.join("\n")}\n`;
}

function buildStudioSystemPrompt(params: {
  pageId: string;
  pageName: string;
  pageRoute: string;
  isLayout: boolean;
  viewport?: string;
  studioSummaryJson: string;
  themeJson: string;
  sectionsSummaryJson: string;
  catalog: string;
  historyText: string;
  mentionedText: string;
}): string {
  const {
    pageId,
    pageName,
    pageRoute,
    isLayout,
    viewport,
    studioSummaryJson,
    themeJson,
    sectionsSummaryJson,
    catalog,
    historyText,
    mentionedText,
  } = params;

  return `You are a Principal Product Designer & Frontend Studio Architect editing a live **Webpage Studio v2** visual tree.

### Target Node
- Page/Layout ID: \`${pageId}\`
- Name: "${pageName}"
- Route: "${pageRoute}"
- Kind: ${isLayout ? "Next.js Zone Layout (MUST preserve at least one \`nodeType: 'children-slot'\` node!)" : "Next.js Page"}
- Active Viewport Focus: ${viewport || "desktop"}

### Current Studio v2 Tree
\`\`\`json
${studioSummaryJson}
\`\`\`

### Current WebApp Theme Tokens
\`\`\`json
${themeJson}
\`\`\`

### Available Page Sections, Actions & State Catalog
\`\`\`json
${sectionsSummaryJson}
\`\`\`

${mentionedText}${historyText ? `### Recent Conversation\n${historyText}\n` : ""}
${catalog}

### Operating Rules
1. Use real tool calls to mutate the Studio tree — never claim an edit without calling a Studio tool and verifying \`"ok": true\` in the tool result.
2. For small, localized edits (changing text, styling, spacing, frame direction 'stack-v'/'stack-h'/'grid', responsive tablet/mobile overrides, adding/reordering/moving/wrapping/deleting a node), prefer \`mutate_studio_node\` with \`targetNodeId\` set to the node's exact \`id\` from the Studio tree and \`patch.frameLayout\` / \`patch.layout\` / \`patch.responsive\`.
   - To reorder sibling items inside a frame or component slot (e.g. moving one field to the top and a button to the bottom, or swapping two siblings), use \`mutate_studio_node\` with \`operation: "reorder"\`, \`parentFrameId\`, optional \`slotKey\`, and \`orderedChildIds\` listing the child IDs in the exact desired final order (do NOT rebuild the entire form just to reorder).
   - To move a single item to another container/slot, use \`operation: "move"\` with \`parentFrameId\`, optional \`slotKey\`, and \`index\` (0-based insertion index before removal; omit \`index\` to append at the end).
   - When changing a frame's stack direction (e.g., horizontal to vertical), update \`patch.frameLayout.display\` (desktop base) and also clear or update any conflicting \`patch.responsive.tablet.display\` / \`patch.responsive.mobile.display\` overrides if present.
3. For full page/section layout builds or redesigns, use \`upsert_studio_tree\` with clean \`stack-v\` / \`stack-h\` / \`grid\` frames, semantic spacing (\`gap\`, \`padding\`), and \`fill\`/\`hug\` sizing.
4. For theme palette, typography, border radius, or dark-mode changes, use \`upsert_studio_theme_and_components\`.
5. If the user asks for new interactive behavior (new button action, API call, or new state variable), create/update the action or state via \`upsert_web_page_section\` / \`add_web_page_action\` / \`upsert_state_store\` FIRST, then bind \`actionName\`/\`actionId\`/\`valueStateName\`/\`bindings\`/\`eventBindings\` on the Studio component.
6. Preserve \`children-slot\` on layout nodes and keep \`sidebar\` positions consistent with \`sidebarSide\`.
7. Complete ALL requested changes and checklist steps before finishing.`;
}

const intentSchema = z.object({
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

const clarifySchema = z.object({
  needsClarification: z.boolean().optional(),
  questions: z.array(z.string()).optional(),
  functional: z.array(z.string()).optional(),
  nonFunctional: z.array(z.string()).optional(),
  assumptions: z.array(z.string()).optional(),
});

const editStepSchema = z.object({
  title: z.string().min(1),
  operation: z.enum(["inspect", "create", "update", "delete", "wire", "verify"]),
  target: z.string().optional(),
});

const editPlanSchema = z.object({
  isValid: z.boolean(),
  validationMessage: z.string().optional(),
  steps: z.array(editStepSchema).max(10).optional(),
});

const verifySchema = z.object({
  passed: z.boolean().optional(),
  missingItems: z.array(z.string()).optional(),
  summary: z.string().optional(),
});

const UNSUPPORTED_STUDIO_STACK_QUESTION_RE =
  /\b(?:tech(?:nology)?\s*stack|which\s+(?:framework|library|database|db|css\s+framework|ui\s+library)|react\s+vs|tailwind\s+vs|bootstrap|material\s*ui|chakra|next\.?js\s+vs|vue|angular|svelte)\b/i;

function filterUnsupportedStudioQuestions(questions: readonly string[]): string[] {
  return questions
    .map((q) => q.trim())
    .filter((q) => Boolean(q) && !UNSUPPORTED_STUDIO_STACK_QUESTION_RE.test(q));
}

function buildPlanStepsDirective(steps: readonly DirectEditPlanStep[]): string {
  if (steps.length === 0) return "";
  return steps
    .map((s) => {
      const target = s.target ? ` [target: ${s.target}]` : "";
      return `${s.order}. [${s.status.toUpperCase()}] (${s.operation}) ${s.title}${target}`;
    })
    .join("\n");
}

function markNextPlanStep(
  steps: readonly DirectEditPlanStep[],
  status: "done" | "failed",
): DirectEditPlanStep[] {
  let advanced = false;
  const next = steps.map((s) => {
    if (!advanced && s.status === "in_progress") {
      advanced = true;
      return { ...s, status };
    }
    return s;
  });
  if (status === "done") {
    const nextPendingIdx = next.findIndex((s) => s.status === "pending");
    if (nextPendingIdx >= 0) {
      next[nextPendingIdx] = {
        ...next[nextPendingIdx]!,
        status: "in_progress",
      };
    }
  }
  return next;
}

function finalizePlanSteps(
  steps: readonly DirectEditPlanStep[],
  passed: boolean,
): DirectEditPlanStep[] {
  return steps.map((s) => {
    if (s.status === "done" || s.status === "skipped") return s;
    if (passed) return { ...s, status: "done" };
    return s.status === "in_progress" ? { ...s, status: "failed" } : s;
  });
}

function isToolResultError(resultStr: string): { isError: boolean; error?: string } {
  let parsedOk: unknown;
  try {
    const parsed = JSON.parse(resultStr) as { ok?: unknown };
    parsedOk = parsed?.ok;
  } catch {
    // Non-JSON result
  }
  const isError =
    parsedOk === false ||
    resultStr.startsWith("Error:") ||
    resultStr.startsWith("Failed") ||
    /"ok"\s*:\s*false/.test(resultStr);
  if (!isError) return { isError: false };
  return {
    isError: true,
    error:
      formatToolErrorSummary(resultStr, {
        stripErrorPrefix: true,
        maxLength: 360,
      }) || "Tool execution failed",
  };
}

export async function runStudioDesignPipeline(
  input: StudioDesignPipelineInput,
): Promise<StudioDesignPipelineResult> {
  const {
    projectId,
    nodeId,
    pageName,
    pageRoute,
    prompt,
    convexUrl,
    token,
    viewport,
    chatHistory,
    mentionedComponents,
    llmOverride,
    signal,
    onStatus,
    onPlan,
    onText,
    onReasoning,
    onPlanSteps,
    onAgentEvent,
    onToolCall,
    onToolResult,
  } = input;

  const resolvedLlm = resolveLlmConfig(process.env, llmOverride);
  const models = createTieredModels(llmOverride);
  const allowReasoning = Boolean(resolvedLlm.thinkingEnabled);

  let accumulatedReasoning = "";
  let streamedVisibleText = "";
  let agentStepSeq = 0;

  const emitReasoning = (chunk: string, node?: string) => {
    if (!chunk || !allowReasoning || node === "intentIdentifier") return;
    accumulatedReasoning += chunk;
    onReasoning?.(chunk, node);
  };

  const emitText = (chunk: string) => {
    if (!chunk) return;
    streamedVisibleText += chunk;
    onText?.(chunk);
  };

  const withAgentStep = async <T>(
    agent: string,
    fn: (stepId: string) => Promise<{
      result: T;
      summary?: string;
      status?: AgentTraceStatus;
    }>,
    detail?: string,
  ): Promise<T> => {
    const meta = AGENT_NODE_META[agent] ?? { label: agent, isSubagent: false };
    const stepId = `studio_${++agentStepSeq}_${agent}`;
    const startedAt = Date.now();
    onStatus?.(`${meta.label}...`);
    onAgentEvent?.({
      phase: "start",
      id: stepId,
      agent,
      label: meta.label,
      isSubagent: meta.isSubagent,
      status: "running",
      ...(detail ? { detail: detail.slice(0, 180) } : {}),
      startedAt,
    });
    try {
      const { result, summary, status } = await fn(stepId);
      onAgentEvent?.({
        phase: "end",
        id: stepId,
        agent,
        label: meta.label,
        isSubagent: meta.isSubagent,
        status: status ?? "done",
        ...(summary ? { summary } : {}),
        startedAt,
        finishedAt: Date.now(),
      });
      return result;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      onAgentEvent?.({
        phase: "end",
        id: stepId,
        agent,
        label: meta.label,
        isSubagent: meta.isSubagent,
        status: "error",
        summary: errMsg.slice(0, 140),
        startedAt,
        finishedAt: Date.now(),
      });
      throw err;
    }
  };

  /**
   * Streams text and reasoning from a chat model, falling back cleanly to a
   * non-streaming invoke if streaming is unavailable on the provider.
   */
  const streamModelOutput = async (
    model: SupportedChatModel,
    messages: BaseMessage[],
    nodeName: string,
    opts?: { forwardText?: boolean },
  ): Promise<string> => {
    const forwardText = opts?.forwardText ?? false;
    const splitter = new ThinkTagStreamSplitter();
    let fullText = "";

    const handleChunkText = (raw: string, explicitReasoning: string) => {
      const split = raw ? splitter.push(raw) : { reasoning: "", text: "" };
      const reasoningPart = explicitReasoning + split.reasoning;
      if (reasoningPart) {
        emitReasoning(reasoningPart, nodeName);
      }
      if (split.text) {
        fullText += split.text;
        if (forwardText) {
          emitText(split.text);
        }
      }
    };

    try {
      const stream = await model.stream(messages, { signal });
      for await (const chunk of stream) {
        if (signal?.aborted) break;
        const { reasoning, rawText } = extractChunkReasoningAndText(chunk);
        handleChunkText(rawText, reasoning);
      }
      const leftover = splitter.flush();
      if (leftover.reasoning) {
        emitReasoning(leftover.reasoning, nodeName);
      }
      if (leftover.text) {
        fullText += leftover.text;
        if (forwardText) {
          emitText(leftover.text);
        }
      }
      if (fullText.trim()) {
        return stripInlineThinkTags(fullText).trim();
      }
    } catch (streamErr) {
      if (signal?.aborted) throw streamErr;
      logger.warn(
        `[studioDesignAgent] Streaming failed in ${nodeName}, falling back to non-streaming invoke:`,
        streamErr instanceof Error ? streamErr.message : String(streamErr),
      );
    }

    const fallbackMsg = await invokeTextOnlyLLM(model, messages, { signal });
    const extracted = extractChunkReasoningAndText(fallbackMsg);
    if (extracted.reasoning) {
      emitReasoning(extracted.reasoning, nodeName);
    }
    const visible = extractVisibleTextFromMessage(fallbackMsg);
    if (visible && forwardText && !fullText.trim()) {
      emitText(visible);
    }
    return visible.trim();
  };

  onStatus?.("Inspecting current Studio v2 tree & design tokens...");

  const convex = getConvexClient({ convexUrl, token });
  const snapshot = await fetchCanvasElements(convex, projectId);
  const { nodes, edges } = snapshotToCanvasRecords(snapshot);
  const targetPage = nodes.find((n) => n.id === nodeId && n.type === "webPage");
  if (!targetPage) {
    throw new Error(`WebPage node "${nodeId}" not found on canvas.`);
  }
  const isLayout = isLayoutWebPageNode(targetPage);

  const fetchLiveStudioContext = async () => {
    const { studioDocsMap } = await fetchProjectStudioState(convex, projectId);
    const { root } = resolveStudioRootForNode(targetPage, studioDocsMap);

    const webAppEdge = edges.find(
      (e) =>
        (e.target === targetPage.id &&
          nodes.find((n) => n.id === e.source)?.type === "webApp") ||
        (e.source === targetPage.id &&
          nodes.find((n) => n.id === e.target)?.type === "webApp"),
    );
    const webAppNode = webAppEdge
      ? nodes.find(
          (n) =>
            n.type === "webApp" &&
            (n.id === webAppEdge.source || n.id === webAppEdge.target),
        )
      : nodes.find((n) => n.type === "webApp");

    const themeTokens =
      (webAppNode ? studioDocsMap[webAppNode.id]?.themeTokens : undefined) ??
      webAppNode?.data?.themeTokens ??
      {};

    const sections = Array.isArray(targetPage.data?.sections)
      ? targetPage.data.sections
      : [];
    const sectionsSummary = sections.map((sec: Record<string, unknown>) => ({
      id: sec.id,
      name: sec.name,
      actions: Array.isArray(sec.actions)
        ? sec.actions.map((a: Record<string, unknown>) => ({
            id: a.id,
            name: a.name,
            event: a.event,
          }))
        : [],
      stateObjects: Array.isArray(sec.stateObjects)
        ? sec.stateObjects.map((s: Record<string, unknown>) => ({
            id: s.id,
            name: s.name,
            type: s.type,
            storeName: s.storeName,
          }))
        : [],
    }));

    return {
      root,
      studioSummaryJson: JSON.stringify(summarizeStudioTree(root, 6), null, 2).slice(
        0,
        12000,
      ),
      themeJson: JSON.stringify(themeTokens, null, 2).slice(0, 3000),
      sectionsSummaryJson: JSON.stringify(sectionsSummary, null, 2).slice(0, 4000),
    };
  };

  const initialStudio = await fetchLiveStudioContext();
  const catalog = formatStudioComponentCatalog();
  const historyText = formatHistory(chatHistory);
  const mentionedText = formatMentionedComponents(mentionedComponents);
  const inferred = inferStudioPlanFromHistory(chatHistory);

  const makeSystemPrompt = (treeJson: string, themeJson: string, sectionsJson: string) =>
    buildStudioSystemPrompt({
      pageId: targetPage.id,
      pageName,
      pageRoute,
      isLayout,
      viewport,
      studioSummaryJson: treeJson,
      themeJson,
      sectionsSummaryJson: sectionsJson,
      catalog,
      historyText,
      mentionedText,
    });

  const baseSystemPrompt = makeSystemPrompt(
    initialStudio.studioSummaryJson,
    initialStudio.themeJson,
    initialStudio.sectionsSummaryJson,
  );

  const toolMap = new Map<string, StructuredToolInterface>(
    STUDIO_DESIGN_TOOLS.map((t) => [t.name, t]),
  );
  const toolConfig = {
    signal,
    configurable: {
      state: {
        projectId,
        nodeId: targetPage.id,
        convexUrl,
        token: token || "",
      },
    },
  };

  // --- Graph Nodes ---

  const intentIdentifierNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep<Partial<typeof StudioAgentAnnotation.State>>("intentIdentifier", async () => {
      const hasApproveWords =
        /^(?:please\s+)?(?:approve|approved|go ahead|looks good|sounds good|build it|let'?s do it|proceed|yes(?:,?\s*build)?)[!.\s]*$/i.test(
          prompt.trim(),
        );
      if (state.planStatus === "proposed" && hasApproveWords) {
        return {
          result: { intent: "APPROVE_PLAN" as const },
          summary: "Approved design — building roadmap",
        };
      }
      if (
        state.planStatus === "approved" &&
        isGenericContinuationText(prompt)
      ) {
        return {
          result: { intent: "CONTINUE_ROADMAP" as const },
          summary: "Continuing next roadmap slice",
        };
      }
      if (inferred.prevAiWasClarification) {
        return {
          result: {
            intent: "DESIGN_ROADMAP" as const,
            requirements: {
              ...state.requirements,
              status: "confirmed" as const,
            },
          },
          summary: "Received clarification — planning design",
        };
      }

      const routerPrompt = new SystemMessage(
        `Classify the user's latest request for the Webpage Studio v2 Design Agent.

Current State:
- planStatus: "${state.planStatus}"
- prevAiWasClarification: ${inferred.prevAiWasClarification}
- mentionedComponents: ${mentionedComponents?.map((m) => m.name).join(", ") || "none"}
- pageName: "${pageName}" (${pageRoute})

Routes:
- "CHAT": Pure question, explanation, or inspection request WITHOUT asking to edit or build anything.
- "DIRECT_EDIT": Clear, concrete, focused Studio edit (1-3 localized operations — e.g. swap/reorder/move @mentioned items, change text/label/variant/gap/padding/color/direction, add or remove a single button/field/card, tweak responsive layout). Prefer DIRECT_EDIT whenever the user gives a clear targeted command!
- "DESIGN_ROADMAP": Broad, multi-section, full-page build/redesign, new complex feature/flow, OR vague/ambiguous request ("make this page look awesome", "build a complete signup experience with social auth and onboarding", "redesign the dashboard") where asking clarifying questions and/or proposing a Design + Roadmap card first is helpful.
- "APPROVE_PLAN": (Only when planStatus === "proposed") User approves/confirms implementing the proposed design card.
- "REVISE_PLAN": (Only when planStatus === "proposed") User asks to modify the proposed design card before building.
- "CONTINUE_ROADMAP": (Only when planStatus === "approved") User asks to continue/build the next roadmap slice.

Return ONLY valid JSON: { "route": "...", "reason": "short phrase" }`,
      );

      const { parsed } = await invokeStructuredOutputLLM(
        models.router,
        intentSchema,
        [
          routerPrompt,
          new HumanMessage(
            `${historyText ? `Recent History:\n${historyText}\n\n` : ""}Latest Request: ${prompt}`,
          ),
        ],
        { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
        { name: "studio_intent_route" },
      );

      let route: StudioIntentRoute = parsed?.route ?? "DIRECT_EDIT";
      if (route === "APPROVE_PLAN" && state.planStatus !== "proposed") {
        route = "DIRECT_EDIT";
      }
      if (route === "REVISE_PLAN" && state.planStatus !== "proposed") {
        route = "DESIGN_ROADMAP";
      }
      if (route === "CONTINUE_ROADMAP" && state.planStatus !== "approved") {
        route = "DIRECT_EDIT";
      }

      const summaryMap: Record<StudioIntentRoute, string> = {
        CHAT: "Answering Studio question",
        DIRECT_EDIT: "Targeted Studio edit",
        DESIGN_ROADMAP: "Planning design & roadmap",
        APPROVE_PLAN: "Approved design — starting build",
        REVISE_PLAN: "Revising proposed design",
        CONTINUE_ROADMAP: "Continuing roadmap slice",
      };

      return {
        result: { intent: route },
        summary: summaryMap[route],
      };
    });
  };

  const chatAgentNode = async () => {
    return await withAgentStep("chatAgent", async (stepId) => {
      const messages: BaseMessage[] = [
        new SystemMessage(
          `${baseSystemPrompt}\n\nAnswer the user's question concisely and accurately using the live Studio tree, theme, and sections above. You may call \`inspect_studio_tree\` if you need deeper details, otherwise reply directly without modifying anything.`,
        ),
        new HumanMessage(prompt),
      ];

      let reply = "";
      for (let round = 0; round < 3; round++) {
        if (signal?.aborted) break;
        const aiMsg = await invokeWithToolsRecovery(
          models.chat,
          [inspectStudioTreeTool],
          messages,
          toolConfig,
        );
        const extracted = extractChunkReasoningAndText(aiMsg);
        if (extracted.reasoning) emitReasoning(extracted.reasoning, "chatAgent");
        messages.push(aiMsg);
        const toolCalls = getMessageToolCalls(aiMsg);
        if (toolCalls.length === 0) {
          reply = extractVisibleTextFromMessage(aiMsg);
          break;
        }
        for (const tc of toolCalls) {
          const callId = tc.id || `${tc.name}-${round}`;
          const argsPreview = sanitizeArgsPreview(tc.args);
          const msgSummary = formatStudioToolSummary(tc.name, argsPreview);
          onToolCall?.({
            id: callId,
            name: tc.name,
            message: msgSummary,
            agentStepId: stepId,
            agent: "chatAgent",
            args: argsPreview,
          });
          try {
            const rawRes = await inspectStudioTreeTool.invoke(tc.args, toolConfig);
            const resStr =
              typeof rawRes === "string" ? rawRes : JSON.stringify(rawRes);
            onToolResult?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              status: "success",
              agentStepId: stepId,
              agent: "chatAgent",
              args: argsPreview,
              output: truncatePreview(resStr),
            });
            messages.push(
              new ToolMessage({
                content: resStr,
                tool_call_id: callId,
                name: tc.name,
              }),
            );
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err);
            onToolResult?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              status: "error",
              agentStepId: stepId,
              agent: "chatAgent",
              error: errMsg,
            });
            messages.push(
              new ToolMessage({
                content: JSON.stringify({ ok: false, error: errMsg }),
                tool_call_id: callId,
                name: tc.name,
              }),
            );
          }
        }
      }

      if (!reply) {
        reply = await streamModelOutput(
          models.chat,
          messages,
          "chatAgent",
          { forwardText: true },
        );
      } else {
        emitText(reply);
      }

      return {
        result: {
          finalSummary: reply || "I checked the Studio tree — let me know what you'd like to change.",
          emittedDirectReply: true,
        },
        summary: "Answered question",
      };
    });
  };

  const clarifyAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep<Partial<typeof StudioAgentAnnotation.State>>("clarifyAgent", async () => {
      const hasDefaultsOrConfirm =
        /\b(use defaults|use sensible defaults|you decide|default setup|just build|skip questions|confirm|proceed|go ahead)\b/i.test(
          prompt,
        );
      if (hasDefaultsOrConfirm || inferred.prevAiWasClarification || state.requirements.status === "confirmed") {
        return {
          result: {
            requirements: {
              ...state.requirements,
              status: "confirmed" as const,
              functional:
                state.requirements.functional.length > 0
                  ? state.requirements.functional
                  : [prompt],
            },
          },
          summary: "Confirmed requirements",
        };
      }

      const clarifyPrompt = new SystemMessage(
        `You are the Requirements Clarifier for Webpage Studio v2.
Inspect the user's request, recent chat history, and the live Studio v2 tree.

Decide whether key design/layout/content/UX details are missing before drafting a Studio Design & Roadmap:
- Visual hierarchy & layout sections (e.g., split screen vs centered card, sidebar vs topbar, hero sections)
- Required interactive elements, form fields, CTAs, or states
- Theme/mood preference (minimalist, dark/light, accent tone) ONLY if unspecified and relevant
- Target bindings/actions if user implies interactivity

Rules:
- NEVER ask about tech stack (Next.js, React, Tailwind, Shadcn, Studio v2 are fixed).
- If the request is already specific enough (or user asks to just build / use defaults), set \`needsClarification: false\`.
- Only ask 2-4 crisp, numbered questions when genuinely needed.
- Return ONLY valid JSON:
{
  "needsClarification": boolean,
  "questions": string[],
  "functional": string[],
  "nonFunctional": string[],
  "assumptions": string[]
}

Current Studio v2 Tree:
\`\`\`json
${initialStudio.studioSummaryJson.slice(0, 6000)}
\`\`\`
${historyText ? `\nRecent History:\n${historyText}` : ""}`,
      );

      const { parsed } = await invokeStructuredOutputLLM(
        models.router,
        clarifySchema,
        [clarifyPrompt, new HumanMessage(prompt)],
        { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
        { name: "studio_clarify" },
      );

      const questions = filterUnsupportedStudioQuestions(parsed?.questions ?? []);
      const shouldAsk = Boolean(parsed?.needsClarification) && questions.length > 0;
      const reqState: StudioRequirementsState = {
        status: shouldAsk ? "pending" : "confirmed",
        functional: parsed?.functional?.length ? parsed.functional : [prompt],
        nonFunctional: parsed?.nonFunctional ?? [],
        assumptions: parsed?.assumptions ?? [],
      };

      if (shouldAsk) {
        const qLines = questions
          .slice(0, 4)
          .map((q, idx) => `${idx + 1}. ${q.replace(/^\d+[.)]\s*/, "").trim()}`)
          .join("\n");
        const msgText = `Before drafting the Studio design & roadmap, please clarify these details (or reply **"use defaults"**):\n\n${qLines}`;
        emitText(msgText);
        return {
          result: {
            requirements: reqState,
            finalSummary: msgText,
            emittedDirectReply: true,
          },
          summary: `Asked ${Math.min(questions.length, 4)} clarifying questions`,
        };
      }

      return {
        result: { requirements: reqState },
        summary: "Confirmed requirements",
      };
    });
  };

  const designPlannerAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep("designPlannerAgent", async () => {
      const isRevision =
        state.planStatus === "proposed" && state.planContent.trim().length > 0;
      const designSystemPrompt = new SystemMessage(
        `${baseSystemPrompt}

You are proposing a concise, actionable **Studio Design & Feature Roadmap** BEFORE editing the live Studio tree.
${isRevision ? `The user requested revisions to the previous Design:\n${state.planContent}\n\nUpdate the Design to address their feedback.` : ""}

Confirmed Requirements:
- Functional: ${state.requirements.functional.join("; ") || prompt}
- Non-Functional: ${state.requirements.nonFunctional.join("; ") || "Responsive, accessible, clean visual hierarchy"}
- Assumptions: ${state.requirements.assumptions.join("; ") || "Using Webpage Studio v2 with existing theme tokens"}

Structure your Markdown response cleanly as:

### Design: <Short Title>

#### 1. Layout & Component Architecture
- Describe the frame hierarchy (\`stack-v\` / \`stack-h\` / \`grid\`), key Shadcn/Studio components, sizing (\`fill\`/\`hug\`), and responsive behavior (Desktop/Tablet/Mobile).
- Include a compact valid Mermaid \`flowchart TD\` inside a fenced \`\`\`mermaid block showing the main frame/component structure.

#### 2. Planned Studio Changes
- Theme tokens, typography, spacing, and exact frames/components to add, update, or reorder (referencing existing IDs where relevant).
- Any actions/state bindings needed via \`upsert_web_page_section\` / \`add_web_page_action\` / \`upsert_state_store\`.

#### 3. Verification Criteria
- Concrete checks to verify on the live Studio tree after building.

#### 4. Feature Implementation Roadmap
List ordered vertical slices (1 coherent UI slice at a time, e.g. layout shell -> core form/content -> states/actions/responsive polish):
- [ ] **Feature 1: <Short Slice Name>** — <what this slice builds & binds>
- [ ] **Feature 2: <Short Slice Name>** — <only include additional slices if needed>

End with a blank line followed by:
"Reply **approve** to implement this design (1 slice at a time), or tell me what to adjust."`,
      );

      const content = await streamModelOutput(
        models.planner,
        [designSystemPrompt, new HumanMessage(prompt)],
        "designPlannerAgent",
        { forwardText: true },
      );

      if (!content) {
        throw new Error(
          "Studio Design Planner returned an empty response. Please retry or check your model configuration.",
        );
      }

      onPlan?.(content);

      return {
        result: {
          planContent: content,
          planStatus: "proposed" as const,
          finalSummary: `<!-- MINI_DESIGN_CARD -->\n${content}`,
          emittedDirectReply: true,
        },
        summary: isRevision ? "Revised Studio design" : "Drafted Studio design & roadmap",
      };
    });
  };

  const approvePlanAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep("approvePlanAgent", async () => {
      const withRoadmap = await ensureFeatureRoadmapInPlan({
        planContent: state.planContent || "",
        llm: models.router,
      });
      const progress = getActiveFeatureProgress(withRoadmap, prompt);
      const activeFeature = progress.activeFeature;
      const steps: DirectEditPlanStep[] = activeFeature
        ? [
            {
              id: "step-1",
              order: 1,
              title: `Build ${activeFeature.title}`,
              operation: "update",
              status: "in_progress",
            },
            {
              id: "step-2",
              order: 2,
              title: "Verify Studio tree & invariants",
              operation: "verify",
              status: "pending",
            },
          ]
        : [];
      if (steps.length > 0) {
        onPlanSteps?.(steps);
      }
      onPlan?.(withRoadmap);

      return {
        result: {
          planContent: withRoadmap,
          planStatus: "approved" as const,
          activeFeature,
          remainingFeatures: progress.remainingFeatures,
          directEditPlan: steps,
        },
        summary: activeFeature
          ? `Starting Feature ${activeFeature.order}: ${activeFeature.title}`
          : "Roadmap approved — starting build",
      };
    });
  };

  const editPlannerAgentNode = async () => {
    return await withAgentStep<Partial<typeof StudioAgentAnnotation.State>>("editPlannerAgent", async () => {
      const plannerPrompt = new SystemMessage(
        `You are a Direct Studio Edit Validator & Planner for Webpage Studio v2.
Inspect the user's request against the current Studio v2 tree and @mentioned components.

1. VALIDATION:
- If the requested target node/component exists in the Studio tree (or @mentioned components), OR the user wants to create something new, set "isValid": true.
- Only if a referenced existing target is completely missing or genuinely ambiguous, set "isValid": false with a concise "validationMessage".

2. ORDERED EXECUTION STEPS (when isValid is true):
- Produce 1 to 6 crisp, ordered concrete steps (3-8 words each).
- Put inspect/create/update/reorder steps before verify.
- Always include a final short "verify" step (e.g. "Verify updated Studio tree").

Current Studio v2 Tree:
\`\`\`json
${initialStudio.studioSummaryJson.slice(0, 8000)}
\`\`\`
${mentionedText ? `\n${mentionedText}` : ""}${historyText ? `\nRecent History:\n${historyText}` : ""}`,
      );

      const { parsed } = await invokeStructuredOutputLLM(
        models.planner,
        editPlanSchema,
        [plannerPrompt, new HumanMessage(prompt)],
        { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
        { name: "studio_edit_plan" },
      );

      if (parsed && !parsed.isValid) {
        const msg =
          parsed.validationMessage?.trim() ||
          "I couldn't find the referenced component in the current Studio tree. Try @mentioning the exact frame or component.";
        emitText(msg);
        return {
          result: {
            editPlanValid: false,
            directEditPlan: [],
            finalSummary: msg,
            emittedDirectReply: true,
          },
          summary: "Target missing or ambiguous",
        };
      }

      const rawSteps = parsed?.steps ?? [];
      const steps: DirectEditPlanStep[] =
        rawSteps.length > 0
          ? rawSteps.map((s, idx) => ({
              id: `step-${idx + 1}`,
              order: idx + 1,
              title: s.title.trim(),
              operation: s.operation,
              ...(s.target?.trim() ? { target: s.target.trim() } : {}),
              status: idx === 0 ? "in_progress" : "pending",
            }))
          : [
              {
                id: "step-1",
                order: 1,
                title: "Apply requested Studio edit",
                operation: "update",
                status: "in_progress",
              },
              {
                id: "step-2",
                order: 2,
                title: "Verify updated Studio tree",
                operation: "verify",
                status: "pending",
              },
            ];

      onPlanSteps?.(steps);
      const planMarkdown = steps.map((s) => `- ${s.title}`).join("\n");
      onPlan?.(planMarkdown);

      return {
        result: {
          editPlanValid: true,
          directEditPlan: steps,
        },
        summary: `Planned ${steps.length} ${steps.length === 1 ? "step" : "steps"}`,
      };
    });
  };

  const studioBuilderAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    const activeFeature =
      state.activeFeature ??
      (state.planStatus === "approved" && state.planContent
        ? getActiveFeatureProgress(state.planContent, prompt).activeFeature
        : null);
    const remainingFeatures =
      state.planStatus === "approved" && state.planContent
        ? getActiveFeatureProgress(state.planContent, prompt).remainingFeatures
        : [];

    const taskLabel = activeFeature
      ? `Feature ${activeFeature.order}: ${activeFeature.title}${activeFeature.description ? ` — ${activeFeature.description}` : ""}`
      : state.verifyRetries > 0
        ? "Repair remaining verification gaps"
        : prompt;

    return await withAgentStep(
      "studioBuilderAgent",
      async (stepId) => {
        const freshCtx = await fetchLiveStudioContext();
        const builderSystemPrompt = makeSystemPrompt(
          freshCtx.studioSummaryJson,
          freshCtx.themeJson,
          freshCtx.sectionsSummaryJson,
        );

        let steps = [...state.directEditPlan];
        if (steps.length === 0 && activeFeature) {
          steps = [
            {
              id: "step-1",
              order: 1,
              title: `Build ${activeFeature.title}`,
              operation: "update",
              status: "in_progress",
            },
            {
              id: "step-2",
              order: 2,
              title: "Verify Studio tree & invariants",
              operation: "verify",
              status: "pending",
            },
          ];
          onPlanSteps?.(steps);
        }

        const planDirective =
          steps.length > 0
            ? `\n\n### Execution Checklist\n${buildPlanStepsDirective(steps)}`
            : "";
        const featureDirective = activeFeature
          ? `\n\n### Active Roadmap Slice\nImplement **Feature ${activeFeature.order}: ${activeFeature.title}**${activeFeature.description ? ` — ${activeFeature.description}` : ""}.\nStay focused on this slice.`
          : "";
        const feedbackDirective = state.builderFeedback
          ? `\n\n### Verification Feedback to Fix\n${state.builderFeedback}`
          : "";

        const messages: BaseMessage[] = [
          new SystemMessage(builderSystemPrompt),
          new HumanMessage(
            `${prompt}${featureDirective}${planDirective}${feedbackDirective}`,
          ),
        ];

        let studioUpdated = false;
        let mutatingSuccessCount = 0;
        const toolSummaries: string[] = [];
        const unresolvedFailures = new Map<string, string>();
        let nudgedForToolCall = false;

        for (let round = 0; round < MAX_BUILDER_TOOL_ROUNDS; round++) {
          if (signal?.aborted) break;

          const aiResponse = await invokeWithToolsRecovery(
            models.builder,
            STUDIO_DESIGN_TOOLS,
            messages,
            toolConfig,
          );
          const extracted = extractChunkReasoningAndText(aiResponse);
          if (extracted.reasoning) {
            emitReasoning(extracted.reasoning, "studioBuilderAgent");
          }
          messages.push(aiResponse);

          const toolCalls = getMessageToolCalls(aiResponse);
          if (toolCalls.length === 0) {
            if (
              !studioUpdated &&
              !state.studioUpdated &&
              !nudgedForToolCall &&
              round < MAX_BUILDER_TOOL_ROUNDS - 1
            ) {
              nudgedForToolCall = true;
              messages.push(
                new HumanMessage(
                  `You have NOT called any Studio mutation tool yet. Call \`mutate_studio_node\`, \`upsert_studio_tree\`, or \`upsert_studio_theme_and_components\` for page "${targetPage.id}" to actually apply the requested change.`,
                ),
              );
              continue;
            }
            break;
          }

          for (const tc of toolCalls) {
            if (signal?.aborted) break;
            const callId = tc.id || `${tc.name}-${round}-${toolSummaries.length}`;
            const argsPreview = sanitizeArgsPreview(tc.args);
            const msgSummary = formatStudioToolSummary(tc.name, argsPreview);
            onStatus?.(`${msgSummary}...`);
            onToolCall?.({
              id: callId,
              name: tc.name,
              message: msgSummary,
              agentStepId: stepId,
              agent: "studioBuilderAgent",
              args: argsPreview,
            });

            const toolImpl = toolMap.get(tc.name);
            if (!toolImpl) {
              const errMsg = `Unknown tool: ${tc.name}`;
              unresolvedFailures.set(tc.name, errMsg);
              onToolResult?.({
                id: callId,
                name: tc.name,
                message: msgSummary,
                status: "error",
                agentStepId: stepId,
                agent: "studioBuilderAgent",
                error: errMsg,
              });
              messages.push(
                new ToolMessage({
                  content: JSON.stringify({ ok: false, error: errMsg }),
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
              continue;
            }

            try {
              const rawResult = await toolImpl.invoke(tc.args, toolConfig);
              const resultStr =
                typeof rawResult === "string"
                  ? rawResult
                  : JSON.stringify(rawResult);
              const outcome = isToolResultError(resultStr);
              if (outcome.isError) {
                unresolvedFailures.set(tc.name, outcome.error || "Failed");
                onToolResult?.({
                  id: callId,
                  name: tc.name,
                  message: msgSummary,
                  status: "error",
                  agentStepId: stepId,
                  agent: "studioBuilderAgent",
                  error: outcome.error,
                  args: argsPreview,
                  output: truncatePreview(resultStr),
                });
              } else {
                unresolvedFailures.delete(tc.name);
                if (!READ_ONLY_STUDIO_TOOLS.has(tc.name)) {
                  studioUpdated = true;
                  mutatingSuccessCount += 1;
                  toolSummaries.push(msgSummary);
                  if (steps.length > 0) {
                    const nextNonVerify = steps.find(
                      (s) => s.status === "in_progress" && s.operation !== "verify",
                    );
                    if (nextNonVerify) {
                      steps = markNextPlanStep(steps, "done");
                      onPlanSteps?.(steps);
                    }
                  }
                }
                onToolResult?.({
                  id: callId,
                  name: tc.name,
                  message: msgSummary,
                  status: "success",
                  agentStepId: stepId,
                  agent: "studioBuilderAgent",
                  args: argsPreview,
                  output: truncatePreview(resultStr),
                });
              }
              messages.push(
                new ToolMessage({
                  content: resultStr,
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              logger.warn(`[studioDesignAgent] Tool ${tc.name} failed:`, errMsg);
              unresolvedFailures.set(tc.name, errMsg);
              onToolResult?.({
                id: callId,
                name: tc.name,
                message: msgSummary,
                status: "error",
                agentStepId: stepId,
                agent: "studioBuilderAgent",
                error: errMsg,
              });
              messages.push(
                new ToolMessage({
                  content: JSON.stringify({ ok: false, error: errMsg }),
                  tool_call_id: callId,
                  name: tc.name,
                }),
              );
            }
          }
        }

        return {
          result: {
            studioUpdated,
            mutatingSuccessCount,
            trailingFailures: Array.from(unresolvedFailures.entries()).map(
              ([name, err]) => `Tool \`${name}\` failed: ${err}`,
            ),
            toolSummaries,
            activeFeature,
            remainingFeatures,
            directEditPlan: steps,
          },
          summary: studioUpdated
            ? `Applied ${mutatingSuccessCount} Studio ${mutatingSuccessCount === 1 ? "update" : "updates"}`
            : "No Studio mutation applied",
        };
      },
      taskLabel,
    );
  };

  const verifyAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep("verifyAgent", async () => {
      const freshCtx = await fetchLiveStudioContext();
      const auditWarnings = auditStudioTreeInvariants(freshCtx.root, isLayout);
      const missingItems = [...auditWarnings, ...state.trailingFailures];

      const zeroMutation = state.mutatingSuccessCount === 0 && !state.studioUpdated;
      if (zeroMutation) {
        missingItems.push(
          "No Studio mutation tool succeeded in this turn; the requested edit was not persisted.",
        );
      }

      const verifyPrompt = new SystemMessage(
        `You are the Webpage Studio v2 Verification Critic.
Compare the FRESH live Studio v2 tree against the user's request${state.activeFeature ? ` and active roadmap slice ("${state.activeFeature.title}")` : ""}.

User Request:
${prompt}
${mentionedText ? `\n${mentionedText}` : ""}
${state.directEditPlan.length > 0 ? `\nExecution Steps:\n${buildPlanStepsDirective(state.directEditPlan)}\n` : ""}
${state.toolSummaries.length > 0 ? `\nCompleted Mutations:\n${state.toolSummaries.map((s) => `- ${s}`).join("\n")}\n` : ""}
${missingItems.length > 0 ? `\nDetected Issues:\n${missingItems.map((i) => `- ${i}`).join("\n")}\n` : ""}

FRESH Studio v2 Tree:
\`\`\`json
${freshCtx.studioSummaryJson.slice(0, 11000)}
\`\`\`

Decide if the live Studio tree accurately and completely satisfies the user request (e.g. exact child order, swapped positions, requested components/text/styles/direction/responsive rules).
Return ONLY valid JSON:
{
  "passed": boolean,
  "missingItems": string[],
  "summary": string
}`,
      );

      const { parsed } = await invokeStructuredOutputLLM(
        models.verifier,
        verifySchema,
        [verifyPrompt],
        { signal, tags: ["internal_silent"], metadata: { internalSilent: true } },
        { name: "studio_verify" },
      );

      for (const item of parsed?.missingItems ?? []) {
        const trimmed = item.trim();
        if (trimmed && !/^(?:none|n\/a|nothing)\.?$/i.test(trimmed) && !missingItems.includes(trimmed)) {
          missingItems.push(trimmed);
        }
      }

      const passed =
        Boolean(parsed?.passed ?? (missingItems.length === 0)) &&
        auditWarnings.length === 0 &&
        state.trailingFailures.length === 0 &&
        !zeroMutation;

      const summary =
        parsed?.summary?.trim() ||
        (passed
          ? "Verified the updated Studio tree against your request."
          : "Verification found gaps in the updated Studio tree.");

      const canRetry = !passed && state.verifyRetries < MAX_STUDIO_VERIFY_RETRIES;

      let nextPlanContent = state.planContent;
      let nextPlanStatus = state.planStatus;
      let nextRemaining = state.remainingFeatures;
      if (passed && state.planStatus === "approved" && state.activeFeature && state.planContent) {
        nextPlanContent = markFeatureCompletedInPlan(
          state.planContent,
          state.activeFeature,
        );
        const afterProgress = getActiveFeatureProgress(nextPlanContent);
        nextRemaining = afterProgress.remainingFeatures;
        nextPlanStatus =
          afterProgress.pendingFeatures.length > 0 ? "approved" : "completed";
        onPlan?.(nextPlanContent);
      }

      const nextSteps =
        state.directEditPlan.length > 0
          ? finalizePlanSteps(state.directEditPlan, passed || !canRetry ? passed : false)
          : [];
      if (nextSteps.length > 0) {
        onPlanSteps?.(
          canRetry
            ? state.directEditPlan
            : nextSteps,
        );
      }

      return {
        result: {
          currentTreeSummary: freshCtx.studioSummaryJson.slice(0, 6000),
          verifyRetries: canRetry ? 1 : 0,
          builderFeedback: canRetry
            ? `Verification failed: ${summary}\nFix ALL remaining gaps:\n${missingItems.map((m) => `- ${m}`).join("\n")}`
            : "",
          verificationResult: {
            passed,
            canRetry,
            missingItems,
            auditWarnings,
            summary,
          },
          planContent: nextPlanContent,
          planStatus: nextPlanStatus,
          remainingFeatures: nextRemaining,
          directEditPlan: canRetry ? state.directEditPlan : nextSteps,
        },
        summary: passed
          ? "All Studio checks passed"
          : canRetry
            ? `Found ${missingItems.length} gap${missingItems.length === 1 ? "" : "s"} — repairing`
            : `Unresolved gaps (${missingItems.length})`,
      };
    });
  };

  const summarizeAgentNode = async (
    state: typeof StudioAgentAnnotation.State,
  ) => {
    return await withAgentStep("summarizeAgent", async () => {
      const vr = state.verificationResult;
      const isRoadmapTurn =
        state.planStatus === "approved" || state.planStatus === "completed";

      if (!vr.passed) {
        const gaps =
          vr.missingItems.length > 0
            ? `\n\n**Remaining gaps:**\n${vr.missingItems.map((g) => `- ${g}`).join("\n")}`
            : "";
        const msg = `Verification found unresolved gaps:\n\n${vr.summary}${gaps}\n\nTell me how you'd like to adjust or fix these items.`;
        emitText(msg);
        return {
          result: { finalSummary: msg, emittedDirectReply: true },
          summary: "Reported unresolved gaps",
          status: "error" as const,
        };
      }

      const summaryPrompt = new SystemMessage(
        `Write a concise, clear 2-3 sentence Markdown summary of the Webpage Studio v2 changes just completed and verified for **${pageName || targetPage.id}** (${pageRoute}).
Do NOT dump raw JSON or internal tool names. Mention exact component/frame names where helpful.
${state.activeFeature ? `This completed **Feature ${state.activeFeature.order}: ${state.activeFeature.title}**.` : ""}
${state.toolSummaries.length > 0 ? `Applied updates:\n${state.toolSummaries.map((s) => `- ${s}`).join("\n")}` : ""}
Verification note: ${vr.summary}`,
      );

      let summaryText = await streamModelOutput(
        models.chat,
        [summaryPrompt, new HumanMessage(prompt)],
        "summarizeAgent",
        { forwardText: true },
      );

      if (!summaryText) {
        summaryText =
          vr.summary ||
          `Updated Webpage Studio for **${pageName || targetPage.id}**.`;
        emitText(summaryText);
      }

      let finalMessage = summaryText;
      if (isRoadmapTurn && state.planContent) {
        if (state.remainingFeatures.length > 0) {
          const nextFeat = state.remainingFeatures[0]!;
          const suffix = `\n\n**Next roadmap slice:** Feature ${nextFeat.order} — **${nextFeat.title}**\nReply **continue** to build the next slice.`;
          emitText(suffix);
          finalMessage = `<!-- STUDIO_ROADMAP_APPROVED -->\n${finalMessage}${suffix}`;
        } else {
          const suffix = `\n\nAll roadmap slices for **${pageName || targetPage.id}** are complete.`;
          emitText(suffix);
          finalMessage = `<!-- STUDIO_ROADMAP_APPROVED -->\n${finalMessage}${suffix}`;
        }
      }

      return {
        result: {
          finalSummary: finalMessage,
          emittedDirectReply: true,
        },
        summary: "Completed Studio update",
      };
    });
  };

  // --- Compile LangGraph Workflow ---
  const workflow = new StateGraph(StudioAgentAnnotation)
    .addNode("intentIdentifier", intentIdentifierNode)
    .addNode("chatAgent", chatAgentNode)
    .addNode("clarifyAgent", clarifyAgentNode)
    .addNode("designPlannerAgent", designPlannerAgentNode)
    .addNode("editPlannerAgent", editPlannerAgentNode)
    .addNode("approvePlanAgent", approvePlanAgentNode)
    .addNode("studioBuilderAgent", studioBuilderAgentNode)
    .addNode("verifyAgent", verifyAgentNode)
    .addNode("summarizeAgent", summarizeAgentNode)
    .addEdge("__start__", "intentIdentifier")
    .addConditionalEdges("intentIdentifier", (state) => {
      switch (state.intent) {
        case "CHAT":
          return "chatAgent";
        case "APPROVE_PLAN":
          return "approvePlanAgent";
        case "REVISE_PLAN":
          return "designPlannerAgent";
        case "CONTINUE_ROADMAP":
          return "studioBuilderAgent";
        case "DESIGN_ROADMAP":
          return "clarifyAgent";
        case "DIRECT_EDIT":
        default:
          return "editPlannerAgent";
      }
    })
    .addEdge("chatAgent", "__end__")
    .addConditionalEdges("clarifyAgent", (state) =>
      state.requirements.status === "confirmed"
        ? "designPlannerAgent"
        : "__end__",
    )
    .addEdge("designPlannerAgent", "__end__")
    .addConditionalEdges("editPlannerAgent", (state) =>
      state.editPlanValid ? "studioBuilderAgent" : "__end__",
    )
    .addEdge("approvePlanAgent", "studioBuilderAgent")
    .addEdge("studioBuilderAgent", "verifyAgent")
    .addConditionalEdges("verifyAgent", (state) =>
      !state.verificationResult.passed && state.verificationResult.canRetry
        ? "studioBuilderAgent"
        : "summarizeAgent",
    )
    .addEdge("summarizeAgent", "__end__")
    .compile();

  const finalState = await workflow.invoke(
    {
      planStatus: inferred.planStatus,
      planContent: inferred.planContent,
      requirements: {
        status: inferred.prevAiWasClarification ? "confirmed" : "pending",
        functional: [],
        nonFunctional: [],
        assumptions: [],
      },
    },
    { signal, recursionLimit: 30 },
  );

  const summary =
    finalState.finalSummary?.trim() ||
    streamedVisibleText.trim() ||
    (finalState.studioUpdated
      ? `Updated Webpage Studio for **${pageName || targetPage.id}**.`
      : "No Studio layout or theme mutation was applied.");

  const planOut =
    finalState.planContent ||
    (finalState.directEditPlan.length > 0
      ? finalState.directEditPlan.map((s) => `- ${s.title}`).join("\n")
      : "");

  return {
    plan: planOut,
    summary,
    reasoning: accumulatedReasoning,
    studioUpdated: Boolean(finalState.studioUpdated),
    targetNodeId: targetPage.id,
    intent: finalState.intent,
    planStatus: finalState.planStatus,
  };
}
