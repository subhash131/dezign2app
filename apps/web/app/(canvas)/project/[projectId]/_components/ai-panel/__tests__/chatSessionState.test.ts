import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { toast } from "sonner";
import {
  AI_ERROR_MESSAGE_PREFIX,
  completeChatSessionStream,
  failChatSessionStream,
  isAssistantErrorMessage,
  mergeSessionMessages,
  startChatSessionStream,
  stopChatSessionStream,
} from "../chatSessionState";
import { parseAssistantMessageSegments } from "../aiMessageUtils";
import { useCanvasAiAssistant } from "../useCanvasAiAssistant";
import type { Message } from "../types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/project/proj_1",
}));

vi.mock("@xyflow/react", () => ({
  useReactFlow: () => ({
    screenToFlowPosition: () => ({ x: 0, y: 0 }),
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    info: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    convex: {
      token: vi.fn().mockResolvedValue({ data: { token: "test-token" } }),
    },
  },
}));

vi.mock("@/lib/ai/engineRouting", () => ({
  resolveCanvasAiRequestTarget: vi.fn().mockResolvedValue({
    fetchUrl: "/api/ai/canvas-assistant",
    isDirectSidecar: false,
  }),
}));

vi.mock("@/lib/stores/backendCanvasStore", () => {
  const state = {
    nodes: [],
    schemaNodes: [],
    edges: [],
    endpoints: [],
    events: [],
  };
  const useBackendCanvasStore = Object.assign(
    (selector: (s: typeof state) => unknown) => selector(state),
    { getState: () => state },
  );
  return {
    useBackendCanvasStore,
    getCombinedCanvasNodes: (s: typeof state) => s.nodes,
    selectSchemaNodes: (s: typeof state) => s.schemaNodes,
    selectCanvasNodeById: () => undefined,
  };
});

vi.mock("@/lib/stores/aiModelStore", () => ({
  useAiModelStore: {
    getState: () => ({
      activeSelection: { mode: "builtin" },
      connections: [],
      getActiveLlmConfig: () => undefined,
    }),
  },
}));

describe("chatSessionState helpers", () => {
  it("merges persisted messages with optimistic user and streaming assistant messages without duplication", () => {
    const persisted: Message[] = [
      { id: "m1" as Id<"project_chat_messages">, role: "user", content: "Old Q" },
      { id: "m2" as Id<"project_chat_messages">, role: "assistant", content: "Old A" },
    ];

    const started = startChatSessionStream(undefined, {
      userMessage: "New Q",
      baselineConvexCount: 2,
    });

    const beforeUserPersisted = mergeSessionMessages(persisted, started);
    expect(beforeUserPersisted.map((m) => [m.role, m.content, m.isStreaming])).toEqual([
      ["user", "Old Q", undefined],
      ["assistant", "Old A", undefined],
      ["user", "New Q", undefined],
      ["assistant", "", true],
    ]);

    // Once Convex adds the user message, optimisticUserMessage is not duplicated
    const afterUserPersisted: Message[] = [
      ...persisted,
      { id: "m3" as Id<"project_chat_messages">, role: "user", content: "New Q" },
    ];
    const withStreamingChunk = {
      ...started,
      streamingMessage: {
        role: "assistant" as const,
        content: "Streaming reply",
        reasoning: "Thinking...",
        isStreaming: true,
      },
    };
    const mergedMidStream = mergeSessionMessages(
      afterUserPersisted,
      withStreamingChunk,
    );
    expect(mergedMidStream).toHaveLength(4);
    expect(mergedMidStream[3]).toMatchObject({
      role: "assistant",
      content: "Streaming reply",
      reasoning: "Thinking...",
      isStreaming: true,
    });

    // Once Convex persists the assistant message, reasoning is preserved and streamingMessage is not duplicated
    const afterAssistantPersisted: Message[] = [
      ...afterUserPersisted,
      {
        id: "m4" as Id<"project_chat_messages">,
        role: "assistant",
        content: "Streaming reply",
      },
    ];
    const mergedAfterPersist = mergeSessionMessages(
      afterAssistantPersisted,
      withStreamingChunk,
    );
    expect(mergedAfterPersist).toHaveLength(4);
    expect(mergedAfterPersist[3]).toMatchObject({
      id: "m4",
      content: "Streaming reply",
      reasoning: "Thinking...",
    });
  });

  it("keeps partial content on stop and error content on fail, and clears streaming on complete", () => {
    const active = {
      ...startChatSessionStream(undefined, {
        userMessage: "Prompt",
        baselineConvexCount: 0,
      }),
      streamingMessage: {
        role: "assistant" as const,
        content: "Partial text",
        isStreaming: true,
      },
    };

    const stopped = stopChatSessionStream(active);
    expect(stopped.isLoading).toBe(false);
    expect(stopped.streamingMessage).toBeNull();
    expect(stopped.transientMessages).toHaveLength(1);
    expect(stopped.transientMessages[0]).toMatchObject({
      content: "Partial text",
      isStreaming: false,
    });

    const failed = failChatSessionStream(active, "Error occurred");
    expect(failed.isLoading).toBe(false);
    expect(failed.transientMessages.map((m) => m.content)).toEqual([
      "Partial text",
      "Error occurred",
    ]);

    const completed = completeChatSessionStream(active, {
      assistantContent: "Final text",
      assistantReasoning: "Thought",
    });
    expect(completed.isLoading).toBe(false);
    expect(completed.streamingMessage).toBeNull();
    expect(completed.lastReasoning).toEqual({
      content: "Final text",
      reasoning: "Thought",
    });
  });
});

describe("useCanvasAiAssistant session isolation", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function createControllableNdjsonStream(signal?: AbortSignal) {
    let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controllerRef = controller;
        signal?.addEventListener("abort", () => {
          try {
            controller.error(new DOMException("Aborted", "AbortError"));
          } catch {
            // Stream may already be closed
          }
        });
      },
    });
    return {
      stream,
      pushLine(payload: Record<string, unknown>) {
        controllerRef?.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      },
      close() {
        controllerRef?.close();
      },
    };
  }

  it("isolates streaming indicator, stop button state, and streamed chunks when switching or creating a new chat", async () => {
    const streams: Array<ReturnType<typeof createControllableNdjsonStream>> = [];

    global.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      const ctrl = createControllableNdjsonStream(init?.signal ?? undefined);
      streams.push(ctrl);
      return Promise.resolve(
        new Response(ctrl.stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    }) as unknown as typeof fetch;

    const chatA = "chat_a" as Id<"project_chats">;
    const chatB = "chat_b" as Id<"project_chats">;
    const chatC = "chat_c" as Id<"project_chats">;

    const createChat = vi.fn().mockResolvedValue(chatC);
    const addMessage = vi.fn().mockResolvedValue(null);
    const updateChatTitleMutation = vi.fn().mockResolvedValue(null);
    const setActiveChatId = vi.fn();

    const chatBPersisted: Message[] = [
      {
        id: "b1" as Id<"project_chat_messages">,
        role: "assistant",
        content: "Existing response in Chat B",
      },
    ];

    const { result, rerender } = renderHook(
      (props: {
        activeChatId: Id<"project_chats"> | null;
        activeSessionKey: string;
        persistedMessages: Message[];
      }) =>
        useCanvasAiAssistant({
          projectId: "proj_1",
          activeChatId: props.activeChatId,
          activeSessionKey: props.activeSessionKey,
          setActiveChatId,
          convexMessages: [],
          persistedMessages: props.persistedMessages,
          createChat,
          addMessage,
          updateChatTitleMutation,
        }),
      {
        initialProps: {
          activeChatId: chatA as Id<"project_chats"> | null,
          activeSessionKey: chatA as string,
          persistedMessages: [] as Message[],
        },
      },
    );

    // 1. Start streaming in Chat A
    act(() => {
      result.current.setInput("Design Chat A");
    });
    await act(async () => {
      void result.current.handleSubmit();
      await Promise.resolve();
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.streamingChatIds.has(chatA)).toBe(true);

    // Wait for fetch to start on Chat A
    await vi.waitFor(() => expect(streams).toHaveLength(1));

    act(() => {
      streams[0]!.pushLine({ type: "text", content: "Hello from Chat A" });
    });

    await vi.waitFor(() =>
      expect(
        result.current.messages.some((m) => m.content === "Hello from Chat A"),
      ).toBe(true),
    );

    // 2. Switch to existing Chat B while Chat A is still streaming
    rerender({
      activeChatId: chatB,
      activeSessionKey: chatB,
      persistedMessages: chatBPersisted,
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingStatus).toBe("");
    expect(result.current.messages).toEqual(chatBPersisted);

    // Push more chunks to Chat A while viewing Chat B -> Chat B must remain untouched
    act(() => {
      streams[0]!.pushLine({ type: "text", content: " - more A" });
      streams[0]!.pushLine({
        type: "tool_call",
        name: "upsert_service",
        message: "API",
      });
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingStatus).toBe("");
    expect(result.current.messages).toEqual(chatBPersisted);

    // 3. Create a new chat window (draft:1) -> no streaming animation or Stop button
    rerender({
      activeChatId: null,
      activeSessionKey: "draft:1",
      persistedMessages: [],
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingStatus).toBe("");
    expect(result.current.messages).toEqual([]);

    // 4. Send a prompt in the new chat -> creates chatC and streams independently
    act(() => {
      result.current.setInput("Design Chat C");
    });
    await act(async () => {
      void result.current.handleSubmit();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(createChat).toHaveBeenCalledTimes(1));
    expect(setActiveChatId).toHaveBeenCalledWith(chatC);

    // Simulate parent updating activeChatId/activeSessionKey to chatC
    rerender({
      activeChatId: chatC,
      activeSessionKey: chatC,
      persistedMessages: [],
    });

    await vi.waitFor(() => expect(streams).toHaveLength(2));
    act(() => {
      streams[1]!.pushLine({ type: "text", content: "Hello from Chat C" });
    });

    await vi.waitFor(() =>
      expect(
        result.current.messages.some((m) => m.content === "Hello from Chat C"),
      ).toBe(true),
    );

    // Stop Chat C -> only Chat C stops; Chat A keeps streaming
    act(() => {
      result.current.handleStop();
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.streamingChatIds.has(chatC)).toBe(false);
    expect(result.current.streamingChatIds.has(chatA)).toBe(true);

    // 5. Switch back to Chat A -> Chat A's live stream, status, and chunks are visible
    rerender({
      activeChatId: chatA,
      activeSessionKey: chatA,
      persistedMessages: [
        {
          id: "a1" as Id<"project_chat_messages">,
          role: "user",
          content: "Design Chat A",
        },
      ],
    });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.streamingStatus).toBe("Applying: upsert_service...");
    expect(result.current.messages[1]?.content).toContain(
      "Hello from Chat A - more A",
    );

    // Finish Chat A stream
    await act(async () => {
      streams[0]!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.streamingChatIds.size).toBe(0);
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: chatA,
        role: "assistant",
      }),
    );
  });

  it("shows API 500 errors immediately in chat messages, triggers toast.error, persists to Convex, and deduplicates once synced", async () => {
    const chatA = "chat_err" as Id<"project_chats">;
    const addMessage = vi.fn().mockResolvedValue("msg_err_1");
    const createChat = vi.fn();
    const updateChatTitleMutation = vi.fn().mockResolvedValue(null);
    const setActiveChatId = vi.fn();

    global.fetch = vi.fn().mockResolvedValue(
      new Response("Internal Server Error: terminated", {
        status: 500,
      }),
    ) as unknown as typeof fetch;

    const { result, rerender } = renderHook(
      (props: { persistedMessages: Message[] }) =>
        useCanvasAiAssistant({
          projectId: "proj_1",
          activeChatId: chatA,
          activeSessionKey: chatA,
          setActiveChatId,
          convexMessages: [],
          persistedMessages: props.persistedMessages,
          createChat,
          addMessage,
          updateChatTitleMutation,
        }),
      {
        initialProps: {
          persistedMessages: [] as Message[],
        },
      },
    );

    act(() => {
      result.current.setInput("help me create a slack like app");
    });

    await act(async () => {
      await result.current.handleSubmit();
    });

    const expectedErrorFragment =
      "API request failed (500): Internal Server Error: terminated";
    expect(result.current.isLoading).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining(expectedErrorFragment),
    );
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: chatA,
        role: "assistant",
        content: `${AI_ERROR_MESSAGE_PREFIX} ${expectedErrorFragment}`,
      }),
    );

    // Immediately visible in chat UI before Convex subscription updates persistedMessages
    const errMsgsBeforeSync = result.current.messages.filter((m) =>
      isAssistantErrorMessage(m),
    );
    expect(errMsgsBeforeSync).toHaveLength(1);
    expect(errMsgsBeforeSync[0]?.content).toContain(expectedErrorFragment);

    // Once Convex pushes the persisted user + assistant error messages, there is no duplicate
    rerender({
      persistedMessages: [
        {
          id: "u1" as Id<"project_chat_messages">,
          role: "user",
          content: "help me create a slack like app",
        },
        {
          id: "a1" as Id<"project_chat_messages">,
          role: "assistant",
          content: `${AI_ERROR_MESSAGE_PREFIX} ${expectedErrorFragment}`,
        },
      ],
    });

    const errMsgsAfterSync = result.current.messages.filter((m) =>
      isAssistantErrorMessage(m),
    );
    expect(errMsgsAfterSync).toHaveLength(1);
    expect(errMsgsAfterSync[0]?.id).toBe("a1");
  });

  it("tracks live agent_event orchestrator and subagent steps with nested tools during streaming", async () => {
    const chatA = "chat_trace" as Id<"project_chats">;
    const addMessage = vi.fn().mockResolvedValue("msg_trace_1");
    const createChat = vi.fn();
    const updateChatTitleMutation = vi.fn().mockResolvedValue(null);
    const setActiveChatId = vi.fn();
    let ctrlRef: ReadableStreamDefaultController<Uint8Array> | null = null;
    const encoder = new TextEncoder();

    global.fetch = vi.fn().mockImplementation(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          ctrlRef = controller;
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useCanvasAiAssistant({
        projectId: "proj_1",
        activeChatId: chatA,
        activeSessionKey: chatA,
        setActiveChatId,
        convexMessages: [],
        persistedMessages: [],
        createChat,
        addMessage,
        updateChatTitleMutation,
      }),
    );

    act(() => {
      result.current.setInput("Build Slack schema");
    });

    await act(async () => {
      void result.current.handleSubmit();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(ctrlRef).not.toBeNull());

    act(() => {
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "agent_event",
            phase: "start",
            id: "agent_1_databaseAgent",
            agent: "databaseAgent",
            label: "Database Specialist",
            isSubagent: true,
            detail: "Create workspace and message tables",
          })}\n`,
        ),
      );
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "tool_call",
            id: "tc_1",
            name: "upsert_database_and_entity",
            message: "Schema DB/Entity: workspaces, messages",
            agentStepId: "agent_1_databaseAgent",
          })}\n`,
        ),
      );
    });

    await vi.waitFor(() =>
      expect(result.current.streamingStatus).toBe("Applying: upsert_database_and_entity..."),
    );

    const assistantMsg = result.current.messages.find(
      (m) => m.role === "assistant",
    );
    const midSegments = parseAssistantMessageSegments(
      assistantMsg?.content ?? "",
    );
    expect(midSegments[0]).toEqual({
      kind: "trace",
      steps: [
        expect.objectContaining({
          id: "agent_1_databaseAgent",
          label: "Database Specialist",
          status: "running",
          isSubagent: true,
          tools: [
            expect.objectContaining({
              id: "tc_1",
              name: "upsert_database_and_entity",
              status: "running",
            }),
          ],
        }),
      ],
    });

    await act(async () => {
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "tool_result",
            id: "tc_1",
            name: "upsert_database_and_entity",
            message: "Schema DB/Entity: workspaces, messages",
            status: "success",
            agentStepId: "agent_1_databaseAgent",
          })}\n`,
        ),
      );
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "agent_event",
            phase: "end",
            id: "agent_1_databaseAgent",
            agent: "databaseAgent",
            label: "Database Specialist",
            isSubagent: true,
            status: "done",
            summary: "Created 2 PostgreSQL tables",
          })}\n`,
        ),
      );
      ctrlRef!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(result.current.isLoading).toBe(false));
    const finalSegments = parseAssistantMessageSegments(
      addMessage.mock.calls.at(-1)?.[0]?.content ?? "",
    );
    expect(finalSegments[0]).toEqual({
      kind: "trace",
      steps: [
        expect.objectContaining({
          id: "agent_1_databaseAgent",
          status: "done",
          summary: "Created 2 PostgreSQL tables",
          tools: [
            expect.objectContaining({
              id: "tc_1",
              status: "done",
            }),
          ],
        }),
      ],
    });
  });

  it("updates streamingStatus on status events and resets trace when resetTrace is true", async () => {
    const chatRetry = "chat_retry" as Id<"project_chats">;
    const encoder = new TextEncoder();
    let ctrlRef: ReadableStreamDefaultController<Uint8Array> | null = null;
    global.fetch = vi.fn().mockImplementation(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          ctrlRef = controller;
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    }) as unknown as typeof fetch;

    const addMessage = vi.fn().mockResolvedValue("msg_retry_ok");
    const { result } = renderHook(() =>
      useCanvasAiAssistant({
        projectId: "proj_1",
        activeChatId: chatRetry,
        activeSessionKey: chatRetry,
        persistedMessages: [],
        convexMessages: [],
        setActiveChatId: vi.fn(),
        createChat: vi.fn(),
        updateChatTitleMutation: vi.fn().mockResolvedValue(null),
        addMessage,
      }),
    );

    await act(async () => {
      void result.current.handleSubmit(undefined, "Design the app");
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(ctrlRef).not.toBeNull());

    await act(async () => {
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "agent_event",
            phase: "start",
            id: "agent_1_miniDesignAgent",
            agent: "miniDesignAgent",
            label: "Design Planner",
            isSubagent: false,
          })}\n`,
        ),
      );
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "agent_event",
            phase: "end",
            id: "agent_1_miniDesignAgent",
            agent: "miniDesignAgent",
            label: "Design Planner",
            isSubagent: false,
            status: "error",
          })}\n`,
        ),
      );
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "status",
            message: "Model unavailable, trying again (1/2)...",
            resetTrace: true,
          })}\n`,
        ),
      );
    });

    await vi.waitFor(() =>
      expect(result.current.streamingStatus).toBe(
        "Model unavailable, trying again (1/2)...",
      ),
    );

    await act(async () => {
      ctrlRef!.enqueue(
        encoder.encode(
          `${JSON.stringify({
            type: "text",
            content: "### Design: Recovered",
          })}\n`,
        ),
      );
      ctrlRef!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(addMessage).toHaveBeenCalledWith({
      chatId: chatRetry,
      role: "assistant",
      content: "### Design: Recovered",
    });
  });

  it("stacks follow-up messages in waiting mode during generation and runs them sequentially after completion", async () => {
    const streams: Array<ReturnType<typeof createControllableNdjsonStream>> = [];

    global.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      const ctrl = createControllableNdjsonStream(init?.signal ?? undefined);
      streams.push(ctrl);
      return Promise.resolve(
        new Response(ctrl.stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    }) as unknown as typeof fetch;

    const chatQ = "chat_queue" as Id<"project_chats">;
    const chatOther = "chat_other" as Id<"project_chats">;
    const addMessage = vi.fn().mockResolvedValue("msg_id");
    const createChat = vi.fn();
    const updateChatTitleMutation = vi.fn().mockResolvedValue(null);

    const { result, rerender } = renderHook(
      (props: { activeChatId: Id<"project_chats">; activeSessionKey: string }) =>
        useCanvasAiAssistant({
          projectId: "proj_1",
          activeChatId: props.activeChatId,
          activeSessionKey: props.activeSessionKey,
          setActiveChatId: vi.fn(),
          convexMessages: [],
          persistedMessages: [],
          createChat,
          addMessage,
          updateChatTitleMutation,
        }),
      {
        initialProps: {
          activeChatId: chatQ,
          activeSessionKey: chatQ as string,
        },
      },
    );

    // Start first request
    act(() => {
      result.current.setInput("Step 1: Add auth");
    });
    await act(async () => {
      void result.current.handleSubmit();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(streams).toHaveLength(1));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.queuedMessages).toEqual([]);

    // Queue two follow-up messages while Step 1 is still streaming
    act(() => {
      result.current.setInput("Step 2: Add billing");
    });
    await act(async () => {
      await result.current.handleSubmit();
    });

    act(() => {
      result.current.setInput("Step 3: Add notifications");
    });
    await act(async () => {
      await result.current.handleSubmit();
    });

    // Neither queued message should have started fetching yet
    expect(streams).toHaveLength(1);
    expect(result.current.input).toBe("");
    expect(result.current.queuedMessages.map((q) => q.content)).toEqual([
      "Step 2: Add billing",
      "Step 3: Add notifications",
    ]);

    // Switching to another chat isolates the queue
    rerender({ activeChatId: chatOther, activeSessionKey: chatOther });
    expect(result.current.queuedMessages).toEqual([]);
    rerender({ activeChatId: chatQ, activeSessionKey: chatQ });
    expect(result.current.queuedMessages).toHaveLength(2);

    // Complete Step 1 -> Step 2 should pop and start automatically
    await act(async () => {
      streams[0]!.pushLine({ type: "text", content: "Auth ready" });
      streams[0]!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(streams).toHaveLength(2));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.queuedMessages.map((q) => q.content)).toEqual([
      "Step 3: Add notifications",
    ]);
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: chatQ,
        role: "user",
        content: "Step 2: Add billing",
      }),
    );

    // Complete Step 2 -> Step 3 should pop and start automatically
    await act(async () => {
      streams[1]!.pushLine({ type: "text", content: "Billing ready" });
      streams[1]!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(streams).toHaveLength(3));
    expect(result.current.queuedMessages).toEqual([]);
    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: chatQ,
        role: "user",
        content: "Step 3: Add notifications",
      }),
    );

    // Complete Step 3 -> session finishes cleanly
    await act(async () => {
      streams[2]!.pushLine({ type: "text", content: "Notifications ready" });
      streams[2]!.close();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.queuedMessages).toEqual([]);
  });

  it("pauses remaining queued messages on Stop and supports remove, clear, and manual resume", async () => {
    const streams: Array<ReturnType<typeof createControllableNdjsonStream>> = [];

    global.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      const ctrl = createControllableNdjsonStream(init?.signal ?? undefined);
      streams.push(ctrl);
      return Promise.resolve(
        new Response(ctrl.stream, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        }),
      );
    }) as unknown as typeof fetch;

    const chatStop = "chat_stop_q" as Id<"project_chats">;
    const addMessage = vi.fn().mockResolvedValue("msg_id");

    const { result } = renderHook(() =>
      useCanvasAiAssistant({
        projectId: "proj_1",
        activeChatId: chatStop,
        activeSessionKey: chatStop,
        setActiveChatId: vi.fn(),
        convexMessages: [],
        persistedMessages: [],
        createChat: vi.fn(),
        addMessage,
        updateChatTitleMutation: vi.fn().mockResolvedValue(null),
      }),
    );

    act(() => {
      result.current.setInput("Initial run");
    });
    await act(async () => {
      void result.current.handleSubmit();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(streams).toHaveLength(1));

    await act(async () => {
      await result.current.handleSubmit(undefined, "Queued A");
      await result.current.handleSubmit(undefined, "Queued B");
      await result.current.handleSubmit(undefined, "Queued C");
    });

    expect(result.current.queuedMessages).toHaveLength(3);

    // Remove middle queued item
    const middleId = result.current.queuedMessages[1]!.id;
    act(() => {
      result.current.removeQueuedMessage(middleId);
    });
    expect(result.current.queuedMessages.map((q) => q.content)).toEqual([
      "Queued A",
      "Queued C",
    ]);

    // Stop active run -> remaining queued items stay waiting without auto-firing
    await act(async () => {
      result.current.handleStop();
      await Promise.resolve();
    });

    expect(result.current.isLoading).toBe(false);
    expect(streams).toHaveLength(1);
    expect(result.current.queuedMessages.map((q) => q.content)).toEqual([
      "Queued A",
      "Queued C",
    ]);

    // Manually resume queue
    await act(async () => {
      result.current.runQueuedMessages();
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(streams).toHaveLength(2));
    expect(result.current.queuedMessages.map((q) => q.content)).toEqual([
      "Queued C",
    ]);

    // Clear remaining queue
    act(() => {
      result.current.clearQueuedMessages();
    });
    expect(result.current.queuedMessages).toEqual([]);

    await act(async () => {
      streams[1]!.close();
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(streams).toHaveLength(2);
  });
});
