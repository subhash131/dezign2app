import { BaseMessage, AIMessage, HumanMessage, SystemMessage, ToolMessage, isAIMessage } from "@langchain/core/messages";
import { dispatchCustomEvent } from "@langchain/core/callbacks/dispatch";
import { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { logger } from "@workspace/logger";
import { z } from "zod";
import { SupportedChatModel } from "../llmFactory";
import { stripInlineThinkTags } from "../reasoningStream";

const TOOL_CHOICE_NONE_ERROR_RE = /tool choice is none|model called a tool/i;
const TOOL_CALL_ARGS_ERROR_RE =
  /failed to parse tool call arguments as json|tool_use_failed|failed to call a function|tool call validation failed|invalid arguments in call to tool|repair failed to produce valid json|unexpected end of json input/i;
const CONTEXT_LENGTH_ERROR_RE =
  /context length|prompt is longer than|maximum context|too many tokens|context_length_exceeded|reduce the length/i;
const NON_RETRYABLE_AUTH_ERROR_RE =
  /\b(?:401|403)\b|invalid[\s_-]*api[\s_-]*key|insufficient[\s_-]*quota|authentication|unauthorized|forbidden|permission denied|billing/i;
const TRANSIENT_NETWORK_ERROR_RE =
  /\b(?:terminated|fetch failed|econnreset|etimedout|econnrefused|epipe|enotfound|ehostunreach|enetunreach|socket hang up|premature close|und_err_socket|und_err_body_timeout|und_err_headers_timeout|other side closed|network\s*(?:error|connection)|connection\s*(?:reset|closed|terminated)|stream\s*(?:ended|aborted|terminated))\b/i;
const TRANSIENT_MODEL_UNAVAILABLE_RE =
  /\b(?:429|502|503|504)\b|rate[\s_-]*limit|too many requests|service unavailable|model(?: is)?(?: currently)? unavailable|temporarily unavailable|overloaded|capacity|bad gateway|gateway timeout|server_error/i;
const TRANSIENT_HTTP_STATUS_CODES = new Set([429, 502, 503, 504]);

export interface LlmRetryEventPayload {
  operationName: string;
  attempt: number;
  maxRetries: number;
  message: string;
  reason?: string;
}

async function emitLlmRetryEventSafe(
  payload: LlmRetryEventPayload,
  config?: RunnableConfig,
): Promise<void> {
  try {
    await dispatchCustomEvent("llm_retry", payload, config);
  } catch {
    // Non-LangGraph callback environments (e.g. unit tests) may not have a callback manager.
  }
}

function readErrorStatusCode(err: unknown): number | undefined {
  if (!err || typeof err !== "object") return undefined;
  const rec = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  const raw = rec.status ?? rec.statusCode ?? rec.response?.status;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
}

export function isTransientModelOrNetworkError(
  err: unknown,
  config?: RunnableConfig,
): boolean {
  if (config?.signal?.aborted) return false;
  const msg = extractErrorMessage(err);
  if (
    TOOL_CHOICE_NONE_ERROR_RE.test(msg) ||
    TOOL_CALL_ARGS_ERROR_RE.test(msg) ||
    CONTEXT_LENGTH_ERROR_RE.test(msg) ||
    NON_RETRYABLE_AUTH_ERROR_RE.test(msg)
  ) {
    return false;
  }
  if (err instanceof Error && err.name === "AbortError" && !TRANSIENT_NETWORK_ERROR_RE.test(msg)) {
    return false;
  }
  const statusCode = readErrorStatusCode(err);
  if (statusCode !== undefined && TRANSIENT_HTTP_STATUS_CODES.has(statusCode)) {
    return true;
  }
  return TRANSIENT_NETWORK_ERROR_RE.test(msg) || TRANSIENT_MODEL_UNAVAILABLE_RE.test(msg);
}

async function invokeWithTransientRetry<T>(
  operationName: string,
  fn: () => Promise<T>,
  config?: RunnableConfig,
  maxRetries = 2,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientModelOrNetworkError(err, config)) {
        throw err;
      }
      attempt += 1;
      const delayMs = 350 * attempt;
      const reason = extractErrorMessage(err);
      logger.warn(
        `[${operationName}] Model unavailable or transient stream error (attempt ${attempt}/${maxRetries}), retrying in ${delayMs}ms: ${reason}`,
      );
      await emitLlmRetryEventSafe(
        {
          operationName,
          attempt,
          maxRetries,
          message: `Model unavailable, trying again (${attempt}/${maxRetries})...`,
          reason,
        },
        config,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

const deliverResponseFallbackTool = tool(
  async ({ content }: { content: string }) => content,
  {
    name: "deliver_response",
    description: "Deliver the final plain-text or JSON response.",
    schema: z.object({
      content: z.string().describe("The full response text or JSON string."),
    }),
  },
);

function stripToolLogNoise(raw: BaseMessage["content"]): string {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
  return text
    .replace(/<!--\s*(?:MINI_DESIGN_CARD|PLAN_STEPS:[\s\S]*?|AGENT_TRACE:[\s\S]*?)\s*-->/g, "")
    .split("\n")
    .filter(
      (line) =>
        !/^\s*\*?(?:🔧\s*Tool used:|⏳\s*Tool running:|❌\s*Tool failed:)/i.test(line) &&
        !/API request failed \(\d+\)|Tool choice is none/i.test(line),
    )
    .join("\n")
    .trim();
}

export function getMessageToolCalls(
  message: BaseMessage | undefined,
): NonNullable<AIMessage["tool_calls"]> {
  if (message && isAIMessage(message) && Array.isArray(message.tool_calls)) {
    return message.tool_calls;
  }
  return [];
}

export const sanitizeMessages = (messages: BaseMessage[]) => {
  return messages
    .filter((m) => m.type !== "tool")
    .map((m) => {
      if (m instanceof AIMessage || m.type === "ai") {
        const cleaned = stripToolLogNoise(m.content);
        const hasToolCalls =
          "tool_calls" in m &&
          Array.isArray(m.tool_calls) &&
          m.tool_calls.length > 0;
        if (
          hasToolCalls ||
          cleaned !== (typeof m.content === "string" ? m.content : "")
        ) {
          return new AIMessage(cleaned || "(System design updated)");
        }
      }
      return m;
    });
};

/**
 * Keeps up to `maxPriorTextTurns` sanitized non-tool messages from before the
 * latest HumanMessage, preserves the current turn's tool-call chains intact,
 * and compacts oversized older ToolMessage payloads from earlier turns in the
 * same run (since live canvas state is injected in the system prompt).
 */
export function sliceCurrentTurnMessages(
  messages: BaseMessage[],
  maxPriorTextTurns = 4,
): BaseMessage[] {
  let lastHumanIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.type === "human") {
      lastHumanIdx = i;
      break;
    }
  }

  if (lastHumanIdx === -1) {
    return sanitizeMessages(messages).slice(-maxPriorTextTurns);
  }

  const priorHistory =
    lastHumanIdx > 0
      ? sanitizeMessages(messages.slice(0, lastHumanIdx)).slice(-maxPriorTextTurns)
      : [];

  const currentTurn = messages.slice(lastHumanIdx);

  // Find index of the latest AI message with tool calls so we keep the most recent tool batch verbatim
  let lastToolCallAiIdx = -1;
  for (let i = currentTurn.length - 1; i >= 0; i--) {
    const msg = currentTurn[i];
    if (msg && msg.type === "ai" && getMessageToolCalls(msg).length > 0) {
      lastToolCallAiIdx = i;
      break;
    }
  }

  const compactedTurn = currentTurn.map((msg, idx) => {
    if (msg.type === "tool") {
      const limit = idx < lastToolCallAiIdx ? 350 : 1600;
      const contentStr =
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content ?? "");
      if (contentStr.length > limit) {
        const tm = msg as ToolMessage;
        return new ToolMessage({
          content: `${contentStr.slice(0, limit)}... [truncated; see Live Canvas State]`,
          tool_call_id: tm.tool_call_id,
          name: tm.name,
        });
      }
    }
    return msg;
  });

  return [...priorHistory, ...compactedTurn];
}

