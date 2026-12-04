import { v } from "convex/values";
import { mutation, query, MutationCtx } from "../_generated/server";
import { Doc } from "../_generated/dataModel";
import { aiUsageEventInputValidator } from "../schema/aiUsage";
import { isUserAuthorizedForOrg } from "../auth_guards";

type UsageEventInput = {
  projectId?: string;
  chatId?: string;
  conversationId?: string;
  nodeId?: string;
  feature:
    | "canvas_ai"
    | "page_editor"
    | "code_generator"
    | "db_code_generator"
    | "cache_generator"
    | "langgraph_simulation"
    | "other";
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
};

async function insertUsageEvents(
  ctx: MutationCtx,
  events: UsageEventInput[],
) {
  if (events.length === 0) return [];

  const identity = await ctx.auth.getUserIdentity();
  const projectCache = new Map<string, Doc<"projects"> | null>();

  const resolveProject = async (rawProjectId?: string) => {
    if (!rawProjectId) return null;
    if (projectCache.has(rawProjectId)) {
      return projectCache.get(rawProjectId) ?? null;
    }
    const normalizedId = ctx.db.normalizeId("projects", rawProjectId);
    const project = normalizedId ? await ctx.db.get(normalizedId) : null;
    projectCache.set(rawProjectId, project);
    return project;
  };

  const insertedIds = [];
  const now = Date.now();

  for (const ev of events) {
    const project = await resolveProject(ev.projectId);
    const userId = identity?.subject ?? project?.createdBy ?? "anonymous";
    const organizationId =
      project?.organizationId ??
      (typeof identity?.org_id === "string" && identity.org_id.length > 0
        ? identity.org_id
        : "personal");

    const id = await ctx.db.insert("ai_usage_events", {
      userId,
      userEmail: identity?.email,
      organizationId,
      projectId: ev.projectId,
      chatId: ev.chatId,
      conversationId: ev.conversationId,
      nodeId: ev.nodeId,
      feature: ev.feature,
      operation: ev.operation,
      provider: ev.provider,
      model: ev.model,
      promptTokens: Math.max(0, Math.round(ev.promptTokens)),
      completionTokens: Math.max(0, Math.round(ev.completionTokens)),
      totalTokens: Math.max(0, Math.round(ev.totalTokens)),
      cachedTokens:
        ev.cachedTokens !== undefined
          ? Math.max(0, Math.round(ev.cachedTokens))
          : undefined,
      reasoningTokens:
        ev.reasoningTokens !== undefined
          ? Math.max(0, Math.round(ev.reasoningTokens))
          : undefined,
      estimatedCostUsd: ev.estimatedCostUsd,
      latencyMs:
        ev.latencyMs !== undefined
          ? Math.max(0, Math.round(ev.latencyMs))
          : undefined,
      status: ev.status,
      errorMessage: ev.errorMessage?.slice(0, 500),
      createdAt: ev.createdAt ?? now,
    });
    insertedIds.push(id);
  }

  return insertedIds;
}

export const recordUsage = mutation({
  args: aiUsageEventInputValidator,
  handler: async (ctx, args) => {
    const [id] = await insertUsageEvents(ctx, [args]);
    return id ?? null;
  },
});

export const recordUsageBatch = mutation({
  args: {
    events: v.array(aiUsageEventInputValidator),
  },
  handler: async (ctx, args) => {
    return await insertUsageEvents(ctx, args.events);
  },
});

function summarizeUsageEvents(events: Doc<"ai_usage_events">[]) {
  let totalCalls = 0;
  let successfulCalls = 0;
  let failedCalls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let cachedTokens = 0;
  let reasoningTokens = 0;
  let estimatedCostUsd = 0;
  let latencySum = 0;
  let latencyCount = 0;

  const byFeature: Record<
    string,
    {
      calls: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  > = {};

  const byModel: Record<
    string,
    {
      provider: string;
      calls: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  > = {};

  for (const ev of events) {
    totalCalls += 1;
    if (ev.status === "success") successfulCalls += 1;
    else failedCalls += 1;

    promptTokens += ev.promptTokens;
    completionTokens += ev.completionTokens;
    totalTokens += ev.totalTokens;
    cachedTokens += ev.cachedTokens ?? 0;
    reasoningTokens += ev.reasoningTokens ?? 0;
    estimatedCostUsd += ev.estimatedCostUsd ?? 0;

    if (typeof ev.latencyMs === "number") {
      latencySum += ev.latencyMs;
      latencyCount += 1;
    }

    const feat = byFeature[ev.feature] ?? {
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    feat.calls += 1;
    feat.promptTokens += ev.promptTokens;
    feat.completionTokens += ev.completionTokens;
    feat.totalTokens += ev.totalTokens;
    feat.estimatedCostUsd += ev.estimatedCostUsd ?? 0;
    byFeature[ev.feature] = feat;

    const modelKey = `${ev.provider}:${ev.model}`;
    const mod = byModel[modelKey] ?? {
      provider: ev.provider,
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    mod.calls += 1;
    mod.promptTokens += ev.promptTokens;
    mod.completionTokens += ev.completionTokens;
    mod.totalTokens += ev.totalTokens;
    mod.estimatedCostUsd += ev.estimatedCostUsd ?? 0;
    byModel[modelKey] = mod;
  }

  return {
    totalCalls,
    successfulCalls,
    failedCalls,
    promptTokens,
    completionTokens,
    totalTokens,
    cachedTokens,
    reasoningTokens,
    estimatedCostUsd,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    byFeature,
    byModel,
    recentEvents: events.slice(0, 25),
  };
}

export const getMyUsageSummary = query({
  args: {
    organizationId: v.optional(v.string()),
    sinceMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const since = args.sinceMs ?? Date.now() - 30 * 24 * 60 * 60 * 1000;

    if (args.organizationId && args.organizationId !== "personal") {
      const authorized = await isUserAuthorizedForOrg(
        ctx,
        identity.subject,
        args.organizationId,
        typeof identity.org_id === "string" ? identity.org_id : undefined,
      );
      if (!authorized) {
        return null;
      }

      const orgEvents = await ctx.db
        .query("ai_usage_events")
        .withIndex("by_org", (q) =>
          q.eq("organizationId", args.organizationId!).gte("createdAt", since),
        )
        .order("desc")
        .take(500);

      return summarizeUsageEvents(orgEvents);
    }

    const userEvents = await ctx.db
      .query("ai_usage_events")
      .withIndex("by_user", (q) =>
        q.eq("userId", identity.subject).gte("createdAt", since),
      )
      .order("desc")
      .take(500);

    return summarizeUsageEvents(userEvents);
  },
});

export const getProjectUsageSummary = query({
  args: {
    projectId: v.id("projects"),
    sinceMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(args.projectId);
    if (!project) return null;

    if (project.organizationId) {
      const authorized = await isUserAuthorizedForOrg(
        ctx,
        identity.subject,
        project.organizationId,
        typeof identity.org_id === "string" ? identity.org_id : undefined,
      );
      if (!authorized && project.createdBy !== identity.subject) {
        return null;
      }
    } else if (project.createdBy !== identity.subject) {
      return null;
    }

    const since = args.sinceMs ?? Date.now() - 30 * 24 * 60 * 60 * 1000;
    const events = await ctx.db
      .query("ai_usage_events")
      .withIndex("by_project", (q) =>
        q.eq("projectId", args.projectId).gte("createdAt", since),
      )
      .order("desc")
      .take(500);

    return summarizeUsageEvents(events);
  },
});
