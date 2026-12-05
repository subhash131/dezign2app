import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import {
  type AiUsageEventInput,
  type AiUsageFeature,
  type LangGraphStreamEventLike,
  buildAiUsageEvent,
  createLangGraphStreamUsageCollector,
  extractUsageFromLangChainOutput,
  inferProviderFromModel,
} from "@workspace/backend/ai/usageUtils";

export interface UsageTrackingContext {
  convexUrl?: string;
  token?: string;
  projectId?: string;
  chatId?: string;
  conversationId?: string;
  nodeId?: string;
}

function resolveConvexClient(ctx: UsageTrackingContext): ConvexHttpClient | null {
  const url = ctx.convexUrl || process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) return null;

  const client = new ConvexHttpClient(url);
  if (
    ctx.token &&
    typeof ctx.token === "string" &&
    ctx.token.includes(".") &&
    !ctx.token.startsWith("sk_")
  ) {
    client.setAuth(ctx.token);
  }
  return client;
}

export async function persistUsageEvents(
  ctx: UsageTrackingContext,
  events: AiUsageEventInput[],
): Promise<void> {
  if (events.length === 0) return;
  const client = resolveConvexClient(ctx);
  if (!client) return;

  try {
    await client.mutation(api.ai.usage.recordUsageBatch, { events });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[usageTracker] Failed to persist ${events.length} AI usage event(s): ${msg}`);
  }
}

export async function recordLangChainInvokeUsage(params: {
  ctx: UsageTrackingContext;
  feature: AiUsageFeature;
  operation?: string;
  defaultModel: string;
  defaultProvider?: string;
  output?: unknown;
  latencyMs?: number;
  status: "success" | "error";
  error?: unknown;
}): Promise<void> {
  const { ctx, feature, operation, defaultModel, defaultProvider, output, latencyMs, status, error } = params;

  const extracted =
    status === "success" && output
      ? extractUsageFromLangChainOutput(output)
      : { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  const model = extracted.model || defaultModel;
  const provider =
    defaultProvider || extracted.provider || inferProviderFromModel(model);

  const errorMessage =
    status === "error"
      ? error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : error
            ? String(error)
            : "LLM call failed"
      : undefined;

  const event = buildAiUsageEvent({
    projectId: ctx.projectId,
    chatId: ctx.chatId,
    conversationId: ctx.conversationId,
    nodeId: ctx.nodeId,
    feature,
    operation,
    provider,
    model,
    promptTokens: extracted.promptTokens,
    completionTokens: extracted.completionTokens,
    totalTokens: extracted.totalTokens,
    cachedTokens: extracted.cachedTokens,
    reasoningTokens: extracted.reasoningTokens,
    latencyMs,
    status,
    errorMessage,
  });

  await persistUsageEvents(ctx, [event]);
}

export function createRequestUsageCollector(params: {
  ctx: UsageTrackingContext;
  feature: AiUsageFeature;
  defaultModel: string;
  defaultProvider?: string;
}) {
  const collector = createLangGraphStreamUsageCollector({
    projectId: params.ctx.projectId,
    chatId: params.ctx.chatId,
    conversationId: params.ctx.conversationId,
    nodeId: params.ctx.nodeId,
    feature: params.feature,
    defaultModel: params.defaultModel,
    defaultProvider: params.defaultProvider,
  });

  const handleEvent = (event: LangGraphStreamEventLike) => {
    collector.handleEvent(event);
  };

  const flush = async () => {
    const events = collector.drainEvents().map((ev) =>
      params.defaultProvider
        ? { ...ev, provider: params.defaultProvider }
        : ev,
    );
    if (events.length > 0) {
      await persistUsageEvents(params.ctx, events);
    }
  };

  return {
    handleEvent,
    flush,
  };
}

export interface UserModelUsageTotal {
  _id: string;
  userId: string;
  userEmail?: string;
  provider: string;
  model: string;
  totalCalls: number;
  successfulCalls: number;
  failedCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedTokens: number;
  reasoningTokens: number;
  estimatedCostUsd: number;
  updatedAt: number;
}

/**
 * Fetches the summed AI token usage per model for the authenticated user.
 */
export async function getUserModelUsage(
  ctx: UsageTrackingContext,
  model?: string,
): Promise<UserModelUsageTotal[]> {
  const client = resolveConvexClient(ctx);
  if (!client) return [];

  try {
    return (await client.query(api.ai.usage.getMyUsageByModel, {
      model,
    })) as UserModelUsageTotal[];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[usageTracker] Failed to query user model usage: ${msg}`);
    return [];
  }
}