const QUERY_TOOL_NAMES = new Set([
  "query_canvas_nodes",
  "get_node_details",
  "traverse_canvas_graph",
]);

function withPreservedLatestHuman(
  messages: BaseMessage[],
  sliced: BaseMessage[],
): BaseMessage[] {
  if (sliced.some((m) => m.type === "human")) return sliced;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.type === "human") {
      return [m, ...sliced];
    }
  }
  return sliced;
}

/**
 * Slices messages for a single specialist dispatch so it NEVER inherits raw
 * `ToolMessage` / `tool_calls` chains from earlier specialists in the same turn.
 * - Fresh dispatch (`lastMsg.type !== "tool"`): returns sanitized text turns only (+ latest HumanMessage).
 * - Tool-loop continuation (`lastMsg.type === "tool"`): preserves only the active
 *   specialist's tool-call chain back to the preceding text AIMessage or HumanMessage.
 */
export function sliceCurrentSpecialistMessages(
  messages: BaseMessage[],
  maxPriorTextTurns = 4,
): BaseMessage[] {
  const lastMsg = messages[messages.length - 1];
  if (!lastMsg || lastMsg.type !== "tool") {
    const recent = sanitizeMessages(messages).slice(-maxPriorTextTurns);
    return withPreservedLatestHuman(messages, recent);
  }

  let chainStart = messages.length - 1;
  while (chainStart > 0) {
    const prev = messages[chainStart - 1];
    if (!prev) break;
    if (prev.type === "tool") {
      chainStart -= 1;
      continue;
    }
    if (prev.type === "ai" && getMessageToolCalls(prev).length > 0) {
      chainStart -= 1;
      continue;
    }
    break;
  }

  const prefix = messages.slice(0, chainStart);
  const priorHistory = withPreservedLatestHuman(
    prefix,
    chainStart > 0 ? sanitizeMessages(prefix).slice(-maxPriorTextTurns) : [],
  );
  const activeChain = messages.slice(chainStart).map((msg) => {
    if (msg.type === "tool") {
      const tm = msg as ToolMessage;
      const limit = tm.name && QUERY_TOOL_NAMES.has(tm.name) ? 6000 : 1600;
      const contentStr =
        typeof msg.content === "string"
          ? msg.content
          : JSON.stringify(msg.content ?? "");
      if (contentStr.length > limit) {
        return new ToolMessage({
          content: `${contentStr.slice(0, limit)}... [truncated; use get_node_details if needed]`,
          tool_call_id: tm.tool_call_id,
          name: tm.name,
        });
      }
    }
    return msg;
  });
  return [...priorHistory, ...activeChain];
}

