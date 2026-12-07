import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";

const VAULT_KEY_DOMAIN_PREFIX = "dezign2app:ai-connections-vault:v1:";

async function getAiVaultKey(): Promise<CryptoKey> {
  const rawSecret =
    process.env.AI_SECRETS_MASTER_KEY ||
    process.env.WORKFLOW_SECRETS_MASTER_KEY ||
    process.env.BETTER_AUTH_SECRET;

  if (!rawSecret) {
    throw new ConvexError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "AI_SECRETS_MASTER_KEY (or WORKFLOW_SECRETS_MASTER_KEY / BETTER_AUTH_SECRET) is not configured in Convex environment variables.",
    });
  }

  const encoder = new TextEncoder();
  const keyMaterial = encoder.encode(`${VAULT_KEY_DOMAIN_PREFIX}${rawSecret}`);
  const hash = await crypto.subtle.digest("SHA-256", keyMaterial);

  return await crypto.subtle.importKey(
    "raw",
    hash,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptAiApiKey(plainText: string): Promise<string> {
  const key = await getAiVaultKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainText);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded,
  );

  const combined = new Uint8Array(iv.length + encrypted.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(encrypted), iv.length);

  return btoa(String.fromCharCode(...combined));
}

export async function decryptAiApiKey(encryptedBase64: string): Promise<string> {
  try {
    const key = await getAiVaultKey();
    const combined = new Uint8Array(
      atob(encryptedBase64)
        .split("")
        .map((c) => c.charCodeAt(0)),
    );

    const iv = combined.slice(0, 12);
    const data = combined.slice(12);

    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      data,
    );

    return new TextDecoder().decode(decrypted);
  } catch (err) {
    console.error("[ai/connections] Failed to decrypt API key:", err);
    throw new ConvexError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "Failed to decrypt saved API key. Please re-enter the API key in AI Model settings.",
    });
  }
}

export function maskApiKeyHint(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) {
    return "••••••••";
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export const list = query({
  args: {},
  async handler(ctx) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return [];
    }

    const docs = await ctx.db
      .query("user_ai_connections")
      .withIndex("by_user", (q) => q.eq("userId", identity.subject))
      .order("desc")
      .collect();

    return docs.map((doc) => ({
      _id: doc._id,
      name: doc.name,
      provider: doc.provider,
      category: doc.category,
      baseURL: doc.baseURL,
      defaultModel: doc.defaultModel,
      fastModel: doc.fastModel,
      hasApiKey: doc.hasApiKey,
      apiKeyHint: doc.apiKeyHint,
      lastCheckedAt: doc.lastCheckedAt,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    }));
  },
});

export const upsert = mutation({
  args: {
    connectionId: v.optional(v.id("user_ai_connections")),
    name: v.string(),
    provider: v.string(),
    category: v.union(v.literal("local"), v.literal("cloud")),
    baseURL: v.string(),
    apiKey: v.optional(v.string()),
    clearApiKey: v.optional(v.boolean()),
    defaultModel: v.string(),
    fastModel: v.optional(v.string()),
    lastCheckedAt: v.optional(v.number()),
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Sign in to save AI model connections.",
      });
    }

    const name = args.name.trim();
    const provider = args.provider.trim().toLowerCase();
    const baseURL = args.baseURL.trim().replace(/\/+$/, "");
    const defaultModel = args.defaultModel.trim();
    const fastModel = args.fastModel?.trim() || undefined;
    const rawKey = args.apiKey?.trim();

    if (!name || !provider || !baseURL || !defaultModel) {
      throw new ConvexError({
        code: "INVALID_ARGUMENT",
        message: "Connection name, provider, endpoint URL, and model ID are required.",
      });
    }

    const now = Date.now();

    if (args.connectionId) {
      const existing = await ctx.db.get(args.connectionId);
      if (!existing || existing.userId !== identity.subject) {
        throw new ConvexError({
          code: "NOT_FOUND",
          message: "AI connection not found.",
        });
      }

      let encryptedApiKey = existing.encryptedApiKey;
      let apiKeyHint = existing.apiKeyHint;
      let hasApiKey = existing.hasApiKey;

      if (args.clearApiKey) {
        encryptedApiKey = undefined;
        apiKeyHint = undefined;
        hasApiKey = false;
      } else if (rawKey) {
        encryptedApiKey = await encryptAiApiKey(rawKey);
        apiKeyHint = maskApiKeyHint(rawKey);
        hasApiKey = true;
      }

      await ctx.db.patch(existing._id, {
        name,
        provider,
        category: args.category,
        baseURL,
        encryptedApiKey,
        apiKeyHint,
        hasApiKey,
        defaultModel,
        fastModel,
        ...(args.lastCheckedAt !== undefined
          ? { lastCheckedAt: args.lastCheckedAt }
          : {}),
        updatedAt: now,
      });

      return {
        id: existing._id,
        hasApiKey,
        apiKeyHint,
      };
    }

    const encryptedApiKey = rawKey ? await encryptAiApiKey(rawKey) : undefined;
    const apiKeyHint = rawKey ? maskApiKeyHint(rawKey) : undefined;
    const hasApiKey = Boolean(encryptedApiKey);

    const id = await ctx.db.insert("user_ai_connections", {
      userId: identity.subject,
      name,
      provider,
      category: args.category,
      baseURL,
      encryptedApiKey,
      apiKeyHint,
      hasApiKey,
      defaultModel,
      fastModel,
      lastCheckedAt: args.lastCheckedAt,
      createdAt: now,
      updatedAt: now,
    });

    return {
      id,
      hasApiKey,
      apiKeyHint,
    };
  },
});

export const remove = mutation({
  args: {
    connectionId: v.id("user_ai_connections"),
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Not authenticated",
      });
    }

    const existing = await ctx.db.get(args.connectionId);
    if (!existing) return;

    if (existing.userId !== identity.subject) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Not authorized to remove this AI connection.",
      });
    }

    await ctx.db.delete(args.connectionId);
  },
});

export const resolveForExecution = query({
  args: {
    connectionId: v.id("user_ai_connections"),
  },
  async handler(ctx, args) {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new ConvexError({
        code: "UNAUTHORIZED",
        message: "Authentication required to use saved AI connections.",
      });
    }

    const doc = await ctx.db.get(args.connectionId);
    if (!doc || doc.userId !== identity.subject) {
      throw new ConvexError({
        code: "NOT_FOUND",
        message: "Saved AI connection not found.",
      });
    }

    const apiKey =
      doc.hasApiKey && doc.encryptedApiKey
        ? await decryptAiApiKey(doc.encryptedApiKey)
        : undefined;

    return {
      _id: doc._id,
      provider: doc.provider,
      category: doc.category,
      baseURL: doc.baseURL,
      model: doc.defaultModel,
      fastModel: doc.fastModel,
      apiKey,
    };
  },
});
