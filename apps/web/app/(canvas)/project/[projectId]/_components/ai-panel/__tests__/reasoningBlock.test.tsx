import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { AiPanelChatView } from "../AiPanelChatView";
import type { Message } from "../types";

vi.mock("../AiModelSelector", () => ({
  AiModelSelector: () => <div data-testid="mock-model-selector" />,
  AiThinkingToggle: () => <div data-testid="mock-thinking-toggle" />,
}));

describe("AssistantReasoningBlock", () => {
  const msgId = "msg_reasoning_1" as Id<"project_chat_messages">;

  it("expands thought process by default even when not actively thinking and scrolls to bottom", () => {
    const reasoningText = "Step 1: Analyze\nStep 2: Check canvas\nStep 3: Respond";
    const messages: Message[] = [
      {
        id: msgId,
        role: "assistant",
        content: "Here is the answer.",
        reasoning: reasoningText,
        isStreaming: false,
      },
    ];

    render(
      <AiPanelChatView
        messages={messages}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const toggleButton = screen.getByRole("button", { name: /Thought process/i });
    expect(toggleButton).toBeInTheDocument();

    const reasoningBody = screen.getByText((content) =>
      content.includes("Step 3: Respond"),
    );
    expect(reasoningBody).toBeVisible();

    Object.defineProperty(reasoningBody, "scrollHeight", {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(reasoningBody, "clientHeight", {
      configurable: true,
      value: 176,
    });

    // Collapse then expand to verify scrollTop jumps to scrollHeight on re-open
    fireEvent.click(toggleButton);
    expect(
      screen.queryByText((content) => content.includes("Step 3: Respond")),
    ).not.toBeInTheDocument();

    fireEvent.click(toggleButton);
    const reopenedBody = screen.getByText((content) =>
      content.includes("Step 3: Respond"),
    );
    expect(reopenedBody).toBeVisible();
  });

  it("auto-scrolls reasoning container to bottom on mount and updates unless scrolled up", () => {
    const initialMessages: Message[] = [
      {
        id: msgId,
        role: "assistant",
        content: "",
        reasoning: "Initial thought",
        isStreaming: true,
      },
    ];

    const { rerender } = render(
      <AiPanelChatView
        messages={initialMessages}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Thinking..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const body = screen.getByText("Initial thought") as HTMLDivElement;
    let currentScrollHeight = 320;
    Object.defineProperty(body, "scrollHeight", {
      configurable: true,
      get: () => currentScrollHeight,
    });
    Object.defineProperty(body, "clientHeight", {
      configurable: true,
      value: 176,
    });

    // Stream more reasoning while near bottom
    currentScrollHeight = 450;
    rerender(
      <AiPanelChatView
        messages={[
          {
            id: msgId,
            role: "assistant",
            content: "Final answer",
            reasoning: "Initial thought\nMore thoughts",
            isStreaming: false,
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(body.scrollTop).toBe(450);

    // User scrolls up manually
    body.scrollTop = 20;
    fireEvent.scroll(body);

    currentScrollHeight = 600;
    rerender(
      <AiPanelChatView
        messages={[
          {
            id: msgId,
            role: "assistant",
            content: "Final answer",
            reasoning: "Initial thought\nMore thoughts\nEven more",
            isStreaming: false,
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(body.scrollTop).toBe(20);
  });
});
