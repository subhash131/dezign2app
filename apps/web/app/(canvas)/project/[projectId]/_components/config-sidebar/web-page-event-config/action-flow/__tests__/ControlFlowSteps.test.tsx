import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { FrontendActionStepDraft } from "../types";
import { LoopStep } from "../LoopStep";
import { TryCatchStep } from "../TryCatchStep";
import { ParallelStep } from "../ParallelStep";
import { EarlyReturnStep } from "../EarlyReturnStep";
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

describe("Frontend control-flow steps", () => {
  it("renders LoopStep and allows adding a nested step", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "loop-1",
      order: 1,
      type: "loop",
      loopKind: "for_each",
      iteratorVariable: "row",
      loopSource: { kind: "literal", value: "[]" },
      loopSteps: [],
    };

    render(<LoopStep draft={draft} onChange={onChange} />);
    expect(screen.getByText("Loop Body (row)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Toast \/ Alert/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0]?.[0] as FrontendActionStepDraft;
    expect(updated.loopSteps).toHaveLength(1);
  });

  it("renders TryCatchStep with TRY and CATCH tabs", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "tc-1",
      order: 1,
      type: "try_catch",
      catchErrorVariable: "err",
      trySteps: [],
      catchSteps: [],
    };

    render(<TryCatchStep draft={draft} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "TRY Block" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "CATCH Block" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "CATCH Block" }));
    expect(screen.getByText("CATCH Block (err)")).toBeTruthy();
  });

  it("renders ParallelStep and allows adding a branch", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "par-1",
      order: 1,
      type: "parallel",
      failureMode: "all",
      parallelBranches: [
        { id: "b1", label: "Branch 1", steps: [] },
      ],
    };

    render(<ParallelStep draft={draft} onChange={onChange} />);
    expect(screen.getByText(/Promise\.all — fails fast/i)).toBeTruthy();

    fireEvent.click(screen.getByText("Add Branch"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        parallelBranches: expect.arrayContaining([
          expect.objectContaining({ label: "Branch 1" }),
          expect.objectContaining({ label: "Branch 2" }),
        ]),
      }),
    );
  });

  it("renders EarlyReturnStep", () => {
    const onChange = vi.fn();
    const draft: FrontendActionStepDraft = {
      id: "ret-1",
      order: 1,
      type: "early_return",
    };

    render(<EarlyReturnStep draft={draft} onChange={onChange} />);
    expect(screen.getByText("Early Return")).toBeTruthy();
  });

  it("compiles loop, try_catch, parallel, and early_return via transformerStepResolver", () => {
    const steps: FrontendActionStepDraft[] = [
      {
        id: "loop-1",
        order: 1,
        type: "loop",
        loopKind: "for",
        iteratorVariable: "idx",
        loopForStart: 0,
        loopForEnd: 3,
        loopForStep: 1,
        loopSteps: [
          {
            id: "v-1",
            order: 1,
            type: "variable",
            variableOperation: "declare",
            declarationKind: "const",
            outputVariable: "tag",
            variableSource: { kind: "literal", value: "x" },
          },
        ],
      },
      {
        id: "tc-1",
        order: 2,
        type: "try_catch",
        catchErrorVariable: "err",
        trySteps: [
          {
            id: "ret-1",
            order: 1,
            type: "early_return",
          },
        ],
        catchSteps: [],
      },
      {
        id: "par-1",
        order: 3,
        type: "parallel",
        failureMode: "allSettled",
        parallelBranches: [
          { id: "b1", label: "B1", steps: [] },
          { id: "b2", label: "B2", steps: [] },
        ],
      },
    ];

    const { preSteps } = partitionTransformerSteps(steps, false);
    expect(preSteps).toHaveLength(3);

    const code = renderTransformerInvocationList(preSteps, new Map(), {});
    expect(code).toContain("for (let idx = 0; idx < 3; idx += 1) {");
    expect(code).toContain('const tag = "x";');
    expect(code).toContain("try {");
    expect(code).toContain("return;");
    expect(code).toContain("} catch (err) {");
    expect(code).toContain("await Promise.allSettled([");
  });
});
