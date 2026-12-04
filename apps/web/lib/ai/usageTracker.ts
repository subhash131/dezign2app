import { ConvexHttpClient } from "convex/browser";
import { api } from "@workspace/backend/_generated/api";
import {
  type AiUsageEventInput,
  type AiUsageFeature,
  buildAiUsageEvent,
  extractUsageFromGroqSdkPayload,
} from "@workspace/backend/ai/usageUtils";

export interface WebUsageTrackingContext {
  convexUrl?: string;
  token?: string;
  projectId?: string;
  nodeId?: string;
}

export async function recordWebAiUsageEvents(
  ctx: WebUsageTrackingContext,
  events: AiUsageEventInput[],
): Promise<void> {
  if (events.length === 0) return;

  const convexUrl =
    ctx.convexUrl ||
    process.env.NEXT_PUBLIC_CONVEX_URL ||
    process.env.CONVEX_URL;
  if (!convexUrl) return;

  const client = new ConvexHttpClient(convexUrl);
  if (
    ctx.token &&
    typeof ctx.token === "string" &&
    ctx.token.includes(".") &&
    !ctx.token.startsWith("sk_")
  ) {
    client.setAuth(ctx.token);
  }

  try {
    await client.mutation(api.ai.usage.recordUsageBatch, { events });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[web/usageTracker] Failed to persist AI usage: ${msg}`);
  }
}

export async function recordGroqSdkUsage(params: {
  ctx: WebUsageTrackingContext;
  feature: AiUsageFeature;
  operation?: string;
  defaultModel: string;
  payload?: unknown;
  latencyMs?: number;
  status: "success" | "error";
  error?: unknown;
}): Promise<void> {
  const extracted =
    params.status === "success" && params.payload
      ? extractUsageFromGroqSdkPayload(params.payload)
      : null;

  const model = extracted?.model || params.defaultModel;
  const errorMessage =
    params.status === "error"
      ? params.error instanceof Error
        ? params.error.message
        : typeof params.error === "string"
          ? params.error
          : params.error
            ? String(params.error)
            : "Groq SDK call failed"
      : undefined;

  const event = buildAiUsageEvent({
    projectId: params.ctx.projectId,
    nodeId: params.ctx.nodeId,
    feature: params.feature,
    operation: params.operation,
    provider: "groq",
    model,
    promptTokens: extracted?.promptTokens ?? 0,
    completionTokens: extracted?.completionTokens ?? 0,
    totalTokens: extracted?.totalTokens ?? 0,
    cachedTokens: extracted?.cachedTokens,
    reasoningTokens: extracted?.reasoningTokens,
    latencyMs: params.latencyMs,
    status: params.status,
    errorMessage,
  });

  await recordWebAiUsageEvents(params.ctx, [event]);
}
