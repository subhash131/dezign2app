import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { createChatModel, getConfiguredModelInfo } from "./llmFactory";
import { recordLangChainInvokeUsage, type UsageTrackingContext } from "./usageTracker";

export async function generateCacheConfig(
  description: string,
  trackingCtx: UsageTrackingContext = {},
) {
  const { model, provider } = getConfiguredModelInfo();
  const llm = createChatModel({ temperature: 0, maxTokens: 1000, streaming: false });

  const prompt = new SystemMessage(
    `You are an expert system architecture AI. Given a description for a Redis cache, generate a structured configuration.
    
    Output JSON ONLY. No markdown, no prose.
    The JSON must contain these exact keys:
    - namespace (e.g. "user:profile")
    - keyPattern (e.g. "user:{id}")
    - ttl (e.g. "3600s" or "Never")
    - cacheStrategy ("Cache Aside", "Read Through", "Write Through", "Write Behind", "Refresh Ahead")
    - sourceOfTruth (e.g. "Postgres.users", "API", "MongoDB")
    - invalidationRules (e.g. "On profile update")
    - serialization ("JSON", "MessagePack", "ProtoBuf", "String", "Binary")
    - cacheEviction ("volatile-lru", "allkeys-lru", "volatile-lfu", "allkeys-lfu", "noeviction")
    - replication ("Standalone", "Primary/Replica", "Redis Cluster")
    - persistence ("None", "RDB", "AOF")
    - compression ("None", "gzip", "brotli", "lz4")
    - maxObjectSize (e.g. "100 KB", "1 MB")
    - payloadSchema (An array of fields, e.g. [{id: "1", name: "id", type: "string", required: true}])
    `,
  );

  const humanMessage = new HumanMessage(`Description: ${description}`);

  const startedAt = Date.now();
  let response;
  try {
    response = await llm.invoke([prompt, humanMessage]);
    await recordLangChainInvokeUsage({
      ctx: trackingCtx,
      feature: "cache_generator",
      operation: "generate_cache_config",
      defaultModel: model,
      defaultProvider: provider,
      output: response,
      latencyMs: Date.now() - startedAt,
      status: "success",
    });
  } catch (err) {
    await recordLangChainInvokeUsage({
      ctx: trackingCtx,
      feature: "cache_generator",
      operation: "generate_cache_config",
      defaultModel: model,
      defaultProvider: provider,
      latencyMs: Date.now() - startedAt,
      status: "error",
      error: err,
    });
    throw err;
  }

  try {
    const cleaned = response.content
      .toString()
      .replace(/```json|```/g, "")
      .trim();
    const parsed = JSON.parse(cleaned);

    // Ensure payloadSchema has proper structure
    if (parsed.payloadSchema && Array.isArray(parsed.payloadSchema)) {
      parsed.payloadSchema = {
        id: `schema-${Date.now()}`,
        fields: parsed.payloadSchema.map((f: { id?: string; name?: string; type?: string; required?: boolean }, i: number) => ({
          id: f.id || `field-${i}`,
          name: f.name || "field",
          type: f.type || "string",
          required: f.required !== undefined ? f.required : false,
        })),
      };
    }

    return parsed;
  } catch (error) {
    console.error("Failed to parse LLM JSON:", error);
    throw new Error("Failed to generate cache configuration.");
  }
}
