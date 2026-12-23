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
});
