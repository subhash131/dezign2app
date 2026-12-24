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

function mockScrollMetrics(
  el: HTMLElement,
  getScrollHeight: () => number,
  clientHeight = 300,
) {
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    get: getScrollHeight,
  });
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    value: clientHeight,
  });
}

describe("AiPanelChatView auto-scroll behavior", () => {
  const userMsgId = "msg_user_1" as Id<"project_chat_messages">;
  const assistantMsgId = "msg_assistant_1" as Id<"project_chat_messages">;

  it("stops pushing down when user scrolls to top during streaming and resumes when returning to bottom", () => {
    let currentScrollHeight = 700;
    const baseMessages: Message[] = [
      { id: userMsgId, role: "user", content: "Design an architecture" },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "Initial chunk",
        isStreaming: true,
      },
    ];

    const { rerender } = render(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={baseMessages}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Generating response..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const scrollContainer = screen.getByTestId("ai-panel-messages-scroll");
    mockScrollMetrics(scrollContainer, () => currentScrollHeight, 300);

    // Streaming update while user is still at bottom -> scrolls to bottom
    currentScrollHeight = 820;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          baseMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Initial chunk\nSecond chunk",
            isStreaming: true,
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Generating response..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );
    expect(scrollContainer.scrollTop).toBe(820);

    // User scrolls to the top while streaming continues
    scrollContainer.scrollTop = 0;
    fireEvent.scroll(scrollContainer);

    // More streaming chunks & status updates arrive -> must stay at top (0)
    currentScrollHeight = 980;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          baseMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Initial chunk\nSecond chunk\nThird chunk",
            isStreaming: true,
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Adding nodes..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );
    expect(scrollContainer.scrollTop).toBe(0);

    // Scroll-to-latest button should be visible
    const latestBtn = screen.getByRole("button", {
      name: /Scroll to latest messages/i,
    });
    expect(latestBtn).toBeInTheDocument();

    // User scrolls partially down (still far from bottom) -> still must not auto-scroll
    scrollContainer.scrollTop = 120;
    fireEvent.scroll(scrollContainer);

    currentScrollHeight = 1100;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          baseMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Initial chunk\nSecond chunk\nThird chunk\nFourth chunk",
            isStreaming: true,
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Finalizing..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );
    expect(scrollContainer.scrollTop).toBe(120);

    // User clicks "Latest" button -> jumps to bottom and resumes auto-scroll
    fireEvent.click(latestBtn);
    expect(scrollContainer.scrollTop).toBe(1100);
    expect(
      screen.queryByRole("button", { name: /Scroll to latest messages/i }),
    ).not.toBeInTheDocument();

    currentScrollHeight = 1240;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          baseMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Final complete response",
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
    expect(scrollContainer.scrollTop).toBe(1240);
  });

  it("re-engages auto-scroll when scrolling manually back to bottom or sending a new message", () => {
    let currentScrollHeight = 800;
    const initialMessages: Message[] = [
      { id: userMsgId, role: "user", content: "Hello" },
      {
        id: assistantMsgId,
        role: "assistant",
        content: "Response",
        isStreaming: true,
      },
    ];

    const { rerender } = render(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={initialMessages}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Streaming..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    const scrollContainer = screen.getByTestId("ai-panel-messages-scroll");
    mockScrollMetrics(scrollContainer, () => currentScrollHeight, 300);

    // Scroll to top
    scrollContainer.scrollTop = 0;
    fireEvent.scroll(scrollContainer);

    // Scroll manually back within bottom threshold (800 - 495 - 300 = 5 <= 16)
    scrollContainer.scrollTop = 495;
    fireEvent.scroll(scrollContainer);

    currentScrollHeight = 950;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          initialMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Response finished",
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
    expect(scrollContainer.scrollTop).toBe(950);

    // Scroll up again after completion
    scrollContainer.scrollTop = 50;
    fireEvent.scroll(scrollContainer);

    // Appending a new user message should re-engage auto-scroll
    currentScrollHeight = 1050;
    rerender(
      <AiPanelChatView
        sessionKey="chat_1"
        messages={[
          initialMessages[0]!,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "Response finished",
            isStreaming: false,
          },
          {
            id: "msg_user_2" as Id<"project_chat_messages">,
            role: "user",
            content: "Follow-up question",
          },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={true}
        streamingStatus="Thinking..."
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );
    expect(scrollContainer.scrollTop).toBe(1050);
  });
});