function compactMessagesForContextOverflow(messages: BaseMessage[], maxSystemChars = 6000): BaseMessage[] {
  const systemHead = messages[0]?.type === "system" ? [messages[0]] : [];
  const restMessages = messages[0]?.type === "system" ? messages.slice(1) : messages;
  const trimmedSystem = systemHead.map((sys) => {
    const raw = typeof sys.content === "string" ? sys.content : JSON.stringify(sys.content ?? "");
    if (raw.length <= maxSystemChars) return sys;
    const canvasIdx = raw.indexOf("Current Canvas State:");
    if (canvasIdx !== -1) {
      const head = raw.slice(0, Math.min(1800, canvasIdx));
      const tail = raw.slice(canvasIdx);
      const remaining = Math.max(800, maxSystemChars - head.length);
      return new SystemMessage(
        `${head}\n...\n${tail.slice(0, remaining)}${tail.length > remaining ? "\n... [canvas truncated]" : ""}`,
      );
    }
    return new SystemMessage(`${raw.slice(0, maxSystemChars)}... [truncated]`);
  });

  const compactTail = sanitizeMessages(restMessages)
    .slice(-4)
    .map((m) => {
      const raw = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
      if (raw.length <= 1200) return m;
      const truncated = `${raw.slice(0, 1200)}... [truncated]`;
      return m.type === "ai" ? new AIMessage(truncated) : m;
    });

  return [...trimmedSystem, ...compactTail];
}

function extractVisibleMessageText(msg: BaseMessage | undefined): string {
  if (!msg) return "";
  if (typeof msg.content === "string") {
    return stripInlineThinkTags(msg.content).trim();
  }
  if (Array.isArray(msg.content)) {
    const joined = msg.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const rec = part as Record<string, unknown>;
          if (rec.type === "text" && typeof rec.text === "string") {
            return rec.text;
          }
        }
        return "";
      })
      .join("");
    return stripInlineThinkTags(joined).trim();
  }
  return "";
}

function readFinishReason(msg: BaseMessage | undefined): string | undefined {
  if (!msg || !("response_metadata" in msg)) return undefined;
  const meta = msg.response_metadata;
  if (!meta || typeof meta !== "object") return undefined;
  const reason = (meta as Record<string, unknown>).finish_reason;
  return typeof reason === "string" ? reason : undefined;
}

function extractSilentToolContent(msg: BaseMessage | undefined): AIMessage | null {
  const silentCalls = getMessageToolCalls(msg);
  const firstSilentArgs = silentCalls[0]?.args;
  if (
    firstSilentArgs &&
    typeof firstSilentArgs === "object" &&
    typeof (firstSilentArgs as Record<string, unknown>).content === "string" &&
    String((firstSilentArgs as Record<string, unknown>).content).trim()
  ) {
    return new AIMessage(String((firstSilentArgs as Record<string, unknown>).content));
  }
  return null;
}

