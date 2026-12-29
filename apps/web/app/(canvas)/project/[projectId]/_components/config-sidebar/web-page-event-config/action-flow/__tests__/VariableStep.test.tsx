import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { FrontendActionStepDraft } from "../types";
import { VariableStep } from "../VariableStep";
import {
  partitionTransformerSteps,
  renderTransformerInvocationList,
} from "@/lib/compiler/webClients/nextjs/v16/event-generators/transformerStepResolver";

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
    ComboboxGroup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ComboboxCollection: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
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

vi.mock("../../../TypeCombobox", () => ({
  TypeCombobox: ({
    value,
    onValueChange,
    placeholder,
  }: {
    value?: string;
    onValueChange?: (val: string) => void;
    placeholder?: string;
  }) => (
    <input
      data-testid="type-combobox"
      value={value || ""}
      placeholder={placeholder}
      onChange={(e) => onValueChange?.(e.target.value)}
    />
  ),
}));

describe("VariableStep", () => {
  it("renders declare mode with live preview and updates variable name", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "var-1",
      order: 1,
      type: "variable",
      variableOperation: "declare",
      declarationKind: "const",
      variableDataType: "string",
      outputVariable: "fullName",
      variableSource: { kind: "literal", value: "Ada" },
    };

    render(<VariableStep draft={draft} onChange={onChange} />);

    expect(screen.getByDisplayValue("fullName")).toBeTruthy();
    expect(screen.getByText('const fullName: string = "Ada";')).toBeTruthy();

    fireEvent.change(screen.getByDisplayValue("fullName"), {
      target: { value: "userName" },
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ outputVariable: "userName" }),
    );
  });

  it("switches to mutate mode and renders mutation preview", () => {
    const onChange = vi.fn();
    const priorVar: FrontendActionStepDraft = {
      id: "var-1",
      order: 1,
      type: "variable",
      variableOperation: "declare",
      declarationKind: "let",
      outputVariable: "count",
      variableSource: { kind: "literal", value: "0" },
    };
    const draft: FrontendActionStepDraft = {
      id: "var-2",
      order: 2,
      type: "variable",
      variableOperation: "mutate",
      variableOperator: "+=",
      outputVariable: "count",
      variableSource: { kind: "literal", value: "1" },
    };

    render(
      <VariableStep
        draft={draft}
        allSteps={[priorVar, draft]}
        stepIndex={1}
        onChange={onChange}
      />,
    );

    expect(screen.getByText('count += "1";')).toBeTruthy();
  });

  it("compiles variable declare and mutate steps via transformerStepResolver", () => {
    const steps: FrontendActionStepDraft[] = [
      {
        id: "var-1",
        order: 1,
        type: "variable",
        variableOperation: "declare",
        declarationKind: "let",
        variableDataType: "string",
        outputVariable: "greeting",
        variableSource: { kind: "literal", value: "hi" },
      },
      {
        id: "var-2",
        order: 2,
        type: "variable",
        variableOperation: "mutate",
        variableOperator: "+=",
        outputVariable: "greeting",
        variableSource: { kind: "literal", value: "!" },
      },
    ];

    const { preSteps, postSteps } = partitionTransformerSteps(steps, false);
    expect(preSteps).toHaveLength(2);
    expect(postSteps).toHaveLength(0);

    const stepOutputMap = new Map<string, string>();
    const code = renderTransformerInvocationList(preSteps, stepOutputMap, {});
    expect(code).toContain('let greeting: string = "hi";');
    expect(code).toContain('greeting += "!";');
    expect(stepOutputMap.get("var-1")).toBe("greeting");
  });
});
