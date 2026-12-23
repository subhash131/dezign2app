import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@workspace/backend/_generated/dataModel";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import { PageAiPanel, type Message } from "../../PageAiPanel";
import type { StudioAiCheckpoint } from "../../../../../_components/ai-panel/types";

vi.mock("convex/react", () => ({
  useQuery: () => [],
}));

vi.mock("@workspace/backend/_generated/api", () => ({
  api: {
    ai: {
      conversations: {
        listNodeConversations: "ai:conversations:listNodeConversations",
        listConversationsByProject: "ai:conversations:listConversationsByProject",
      },
    },
  },
}));

vi.mock("@/lib/stores/sidebarStore", () => ({
  useSidebarStore: (selector: (s: { aiPanelWidth: number; setAiPanelWidth: () => void }) => unknown) =>
    selector({ aiPanelWidth: 360, setAiPanelWidth: vi.fn() }),
}));

vi.mock("../../../../../_components/ai-panel/AiModelSelector", () => ({
  AiModelSelector: () => <div data-testid="mock-model-selector" />,
  AiThinkingToggle: () => <div data-testid="mock-thinking-toggle" />,
}));

describe("PageAiPanel Studio checkpoint undo UI", () => {
  it("renders header Undo and per-message checkpoint bar and invokes onRevertCheckpoint", () => {
    Element.prototype.scrollIntoView = vi.fn();
    const msgId = "msg_studio_1" as Id<"messages">;
    const cpId = "scp_studio_1" as Id<"studio_ai_checkpoints">;
    const onRevertCheckpoint = vi.fn();

    const messages: Message[] = [
      {
        id: msgId,
        role: "assistant",
        content: "Updated the hero frame to vertical stack.",
        timestamp: new Date("2026-12-23T09:00:00Z"),
      },
    ];

    const checkpointsByMessageId: Record<string, StudioAiCheckpoint> = {
      [msgId]: {
        _id: cpId,
        messageId: msgId,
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
          studioChanged: 1,
        },
        changedNodes: [
          { nodeId: "page_home", label: "Home", type: "webPage", action: "modified" },
        ],
        changeDetails: [
          {
            kind: "studio",
            targetId: "hero-frame",
            label: "Hero",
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
        ],
        createdAt: 1000,
      },
    };

    render(
      <TooltipProvider>
        <PageAiPanel
          isOpen={true}
          onToggle={vi.fn()}
          messages={messages}
          prompt=""
          setPrompt={vi.fn()}
          streaming={false}
          streamingContent=""
          isAiEditing={false}
          outputDir=""
          pageName="Home"
          onSend={vi.fn()}
          viewMode="design"
          checkpointsByMessageId={checkpointsByMessageId}
          latestActiveCheckpoint={checkpointsByMessageId[msgId]}
          onRevertCheckpoint={onRevertCheckpoint}
        />
      </TooltipProvider>,
    );

    const headerUndo = screen.getByRole("button", { name: /^Undo$/i });
    fireEvent.click(headerUndo);
    expect(onRevertCheckpoint).toHaveBeenCalledWith(cpId);

    const inlineUndo = screen.getByRole("button", { name: /Undo changes/i });
    fireEvent.click(inlineUndo);
    expect(onRevertCheckpoint).toHaveBeenCalledTimes(2);
    expect(onRevertCheckpoint).toHaveBeenLastCalledWith(cpId);

    expect(screen.getByText("~1 studio")).toBeTruthy();
  });

  it("renders header Redo and per-message Redo instead of Reverted when canRedo is true", () => {
    Element.prototype.scrollIntoView = vi.fn();
    const msgId = "msg_studio_redo" as Id<"messages">;
    const cpId = "scp_studio_redo" as Id<"studio_ai_checkpoints">;
    const onRedoCheckpoint = vi.fn();

    const messages: Message[] = [
      {
        id: msgId,
        role: "assistant",
        content: "Moved SignUp to footer.",
        timestamp: new Date("2026-12-23T09:10:00Z"),
      },
    ];

    const redoableCheckpoint: StudioAiCheckpoint = {
      _id: cpId,
      messageId: msgId,
      targetNodeId: "page_signup",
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
        studioChanged: 3,
      },
      changedNodes: [
        { nodeId: "page_signup", label: "/signup", type: "webPage", action: "modified" },
      ],
      revertedAt: 2000,
      canRedo: true,
      createdAt: 1000,
    };

    render(
      <TooltipProvider>
        <PageAiPanel
          isOpen={true}
          onToggle={vi.fn()}
          messages={messages}
          prompt=""
          setPrompt={vi.fn()}
          streaming={false}
          streamingContent=""
          isAiEditing={false}
          outputDir=""
          pageName="Signup"
          onSend={vi.fn()}
          viewMode="design"
          checkpointsByMessageId={{ [msgId]: redoableCheckpoint }}
          nextRedoCheckpoint={redoableCheckpoint}
          onRevertCheckpoint={vi.fn()}
          onRedoCheckpoint={onRedoCheckpoint}
        />
      </TooltipProvider>,
    );

    expect(screen.queryByText("Reverted")).toBeNull();
    const redoButtons = screen.getAllByRole("button", { name: /^Redo$/i });
    expect(redoButtons).toHaveLength(2);
    fireEvent.click(redoButtons[0]!);
    fireEvent.click(redoButtons[1]!);
    expect(onRedoCheckpoint).toHaveBeenCalledTimes(2);
    expect(onRedoCheckpoint).toHaveBeenNthCalledWith(1, cpId);
    expect(onRedoCheckpoint).toHaveBeenNthCalledWith(2, cpId);
  });

  it("renders reasoning block, agent trace, and plan steps in PageAiPanel", () => {
    const msgId = "msg_studio_trace" as Id<"messages">;
    const traceJson = JSON.stringify({
      steps: [
        {
          id: "studio_1_intent",
          agent: "intentIdentifier",
          label: "Understanding request",
          status: "done",
          summary: "Targeted Studio edit",
        },
      ],
    });
    const planJson = JSON.stringify({
      steps: [
        {
          id: "step-1",
          order: 1,
          title: "Swap Display Name and SignUp",
          operation: "update",
          status: "done",
        },
      ],
    });

    const messages: Message[] = [
      {
        id: msgId,
        role: "assistant",
        reasoning: "Checking sibling order in Main Content before reordering.",
        content: `<!-- AGENT_TRACE:${traceJson} -->\n<!-- PLAN_STEPS:${planJson} -->\nSwapped **Display Name** and **SignUp**.`,
        timestamp: new Date("2026-12-23T09:05:00Z"),
      },
    ];

    render(
      <TooltipProvider>
        <PageAiPanel
          isOpen={true}
          onToggle={vi.fn()}
          messages={messages}
          prompt=""
          setPrompt={vi.fn()}
          streaming={false}
          streamingContent=""
          isAiEditing={false}
          outputDir=""
          pageName="Signup"
          onSend={vi.fn()}
          viewMode="design"
        />
      </TooltipProvider>,
    );

    expect(screen.getByText(/Thought process/i)).toBeTruthy();
    expect(
      screen.getByText(/Checking sibling order in Main Content/i),
    ).toBeTruthy();
    expect(screen.getByText(/Agent trace/i)).toBeTruthy();
    expect(screen.getByText(/Swap Display Name and SignUp/i)).toBeTruthy();
    expect(screen.getByTestId("mock-model-selector")).toBeTruthy();
    expect(screen.getByTestId("mock-thinking-toggle")).toBeTruthy();
  });
});
