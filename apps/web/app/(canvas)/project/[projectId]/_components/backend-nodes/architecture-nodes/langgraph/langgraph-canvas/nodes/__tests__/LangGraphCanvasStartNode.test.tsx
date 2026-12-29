import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LangGraphCanvasStartNode } from "../LangGraphCanvasStartNode";
import {
  StartNode,
  LangGraphInputChannel,
  LangGraphStateChannel,
} from "@workspace/canvas";

type StartNodeProps = React.ComponentProps<typeof LangGraphCanvasStartNode>;

function createMockStartNode(data: StartNode["data"]): StartNodeProps {
  return {
    id: "START",
    data,
    selected: false,
  };
}

vi.mock("@xyflow/react", () => ({
  Handle: ({ id, className }: { id?: string; className?: string }) => (
    <div data-testid={`handle-${id}`} className={className} />
  ),
  Position: { Right: "right" },
}));

describe("LangGraphCanvasStartNode", () => {
  const stateChannels: LangGraphStateChannel[] = [
    { key: "messages", type: "messages", reducer: "add_messages" },
    { key: "message", type: "string", reducer: "replace" },
  ];

  it("displays unified input -> state flow rows and caller pills when connected", () => {
    const inputChannels: LangGraphInputChannel[] = [
      {
        id: "inp-1",
        key: "message",
        type: "string",
        source: "request",
        stateChannelKey: "messages",
        transition: "as_human_message",
      },
      {
        id: "inp-2",
        key: "tone",
        type: "string",
        source: "request",
      },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels,
      connectedCallers: [
        {
          id: "ep-1",
          kind: "endpoint",
          method: "POST",
          label: "/api/chat",
          sourceNodeLabel: "Chat Service",
          threadIdSource: "body.thread_id",
        },
      ],
      suggestedParams: [
        {
          key: "message",
          type: "string",
          targetStateChannel: "messages",
          sourceAccessor: "body.message",
          callerLabel: "POST /api/chat",
        },
        {
          key: "tone",
          type: "string",
          sourceAccessor: "headers.x-tone",
          callerLabel: "POST /api/chat",
        },
      ],
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    // Shows caller pill and thread_id config strip
    expect(screen.getByText("POST")).toBeInTheDocument();
    expect(screen.getByText("/api/chat")).toBeInTheDocument();
    expect(screen.getByText("thread_id")).toBeInTheDocument();
    expect(screen.getByText("body.thread_id")).toBeInTheDocument();

    // Shows source origin & target state mapping
    expect(screen.getByText("body.message")).toBeInTheDocument();
    expect(screen.getByText("headers.x-tone")).toBeInTheDocument();
    expect(screen.getByText("HumanMsg")).toBeInTheDocument();

    // Header badge shows 1/2 state mapped, unmapped footer shows remaining "message" state channel
    expect(screen.getByText("1/2 state")).toBeInTheDocument();
    expect(screen.getByText("Unmapped State (uses default)")).toBeInTheDocument();
    expect(screen.queryByText("No endpoint connected")).not.toBeInTheDocument();
  });

  it("supports comma-separated state channel mappings for multi-target input channels", () => {
    const inputChannels: LangGraphInputChannel[] = [
      {
        id: "inp-1",
        key: "message",
        type: "string",
        source: "request",
        stateChannelKey: "messages,message",
      },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getByText("2/2 state")).toBeInTheDocument();
    expect(screen.getByText("All 2 state channels fed on invoke")).toBeInTheDocument();
    expect(screen.getByText("messages")).toBeInTheDocument();
    expect(screen.getAllByText("message").length).toBeGreaterThanOrEqual(2);
  });

  it("keeps standalone default input channels visible when no caller is connected", () => {
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [
        {
          id: "input_message",
          key: "message",
          type: "string",
          source: "request",
          stateChannelKey: "messages",
        },
      ],
      stateChannels: [{ key: "messages", type: "messages", reducer: "add_messages" }],
      suggestedParams: [],
      connectedCallers: [],
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getByText("Standalone entry · no pipeline caller")).toBeInTheDocument();
    expect(screen.getByText("message")).toBeInTheDocument();
    expect(screen.getByText("messages")).toBeInTheDocument();
    expect(screen.getByText("1/1 state")).toBeInTheDocument();
  });

  it("imports suggested params and preserves targetStateChannel and transitionHint", () => {
    const handleAddSuggested = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [],
      stateChannels,
      suggestedParams: [
        {
          key: "message",
          type: "string",
          targetStateChannel: "messages",
          sourceAccessor: "body.message",
          transitionHint: "as_human_message",
          required: true,
        },
      ],
      onAddSuggestedChannel: handleAddSuggested,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    const suggestionRow = screen.getByTitle('Import "message" from endpoint');
    fireEvent.click(suggestionRow);

    expect(handleAddSuggested).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "message",
        source: "request",
        stateChannelKey: "messages",
        transition: "as_human_message",
      }),
    );
  });

  it("creates an input for an unmapped state channel in 1 click from the unmapped footer", () => {
    const handleAddSuggested = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [],
      stateChannels: [
        { key: "messages", type: "messages", reducer: "add_messages" },
        { key: "tone", type: "string", reducer: "replace" },
      ],
      onAddSuggestedChannel: handleAddSuggested,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    const bindToneBtn = screen.getByTitle(
      'Create & map an input variable for "tone" (string)',
    );
    fireEvent.click(bindToneBtn);

    expect(handleAddSuggested).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "tone",
        type: "string",
        source: "custom",
        stateChannelKey: "tone",
      }),
    );
  });

  it("renders refresh/sync button and calls onRefreshInputs when clicked", () => {
    const onRefreshInputs = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [
        {
          id: "inp-1",
          key: "message",
          type: "string",
          source: "request",
        },
      ],
      stateChannels,
      onRefreshInputs,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    const syncButton = screen.getByTitle(
      "Check & sync configured input fields from connected endpoint",
    );
    expect(syncButton).toBeInTheDocument();
    fireEvent.click(syncButton);

    expect(onRefreshInputs).toHaveBeenCalledTimes(1);
  });

  it("renders Check / Sync Inputs button when no inputs connected and calls onRefreshInputs", () => {
    const onRefreshInputs = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [],
      stateChannels,
      onRefreshInputs,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getByText("No endpoint connected")).toBeInTheDocument();
    const checkButton = screen.getByText("Check / Sync Inputs");
    expect(checkButton).toBeInTheDocument();
    fireEvent.click(checkButton);

    expect(onRefreshInputs).toHaveBeenCalledTimes(1);
  });

  it("shows ONLY what is mapped to the langgraph step and excludes unmapped endpoint fields", () => {
    const inputChannels: LangGraphInputChannel[] = [
      {
        id: "inp-1",
        key: "message",
        type: "string",
        source: "request",
        stateChannelKey: "messages",
      },
      { id: "inp-2", key: "thread_id", type: "string", source: "request" },
      { id: "inp-3", key: "demo", type: "string", source: "request" },
      { id: "inp-4", key: "id", type: "string", source: "request" },
      { id: "inp-5", key: "Authorization", type: "string", source: "request" },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels,
      suggestedParams: [
        { key: "message", type: "string", targetStateChannel: "messages" },
      ],
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getAllByText("message").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("demo")).not.toBeInTheDocument();
    expect(screen.queryByText("Authorization")).not.toBeInTheDocument();
    expect(screen.queryByText("id")).not.toBeInTheDocument();
    expect(screen.queryByText("thread_id")).not.toBeInTheDocument();
  });
});
