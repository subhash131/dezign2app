export type AiUsageFeature =
  | "canvas_ai"
  | "page_editor"
  | "code_generator"
  | "db_code_generator"
  | "cache_generator"
  | "langgraph_simulation"
  | "other";

export interface AiUsageEventInput {
  projectId?: string;
  chatId?: string;
  conversationId?: string;
  nodeId?: string;
  feature: AiUsageFeature;
  operation?: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  status: "success" | "error";
  errorMessage?: string;
  createdAt?: number;
}

export interface ExtractedTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  model?: string;
  provider?: string;
}

/**
 * Approximate USD per 1M tokens (input / output) for models used in the platform.
 * Returns undefined for unrecognized models instead of guessing.
 */
const MODEL_PRICING_USD_PER_1M: Record<
  string,
  { input: number; output: number }
> = {
  "openai/gpt-oss-20b": { input: 0.075, output: 0.3 },
  "openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
  "llama-3.1-8b-instant": { input: 0.05, output: 0.08 },
  "mixtral-8x7b-32768": { input: 0.24, output: 0.24 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
  "gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "gemini-2.0-flash": { input: 0.1, output: 0.4 },
  "gemini-1.5-flash": { input: 0.075, output: 0.3 },
  "gemini-1.5-pro": { input: 1.25, output: 5.0 },
};

export function estimateAiCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number | undefined {
  const normalized = model.trim().toLowerCase();
  const pricing = MODEL_PRICING_USD_PER_1M[normalized];
  if (!pricing) return undefined;

  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * pricing.input;
  const outputCost = (Math.max(0, completionTokens) / 1_000_000) * pricing.output;
  return Number((inputCost + outputCost).toFixed(8));
}

function asNumber(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  return val && typeof val === "object"
    ? (val as Record<string, unknown>)
    : undefined;
}

export function inferProviderFromModel(
  model?: string,
  explicitProvider?: string,
): string {
  if (explicitProvider && explicitProvider.trim().length > 0) {
    return explicitProvider.trim().toLowerCase();
  }
  const lower = (model ?? "").toLowerCase();
  if (lower.startsWith("gemini")) return "google";
  if (
    lower.includes("groq") ||
    lower.startsWith("openai/gpt-oss") ||
    lower.startsWith("llama") ||
    lower.startsWith("mixtral")
  ) {
    return "groq";
  }
  if (
    lower.startsWith("gpt-") ||
    lower.startsWith("o1") ||
    lower.startsWith("o3")
  ) {
    return "openai";
  }
  if (lower.startsWith("claude")) return "anthropic";
  return "groq";
}

export function extractUsageFromLangChainOutput(
  output: unknown,
  metadata?: Record<string, unknown>,
): ExtractedTokenUsage {
  const out = asRecord(output);
  const usageMeta = asRecord(out?.usage_metadata);
  const respMeta = asRecord(out?.response_metadata);
  const lcTokenUsage = asRecord(respMeta?.tokenUsage);
  const rawUsage = asRecord(respMeta?.usage);
  const metaUsage = asRecord(metadata?.usage);

  const promptTokens =
    asNumber(usageMeta?.input_tokens) ??
    asNumber(lcTokenUsage?.promptTokens) ??
    asNumber(rawUsage?.prompt_tokens) ??
    asNumber(metaUsage?.prompt_tokens) ??
    0;

  const completionTokens =
    asNumber(usageMeta?.output_tokens) ??
    asNumber(lcTokenUsage?.completionTokens) ??
    asNumber(rawUsage?.completion_tokens) ??
    asNumber(metaUsage?.completion_tokens) ??
    0;

  const rawTotalTokens =
    asNumber(usageMeta?.total_tokens) ??
    asNumber(lcTokenUsage?.totalTokens) ??
    asNumber(rawUsage?.total_tokens) ??
    asNumber(metaUsage?.total_tokens);

  // @langchain/groq streaming merges two chunks into response_metadata.usage
  // (`{ input_tokens, output_tokens, total_tokens }` + `{ prompt_tokens, completion_tokens, total_tokens }`),
  // which causes LangChain's _mergeDicts to double `total_tokens` to 2 * (prompt + completion).
  const sumTokens = promptTokens + completionTokens;
  const totalTokens = sumTokens > 0 ? sumTokens : (rawTotalTokens ?? 0);

  const inputDetails = asRecord(usageMeta?.input_token_details);
  const promptDetails = asRecord(rawUsage?.prompt_tokens_details);
  const cachedTokens =
    asNumber(inputDetails?.cache_read) ??
    asNumber(promptDetails?.cached_tokens);

  const outputDetails = asRecord(usageMeta?.output_token_details);
  const completionDetails = asRecord(rawUsage?.completion_tokens_details);
  const reasoningTokens =
    asNumber(outputDetails?.reasoning) ??
    asNumber(completionDetails?.reasoning_tokens);

  const model =
    (typeof respMeta?.model_name === "string" && respMeta.model_name) ||
    (typeof respMeta?.model === "string" && respMeta.model) ||
    (typeof metadata?.ls_model_name === "string" && metadata.ls_model_name) ||
    undefined;

  const explicitProvider =
    (typeof metadata?.ls_provider === "string" && metadata.ls_provider) ||
    undefined;

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    cachedTokens,
    reasoningTokens,
    model,
    provider: inferProviderFromModel(model, explicitProvider),
  };
}

