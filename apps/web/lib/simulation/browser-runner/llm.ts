import type {
  BrowserLLMResult,
  BrowserLLMStreamBatch,
  CallBrowserLLMArgs,
} from "./types";
import { buildCustomLLMHeaders, resolveCustomChatCompletionsUrl } from "../langgraph";
import {
  accumulateOpenAIToolCalls,
  extractOpenAIMessageToolCalls,
  finalizeOpenAIToolCalls,
  toAnthropicMessages,
  toAnthropicTools,
  toOpenAITools,
  type LLMToolCall,
  type StreamingToolCallAccumulatorEntry,
  type ToolChatMessage,
} from "../toolCalling";

function toOpenAIMessages(systemPrompt: string, messages: ToolChatMessage[]) {
  return [
    { role: "system", content: systemPrompt },
    ...messages.map((m) => {
      if (m.role === "tool") {
        return {
          role: "tool",
          tool_call_id: m.tool_call_id || "tool_call",
          ...(m.name ? { name: m.name } : {}),
          content: m.content,
        };
      }
      if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        return {
          role: "assistant",
          content: m.content || "",
          tool_calls: m.tool_calls,
        };
      }
      return { role: m.role, content: m.content };
    }),
  ];
}

async function readOpenAICompatibleResponse(
  res: Response,
  streamEnabled: boolean,
): Promise<BrowserLLMResult> {
  if (!streamEnabled) {
    const data = await res.json();
    const msg = data.choices?.[0]?.message;
    const content = msg?.content || "";
    const toolCalls = extractOpenAIMessageToolCalls(msg);
    return {
      text: content,
      streamBatches: [],
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  }

  const streamBatches: BrowserLLMStreamBatch[] = [];
  const toolCallsAcc = new Map<number, StreamingToolCallAccumulatorEntry>();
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
      try {
        const parsed = JSON.parse(trimmed.slice(6));
        const choiceDelta = parsed.choices?.[0]?.delta;
        const delta = choiceDelta?.content || "";
        if (delta) fullText += delta;
        if (choiceDelta?.tool_calls) {
          accumulateOpenAIToolCalls(toolCallsAcc, choiceDelta.tool_calls);
        }
        streamBatches.push({
          index: idx++,
          delta,
          content: fullText,
          timestamp: new Date().toISOString(),
          raw: parsed.choices?.[0],
        });
      } catch {}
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
    } catch {}
  }

  const streamedToolCalls = finalizeOpenAIToolCalls(toolCallsAcc);

  if (!fullText && streamedToolCalls.length === 0 && streamBatches.length === 0) {
    try {
      const data = rawBody.trim() ? JSON.parse(rawBody) : await res.json();
      const msg = data.choices?.[0]?.message;
      const content = msg?.content || "";
      const toolCalls = extractOpenAIMessageToolCalls(msg);
      return {
        text: content,
        streamBatches: content
          ? [
              {
                index: 0,
                delta: content,
                content,
                timestamp: new Date().toISOString(),
                raw: data,
              },
            ]
          : [],
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      };
    } catch {}
  }

  return {
    text: fullText,
    streamBatches,
    ...(streamedToolCalls.length > 0 ? { toolCalls: streamedToolCalls } : {}),
  };
}

/**
 * Direct browser LLM invocation via client-side fetch.
 * Returns the actual response string from the provider or throws the actual error.
 * Zero mocked strings.
 */
