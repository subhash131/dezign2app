import { defineTable } from "convex/server";
import { v } from "convex/values";

export const aiConnectionTables = {
  user_ai_connections: defineTable({
    userId: v.string(),
    name: v.string(),
    provider: v.string(),
    category: v.union(v.literal("local"), v.literal("cloud")),
    baseURL: v.string(),
    encryptedApiKey: v.optional(v.string()),
    apiKeyHint: v.optional(v.string()),
    hasApiKey: v.boolean(),
    defaultModel: v.string(),
    fastModel: v.optional(v.string()),
    lastCheckedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),
};
