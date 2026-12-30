import Groq from "groq-sdk";
import type { LangGraphAgentResponseFormatConfig } from "@workspace/canvas";
import type { ServerLLMProvider, ServerLLMResult, ServerLLMStreamBatch } from "./types";
import { recordGroqSdkUsage } from "@/lib/ai/usageTracker";
import { buildCustomLLMHeaders, resolveCustomChatCompletionsUrl } from "../langgraph";

export interface CallServerLLMParams {
  provider: ServerLLMProvider;
  apiKey?: string;
  modelName: string;
  systemPrompt: string;
  messages: Array<{ role: string; content: string }>;
  customUrl?: string;
  method?: string;
  headersJson?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: LangGraphAgentResponseFormatConfig;
  streamEnabled?: boolean;
}

export async function callServerLLM(args: CallServerLLMParams): Promise<ServerLLMResult> {
  const {
    provider,
    apiKey,
    modelName,
    systemPrompt,
    messages,
    customUrl,
    method,
    headersJson,
    temperature,
    maxTokens,
    responseFormat,
    streamEnabled = true,
  } = args;

  const isStructured = Boolean(responseFormat?.enabled);
  const schemaStr = responseFormat?.schemaJson?.trim();

  let effectiveSystemPrompt = systemPrompt;
  if (isStructured) {
    effectiveSystemPrompt += `\n\nCRITICAL INSTRUCTION: You must respond ONLY with a valid JSON object matching this schema or structure:\n${
      schemaStr || '{"aiResponse": "string"}'
    }\nDo not include any conversational preamble, explanations, markdown backticks, or any text other than the JSON object itself.`;
  }

  const resolvedTemperature = isStructured ? 0.2 : (temperature ?? 0.7);

  // 1. Groq (streaming & non-streaming)
  if (provider === "groq") {
    const usingPlatformKey = !apiKey;
    const key = apiKey || process.env.GROQ_API_KEY;
    if (!key) {
      throw new Error(
        "Missing Groq API Key. Please provide an API key in the toolbar or GROQ_API_KEY env var.",
      );
    }
    const groq = new Groq({ apiKey: key });
    const resolvedModel = modelName || "openai/gpt-oss-120b";
    const promptMessages = [
      { role: "system" as const, content: effectiveSystemPrompt },
      ...messages.map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.content,
      })),
    ];

    if (!streamEnabled) {
      const startedAt = Date.now();
      const completion = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: false,
        ...(isStructured ? { response_format: { type: "json_object" as const } } : {}),
      });
      if (usingPlatformKey) {
        void recordGroqSdkUsage({
          ctx: {},
          feature: "langgraph_simulation",
          operation: "server_runner_non_stream",
          defaultModel: resolvedModel,
          payload: completion,
          latencyMs: Date.now() - startedAt,
          status: "success",
        });
      }
      const text =
        "choices" in completion
          ? completion.choices[0]?.message?.content || ""
          : "";
      return { text, streamBatches: [] };
    }

    try {
      const startedAt = Date.now();
      const stream = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: true,
        ...(isStructured ? { response_format: { type: "json_object" as const } } : {}),
      });

      const streamBatches: ServerLLMStreamBatch[] = [];
      let fullText = "";
      let idx = 0;
      let finalUsagePayload: unknown = null;

      for await (const chunk of stream) {
        const chunkUsage = "usage" in chunk ? chunk.usage : undefined;
        const xGroq =
          "x_groq" in chunk && chunk.x_groq && typeof chunk.x_groq === "object"
            ? chunk.x_groq
            : undefined;
        const xGroqUsage = xGroq && "usage" in xGroq ? xGroq.usage : undefined;
        if (chunkUsage || xGroqUsage) {
          finalUsagePayload = chunk;
        }
        const delta = chunk.choices[0]?.delta?.content || "";
        if (delta) {
          fullText += delta;
        }
        streamBatches.push({
          index: idx++,
          delta,
          content: fullText,
          timestamp: new Date().toISOString(),
          raw: chunk.choices[0],
        });
      }

      if (usingPlatformKey) {
        void recordGroqSdkUsage({
          ctx: {},
          feature: "langgraph_simulation",
          operation: "server_runner_stream",
          defaultModel: resolvedModel,
          payload: finalUsagePayload,
          latencyMs: Date.now() - startedAt,
          status: "success",
        });
      }

      return { text: fullText, streamBatches };
    } catch {
      // Fallback to non-streaming if stream mode encountered an issue
      const startedAt = Date.now();
      const completion = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: false,
        ...(isStructured ? { response_format: { type: "json_object" as const } } : {}),
      });
      if (usingPlatformKey) {
        void recordGroqSdkUsage({
          ctx: {},
          feature: "langgraph_simulation",
          operation: "server_runner_fallback",
          defaultModel: resolvedModel,
          payload: completion,
          latencyMs: Date.now() - startedAt,
          status: "success",
        });
      }
      const text =
        "choices" in completion
          ? completion.choices[0]?.message?.content || ""
          : "";
      return {
        text,
        streamBatches: [
          {
            index: 0,
            delta: text,
            content: text,
            timestamp: new Date().toISOString(),
            raw: "choices" in completion ? completion.choices[0] : completion,
          },
        ],
      };
    }
  }

  // 2. OpenAI & Anthropic & Custom HTTP
  const rawUrl =
    customUrl ||
    (provider === "openai"
      ? "https://api.openai.com/v1/chat/completions"
      : provider === "anthropic"
        ? "https://api.anthropic.com/v1/messages"
        : "http://localhost:11434/v1/chat/completions");
  const url =
    provider === "anthropic" ? rawUrl : resolveCustomChatCompletionsUrl(rawUrl);

  const promptMessages = [
    { role: "system", content: effectiveSystemPrompt },
    ...messages.map((m) => ({ role: m.role, content: m.content })),
  ];

  const headers = buildCustomLLMHeaders({
    headersJson,
    apiKey,
    provider,
  });

  const res = await fetch(url, {
    method: method || "POST",
    headers,
    body: JSON.stringify(
      provider === "anthropic"
        ? {
            model: modelName,
            max_tokens: maxTokens ?? 2048,
            system: effectiveSystemPrompt,
            messages: messages.map((m) => ({
              role: m.role === "assistant" ? "assistant" : "user",
              content: m.content,
            })),
            stream: streamEnabled,
          }
        : {
            model: modelName,
            messages: promptMessages,
            temperature: resolvedTemperature,
            ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
            stream: streamEnabled,
            ...(isStructured
              ? { response_format: { type: "json_object" } }
              : {}),
          },
    ),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(
      `${provider.toUpperCase()} API (${url}) returned HTTP ${res.status}: ${errBody || res.statusText || "Request failed"}`,
    );
  }

  if (!streamEnabled) {
    const json = (await res.json()) as {
      content?: Array<{ text?: string }>;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content =
      provider === "anthropic"
        ? json.content?.[0]?.text || ""
        : json.choices?.[0]?.message?.content || "";
    return { text: content, streamBatches: [] };
  }

  const streamBatches: ServerLLMStreamBatch[] = [];
  let fullText = "";
  let idx = 0;
  let rawBody = "";

  if (res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const processSseLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed === "data: [DONE]") return;
      if (!trimmed.startsWith("data: ")) return;
      const dataStr = trimmed.slice(6).trim();
      try {
        const parsed = JSON.parse(dataStr) as {
          type?: string;
          delta?: { text?: string };
          choices?: Array<{ delta?: { content?: string } }>;
        };
        let delta = "";
        if (provider === "anthropic") {
          if (parsed.type === "content_block_delta") {
            delta = parsed.delta?.text || "";
          }
        } else {
          delta = parsed.choices?.[0]?.delta?.content || "";
        }
        if (delta) {
          fullText += delta;
        }
        streamBatches.push({
          index: idx++,
          delta,
          content: fullText,
          timestamp: new Date().toISOString(),
          raw: parsed,
        });
      } catch {
        // ignore non-json SSE lines
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunkText = decoder.decode(value, { stream: true });
        rawBody += chunkText;
        buffer += chunkText;
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          processSseLine(line);
        }
      }
      if (buffer.trim()) {
        processSseLine(buffer);
      }
    } catch {
      // Stream reading ended
    }
  }

  // Fallback if reader didn't yield batches (e.g. non-streaming JSON endpoint response)
  if (!fullText && streamBatches.length === 0) {
    try {
      const json = (
        rawBody.trim()
          ? JSON.parse(rawBody)
          : await res.json()
      ) as {
        content?: Array<{ text?: string }>;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content =
        provider === "anthropic"
          ? json.content?.[0]?.text || ""
          : json.choices?.[0]?.message?.content || "";
      return {
        text: content,
        streamBatches: [
          {
            index: 0,
            delta: content,
            content,
            timestamp: new Date().toISOString(),
            raw: json,
          },
        ],
      };
    } catch {
      // return as-is
    }
  }

  return { text: fullText, streamBatches };
}