function logEmptyTextResponseDiag(context: string, msg: BaseMessage | undefined): void {
  if (!msg) return;
  const toolCalls = getMessageToolCalls(msg);
  const kwargs =
    "additional_kwargs" in msg && msg.additional_kwargs && typeof msg.additional_kwargs === "object"
      ? (msg.additional_kwargs as Record<string, unknown>)
      : undefined;
  logger.warn(
    `[${context}] Model returned empty visible text (toolCalls=${toolCalls.length}, finishReason=${readFinishReason(msg) ?? "unknown"}, kwargsKeys=${kwargs ? Object.keys(kwargs).join(",") : "none"})`,
  );
}

/**
 * Invokes an unbound LLM for text/JSON generation with automatic recovery if models
 * like Groq `openai/gpt-oss-20b` hallucinate a tool call under `tool_choice: none`
 * or return an empty visible response.
 */
export async function invokeTextOnlyLLM(
  llm: SupportedChatModel,
  messages: BaseMessage[],
  config?: RunnableConfig,
): Promise<BaseMessage> {
  const plainReminder = new SystemMessage(
    "Output ONLY plain text (or JSON if explicitly requested). Never emit function calls or tool syntax.",
  );

  const runDeliverFallback = async (cleanedHistory: BaseMessage[]): Promise<BaseMessage> => {
    if (!llm.bindTools) {
      return new AIMessage("");
    }
    const fallbackModel = llm.bindTools([deliverResponseFallbackTool]);
    const toolRes = await invokeWithTransientRetry(
      "invokeTextOnlyLLM(deliverResponse)",
      () =>
        fallbackModel.invoke(
          [plainReminder, ...cleanedHistory],
          config
            ? {
                tags: config.tags,
                metadata: config.metadata,
              }
            : undefined,
        ),
      config,
    );
    const firstCall = toolRes.tool_calls?.[0];
    if (firstCall && firstCall.args && typeof firstCall.args.content === "string") {
      return new AIMessage(firstCall.args.content);
    }
    return new AIMessage(
      typeof toolRes.content === "string"
        ? toolRes.content
        : JSON.stringify(toolRes.content ?? ""),
    );
  };

  try {
    const initial = await invokeWithTransientRetry(
      "invokeTextOnlyLLM",
      () => llm.invoke(messages, config),
      config,
    );
    if (extractVisibleMessageText(initial)) {
      return initial;
    }

    logEmptyTextResponseDiag("invokeTextOnlyLLM", initial);
    const initialSilentContent = extractSilentToolContent(initial);
    if (initialSilentContent) {
      return initialSilentContent;
    }

    const cleanedHistory = sanitizeMessages(messages);
    let hadSilentToolCalls = getMessageToolCalls(initial).length > 0;
    const maxEmptyRetries = 2;

    for (let emptyAttempt = 1; emptyAttempt <= maxEmptyRetries && !config?.signal?.aborted; emptyAttempt += 1) {
      await emitLlmRetryEventSafe(
        {
          operationName: "invokeTextOnlyLLM(emptyRetry)",
          attempt: emptyAttempt,
          maxRetries: maxEmptyRetries,
          message: `Model unavailable, trying again (${emptyAttempt}/${maxEmptyRetries})...`,
        },
        config,
      );

      if (hadSilentToolCalls && llm.bindTools) {
        const delivered = await runDeliverFallback(cleanedHistory);
        if (extractVisibleMessageText(delivered)) {
          return delivered;
        }
        continue;
      }

      const retryMessages =
        emptyAttempt === 1
          ? [plainReminder, ...cleanedHistory]
          : [
              ...compactMessagesForContextOverflow([plainReminder, ...cleanedHistory], 4500),
              new HumanMessage(
                "Your previous response contained no visible text. Reply concisely in plain text now.",
              ),
            ];

      try {
        const retryRes = await invokeWithTransientRetry(
          `invokeTextOnlyLLM(emptyRetry-${emptyAttempt})`,
          () => llm.invoke(retryMessages, config),
          config,
        );
        if (extractVisibleMessageText(retryRes)) {
          return retryRes;
        }
        const retrySilentContent = extractSilentToolContent(retryRes);
        if (retrySilentContent) {
          return retrySilentContent;
        }
        hadSilentToolCalls ||= getMessageToolCalls(retryRes).length > 0;
        logEmptyTextResponseDiag(`invokeTextOnlyLLM(emptyRetry-${emptyAttempt})`, retryRes);
      } catch (retryErr) {
        const retryMsg = extractErrorMessage(retryErr);
        if (!TOOL_CHOICE_NONE_ERROR_RE.test(retryMsg)) {
          throw retryErr;
        }
        if (llm.bindTools) {
          hadSilentToolCalls = true;
        }
      }
    }

    return initial;
  } catch (err) {
    const msg = extractErrorMessage(err);
    if (CONTEXT_LENGTH_ERROR_RE.test(msg)) {
      logger.warn(`[invokeTextOnlyLLM] Context length exceeded; retrying with compacted history: ${msg}`);
      return await invokeWithTransientRetry(
        "invokeTextOnlyLLM(compact)",
        () => llm.invoke(compactMessagesForContextOverflow(messages, 4500), config),
        config,
      );
    }
    if (!TOOL_CHOICE_NONE_ERROR_RE.test(msg)) {
      throw err;
    }

    // Retry 1: reinforce plain-text-only constraint with sanitized non-tool history
    const cleanedHistory = sanitizeMessages(messages);
    try {
      return await invokeWithTransientRetry(
        "invokeTextOnlyLLM(plainReminder)",
        () => llm.invoke([plainReminder, ...cleanedHistory], config),
        config,
      );
    } catch (retryErr) {
      const retryMsg = extractErrorMessage(retryErr);
      if (!TOOL_CHOICE_NONE_ERROR_RE.test(retryMsg) || !llm.bindTools) {
        throw retryErr;
      }

      // Retry 2: bind a single `deliver_response` sink tool without streaming callbacks
      // so `deliver_response` chunks aren't leaked as canvas tool_call logs.
      return await runDeliverFallback(cleanedHistory);
    }
  }
}

