// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReducerCodeEditor } from "../ReducerCodeEditor";

vi.mock("../../hooks/useTypeScriptDiagnostics", () => ({
  useTypeScriptDiagnostics: () => ({ diagnostics: [] }),
}));

describe("ReducerCodeEditor", () => {
  it("renders typed signature header matching compiled output and re-wraps edited body", () => {
    const onChange = vi.fn();
    render(
      <ReducerCodeEditor
        modelKey="lg-channel-messages"
        reducerName="messagesReducer"
        channelKey="messages"
        channelType="messages"
        code={`(prev, next) => {\n  const action = next?.action;\n  return prev;\n}`}
        onChange={onChange}
        reducerActions={["append", "reset"]}
        reducerInputFields={[{ name: "xyz", type: "number", required: true }]}
      />,
    );

    expect(screen.getByText("messagesReducer")).toBeDefined();
    expect(screen.getAllByText("BaseMessage[]").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("MessagesChannelUpdate").length).toBeGreaterThanOrEqual(1);

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(textarea.value).toBe("  const action = next?.action;\n  return prev;");

    fireEvent.change(textarea, { target: { value: "  return prev;" } });
    fireEvent.blur(textarea);
    expect(onChange).toHaveBeenCalledWith("(prev, next) => {\n  return prev;\n}");
  });

  it("toggles to Full File view showing compiled signature and payload schema", () => {
    render(
      <ReducerCodeEditor
        modelKey="lg-channel-messages"
        reducerName="messagesReducer"
        channelKey="messages"
        channelType="messages"
        code={`(prev, next) => {\n  const action = next?.action;\n  return prev;\n}`}
        onChange={vi.fn()}
        reducerActions={["append", "reset"]}
        reducerInputFields={[{ name: "xyz", type: "number", required: true }]}
      />,
    );

    fireEvent.click(screen.getByText("Full File"));
    expect(
      screen.getByText("src/reducers/messagesReducer.ts (Generated TypeScript File)"),
    ).toBeDefined();
    const pre = document.querySelector("pre");
    expect(pre?.textContent).toContain("prev: BaseMessage[],");
    expect(pre?.textContent).toContain("next: MessagesChannelUpdate,");
    expect(pre?.textContent).toContain("): BaseMessage[] => {");
    expect(pre?.textContent).toContain("xyz: number;");
  });

  it("imports custom types from @workspace/types in Full File view for state store reducers", () => {
    render(
      <ReducerCodeEditor
        modelKey="state-field-messages"
        reducerName="messagesReducer"
        channelKey="messages"
        channelType="ChatMessage[]"
        customTypeName="ChatMessage"
        isArray
        code={`(prev, next) => prev`}
        onChange={vi.fn()}
        typeImports={[{ id: "imp-1", name: "ChatMessage" }]}
      />,
    );

    fireEvent.click(screen.getByText("Full File"));
    const pre = document.querySelector("pre");
    expect(pre?.textContent).toContain('import type { ChatMessage } from "@workspace/types";');
    expect(pre?.textContent).not.toContain('@/types');
    expect(pre?.textContent).toContain("prev: ChatMessage[],");
  });

  it("computes payload type dynamically in Full File view from reducerInputFields instead of forcing variable type", () => {
    const { rerender } = render(
      <ReducerCodeEditor
        modelKey="state-field-count"
        reducerName="countReducer"
        channelKey="count"
        channelType="number"
        code={`(prev, next) => next?.action === "parse" ? Number(next.payload?.text) || prev : prev`}
        onChange={vi.fn()}
        reducerActions={["parse"]}
        reducerInputFields={[
          { name: "text", type: "string", required: true },
          { name: "radix", type: "number", required: false },
        ]}
      />,
    );

    fireEvent.click(screen.getByText("Full File"));
    let pre = document.querySelector("pre");
    expect(pre?.textContent).toContain("text: string;");
    expect(pre?.textContent).toContain("radix?: number;");
    expect(pre?.textContent).not.toContain("value?: number;");

    rerender(
      <ReducerCodeEditor
        modelKey="state-field-count-empty"
        reducerName="countReducer"
        channelKey="count"
        channelType="number"
        code={`(prev, next) => next?.action === "parse" ? Number(next.payload?.text) || prev : prev`}
        onChange={vi.fn()}
        reducerActions={["parse"]}
        reducerInputFields={[]}
      />,
    );

    pre = document.querySelector("pre");
    expect(pre?.textContent).toContain("payload?: Record<string, any>;");
  });
});
