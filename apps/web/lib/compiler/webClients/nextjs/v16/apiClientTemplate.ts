import { CompiledFile } from "@workspace/canvas/types";

/**
 * Generates the shared API client utility (`lib/api-client.ts`) for Next.js web applications.
 * Centralizes HTTP request execution, query param serialization, auth token injection,
 * and error handling so pages remain clean and unbloated.
 */
export function generateApiClientFile(hasAuth: boolean = false): CompiledFile {
  const content = `/**
 * Shared API Client Utility
 * Handles execution of API actions, query serialization, auth injection, and error handling.
 */

${hasAuth ? `import { getAuthBearerToken } from "./auth-token";\n` : ""}export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue | undefined;
}

export interface ApiToolCallFunction {
  name?: string;
  arguments?: string | JsonObject;
}

export interface ApiToolCall {
  id?: string;
  name?: string;
  type?: string;
  args?: JsonObject;
  arguments?: string | JsonObject;
  function?: ApiToolCallFunction;
  index?: number;
  [key: string]: JsonValue | ApiToolCallFunction | undefined;
}

export interface ApiActionOptions<TBody = JsonValue | object> {
  eventName: string;
  eventType: string;
  url: string;
  method: string;
  requireAuth?: boolean;
  customHeaders?: Record<string, string>;
  queryParams?: Record<string, string>;
  requestBody?: TBody;
  emitLog?: boolean;
  keepalive?: boolean;
  logId?: string;
  onStream?: (streamResult: ApiStreamResult) => void;
  onStreamStart?: (info: { threadId?: string }) => void;
  onStreamEnd?: (finalResult: ApiStreamResult) => void;
  onStreamError?: (error: Error | JsonObject | string) => void;
  onToolCall?: (toolCall: ApiToolCall) => void;
}

export type ApiStreamUsage = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  reasoning_tokens?: number;
};

export interface ApiStreamUpdate {
  node?: string;
  data: JsonObject | JsonValue;
}

export interface ApiStreamResult {
  content: string;
  response?: string;
  tokens: string[];
  reasoning?: string;
  reasoningTokens?: string[];
  updates?: ApiStreamUpdate[];
  custom?: JsonValue[];
  values?: JsonObject;
  toolCalls?: ApiToolCall[];
  usage?: ApiStreamUsage;
  threadId?: string;
  streamed: true;
  statusText?: string;
  raw?: string;
  done?: boolean;
}

function isJsonObject(value: JsonValue | object | null | undefined): value is JsonObject {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function extractLastMessageContent(value: JsonValue | undefined): string {
  if (!isJsonObject(value) || !("messages" in value)) return "";
  const msgs = value.messages;
  if (!Array.isArray(msgs) || msgs.length === 0) return "";
  const lastMsg = msgs[msgs.length - 1];
  if (typeof lastMsg === "string") return lastMsg;
  if (isJsonObject(lastMsg) && typeof lastMsg.content === "string") {
    return lastMsg.content;
  }
  return "";
}

function isApiStreamUsage(value: JsonValue | undefined): value is ApiStreamUsage {
  if (!isJsonObject(value)) return false;
  return (
    typeof value.input_tokens === "number" &&
    typeof value.output_tokens === "number" &&
    typeof value.total_tokens === "number"
  );
}

export interface ApiActionResult<TData = JsonValue, TBody = JsonValue | object> {
  id: string;
  eventName: string;
  eventType: string;
  timestamp: string;
  url: string;
  targetUrl?: string;
  method: string;
  status?: number;
  payload?: TBody;
  data: TData;
  error?: string;
}

export async function executeApiAction<TData = JsonValue, TBody = JsonValue | object>(
  options: ApiActionOptions<TBody>,
): Promise<ApiActionResult<TData, TBody>> {
  const {
    eventName,
    eventType,
    url,
    method,
    requireAuth,
    customHeaders,
    queryParams,
    requestBody,
    emitLog = true,
    keepalive = false,
    logId: providedLogId,
    onStream,
    onStreamStart,
    onStreamEnd,
    onStreamError,
    onToolCall,
  } = options;

  const timestamp = new Date().toLocaleTimeString();
  const logId = providedLogId || Math.random().toString(36).substring(2, 9);
  const isDebugLogsEnabled =
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_LOGS?.trim().toLowerCase() === "true" ||
    process.env.NEXT_PUBLIC_ENABLE_DEBUG_UI?.trim().toLowerCase() === "true";
  const dispatchActionLog = (entry: ApiActionResult<TData, TBody>) => {
    if (emitLog && isDebugLogsEnabled && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("dezign:layout-log", { detail: entry }));
    }
  };

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(customHeaders || {}),
    };

    if (
      customHeaders?.["Authorization"] &&
      customHeaders["Authorization"].trim() &&
      customHeaders["Authorization"] !== "Bearer <token>"
    ) {
      headers["Authorization"] = customHeaders["Authorization"].trim();
    }${hasAuth ? ` else if (requireAuth !== false) {
      try {
        const token = await getAuthBearerToken();
        if (token) {
          headers["Authorization"] = token;
        } else if (customHeaders?.["Authorization"]) {
          headers["Authorization"] = customHeaders["Authorization"];
        }
      } catch (_tokenErr) {
        if (customHeaders?.["Authorization"]) {
          headers["Authorization"] = customHeaders["Authorization"];
        }
      }
    }` : ` else if (customHeaders?.["Authorization"]) {
      headers["Authorization"] = customHeaders["Authorization"];
    }`}

    let targetUrl = url;
    if (targetUrl && targetUrl !== "#" && typeof requestBody === "object" && requestBody !== null) {
      Object.entries(requestBody as Record<string, unknown>).forEach(([k, v]) => {
        if (v !== undefined && v !== null && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) {
          const encoded = encodeURIComponent(String(v));
          targetUrl = targetUrl
            .replace(new RegExp(":" + k + "\\\\b", "g"), encoded)
            .replace(new RegExp("\\\\{" + k + "\\\\}", "g"), encoded);
        }
      });
    }
    if (queryParams && Object.keys(queryParams).length > 0 && targetUrl && targetUrl !== "#") {
      try {
        const urlObj = new URL(
          targetUrl,
          typeof window !== "undefined" ? window.location.origin : "http://localhost:3000",
        );
        Object.entries(queryParams).forEach(([k, v]) => {
          if (v !== undefined && v !== null) {
            urlObj.searchParams.set(k, String(v));
          }
        });
        targetUrl = urlObj.toString();
      } catch (_urlErr) {}
    }

    const fetchOptions: RequestInit = {
      method: method || "POST",
      headers,
      credentials: "include",
      ...(keepalive ? { keepalive: true } : {}),
    };

    if (
      method === "POST" ||
      method === "PUT" ||
      method === "PATCH" ||
      (method === "DELETE" && requestBody !== undefined)
    ) {
      if (requestBody !== undefined) {
        fetchOptions.body =
          typeof requestBody === "string" ? requestBody : JSON.stringify(requestBody);
      }
    }

    let resData: JsonValue | ApiStreamResult = null;
    let status: number | undefined = undefined;

    if (targetUrl && targetUrl !== "#") {
      const res = await fetch(targetUrl, fetchOptions);
      status = res.status;
      const cType = res.headers.get("content-type") || "";
      if (cType.includes("text/event-stream")) {
        const tokens: string[] = [];
        const reasoningTokens: string[] = [];
        const updates: ApiStreamUpdate[] = [];
        const custom: JsonValue[] = [];
        const toolCalls: ApiToolCall[] = [];
        let latestUsage: ApiStreamUsage | undefined = undefined;
        let latestValues: JsonObject | undefined = undefined;
        let lastSessionId: string | undefined = undefined;
        let isDone = false;
        let rawAccumulated = "";

        const buildStreamData = (): ApiStreamResult => {
          let finalContent = tokens.join("");
          if (!finalContent && updates.length > 0) {
            for (let i = updates.length - 1; i >= 0; i--) {
              const u = updates[i]?.data;
              if (isJsonObject(u)) {
                const innerValues = Object.values(u);
                for (const iv of [u, ...innerValues]) {
                  const extracted = extractLastMessageContent(iv);
                  if (extracted) {
                    finalContent = extracted;
                    break;
                  }
                }
              }
              if (finalContent) break;
            }
          }
          if (!finalContent) {
            finalContent = extractLastMessageContent(latestValues);
          }

          return {
            content: finalContent,
            response: finalContent,
            tokens: [...tokens],
            reasoning: reasoningTokens.join(""),
            reasoningTokens: [...reasoningTokens],
            updates: [...updates],
            custom: [...custom],
            values: latestValues,
            toolCalls: [...toolCalls],
            usage: latestUsage,
            threadId: lastSessionId,
            streamed: true,
            statusText: res.statusText,
            raw: rawAccumulated,
            done: isDone,
          };
        };

        const processSseLine = (trimmed: string) => {
          if (!trimmed.startsWith("data: ")) return;
          const dataStr = trimmed.slice(6).trim();
          if (dataStr === "[DONE]") {
            isDone = true;
            return;
          }
          try {
            const parsed = JSON.parse(dataStr) as JsonValue;
            if (!isJsonObject(parsed)) {
              tokens.push(String(parsed));
              return;
            }
            const parsedThreadId =
              typeof parsed.threadId === "string"
                ? parsed.threadId
                : typeof parsed.thread_id === "string"
                  ? parsed.thread_id
                  : undefined;

            if (parsed.type === "stream_start") {
              if (parsedThreadId) {
                lastSessionId = parsedThreadId;
              }
              onStreamStart?.({ threadId: lastSessionId });
            }
            if (parsed.type === "session" && parsedThreadId) {
              lastSessionId = parsedThreadId;
            }
            if (parsed.type === "reasoning" || parsed.reasoning !== undefined) {
              const rText = typeof parsed.reasoning === "string" ? parsed.reasoning : JSON.stringify(parsed.reasoning);
              if (rText) reasoningTokens.push(rText);
            }
            if (parsed.type === "update" || parsed.mode === "updates") {
              updates.push({
                node: typeof parsed.node === "string" ? parsed.node : undefined,
                data: parsed.data ?? parsed,
              });
            }
            if (parsed.type === "custom" || parsed.mode === "custom") {
              custom.push(parsed.data ?? parsed);
            }
            if (parsed.type === "values" || parsed.mode === "values") {
              const rawValues = parsed.data ?? parsed;
              if (isJsonObject(rawValues)) {
                latestValues = rawValues;
              }
            }
            if (
              parsed.type === "tool_call" ||
              parsed.type === "tool_call_chunk" ||
              parsed.tool_call !== undefined ||
              parsed.tool_calls !== undefined
            ) {
              const rawTc = parsed.data ?? parsed.tool_call ?? parsed.tool_calls ?? parsed;
              const tc: ApiToolCall = isJsonObject(rawTc) ? (rawTc as ApiToolCall) : { value: rawTc };
              toolCalls.push(tc);
              onToolCall?.(tc);
            }
            if (parsed.type === "usage" || parsed.usage !== undefined) {
              const candidateUsage = parsed.usage ?? parsed.data ?? parsed;
              if (isApiStreamUsage(candidateUsage)) {
                latestUsage = candidateUsage;
              }
            }
            if (parsed.type === "stream_end") {
              isDone = true;
              if (parsedThreadId) {
                lastSessionId = parsedThreadId;
              }
              if (isApiStreamUsage(parsed.usage)) {
                latestUsage = parsed.usage;
              }
            }
            if (parsed.type === "stream_error" || parsed.type === "error") {
              const rawErr = parsed.error ?? parsed.data ?? parsed;
              const normalizedSseError =
                typeof rawErr === "string"
                  ? rawErr
                  : isJsonObject(rawErr)
                    ? rawErr
                    : JSON.stringify(rawErr);
              onStreamError?.(normalizedSseError);
            }
            if (typeof parsed.token === "string") {
              tokens.push(parsed.token);
            } else if (isJsonObject(parsed.token) && typeof parsed.token.content === "string") {
              tokens.push(parsed.token.content);
            } else if (typeof parsed.content === "string" && parsed.type !== "reasoning" && parsed.type !== "stream_end") {
              tokens.push(parsed.content);
            } else if (parsed.type === "token" && parsed.token !== undefined) {
              tokens.push(typeof parsed.token === "object" ? JSON.stringify(parsed.token) : String(parsed.token));
            }
          } catch {
            tokens.push(dataStr);
          }
        };

        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let lineBuffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const textChunk = decoder.decode(value, { stream: true });
            rawAccumulated += textChunk;
            lineBuffer += textChunk;

            const lines = lineBuffer.split("\\n");
            lineBuffer = lines.pop() ?? "";
            let updated = false;
            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith("data: ")) {
                processSseLine(trimmed);
                updated = true;
              }
            }
            if (updated) {
              const streamData = buildStreamData();
              resData = streamData;
              onStream?.(streamData);
            }
          }

          if (lineBuffer.trim()) {
            processSseLine(lineBuffer.trim());
          }
          isDone = true;
          const finalStreamData = buildStreamData();
          resData = finalStreamData;
          onStream?.(finalStreamData);
          onStreamEnd?.(finalStreamData);
        } else {
          const rawText = await res.text();
          rawAccumulated = rawText;
          for (const line of rawText.split("\\n")) {
            processSseLine(line.trim());
          }
          isDone = true;
          const finalStreamData = buildStreamData();
          resData = finalStreamData;
          onStream?.(finalStreamData);
          onStreamEnd?.(finalStreamData);
        }
      } else if (cType.includes("text/plain")) {
        let textAccumulated = "";
        const tokens: string[] = [];

        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const textChunk = decoder.decode(value, { stream: true });
            textAccumulated += textChunk;
            tokens.push(textChunk);
            const streamChunk: ApiStreamResult = {
              content: textAccumulated,
              response: textAccumulated,
              tokens: [...tokens],
              streamed: true,
              statusText: res.statusText,
              raw: textAccumulated,
              done: false,
            };
            resData = streamChunk;
            onStream?.(streamChunk);
          }
        } else {
          const text = await res.text();
          textAccumulated = text;
          tokens.push(text);
        }

        const finalTextStream: ApiStreamResult = {
          content: textAccumulated,
          response: textAccumulated,
          tokens,
          streamed: true,
          statusText: res.statusText,
          raw: textAccumulated,
          done: true,
        };
        resData = finalTextStream;
        onStream?.(finalTextStream);
        onStreamEnd?.(finalTextStream);
      } else {
        const text = await res.text().catch(() => "");
        if (!text) {
          resData = { statusText: res.statusText };
        } else {
          try {
            resData = JSON.parse(text);
          } catch {
            resData = { text, statusText: res.statusText };
          }
        }
      }
    } else {
      resData = {
        success: true,
        message: "Action '" + eventName + "' (" + eventType + ") triggered successfully",
        timestamp: new Date().toISOString(),
      };
    }

    const actionResult: ApiActionResult<TData, TBody> = {
      id: logId,
      eventName,
      eventType,
      timestamp,
      url: targetUrl || "N/A",
      targetUrl: targetUrl || "N/A",
      method: method || "TRIGGER",
      status,
      payload: requestBody,
      data: resData as TData,
    };
    dispatchActionLog(actionResult);
    return actionResult;
  } catch (err) {
    const normalizedError =
      err instanceof Error
        ? err
        : typeof err === "string"
          ? err
          : err && typeof err === "object" && !Array.isArray(err)
            ? (err as JsonObject)
            : String(err);
    onStreamError?.(normalizedError);
    const errorMessage = err instanceof Error ? err.message : "Request failed";
    const errorResult: ApiActionResult<TData, TBody> = {
      id: logId,
      eventName,
      eventType,
      timestamp,
      url: url || "N/A",
      targetUrl: url || "N/A",
      method: method || "TRIGGER",
      error: errorMessage,
      data: null as never,
    };
    dispatchActionLog(errorResult);
    return errorResult;
  }
}
`;

  return {
    filename: "lib/api-client.ts",
    language: "typescript",
    content,
  };
}
