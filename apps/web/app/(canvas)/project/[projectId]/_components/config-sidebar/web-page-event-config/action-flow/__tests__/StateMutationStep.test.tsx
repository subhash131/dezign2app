import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { BackendNode } from "@workspace/canvas";
import { StateMutationStep } from "../StateMutationStep";
import type { FrontendActionStepDraft, FrontendFieldSource } from "../types";

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-testid="mock-select" data-value={value}>
      {children}
    </div>
  ),
  SelectTrigger: ({
    children,
    className,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" className={className} {...rest}>
      {children}
    </button>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children?: React.ReactNode; value?: string }) => (
    <div data-value={value}>{children}</div>
  ),
}));

vi.mock("../FrontendFieldSourceInput", () => ({
  FrontendFieldSourceInput: ({
    source,
    onChange,
  }: {
    source: { kind: string; stateKey?: string; value?: string };
    onChange: (next: FrontendFieldSource) => void;
  }) => (
    <div data-testid="payload-source-input" data-kind={source.kind}>
      <button
        type="button"
        onClick={() =>
          onChange({ kind: "state_var", sourceType: "local", stateKey: "chatInput" })
        }
      >
        Bind chatInput
      </button>
    </div>
  ),
}));

describe("StateMutationStep reducerInputFields & reducerActions", () => {
  const storeNode: BackendNode = {
    id: "store-app",
    type: "state_store",
    fractionalIndex: "a0",
    position: { x: 0, y: 0 },
    data: {
      label: "useAppStore",
      storeName: "useAppStore",
      fields: [
        {
          id: "field-messages",
          name: "messages",
          type: "ChatMessage[]",
          isArray: true,
          reducer: "messages_reducer",
          reducerActions: ["appendUserMessage", "appendAssistantMessage", "reset"],
          reducerInputFields: [
            { name: "content", type: "string", required: true },
            { name: "role", type: "string", required: false },
          ],
        },
      ],
      actions: [],
    },
  };

  it("renders reducerActions options and Reducer Payload Mapping fields from reducerInputFields", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "step-1",
      order: 1,
      type: "state_mutation",
      name: "messages",
      stateTargetKind: "store",
      stateStoreNodeId: "store-app",
      stateTargetFieldId: "field-messages",
      stateKey: "messages",
      stateActionName: "appendUserMessage",
      stateUpdateType: "appendUserMessage",
    };

    render(
      <StateMutationStep
        draft={draft}
        allSteps={[draft]}
        stepIndex={0}
        allNodes={[storeNode]}
        onChange={onChange}
      />,
    );

    expect(screen.getByText("appendUserMessage")).toBeTruthy();
    expect(screen.getByText("appendAssistantMessage")).toBeTruthy();
    expect(screen.getByText("Reducer Payload Mapping (next.payload)")).toBeTruthy();
    expect(screen.getByText("content")).toBeTruthy();
    expect(screen.getByText("role")).toBeTruthy();

    const bindButtons = screen.getAllByText("Bind chatInput");
    fireEvent.click(bindButtons[0]!);

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        statePayloadBindings: [
          {
            argName: "content",
            source: { kind: "state_var", sourceType: "local", stateKey: "chatInput" },
          },
          {
            argName: "role",
            source: { kind: "literal", value: "" },
          },
        ],
      }),
    );
    expect(screen.getByText("ChatMessage[]")).toBeTruthy();
    expect(screen.queryByText("ChatMessage[][]")).toBeNull();
  });

  it("includes matching store.actions in the selector and shows inline error for missing/unsupported actions", () => {
    const storeWithStoreActions: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          {
            id: "f-sending",
            name: "isSending",
            type: "boolean",
            reducer: "isSending_reducer",
            actions: ["set", "toggle", "reset"],
          },
        ],
        actions: [
          {
            id: "act-set-sending",
            name: "setIsSending",
            targetFieldId: "f-sending",
            targetFieldName: "isSending",
            actionType: "set",
          },
        ],
      },
    };

    const validDraft: FrontendActionStepDraft = {
      id: "step-valid",
      order: 1,
      type: "state_mutation",
      stateTargetKind: "store",
      stateStoreNodeId: "store-app",
      stateTargetFieldId: "f-sending",
      stateKey: "isSending",
      stateActionName: "setIsSending",
      stateUpdateType: "setIsSending",
    };

    const { rerender } = render(
      <StateMutationStep
        draft={validDraft}
        allSteps={[validDraft]}
        stepIndex={0}
        allNodes={[storeWithStoreActions]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByText("setIsSending")).toBeTruthy();
    expect(screen.queryByText(/Unsupported action/i)).toBeNull();
    expect(screen.queryByText(/Missing action mapping/i)).toBeNull();

    // Missing action
    rerender(
      <StateMutationStep
        draft={{ ...validDraft, stateActionName: "", stateUpdateType: "" }}
        allSteps={[validDraft]}
        stepIndex={0}
        allNodes={[storeWithStoreActions]}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Missing action mapping. Select a valid reducer action.")).toBeTruthy();

    // Unsupported action
    rerender(
      <StateMutationStep
        draft={{ ...validDraft, stateActionName: "badAction", stateUpdateType: "badAction" }}
        allSteps={[validDraft]}
        stepIndex={0}
        allNodes={[storeWithStoreActions]}
        onChange={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        'Unsupported action "badAction" for "isSending". Select a valid action.',
      ),
    ).toBeTruthy();
  });
});
