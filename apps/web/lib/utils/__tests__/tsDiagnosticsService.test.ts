import { describe, it, expect, beforeEach } from "vitest";
import {
  buildReducerFileContent,
  buildTransformerFileContent,
} from "../tsDiagnosticsService";
import { useTransformerDiagnosticsStore } from "@/lib/stores/transformerDiagnosticsStore";

describe("buildTransformerFileContent", () => {
  it("builds full file with headerLineCount matching inner body offset", () => {
    const { fullFileContent, headerLineCount } = buildTransformerFileContent({
      functionName: "applyCalculatorButton",
      code: "const expr = String(currentDisplay ?? '0');\nreturn { nextDisplay: expr, pressedButton: button };",
      inputSchema: [
        { name: "currentDisplay", type: "string", required: true },
        { name: "button", type: "string", required: true },
      ],
      returnSchema: [
        { name: "nextDisplay", type: "string", required: true },
        { name: "pressedButton", type: "string", required: true },
      ],
    });

    const lines = fullFileContent.split("\n");
    expect(lines[headerLineCount]).toContain(
      "const expr = String(currentDisplay ?? '0');",
    );
    expect(fullFileContent).toContain("export interface ApplyCalculatorButtonInput");
    expect(fullFileContent).toContain("export interface ApplyCalculatorButtonOutput");
    expect(fullFileContent).toContain("export function applyCalculatorButton(");
  });

  it("handles full function declaration mode without double wrapping", () => {
    const { fullFileContent, headerLineCount } = buildTransformerFileContent({
      functionName: "applyCalculatorButton",
      code: "export function applyCalculatorButton() {\n  return { nextDisplay: '0' };\n}",
      returnSchema: [{ name: "nextDisplay", type: "string", required: true }],
    });

    const lines = fullFileContent.split("\n");
    expect(lines[headerLineCount]).toBe("export function applyCalculatorButton() {");
  });
});

describe("useTransformerDiagnosticsStore", () => {
  beforeEach(() => {
    useTransformerDiagnosticsStore.setState({ diagnosticsByNodeId: {} });
  });

  it("stores and clears diagnostics keyed by nodeId", () => {
    const store = useTransformerDiagnosticsStore.getState();
    store.setDiagnostics("node-1", [
      {
        code: 2345,
        message: "Argument of type 'string | undefined' is not assignable to parameter of type 'string'.",
        line: 50,
        bodyLine: 41,
        column: 76,
        severity: "error",
      },
    ]);

    expect(
      useTransformerDiagnosticsStore.getState().diagnosticsByNodeId["node-1"],
    ).toHaveLength(1);

    store.clearDiagnostics("node-1");
    expect(
      useTransformerDiagnosticsStore.getState().diagnosticsByNodeId["node-1"],
    ).toBeUndefined();
  });
});

describe("buildReducerFileContent", () => {
  it("allows optional action access on ReducerUpdate union for primitive types", () => {
    const { fullFileContent } = buildReducerFileContent({
      reducerName: "value_reducer",
      fieldType: "string",
      reducerCode: `(prev, next) => {
  const current = typeof prev === "string" ? prev : "";
  const action = next?.action;
  if (action === "set") return typeof next === "object" && next !== null && "value" in next ? String(next.value ?? "") : String(next ?? "");
  return current;
}`,
    });

    expect(fullFileContent).toContain("action?: undefined");
    expect(fullFileContent).toContain("export const valueReducer = (prev: ReducerPrev, next: ReducerUpdate): ReducerPrev =>");
  });

  it("includes packageImports and addMessages import for LangGraph message reducers", () => {
    const { fullFileContent, headerLineCount, packageImports } =
      buildReducerFileContent({
        reducerName: "messagesReducer",
        fieldType: "messages",
        reducerType: "add_messages",
        reducerCode: "(prev, next) => addMessages(prev, next)",
      });

    expect(fullFileContent).toContain(
      'import { addMessages } from "@langchain/langgraph";',
    );
    expect(headerLineCount).toBe(3);
    expect(packageImports.some((p) => p.namedImports?.includes("addMessages"))).toBe(
      true,
    );
  });
});
