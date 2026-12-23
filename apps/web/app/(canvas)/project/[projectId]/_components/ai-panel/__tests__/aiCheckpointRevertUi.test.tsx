import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import { AiPanelChatView } from "../AiPanelChatView";
import { AiPanelHeader } from "../AiPanelHeader";
import { MessageCheckpointBar } from "../MessageCheckpointBar";
import { encodeToolDetailComment } from "../aiMessageUtils";
import type { AiChatCheckpoint, Message, StudioAiCheckpoint } from "../types";

vi.mock("../AiModelSelector", () => ({
  AiModelSelector: () => <div data-testid="mock-model-selector" />,
  AiThinkingToggle: () => <div data-testid="mock-thinking-toggle" />,
}));

describe("AI per-message change tracking & revert UI", () => {
  const msg1Id = "msg_1" as Id<"project_chat_messages">;
  const msg2Id = "msg_2" as Id<"project_chat_messages">;
  const msg3Id = "msg_3" as Id<"project_chat_messages">;
  const cp1Id = "cp_1" as Id<"project_ai_checkpoints">;
  const cp2Id = "cp_2" as Id<"project_ai_checkpoints">;
  const cp3Id = "cp_3" as Id<"project_ai_checkpoints">;

  const checkpointsByMessageId: Record<string, AiChatCheckpoint> = {
    [msg1Id]: {
      _id: cp1Id,
      messageId: msg1Id,
      changeSummary: {
        nodesAdded: 1,
        nodesModified: 0,
        nodesDeleted: 0,
        edgesAdded: 0,
        edgesDeleted: 0,
        endpointsChanged: 0,
        eventsChanged: 0,
        identityProvidersChanged: 0,
        testCasesChanged: 0,
      },
      changedNodes: [
        { nodeId: "svc_1", label: "Orders API", type: "service", action: "added" },
      ],
      createdAt: 1000,
    },
    [msg2Id]: {
      _id: cp2Id,
      messageId: msg2Id,
      changeSummary: {
        nodesAdded: 0,
        nodesModified: 1,
        nodesDeleted: 1,
        edgesAdded: 1,
        edgesDeleted: 0,
        endpointsChanged: 0,
        eventsChanged: 0,
        identityProvidersChanged: 0,
        testCasesChanged: 0,
      },
      changedNodes: [
        { nodeId: "page_1", label: "demo-page", type: "webPage", action: "deleted" },
      ],
      createdAt: 2000,
    },
    [msg3Id]: {
      _id: cp3Id,
      messageId: msg3Id,
      changeSummary: {
        nodesAdded: 0,
        nodesModified: 1,
        nodesDeleted: 0,
        edgesAdded: 0,
        edgesDeleted: 0,
        endpointsChanged: 0,
        eventsChanged: 0,
        identityProvidersChanged: 0,
        testCasesChanged: 0,
      },
      changedNodes: [
        { nodeId: "page_1", label: "demo-page", type: "webPage", action: "modified" },
      ],
      changeDetails: [
        {
          kind: "node",
          targetId: "page_1",
          label: "demo-page",
          subType: "webPage",
          action: "modified",
          entries: [
            {
              path: 'sections["Main Content"].actions["invokeConversationApi"].name',
              previous: '"invokeConversationApi"',
              now: '"send message"',
            },
          ],
        },
      ],
      revertedAt: 3500,
      createdAt: 3000,
    },
  };

  const messages: Message[] = [
    { id: msg1Id, role: "assistant", content: "Added Orders API." },
    { id: msg2Id, role: "assistant", content: "Deleted demo-page." },
    { id: msg3Id, role: "assistant", content: "Already reverted edit." },
  ];

  it("renders change stats and Revert / Undo changes buttons per message and invokes callback", () => {
    const onRevertCheckpoint = vi.fn();

    render(
      <AiPanelChatView
        messages={messages}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        checkpointsByMessageId={checkpointsByMessageId}
        latestActiveCheckpointId={cp2Id}
        onRevertCheckpoint={onRevertCheckpoint}
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(screen.getByText("+1 node")).toBeTruthy();
    expect(screen.getAllByText("~1 modified")).toHaveLength(2);
    expect(screen.getByText("-1 deleted")).toBeTruthy();
    expect(screen.getByText("+1 edge")).toBeTruthy();
    expect(screen.getByTitle("Orders API (added)")).toBeTruthy();
    expect(screen.getByText("Reverted")).toBeTruthy();

    const revertButtons = screen.getAllByRole("button", { name: /^Revert$/i });
    expect(revertButtons).toHaveLength(1);
    fireEvent.click(revertButtons[0]!);
    expect(onRevertCheckpoint).toHaveBeenCalledWith(cp1Id);

    const undoLatestBtn = screen.getByRole("button", { name: /Undo changes/i });
    fireEvent.click(undoLatestBtn);
    expect(onRevertCheckpoint).toHaveBeenCalledWith(cp2Id);
  });

  it("renders header Undo button when an active checkpoint exists and triggers undo", () => {
    const onUndoLatestAiChange = vi.fn();

    render(
      <TooltipProvider>
        <AiPanelHeader
          showHistory={false}
          hasMessages={true}
          isLoading={false}
          latestActiveCheckpoint={checkpointsByMessageId[msg2Id]}
          onUndoLatestAiChange={onUndoLatestAiChange}
          onBackToChat={vi.fn()}
          onOpenHistory={vi.fn()}
          onNewChat={vi.fn()}
          onClose={vi.fn()}
        />
      </TooltipProvider>,
    );

    const headerUndo = screen.getByRole("button", { name: /^Undo$/i });
    fireEvent.click(headerUndo);
    expect(onUndoLatestAiChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /^Redo$/i })).toBeNull();
  });

  it("renders header Redo button when a redoable checkpoint exists and triggers redo", () => {
    const onUndoLatestAiChange = vi.fn();
    const onRedoLatestAiChange = vi.fn();
    const redoableCheckpoint: AiChatCheckpoint = {
      ...checkpointsByMessageId[msg3Id]!,
      canRedo: true,
    };

    render(
      <TooltipProvider>
        <AiPanelHeader
          showHistory={false}
          hasMessages={true}
          isLoading={false}
          latestActiveCheckpoint={checkpointsByMessageId[msg2Id]}
          nextRedoCheckpoint={redoableCheckpoint}
          onUndoLatestAiChange={onUndoLatestAiChange}
          onRedoLatestAiChange={onRedoLatestAiChange}
          onBackToChat={vi.fn()}
          onOpenHistory={vi.fn()}
          onNewChat={vi.fn()}
          onClose={vi.fn()}
        />
      </TooltipProvider>,
    );

    const headerRedo = screen.getByRole("button", { name: /^Redo$/i });
    fireEvent.click(headerRedo);
    expect(onRedoLatestAiChange).toHaveBeenCalledTimes(1);
    expect(onUndoLatestAiChange).not.toHaveBeenCalled();
  });

  it("renders Redo button on reverted checkpoint bar only when canRedo is true", () => {
    const onRedoCheckpoint = vi.fn();
    const redoableCheckpoint: AiChatCheckpoint = {
      ...checkpointsByMessageId[msg3Id]!,
      canRedo: true,
    };

    const { rerender } = render(
      <AiPanelChatView
        messages={[messages[2]!]}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        checkpointsByMessageId={{ [msg3Id]: checkpointsByMessageId[msg3Id]! }}
        onRevertCheckpoint={vi.fn()}
        onRedoCheckpoint={onRedoCheckpoint}
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(screen.getByText("Reverted")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Redo$/i })).toBeNull();

    rerender(
      <AiPanelChatView
        messages={[messages[2]!]}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        checkpointsByMessageId={{ [msg3Id]: redoableCheckpoint }}
        nextRedoCheckpointId={cp3Id}
        onRevertCheckpoint={vi.fn()}
        onRedoCheckpoint={onRedoCheckpoint}
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(screen.queryByText("Reverted")).toBeNull();
    const redoBtn = screen.getByRole("button", { name: /^Redo$/i });
    fireEvent.click(redoBtn);
    expect(onRedoCheckpoint).toHaveBeenCalledWith(cp3Id);
  });

  it("expands previous vs now checkpoint diff and tool upsert body directly in the chat", () => {
    const toolDetail = encodeToolDetailComment({
      args: {
        webPageNodeId: "page_1",
        actionName: "invokeConversationApi",
        newActionName: "send message",
      },
      output: { ok: true, preservedStepCount: 2 },
    });
    const diffMessages: Message[] = [
      {
        id: msg3Id,
        role: "assistant",
        content: `*🔧 Tool used: \`rename_web_page_action\`* Rename Page Action: invokeConversationApi → send message${toolDetail}\n\nRenamed action in place.`,
      },
    ];

    render(
      <AiPanelChatView
        messages={diffMessages}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        checkpointsByMessageId={{ [msg3Id]: checkpointsByMessageId[msg3Id]! }}
        onRevertCheckpoint={vi.fn()}
        onSubmit={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    // Expand tool activity group, then expand upsert body
    fireEvent.click(screen.getByRole("button", { name: /Applied 1 canvas change/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Body$/i }));
    expect(screen.getByText(/rename_web_page_action · Upsert Body/i)).toBeTruthy();
    expect(screen.getByText(/"newActionName": "send message"/)).toBeTruthy();
    expect(screen.getByText(/"preservedStepCount": 2/)).toBeTruthy();

    // Expand checkpoint previous vs now diff
    fireEvent.click(screen.getByRole("button", { name: /View diff/i }));
    expect(screen.getByText(/- prev: "invokeConversationApi"/)).toBeTruthy();
    expect(screen.getByText(/\+ now: "send message"/)).toBeTruthy();
  });

  it("shows a Continue button on the latest assistant error message and hides it after continuing", () => {
    const onContinue = vi.fn();
    const errorMessages: Message[] = [
      { role: "user", content: "Design an API" },
      {
        role: "assistant",
        content:
          "Sorry, I encountered an error while designing the architecture: Upstream timeout",
        isError: true,
      },
    ];

    const { rerender } = render(
      <AiPanelChatView
        messages={errorMessages}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onContinue={onContinue}
        onStop={vi.fn()}
      />,
    );

    const continueBtn = screen.getByRole("button", { name: /^Continue$/i });
    fireEvent.click(continueBtn);
    expect(onContinue).toHaveBeenCalledTimes(1);

    // Once another turn follows the error, the Continue button is no longer shown
    rerender(
      <AiPanelChatView
        messages={[
          ...errorMessages,
          { role: "user", content: "Continue" },
          { role: "assistant", content: "Resumed and finished." },
        ]}
        input=""
        setInput={vi.fn()}
        isLoading={false}
        streamingStatus=""
        onSubmit={vi.fn()}
        onContinue={onContinue}
        onStop={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /^Continue$/i })).toBeNull();
  });

  it("renders studio checkpoint stats, studioNode diff, and studio scope revert titles", () => {
    const onRevert = vi.fn();
    const studioCp: StudioAiCheckpoint = {
      _id: "scp_1" as Id<"studio_ai_checkpoints">,
      messageId: "smsg_1" as Id<"messages">,
      targetNodeId: "page_home",
      changeSummary: {
        nodesAdded: 0,
        nodesModified: 0,
        nodesDeleted: 0,
        edgesAdded: 0,
        edgesDeleted: 0,
        endpointsChanged: 0,
        eventsChanged: 0,
        identityProvidersChanged: 0,
        testCasesChanged: 0,
        studioChanged: 2,
      },
      changedNodes: [
        { nodeId: "page_home", label: "Home", type: "webPage", action: "modified" },
      ],
      changeDetails: [
        {
          kind: "studio",
          targetId: "root-home",
          label: "Root",
          subType: "frame",
          action: "modified",
          entries: [
            {
              path: "frameLayout.display",
              previous: '"stack-h"',
              now: '"stack-v"',
            },
          ],
        },
        {
          kind: "studio",
          targetId: "hero-title",
          label: "Hero Title",
          subType: "text",
          action: "added",
          entries: [
            {
              path: "studioNode",
              now: '{"name":"Hero Title","nodeType":"component"}',
            },
          ],
        },
      ],
      createdAt: 4000,
    };

    render(
      <MessageCheckpointBar
        checkpoint={studioCp}
        isLatestActive={true}
        isReverting={false}
        isDisabled={false}
        scopeLabel="studio"
        onRevert={onRevert}
      />,
    );

    expect(screen.getByText("~2 studio")).toBeTruthy();
    const undoBtn = screen.getByRole("button", { name: /Undo changes/i });
    expect(undoBtn.getAttribute("title")).toContain("studio changes");
    fireEvent.click(undoBtn);
    expect(onRevert).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /View diff/i }));
    expect(screen.getByText(/- prev: "stack-h"/)).toBeTruthy();
    expect(screen.getByText(/\+ now: "stack-v"/)).toBeTruthy();
    expect(screen.getByText(/\+ now: \{"name":"Hero Title","nodeType":"component"\}/)).toBeTruthy();
  });
});
