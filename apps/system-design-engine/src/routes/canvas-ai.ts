import { Router, type Router as ExpressRouter } from "express";
import { z } from "zod";
import { logger } from "@workspace/logger";
import { HumanMessage, AIMessage } from "@langchain/core/messages";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { canvasContextReferenceSchema } from "@workspace/canvas/schemas";
import {
  deduplicateCanvasContextReferences,
  groupContextReferencesToQueryInput,
  type CanvasAiRequestPayload,
  type CanvasContextReference,
} from "@workspace/types";
import {
  compressPriorPhasesContext,
  createGraph,
  FALLBACK_TEXT_NODES,
  MAX_PRIOR_CONTEXT_CHARS,
  STREAMING_TEXT_NODES,
} from "../ai/agent";
import {
  extractErrorMessage,
  isTransientModelOrNetworkError,
} from "../ai/agent/utils";
import { isGenericContinuationText } from "../ai/agent/proposalConfirmation";
import {
  createChatModel,
  parseLlmRequestConfig,
  resolveLlmConfig,
  type LlmRuntimeOverride,
} from "../ai/llmFactory";
import {
  extractChunkReasoningAndText,
  stripInlineThinkTags,
  ThinkTagStreamSplitter,
} from "../ai/reasoningStream";
import { createRequestUsageCollector } from "../ai/usageTracker";
import {
  extractEditedLangGraphNodeId,
  fetchCanvasRevision,
  formatToolCallLog,
  formatToolErrorSummary,
  formatCanvasState,
  type FetchedCanvasElements,
  type FetchedCanvasNode,
  type FetchedCanvasEdge,
  type CanvasSnapshotTestCaseRecord,
  type ToolCallLogArgs,
} from "../ai/utils";

const NON_MUTATION_TOOL_NAMES = new Set([
  "inspect_canvas_graph",
  "query_canvas_nodes",
  "get_node_details",
  "traverse_canvas_graph",
  "get_webpage_sections",
  "get_webpage_hooks",
  "get_webpage_actions",
  "get_webpage_components",
  "get_webpage_realtime",
  "deliver_response",
]);

const AGENT_NODE_META: Record<string, { label: string; isSubagent: boolean }> = {
  intentIdentifier: { label: "Analysing request", isSubagent: false },
  chatAgent: { label: "Architecture Assistant", isSubagent: false },
  miniClarifyAgent: { label: "Requirements Clarifier", isSubagent: false },
  miniDesignAgent: { label: "Design Planner", isSubagent: false },
  approveMiniDesign: { label: "Locking approved design", isSubagent: false },
  architectOrchestrator: { label: "Canvas Architect", isSubagent: false },
  databaseAgent: { label: "Database Specialist", isSubagent: true },
  cacheAgent: { label: "Cache & Vector Specialist", isSubagent: true },
  storageAgent: { label: "Object Storage Specialist", isSubagent: true },
  messagingAgent: { label: "Messaging & Queue Specialist", isSubagent: true },
  websocketAgent: { label: "WebSocket Specialist", isSubagent: true },
  webrtcAgent: { label: "WebRTC Specialist", isSubagent: true },
  transformerAgent: { label: "Transformer Specialist", isSubagent: true },
  langgraphAgent: { label: "LangGraph AI Specialist", isSubagent: true },
  serviceAgent: { label: "Backend Service Specialist", isSubagent: true },
  authAgent: { label: "Auth & Identity Specialist", isSubagent: true },
  paymentsAgent: { label: "Payments Specialist", isSubagent: true },
  emailAgent: { label: "Email Specialist", isSubagent: true },
  gatewayExternalAgent: { label: "Gateway & External API Specialist", isSubagent: true },
  webAppAgent: { label: "WebApp Specialist", isSubagent: true },
  webPageAgent: { label: "WebPage Specialist", isSubagent: true },
  stateStoreAgent: { label: "State Store Specialist", isSubagent: true },
  browserStorageAgent: { label: "Browser Storage Specialist", isSubagent: true },
  typesAgent: { label: "Types Specialist", isSubagent: true },
  customHookAgent: { label: "Custom Hook Specialist", isSubagent: true },
  edgeWiringAgent: { label: "Edge Wiring Specialist", isSubagent: true },
  canvasAgent: { label: "Canvas Builder", isSubagent: true },
  reflectAgent: { label: "Reviewing canvas state", isSubagent: false },
  verifyAgent: { label: "Architecture Verifier", isSubagent: false },
  summarizeAgent: { label: "Implementation Summarizer", isSubagent: false },
};

const SPECIALIST_KIND_TO_NODE: Record<string, string> = {
  database: "databaseAgent",
  cache: "cacheAgent",
  storage: "storageAgent",
  messaging: "messagingAgent",
  websocket: "websocketAgent",
  webrtc: "webrtcAgent",
  transformer: "transformerAgent",
  langgraph: "langgraphAgent",
  service: "serviceAgent",
  auth: "authAgent",
  payments: "paymentsAgent",
  email: "emailAgent",
  gatewayExternal: "gatewayExternalAgent",
  webApp: "webAppAgent",
  webPage: "webPageAgent",
  stateStore: "stateStoreAgent",
  browserStorage: "browserStorageAgent",
  types: "typesAgent",
  customHook: "customHookAgent",
  edgeWiring: "edgeWiringAgent",
};

