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

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <div
      data-testid="mock-select"
      data-value={value}
      onClick={(e) => {
        const target = e.target as HTMLElement | null;
        const item = target?.closest("[data-select-value]");
        const nextVal = item?.getAttribute("data-select-value");
        if (nextVal !== null && nextVal !== undefined) {
          onValueChange?.(nextVal);
        }
      }}
    >
      {children}
    </div>
  ),
  SelectTrigger: ({
    children,
    className,
  }: {
    children?: React.ReactNode;
    className?: string;
  }) => (
    <button type="button" className={className}>
      {children}
    </button>
  ),
  SelectValue: ({
    placeholder,
    children,
  }: {
    placeholder?: string;
    children?: React.ReactNode;
  }) => <span>{children || placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value: string;
  }) => (
    <div data-testid={`select-item-${value}`} data-select-value={value}>
      {children}
    </div>
  ),
}));

describe("LangGraphCanvasStartNode", () => {
  const stateChannels: LangGraphStateChannel[] = [
    { key: "messages", type: "messages", reducer: "add_messages" },
    { key: "message", type: "string", reducer: "replace" },
  ];

  it("displays API selector, uneditable incoming fields, and state variable selectors", () => {
    const onUpdateInputChannel = vi.fn();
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
        key: "systemPrompt",
        type: "string",
        source: "request",
        stateChannelKey: "messages",
        transition: "direct",
      },
      {
        id: "inp-3",
        key: "tone",
        type: "string",
        source: "request",
      },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels,
      onUpdateInputChannel,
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
          callerId: "ep-1",
          callerIds: ["ep-1"],
          callerLabel: "POST /api/chat",
          messageRole: "human",
        },
        {
          key: "systemPrompt",
          type: "string",
          targetStateChannel: "messages",
          sourceAccessor: "body.systemPrompt",
          callerId: "ep-1",
          callerIds: ["ep-1"],
          callerLabel: "POST /api/chat",
          messageRole: "system",
        },
        {
          key: "tone",
          type: "string",
          sourceAccessor: "headers.x-tone",
          callerId: "ep-1",
          callerIds: ["ep-1"],
          callerLabel: "POST /api/chat",
        },
      ],
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    // API selector + thread_id row
    expect(screen.getByText("/api/chat")).toBeInTheDocument();
    expect(screen.getByText("body.thread_id")).toBeInTheDocument();
    expect(screen.getAllByText("configurable.thread_id").length).toBeGreaterThan(0);

    // Uneditable incoming fields + role hints
    expect(screen.getByText("body.message")).toBeInTheDocument();
    expect(screen.getByText("body.systemPrompt")).toBeInTheDocument();
    expect(screen.getByText("headers.x-tone")).toBeInTheDocument();
    expect(screen.getByText("HumanMsg")).toBeInTheDocument();
    expect(screen.getByText("SystemMsg")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    // Selecting a state variable on the unmapped row calls onUpdateInputChannel
    const stateOptions = screen.getAllByTestId("select-item-message");
    fireEvent.click(stateOptions[stateOptions.length - 1]!);
    expect(onUpdateInputChannel).toHaveBeenCalledWith(2, {
      stateChannelKey: "message",
      reducerAction: undefined,
    });
  });

  it("filters incoming fields by the selected API when multiple endpoints reuse the graph", () => {
    const inputChannels: LangGraphInputChannel[] = [
      {
        id: "inp-chat",
        key: "message",
        type: "string",
        source: "request",
        stateChannelKey: "messages",
      },
      {
        id: "inp-support",
        key: "ticketBody",
        type: "string",
        source: "request",
        stateChannelKey: "messages",
      },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels,
      connectedCallers: [
        {
          id: "ep-chat",
          kind: "endpoint",
          method: "POST",
          label: "/api/chat",
          threadIdSource: "body.thread_id",
        },
        {
          id: "ep-support",
          kind: "endpoint",
          method: "POST",
          label: "/api/support",
          threadIdSource: "params.ticketId",
        },
      ],
      suggestedParams: [
        {
          key: "message",
          type: "string",
          targetStateChannel: "messages",
          sourceAccessor: "body.message",
          callerId: "ep-chat",
          callerIds: ["ep-chat"],
        },
        {
          key: "ticketBody",
          type: "string",
          targetStateChannel: "messages",
          sourceAccessor: "body.ticketBody",
          callerId: "ep-support",
          callerIds: ["ep-support"],
        },
      ],
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    // Defaults to first API (ep-chat)
    expect(screen.getByText("body.message")).toBeInTheDocument();
    expect(screen.getByText("body.thread_id")).toBeInTheDocument();
    expect(screen.queryByText("body.ticketBody")).not.toBeInTheDocument();

    // Switch API to ep-support
    fireEvent.click(screen.getByTestId("select-item-ep-support"));

    expect(screen.getByText("body.ticketBody")).toBeInTheDocument();
    expect(screen.getByText("params.ticketId")).toBeInTheDocument();
    expect(screen.queryByText("body.message")).not.toBeInTheDocument();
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
    expect(screen.getByText("state.messages, state.message")).toBeInTheDocument();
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

    expect(screen.getByText("Standalone entry · no API connected")).toBeInTheDocument();
    expect(screen.getByText("message")).toBeInTheDocument();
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

  it("displays target state reducer and lets user select a reducer action", () => {
    const onUpdateInputChannel = vi.fn();
    const inputChannels: LangGraphInputChannel[] = [
      {
        id: "inp-1",
        key: "delta",
        type: "number",
        source: "request",
        stateChannelKey: "count",
      },
    ];
    const customStateChannels: LangGraphStateChannel[] = [
      { key: "messages", type: "messages", reducer: "add_messages" },
      { key: "count", type: "number", reducer: "counterReducer" },
    ];

    const mockNode = createMockStartNode({
      label: "START",
      inputChannels,
      stateChannels: customStateChannels,
      customReducers: [
        {
          id: "cr-1",
          name: "counterReducer",
          code: `(prev, next) => { if (next?.action === "increment") return (prev || 0) + (next.value ?? 1); if (next?.action === "reset") return 0; return next; }`,
        },
      ],
      onUpdateInputChannel,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getByText("counterReducer")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("select-item-increment"));
    expect(onUpdateInputChannel).toHaveBeenCalledWith(0, {
      reducerAction: "increment",
    });

    fireEvent.click(screen.getByTestId("select-item-default"));
    expect(onUpdateInputChannel).toHaveBeenCalledWith(0, {
      reducerAction: undefined,
    });
  });

  it("exposes append action for default messages channel with BaseMessage schema", () => {
    const onUpdateInputChannel = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [
        {
          id: "inp-msg",
          key: "message",
          type: "string",
          source: "request",
          stateChannelKey: "messages",
        },
      ],
      stateChannels: [
        {
          key: "messages",
          type: "messages",
          reducer: "add_messages",
          customTypeId: "type_langgraph_base_message",
          customTypeName: "BaseMessage",
        },
      ],
      onUpdateInputChannel,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    expect(screen.getByText("add_messages")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("select-item-append"));
    expect(onUpdateInputChannel).toHaveBeenCalledWith(0, {
      reducerAction: "append",
    });
  });

  it("allows mapping an input variable to configurable.thread_id", () => {
    const onUpdateInputChannel = vi.fn();
    const mockNode = createMockStartNode({
      label: "START",
      inputChannels: [
        {
          id: "inp-session",
          key: "session_id",
          type: "string",
          source: "custom",
        },
      ],
      stateChannels,
      onUpdateInputChannel,
    });

    render(<LangGraphCanvasStartNode {...mockNode} />);

    fireEvent.click(screen.getByTestId("select-item-configurable.thread_id"));
    expect(onUpdateInputChannel).toHaveBeenCalledWith(0, {
      stateChannelKey: "configurable.thread_id",
      reducerAction: undefined,
    });
  });
});
