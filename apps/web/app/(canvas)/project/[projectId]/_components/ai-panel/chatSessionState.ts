import type { CanvasContextReference } from "@workspace/types";
import { Message } from "./types";

export const AI_ERROR_MESSAGE_PREFIX =
  "Sorry, I encountered an error while designing the architecture:";

export function isAssistantErrorMessage(
  message: Pick<Message, "role" | "content" | "isError">,
): boolean {
  if (message.role !== "assistant") return false;
  return Boolean(
    message.isError || message.content.includes(AI_ERROR_MESSAGE_PREFIX),
  );
}

export interface ChatSessionStreamState {
  isLoading: boolean;
  streamingStatus: string;
  baselineConvexCount: number | null;
  optimisticUserMessage: Message | null;
  streamingMessage: Message | null;
  transientMessages: Message[];
  lastReasoning?: {
    content: string;
    reasoning: string;
  };
}

export function createEmptyChatSessionState(): ChatSessionStreamState {
  return {
    isLoading: false,
    streamingStatus: "",
    baselineConvexCount: null,
    optimisticUserMessage: null,
    streamingMessage: null,
    transientMessages: [],
  };
}

export function startChatSessionStream(
  prev: ChatSessionStreamState | undefined,
  params: {
    userMessage: string;
    references?: CanvasContextReference[];
    baselineConvexCount: number | null;
    timestamp?: Date;
  },
): ChatSessionStreamState {
  const now = params.timestamp ?? new Date();
  return {
    isLoading: true,
    streamingStatus: "Analyzing architecture...",
    baselineConvexCount: params.baselineConvexCount,
    optimisticUserMessage: {
      role: "user",
      content: params.userMessage,
      ...(params.references && params.references.length > 0
        ? { references: params.references }
        : {}),
      timestamp: now,
    },
    streamingMessage: {
      role: "assistant",
      content: "",
      isStreaming: true,
      timestamp: now,
    },
    transientMessages: [],
    lastReasoning: undefined,
  };
}

export function finalizePendingToolMarkers(
  content: string,
  failureReason: string,
): string {
  if (!content.includes("*⏳ Tool running: ")) return content;
  const cleanReason = failureReason.replace(/\s+/g, " ").trim().slice(0, 180);
  return content.replace(
    /^\*⏳ Tool running: `([^`]+)`\*(.*)$/gm,
    `*❌ Tool failed: \`$1\`*$2 :: ${cleanReason}`,
  );
}

export function stopChatSessionStream(
  prev: ChatSessionStreamState | undefined,
): ChatSessionStreamState {
  if (!prev) return createEmptyChatSessionState();
  const finalizedContent = prev.streamingMessage
    ? finalizePendingToolMarkers(
        prev.streamingMessage.content,
        "Generation stopped before tool completed",
      )
    : "";
  const partialStreaming =
    prev.streamingMessage && finalizedContent.trim()
      ? [{ ...prev.streamingMessage, content: finalizedContent, isStreaming: false }]
      : [];
  return {
    ...prev,
    isLoading: false,
    streamingStatus: "",
    streamingMessage: null,
    transientMessages: [...prev.transientMessages, ...partialStreaming],
  };
}

export function failChatSessionStream(
  prev: ChatSessionStreamState | undefined,
  errorContent: string,
  timestamp?: Date,
): ChatSessionStreamState {
  const base = prev ?? createEmptyChatSessionState();
  const finalizedContent = base.streamingMessage
    ? finalizePendingToolMarkers(
        base.streamingMessage.content,
        "Aborted due to error before tool result was received",
      )
    : "";
  const partialStreaming =
    base.streamingMessage && finalizedContent.trim()
      ? [{ ...base.streamingMessage, content: finalizedContent, isStreaming: false }]
      : [];
  return {
    ...base,
    isLoading: false,
    streamingStatus: "",
    streamingMessage: null,
    transientMessages: [
      ...base.transientMessages,
      ...partialStreaming,
      {
        role: "assistant",
        content: errorContent,
        isStreaming: false,
        isError: true,
        timestamp: timestamp ?? new Date(),
      },
    ],
  };
}

export function completeChatSessionStream(
  prev: ChatSessionStreamState | undefined,
  params: {
    assistantContent: string;
    assistantReasoning: string;
  },
): ChatSessionStreamState {
  const base = prev ?? createEmptyChatSessionState();
  const trimmedReasoning = params.assistantReasoning.trim();
  return {
    ...base,
    isLoading: false,
    streamingStatus: "",
    optimisticUserMessage: null,
    streamingMessage: null,
    lastReasoning:
      params.assistantContent && trimmedReasoning
        ? {
            content: params.assistantContent,
            reasoning: trimmedReasoning,
          }
        : base.lastReasoning,
  };
}

export function mergeSessionMessages(
  persistedMessages: Message[],
  session: ChatSessionStreamState | undefined,
): Message[] {
  const result = [...persistedMessages];
  if (!session) return result;

  if (session.lastReasoning && result.length > 0) {
    const lastIdx = result.length - 1;
    const last = result[lastIdx];
    if (
      last &&
      last.role === "assistant" &&
      !last.reasoning &&
      last.content === session.lastReasoning.content
    ) {
      result[lastIdx] = {
        ...last,
        reasoning: session.lastReasoning.reasoning,
      };
    }
  }

  const baseCount = session.baselineConvexCount;

  if (session.transientMessages.length > 0) {
    const recentPersisted = persistedMessages.slice(
      Math.max(0, baseCount ?? 0),
    );
    for (const tm of session.transientMessages) {
      const alreadyPersisted = recentPersisted.some(
        (pm) =>
          pm.role === tm.role &&
          (pm.content === tm.content ||
            (tm.isError && pm.content.includes(tm.content)) ||
            (!tm.isError &&
              pm.role === "assistant" &&
              pm.content.includes(AI_ERROR_MESSAGE_PREFIX) &&
              pm.content.startsWith(tm.content))),
      );
      if (!alreadyPersisted) {
        result.push(tm);
      }
    }
  }

  if (session.optimisticUserMessage) {
    const alreadyPersisted =
      baseCount !== null &&
      persistedMessages.length > baseCount &&
      persistedMessages[baseCount]?.role === "user" &&
      persistedMessages[baseCount]?.content ===
        session.optimisticUserMessage.content;

    if (!alreadyPersisted) {
      result.push(session.optimisticUserMessage);
    }
  }

  if (session.streamingMessage) {
    const persistedAssistantIdx =
      baseCount !== null ? baseCount + 1 : null;
    const persistedAssistant =
      persistedAssistantIdx !== null &&
      persistedMessages.length > persistedAssistantIdx
        ? persistedMessages[persistedAssistantIdx]
        : undefined;

    if (
      persistedAssistant &&
      persistedAssistant.role === "assistant" &&
      persistedAssistantIdx !== null
    ) {
      if (
        session.streamingMessage.reasoning?.trim() &&
        !persistedAssistant.reasoning
      ) {
        result[persistedAssistantIdx] = {
          ...persistedAssistant,
          reasoning: session.streamingMessage.reasoning.trim(),
        };
      }
    } else {
      result.push(session.streamingMessage);
    }
  }

  return result;
}