function summarizeAgentCompletion(
  nodeName: string,
  output: unknown,
): { status: "done" | "error"; summary?: string } {
  if (!output || typeof output !== "object") {
    return { status: "done" };
  }
  const rec = output as Record<string, unknown>;
  switch (nodeName) {
    case "intentIdentifier": {
      if (rec.directCanvasEdit) {
        const domains = Array.isArray(rec.directEditDomains)
          ? rec.directEditDomains.map(String).filter(Boolean)
          : [];
        return {
          status: "done",
          summary:
            domains.length > 0
              ? `Targeted canvas edit (${domains.slice(0, 3).join(", ")})`
              : "Targeted canvas edit",
        };
      }
      if (rec.intent === "CHAT" && rec.planDecision === "not_applicable") {
        return { status: "done", summary: "Answering question" };
      }
      if (rec.planDecision === "approve") {
        return { status: "done", summary: "Approved design — starting build" };
      }
      if (rec.planDecision === "revise") {
        return { status: "done", summary: "Revising proposed design" };
      }
      return { status: "done", summary: "Routing to design workflow" };
    }
    case "miniClarifyAgent": {
      const reqObj = rec.requirements as { status?: string } | undefined;
      return {
        status: "done",
        summary:
          reqObj?.status === "pending"
            ? "Asked clarifying questions"
            : "Confirmed requirements",
      };
    }
    case "miniDesignAgent": {
      const planObj = rec.implementationPlan as { content?: unknown } | undefined;
      const planContent =
        typeof planObj?.content === "string" ? planObj.content.trim() : "";
      return planContent
        ? { status: "done", summary: "Drafted architecture design" }
        : { status: "error", summary: "Model returned an empty design" };
    }
    case "architectOrchestrator": {
      if (rec.architectAction === "dispatch") {
        const task = rec.activeSpecialistTask as
          | { specialist?: string }
          | undefined;
        const targetNode = task?.specialist
          ? SPECIALIST_KIND_TO_NODE[task.specialist]
          : undefined;
        const targetLabel =
          (targetNode && AGENT_NODE_META[targetNode]?.label) ||
          task?.specialist ||
          "specialist";
        return { status: "done", summary: `Delegating to ${targetLabel}` };
      }
      if (rec.architectAction === "verify") {
        return { status: "done", summary: "Handing off to verifier" };
      }
      return { status: "done" };
    }
    case "verifyAgent": {
      const vr = rec.verificationResult as
        | { passed?: boolean; missingItems?: unknown[] }
        | undefined;
      if (vr?.passed) {
        return { status: "done", summary: "All checks passed" };
      }
      const gapCount = Array.isArray(vr?.missingItems) ? vr.missingItems.length : 0;
      return {
        status: "done",
        summary:
          gapCount > 0
            ? `Found ${gapCount} gap${gapCount === 1 ? "" : "s"} — repairing`
            : "Requesting repair pass",
      };
    }
    default: {
      const steps = Array.isArray(rec.completedSpecialistSteps)
        ? (rec.completedSpecialistSteps as Array<{ outcomeSummary?: string }>)
        : undefined;
      const lastSummary = steps?.[steps.length - 1]?.outcomeSummary;
      if (typeof lastSummary === "string" && lastSummary.trim()) {
        const clean = lastSummary.trim();
        return {
          status: "done",
          summary: clean.length > 140 ? `${clean.slice(0, 137)}...` : clean,
        };
      }
      return { status: "done" };
    }
  }
}

type MessageFieldValue = string | number | boolean | null | undefined | object;

function getMessageProp(obj: object, key: string): MessageFieldValue {
  const entry = Object.entries(obj).find(([k]) => k === key);
  return entry ? entry[1] : undefined;
}

function getMessagePropNested(obj: object, key: string): MessageFieldValue {
  const direct = getMessageProp(obj, key);
  if (direct !== undefined) return direct;
  const kwargs = getMessageProp(obj, "kwargs");
  if (kwargs && typeof kwargs === "object") {
    return getMessageProp(kwargs, key);
  }
  return undefined;
}

function extractMessageTextContent(rawMsg: MessageFieldValue): string {
  if (typeof rawMsg === "string") return rawMsg;
  if (!rawMsg || typeof rawMsg !== "object") return "";
  const content = getMessagePropNested(rawMsg, "content");
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const partType = getMessageProp(part, "type");
          if (partType === "thinking" || partType === "reasoning") {
            return "";
          }
          const textVal = getMessageProp(part, "text");
          if (typeof textVal === "string") return textVal;
        }
        return "";
      })
      .filter(Boolean)
      .join("");
  }
  return "";
}

function truncatePayloadValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 600 ? `${value.slice(0, 600)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    if (depth >= 4) return `[Array(${value.length})]`;
    const sliced = value.slice(0, 12).map((item) => truncatePayloadValue(item, depth + 1));
    if (value.length > 12) {
      sliced.push(`… (+${value.length - 12} more)`);
    }
    return sliced;
  }
  if (typeof value === "object") {
    if (depth >= 4) return "{…}";
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries.slice(0, 30)) {
      if (v === undefined) continue;
      out[k] = truncatePayloadValue(v, depth + 1);
    }
    if (entries.length > 30) {
      out.__truncatedKeys = entries.length - 30;
    }
    return out;
  }
  return String(value);
}

function sanitizeToolPayloadPreview(
  rawInput: unknown,
  maxJsonChars = 4000,
): Record<string, unknown> | undefined {
  let candidate = rawInput;
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (!trimmed) return undefined;
    try {
      candidate = JSON.parse(trimmed);
    } catch {
      return { raw: trimmed.slice(0, maxJsonChars) };
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return undefined;
  }
  const obj = candidate as Record<string, unknown>;
  if (
    "input" in obj &&
    Object.keys(obj).length === 1 &&
    typeof obj.input === "string"
  ) {
    return sanitizeToolPayloadPreview(obj.input, maxJsonChars);
  }
  const truncated = truncatePayloadValue(obj) as Record<string, unknown>;
  try {
    const serialized = JSON.stringify(truncated);
    if (serialized.length <= maxJsonChars) {
      return truncated;
    }
    return {
      __preview: serialized.slice(0, maxJsonChars) + "…",
    };
  } catch {
    return undefined;
  }
}

function summarizeToolResultOutput(msg: MessageFieldValue): unknown {
  const contentVal =
    msg && typeof msg === "object" ? getMessagePropNested(msg, "content") : undefined;
  const raw =
    typeof contentVal === "string"
      ? contentVal
      : typeof msg === "string"
        ? msg
        : extractMessageTextContent(msg);
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return truncatePayloadValue(parsed, 0);
  } catch {
    return raw.length > 800 ? `${raw.slice(0, 800)}…` : raw;
  }
}

function inspectToolOutcome(msg: MessageFieldValue): { isError: boolean; error?: string } {
  const status = msg && typeof msg === "object" ? getMessagePropNested(msg, "status") : undefined;
  const contentVal = msg && typeof msg === "object" ? getMessagePropNested(msg, "content") : undefined;
  const raw =
    typeof contentVal === "string"
      ? contentVal
      : typeof msg === "string"
        ? msg
        : extractMessageTextContent(msg) || JSON.stringify(contentVal ?? "");

  let parsedOk: MessageFieldValue;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      parsedOk = getMessageProp(parsed, "ok");
    }
  } catch {
    // Non-JSON tool output
  }

  const isError =
    status === "error" ||
    parsedOk === false ||
    raw.startsWith("Error:") ||
    raw.startsWith("Failed") ||
    raw.includes("Received tool input did not match expected schema") ||
    /"ok"\s*:\s*false/.test(raw);

  if (!isError) {
    return { isError: false };
  }

  const cleanError =
    formatToolErrorSummary(raw, {
      stripErrorPrefix: true,
      maxLength: 420,
    }) || "Tool execution failed";

  return { isError: true, error: cleanError };
}

const TRANSIENT_FETCH_ERROR_RE =
  /\b(?:terminated|fetch failed|econnreset|etimedout|econnrefused|epipe|enotfound|socket hang up|premature close|und_err_socket|und_err_body_timeout|und_err_headers_timeout|other side closed)\b/i;

function formatDetailedErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return typeof error === "string" ? error : "Unknown error";
  }
  const cause = "cause" in error ? error.cause : undefined;
  let causeDetail = "";
  if (cause instanceof Error) {
    const code = "code" in cause && cause.code ? `[${String(cause.code)}] ` : "";
    causeDetail = ` (${code}${cause.message})`;
  } else if (cause && typeof cause === "object") {
    const rec = cause as { code?: unknown; message?: unknown };
    const detail = [
      rec.code ? `[${String(rec.code)}]` : "",
      typeof rec.message === "string" ? rec.message : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (detail) causeDetail = ` (${detail})`;
  } else if (typeof cause === "string" && cause.trim()) {
    causeDetail = ` (${cause.trim()})`;
  }
  return `${error.message}${causeDetail}`;
}

async function queryWithTransientRetry<T>(
  label: string,
  fn: () => Promise<T>,
  maxRetries = 2,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const detail = formatDetailedErrorMessage(err);
      if (attempt >= maxRetries || !TRANSIENT_FETCH_ERROR_RE.test(detail)) {
        throw err;
      }
      attempt += 1;
      const delayMs = 200 * attempt;
      logger.warn(
        `[canvas-ai] Transient query error during ${label} (attempt ${attempt}/${maxRetries}), retrying in ${delayMs}ms: ${detail}`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export function inferPendingDesignFromMessages(
  messages: ReadonlyArray<{ role?: string; content: string }>,
): {
  content: string;
  status: "proposed";
} | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant") continue;
    if (
      /Verified the live canvas|Implementation verified|Completed \d+ canvas update/i.test(
        msg.content,
      ) ||
      /\*🔧 Tool used:/.test(msg.content)
    ) {
      return null;
    }
    const clean = msg.content
      .replace(/<!--\s*(?:MINI_DESIGN_CARD|AGENT_TRACE:[\s\S]*?|PLAN_STEPS:[\s\S]*?)\s*-->/g, "")
      .trim();
    if (!clean) continue;
    if (
      msg.content.includes("<!-- MINI_DESIGN_CARD -->") ||
      /Reply\s+\*{0,2}approve\*{0,2}\s+to\s+implement\s+this\s+design/i.test(clean) ||
      /^###\s+Design:\s+/m.test(clean)
    ) {
      return { content: clean, status: "proposed" };
    }
  }
  return null;
}

export class EmptyModelResponseError extends Error {
  constructor(
    message = "The AI model completed without returning a visible response. Please retry or check your model configuration.",
  ) {
    super(message);
    this.name = "EmptyModelResponseError";
  }
}

const EMPTY_PLANNER_ERROR_RE = /Design Planner returned an empty response/i;

export function isRetryablePassError(error: unknown): boolean {
  if (error instanceof EmptyModelResponseError) return true;
  const msg = extractErrorMessage(error);
  if (EMPTY_PLANNER_ERROR_RE.test(msg)) return true;
  return isTransientModelOrNetworkError(error);
}

export async function runGraphPassWithRetry<T>(options: {
  maxRetries?: number;
  baseDelayMs?: number;
  isDisconnected: () => boolean;
  onBeforeRetry?: (attempt: number, maxRetries: number, error: unknown) => Promise<void> | void;
  executePass: (passTracker: { markOutputOrTools: () => void }) => Promise<T>;
}): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 500;
  let attempt = 0;
  while (true) {
    let hasOutputOrTools = false;
    try {
      return await options.executePass({
        markOutputOrTools: () => {
          hasOutputOrTools = true;
        },
      });
    } catch (err) {
      if (
        attempt >= maxRetries ||
        options.isDisconnected() ||
        hasOutputOrTools ||
        !isRetryablePassError(err)
      ) {
        throw err;
      }
      attempt += 1;
      logger.warn(
        `[canvas-ai] Graph pass failed with empty/unavailable model response (attempt ${attempt}/${maxRetries}), retrying: ${extractErrorMessage(err)}`,
      );
      await options.onBeforeRetry?.(attempt, maxRetries, err);
      if (options.isDisconnected()) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
    }
  }
}

export const canvasAiRouter: ExpressRouter = Router();

export function resolveReferencedEntitiesForTurn(
  messages: ReadonlyArray<{ role?: string; content?: string; references?: unknown }>,
  rawReferences: unknown,
): CanvasContextReference[] {
  const parsedBodyRefs = z
    .array(canvasContextReferenceSchema)
    .safeParse(rawReferences);
  const bodyRefs = parsedBodyRefs.success ? parsedBodyRefs.data : [];

  const collected: CanvasContextReference[] = [...bodyRefs];

  const latestUserMsg = [...messages].reverse().find((m) => m?.role === "user");
  const isLatestUserContinuation =
    typeof latestUserMsg?.content === "string" &&
    isGenericContinuationText(latestUserMsg.content);

  let seenLatestUser = false;
  let expectingPriorExchangeRefs = bodyRefs.length === 0;
  let userTurnsChecked = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m) continue;

    if (m.role === "assistant") {
      if (!seenLatestUser) continue;
      const aiText = typeof m.content === "string" ? m.content.trim() : "";
      const isErrorOrVerifyFailure =
        /Sorry,\s*I\s+encountered\s+an\s+error\s+while\s+designing\s+the\s+architecture:/i.test(
          aiText,
        ) || /^Verification found unresolved gaps:/im.test(aiText);
      const askedFollowUp =
        aiText.includes("?") ||
        (isLatestUserContinuation && isErrorOrVerifyFailure);
      if (!askedFollowUp) {
        break;
      }
      expectingPriorExchangeRefs = true;
      continue;
    }

    if (m.role === "user") {
      seenLatestUser = true;
      userTurnsChecked += 1;
      const parsed = z
        .array(canvasContextReferenceSchema)
        .safeParse(m.references);
      const msgRefs = parsed.success ? parsed.data : [];

      if (msgRefs.length > 0) {
        if (collected.length === 0 || expectingPriorExchangeRefs) {
          collected.push(...msgRefs);
        }
        if (!expectingPriorExchangeRefs) break;
      } else if (userTurnsChecked === 1 && bodyRefs.length > 0) {
        // Current turn has explicit body refs; still inspect preceding AI turn to see if it's a follow-up.
      } else if (!expectingPriorExchangeRefs) {
        break;
      }

      if (userTurnsChecked >= 4) break;
      expectingPriorExchangeRefs = false;
    }
  }

  return deduplicateCanvasContextReferences(collected);
}

canvasAiRouter.post("/", async (req, res) => {
  try {
    const body = req.body as Partial<CanvasAiRequestPayload>;
    const {
      projectId,
      chatId,
      phase: rawPhase,
      convexUrl: bodyConvexUrl,
      token,
      viewportCenter,
      llmConfig: rawLlmConfig,
      references: rawReferences,
    } = body;
    const parsedLlmConfig = parseLlmRequestConfig(rawLlmConfig);
    let llmOverride = parsedLlmConfig.override;
    const activePhase =
      typeof rawPhase === "number" && Number.isFinite(rawPhase) && rawPhase >= 1
        ? Math.floor(rawPhase)
        : 1;

    if (!chatId || !projectId) {
      res.status(400).send("Missing required fields");
      return;
    }

    const convexUrl = bodyConvexUrl || process.env.CONVEX_URL;
    if (!convexUrl) {
      res.status(500).send("Missing CONVEX_URL environment variable");
      return;
    }

    const client = new ConvexHttpClient(convexUrl);
    if (
      token &&
      typeof token === "string" &&
      token.includes(".") &&
      !token.startsWith("sk_")
    ) {
      client.setAuth(token);
    }

    if (parsedLlmConfig.connectionId) {
      const resolvedConn = await queryWithTransientRetry("resolveForExecution", () =>
        client.query(api.ai.connections.resolveForExecution, {
          connectionId: parsedLlmConfig.connectionId as Id<"user_ai_connections">,
        }),
      );
      llmOverride = {
        provider: resolvedConn.provider,
        baseURL: resolvedConn.baseURL,
        model: llmOverride?.model || resolvedConn.model,
        fastModel: llmOverride?.fastModel || resolvedConn.fastModel,
        ...(resolvedConn.apiKey ? { apiKey: resolvedConn.apiKey } : {}),
        ...(llmOverride?.thinkingEnabled !== undefined
          ? { thinkingEnabled: llmOverride.thinkingEnabled }
          : {}),
      };
    }

    const messages = await queryWithTransientRetry("getMessages", () =>
      client.query(api.project_chat.getMessages, {
        chatId: chatId as Id<"project_chats">,
      }),
    );

    const referencedEntities = resolveReferencedEntitiesForTurn(
      messages,
      rawReferences,
    );

    const agent = createGraph(llmOverride);

    const typedProjectId = projectId as Id<"projects">;
    const allPhases = await queryWithTransientRetry("listPhases", () =>
      client.query(api.requirements.listPhases, {
        projectId: typedProjectId,
      }),
    );
    const maxPersistedPhase =
      allPhases.length > 0
        ? Math.max(...allPhases.map((p) => p.phase))
        : 1;
    const effectivePhase =
      allPhases.length > 0 && (!body.phase || activePhase < maxPersistedPhase)
        ? maxPersistedPhase
        : activePhase;
    const [existingRequirements, existingPlan] = await Promise.all([
      queryWithTransientRetry("requirements.get", () =>
        client.query(api.requirements.get, {
          projectId: typedProjectId,
          phase: effectivePhase,
        }),
      ),
      queryWithTransientRetry("requirements.getPlan", () =>
        client.query(api.requirements.getPlan, {
          projectId: typedProjectId,
          phase: effectivePhase,
        }),
      ),
    ]);

    const rawPriorPhasesContext =
      effectivePhase > 1
        ? allPhases
          .filter(
            (p) =>
              p.phase < effectivePhase &&
              (p.functional.length > 0 ||
                p.nonFunctional.length > 0 ||
                p.planContent.trim().length > 0),
          )
          .map((p) => {
            const title = p.phaseLabel
              ? `Phase ${p.phase} (${p.phaseLabel})`
              : `Phase ${p.phase}`;
            const lines = [
              `${title} [Req: ${p.reqStatus}, Design: ${p.planStatus}]:`,
              p.functional.length > 0
                ? `  Pages/Features: ${p.functional.join("; ")}`
                : "",
              p.nonFunctional.length > 0
                ? `  Access/Scale: ${p.nonFunctional.join("; ")}`
                : "",
              p.planContent.trim()
                ? `  Design Summary:\n${p.planContent.trim().slice(0, 800)}`
                : "",
            ].filter(Boolean);
            return lines.join("\n");
          })
          .join("\n\n")
        : "";

    const priorPhasesContext =
      rawPriorPhasesContext.length > MAX_PRIOR_CONTEXT_CHARS
        ? await compressPriorPhasesContext(rawPriorPhasesContext, {
          llm: createChatModel({
            role: "router",
            temperature: 0,
            thinkingEnabled: false,
            llmOverride,
          }),
          maxChars: MAX_PRIOR_CONTEXT_CHARS,
          separator: "\n\n",
        })
        : rawPriorPhasesContext;

    // Fetch targeted canvas elements when user referenced specific entities, otherwise full project canvas
    const useTargetedFetch = referencedEntities.length > 0;
    const [elements, initialCanvasRevision] = await Promise.all([
      useTargetedFetch
        ? queryWithTransientRetry("getTargetedBackendElements", () =>
          client.query(api.canvas.getTargetedBackendElements, {
            projectId: typedProjectId,
            ...groupContextReferencesToQueryInput(referencedEntities, {
              includeConnectedEdges: true,
            }),
          }),
        )
        : queryWithTransientRetry("getBackendElements", () =>
          client.query(api.canvas.getBackendElements, {
            projectId: typedProjectId,
          }),
        ),
      fetchCanvasRevision(client, projectId),
    ]);
    const initialCanvasSnapshot: FetchedCanvasElements = {
      rawNodes: (elements.nodes || []) as FetchedCanvasNode[],
      rawEdges: (elements.edges || []) as FetchedCanvasEdge[],
      endpoints: (elements.endpoints || []) as FetchedCanvasElements["endpoints"],
      events: (elements.events || []) as FetchedCanvasElements["events"],
      identityProviders: (elements.identityProviders || []) as FetchedCanvasElements["identityProviders"],
      testCases: (elements.testCases || []) as CanvasSnapshotTestCaseRecord[],
    };
    const backendCanvasState = formatCanvasState(elements);

    const nodeLabelLookup = new Map<string, string>();
    const registerNodesForLabels = (
      rawNodesList: ReadonlyArray<{ nodeId?: string; data?: Record<string, unknown> }> | undefined,
    ) => {
      if (!Array.isArray(rawNodesList)) return;
      for (const n of rawNodesList) {
        if (!n?.nodeId) continue;
        const d = n.data;
        const candidate =
          (typeof d?.label === "string" && d.label.trim()) ||
          (typeof d?.tableName === "string" && d.tableName.trim()) ||
          (typeof d?.storeName === "string" && d.storeName.trim()) ||
          (typeof d?.route === "string" && d.route.trim()) ||
          "";
        if (candidate) {
          nodeLabelLookup.set(n.nodeId, candidate);
        }
      }
    };
    registerNodesForLabels(elements.nodes);
    for (const ref of referencedEntities) {
      if (ref.kind === "node" && ref.id && ref.name) {
        nodeLabelLookup.set(ref.id, ref.name);
      } else if (
        "parentNodeId" in ref &&
        ref.parentNodeId &&
        "parentNodeName" in ref &&
        ref.parentNodeName
      ) {
        nodeLabelLookup.set(ref.parentNodeId, ref.parentNodeName);
      }
    }

    let beforeNodeIds: Set<string>;
    if (!useTargetedFetch) {
      beforeNodeIds = new Set((elements.nodes ?? []).map((n) => n.nodeId));
    } else if (Array.isArray(body.knownNodeIds)) {
      beforeNodeIds = new Set(
        body.knownNodeIds.filter((id): id is string => typeof id === "string"),
      );
    } else {
      const fullBeforeElements = await client.query(api.canvas.getBackendElements, {
        projectId: typedProjectId,
        view: "graph",
      });
      registerNodesForLabels(fullBeforeElements.nodes);
      beforeNodeIds = new Set((fullBeforeElements.nodes ?? []).map((n) => n.nodeId));
    }

    // Prepare initial state
    const formattedMessages = messages.map((m) =>
      m.role === "assistant"
        ? new AIMessage(m.content)
        : new HumanMessage(m.content),
    );

    const baseRequirements = existingRequirements ?? {
      functional: [],
      nonFunctional: [],
      assumptions: [],
      status: "pending" as const,
    };

    res.setHeader("Content-Type", "application/x-ndjson");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    let clientDisconnected = false;
    req.on("aborted", () => {
      clientDisconnected = true;
    });
    res.on("close", () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
      }
    });

    let emittedCanvasMutation = false;

    const resolvedLlmConfig = resolveLlmConfig(process.env, llmOverride);
    const usageCollector = createRequestUsageCollector({
      ctx: { convexUrl, token, projectId, chatId },
      feature: "canvas_ai",
      defaultModel: resolvedLlmConfig.model,
      defaultProvider: resolvedLlmConfig.provider,
    });

    const runGraphPass = async (
      passMessages: Array<AIMessage | HumanMessage>,
      passCanvasState: string,
      passRequirements: typeof baseRequirements,
      passPlan: { content: string; status: "none" | "proposed" | "approved" | "schema_built" | "schema_approved" | "nodes_built" | "nodes_approved" | "edges_built" },
      passTracker?: { markOutputOrTools: () => void },
    ) => {
      const graphStream = await agent.streamEvents(
        {
          messages: passMessages,
          projectId,
          convexUrl,
          token,
          viewportCenter,
          phase: effectivePhase,
          priorPhasesContext,
          canvasStateContext: passCanvasState,
          canvasSnapshot: initialCanvasSnapshot,
          canvasRevision: initialCanvasRevision ?? undefined,
          referencedEntities,
          requirements: passRequirements,
          implementationPlan: passPlan,
        },
        { version: "v2", recursionLimit: 250 },
      );

      const streamedTextNodes = new Set<string>();
      const thinkSplitters = new Map<string, ThinkTagStreamSplitter>();
      const getSplitter = (key: string) => {
        let s = thinkSplitters.get(key);
        if (!s) {
          s = new ThinkTagStreamSplitter();
          thinkSplitters.set(key, s);
        }
        return s;
      };
      let editedLangGraphNodeId: string | null = null;
      let suppressedReasoningChars = 0;
      const suppressedReasoningNodes = new Set<string>();
      const pendingToolCalls = new Map<
        string,
        { name: string; message: string; args?: Record<string, unknown>; agentStepId?: string }
      >();
      const executedArgsByToolName = new Map<string, Record<string, unknown>[]>();
      let emittedAnyText = false;
      let passFailed = false;
      let lastEmittedPlanStepsJson = "";
      let agentStepSeq = 0;
      let activeAgentStep: {
        id: string;
        agent: string;
        label: string;
        isSubagent: boolean;
      } | null = null;
      const emitAgentEvent = (payload: Record<string, unknown>) => {
        if (clientDisconnected || res.writableEnded) return;
        res.write(JSON.stringify({ type: "agent_event", ...payload }) + "\n");
      };
      const closeActiveAgentStep = (opts?: {
        status?: "done" | "error";
        summary?: string;
      }) => {
        if (!activeAgentStep) return;
        emitAgentEvent({
          phase: "end",
          id: activeAgentStep.id,
          agent: activeAgentStep.agent,
          label: activeAgentStep.label,
          isSubagent: activeAgentStep.isSubagent,
          status: opts?.status ?? "done",
          ...(opts?.summary ? { summary: opts.summary } : {}),
          finishedAt: Date.now(),
        });
        activeAgentStep = null;
      };
      const toolOutcomes: Array<{
        name: string;
        message: string;
        isError: boolean;
        error?: string;
      }> = [];
      const emitText = (content: string, sourceNode?: string) => {
        if (!content) return false;
        if (!emittedAnyText && !content.trim()) return false;
        emittedAnyText = true;
        passTracker?.markOutputOrTools();
        if (sourceNode) {
          streamedTextNodes.add(sourceNode);
        }
        res.write(JSON.stringify({ type: "text", content }) + "\n");
        return true;
      };

      try {
        for await (const event of graphStream) {
          usageCollector.handleEvent(event);
          if (clientDisconnected) break;
          const isInternalSilent =
            Boolean(event.metadata?.internalSilent) ||
            (Array.isArray(event.tags) && event.tags.includes("internal_silent"));
          if (isInternalSilent) {
            continue;
          }
          const nodeName = event.metadata?.langgraph_node;
          if (
            event.event === "on_chain_start" &&
            nodeName &&
            event.name === nodeName &&
            AGENT_NODE_META[nodeName]
          ) {
            if (!activeAgentStep || activeAgentStep.agent !== nodeName) {
              closeActiveAgentStep({ status: "done" });
              const meta = AGENT_NODE_META[nodeName];
              const stepId = `agent_${++agentStepSeq}_${nodeName}`;
              const inputObj =
                event.data?.input && typeof event.data.input === "object"
                  ? (event.data.input as Record<string, unknown>)
                  : undefined;
              const taskObj =
                inputObj?.activeSpecialistTask &&
                  typeof inputObj.activeSpecialistTask === "object"
                  ? (inputObj.activeSpecialistTask as { instruction?: unknown })
                  : undefined;
              const rawDetail =
                typeof taskObj?.instruction === "string"
                  ? taskObj.instruction.trim()
                  : undefined;
              const detail =
                rawDetail && rawDetail.length > 180
                  ? `${rawDetail.slice(0, 177)}...`
                  : rawDetail;
              activeAgentStep = {
                id: stepId,
                agent: nodeName,
                label: meta.label,
                isSubagent: meta.isSubagent,
              };
              emitAgentEvent({
                phase: "start",
                id: stepId,
                agent: nodeName,
                label: meta.label,
                isSubagent: meta.isSubagent,
                status: "running",
                ...(detail ? { detail } : {}),
                startedAt: Date.now(),
              });
            }
          }
          if (
            event.event === "on_custom_event" &&
            event.name === "llm_retry" &&
            event.data &&
            typeof event.data === "object"
          ) {
            if (!clientDisconnected && !res.writableEnded) {
              const retryMsg =
                typeof (event.data as { message?: unknown }).message === "string"
                  ? (event.data as { message: string }).message
                  : "Model unavailable, trying again...";
              res.write(
                JSON.stringify({
                  type: "status",
                  message: retryMsg,
                }) + "\n",
              );
            }
            continue;
          }
          if (
            event.event === "on_custom_event" &&
            (event.name === "webpage_subagent" || event.name === "verify_subagent") &&
            event.data &&
            typeof event.data === "object"
          ) {
            const subData = event.data as Record<string, unknown>;
            const fallbackAgent =
              event.name === "verify_subagent" ? "verifySubagent" : "webPageSubagent";
            const fallbackLabel =
              event.name === "verify_subagent" ? "Verification Subagent" : "WebPage Subagent";
            const subAgentName =
              typeof subData.agent === "string" ? subData.agent : fallbackAgent;
            const subLabel =
              typeof subData.label === "string" ? subData.label : fallbackLabel;
            const subPhase = subData.phase === "end" ? "end" : "start";
            const subRunKey =
              typeof subData.runId === "string" && subData.runId
                ? subData.runId
                : (activeAgentStep?.id ?? String(agentStepSeq));
            emitAgentEvent({
              phase: subPhase,
              id: `sub_${subAgentName}_${subRunKey}`,
              agent: subAgentName,
              label: subLabel,
              isSubagent: true,
              status: subPhase === "end" ? "done" : "running",
              ...(typeof subData.detail === "string" ? { detail: subData.detail } : {}),
              ...(typeof subData.summary === "string" ? { summary: subData.summary } : {}),
              ...(typeof subData.startedAt === "number" ? { startedAt: subData.startedAt } : {}),
              ...(typeof subData.finishedAt === "number" ? { finishedAt: subData.finishedAt } : {}),
            });
            continue;
          }
          if (
            event.event === "on_custom_event" &&
            event.name === "direct_edit_plan" &&
            event.data &&
            typeof event.data === "object"
          ) {
            const planSteps = (event.data as { steps?: unknown }).steps;
            if (Array.isArray(planSteps) && planSteps.length > 0) {
              const serialized = JSON.stringify(planSteps);
              if (serialized !== lastEmittedPlanStepsJson) {
                lastEmittedPlanStepsJson = serialized;
                res.write(
                  JSON.stringify({ type: "plan_steps", steps: planSteps }) + "\n",
                );
              }
            }
            continue;
          }
          if (
            event.event === "on_custom_event" &&
            event.name === "direct_edit_plan_text" &&
            event.data &&
            typeof event.data === "object"
          ) {
            const planText = (event.data as { text?: unknown }).text;
            if (typeof planText === "string" && planText.trim()) {
              emitText(planText);
            }
            continue;
          }
          if (event.event === "on_chat_model_stream") {
            const chunk = event.data.chunk;
            const { reasoning: explicitReasoning, rawText } =
              extractChunkReasoningAndText(chunk);
            const splitterKey = nodeName || "__default__";
            const split = rawText
              ? getSplitter(splitterKey).push(rawText)
              : { reasoning: "", text: "" };

            const reasoningOut = explicitReasoning + split.reasoning;
            const allowReasoningStream =
              resolvedLlmConfig.thinkingEnabled && nodeName !== "intentIdentifier";
            if (reasoningOut) {
              if (allowReasoningStream) {
                res.write(
                  JSON.stringify({
                    type: "reasoning",
                    content: reasoningOut,
                    ...(nodeName ? { node: nodeName } : {}),
                  }) + "\n",
                );
              } else if (!resolvedLlmConfig.thinkingEnabled) {
                suppressedReasoningChars += reasoningOut.length;
                if (nodeName) suppressedReasoningNodes.add(nodeName);
              }
            }

            if (nodeName && !STREAMING_TEXT_NODES.has(nodeName)) {
              continue;
            }

            if (split.text) {
              emitText(split.text, nodeName);
            }
          } else if (event.event === "on_chat_model_end") {
            const splitterKey = nodeName || "__default__";
            const leftover = thinkSplitters.get(splitterKey)?.flush();
            thinkSplitters.delete(splitterKey);
            if (leftover) {
              const allowReasoningStream =
                resolvedLlmConfig.thinkingEnabled && nodeName !== "intentIdentifier";
              if (leftover.reasoning) {
                if (allowReasoningStream) {
                  res.write(
                    JSON.stringify({
                      type: "reasoning",
                      content: leftover.reasoning,
                      ...(nodeName ? { node: nodeName } : {}),
                    }) + "\n",
                  );
                } else if (!resolvedLlmConfig.thinkingEnabled) {
                  suppressedReasoningChars += leftover.reasoning.length;
                  if (nodeName) suppressedReasoningNodes.add(nodeName);
                }
              }
              if (
                leftover.text &&
                (!nodeName || STREAMING_TEXT_NODES.has(nodeName))
              ) {
                emitText(leftover.text, nodeName);
              }
            }
            const canEmitTools =
              !nodeName ||
              STREAMING_TEXT_NODES.has(nodeName) ||
              nodeName === "reflectAgent" ||
              Boolean(AGENT_NODE_META[nodeName]?.isSubagent);
            if (!canEmitTools) {
              continue;
            }
            const output = event.data?.output;
            const toolCalls = Array.isArray(output?.tool_calls)
              ? output.tool_calls
              : [];
            for (const call of toolCalls) {
              const name = call?.name;
              if (
                !name ||
                name === "deliver_response" ||
                name === "delegate_to_canvas_subagents" ||
                name === "webpage_architect_decision" ||
                name === "webpage_verifier_result"
              ) {
                continue;
              }
              const callId = typeof call?.id === "string" ? call.id : undefined;
              const message = formatToolCallLog(name, call.args, nodeLabelLookup);
              const previewArgs = sanitizeToolPayloadPreview(call.args);
              logger.info(
                `[canvas-ai] tool_call node=${nodeName || "unknown"} id=${callId || "none"} name=${name} summary="${message}"`,
              );
              const currentAgentStepId = activeAgentStep?.id;
              if (callId) {
                pendingToolCalls.set(callId, {
                  name,
                  message,
                  ...(previewArgs ? { args: previewArgs } : {}),
                  ...(currentAgentStepId ? { agentStepId: currentAgentStepId } : {}),
                });
              }
              passTracker?.markOutputOrTools();
              res.write(
                JSON.stringify({
                  type: "tool_call",
                  ...(callId ? { id: callId } : {}),
                  name,
                  message,
                  ...(currentAgentStepId ? { agentStepId: currentAgentStepId } : {}),
                  ...(activeAgentStep ? { agent: activeAgentStep.agent } : {}),
                  ...(previewArgs ? { args: previewArgs } : {}),
                }) + "\n",
              );
            }
          } else if (event.event === "on_tool_start" && event.name && event.name !== "deliver_response") {
            const expandedArgs = sanitizeToolPayloadPreview(event.data?.input);
            if (expandedArgs) {
              const queue = executedArgsByToolName.get(event.name) ?? [];
              queue.push(expandedArgs);
              executedArgsByToolName.set(event.name, queue);
            }
          } else if (event.event === "on_chain_end" && nodeName === "tools") {
            const outMessages = Array.isArray(event.data?.output?.messages)
              ? event.data.output.messages
              : [];
            for (const tm of outMessages) {
              const rawCallId =
                tm && typeof tm === "object" ? getMessagePropNested(tm, "tool_call_id") : undefined;
              const callId = typeof rawCallId === "string" ? rawCallId : undefined;
              const pending = callId ? pendingToolCalls.get(callId) : undefined;
              if (callId) pendingToolCalls.delete(callId);
              const rawName =
                tm && typeof tm === "object" ? getMessagePropNested(tm, "name") : undefined;
              const name =
                (typeof rawName === "string" && rawName) ||
                pending?.name ||
                "canvas_tool";
              if (name === "deliver_response") continue;
              const expandedQueue = executedArgsByToolName.get(name);
              const executedArgs =
                expandedQueue && expandedQueue.length > 0
                  ? expandedQueue.shift()
                  : undefined;
              const toolOutputText = extractMessageTextContent(tm);
              if (name === "inspect_canvas_graph" && toolOutputText) {
                const nodeHeaderRe = /^-\s+\*\*([^*]+)\*\*\s+\[id:\s*`([^`]+)`/gm;
                let m: RegExpExecArray | null;
                while ((m = nodeHeaderRe.exec(toolOutputText)) !== null) {
                  if (m[2] && m[1] && !nodeLabelLookup.has(m[2])) {
                    nodeLabelLookup.set(m[2], m[1].trim());
                  }
                }
              }
              const finalArgs = executedArgs ?? pending?.args;
              const formattedFromFinal = finalArgs
                ? formatToolCallLog(name, finalArgs as ToolCallLogArgs, nodeLabelLookup)
                : undefined;
              const isGenericInspectFallback =
                name === "inspect_canvas_graph" &&
                formattedFromFinal === "Inspecting live canvas architecture";
              const message =
                pending?.args &&
                  "intent" in pending.args &&
                  formattedFromFinal &&
                  !isGenericInspectFallback
                  ? formattedFromFinal
                  : pending?.message ||
                  formattedFromFinal ||
                  formatToolCallLog(name, {}, nodeLabelLookup);
              const outcome = inspectToolOutcome(tm);
              const outputPreview = summarizeToolResultOutput(tm);
              const logFn = outcome.isError ? logger.error : logger.info;
              logFn(
                `[canvas-ai] tool_result id=${callId || "none"} name=${name} status=${outcome.isError ? "error" : "success"}${outcome.error ? ` error="${outcome.error}"` : ""}`,
              );
              if (!outcome.isError && !NON_MUTATION_TOOL_NAMES.has(name)) {
                emittedCanvasMutation = true;
              }
              passTracker?.markOutputOrTools();
              toolOutcomes.push({
                name,
                message,
                isError: outcome.isError,
                ...(outcome.error ? { error: outcome.error } : {}),
              });
              const resultAgentStepId = pending?.agentStepId ?? activeAgentStep?.id;
              res.write(
                JSON.stringify({
                  type: "tool_result",
                  ...(callId ? { id: callId } : {}),
                  name,
                  message,
                  status: outcome.isError ? "error" : "success",
                  ...(resultAgentStepId ? { agentStepId: resultAgentStepId } : {}),
                  ...(activeAgentStep ? { agent: activeAgentStep.agent } : {}),
                  ...(outcome.error ? { error: outcome.error } : {}),
                  ...(finalArgs ? { args: finalArgs } : {}),
                  ...(outputPreview !== undefined ? { output: outputPreview } : {}),
                }) + "\n",
              );
            }
          } else if (
            event.event === "on_chain_end" &&
            (nodeName === "canvasAgent" ||
              nodeName === "webPageAgent" ||
              nodeName === "serviceAgent" ||
              nodeName === "reflectAgent" ||
              nodeName === "verifyAgent")
          ) {
            const planSteps = event.data?.output?.directEditPlan;
            if (Array.isArray(planSteps) && planSteps.length > 0) {
              const serialized = JSON.stringify(planSteps);
              if (serialized !== lastEmittedPlanStepsJson) {
                lastEmittedPlanStepsJson = serialized;
                res.write(
                  JSON.stringify({ type: "plan_steps", steps: planSteps }) + "\n",
                );
              }
            }
            if (FALLBACK_TEXT_NODES.has(nodeName)) {
              const outMessages = event.data?.output?.messages;
              const lastOut = Array.isArray(outMessages)
                ? outMessages[outMessages.length - 1]
                : undefined;
              const rawFallback = extractMessageTextContent(lastOut);
              const fallbackText = rawFallback
                ? stripInlineThinkTags(rawFallback)
                  .replace(/<!--\s*MINI_DESIGN_CARD\s*-->/g, "")
                  .trim()
                : "";
              if (!streamedTextNodes.has(nodeName)) {
                if (fallbackText) {
                  emitText(fallbackText, nodeName);
                }
              }
            }
          } else if (
            event.event === "on_chain_end" &&
            nodeName &&
            FALLBACK_TEXT_NODES.has(nodeName)
          ) {
            const outMessages = event.data?.output?.messages;
            const lastOut = Array.isArray(outMessages)
              ? outMessages[outMessages.length - 1]
              : undefined;
            const rawFallback = extractMessageTextContent(lastOut);
            const fallbackText = rawFallback
              ? stripInlineThinkTags(rawFallback)
                .replace(/<!--\s*MINI_DESIGN_CARD\s*-->/g, "")
                .trim()
              : "";
            if (!streamedTextNodes.has(nodeName)) {
              if (fallbackText) {
                emitText(fallbackText, nodeName);
              }
            }
          } else if (event.event === "on_tool_end") {
            const lgNodeId = extractEditedLangGraphNodeId(
              event.name,
              event.data?.output,
            );
            if (lgNodeId) {
              editedLangGraphNodeId = lgNodeId;
            }
          }
          if (
            event.event === "on_chain_end" &&
            nodeName &&
            event.name === nodeName &&
            AGENT_NODE_META[nodeName] &&
            activeAgentStep?.agent === nodeName
          ) {
            const outObj =
              event.data?.output && typeof event.data.output === "object"
                ? (event.data.output as Record<string, unknown>)
                : undefined;
            const outMsgs = Array.isArray(outObj?.messages)
              ? outObj.messages
              : [];
            const lastOutMsg = outMsgs[outMsgs.length - 1];
            const hasPendingToolCalls =
              Boolean(
                lastOutMsg &&
                typeof lastOutMsg === "object" &&
                Array.isArray((lastOutMsg as { tool_calls?: unknown[] }).tool_calls) &&
                ((lastOutMsg as { tool_calls?: unknown[] }).tool_calls?.length ?? 0) > 0,
              );
            if (!hasPendingToolCalls) {
              closeActiveAgentStep(summarizeAgentCompletion(nodeName, outObj));
            }
          }
        }
        closeActiveAgentStep({ status: clientDisconnected ? "error" : "done" });
        if (!clientDisconnected && pendingToolCalls.size > 0) {
          logger.warn(
            `[canvas-ai] Flushing ${pendingToolCalls.size} unresolved pending tool call(s) at pass end`,
          );
          for (const [callId, pending] of pendingToolCalls.entries()) {
            const error = "Tool execution did not finish before the response stream ended";
            toolOutcomes.push({
              name: pending.name,
              message: pending.message,
              isError: true,
              error,
            });
            res.write(
              JSON.stringify({
                type: "tool_result",
                id: callId,
                name: pending.name,
                message: pending.message,
                status: "error",
                error,
              }) + "\n",
            );
          }
          pendingToolCalls.clear();
        }
        if (!clientDisconnected && !emittedAnyText && toolOutcomes.length > 0) {
          const failed = toolOutcomes.filter((o) => o.isError);
          const succeeded = toolOutcomes.filter((o) => !o.isError);
          if (failed.length > 0) {
            const failDetails = failed
              .slice(0, 4)
              .map((f) => `- \`${f.name}\` (${f.message}): ${f.error || "Failed"}`)
              .join("\n");
            emitText(
              `One or more canvas updates failed (${failed.length} failed, ${succeeded.length} succeeded):\n\n${failDetails}`,
            );
          } else {
            const summaryList = succeeded
              .slice(0, 6)
              .map((s) => `- ${s.message}`)
              .join("\n");
            emitText(`Completed ${succeeded.length} canvas update(s):\n\n${summaryList}`);
          }
        } else if (!clientDisconnected && !emittedAnyText && toolOutcomes.length === 0) {
          passFailed = true;
          throw new EmptyModelResponseError(
            "The AI model completed without returning a visible response. Please retry or check your model configuration.",
          );
        }
      } catch (err) {
        passFailed = true;
        throw err;
      } finally {
        closeActiveAgentStep({ status: clientDisconnected || passFailed ? "error" : "done" });
        if (suppressedReasoningChars > 0) {
          logger.info(
            `[canvas-ai] Model still emitted ${suppressedReasoningChars} reasoning chars while thinking=off (nodes=${Array.from(suppressedReasoningNodes).join(",") || "unknown"}, provider=${resolvedLlmConfig.provider}, model=${resolvedLlmConfig.model}, baseURL=${resolvedLlmConfig.baseURL ?? "default"})`,
          );
        }
        await usageCollector.flush();
      }
      return { editedLangGraphNodeId };
    };

    const inferredPendingDesign = inferPendingDesignFromMessages(messages);
    const initialPlan =
      existingPlan && existingPlan.status !== "edges_built"
        ? existingPlan
        : (inferredPendingDesign ??
          existingPlan ?? {
          content: "",
          status: "none" as const,
        });

    const heartbeatTimer = setInterval(() => {
      if (clientDisconnected || res.writableEnded) return;
      try {
        res.write('{"type":"heartbeat"}\n');
      } catch {
        clientDisconnected = true;
      }
    }, 15_000);

    let passRequirements = baseRequirements;
    let passPlan = initialPlan;
    let initialPassResult: { editedLangGraphNodeId: string | null };
    try {
      initialPassResult = await runGraphPassWithRetry({
        maxRetries: 2,
        baseDelayMs: 500,
        isDisconnected: () => clientDisconnected || res.writableEnded,
        onBeforeRetry: async (attempt, maxRetries) => {
          if (!clientDisconnected && !res.writableEnded) {
            res.write(
              JSON.stringify({
                type: "status",
                message: `Model unavailable, trying again (${attempt}/${maxRetries})...`,
                resetTrace: true,
              }) + "\n",
            );
          }
          try {
            const [latestReqs, latestPlan] = await Promise.all([
              queryWithTransientRetry("requirements.get(retry)", () =>
                client.query(api.requirements.get, {
                  projectId: typedProjectId,
                  phase: effectivePhase,
                }),
              ),
              queryWithTransientRetry("requirements.getPlan(retry)", () =>
                client.query(api.requirements.getPlan, {
                  projectId: typedProjectId,
                  phase: effectivePhase,
                }),
              ),
            ]);
            if (latestReqs) {
              passRequirements = latestReqs;
            }
            if (latestPlan && latestPlan.status !== "edges_built") {
              passPlan = latestPlan;
            }
          } catch {
            // Keep existing requirements/plan snapshot if re-fetch fails.
          }
        },
        executePass: (passTracker) =>
          runGraphPass(
            formattedMessages,
            backendCanvasState,
            passRequirements,
            passPlan,
            passTracker,
          ),
      });
    } finally {
      clearInterval(heartbeatTimer);
    }

    if (emittedCanvasMutation && !clientDisconnected) {
      const afterElements = await queryWithTransientRetry("getBackendElements(after)", () =>
        client.query(api.canvas.getBackendElements, {
          projectId: typedProjectId,
          view: "graph",
        }),
      );
      const addedNodeIds = (afterElements.nodes ?? [])
        .map((n) => n.nodeId)
        .filter((nodeId) => !beforeNodeIds.has(nodeId));

      if (addedNodeIds.length > 0 && !clientDisconnected) {
        res.write(
          JSON.stringify({
            type: "canvas_action",
            action: "run_auto_layout",
            addedNodeIds,
          }) + "\n",
        );
      }
    }
    if (
      initialPassResult.editedLangGraphNodeId &&
      !clientDisconnected
    ) {
      res.write(
        JSON.stringify({
          type: "canvas_action",
          action: "open_langgraph_studio",
          nodeId: initialPassResult.editedLangGraphNodeId,
        }) + "\n",
      );
    }
    res.end();
  } catch (error) {
    logger.error("API error:", error);
    const message = formatDetailedErrorMessage(error);
    if (!res.headersSent) {
      res
        .status(500)
        .send(`Internal Server Error: ${message}`);
    } else if (!res.writableEnded) {
      res.write(
        JSON.stringify({
          type: "error",
          message: `Internal Server Error: ${message}`,
        }) + "\n",
      );
      res.end();
    }
  }
});
