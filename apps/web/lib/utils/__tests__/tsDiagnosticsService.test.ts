import { describe, it, expect, beforeEach } from "vitest";
import ts from "typescript";
import {
  buildReducerFileContent,
  buildTransformerFileContent,
} from "../tsDiagnosticsService";
import { useTransformerDiagnosticsStore } from "@/lib/stores/transformerDiagnosticsStore";
import {
  REDUCER_CODE_PRESETS,
  generateSchemaAwareReducerCode,
  getSuggestedReducerCodeForChannelType,
} from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/langgraph/langgraph-canvas/components/inspector/state-inspector/constants";
import { DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS } from "@workspace/canvas";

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
    expect(fullFileContent).toContain(
      'import { BaseMessage } from "@langchain/core/messages";',
    );
    expect(headerLineCount).toBe(4);
    expect(packageImports.some((p) => p.namedImports?.includes("addMessages"))).toBe(
      true,
    );
  });

  it("includes custom reducerInputFields in ReducerUpdate", () => {
    const { fullFileContent } = buildReducerFileContent({
      reducerName: "notesReducer",
      fieldType: "string",
      reducerCode: "(prev, next) => next?.tag ?? prev",
      reducerInputFields: [{ name: "tag", type: "string", required: false }],
    });

    expect(fullFileContent).toContain("tag?: string");
    expect(fullFileContent).toContain("tag?: undefined");
  });

  it("emits action enum union when reducerActions are provided", () => {
    const { fullFileContent } = buildReducerFileContent({
      reducerName: "countReducer",
      fieldType: "number",
      reducerCode: "(prev, next) => next?.action === 'increment' ? prev + 1 : prev",
      reducerActions: ["increment", "decrement", "reset"],
    });

    expect(fullFileContent).toContain(
      'action?: "increment" | "decrement" | "reset"',
    );
  });

  it("reports zero TS errors for all built-in reducer templates", () => {
    const check = (label: string, built: ReturnType<typeof buildReducerFileContent>) => {
      const ambient = (built.packageImports || [])
        .map((pkg) => {
          if (pkg.packageName === "@langchain/core/messages") {
            return `declare module "@langchain/core/messages" {
  export interface BaseMessageFields {
    id?: string;
    name?: string;
    content?: string;
    additional_kwargs?: Record<string, string | number | boolean>;
  }
  export abstract class BaseMessage {
    id?: string;
    name?: string;
    content: string | Array<Record<string, string>>;
    additional_kwargs: Record<string, string | number | boolean>;
    readonly text: string;
    constructor(fields: string | BaseMessageFields);
    abstract _getType(): string;
    getType(): string;
  }
  export class HumanMessage extends BaseMessage {
    readonly type: "human";
    _getType(): string;
  }
  export class AIMessage extends BaseMessage {
    readonly type: "ai";
    _getType(): string;
  }
  export class SystemMessage extends BaseMessage {
    readonly type: "system";
    _getType(): string;
  }
}`;
          }
          if (pkg.packageName === "@langchain/langgraph") {
            return `declare module "@langchain/langgraph" {
  import type { BaseMessage } from "@langchain/core/messages";
  export function addMessages(
    left: BaseMessage[],
    right: BaseMessage[] | BaseMessage,
  ): BaseMessage[];
}`;
          }
          const exportsList = (pkg.namedImports || []).map(
            (n) => `  export const ${n}: (...args: string[]) => Record<string, string>;`,
          );
          return `declare module "${pkg.packageName}" {\n${exportsList.join("\n")}\n}`;
        })
        .join("\n");
      const files: Record<string, string> = {
        "reducer.ts": built.fullFileContent,
        "ambient.d.ts": ambient,
      };
      const opts: ts.CompilerOptions = {
        strict: true,
        noUncheckedIndexedAccess: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        noEmit: true,
        skipLibCheck: true,
      };
      const host = ts.createCompilerHost(opts);
      const origGetSourceFile = host.getSourceFile.bind(host);
      host.getSourceFile = (fileName, lang) =>
        files[fileName] !== undefined
          ? ts.createSourceFile(fileName, files[fileName]!, lang, true)
          : origGetSourceFile(fileName, lang);
      host.fileExists = (f) => files[f] !== undefined || ts.sys.fileExists(f);
      host.readFile = (f) => files[f] ?? ts.sys.readFile(f);
      const prog = ts.createProgram(["reducer.ts", "ambient.d.ts"], opts, host);
      const sf = prog.getSourceFile("reducer.ts")!;
      const diags = ts.getPreEmitDiagnostics(prog, sf);
      if (diags.length > 0) {
        const formatted = diags.map((d) => {
          const line = sf.getLineAndCharacterOfPosition(d.start || 0).line + 1;
          return `${label} L${line} TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
        });
        throw new Error(formatted.join("\n"));
      }
    };

    check(
      "string",
      buildReducerFileContent({
        reducerName: "notesReducer",
        fieldType: "string",
        reducerCode: REDUCER_CODE_PRESETS.string,
      }),
    );
    check(
      "number",
      buildReducerFileContent({
        reducerName: "countReducer",
        fieldType: "number",
        reducerCode: REDUCER_CODE_PRESETS.number,
      }),
    );
    check(
      "boolean",
      buildReducerFileContent({
        reducerName: "flagReducer",
        fieldType: "boolean",
        reducerCode: REDUCER_CODE_PRESETS.boolean,
      }),
    );
    check(
      "primitiveArray",
      buildReducerFileContent({
        reducerName: "tagsReducer",
        fieldType: "string[]",
        reducerCode: REDUCER_CODE_PRESETS.primitiveArray,
      }),
    );
    check(
      "array",
      buildReducerFileContent({
        reducerName: "itemsReducer",
        fieldType: "Record<string, string>[]",
        reducerCode: REDUCER_CODE_PRESETS.array,
      }),
    );
    check(
      "object",
      buildReducerFileContent({
        reducerName: "metaReducer",
        fieldType: "object",
        reducerCode: REDUCER_CODE_PRESETS.object,
      }),
    );
    check(
      "chat",
      buildReducerFileContent({
        reducerName: "messagesReducer",
        fieldType: "messages",
        packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
        reducerCode: REDUCER_CODE_PRESETS.chat,
      }),
    );
    check(
      "BaseMessage[]",
      buildReducerFileContent({
        reducerName: "messagesReducer",
        fieldType: "messages",
        packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
        reducerCode: getSuggestedReducerCodeForChannelType("messages", {
          id: "type_langgraph_base_message",
          name: "BaseMessage",
          kind: "interface",
          fields: [
            { id: "id", name: "id", type: "string" },
            { id: "content", name: "content", type: "string" },
          ],
        }),
      }),
    );
    check(
      "schemaObject",
      buildReducerFileContent({
        reducerName: "profileReducer",
        fieldType: "object",
        reducerCode: generateSchemaAwareReducerCode({
          id: "type_user",
          name: "User",
          kind: "interface",
          fields: [
            { id: "id", name: "id", type: "string", required: true },
            { id: "name", name: "name", type: "string", required: true },
          ],
        }),
      }),
    );
  }, 20000);
});
