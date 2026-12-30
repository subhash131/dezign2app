import Groq from "groq-sdk";
import type { LangGraphAgentResponseFormatConfig } from "@workspace/canvas";
import type { ServerLLMProvider, ServerLLMResult, ServerLLMStreamBatch } from "./types";
import { recordGroqSdkUsage } from "@/lib/ai/usageTracker";
import { buildCustomLLMHeaders, resolveCustomChatCompletionsUrl } from "../langgraph";
import {
  accumulateOpenAIToolCalls,
  extractOpenAIMessageToolCalls,
  finalizeOpenAIToolCalls,
  toAnthropicMessages,
  toAnthropicTools,
  toOpenAITools,
  type LLMToolCall,
  type LLMToolDefinition,
  type StreamingToolCallAccumulatorEntry,
  type ToolChatMessage,
} from "../toolCalling";

export interface CallServerLLMParams {
  provider: ServerLLMProvider;
  apiKey?: string;
  modelName: string;
  systemPrompt: string;
  messages: ToolChatMessage[];
  customUrl?: string;
  method?: string;
  headersJson?: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: LangGraphAgentResponseFormatConfig;
  streamEnabled?: boolean;
  tools?: LLMToolDefinition[];
  onStreamBatch?: (batch: ServerLLMStreamBatch) => void;
}

