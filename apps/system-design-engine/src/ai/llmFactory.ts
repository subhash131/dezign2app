import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAICompletions } from "@langchain/openai";
import { inferProviderFromModel } from "@workspace/backend/ai/usageUtils";

let apiKeyIndex = 0;

export type SupportedChatModel = BaseChatModel;

export type AiModelRole = "router" | "chat" | "verifier" | "planner" | "builder";

export interface LlmRuntimeOverride {
  provider?: string;
  baseURL?: string;
  model?: string;
  fastModel?: string;
  apiKey?: string;
  streamUsage?: boolean;
  thinkingEnabled?: boolean;
}

export interface CreateChatModelOptions {
  temperature?: number;
  maxTokens?: number;
  streaming?: boolean;
  streamUsage?: boolean;
  thinkingEnabled?: boolean;
  role?: AiModelRole;
  model?: string;
  apiKey?: string;
  baseURL?: string;
  llmOverride?: LlmRuntimeOverride;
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
  thinkingEnabled: boolean;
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
  let cleaned = trimmed.replace(/\/+$/, "");

  // Allow users to paste full endpoint URLs (e.g. .../v1/chat/completions, .../v1/messages, .../api/chat)
  if (/\/api\/(chat|generate|tags)$/i.test(cleaned)) {
    cleaned = cleaned.replace(/\/api\/(chat|generate|tags)$/i, "/v1");
  } else {
    cleaned = cleaned.replace(
      /\/(chat\/completions|completions|responses|messages|models)$/i,
      "",
    );
  }

  // If bare Ollama localhost:11434 origin was provided without /v1, append /v1 for OpenAI-compat SDK
  try {
    const parsed = new URL(cleaned);
    if (
      parsed.port === "11434" &&
      (parsed.pathname === "" || parsed.pathname === "/")
    ) {
      cleaned = `${parsed.origin}/v1`;
    }
  } catch {
    // Ignore invalid URL strings here; downstream fetch/client will surface the error
  }

  return cleaned.replace(/\/+$/, "");
}

export function isLocalBaseUrl(baseURL?: string): boolean {
  if (!baseURL) return false;
  try {
    const parsed = new URL(baseURL);
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host === "host.docker.internal"
    );
  } catch {
    return false;
  }
}

export function inferProviderFromBaseUrl(baseURL?: string): string | undefined {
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
    if (isLocalBaseUrl(baseURL)) {
      if (parsed.port === "11434") return "ollama";
      if (parsed.port === "1234") return "lmstudio";
      if (parsed.port === "8000") return "vllm";
      return "local";
    }
    return host;
  } catch {
    return undefined;
  }
}

const DEFAULT_PROVIDER_BASE_URLS: Record<string, string> = {
  groq: DEFAULT_GROQ_BASE_URL,
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
  xai: "https://api.x.ai/v1",
  deepseek: "https://api.deepseek.com/v1",
  ollama: "http://localhost:11434/v1",
  lmstudio: "http://localhost:1234/v1",
  vllm: "http://localhost:8000/v1",
};

/**
 * Resolves generic OpenAI-compatible LLM configuration from environment variables,
 * with backward-compatible fallbacks for OPENAI_* and legacy GROQ_* variables
 * and optional per-request runtime overrides.
 */
