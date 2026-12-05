import { defineTable } from "convex/server";
import { v } from "convex/values";

export const aiUsageFeatureValidator = v.union(
  v.literal("canvas_ai"),
  v.literal("page_editor"),
  v.literal("code_generator"),
  v.literal("db_code_generator"),
  v.literal("cache_generator"),
  v.literal("langgraph_simulation"),
  v.literal("other"),
);

export const aiUsageEventInputValidator = v.object({
  projectId: v.optional(v.string()),
  chatId: v.optional(v.string()),
  conversationId: v.optional(v.string()),
  nodeId: v.optional(v.string()),
  feature: aiUsageFeatureValidator,
  operation: v.optional(v.string()),
  provider: v.string(),
  model: v.string(),
  promptTokens: v.number(),
  completionTokens: v.number(),
  totalTokens: v.number(),
  cachedTokens: v.optional(v.number()),
  reasoningTokens: v.optional(v.number()),
  estimatedCostUsd: v.optional(v.number()),
  latencyMs: v.optional(v.number()),
  status: v.union(v.literal("success"), v.literal("error")),
  errorMessage: v.optional(v.string()),
  createdAt: v.optional(v.number()),
});

export const aiUsageTables = {
  ai_usage_events: defineTable({
    userId: v.string(),
    userEmail: v.optional(v.string()),
    organizationId: v.string(),
    projectId: v.optional(v.string()),
    chatId: v.optional(v.string()),
    conversationId: v.optional(v.string()),
    nodeId: v.optional(v.string()),
    feature: aiUsageFeatureValidator,
    operation: v.optional(v.string()),
    provider: v.string(),
    model: v.string(),
    promptTokens: v.number(),
    completionTokens: v.number(),
    totalTokens: v.number(),
    cachedTokens: v.optional(v.number()),
    reasoningTokens: v.optional(v.number()),
    estimatedCostUsd: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    status: v.union(v.literal("success"), v.literal("error")),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_user", ["userId", "createdAt"])
    .index("by_org", ["organizationId", "createdAt"])
    .index("by_project", ["projectId", "createdAt"])
    .index("by_feature", ["feature", "createdAt"]),

  ai_usage_user_model_totals: defineTable({
    userId: v.string(),
    userEmail: v.optional(v.string()),
    provider: v.string(),
    model: v.string(),
    totalCalls: v.number(),
    successfulCalls: v.number(),
    failedCalls: v.number(),
    promptTokens: v.number(),
    completionTokens: v.number(),
    totalTokens: v.number(),
    cachedTokens: v.number(),
    reasoningTokens: v.number(),
    estimatedCostUsd: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_model", ["userId", "model"])
    .index("by_user_provider_model", ["userId", "provider", "model"]),

  ai_usage_model_totals: defineTable({
    provider: v.string(),
    model: v.string(),
    totalCalls: v.number(),
    successfulCalls: v.number(),
    failedCalls: v.number(),
    promptTokens: v.number(),
    completionTokens: v.number(),
    totalTokens: v.number(),
    cachedTokens: v.number(),
    reasoningTokens: v.number(),
    estimatedCostUsd: v.number(),
    updatedAt: v.number(),
  })
    .index("by_model", ["model"])
    .index("by_provider_model", ["provider", "model"]),
};
