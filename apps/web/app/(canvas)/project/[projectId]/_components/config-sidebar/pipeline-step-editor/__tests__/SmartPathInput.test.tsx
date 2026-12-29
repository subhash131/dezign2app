import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SmartPathInput } from "../SmartPathInput";
import { AvailablePath } from "../types";

const capturedComboboxProps: Array<Record<string, unknown>> = [];

vi.mock("@workspace/ui/components/combobox", () => {
  interface MockComboboxCtx {
    items: string[];
    filter?: (item: string, query: string) => boolean;
    value?: string;
    onValueChange?: (val: string) => void;
    inputValue: string;
    onInputValueChange?: (val: string) => void;
  }
  const Ctx = React.createContext<MockComboboxCtx>({ items: [], inputValue: "" });
  return {
    Combobox: ({
      items = [],
      filter,
      value,
      onValueChange,
      inputValue = "",
      onInputValueChange,
      children,
    }: {
      items?: string[];
      filter?: (item: string, query: string) => boolean;
      value?: string;
      onValueChange?: (val: string) => void;
      inputValue?: string;
      onInputValueChange?: (val: string) => void;
      children?: React.ReactNode;
    }) => {
      capturedComboboxProps.push({ items, filter, value, inputValue });
      return (
        <Ctx.Provider
          value={{ items, filter, value, onValueChange, inputValue, onInputValueChange }}
        >
          <div>{children}</div>
        </Ctx.Provider>
      );
    },
    ComboboxInput: ({
      placeholder,
      onKeyDown,
      onBlur,
    }: {
      placeholder?: string;
      onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
      onBlur?: React.FocusEventHandler<HTMLInputElement>;
    }) => {
      const ctx = React.useContext(Ctx);
      return (
        <input
          role="combobox"
          aria-expanded="true"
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
    ComboboxList: ({ children }: { children?: React.ReactNode }) => (
      <div role="listbox">{children}</div>
    ),
    ComboboxItem: ({ value, children }: { value: string; children?: React.ReactNode }) => {
      const ctx = React.useContext(Ctx);
      return (
        <button
          type="button"
          role="option"
          aria-selected={ctx.value === value}
          onClick={() => {
            ctx.onValueChange?.(value);
            ctx.onInputValueChange?.(value);
          }}
        >
          {children}
        </button>
      );
    },
  };
});

const SAMPLE_PATHS: AvailablePath[] = [
  { path: "userId", type: "string" },
  { path: "senderMessage", type: "string" },
  { path: "message", type: "string" },
  { path: "roomId", type: "string" },
  { path: "metadata.timestamp", type: "number" },
];

describe("SmartPathInput", () => {
  it("disables Combobox internal filtering and shows matched field first followed by remaining fields", () => {
    capturedComboboxProps.length = 0;
    const onChange = vi.fn();
    render(
      <SmartPathInput
        value="message"
        onChange={onChange}
        suggestedPaths={SAMPLE_PATHS}
        sourceKindLabel="Request Body (body)"
        rootVariableName="req.body"
      />,
    );

    expect(capturedComboboxProps.at(-1)?.filter).toBeNull();

    const options = screen.getAllByRole("option");
    const optionTexts = options.map((el) => el.textContent);

    // Exact match 'message' first, substring match 'senderMessage' next, then remaining fields, then (whole req.body)
    expect(optionTexts[0]).toContain("message");
    expect(optionTexts[1]).toContain("senderMessage");
    expect(optionTexts[2]).toContain("userId");
    expect(optionTexts[3]).toContain("roomId");
    expect(optionTexts[4]).toContain("metadata.timestamp");
    expect(optionTexts[5]).toContain("(whole req.body)");
    expect(options).toHaveLength(6);
  });

  it("ranks prefix and substring matches ahead of remaining fields while typing", () => {
    const ControlledWrapper = () => {
      const [val, setVal] = React.useState("");
      return (
        <SmartPathInput
          value={val}
          onChange={setVal}
          suggestedPaths={SAMPLE_PATHS}
          sourceKindLabel="Request Body (body)"
          rootVariableName="req.body"
        />
      );
    };

    render(<ControlledWrapper />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "id" } });

    const options = screen.getAllByRole("option");
    const optionTexts = options.map((el) => el.textContent);

    // 'userId' and 'roomId' match 'id' (substring) -> top, followed by remaining fields
    expect(optionTexts[0]).toContain("userId");
    expect(optionTexts[1]).toContain("roomId");
    expect(optionTexts[2]).toContain("senderMessage");
    expect(optionTexts[3]).toContain("message");
    expect(optionTexts[4]).toContain("metadata.timestamp");
    expect(optionTexts[5]).toContain("(whole req.body)");
  });

  it("still shows all suggested fields when query matches nothing", () => {
    const onChange = vi.fn();
    render(
      <SmartPathInput
        value="customField"
        onChange={onChange}
        suggestedPaths={SAMPLE_PATHS}
        sourceKindLabel="Request Body (body)"
        rootVariableName="req.body"
      />,
    );

    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(6);
    expect(options[0]?.textContent).toContain("userId");
    expect(options[4]?.textContent).toContain("metadata.timestamp");
    expect(options[5]?.textContent).toContain("(whole req.body)");
  });

  it("allows selecting a remaining field or clearing with (whole req.body)", () => {
    const onChange = vi.fn();
    render(
      <SmartPathInput
        value="message"
        onChange={onChange}
        suggestedPaths={SAMPLE_PATHS}
        sourceKindLabel="Request Body (body)"
        rootVariableName="req.body"
      />,
    );

    const roomOption = screen.getByRole("option", { name: /roomId/ });
    fireEvent.click(roomOption);
    expect(onChange).toHaveBeenCalledWith("roomId");

    onChange.mockClear();
    const wholeOption = screen.getByRole("option", { name: /\(whole req\.body\)/ });
    fireEvent.click(wholeOption);
    expect(onChange).toHaveBeenCalledWith("");
    expect(onChange).not.toHaveBeenCalledWith("(whole req.body)");
  });
});
