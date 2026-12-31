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
});
