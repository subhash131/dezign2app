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

type UsageTotalsBucket = {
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
};

function createEmptyTotalsBucket(provider: string, model: string): UsageTotalsBucket {
  return {
    provider,
    model,
    totalCalls: 0,
    successfulCalls: 0,
    failedCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    reasoningTokens: 0,
    estimatedCostUsd: 0,
  };
}

function accumulateTotals(
  bucket: UsageTotalsBucket,
  metrics: {
    status: "success" | "error";
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    cachedTokens?: number;
    reasoningTokens?: number;
    estimatedCostUsd: number;
  },
) {
  bucket.totalCalls += 1;
  if (metrics.status === "success") bucket.successfulCalls += 1;
  else bucket.failedCalls += 1;
  bucket.promptTokens += metrics.promptTokens;
  bucket.completionTokens += metrics.completionTokens;
  bucket.totalTokens += metrics.totalTokens;
  bucket.cachedTokens += metrics.cachedTokens ?? 0;
  bucket.reasoningTokens += metrics.reasoningTokens ?? 0;
  bucket.estimatedCostUsd += metrics.estimatedCostUsd;
}

function buildMergedTotalsPatch(
  existing: UsageTotalsBucket | null,
  delta: UsageTotalsBucket,
  now: number,
) {
  return {
    totalCalls: (existing?.totalCalls ?? 0) + delta.totalCalls,
    successfulCalls: (existing?.successfulCalls ?? 0) + delta.successfulCalls,
    failedCalls: (existing?.failedCalls ?? 0) + delta.failedCalls,
    promptTokens: (existing?.promptTokens ?? 0) + delta.promptTokens,
    completionTokens: (existing?.completionTokens ?? 0) + delta.completionTokens,
    totalTokens: (existing?.totalTokens ?? 0) + delta.totalTokens,
    cachedTokens: (existing?.cachedTokens ?? 0) + delta.cachedTokens,
    reasoningTokens: (existing?.reasoningTokens ?? 0) + delta.reasoningTokens,
    estimatedCostUsd: Number(
      ((existing?.estimatedCostUsd ?? 0) + delta.estimatedCostUsd).toFixed(8),
    ),
    updatedAt: now,
  };
}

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
  const totalsByUserModel = new Map<
    string,
    UsageTotalsBucket & { userId: string; userEmail?: string }
  >();
  const totalsByModel = new Map<string, UsageTotalsBucket>();

  for (const ev of events) {
    const project = await resolveProject(ev.projectId);
    const userId = identity?.subject ?? project?.createdBy ?? "anonymous";
    const organizationId =
      project?.organizationId ??
      (typeof identity?.org_id === "string" && identity.org_id.length > 0
        ? identity.org_id
        : "personal");

    const promptTokens = Math.max(0, Math.round(ev.promptTokens));
    const completionTokens = Math.max(0, Math.round(ev.completionTokens));
    const totalTokens = Math.max(0, Math.round(ev.totalTokens));
    const cachedTokens =
      ev.cachedTokens !== undefined
        ? Math.max(0, Math.round(ev.cachedTokens))
        : undefined;
    const reasoningTokens =
      ev.reasoningTokens !== undefined
        ? Math.max(0, Math.round(ev.reasoningTokens))
        : undefined;
    const estimatedCostUsd = ev.estimatedCostUsd ?? 0;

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
      promptTokens,
      completionTokens,
      totalTokens,
      cachedTokens,
      reasoningTokens,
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

    const metrics = {
      status: ev.status,
      promptTokens,
      completionTokens,
      totalTokens,
      cachedTokens,
      reasoningTokens,
      estimatedCostUsd,
    };

    const userModelKey = `${userId}\0${ev.provider}\0${ev.model}`;
    const userModelAgg = totalsByUserModel.get(userModelKey) ?? {
      userId,
      userEmail: identity?.email,
      ...createEmptyTotalsBucket(ev.provider, ev.model),
    };
    accumulateTotals(userModelAgg, metrics);
    if (!userModelAgg.userEmail && identity?.email) {
      userModelAgg.userEmail = identity.email;
    }
    totalsByUserModel.set(userModelKey, userModelAgg);

    const modelKey = `${ev.provider}\0${ev.model}`;
    const modelAgg =
      totalsByModel.get(modelKey) ??
      createEmptyTotalsBucket(ev.provider, ev.model);
    accumulateTotals(modelAgg, metrics);
    totalsByModel.set(modelKey, modelAgg);
  }

  for (const agg of totalsByUserModel.values()) {
    const existing = await ctx.db
      .query("ai_usage_user_model_totals")
      .withIndex("by_user_provider_model", (q) =>
        q
          .eq("userId", agg.userId)
          .eq("provider", agg.provider)
          .eq("model", agg.model),
      )
      .first();

    const merged = buildMergedTotalsPatch(existing, agg, now);
    if (existing) {
      await ctx.db.patch(existing._id, {
        userEmail: agg.userEmail ?? existing.userEmail,
        ...merged,
      });
    } else {
      await ctx.db.insert("ai_usage_user_model_totals", {
        userId: agg.userId,
        userEmail: agg.userEmail,
        provider: agg.provider,
        model: agg.model,
        ...merged,
      });
    }
  }

  for (const agg of totalsByModel.values()) {
    const existing = await ctx.db
      .query("ai_usage_model_totals")
      .withIndex("by_provider_model", (q) =>
        q.eq("provider", agg.provider).eq("model", agg.model),
      )
      .first();

    const merged = buildMergedTotalsPatch(existing, agg, now);
    if (existing) {
      await ctx.db.patch(existing._id, merged);
    } else {
      await ctx.db.insert("ai_usage_model_totals", {
        provider: agg.provider,
        model: agg.model,
        ...merged,
      });
    }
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

export const getMyUsageByModel = query({
  args: {
    model: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const rows = args.model
      ? await ctx.db
          .query("ai_usage_user_model_totals")
          .withIndex("by_user_model", (q) =>
            q.eq("userId", identity.subject).eq("model", args.model!),
          )
          .collect()
      : await ctx.db
          .query("ai_usage_user_model_totals")
          .withIndex("by_user", (q) => q.eq("userId", identity.subject))
          .collect();

    return rows.sort((a, b) => b.totalTokens - a.totalTokens);
  },
});

export const getModelUsageTotals = query({
  args: {
    model: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const rows = args.model
      ? await ctx.db
          .query("ai_usage_model_totals")
          .withIndex("by_model", (q) => q.eq("model", args.model!))
          .collect()
      : await ctx.db.query("ai_usage_model_totals").collect();

    return rows.sort((a, b) => b.totalTokens - a.totalTokens);
  },
});