export function extractUsageFromGroqSdkPayload(
  payload: unknown,
): ExtractedTokenUsage | null {
  const root = asRecord(payload);
  if (!root) return null;

  const xGroq = asRecord(root.x_groq);
  const usage = asRecord(root.usage) ?? asRecord(xGroq?.usage);
  if (!usage) return null;

  const promptTokens = asNumber(usage.prompt_tokens) ?? 0;
  const completionTokens = asNumber(usage.completion_tokens) ?? 0;
  const totalTokens =
    asNumber(usage.total_tokens) ?? promptTokens + completionTokens;

  const promptDetails = asRecord(usage.prompt_tokens_details);
  const completionDetails = asRecord(usage.completion_tokens_details);

  const model = typeof root.model === "string" ? root.model : undefined;

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    cachedTokens: asNumber(promptDetails?.cached_tokens),
    reasoningTokens: asNumber(completionDetails?.reasoning_tokens),
    model,
    provider: "groq",
  };
}

export function buildAiUsageEvent(
  params: Omit<AiUsageEventInput, "estimatedCostUsd"> & {
    estimatedCostUsd?: number;
  },
): AiUsageEventInput {
  const estimatedCostUsd =
    params.estimatedCostUsd ??
    estimateAiCostUsd(params.model, params.promptTokens, params.completionTokens);

  return {
    ...params,
    estimatedCostUsd,
    createdAt: params.createdAt ?? Date.now(),
  };
}

export interface StreamUsageContext {
  projectId?: string;
  chatId?: string;
  conversationId?: string;
  nodeId?: string;
  feature: AiUsageFeature;
  defaultModel: string;
  defaultProvider?: string;
}

export interface LangGraphStreamEventLike {
  event: string;
  run_id?: string;
  metadata?: Record<string, unknown>;
  data?: {
    output?: unknown;
    error?: unknown;
  };
}

export function createLangGraphStreamUsageCollector(ctx: StreamUsageContext) {
  const runStartTimes = new Map<string, number>();
  const collected: AiUsageEventInput[] = [];

  const handleEvent = (event: LangGraphStreamEventLike) => {
    const runId = event.run_id;
    const nodeName =
      typeof event.metadata?.langgraph_node === "string"
        ? event.metadata.langgraph_node
        : undefined;

    if (event.event === "on_chat_model_start") {
      if (runId) {
        runStartTimes.set(runId, Date.now());
      }
      return;
    }

    if (event.event === "on_chat_model_end") {
      const startedAt = runId ? runStartTimes.get(runId) : undefined;
      if (runId) runStartTimes.delete(runId);

      const extracted = extractUsageFromLangChainOutput(
        event.data?.output,
        event.metadata,
      );
      const model = extracted.model || ctx.defaultModel;
      const provider =
        extracted.provider ||
        ctx.defaultProvider ||
        inferProviderFromModel(model);

      collected.push(
        buildAiUsageEvent({
          projectId: ctx.projectId,
          chatId: ctx.chatId,
          conversationId: ctx.conversationId,
          nodeId: ctx.nodeId,
          feature: ctx.feature,
          operation: nodeName,
          provider,
          model,
          promptTokens: extracted.promptTokens,
          completionTokens: extracted.completionTokens,
          totalTokens: extracted.totalTokens,
          cachedTokens: extracted.cachedTokens,
          reasoningTokens: extracted.reasoningTokens,
          latencyMs: startedAt !== undefined ? Date.now() - startedAt : undefined,
          status: "success",
        }),
      );
      return;
    }

    if (event.event === "on_chat_model_error") {
      const startedAt = runId ? runStartTimes.get(runId) : undefined;
      if (runId) runStartTimes.delete(runId);

      const model =
        (typeof event.metadata?.ls_model_name === "string" &&
          event.metadata.ls_model_name) ||
        ctx.defaultModel;
      const provider =
        (typeof event.metadata?.ls_provider === "string" &&
          event.metadata.ls_provider) ||
        ctx.defaultProvider ||
        inferProviderFromModel(model);
      const err = event.data?.error;
      const errorMessage =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : err
              ? String(err)
              : "Chat model error";

      collected.push(
        buildAiUsageEvent({
          projectId: ctx.projectId,
          chatId: ctx.chatId,
          conversationId: ctx.conversationId,
          nodeId: ctx.nodeId,
          feature: ctx.feature,
          operation: nodeName,
          provider,
          model,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          latencyMs: startedAt !== undefined ? Date.now() - startedAt : undefined,
          status: "error",
          errorMessage,
        }),
      );
    }
  };

  const drainEvents = (): AiUsageEventInput[] => {
    const out = [...collected];
    collected.length = 0;
    return out;
  };

  return {
    handleEvent,
    drainEvents,
  };
}
