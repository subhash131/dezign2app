import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAICompletions } from "@langchain/openai";
import { inferProviderFromModel } from "@workspace/backend/ai/usageUtils";

let apiKeyIndex = 0;

export type SupportedChatModel = BaseChatModel;

export type AiModelRole = "router" | "chat" | "verifier" | "planner" | "builder";

export interface CreateChatModelOptions {
  temperature?: number;
  maxTokens?: number;
  streaming?: boolean;
  streamUsage?: boolean;
  role?: AiModelRole;
  model?: string;
  apiKey?: string;
  baseURL?: string;
}

export interface TieredChatModels {
  router: SupportedChatModel;
  chat: SupportedChatModel;
  verifier: SupportedChatModel;
  planner: SupportedChatModel;
  builder: SupportedChatModel;
}

export interface ResolvedLlmConfig {
  provider: string;
  baseURL?: string;
  model: string;
  fastModel: string;
  apiKeys: string[];
  streamUsage: boolean;
}

const FAST_ROLES = new Set<AiModelRole>(["router", "chat", "verifier"]);
const DEFAULT_GROQ_BASE_URL = "https://api.groq.com/openai/v1";

function splitKeys(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function normalizeBaseUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/\/+$/, "");
}

function inferProviderFromBaseUrl(baseURL?: string): string | undefined {
  if (!baseURL) return undefined;
  try {
    const parsed = new URL(baseURL);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("groq.com")) return "groq";
    if (host.includes("openai.com")) return "openai";
    if (host.includes("openrouter.ai")) return "openrouter";
    if (host === "api.x.ai" || host.endsWith(".x.ai")) return "xai";
    if (host.includes("generativelanguage.googleapis.com")) return "google";
    if (host.includes("anthropic.com")) return "anthropic";
    if (host.includes("together.xyz")) return "together";
    if (host.includes("deepseek.com")) return "deepseek";
    if (host.includes("fireworks.ai")) return "fireworks";
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0"
    ) {
      return parsed.port === "11434" ? "ollama" : "local";
    }
    return host;
  } catch {
    return undefined;
  }
}

/**
 * Resolves generic OpenAI-compatible LLM configuration from environment variables,
 * with backward-compatible fallbacks for OPENAI_* and legacy GROQ_* variables.
 */
export function resolveLlmConfig(
  env: Record<string, string | undefined> = process.env,
): ResolvedLlmConfig {
  const genericKeys = splitKeys(env.LLM_API_KEY);
  const openaiKeys = splitKeys(env.OPENAI_API_KEY);
  const groqKeys = splitKeys(env.GROQ_API_KEY);

  let keySource: "llm" | "openai" | "groq" | "none" = "none";
  let apiKeys: string[] = [];

  if (genericKeys.length > 0) {
    apiKeys = genericKeys;
    keySource = "llm";
  } else if (openaiKeys.length > 0) {
    apiKeys = openaiKeys;
    keySource = "openai";
  } else if (groqKeys.length > 0) {
    apiKeys = groqKeys;
    keySource = "groq";
  }

  const explicitBaseUrl = normalizeBaseUrl(
    env.LLM_BASE_URL || env.OPENAI_BASE_URL || env.OPENAI_API_BASE,
  );
  const baseURL =
    explicitBaseUrl ?? (keySource === "groq" ? DEFAULT_GROQ_BASE_URL : undefined);

  // Local OpenAI-compatible servers (Ollama, vLLM, LM Studio) often run without an API key.
  if (apiKeys.length === 0 && explicitBaseUrl) {
    apiKeys = ["not-needed"];
  }

  const explicitProvider = env.LLM_PROVIDER?.trim().toLowerCase();
  const urlProvider = inferProviderFromBaseUrl(baseURL);

  const rawModel =
    env.LLM_MODEL?.trim() ||
    env.OPENAI_LLM_MODEL?.trim() ||
    env.OPENAI_MODEL?.trim() ||
    env.GROQ_LLM_MODEL?.trim();

  const defaultFallbackModel =
    urlProvider === "groq" || keySource === "groq"
      ? "openai/gpt-oss-20b"
      : "gpt-4o-mini";

  const model = rawModel || defaultFallbackModel;
  const fastModel =
    env.LLM_FAST_MODEL?.trim() ||
    env.OPENAI_FAST_LLM_MODEL?.trim() ||
    env.GROQ_FAST_LLM_MODEL?.trim() ||
    model;

  const provider =
    explicitProvider ||
    urlProvider ||
    (keySource === "groq"
      ? "groq"
      : keySource === "openai"
        ? "openai"
        : inferProviderFromModel(model));

  const streamUsage = env.LLM_STREAM_USAGE?.trim().toLowerCase() !== "false";

  return {
    provider,
    baseURL,
    model,
    fastModel,
    apiKeys,
    streamUsage,
  };
}

