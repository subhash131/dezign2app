// import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatGroq } from "@langchain/groq";

// let geminiKeyIndex = 0;
let groqKeyIndex = 0;

// export type SupportedChatModel = ChatGoogleGenerativeAI | ChatGroq;
export type SupportedChatModel = ChatGroq;

export type AiModelRole = "router" | "chat" | "verifier" | "planner" | "builder";

export interface CreateChatModelOptions {
  temperature?: number;
  maxTokens?: number;
  streaming?: boolean;
  role?: AiModelRole;
  model?: string;
}

export interface TieredChatModels {
  router: SupportedChatModel;
  chat: SupportedChatModel;
  verifier: SupportedChatModel;
  planner: SupportedChatModel;
  builder: SupportedChatModel;
}

const FAST_ROLES = new Set<AiModelRole>(["router", "chat", "verifier"]);

function resolveModelForRole(role?: AiModelRole, explicitModel?: string): string {
  if (explicitModel) return explicitModel;
  if (role && FAST_ROLES.has(role) && process.env.GROQ_FAST_LLM_MODEL) {
    return process.env.GROQ_FAST_LLM_MODEL;
  }
  return process.env.GROQ_LLM_MODEL || "openai/gpt-oss-20b";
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

export function getConfiguredModelInfo(): { provider: string; model: string } {
  return {
    provider: "groq",
    model: process.env.GROQ_LLM_MODEL || "openai/gpt-oss-20b",
  };
}

/**
 * Creates a configured chat model instance using Groq (GROQ_API_KEY).
 * Gemini initialization is commented out.
 */
export function createChatModel(options: CreateChatModelOptions = {}): SupportedChatModel {
  const {
    role,
    model: explicitModel,
    temperature = 0.2,
    maxTokens = resolveDefaultMaxTokens(role),
    streaming = true,
  } = options;

  /*
  // 1. Check for Gemini / Google API Key
  const geminiKeyStr = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  const geminiKeys = geminiKeyStr
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  if (geminiKeys.length > 0) {
    const apiKey = geminiKeys[geminiKeyIndex % geminiKeys.length];
    geminiKeyIndex = (geminiKeyIndex + 1) % geminiKeys.length;

    let modelName =
      process.env.GEMINI_LLM_MODEL ||
      process.env.GOOGLE_LLM_MODEL ||
      "gemini-3.6-flash";

    console.log(`[llmFactory] Initializing Gemini model: ${modelName} (key prefix: ${apiKey?.slice(0, 6)}...)`);

    try {
      return new ChatGoogleGenerativeAI({
        apiKey,
        model: modelName,
        temperature,
        maxOutputTokens: maxTokens,
        streaming,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[llmFactory] Error initializing Gemini model (${modelName}):`, message);
      if (err instanceof Error && err.stack) console.error(`[llmFactory] Stack:`, err.stack);
      throw err;
    }
  }
  */

  // Groq LLM
  const groqKeyStr = process.env.GROQ_API_KEY || "";
  const groqKeys = groqKeyStr
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  if (groqKeys.length > 0) {
    const apiKey = groqKeys[groqKeyIndex % groqKeys.length];
    groqKeyIndex = (groqKeyIndex + 1) % groqKeys.length;

    const modelName = resolveModelForRole(role, explicitModel);
    console.log(`[llmFactory] Initializing Groq model: ${modelName}${role ? ` (role=${role})` : ""}`);

    try {
      return new ChatGroq({
        apiKey,
        model: modelName,
        temperature,
        maxTokens,
        streaming,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[llmFactory] Error initializing Groq model (${modelName}):`, message);
      if (err instanceof Error && err.stack) console.error(`[llmFactory] Stack:`, err.stack);
      throw err;
    }
  }

  const errorMsg = "No AI API key found. Please set GROQ_API_KEY in .env";
  console.error(`[llmFactory] ${errorMsg}`);
  throw new Error(errorMsg);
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
