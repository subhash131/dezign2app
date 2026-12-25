import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { AiPanelChatView } from "../AiPanelChatView";
import type { Message, QueuedAiMessage } from "../types";

vi.mock("../AiModelSelector", () => ({
  AiModelSelector: () => <div data-testid="mock-model-selector" />,
  AiThinkingToggle: () => <div data-testid="mock-thinking-toggle" />,
}));

describe("AiPanelChatView queued waiting messages UI", () => {
  const baseMessages: Message[] = [
    {
      id: "m1" as Id<"project_chat_messages">,
      role: "user",
      content: "Build API",
    },
    {
      id: "m2" as Id<"project_chat_messages">,
      role: "assistant",
      content: "Working on API...",
      isStreaming: true,
    },
  ];

  it("keeps composer enabled during streaming and exposes Stop + Queue controls", () => {
    const onSubmit = vi.fn((e?: React.FormEvent | React.KeyboardEvent) => {
      e?.preventDefault();
    });
    const onStop = vi.fn();

    render(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={baseMessages}
        input="Add Redis cache"
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Generating..."
        onSubmit={onSubmit}
        onStop={onStop}
      />,
    );

    const textarea = screen.getByPlaceholderText(
      /Type a follow-up message to queue/i,
    );
    expect(textarea).not.toBeDisabled();

    const stopBtn = screen.getByRole("button", { name: /^Stop$/i });
    const queueBtn = screen.getByRole("button", { name: /^Queue$/i });
    expect(stopBtn).toBeInTheDocument();
    expect(queueBtn).not.toBeDisabled();

    fireEvent.click(queueBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    fireEvent.click(stopBtn);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("renders stacked waiting messages with remove, clear, and paused send-next actions", () => {
    const queuedMessages: QueuedAiMessage[] = [
      { id: "q1", content: "Add Redis cache", queuedAt: new Date() },
      { id: "q2", content: "Wire rate limiting", queuedAt: new Date() },
    ];
    const onRemoveQueuedMessage = vi.fn();
    const onClearQueuedMessages = vi.fn();
    const onRunQueuedMessages = vi.fn();

    const { rerender } = render(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={baseMessages}
        queuedMessages={queuedMessages}
        onRemoveQueuedMessage={onRemoveQueuedMessage}
        onClearQueuedMessages={onClearQueuedMessages}
        onRunQueuedMessages={onRunQueuedMessages}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Generating..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const stack = screen.getByTestId("ai-panel-queued-stack");
    expect(stack).toHaveTextContent("Waiting queue (2)");
    expect(stack).toHaveTextContent("Add Redis cache");
    expect(stack).toHaveTextContent("Wire rate limiting");
    expect(
      screen.queryByRole("button", { name: /Send next/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Remove queued message 1" }),
    );
    expect(onRemoveQueuedMessage).toHaveBeenCalledWith("q1");

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect(onClearQueuedMessages).toHaveBeenCalledTimes(1);

    // When stopped/paused (!isLoading) with queued items remaining, "Send next" appears
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          baseMessages[0]!,
          { ...baseMessages[1]!, isStreaming: false },
        ]}
        queuedMessages={queuedMessages}
        onRemoveQueuedMessage={onRemoveQueuedMessage}
        onClearQueuedMessages={onClearQueuedMessages}
        onRunQueuedMessages={onRunQueuedMessages}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const sendNextBtn = screen.getByRole("button", { name: /Send next/i });
    fireEvent.click(sendNextBtn);
    expect(onRunQueuedMessages).toHaveBeenCalledTimes(1);
  });
});