function resolveModelForRole(
  config: ResolvedLlmConfig,
  role?: AiModelRole,
  explicitModel?: string,
): string {
  if (explicitModel) return explicitModel;
  if (role && FAST_ROLES.has(role)) {
    return config.fastModel;
  }
  return config.model;
}

function resolveDefaultMaxTokens(role?: AiModelRole): number {
  switch (role) {
    case "router":
      return 512;
    case "chat":
    case "verifier":
      return 1024;
    case "planner":
      return 4096;
    case "builder":
    default:
      return 8192;
  }
}

export function getConfiguredModelInfo(): {
  provider: string;
  model: string;
  baseURL?: string;
} {
  const config = resolveLlmConfig();
  return {
    provider: config.provider,
    model: config.model,
    baseURL: config.baseURL,
  };
}

/**
 * Creates a configured OpenAI-compatible Chat Completions model instance.
 * Works with any provider URL (OpenAI, Groq, OpenRouter, xAI, Ollama, vLLM, etc.)
 * via LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL (with legacy GROQ_* fallback).
 */
export function createChatModel(options: CreateChatModelOptions = {}): SupportedChatModel {
  const {
    role,
    model: explicitModel,
    apiKey: explicitApiKey,
    baseURL: explicitBaseUrl,
    temperature = 0.2,
    maxTokens = resolveDefaultMaxTokens(role),
    streaming = true,
    streamUsage: explicitStreamUsage,
  } = options;

  const config = resolveLlmConfig();
  const baseURL = normalizeBaseUrl(explicitBaseUrl) ?? config.baseURL;

  const apiKey =
    explicitApiKey?.trim() ||
    (config.apiKeys.length > 0
      ? config.apiKeys[apiKeyIndex++ % config.apiKeys.length]
      : undefined);

  if (!apiKey) {
    const errorMsg =
      "No AI API key found. Set LLM_API_KEY (and optionally LLM_BASE_URL and LLM_MODEL) in .env";
    console.error(`[llmFactory] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const modelName = resolveModelForRole(config, role, explicitModel);
  const streamUsage = explicitStreamUsage ?? config.streamUsage;
  const endpointLabel = baseURL ?? "https://api.openai.com/v1";

  console.log(
    `[llmFactory] Initializing model: ${modelName} (provider=${config.provider}, baseURL=${endpointLabel}${role ? `, role=${role}` : ""})`,
  );

  try {
    return new ChatOpenAICompletions({
      apiKey,
      model: modelName,
      temperature,
      maxTokens,
      streaming,
      streamUsage,
      ...(baseURL ? { configuration: { baseURL } } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      `[llmFactory] Error initializing model (${modelName}, baseURL=${endpointLabel}):`,
      message,
    );
    if (err instanceof Error && err.stack) console.error(`[llmFactory] Stack:`, err.stack);
    throw err;
  }
}

/**
 * Creates role-tuned chat model instances so lightweight routing, chat, and verification
 * do not burn heavy reasoning tokens or large output budgets.
 */
export function createTieredModels(): TieredChatModels {
  return {
    router: createChatModel({ role: "router", temperature: 0, maxTokens: 512 }),
    chat: createChatModel({ role: "chat", temperature: 0.2, maxTokens: 1024 }),
    verifier: createChatModel({ role: "verifier", temperature: 0, maxTokens: 1024 }),
    planner: createChatModel({ role: "planner", temperature: 0, maxTokens: 4096 }),
    builder: createChatModel({ role: "builder", temperature: 0, maxTokens: 8192 }),
  };
}