export async function callBrowserLLM(args: CallBrowserLLMArgs): Promise<BrowserLLMResult> {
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
  } = args;

  if (messages.length === 0) {
    throw new Error(`Cannot invoke ${provider.toUpperCase()}: No messages or prompt provided.`);
  }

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

  const isDefaultPresetUrl =
    (provider === "groq" && customUrl === "https://api.groq.com/openai/v1/chat/completions") ||
    (provider === "openai" && customUrl === "https://api.openai.com/v1/chat/completions") ||
    (provider === "anthropic" && customUrl === "https://api.anthropic.com/v1/messages");

  // 1. Custom / Local LLM (Ollama, local vLLM, OpenAI-compatible RAW API, etc.)
  if (
    provider === "custom" ||
    provider === "ollama" ||
    (customUrl && !isDefaultPresetUrl)
  ) {
    const url = resolveCustomChatCompletionsUrl(
      customUrl || "http://localhost:11434/v1/chat/completions",
    );
    const promptMessages = toOpenAIMessages(effectiveSystemPrompt, messages);
    const headers = buildCustomLLMHeaders({ headersJson, apiKey, provider });
    let res: Response;
    try {
      res = await fetch(url, {
        method: method || "POST",
        headers,
        body: JSON.stringify({
          model: modelName,
          messages: promptMessages,
          temperature: resolvedTemperature,
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          ...(openAITools ? { tools: openAITools } : {}),
          stream: streamEnabled,
          ...(useJsonResponseFormat ? { response_format: { type: "json_object" } } : {}),
        }),
      });
    } catch (netErr: unknown) {
      throw new Error(
        `Failed to connect to custom LLM at ${url}: ${netErr instanceof Error ? netErr.message : String(netErr)}. Ensure your local model or server is running with CORS enabled.`,
      );
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Custom LLM endpoint (${url}) returned HTTP ${res.status}: ${errText}`);
    }

    return await readOpenAICompatibleResponse(res, streamEnabled);
  }

  // 2. Groq & OpenAI (OpenAI-compatible chat completions)
  if (provider === "groq" || provider === "openai") {
    if (!apiKey) {
      throw new Error(`Missing API Key: ${provider.toUpperCase()} requires a valid API key.`);
    }
    const url =
      provider === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";

    const promptMessages = toOpenAIMessages(effectiveSystemPrompt, messages);

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          messages: promptMessages,
          temperature: resolvedTemperature,
          ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
          ...(openAITools ? { tools: openAITools } : {}),
          stream: streamEnabled,
          ...(useJsonResponseFormat ? { response_format: { type: "json_object" } } : {}),
        }),
      });
    } catch (netErr: unknown) {
      throw new Error(
        `Network failure connecting to ${provider.toUpperCase()} (${url}): ${netErr instanceof Error ? netErr.message : String(netErr)}`,
      );
    }

    if (!res.ok) {
      let errMsg = "";
      try {
        const errJson = await res.json();
        errMsg = errJson.error?.message || errJson.message || JSON.stringify(errJson);
      } catch {
        errMsg = await res.text();
      }
      throw new Error(`${provider.toUpperCase()} API error (${res.status}): ${errMsg}`);
    }

    return await readOpenAICompatibleResponse(res, streamEnabled);
  }

  // 3. Anthropic Messages API
  if (provider === "anthropic") {
    if (!apiKey) {
      throw new Error(`Missing API Key: Anthropic requires a valid API key.`);
    }
    const anthropicTools = hasTools && tools ? toAnthropicTools(tools) : undefined;
    let res: Response;
    try {
      res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: modelName || "claude-3-5-sonnet-20241022",
          system: effectiveSystemPrompt,
          messages: toAnthropicMessages(messages),
          ...(anthropicTools ? { tools: anthropicTools } : {}),
          max_tokens: maxTokens ?? 1024,
          stream: streamEnabled,
        }),
      });
    } catch (netErr: unknown) {
      throw new Error(
        `Network failure connecting to Anthropic: ${netErr instanceof Error ? netErr.message : String(netErr)}`,
      );
    }

    if (!res.ok) {
      let errMsg = "";
      try {
        const errJson = await res.json();
        errMsg = errJson.error?.message || errJson.message || JSON.stringify(errJson);
      } catch {
        errMsg = await res.text();
      }
      throw new Error(`Anthropic API error (${res.status}): ${errMsg}`);
    }

    const streamBatches: BrowserLLMStreamBatch[] = [];
    const anthropicToolBlocks = new Map<number, StreamingToolCallAccumulatorEntry>();
    let fullText = "";
    let idx = 0;

    if (streamEnabled && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed || trimmed === "data: [DONE]") continue;
            if (trimmed.startsWith("data: ")) {
              try {
                const parsed = JSON.parse(trimmed.slice(6)) as {
                  type?: string;
                  index?: number;
                  content_block?: { type?: string; id?: string; name?: string };
                  delta?: { type?: string; text?: string; partial_json?: string };
                };
                let delta = "";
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
                if (delta) fullText += delta;
                streamBatches.push({
                  index: idx++,
                  delta,
                  content: fullText,
                  timestamp: new Date().toISOString(),
                  raw: parsed,
                });
              } catch {}
            }
          }
        }
      } catch {}
    }

    const streamedToolCalls = finalizeOpenAIToolCalls(anthropicToolBlocks);

    if (!fullText && streamedToolCalls.length === 0 && streamBatches.length === 0) {
      try {
        const data = (await res.json()) as {
          content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: unknown }>;
        };
        const content = (data.content || [])
          .filter((b) => b.type === "text" || b.text !== undefined)
          .map((b) => b.text || "")
          .join("");
        const toolCalls: LLMToolCall[] = (data.content || [])
          .filter((b) => b.type === "tool_use" && b.name)
          .map((b, i) => ({
            id: b.id || `call_${i}_${Date.now()}`,
            name: b.name!,
            arguments: JSON.stringify(b.input ?? {}),
          }));
        return {
          text: content,
          streamBatches: content
            ? [
                {
                  index: 0,
                  delta: content,
                  content,
                  timestamp: new Date().toISOString(),
                  raw: data,
                },
              ]
            : [],
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
        };
      } catch {}
    }

    return {
      text: fullText,
      streamBatches,
      ...(streamedToolCalls.length > 0 ? { toolCalls: streamedToolCalls } : {}),
    };
  }

  throw new Error(`Unsupported LLM provider: "${provider}". Please choose Groq, OpenAI, or Anthropic.`);
}