const STRUCTURED_OUTPUT_UNSUPPORTED_RE =
  /response_format|json_schema|structured.?output|tool.?choice|not supported|invalid parameter|unsupported/i;

function extractRawTextFromMessage(raw: unknown): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  if (typeof raw === "object" && "content" in raw) {
    const c = (raw as { content?: unknown }).content;
    return typeof c === "string" ? c : JSON.stringify(c ?? "");
  }
  return JSON.stringify(raw);
}

function trySafeParseJsonText<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  rawText: string,
): z.infer<TSchema> | null {
  try {
    const cleaned = rawText.replace(/```json|```/g, "").trim();
    const jsonText = cleaned.match(/\{[\s\S]*\}/)?.[0] ?? cleaned;
    const parsed = JSON.parse(jsonText);
    const validated = schema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

/**
 * Invokes an LLM using native LangChain `withStructuredOutput(schema, ...)`
 * (`jsonSchema` first, falling back to `functionCalling` if the endpoint rejects
 * `response_format`, and gracefully handling plain-text/test-stub LLMs).
 */
export async function invokeStructuredOutputLLM<TSchema extends z.ZodTypeAny>(
  llm: SupportedChatModel,
  schema: TSchema,
  messages: BaseMessage[],
  config?: RunnableConfig,
  options?: { name?: string },
): Promise<{ parsed: z.infer<TSchema> | null; rawText: string }> {
  type StructuredCapableModel = SupportedChatModel & {
    withStructuredOutput?: (
      outputSchema: TSchema,
      cfg?: Record<string, unknown>,
    ) => { invoke: (input: BaseMessage[], cfg?: RunnableConfig) => Promise<unknown> };
  };

  const structuredFn = (llm as StructuredCapableModel).withStructuredOutput;
  if (typeof structuredFn === "function") {
    const methods: Array<"jsonSchema" | "functionCalling"> = [
      "jsonSchema",
      "functionCalling",
    ];
    for (const method of methods) {
      try {
        const runnable = structuredFn.call(llm, schema, {
          ...(options?.name ? { name: options.name } : {}),
          method,
          ...(method === "jsonSchema" ? { strict: false } : {}),
          includeRaw: true,
        });
        const res = (await invokeWithTransientRetry(
          `invokeStructuredOutputLLM(${method})`,
          () => runnable.invoke(messages, config),
          config,
        )) as
          | { raw?: BaseMessage; parsed?: unknown }
          | Record<string, unknown>
          | null;

        if (res && typeof res === "object" && ("parsed" in res || "raw" in res)) {
          const rawText = extractRawTextFromMessage(res.raw);
          if (res.parsed !== null && res.parsed !== undefined) {
            const checked = schema.safeParse(res.parsed);
            if (checked.success) {
              return { parsed: checked.data, rawText };
            }
          }
          const fromText = rawText ? trySafeParseJsonText(schema, rawText) : null;
          return { parsed: fromText, rawText };
        }

        const direct = schema.safeParse(res);
        return {
          parsed: direct.success ? direct.data : null,
          rawText: res ? JSON.stringify(res) : "",
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (CONTEXT_LENGTH_ERROR_RE.test(msg)) {
          logger.warn(`[invokeStructuredOutputLLM] Context length exceeded; compacting: ${msg}`);
          const fallbackMsg = await invokeTextOnlyLLM(llm, messages, config);
          const rawText = extractRawTextFromMessage(fallbackMsg);
          return { parsed: trySafeParseJsonText(schema, rawText), rawText };
        }
        if (STRUCTURED_OUTPUT_UNSUPPORTED_RE.test(msg)) {
          logger.warn(`[invokeStructuredOutputLLM] ${method} unsupported by provider, trying fallback: ${msg}`);
          continue;
        }
        break;
      }
    }
  }

  const response = await invokeTextOnlyLLM(llm, messages, config);
  const rawText = extractRawTextFromMessage(response);
  return {
    parsed: trySafeParseJsonText(schema, rawText),
    rawText,
  };
}

const CORE_RECOVERY_TOOL_NAMES = new Set([
  "inspect_canvas_graph",
  "upsert_service",
  "upsert_service_endpoint",
  "upsert_endpoint_pipeline_steps",
  "upsert_langgraph_invoke_step",
  "upsert_database_and_entity",
  "upsert_entity_db_operation",
  "upsert_db_ref",
  "add_web_page_action",
  "remove_web_page_action",
  "remove_web_page_component",
  "rename_web_page_action",
  "upsert_web_page_section",
  "connect_graph_nodes",
  "patch_node_data",
  "remove_graph_element",
]);

type BoundToolsList = Parameters<NonNullable<SupportedChatModel["bindTools"]>>[0];
type BoundToolItem = BoundToolsList[number];

function readBoundToolName(toolItem: BoundToolItem): string {
  if ("name" in toolItem && typeof toolItem.name === "string") {
    return toolItem.name;
  }
  if (
    "function" in toolItem &&
    toolItem.function &&
    typeof toolItem.function === "object" &&
    "name" in toolItem.function &&
    typeof toolItem.function.name === "string"
  ) {
    return toolItem.function.name;
  }
  return "";
}

function selectReducedCoreTools(
  tools: BoundToolsList,
  messages: BaseMessage[],
  preferFlatPageAction = false,
): BoundToolsList {
  const latestHuman = [...messages].reverse().find((m) => m.type === "human");
  const text =
    typeof latestHuman?.content === "string"
      ? latestHuman.content.toLowerCase()
      : "";
  const isFrontendActionRequest = /\b(page|webpage|layout|section|component|action|button|form|invoke)\b/.test(
    text,
  );
  const droppedForFrontend = new Set([
    "upsert_database_and_entity",
    "upsert_entity_db_operation",
    "upsert_db_ref",
  ]);
  const filtered = tools.filter((t) => {
    const name = readBoundToolName(t);
    if (!CORE_RECOVERY_TOOL_NAMES.has(name)) return false;
    if (isFrontendActionRequest && droppedForFrontend.has(name)) return false;
    if (
      !isFrontendActionRequest &&
      (name === "upsert_web_page_section" ||
        name === "add_web_page_action" ||
        name === "remove_web_page_action" ||
        name === "remove_web_page_component" ||
        name === "rename_web_page_action")
    ) {
      return false;
    }
    if (preferFlatPageAction && name === "upsert_web_page_section") return false;
    return true;
  });
  return filtered.slice(0, 8);
}

function bindToolsSequential(
  llm: SupportedChatModel,
  tools: Parameters<NonNullable<SupportedChatModel["bindTools"]>>[0],
) {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }
  try {
    return (
      llm.bindTools as (
        t: typeof tools,
        opts?: Record<string, unknown>,
      ) => ReturnType<NonNullable<SupportedChatModel["bindTools"]>>
    )(tools, { parallel_tool_calls: false });
  } catch {
    return llm.bindTools(tools);
  }
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    let causeDetail = "";
    if (err.cause instanceof Error) {
      const causeCode = (err.cause as { code?: unknown }).code;
      causeDetail = ` (cause: ${causeCode ? `[${String(causeCode)}] ` : ""}${err.cause.message})`;
    } else if (err.cause && typeof err.cause === "object") {
      const c = err.cause as { code?: unknown; message?: unknown };
      const parts = [
        c.code ? `[${String(c.code)}]` : "",
        typeof c.message === "string" ? c.message : "",
      ]
        .filter(Boolean)
        .join(" ");
      causeDetail = parts ? ` (cause: ${parts})` : "";
    } else if (typeof err.cause === "string") {
      causeDetail = ` (cause: ${err.cause})`;
    }
    return `${err.message}${causeDetail}`;
  }
  if (err && typeof err === "object") {
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

/**
 * Invokes a tool-bound LLM with automatic retry/recovery when providers like Groq or Ollama
 * fail to parse oversized or malformed tool-call JSON arguments.
 */
export async function invokeWithToolsRecovery(
  llm: SupportedChatModel,
  tools: Parameters<NonNullable<SupportedChatModel["bindTools"]>>[0],
  messages: BaseMessage[],
  config?: RunnableConfig,
): Promise<BaseMessage> {
  if (!llm.bindTools) {
    throw new Error("Configured LLM model does not support tool calling.");
  }

  const boundNames = tools.map(readBoundToolName).filter(Boolean);
  logger.info(
    `[invokeWithToolsRecovery] Invoking model with ${tools.length} tool(s) (messages=${messages.length}): [${boundNames.slice(0, 10).join(", ")}${boundNames.length > 10 ? ", ..." : ""}]`,
  );

  const model = llm.bindTools(tools);
  try {
    let res = await invokeWithTransientRetry(
      "invokeWithToolsRecovery",
      () => model.invoke(messages, config),
      config,
    );
    let outCalls = getMessageToolCalls(res);
    const maxEmptyToolRetries = 2;
    const emptyNudge = new HumanMessage(
      "Your previous response returned no visible text and no tool calls. Call the appropriate tool(s) now, or reply concisely in plain text.",
    );
    for (
      let emptyAttempt = 1;
      emptyAttempt <= maxEmptyToolRetries &&
      !config?.signal?.aborted &&
      outCalls.length === 0 &&
      !extractVisibleMessageText(res);
      emptyAttempt += 1
    ) {
      logEmptyTextResponseDiag("invokeWithToolsRecovery", res);
      const delayMs = 300 * emptyAttempt;
      logger.warn(
        `[invokeWithToolsRecovery] Empty response with no tool calls (attempt ${emptyAttempt}/${maxEmptyToolRetries}), retrying in ${delayMs}ms`,
      );
      await emitLlmRetryEventSafe(
        {
          operationName: "invokeWithToolsRecovery",
          attempt: emptyAttempt,
          maxRetries: maxEmptyToolRetries,
          message: `Model unavailable, trying again (${emptyAttempt}/${maxEmptyToolRetries})...`,
        },
        config,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const useCompactedSequential = emptyAttempt >= 2;
      const coreTools = useCompactedSequential
        ? selectReducedCoreTools(tools, messages, true)
        : [];
      const retryTools =
        useCompactedSequential && coreTools.length > 0 && coreTools.length < tools.length
          ? coreTools
          : tools;
      const retryModel = useCompactedSequential
        ? bindToolsSequential(llm, retryTools)
        : model;
      const baseRetryMessages =
        useCompactedSequential && (readFinishReason(res) === "length" || messages.length > 6)
          ? compactMessagesForContextOverflow(messages, 5500)
          : messages;
      res = await invokeWithTransientRetry(
        `invokeWithToolsRecovery(emptyRetry-${emptyAttempt})`,
        () => retryModel.invoke([...baseRetryMessages, emptyNudge], config),
        config,
      );
      outCalls = getMessageToolCalls(res);
    }
    logger.info(
      `[invokeWithToolsRecovery] Initial invoke succeeded (toolCalls=${outCalls.length}: ${outCalls.map((c) => c.name).join(", ") || "none"})`,
    );
    return res;
  } catch (err) {
    const msg = extractErrorMessage(err);
    logger.warn(
      `[invokeWithToolsRecovery] Initial invoke threw error (matchesArgsRegex=${TOOL_CALL_ARGS_ERROR_RE.test(msg)}, matchesContextRegex=${CONTEXT_LENGTH_ERROR_RE.test(msg)}): ${msg}`,
    );
    if (CONTEXT_LENGTH_ERROR_RE.test(msg)) {
      const coreTools = selectReducedCoreTools(tools, messages, true);
      const reducedTools =
        coreTools.length > 0 && coreTools.length < tools.length
          ? coreTools
          : tools.slice(0, 8);
      logger.warn(
        `[invokeWithToolsRecovery] Context overflow recovery with ${reducedTools.length} tool(s)`,
      );
      const reducedModel = bindToolsSequential(llm, reducedTools);
      return await reducedModel.invoke(
        compactMessagesForContextOverflow(messages),
        config,
      );
    }
    if (!TOOL_CALL_ARGS_ERROR_RE.test(msg)) {
      throw err;
    }

    const isSchemaValidationErr =
      /did not match schema|missing properties|tool call validation failed/i.test(msg);
    const failedSectionJson = /upsert_web_page_section/i.test(msg);
    const recoveryDirective = new SystemMessage(
      isSchemaValidationErr
        ? `IMPORTANT RECOVERY: Your previous tool call failed parameter schema validation (${msg.slice(0, 400)}). ` +
        "Fix every missing or invalid parameter to match the tool schema exactly (for example, include `name` and `type` on every `pipelineSteps[]` item, emit ONLY ONE tool call at a time, and keep arguments valid compact JSON)."
        : failedSectionJson
          ? "IMPORTANT RECOVERY: Your previous `upsert_web_page_section` call failed JSON argument parsing (truncated/nested JSON). " +
          "Use the flat `add_web_page_action` tool instead (`webPageNodeId`, `sectionId`, `actionName`, `event`, `buttonLabel`, `method`, `route`, `serviceNodeId`, `endpointId`) with compact single-line JSON and ONLY ONE tool call at a time."
          : "IMPORTANT RECOVERY: Your previous tool call failed JSON argument parsing (oversized payload or malformed JSON). " +
          "Call ONLY ONE tool at a time with strictly valid, compact single-line JSON: omit verbose optional fields like `businessLogic`, `summary`, and `description`, " +
          "and split large batches into smaller calls (e.g., max 4–5 tables per `upsert_database_and_entity` call, or 1 endpoint per call).",
    );

    const retryTools = failedSectionJson
      ? selectReducedCoreTools(tools, messages, true)
      : tools;
    const effectiveRetryTools = retryTools.length > 0 ? retryTools : tools;
    logger.warn(
      `[invokeWithToolsRecovery] Retry 1 (sequential, failedSectionJson=${failedSectionJson}) with tools: [${effectiveRetryTools.map(readBoundToolName).join(", ")}]`,
    );
    const sequentialModel = bindToolsSequential(llm, effectiveRetryTools);
    const systemHead = messages[0]?.type === "system" ? [messages[0]] : [];
    const restMessages = messages[0]?.type === "system" ? messages.slice(1) : messages;

    try {
      return await sequentialModel.invoke(
        [...systemHead, recoveryDirective, ...restMessages],
        config,
      );
    } catch (retryErr) {
      const retryMsg = extractErrorMessage(retryErr);
      logger.warn(
        `[invokeWithToolsRecovery] Retry 1 failed (matchesArgsRegex=${TOOL_CALL_ARGS_ERROR_RE.test(retryMsg)}): ${retryMsg}`,
      );
      if (!TOOL_CALL_ARGS_ERROR_RE.test(retryMsg)) {
        throw retryErr;
      }

      const compactHistory = sanitizeMessages(restMessages).slice(-6);
      logger.warn(
        `[invokeWithToolsRecovery] Retry 2 (compactHistory=${compactHistory.length} msgs)...`,
      );
      try {
        return await sequentialModel.invoke(
          [...systemHead, recoveryDirective, ...compactHistory],
          config,
        );
      } catch (retry2Err) {
        const retry2Msg = extractErrorMessage(retry2Err);
        logger.warn(
          `[invokeWithToolsRecovery] Retry 2 failed (matchesArgsRegex=${TOOL_CALL_ARGS_ERROR_RE.test(retry2Msg)}): ${retry2Msg}`,
        );
        if (!TOOL_CALL_ARGS_ERROR_RE.test(retry2Msg)) {
          throw retry2Err;
        }

        const coreTools = selectReducedCoreTools(
          tools,
          messages,
          failedSectionJson,
        );
        const reducedTools =
          coreTools.length > 0 && coreTools.length < tools.length
            ? coreTools
            : tools.slice(0, 8);
        logger.warn(
          `[invokeWithToolsRecovery] Retry 3 (reducedTools=[${reducedTools.map(readBoundToolName).join(", ")}])...`,
        );
        const reducedModel = bindToolsSequential(llm, reducedTools);
        try {
          return await reducedModel.invoke(
            [...systemHead, recoveryDirective, ...compactHistory.slice(-2)],
            config,
          );
        } catch (retry3Err) {
          const retry3Msg = extractErrorMessage(retry3Err);
          logger.error(
            `[invokeWithToolsRecovery] Retry 3 failed (matchesArgsRegex=${TOOL_CALL_ARGS_ERROR_RE.test(retry3Msg)}): ${retry3Msg}`,
          );
          if (!TOOL_CALL_ARGS_ERROR_RE.test(retry3Msg)) {
            throw retry3Err;
          }
          return new AIMessage(
            "I could not format that tool call cleanly for the current canvas update. Please try again or split the request into smaller steps (for example, add the server first, then add its endpoint).",
          );
        }
      }
    }
  }
}
