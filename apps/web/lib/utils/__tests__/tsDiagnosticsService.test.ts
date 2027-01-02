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
  generateSchemaAwareArrayReducerCode,
  getSuggestedReducerCodeForChannelType,
  getSuggestedReducerPayloadSchemaForType,
} from "@/app/(canvas)/project/[projectId]/_components/backend-nodes/architecture-nodes/langgraph/langgraph-canvas/components/inspector/state-inspector/constants";
import {
  DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
  type CustomTypeItem,
} from "@workspace/canvas";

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

    const chatMessageType = {
      id: "type-chat-msg",
      name: "ChatMessage",
      kind: "interface" as const,
      fields: [
        { id: "id", name: "id", type: "string", required: true },
        { id: "role", name: "role", type: "string", required: true },
        { id: "content", name: "content", type: "string", required: true },
        { id: "timestamp", name: "timestamp", type: "string", required: false },
      ],
    };

    const chatMessagesReducerCode = `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const payload = hasObjNext
    ? (payloadObj && "value" in payloadObj && payloadObj.value !== undefined
        ? payloadObj.value
        : (payloadObj && payloadObj !== next
            ? payloadObj
            : ("value" in next ? next.value : next)))
    : next;

  const isChatMessage = (v: unknown): v is ChatMessage =>
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    "id" in v &&
    typeof v.id === "string" &&
    "role" in v &&
    typeof v.role === "string" &&
    "content" in v &&
    typeof v.content === "string";

  const rawList =
    payload == null ? [] :
    Array.isArray(payload) ? payload :
    (typeof payload === "object" && Object.keys(payload).length === 0 ? [] : [payload]);

  const items: ChatMessage[] = rawList.filter(isChatMessage);

  if (action === "reset" || action === "clear") {
    return list.length === 0 ? list : [];
  }
  if (action === "set" || action === "replace") {
    return items.length === list.length && items.every((x, i) => Object.is(x, list[i])) ? list : items;
  }
  if (action === "append" || action === "add") {
    return items.length ? [...list, ...items] : list;
  }
  if (action === "update" || action === "upsert") {
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return list;
    const targetId = "id" in payload && typeof payload.id === "string" ? payload.id : undefined;
    if (targetId === undefined) return list;
    const i = list.findIndex((m) => typeof m === "object" && m !== null && "id" in m && m.id === targetId);
    if (i === -1) return isChatMessage(payload) ? [...list, payload] : list;
    const existing = list[i];
    if (typeof existing !== "object" || existing === null) return list;
    const merged: ChatMessage = {
      ...existing,
      ...payload,
      id: existing.id,
      role: "role" in payload && typeof payload.role === "string" ? payload.role : existing.role,
      content: "content" in payload && typeof payload.content === "string" ? payload.content : existing.content,
    };
    const unchanged = Object.keys(merged).every((k) => Object.is(Reflect.get(merged, k), Reflect.get(existing, k)));
    return unchanged ? list : list.map((m, j) => (j === i ? merged : m));
  }
  if (action === "stream") {
    return [...list, { id: "msg_1", role: "assistant", content: "hi" }];
  }
  return list;
}`;

    const withoutManualTypeImports = buildReducerFileContent({
      reducerName: "messagesReducer",
      fieldType: "ChatMessage[]",
      isArray: true,
      customTypeName: "ChatMessage",
      availableCustomTypes: [chatMessageType],
      reducerCode: chatMessagesReducerCode,
    });
    expect(withoutManualTypeImports.fullFileContent).toContain("type ReducerPrev = ChatMessage[];");
    expect(withoutManualTypeImports.fullFileContent).toContain("interface ChatMessage {");
    check("customArrayWithoutTypeImports", withoutManualTypeImports);

    const withExplicitTypeImport = buildReducerFileContent({
      reducerName: "messagesReducer",
      fieldType: "ChatMessage[]",
      isArray: true,
      customTypeName: "ChatMessage",
      availableCustomTypes: [chatMessageType],
      typeImports: [{ id: "imp-chat", name: "ChatMessage", typesNodeId: "type-chat-msg" }],
      reducerCode: chatMessagesReducerCode,
    });
    expect(withExplicitTypeImport.fullFileContent).toContain(
      'import type { ChatMessage } from "@workspace/types";',
    );
    expect(withExplicitTypeImport.fullFileContent).not.toContain('from "@/types"');
    expect(withExplicitTypeImport.fullFileContent).not.toContain("interface ChatMessage {");

    const workspaceTypesAmbient = `declare module "@workspace/types" {
  export interface ChatMessage {
    id: string;
    role: string;
    content: string;
    timestamp?: string;
  }
}`;
    const filesWithWorkspaceTypes: Record<string, string> = {
      "reducer.ts": withExplicitTypeImport.fullFileContent,
      "workspace-types.d.ts": workspaceTypesAmbient,
    };
    const wtOpts: ts.CompilerOptions = {
      strict: true,
      noUncheckedIndexedAccess: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
      skipLibCheck: true,
    };
    const wtHost = ts.createCompilerHost(wtOpts);
    const origWtGetSourceFile = wtHost.getSourceFile.bind(wtHost);
    wtHost.getSourceFile = (fileName, lang) =>
      filesWithWorkspaceTypes[fileName] !== undefined
        ? ts.createSourceFile(fileName, filesWithWorkspaceTypes[fileName]!, lang, true)
        : origWtGetSourceFile(fileName, lang);
    wtHost.fileExists = (f) => filesWithWorkspaceTypes[f] !== undefined || ts.sys.fileExists(f);
    wtHost.readFile = (f) => filesWithWorkspaceTypes[f] ?? ts.sys.readFile(f);
    const wtProg = ts.createProgram(["reducer.ts", "workspace-types.d.ts"], wtOpts, wtHost);
    const wtSf = wtProg.getSourceFile("reducer.ts")!;
    const wtDiags = ts.getPreEmitDiagnostics(wtProg, wtSf);
    expect(wtDiags).toHaveLength(0);

    // Also typecheck generated ChatMessage[] and BaseMessage[] templates with content-only reducerInputFields + reducerActions
    const strictChatType: CustomTypeItem = {
      id: "type-chat-strict",
      name: "ChatMessage",
      kind: "interface",
      fields: [
        { id: "id", name: "id", type: "string", required: true },
        {
          id: "role",
          name: "role",
          type: '"user" | "assistant" | "system"',
          enumValues: ["user", "assistant", "system"],
          required: true,
        },
        { id: "content", name: "content", type: "string", required: true },
        { id: "timestamp", name: "timestamp", type: "string", required: true },
        { id: "streaming", name: "streaming", type: "boolean", required: false },
      ],
    };
    const strictChatCode = generateSchemaAwareArrayReducerCode(strictChatType);
    const strictChatSchema = getSuggestedReducerPayloadSchemaForType(
      "ChatMessage[]",
      strictChatType,
      true,
      "messages",
      strictChatCode,
    );
    check(
      "generated ChatMessage[] with content reducerInputFields",
      buildReducerFileContent({
        reducerName: "messagesReducer",
        fieldType: "ChatMessage[]",
        isArray: true,
        customTypeName: "ChatMessage",
        availableCustomTypes: [strictChatType],
        reducerCode: strictChatCode,
        reducerActions: strictChatSchema.reducerActions,
        reducerInputFields: strictChatSchema.reducerInputFields,
      }),
    );

    const chatPresetSchema = getSuggestedReducerPayloadSchemaForType(
      "messages",
      null,
      true,
      "messages",
      REDUCER_CODE_PRESETS.chat,
    );
    check(
      "messages preset with content reducerInputFields",
      buildReducerFileContent({
        reducerName: "messagesReducer",
        fieldType: "messages",
        packageImports: DEFAULT_LANGGRAPH_MESSAGE_PACKAGE_IMPORTS,
        reducerCode: REDUCER_CODE_PRESETS.chat,
        reducerActions: chatPresetSchema.reducerActions,
        reducerInputFields: chatPresetSchema.reducerInputFields,
      }),
    );
  }, 60000);

  it("computes payload type dynamically from reducerInputFields without forcing variable type", () => {
    const defaultPayload = buildReducerFileContent({
      reducerName: "countReducer",
      fieldType: "number",
      reducerActions: ["set_from_text", "increment"],
      reducerCode: `(prev, next) => {
  if (typeof next === "object" && next !== null && "action" in next && next.action === "set_from_text") {
    return typeof next.payload?.text === "string" ? Number(next.payload.text) || prev : prev;
  }
  return prev;
}`,
    });
    expect(defaultPayload.fullFileContent).toContain("payload?: Record<string, any>;");

    const customPayloadFields = buildReducerFileContent({
      reducerName: "countReducer",
      fieldType: "number",
      reducerActions: ["parse"],
      reducerInputFields: [
        { name: "text", type: "string", required: true },
        { name: "radix", type: "number", required: false },
      ],
      reducerCode: `(prev, next) => {
  if (typeof next === "object" && next !== null && "action" in next && next.action === "parse") {
    const trimmed = next.payload?.text?.trim() ?? "";
    return trimmed ? parseInt(trimmed, next.payload?.radix ?? 10) || prev : prev;
  }
  return prev;
}`,
    });
    expect(customPayloadFields.fullFileContent).toContain(
      "payload?: { text: string; radix?: number };",
    );

    const customValueField = buildReducerFileContent({
      reducerName: "countReducer",
      fieldType: "number",
      reducerInputFields: [
        { name: "value", type: "string", required: true },
        { name: "radix", type: "number", required: false },
      ],
      reducerCode: `(prev, next) => prev`,
    });
    expect(customValueField.fullFileContent).toContain(
      "payload?: { value: string; radix?: number }",
    );
  });
});

