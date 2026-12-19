import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { BackendNode, FrontendActionStepDraft } from "../types";
import { BrowserStorageStep } from "../BrowserStorageStep";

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
  Select: ({
    children,
    value,
    onValueChange,
  }: {
    children?: React.ReactNode;
    value?: string;
    onValueChange?: (val: string) => void;
  }) => (
    <MockSelectContext.Provider value={{ onValueChange }}>
      <div data-testid="mock-select" data-value={value}>
        {children}
      </div>
    </MockSelectContext.Provider>
  ),
  SelectTrigger: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({
    children,
    value,
  }: {
    children?: React.ReactNode;
    value?: string;
  }) => {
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

describe("BrowserStorageStep input mapping", () => {
  it("renders route_param and query_param editors and preserves store metadata for state_var", () => {
    const pageNode: BackendNode = {
      id: "wp-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Token Page",
        path: "/invite/[inviteCode]",
        pathParams: [{ id: "p1", name: "inviteCode", type: "string", required: true }],
        queryParams: [{ id: "q1", name: "next", type: "string", required: false }],
      },
    };

    const storeNode: BackendNode = {
      id: "store-1",
      type: "state_store",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "AuthStore",
        storeName: "AuthStore",
        fields: [{ id: "f1", name: "token", type: "string" }],
      },
    };

    const draft: FrontendActionStepDraft = {
      id: "step-bs-1",
      order: 1,
      type: "browser_storage",
      storageEngine: "localStorage",
      storageOperation: "set",
      storageKey: "invite_code",
      storageValueSource: { kind: "route_param", paramName: "inviteCode" },
    };

    const onChange = vi.fn();

    render(
      <BrowserStorageStep
        draft={draft}
        allSteps={[draft]}
        stepIndex={0}
        allNodes={[pageNode, storeNode]}
        webPageNodeId="wp-1"
        onChange={onChange}
      />,
    );

    const routeInput = screen.getByDisplayValue("inviteCode");
    expect(routeInput).toBeDefined();

    fireEvent.change(routeInput, { target: { value: "tokenParam" } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        storageValueSource: { kind: "route_param", paramName: "tokenParam" },
      }),
    );

    // Switch value source to state_var -> preserves AuthStore metadata
    fireEvent.click(screen.getByTestId("combobox-item-state_var"));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        storageValueSource: {
          kind: "state_var",
          sourceType: "store",
          storeNodeId: "store-1",
          storeName: "AuthStore",
          stateKey: "token",
        },
      }),
    );
  });
});
