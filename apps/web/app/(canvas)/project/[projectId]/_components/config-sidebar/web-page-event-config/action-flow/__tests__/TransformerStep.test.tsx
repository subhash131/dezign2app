import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TransformerStep } from "../TransformerStep";
import type { BackendNode, FrontendActionStepDraft } from "@workspace/canvas";

interface MockSelectProps {
  children?: React.ReactNode;
  value?: string;
  onValueChange?: (val: string) => void;
}

interface MockSelectSubComponentProps {
  children?: React.ReactNode;
}

interface MockSelectValueProps {
  placeholder?: string;
}

interface MockSelectItemProps {
  children?: React.ReactNode;
  value?: string;
}

const MockSelectContext = React.createContext<{
  onValueChange?: (val: string) => void;
}>({});

vi.mock("@workspace/ui/components/combobox", () => {
  type MockItem = string | { value?: string };
  interface MockComboboxCtx {
    items: MockItem[];
    value?: MockItem | null;
    onValueChange?: (val: MockItem) => void;
    inputValue: string;
    onInputValueChange?: (val: string) => void;
  }
  const Ctx = React.createContext<MockComboboxCtx>({ items: [], inputValue: "" });
  const GroupCtx = React.createContext<MockItem[]>([]);
  const getItemKey = (item: MockItem, idx: number): React.Key =>
    typeof item === "object" && item !== null && item.value !== undefined ? item.value : idx;
  return {
    Combobox: ({
      items = [],
      value,
      onValueChange,
      inputValue = "",
      onInputValueChange,
      children,
    }: {
      items?: MockItem[];
      value?: MockItem | null;
      onValueChange?: (val: MockItem) => void;
      inputValue?: string;
      onInputValueChange?: (val: string) => void;
      children?: React.ReactNode;
    }) => (
      <Ctx.Provider value={{ items, value, onValueChange, inputValue, onInputValueChange }}>
        <div>{children}</div>
      </Ctx.Provider>
    ),
    ComboboxInput: ({
      placeholder,
      onKeyDown,
      onBlur,
      disabled,
    }: {
      placeholder?: string;
      onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
      onBlur?: React.FocusEventHandler<HTMLInputElement>;
      disabled?: boolean;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <input
          role="combobox"
          disabled={disabled}
          placeholder={placeholder}
          value={ctx.inputValue}
          onChange={(e) => ctx.onInputValueChange?.(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
      );
    },
    ComboboxContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxEmpty: ({ children }: { children?: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return ctx.items.length === 0 ? <div>{children}</div> : null;
    },
    ComboboxGroup: ({
      items = [],
      children,
    }: {
      items?: MockItem[];
      children?: React.ReactNode;
    }) => (
      <GroupCtx.Provider value={items}><div>{children}</div></GroupCtx.Provider>
    ),
    ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxCollection: ({
      children,
    }: {
      children?: React.ReactNode | ((item: MockItem) => React.ReactNode);
    }) => {
      const items = React.useContext(GroupCtx);
      return (
        <>
          {typeof children === "function"
            ? items.map((item, idx) => (
                <React.Fragment key={getItemKey(item, idx)}>{children(item)}</React.Fragment>
              ))
            : children}
        </>
      );
    },
    ComboboxList: ({
      children,
    }: {
      children?: React.ReactNode | ((item: MockItem) => React.ReactNode);
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <div role="listbox">
          {typeof children === "function"
            ? ctx.items.map((item, idx) => (
                <React.Fragment key={getItemKey(item, idx)}>{children(item)}</React.Fragment>
              ))
            : children}
        </div>
      );
    },
    ComboboxItem: ({
      value,
      children,
    }: {
      value: MockItem;
      children?: React.ReactNode;
    }) => {
      const ctx = React.useContext(Ctx);
      const id = typeof value === "object" && value !== null ? value.value : value;
      return (
        <button
          type="button"
          role="option"
          data-testid={`combobox-item-${id}`}
          onClick={() => {
            ctx.onValueChange?.(value);
            if (typeof value === "string") ctx.onInputValueChange?.(value);
          }}
        >
          {children}
        </button>
      );
    },
  };
});

vi.mock("@workspace/ui/components/popover", () => ({
  Popover: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  PopoverTrigger: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  PopoverContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@workspace/ui/components/select", () => ({
  Select: ({ children, value, onValueChange }: MockSelectProps) => (
    <MockSelectContext.Provider value={{ onValueChange }}>
      <div data-testid="mock-select" data-value={value}>
        {children}
      </div>
    </MockSelectContext.Provider>
  ),
  SelectTrigger: ({ children }: MockSelectSubComponentProps) => (
    <button type="button">{children}</button>
  ),
  SelectValue: ({ placeholder }: MockSelectValueProps) => <span>{placeholder}</span>,
  SelectContent: ({ children }: MockSelectSubComponentProps) => <div>{children}</div>,
  SelectItem: ({ children, value }: MockSelectItemProps) => {
    const ctx = React.useContext(MockSelectContext);
    return (
      <div
        data-testid={`select-item-${value}`}
        data-value={value}
        onClick={(e) => {
          e.stopPropagation();
          if (value !== undefined) ctx.onValueChange?.(value);
        }}
      >
        {children}
      </div>
    );
  },
}));

describe("TransformerStep component", () => {
  const mockTransformerNode: BackendNode = {
    id: "trans-node-1",
    type: "transformer",
    position: { x: 500, y: 300 },
    fractionalIndex: "a0",
    data: {
      label: "cleanUserData",
      functionName: "cleanUserData",
      description: "Cleanses user registration payload",
      scope: "global",
      inputSchema: [
        { id: "p1", name: "email", type: "string", required: true },
        { id: "p2", name: "age", type: "number", required: false },
      ],
      returnSchema: [
        { id: "r1", name: "sanitizedEmail", type: "string", required: true },
      ],
    },
  };

  const initialDraft: FrontendActionStepDraft = {
    id: "step-1",
    order: 1,
    type: "transform",
    name: "cleanUserDataResult",
    outputVariable: "cleanUserDataResult",
    transformerNodeId: "trans-node-1",
    transformerName: "cleanUserData",
    transformBindings: [
      { argName: "email", source: { kind: "literal", value: "user@example.com" } },
      { argName: "age", source: { kind: "literal", value: "25" } },
    ],
  };

  it("renders transformer function title and selected transformer details", () => {
    const handleChange = vi.fn();

    render(
      <TransformerStep
        draft={initialDraft}
        allSteps={[initialDraft]}
        stepIndex={0}
        allNodes={[mockTransformerNode]}
        webPageNodeId="wp-1"
        actionId="act-submit"
        onChange={handleChange}
      />,
    );

    expect(screen.getByText("Transformer Function")).toBeDefined();
    expect(screen.getByText("New Transformer Node")).toBeDefined();
    expect(screen.getAllByText("cleanUserData").length).toBeGreaterThan(0);
    expect(screen.getByText("GLOBAL")).toBeDefined();
    expect(screen.getByText("Cleanses user registration payload")).toBeDefined();
    expect(screen.getByText("sanitizedEmail: string")).toBeDefined();
  });

  it("updates output variable when modified", () => {
    const handleChange = vi.fn();

    render(
      <TransformerStep
        draft={initialDraft}
        allSteps={[initialDraft]}
        stepIndex={0}
        allNodes={[mockTransformerNode]}
        webPageNodeId="wp-1"
        actionId="act-submit"
        onChange={handleChange}
      />,
    );

    const input = screen.getByPlaceholderText("e.g. transformedData, formatResult");
    expect(input).toHaveProperty("value", "cleanUserDataResult");

    fireEvent.change(input, { target: { value: "sanitizedOutput" } });
    expect(handleChange).toHaveBeenCalledWith(
      expect.objectContaining({
        outputVariable: "sanitizedOutput",
        name: "sanitizedOutput",
      }),
    );
  });

  it("renders input arguments bindings for schema fields", () => {
    const handleChange = vi.fn();

    render(
      <TransformerStep
        draft={initialDraft}
        allSteps={[initialDraft]}
        stepIndex={0}
        allNodes={[mockTransformerNode]}
        webPageNodeId="wp-1"
        actionId="act-submit"
        onChange={handleChange}
      />,
    );

    expect(screen.getByText("email")).toBeDefined();
    expect(screen.getByText("age")).toBeDefined();
    expect(screen.getByDisplayValue("user@example.com")).toBeDefined();
    expect(screen.getByDisplayValue("25")).toBeDefined();
  });

  it("supports event_target mapping and auto-map against page state/inputs", () => {
    const handleChange = vi.fn();
    const pageNode: BackendNode = {
      id: "wp-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Users",
        path: "/users",
        sections: [
          {
            id: "sec-1",
            name: "Main",
            states: [{ id: "st-1", name: "email", type: "string", defaultValue: "" }],
            actions: [],
          },
        ],
      },
    };

    render(
      <TransformerStep
        draft={initialDraft}
        allSteps={[initialDraft]}
        stepIndex={0}
        allNodes={[mockTransformerNode, pageNode]}
        webPageNodeId="wp-1"
        actionId="act-submit"
        eventType="change"
        defaultTargetRef="currentTarget"
        onChange={handleChange}
      />,
    );

    const eventTargetOptions = screen.getAllByTestId("combobox-item-event_target");
    expect(eventTargetOptions.length).toBeGreaterThan(0);

    fireEvent.click(eventTargetOptions[0]!);
    expect(handleChange).toHaveBeenCalledWith(
      expect.objectContaining({
        transformBindings: expect.arrayContaining([
          expect.objectContaining({
            argName: "email",
            source: { kind: "event_target", targetRef: "currentTarget", propPath: "value" },
          }),
        ]),
      }),
    );

    fireEvent.click(screen.getByText("Auto-map"));
    expect(handleChange).toHaveBeenCalledWith(
      expect.objectContaining({
        transformBindings: expect.arrayContaining([
          expect.objectContaining({
            argName: "email",
            source: { kind: "state_var", sourceType: "local", stateKey: "email" },
          }),
        ]),
      }),
    );
  });
});