describe("buildWebPageActionTsSnippets", () => {
  it("compiles valid cal_agent handleChatSubmit with zero TS errors and detects TS2345 on invalid store argument types", async () => {
    const { buildWebPageActionTsSnippets } = await import("../webPageTsDiagnostics");
    type BackendNode = import("@/types/canvas").BackendNode;
    type Endpoint = import("@workspace/canvas/types").Endpoint;

    const typesNode: BackendNode = {
      id: "types-chat",
      type: "types",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatTypes",
        types: [
          {
            id: "t-chat-msg",
            name: "ChatMessage",
            kind: "interface",
            fields: [
              { id: "tf1", name: "id", type: "string", required: true },
              { id: "tf2", name: "role", type: "string", required: true },
              { id: "tf3", name: "content", type: "string", required: true },
            ],
          },
        ],
      },
    };

    const storeNode: BackendNode = {
      id: "store-app",
      type: "state_store",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "App",
        storeName: "App",
        fields: [
          { id: "f-display", name: "display", type: "string", defaultValue: "0" },
          { id: "f-msgs", name: "messages", type: "ChatMessage[]", isArray: true, customTypeId: "t-chat-msg" },
          { id: "f-sending", name: "isSending", type: "boolean", defaultValue: false },
        ],
        actions: [
          { id: "sa-sending", name: "setIsSending", actionType: "set", targetFieldId: "f-sending", targetFieldName: "isSending" },
          {
            id: "sa-user",
            name: "appendUserMessage",
            actionType: "append",
            targetFieldId: "f-msgs",
            targetFieldName: "messages",
            parameters: [{ id: "p1", name: "payload", required: false, type: "string | { content?: string; id?: string; role?: string }" }],
          },
          {
            id: "sa-assistant",
            name: "appendAssistantMessage",
            actionType: "append",
            targetFieldId: "f-msgs",
            targetFieldName: "messages",
            parameters: [{ id: "p2", name: "payload", required: false, type: "string | { content?: string; id?: string; role?: string }" }],
          },
        ],
      },
    };

    const endpoint: Endpoint & { nodeId: string } = {
      id: "ep-chat",
      nodeId: "svc-calc",
      name: "/api/agent/chat",
      type: "POST",
      requireAuth: false,
      requestBody: {
        id: "rb-schema",
        mode: "field_builder",
        fields: [
          { id: "rb1", name: "message", type: "string", required: true },
          { id: "rb2", name: "currentDisplay", type: "string", required: false },
        ],
      },
      responseFields: [
        { id: "rf1", name: "content", type: "string", required: true },
      ],
    };

    const svcNode: BackendNode = {
      id: "svc-calc",
      type: "service",
      position: { x: 200, y: 0 },
      fractionalIndex: "a2",
      data: { label: "Calculator API", port: "3001", endpoints: [endpoint] },
    };

    const makePage = (badAction: boolean): BackendNode => ({
      id: "page-root",
      type: "webPage",
      position: { x: 0, y: 100 },
      fractionalIndex: "a3",
      data: {
        label: "/",
        studioSchemaVersion: 2,
        sections: [
          {
            id: "sec-main",
            name: "Main",
            localHooks: [
              { id: "h-chat", name: "chatInput", hookType: "useState", valueType: "string", setterName: "setChatInput", initialValue: '""' },
            ],
            actions: [
              {
                id: "act-submit",
                name: "handleChatSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "step-1",
                    order: 1,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "messages",
                    stateTargetFieldId: "f-msgs",
                    stateActionName: "appendUserMessage",
                    stateValueSource: badAction
                      ? { kind: "state_var", sourceType: "store", storeNodeId: "store-app", storeName: "App", stateKey: "isSending" }
                      : { kind: "state_var", stateKey: "chatInput" },
                  },
                  {
                    id: "step-2",
                    order: 2,
                    type: "hook_call",
                    hookNodeId: "local:section:sec-main",
                    hookId: "h-chat",
                    hookName: "chatInput",
                    hookSetterName: "setChatInput",
                    hookCallMode: "setter",
                    hookValueSource: { kind: "literal", value: "" },
                  },
                  {
                    id: "step-3",
                    order: 3,
                    type: "api_call",
                    serviceNodeId: "svc-calc",
                    endpointId: "ep-chat",
                  },
                  {
                    id: "step-4",
                    order: 4,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "messages",
                    stateTargetFieldId: "f-msgs",
                    stateActionName: "appendAssistantMessage",
                    stateValueSource: { kind: "prev_response", stepId: "step-3", fieldPath: "content" },
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    const compileCheck = (snippets: ReturnType<typeof buildWebPageActionTsSnippets>) => {
      const s = snippets[0]!;
      const files = new Map<string, string>();
      files.set("/action.tsx", s.fullFileContent);
      const workspaceTypes = `declare module "@workspace/types" {\n  export interface ChatMessage { id: string; role: string; content: string; }\n}\n`;
      files.set("/env.d.ts", `${workspaceTypes}\n${s.extraAmbientDts || ""}`);

      const opts: ts.CompilerOptions = {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        jsx: ts.JsxEmit.ReactJSX,
        strict: true,
        noUncheckedIndexedAccess: true,
        skipLibCheck: true,
        noEmit: true,
      };
      const defaultHost = ts.createCompilerHost(opts);
      const host: ts.CompilerHost = {
        ...defaultHost,
        fileExists: (f) => files.has(f) || defaultHost.fileExists(f),
        readFile: (f) => files.get(f) ?? defaultHost.readFile(f),
        getSourceFile: (f, lang) => {
          const content = files.get(f);
          if (content !== undefined) return ts.createSourceFile(f, content, lang);
          return defaultHost.getSourceFile(f, lang);
        },
      };
      const program = ts.createProgram(["/action.tsx", "/env.d.ts"], opts, host);
      return ts
        .getPreEmitDiagnostics(program)
        .filter((d) => d.file?.fileName === "/action.tsx");
    };

    const validSnippets = buildWebPageActionTsSnippets({
      pageNode: makePage(false),
      allNodes: [typesNode, storeNode, svcNode],
      allEdges: [],
      endpoints: [endpoint],
    });
    expect(validSnippets).toHaveLength(1);
    const validDiags = compileCheck(validSnippets);
    expect(validDiags.map((d) => `${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)).toEqual([]);

    const invalidSnippets = buildWebPageActionTsSnippets({
      pageNode: makePage(true),
      allNodes: [typesNode, storeNode, svcNode],
      allEdges: [],
      endpoints: [endpoint],
    });
    const invalidDiags = compileCheck(invalidSnippets);
    expect(invalidDiags.some((d) => d.code === 2345)).toBe(true);
  }, 60000);
});
