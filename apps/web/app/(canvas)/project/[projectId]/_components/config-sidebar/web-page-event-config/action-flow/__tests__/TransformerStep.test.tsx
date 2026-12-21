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
  const Ctx = React.createContext<any>(null);
  const GroupCtx = React.createContext<any[]>([]);
  return {
    Combobox: ({ items = [], value, onValueChange, inputValue = "", onInputValueChange, children }: any) => (
      <Ctx.Provider value={{ items, value, onValueChange, inputValue, onInputValueChange }}>
        <div>{children}</div>
      </Ctx.Provider>
    ),
    ComboboxInput: ({ placeholder, onKeyDown, onBlur, disabled }: any) => {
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
    ComboboxContent: ({ children }: any) => <div>{children}</div>,
    ComboboxEmpty: ({ children }: any) => {
      const ctx = React.useContext(Ctx);
      return ctx.items.length === 0 ? <div>{children}</div> : null;
    },
    ComboboxGroup: ({ items = [], children }: any) => (
      <GroupCtx.Provider value={items}><div>{children}</div></GroupCtx.Provider>
    ),
    ComboboxLabel: ({ children }: any) => <div>{children}</div>,
    ComboboxCollection: ({ children }: any) => {
      const items = React.useContext(GroupCtx);
      return (
        <>
          {typeof children === "function"
            ? items.map((item: any, idx: number) => (
                <React.Fragment key={item?.value ?? idx}>{children(item)}</React.Fragment>
              ))
            : children}
        </>
      );
    },
    ComboboxList: ({ children }: any) => {
      const ctx = React.useContext(Ctx);
      return (
        <div role="listbox">
          {typeof children === "function"
            ? ctx.items.map((item: any, idx: number) => (
                <React.Fragment key={item?.value ?? idx}>{children(item)}</React.Fragment>
              ))
            : children}
        </div>
      );
    },
    ComboboxItem: ({ value, children }: any) => {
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

  it("supports item_prop mapping and auto-map against page state/inputs", () => {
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
        isItemScoped={true}
        itemKeyField="userId"
        itemPropSuggestions={[{ value: "userId", label: "userId", type: "string" }]}
        onChange={handleChange}
      />,
    );

    const itemPropOptions = screen.getAllByTestId("combobox-item-item_prop");
    expect(itemPropOptions.length).toBeGreaterThan(0);

    fireEvent.click(itemPropOptions[0]!);
    expect(handleChange).toHaveBeenCalledWith(
      expect.objectContaining({
        transformBindings: expect.arrayContaining([
          expect.objectContaining({
            argName: "email",
            source: { kind: "item_prop", propPath: "userId", fieldPath: "userId" },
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