export function resolveLlmConfig(
  env: Record<string, string | undefined> = process.env,
  override?: LlmRuntimeOverride,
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
  const thinkingEnabled = env.LLM_THINKING_ENABLED?.trim().toLowerCase() === "true";

  const serverConfig: ResolvedLlmConfig = {
    provider,
    baseURL,
    model,
    fastModel,
    apiKeys,
    streamUsage,
    thinkingEnabled,
  };

  if (!override) {
    return serverConfig;
  }

  const rawOverrideProvider = override.provider?.trim().toLowerCase();
  const overrideProvider =
    rawOverrideProvider && rawOverrideProvider !== "platform"
      ? rawOverrideProvider
      : undefined;
  const overrideBaseUrl = normalizeBaseUrl(override.baseURL);
  const overrideModel = override.model?.trim() || undefined;
  const overrideFastModel = override.fastModel?.trim() || undefined;
  const overrideApiKey = override.apiKey?.trim() || undefined;

  if (
    !overrideProvider &&
    !overrideBaseUrl &&
    !overrideModel &&
    !overrideFastModel &&
    !overrideApiKey &&
    override.streamUsage === undefined &&
    override.thinkingEnabled === undefined
  ) {
    return serverConfig;
  }

  const endpointChanged = Boolean(
    (overrideBaseUrl && overrideBaseUrl !== serverConfig.baseURL) ||
    (overrideProvider && overrideProvider !== serverConfig.provider),
  );

  const resolvedBaseUrl =
    overrideBaseUrl ??
    (endpointChanged && overrideProvider
      ? DEFAULT_PROVIDER_BASE_URLS[overrideProvider]
      : endpointChanged
        ? undefined
        : serverConfig.baseURL);

  const resolvedModel = overrideModel ?? serverConfig.model;
  const resolvedFastModel =
    overrideFastModel ??
    overrideModel ??
    (endpointChanged ? resolvedModel : serverConfig.fastModel);

  const resolvedProvider =
    overrideProvider ||
    inferProviderFromBaseUrl(resolvedBaseUrl) ||
    (endpointChanged
      ? inferProviderFromModel(resolvedModel)
      : serverConfig.provider);

  let resolvedApiKeys: string[];
  if (overrideApiKey) {
    resolvedApiKeys = [overrideApiKey];
  } else if (isLocalBaseUrl(resolvedBaseUrl)) {
    resolvedApiKeys = ["not-needed"];
  } else if (!endpointChanged) {
    resolvedApiKeys = serverConfig.apiKeys;
  } else {
    // Never leak platform server API keys to a user-selected third-party endpoint.
    resolvedApiKeys = [];
  }

  const resolvedStreamUsage =
    override.streamUsage !== undefined
      ? override.streamUsage
      : resolvedProvider === "anthropic"
        ? false
        : serverConfig.streamUsage;

  const resolvedThinkingEnabled =
    override.thinkingEnabled !== undefined
      ? override.thinkingEnabled
      : serverConfig.thinkingEnabled;

  return {
    provider: resolvedProvider,
    baseURL: resolvedBaseUrl,
    model: resolvedModel,
    fastModel: resolvedFastModel,
    apiKeys: resolvedApiKeys,
    streamUsage: resolvedStreamUsage,
    thinkingEnabled: resolvedThinkingEnabled,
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

/**
 * Single default output token budget reused across all roles and generators.
 * Automatically clamped per provider/model in `resolveModelMaxOutputTokens` and
 * overridable via `LLM_MAX_TOKENS`.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 100_000;

/**
 * Returns a safe maximum output-token ceiling for a given provider + model so
 * reasoning models get large budgets (up to `DEFAULT_MAX_OUTPUT_TOKENS`) without
 * triggering HTTP 400 errors on models with smaller output caps.
 */
export function resolveModelMaxOutputTokens(
  provider: string,
  modelName: string,
): number {
  const p = provider.trim().toLowerCase();
  const m = modelName.trim().toLowerCase();

  if (p === "openai") {
    if (/^(?:o[134](?:-|$)|gpt-5)/.test(m)) return DEFAULT_MAX_OUTPUT_TOKENS;
    if (/gpt-4\.1/.test(m)) return 32_768;
    if (/gpt-4o/.test(m)) return 16_384;
    if (/gpt-4/.test(m)) return 8_192;
    return 32_768;
  }

  if (p === "google") {
    if (/gemini-(?:2\.5|3)/.test(m)) return 65_536;
    if (/gemini-(?:1\.5|2\.0)/.test(m)) return 8_192;
    return 65_536;
  }

  if (p === "anthropic") {
    if (/claude-(?:3-7|sonnet-4|opus-4|haiku-4|4)/.test(m)) return 64_000;
    if (/claude-3-5|claude-3-/.test(m)) return 8_192;
    return 64_000;
  }

  if (p === "groq") {
    if (/gpt-oss/.test(m)) return 65_536;
    if (/qwen3/.test(m)) return 40_960;
    if (/llama-3\.1-8b/.test(m)) return 65_536;
    if (/llama-3\.3|llama-4|mixtral|gemma/.test(m)) return 32_768;
    return 32_768;
  }

  if (p === "deepseek") {
    if (/reasoner|r1/.test(m)) return 64_000;
    return 8_192;
  }

  if (p === "ollama" || p === "vllm" || p === "lmstudio" || p === "local") {
    return 65_536;
  }

  // Aggregators / custom OpenAI-compatible gateways (OpenRouter, LiteLLM, etc.):
  // honor upstream model limits when the model name identifies a capped family.
  if (/(?:^|[/:])(?:o[134](?:-|$)|gpt-5)/.test(m)) return DEFAULT_MAX_OUTPUT_TOKENS;
  if (/claude-3-5|claude-3-(?!7)/.test(m)) return 8_192;
  if (/claude-(?:3-7|sonnet-4|opus-4|haiku-4)/.test(m)) return 64_000;
  if (/gpt-4o/.test(m)) return 16_384;
  if (/gpt-4\.1/.test(m)) return 32_768;
  if (/gemini-(?:1\.5|2\.0)/.test(m)) return 8_192;
  if (/gemini-(?:2\.5|3)/.test(m)) return 65_536;
  if (/deepseek-chat(?!.*r1)/.test(m)) return 8_192;
  if (/deepseek-(?:reasoner|r1)/.test(m)) return 64_000;
  return 65_536;
}

export function resolveDefaultMaxTokens(
  _role?: AiModelRole,
  options?: {
    provider?: string;
    modelName?: string;
    thinkingEnabled?: boolean;
    envMaxTokens?: string;
  },
): number {
  const rawEnvMax = options?.envMaxTokens ?? process.env.LLM_MAX_TOKENS;
  if (rawEnvMax) {
    const parsed = Number.parseInt(rawEnvMax.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  if (options?.provider && options?.modelName) {
    const cap = resolveModelMaxOutputTokens(options.provider, options.modelName);
    return Math.min(DEFAULT_MAX_OUTPUT_TOKENS, cap);
  }
  return DEFAULT_MAX_OUTPUT_TOKENS;
}

export function getConfiguredModelInfo(override?: LlmRuntimeOverride): {
  provider: string;
  model: string;
  baseURL?: string;
} {
  const config = resolveLlmConfig(process.env, override);
  return {
    provider: config.provider,
    model: config.model,
    baseURL: config.baseURL,
  };
}

export function getConfiguredModelStatus(override?: LlmRuntimeOverride): {
  provider: string;
  model: string;
  fastModel: string;
  baseURL?: string;
  hasApiKey: boolean;
  isLocal: boolean;
} {
  const config = resolveLlmConfig(process.env, override);
  return {
    provider: config.provider,
    model: config.model,
    fastModel: config.fastModel,
    baseURL: config.baseURL,
    hasApiKey: config.apiKeys.length > 0,
    isLocal: isLocalBaseUrl(config.baseURL),
  };
}

export function resolveThinkingRequestOptions(
  provider: string,
  modelName: string,
  thinkingEnabled: boolean,
): {
  modelKwargs?: Record<string, unknown>;
} {
  if (thinkingEnabled) return {};

  const p = provider.trim().toLowerCase();
  const m = modelName.trim().toLowerCase();

  if (p === "ollama") {
    if (/gpt-oss/.test(m)) {
      return { modelKwargs: { reasoning_effort: "low" } };
    }
    return { modelKwargs: { reasoning_effort: "none" } };
  }
  if (p === "openrouter") {
    return { modelKwargs: { reasoning: { enabled: false } } };
  }
  if (p === "vllm" || p === "lmstudio" || p === "local") {
    return {
      modelKwargs: {
        think: false,
        chat_template_kwargs: { enable_thinking: false },
      },
    };
  }
  if (p === "google" && /gemini-(?:2\.5|3)/.test(m)) {
    return { modelKwargs: { reasoning_effort: "none" } };
  }
  if (p === "groq") {
    if (/qwen3/.test(m)) return { modelKwargs: { reasoning_effort: "none" } };
    if (/gpt-oss/.test(m)) return { modelKwargs: { reasoning_effort: "low" } };
  }
  if (p === "openai" && (/^o[134](?:-|$)/.test(m) || /gpt-5/.test(m))) {
    return { modelKwargs: { reasoning_effort: "low" } };
  }
  if (p === "deepseek" && /reasoner/.test(m)) {
    return { modelKwargs: { thinking: { type: "disabled" } } };
  }
  if (
    p === "anthropic" &&
    /claude-(?:3-7|sonnet-4|opus-4|haiku-4)/.test(m)
  ) {
    return { modelKwargs: { thinking: { type: "disabled" } } };
  }

  return {};
}

function createDebugFetch(
  inner?: typeof globalThis.fetch,
): typeof globalThis.fetch {
  return async (input, init) => {
    if (typeof init?.body === "string") {
      try {
        const b = JSON.parse(init.body) as Record<string, unknown>;
        console.log("[llm-req]", {
          model: b.model,
          reasoning_effort: b.reasoning_effort,
          reasoning: b.reasoning,
          think: b.think,
          chat_template_kwargs: b.chat_template_kwargs,
          thinking: b.thinking,
        });
      } catch {
        // Ignore non-JSON request bodies
      }
    }
    const fetchFn = inner ?? globalThis.fetch;
    return fetchFn(input, init);
  };
}

/**
 * Normalizes OpenAI-compatible SSE chunks where providers (such as Ollama or OpenRouter)
 * emit `delta.reasoning` instead of `delta.reasoning_content` so `@langchain/openai`
 * preserves reasoning tokens on `additional_kwargs.reasoning_content`.
 */
function createReasoningNormalizingFetch(
  inner?: typeof globalThis.fetch,
): typeof globalThis.fetch {
  return async (input, init) => {
    const baseFetch = inner ?? globalThis.fetch;
    const response = await baseFetch(input, init);
    const contentType = response.headers.get("content-type") || "";
    if (!response.body || !contentType.includes("text/event-stream")) {
      return response;
    }

    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let buffer = "";

    const transform = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          controller.enqueue(encoder.encode(`${normalizeSseReasoningLine(line)}\n`));
        }
      },
      flush(controller) {
        buffer += decoder.decode();
        if (buffer) {
          controller.enqueue(encoder.encode(normalizeSseReasoningLine(buffer)));
        }
      },
    });

    return new Response(response.body.pipeThrough(transform), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}

function normalizeSseReasoningLine(line: string): string {
  if (!line.startsWith("data:") || !line.includes('"reasoning"')) {
    return line;
  }
  const rawPayload = line.slice(5).trim();
  if (!rawPayload || rawPayload === "[DONE]") {
    return line;
  }
  try {
    const parsed = JSON.parse(rawPayload) as {
      choices?: Array<{ delta?: Record<string, unknown> }>;
    };
    let mutated = false;
    if (Array.isArray(parsed.choices)) {
      for (const choice of parsed.choices) {
        const delta = choice?.delta;
        if (
          delta &&
          typeof delta.reasoning === "string" &&
          delta.reasoning_content === undefined
        ) {
          delta.reasoning_content = delta.reasoning;
          mutated = true;
        }
      }
    }
    return mutated ? `data: ${JSON.stringify(parsed)}` : line;
  } catch {
    return line;
  }
}

/**
 * Creates a configured OpenAI-compatible Chat Completions model instance.
 * Works with any provider URL (OpenAI, Groq, OpenRouter, xAI, Ollama, vLLM, etc.)
 * via LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL (with legacy GROQ_* fallback)
 * or per-request `llmOverride`.
 */
export function createChatModel(options: CreateChatModelOptions = {}): SupportedChatModel {
  const {
    role,
    model: explicitModel,
    apiKey: explicitApiKey,
    baseURL: explicitBaseUrl,
    temperature = 0.2,
    maxTokens: explicitMaxTokens,
    streaming = true,
    streamUsage: explicitStreamUsage,
    thinkingEnabled: explicitThinkingEnabled,
    llmOverride,
  } = options;

  const config = resolveLlmConfig(process.env, llmOverride);
  const baseURL = normalizeBaseUrl(explicitBaseUrl) ?? config.baseURL;
  const customBaseDiffers = Boolean(
    explicitBaseUrl && normalizeBaseUrl(explicitBaseUrl) !== config.baseURL,
  );

  const apiKey =
    explicitApiKey?.trim() ||
    (customBaseDiffers
      ? isLocalBaseUrl(baseURL)
        ? "not-needed"
        : undefined
      : config.apiKeys.length > 0
        ? config.apiKeys[apiKeyIndex++ % config.apiKeys.length]
        : undefined);

  if (!apiKey) {
    const hasUserOverride = Boolean(
      llmOverride &&
      ((llmOverride.provider && llmOverride.provider.trim().toLowerCase() !== "platform") ||
        llmOverride.baseURL),
    );
    const errorMsg = hasUserOverride
      ? `API key is required for ${config.provider}. Add your API key in the AI Model settings.`
      : "No AI API key found. Set LLM_API_KEY (and optionally LLM_BASE_URL and LLM_MODEL) in .env";
    console.error(`[llmFactory] ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const modelName = resolveModelForRole(config, role, explicitModel);
  const streamUsage = explicitStreamUsage ?? config.streamUsage;
  const thinkingEnabled = explicitThinkingEnabled ?? config.thinkingEnabled;
  const maxTokens =
    explicitMaxTokens ??
    resolveDefaultMaxTokens(role, {
      provider: config.provider,
      modelName,
      thinkingEnabled,
    });
  const inferredBaseProvider = inferProviderFromBaseUrl(baseURL);
  const effectiveThinkingProvider =
    inferredBaseProvider === "ollama" ||
    config.provider === "custom" ||
    config.provider === "local"
      ? (inferredBaseProvider ?? config.provider)
      : config.provider;
  const thinkingOptions = resolveThinkingRequestOptions(
    effectiveThinkingProvider,
    modelName,
    thinkingEnabled,
  );
  const endpointLabel = baseURL ?? "https://api.openai.com/v1";

  console.log(
    `[llmFactory] Initializing model: ${modelName} (provider=${config.provider}, baseURL=${endpointLabel}${role ? `, role=${role}` : ""}, maxTokens=${maxTokens}${thinkingEnabled ? "" : ", thinking=off"})`,
  );

  try {
    const debugFetch = createDebugFetch();
    const requestFetch = createReasoningNormalizingFetch(debugFetch);

    return new ChatOpenAICompletions({
      apiKey,
      model: modelName,
      temperature,
      maxTokens,
      streaming,
      streamUsage,
      ...(thinkingOptions.modelKwargs
        ? { modelKwargs: thinkingOptions.modelKwargs }
        : {}),
      configuration: {
        ...(baseURL ? { baseURL } : {}),
        fetch: requestFetch,
      },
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
 * do not burn heavy reasoning tokens unnecessarily while still leaving enough headroom
 * (via `resolveDefaultMaxTokens`) for reasoning models to emit complete output tokens.
 */
export function createTieredModels(override?: LlmRuntimeOverride): TieredChatModels {
  return {
    router: createChatModel({
      role: "router",
      temperature: 0,
      streaming: false,
      thinkingEnabled: false,
      llmOverride: override,
    }),
    chat: createChatModel({ role: "chat", temperature: 0.2, llmOverride: override }),
    verifier: createChatModel({
      role: "verifier",
      temperature: 0,
      streaming: false,
      llmOverride: override,
    }),
    planner: createChatModel({ role: "planner", temperature: 0, llmOverride: override }),
    builder: createChatModel({ role: "builder", temperature: 0, llmOverride: override }),
  };
}

export interface ParsedLlmRequestConfig {
  connectionId?: string;
  override?: LlmRuntimeOverride;
}

/**
 * Parses an incoming request's `llmConfig` payload into an optional saved
 * connection ID and runtime LLM override fields.
 */
export function parseLlmRequestConfig(raw: unknown): ParsedLlmRequestConfig {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const connectionId =
    typeof obj.connectionId === "string" ? obj.connectionId.trim() : undefined;
  const provider =
    typeof obj.provider === "string" ? obj.provider.trim() : undefined;
  const baseURL =
    typeof obj.baseURL === "string" ? obj.baseURL.trim() : undefined;
  const model = typeof obj.model === "string" ? obj.model.trim() : undefined;
  const fastModel =
    typeof obj.fastModel === "string" ? obj.fastModel.trim() : undefined;
  const apiKey = typeof obj.apiKey === "string" ? obj.apiKey.trim() : undefined;
  const streamUsage =
    typeof obj.streamUsage === "boolean" ? obj.streamUsage : undefined;
  const thinkingEnabled =
    typeof obj.thinkingEnabled === "boolean" ? obj.thinkingEnabled : undefined;

  const hasOverrideFields = Boolean(
    provider ||
      baseURL ||
      model ||
      fastModel ||
      apiKey ||
      streamUsage !== undefined ||
      thinkingEnabled !== undefined,
  );

  return {
    ...(connectionId ? { connectionId } : {}),
    ...(hasOverrideFields
      ? {
          override: {
            ...(provider ? { provider } : {}),
            ...(baseURL ? { baseURL } : {}),
            ...(model ? { model } : {}),
            ...(fastModel ? { fastModel } : {}),
            ...(apiKey ? { apiKey } : {}),
            ...(streamUsage !== undefined ? { streamUsage } : {}),
            ...(thinkingEnabled !== undefined ? { thinkingEnabled } : {}),
          },
        }
      : {}),
  };
}

export interface DiscoveredModelItem {
  id: string;
  label?: string;
}

const NON_TEXT_MODEL_ID_RE =
  /(?:^|[/:_-])(?:whisper|tts|stt|transcribe|transcription|speech|audio|voice|playai|orpheus|kokoro|bark|dall-e|gpt-image|chatgpt-image|imagen|veo|sora|flux|midjourney|sdxl|stable-diffusion|grok-imagine|grok-2-image|recraft|ideogram|text-embedding|embedding|embeddings|embed|nomic-embed|mxbai-embed|arctic-embed|all-minilm|bge|rerank|reranker|omni-moderation|text-moderation|moderation|llama-guard|prompt-guard|shieldgemma|safeguard|aqa|realtime|computer-use|search-preview)(?:$|[/:_-])|^(?:babbage|davinci|ada|curie)(?:-\d{3})?$|-(?:tts|audio|image|video|realtime|live|transcribe)(?:$|[/:_-])/i;

export function isTextGenerationModel(item: {
  id: string;
  object?: string;
  type?: string;
  architecture?: { output_modalities?: unknown };
  supportedGenerationMethods?: unknown;
}): boolean {
  const id = item.id.trim();
  if (!id) return false;
  if (item.object === "embedding" || item.type === "embedding") return false;

  const outputModalities = item.architecture?.output_modalities;
  if (
    Array.isArray(outputModalities) &&
    outputModalities.length > 0 &&
    !outputModalities.some((m) => String(m).toLowerCase() === "text")
  ) {
    return false;
  }

  const genMethods = item.supportedGenerationMethods;
  if (
    Array.isArray(genMethods) &&
    genMethods.length > 0 &&
    !genMethods.some((m) => {
      const lower = String(m).toLowerCase();
      return (
        lower === "generatecontent" ||
        lower === "streamgeneratecontent" ||
        lower === "generatetext" ||
        lower === "chat"
      );
    })
  ) {
    return false;
  }

  return !NON_TEXT_MODEL_ID_RE.test(id);
}

export interface DiscoverModelsResult {
  ok: boolean;
  provider: string;
  baseURL: string;
  models: DiscoveredModelItem[];
  error?: string;
}

/**
 * Probes a local or OpenAI-compatible / Anthropic / Ollama endpoint to verify connectivity
 * and return available model IDs without persisting credentials.
 */
export async function discoverModelsFromEndpoint(params: {
  provider?: string;
  baseURL?: string;
  apiKey?: string;
}): Promise<DiscoverModelsResult> {
  const rawProvider = params.provider?.trim().toLowerCase();
  const normalizedUrl =
    normalizeBaseUrl(params.baseURL) ??
    (rawProvider ? DEFAULT_PROVIDER_BASE_URLS[rawProvider] : undefined) ??
    "https://api.openai.com/v1";

  const provider =
    (rawProvider && rawProvider !== "platform" ? rawProvider : undefined) ??
    inferProviderFromBaseUrl(normalizedUrl) ??
    "custom";
  const apiKey = params.apiKey?.trim();
  const isLocal = isLocalBaseUrl(normalizedUrl);

  if (!isLocal && !apiKey) {
    return {
      ok: false,
      provider,
      baseURL: normalizedUrl,
      models: [],
      error: `API key is required to list models from ${provider}.`,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    // Ollama native /api/tags gives clean installed model names and works even before /v1/models
    if (provider === "ollama" || normalizedUrl.includes(":11434")) {
      try {
        const origin = new URL(normalizedUrl).origin;
        const tagsRes = await fetch(`${origin}/api/tags`, {
          signal: controller.signal,
        });
        if (tagsRes.ok) {
          const tagsJson = (await tagsRes.json()) as {
            models?: Array<{ name?: string; model?: string }>;
          };
          const ollamaModels = (tagsJson.models ?? [])
            .map((m) => (m.name || m.model || "").trim())
            .filter((id) => Boolean(id) && isTextGenerationModel({ id }));
          if (ollamaModels.length > 0) {
            const unique = Array.from(new Set(ollamaModels)).sort((a, b) =>
              a.localeCompare(b),
            );
            return {
              ok: true,
              provider: "ollama",
              baseURL: normalizedUrl,
              models: unique.map((id) => ({ id })),
            };
          }
        }
      } catch {
        // Fall through to standard /models probe
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (provider === "anthropic" && apiKey) {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
    } else if (apiKey && apiKey !== "not-needed") {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const modelsUrl = `${normalizedUrl}/models`;
    const res = await fetch(modelsUrl, {
      method: "GET",
      headers,
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        provider,
        baseURL: normalizedUrl,
        models: [],
        error: `Endpoint returned HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`,
      };
    }

    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        display_name?: string;
        name?: string;
        object?: string;
        type?: string;
        architecture?: { output_modalities?: unknown };
        supportedGenerationMethods?: unknown;
      }>;
      models?: Array<{
        id?: string;
        display_name?: string;
        name?: string;
        object?: string;
        type?: string;
        architecture?: { output_modalities?: unknown };
        supportedGenerationMethods?: unknown;
      }>;
    };

    const rawItems = Array.isArray(json.data)
      ? json.data
      : Array.isArray(json.models)
        ? json.models
        : [];

    const deduped = new Map<string, DiscoveredModelItem>();
    for (const item of rawItems) {
      const id = (item.id || item.name || "").trim();
      if (!id) continue;
      if (
        !isTextGenerationModel({
          id,
          object: item.object,
          type: item.type,
          architecture: item.architecture,
          supportedGenerationMethods: item.supportedGenerationMethods,
        })
      ) {
        continue;
      }
      if (!deduped.has(id)) {
        deduped.set(id, {
          id,
          ...(item.display_name ? { label: item.display_name } : {}),
        });
      }
    }

    const models = Array.from(deduped.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    return {
      ok: true,
      provider,
      baseURL: normalizedUrl,
      models,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const msg = isAbort
      ? `Connection timed out reaching ${normalizedUrl}`
      : err instanceof Error
        ? err.message
        : String(err);
    return {
      ok: false,
      provider,
      baseURL: normalizedUrl,
      models: [],
      error: isLocal
        ? `Could not reach local AI server at ${normalizedUrl} (${msg}). Make sure Ollama / LM Studio / local server is running.`
        : `Failed to connect to ${normalizedUrl}: ${msg}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