function toOpenAIChatMessages(systemPrompt: string, messages: ToolChatMessage[]) {
  return [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((m) => {
      if (m.role === "tool") {
        return {
          role: "tool" as const,
          tool_call_id: m.tool_call_id || "tool_call",
          ...(m.name ? { name: m.name } : {}),
          content: m.content,
        };
      }
      if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        return {
          role: "assistant" as const,
          content: m.content || "",
          tool_calls: m.tool_calls,
        };
      }
      return {
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.content,
      };
    }),
  ];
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
    tools,
    onStreamBatch,
  } = args;

  const isStructured = Boolean(responseFormat?.enabled);
  const hasTools = Boolean(tools && tools.length > 0);
  const schemaStr = responseFormat?.schemaJson?.trim();

  let effectiveSystemPrompt = systemPrompt;
  if (isStructured) {
    effectiveSystemPrompt += `\n\nCRITICAL INSTRUCTION: You must respond ONLY with a valid JSON object matching this schema or structure:\n${
      schemaStr || '{"aiResponse": "string"}'
    }\nDo not include any conversational preamble, explanations, markdown backticks, or any text other than the JSON object itself.`;
  }

  const resolvedTemperature = isStructured ? 0.2 : (temperature ?? 0.7);
  const openAITools = hasTools && tools ? toOpenAITools(tools) : undefined;
  const useJsonResponseFormat = isStructured && !hasTools;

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
    const promptMessages = toOpenAIChatMessages(
      effectiveSystemPrompt,
      messages,
    ) as unknown as Groq.Chat.ChatCompletionMessageParam[];

    const groqTools = openAITools as unknown as Groq.Chat.ChatCompletionTool[] | undefined;

    if (!streamEnabled) {
      const startedAt = Date.now();
      const completion = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: false,
        ...(groqTools ? { tools: groqTools } : {}),
        ...(useJsonResponseFormat ? { response_format: { type: "json_object" as const } } : {}),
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
      const choiceMsg = "choices" in completion ? completion.choices[0]?.message : undefined;
      const text = choiceMsg?.content || "";
      const toolCalls = extractOpenAIMessageToolCalls(choiceMsg);
      return { text, streamBatches: [], ...(toolCalls.length > 0 ? { toolCalls } : {}) };
    }

    try {
      const startedAt = Date.now();
      const stream = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: true,
        ...(groqTools ? { tools: groqTools } : {}),
        ...(useJsonResponseFormat ? { response_format: { type: "json_object" as const } } : {}),
      });

      const streamBatches: ServerLLMStreamBatch[] = [];
      const toolCallsAcc = new Map<number, StreamingToolCallAccumulatorEntry>();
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
        const deltaObj = chunk.choices[0]?.delta;
        const delta = deltaObj?.content || "";
        if (delta) {
          fullText += delta;
        }
        if (deltaObj && "tool_calls" in deltaObj) {
          accumulateOpenAIToolCalls(toolCallsAcc, deltaObj.tool_calls);
        }
        const batch: ServerLLMStreamBatch = {
          index: idx++,
          delta,
          content: fullText,
          timestamp: new Date().toISOString(),
          raw: chunk.choices[0],
        };
        streamBatches.push(batch);
        onStreamBatch?.(batch);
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

      const toolCalls = finalizeOpenAIToolCalls(toolCallsAcc);
      return { text: fullText, streamBatches, ...(toolCalls.length > 0 ? { toolCalls } : {}) };
    } catch {
      // Fallback to non-streaming if stream mode encountered an issue
      const startedAt = Date.now();
      const completion = await groq.chat.completions.create({
        model: resolvedModel,
        messages: promptMessages,
        temperature: resolvedTemperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        stream: false,
        ...(groqTools ? { tools: groqTools } : {}),
        ...(useJsonResponseFormat ? { response_format: { type: "json_object" as const } } : {}),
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
      const choiceMsg = "choices" in completion ? completion.choices[0]?.message : undefined;
      const text = choiceMsg?.content || "";
      const toolCalls = extractOpenAIMessageToolCalls(choiceMsg);
      const fallbackBatches: ServerLLMStreamBatch[] = text
        ? [
            {
              index: 0,
              delta: text,
              content: text,
              timestamp: new Date().toISOString(),
              raw: "choices" in completion ? completion.choices[0] : completion,
            },
          ]
        : [];
      if (fallbackBatches[0]) {
        onStreamBatch?.(fallbackBatches[0]);
      }
      return {
        text,
        streamBatches: fallbackBatches,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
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

  const promptMessages = toOpenAIChatMessages(effectiveSystemPrompt, messages);
  const anthropicTools = hasTools && tools ? toAnthropicTools(tools) : undefined;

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
            messages: toAnthropicMessages(messages),
            ...(anthropicTools ? { tools: anthropicTools } : {}),
            stream: streamEnabled,
          }
        : {
            model: modelName,
            messages: promptMessages,
            temperature: resolvedTemperature,
            ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
            ...(openAITools ? { tools: openAITools } : {}),
            stream: streamEnabled,
            ...(useJsonResponseFormat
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
      content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
      choices?: Array<{ message?: { content?: string; tool_calls?: unknown } }>;
    };
    if (provider === "anthropic") {
      const text = (json.content || [])
        .filter((b) => b.type === "text" || b.text !== undefined)
        .map((b) => b.text || "")
        .join("");
      const toolCalls: LLMToolCall[] = (json.content || [])
        .filter((b) => b.type === "tool_use" && b.name)
        .map((b, i) => ({
          id: b.id || `call_${i}_${Date.now()}`,
          name: b.name!,
          arguments: JSON.stringify(b.input ?? {}),
        }));
      return { text, streamBatches: [], ...(toolCalls.length > 0 ? { toolCalls } : {}) };
    }
    const msg = json.choices?.[0]?.message;
    const content = msg?.content || "";
    const toolCalls = extractOpenAIMessageToolCalls(msg);
    return { text: content, streamBatches: [], ...(toolCalls.length > 0 ? { toolCalls } : {}) };
  }

  const streamBatches: ServerLLMStreamBatch[] = [];
  const openAIToolCallsAcc = new Map<number, StreamingToolCallAccumulatorEntry>();
  const anthropicToolBlocks = new Map<number, StreamingToolCallAccumulatorEntry>();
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
          index?: number;
          content_block?: { type?: string; id?: string; name?: string };
          delta?: { type?: string; text?: string; partial_json?: string };
          choices?: Array<{ delta?: { content?: string; tool_calls?: unknown } }>;
        };
        let delta = "";
        if (provider === "anthropic") {
          if (
            parsed.type === "content_block_start" &&
            parsed.content_block?.type === "tool_use" &&
            typeof parsed.index === "number"
          ) {
            anthropicToolBlocks.set(parsed.index, {
              id: parsed.content_block.id || `call_${parsed.index}_${Date.now()}`,
              name: parsed.content_block.name || "",
              arguments: "",
            });
          } else if (parsed.type === "content_block_delta") {
            if (parsed.delta?.type === "input_json_delta" && typeof parsed.index === "number") {
              const entry = anthropicToolBlocks.get(parsed.index);
              if (entry && parsed.delta.partial_json) {
                entry.arguments += parsed.delta.partial_json;
              }
            } else {
              delta = parsed.delta?.text || "";
            }
          }
        } else {
          const choiceDelta = parsed.choices?.[0]?.delta;
          delta = choiceDelta?.content || "";
          if (choiceDelta?.tool_calls) {
            accumulateOpenAIToolCalls(openAIToolCallsAcc, choiceDelta.tool_calls);
          }
        }
        if (delta) {
          fullText += delta;
        }
        const batch: ServerLLMStreamBatch = {
          index: idx++,
          delta,
          content: fullText,
          timestamp: new Date().toISOString(),
          raw: parsed,
        };
        streamBatches.push(batch);
        onStreamBatch?.(batch);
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

  const streamedToolCalls =
    provider === "anthropic"
      ? finalizeOpenAIToolCalls(anthropicToolBlocks)
      : finalizeOpenAIToolCalls(openAIToolCallsAcc);

  // Fallback if reader didn't yield batches or tool calls (e.g. non-streaming JSON endpoint response)
  if (!fullText && streamedToolCalls.length === 0 && streamBatches.length === 0) {
    try {
      const json = (
        rawBody.trim()
          ? JSON.parse(rawBody)
          : await res.json()
      ) as {
        content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
        choices?: Array<{ message?: { content?: string; tool_calls?: unknown } }>;
      };
      if (provider === "anthropic") {
        const content = (json.content || [])
          .filter((b) => b.type === "text" || b.text !== undefined)
          .map((b) => b.text || "")
          .join("");
        const toolCalls: LLMToolCall[] = (json.content || [])
          .filter((b) => b.type === "tool_use" && b.name)
          .map((b, i) => ({
            id: b.id || `call_${i}_${Date.now()}`,
            name: b.name!,
            arguments: JSON.stringify(b.input ?? {}),
          }));
        const fallbackBatches: ServerLLMStreamBatch[] = content
          ? [
              {
                index: 0,
                delta: content,
                content,
                timestamp: new Date().toISOString(),
                raw: json,
              },
            ]
          : [];
        if (fallbackBatches[0]) {
          onStreamBatch?.(fallbackBatches[0]);
        }
        return {
          text: content,
          streamBatches: fallbackBatches,
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        };
      }
      const msg = json.choices?.[0]?.message;
      const content = msg?.content || "";
      const toolCalls = extractOpenAIMessageToolCalls(msg);
      const fallbackBatches: ServerLLMStreamBatch[] = content
        ? [
            {
              index: 0,
              delta: content,
              content,
              timestamp: new Date().toISOString(),
              raw: json,
            },
          ]
        : [];
      if (fallbackBatches[0]) {
        onStreamBatch?.(fallbackBatches[0]);
      }
      return {
        text: content,
        streamBatches: fallbackBatches,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      };
    } catch {
      // return as-is
    }
  }

  return {
    text: fullText,
    streamBatches,
    ...(streamedToolCalls.length > 0 ? { toolCalls: streamedToolCalls } : {}),
  };
}
