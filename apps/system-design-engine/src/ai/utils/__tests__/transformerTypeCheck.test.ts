import { describe, it, expect } from "vitest";
import {
  checkTransformersWithTsc,
  checkNodeReducersAndHooksWithTsc,
  checkWebPagesWithTsc,
} from "../transformerTypeCheck";

describe("checkTransformersWithTsc", () => {
  it("detects TS2345 (noUncheckedIndexedAccess) on array indexing inside transformer code", async () => {
    const nodes = [
      {
        nodeId: "tr_calc",
        type: "transformer",
        data: {
          functionName: "applyCalculatorButton",
          logicMode: "code",
          inputSchema: [
            { name: "currentDisplay", type: "string", required: true },
            { name: "button", type: "string", required: true },
          ],
          returnSchema: [
            { name: "nextDisplay", type: "string", required: true },
            { name: "pressedButton", type: "string", required: true },
          ],
          code: [
            "const tokens = currentDisplay.split(' ');",
            "const i = 1;",
            "if (['+', '-', '*', '/'].includes(tokens[i - 1])) {",
            "  return { nextDisplay: '0', pressedButton: button };",
            "}",
            "return { nextDisplay: currentDisplay, pressedButton: button };",
          ].join("\n"),
        },
      },
    ];

    const diagnostics = await checkTransformersWithTsc(nodes, nodes, []);
    const calcErrors = diagnostics["tr_calc"];
    expect(calcErrors).toBeDefined();
    expect(calcErrors!.length).toBeGreaterThan(0);
    expect(calcErrors!.some((d) => d.code === 2345)).toBe(true);
  });

  it("passes valid transformer code with packageImports ambient declarations", async () => {
    const nodes = [
      {
        nodeId: "tr_valid",
        type: "transformer",
        data: {
          functionName: "tagPayload",
          logicMode: "code",
          inputSchema: [{ name: "label", type: "string", required: true }],
          returnSchema: [
            { name: "id", type: "string", required: true },
            { name: "label", type: "string", required: true },
          ],
          packageImports: [{ packageName: "uuid", namedImports: ["v4"] }],
          code: [
            "const id = String(v4());",
            "return { id, label };",
          ].join("\n"),
        },
      },
    ];

    const diagnostics = await checkTransformersWithTsc(nodes, nodes, []);
    expect(diagnostics["tr_valid"]).toBeUndefined();
  });
});

describe("checkNodeReducersAndHooksWithTsc", () => {
  it("passes state_store string reducer using next.payload without failing on canonical actions list", async () => {
    const nodes = [
      {
        nodeId: "store_1",
        type: "state_store",
        data: {
          fields: [
            {
              id: "f_display",
              name: "display",
              type: "string",
              actions: ["set", "append", "prepend", "reset"],
              customReducerCode: `(prev, next) => {
  const current = typeof prev === "string" ? prev : "";
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  const rawValue =
    payloadObj && "value" in payloadObj && payloadObj.value !== undefined
      ? payloadObj.value
      : (hasObjNext && "payload" in next ? undefined : next);
  const incoming = rawValue !== undefined && rawValue !== null ? String(rawValue) : "";
  if (action === "replace" || action === "set") return incoming;
  if (action === "append" || action === "concat") return current + incoming;
  if (action === "reset" || action === "clear") return "";
  return current;
}`,
            },
          ],
        },
      },
    ];

    const diagnostics = await checkNodeReducersAndHooksWithTsc(nodes);
    expect(diagnostics["store_1"]).toBeUndefined();
  });

  it("reports TS2367 when explicit reducerActions omits an action branch checked in code", async () => {
    const nodes = [
      {
        nodeId: "store_restricted",
        type: "state_store",
        data: {
          fields: [
            {
              id: "f_display",
              name: "display",
              type: "string",
              reducerActions: ["set", "reset"],
              customReducerCode: `(prev, next) => {
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = hasObjNext && "action" in next ? next.action : undefined;
  if (action === "replace") return "";
  if (action === "reset") return "";
  return typeof prev === "string" ? prev : "";
}`,
            },
          ],
        },
      },
    ];

    const diagnostics = await checkNodeReducersAndHooksWithTsc(nodes);
    expect(diagnostics["store_restricted"]).toBeDefined();
    expect(diagnostics["store_restricted"]!.some((d) => d.code === 2367)).toBe(true);
  });

  it("uses TypesNode interface definitions for custom array reducer fields when allNodes is provided", async () => {
    const typesNode = {
      nodeId: "types_chat",
      type: "types",
      data: {
        types: [
          {
            name: "ChatMessage",
            fields: [
              { name: "id", type: "string", required: true },
              { name: "role", type: "string", required: true },
              { name: "content", type: "string", required: true },
            ],
          },
        ],
      },
    };
    const storeNode = {
      nodeId: "store_chat",
      type: "state_store",
      data: {
        fields: [
          {
            id: "f_msgs",
            name: "messages",
            type: "ChatMessage",
            isArray: true,
            customReducerCode: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  return [...list, { id: "1", role: "user", content: "hi" }];
}`,
          },
        ],
      },
    };

    const diagnostics = await checkNodeReducersAndHooksWithTsc([storeNode], [storeNode, typesNode]);
    expect(diagnostics["store_chat"]).toBeUndefined();
  });

  it("resolves explicit typeImports against @workspace/types without false TS errors", async () => {
    const typesNode = {
      nodeId: "types_chat",
      type: "types",
      data: {
        types: [
          {
            id: "type_chat_msg",
            name: "ChatMessage",
            fields: [
              { name: "id", type: "string", required: true },
              { name: "role", type: "string", required: true },
              { name: "content", type: "string", required: true },
            ],
          },
        ],
      },
    };
    const storeNode = {
      nodeId: "store_chat_imp",
      type: "state_store",
      data: {
        fields: [
          {
            id: "f_msgs",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            typeImports: [{ id: "imp-1", name: "ChatMessage", typesNodeId: "type_chat_msg" }],
            customReducerCode: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const isChatMessage = (v: unknown): v is ChatMessage =>
    typeof v === "object" && v !== null && "id" in v && typeof v.id === "string";
  return isChatMessage(next) ? [...list, next] : list;
}`,
          },
        ],
      },
    };

    const diagnostics = await checkNodeReducersAndHooksWithTsc([storeNode], [storeNode, typesNode]);
    expect(diagnostics["store_chat_imp"]).toBeUndefined();
  });

  it("checks ChatMessage[] reducer constructing ChatMessage fields from content string input with zero TS errors", async () => {
    const typesNode = {
      nodeId: "types_chat",
      type: "types",
      data: {
        types: [
          {
            id: "type_chat_msg",
            name: "ChatMessage",
            fields: [
              { name: "id", type: "string", required: true },
              { name: "role", type: '"user" | "assistant" | "system"', required: true },
              { name: "content", type: "string", required: true },
              { name: "timestamp", type: "string", required: true },
              { name: "streaming", type: "boolean", required: false },
            ],
          },
        ],
      },
    };
    const storeNode = {
      nodeId: "store_chat_payload",
      type: "state_store",
      data: {
        fields: [
          {
            id: "f_msgs",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            reducerActions: ["addUserMessage", "appendUserMessage", "addAssistantMessage", "reset", "clear"],
            reducerInputFields: [{ name: "content", type: "string", required: true }],
            customReducerCode: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  const hasObjNext = typeof next === "object" && next !== null && !Array.isArray(next);
  const action = Array.isArray(next) ? "set" : (hasObjNext && "action" in next ? next.action : undefined);
  const payloadObj =
    hasObjNext && "payload" in next && typeof next.payload === "object" && next.payload !== null && !Array.isArray(next.payload)
      ? next.payload
      : (hasObjNext ? next : undefined);
  if (action === "addUserMessage" || action === "appendUserMessage") {
    const content = payloadObj && "content" in payloadObj && typeof payloadObj.content === "string" ? payloadObj.content : "";
    if (!content) return list;
    return [...list, { id: "msg_" + list.length, role: "user", content, timestamp: new Date().toISOString(), streaming: false }];
  }
  if (action === "addAssistantMessage") {
    const content = payloadObj && "content" in payloadObj && typeof payloadObj.content === "string" ? payloadObj.content : "";
    if (!content) return list;
    return [...list, { id: "msg_" + list.length, role: "assistant", content, timestamp: new Date().toISOString(), streaming: false }];
  }
  if (action === "reset" || action === "clear") return [];
  return list;
}`,
          },
        ],
      },
    };

    const diagnostics = await checkNodeReducersAndHooksWithTsc([storeNode], [storeNode, typesNode]);
    expect(diagnostics["store_chat_payload"]).toBeUndefined();
  });
});

describe("checkWebPagesWithTsc", () => {
  it("reports TS2304 for out-of-scope visibilityRule expressions and TS2322/TS2304 for action variable steps", async () => {
    const storeNode = {
      nodeId: "store-1",
      type: "state_store",
      data: {
        storeName: "useAppStore",
        fields: [
          { id: "f-msgs", name: "messages", type: "ChatMessage", isArray: true },
        ],
      },
    };
    const typesNode = {
      nodeId: "types-1",
      type: "types",
      data: {
        types: [
          {
            name: "ChatMessage",
            fields: [
              { name: "id", type: "string", required: true },
              { name: "role", type: "string", required: true },
            ],
          },
        ],
      },
    };
    const pageNode = {
      nodeId: "page-1",
      type: "webPage",
      data: {
        route: "/",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            localHooks: [{ id: "hook-1", name: "chatInput", valueType: "string" }],
            stateObjects: [
              { id: "st-1", name: "messages", storeNodeId: "store-1", storeFieldId: "f-msgs" },
            ],
            componentBindings: [
              {
                id: "chat-root",
                name: "AI Chat",
                elements: [
                  {
                    id: "msg-user",
                    name: "User Chat Message",
                    visibilityRule: { mode: "expression", expression: "msg.role === 'user'" },
                  },
                  {
                    id: "valid-el",
                    name: "Send Guard",
                    visibilityRule: { mode: "expression", expression: "chatInput.trim().length > 0" },
                  },
                ],
              },
            ],
            actions: [
              {
                id: "act-submit",
                name: "handleChatSubmit",
                actionSteps: [
                  {
                    id: "s1",
                    type: "variable",
                    variableOperation: "declare",
                    declarationKind: "const",
                    variableDataType: "string",
                    variableSource: { kind: "state_var", stateKey: "chatInput" },
                  },
                  {
                    id: "s2",
                    type: "variable",
                    variableOperation: "declare",
                    declarationKind: "const",
                    variableDataType: "ChatMessage",
                    variableSource: { kind: "literal", value: "" },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const diagnostics = await checkWebPagesWithTsc([pageNode], [pageNode, storeNode, typesNode]);
    const pageErrors = diagnostics["page-1"] || [];
    expect(pageErrors.some((d) => d.code === 2304 && d.message.includes("msg"))).toBe(true);
    expect(pageErrors.some((d) => d.code === 2322 && d.targetLabel?.includes("handleChatSubmit"))).toBe(true);
    expect(pageErrors.some((d) => d.targetLabel?.includes("Send Guard"))).toBe(false);
  });

  it("allows state_store reducers to define arbitrary payload fields independent of the state variable type", async () => {
    const storeNode = {
      nodeId: "store_payload_flex",
      type: "state_store",
      data: {
        fields: [
          {
            id: "f_items",
            name: "items",
            type: "string[]",
            isArray: true,
            reducerActions: ["remove_at", "add_label"],
            customReducerCode: `(prev, next) => {
  const list = Array.isArray(prev) ? prev : [];
  if (typeof next === "object" && next !== null && "action" in next) {
    if (next.action === "remove_at" && typeof next.payload?.index === "number") {
      return list.filter((_, idx) => idx !== next.payload?.index);
    }
    if (next.action === "add_label" && typeof next.payload?.label === "string") {
      return [...list, next.payload.label.trim()];
    }
  }
  return list;
}`,
          },
          {
            id: "f_count",
            name: "count",
            type: "number",
            reducerActions: ["parse"],
            reducerInputFields: [
              { name: "text", type: "string", required: true },
              { name: "radix", type: "number", required: false },
            ],
            customReducerCode: `(prev, next) => {
  if (typeof next === "object" && next !== null && "action" in next && next.action === "parse") {
    const text = next.payload?.text?.trim() ?? "";
    return text ? parseInt(text, next.payload?.radix ?? 10) || prev : prev;
  }
  return prev;
}`,
          },
        ],
      },
    };

    const diagnostics = await checkNodeReducersAndHooksWithTsc([storeNode]);
    expect(diagnostics["store_payload_flex"]).toBeUndefined();
  });

  it("checks state_mutation and hook_call steps against typed StateStore actions and catches TS2345 mismatches", async () => {
    const typesNode = {
      nodeId: "types-chat",
      type: "types",
      data: {
        types: [
          {
            name: "ChatMessage",
            fields: [
              { name: "id", type: "string", required: true },
              { name: "role", type: "string", required: true },
              { name: "content", type: "string", required: true },
            ],
          },
        ],
      },
    };
    const storeNode = {
      nodeId: "store-app",
      type: "state_store",
      data: {
        storeName: "useAppStore",
        fields: [
          { id: "f-msgs", name: "messages", type: "ChatMessage[]", isArray: true },
          { id: "f-sending", name: "isSending", type: "boolean" },
        ],
        actions: [
          {
            id: "act-user",
            name: "appendUserMessage",
            actionType: "append",
            targetFieldId: "f-msgs",
            targetFieldName: "messages",
            parameters: [
              { name: "payload", required: false, type: "string | { content?: string; id?: string; role?: string }" },
            ],
          },
          {
            id: "act-sending",
            name: "setIsSending",
            actionType: "set",
            targetFieldId: "f-sending",
            targetFieldName: "isSending",
          },
        ],
      },
    };
    const validPage = {
      nodeId: "page-valid",
      type: "webPage",
      data: {
        sections: [
          {
            id: "sec-main",
            name: "Main",
            localHooks: [{ id: "h1", name: "chatInput", valueType: "string", setterName: "setChatInput" }],
            actions: [
              {
                id: "act-submit",
                name: "handleChatSubmit",
                actionSteps: [
                  {
                    id: "s1",
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "messages",
                    stateActionName: "appendUserMessage",
                    stateValueSource: { kind: "state_var", stateKey: "chatInput" },
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    const invalidPage = {
      nodeId: "page-invalid",
      type: "webPage",
      data: {
        sections: [
          {
            id: "sec-main",
            name: "Main",
            actions: [
              {
                id: "act-bad",
                name: "handleBadSubmit",
                actionSteps: [
                  {
                    id: "s1",
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "messages",
                    stateActionName: "appendUserMessage",
                    stateValueSource: {
                      kind: "state_var",
                      storeName: "useAppStore",
                      stateKey: "isSending",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const diags = await checkWebPagesWithTsc(
      [validPage, invalidPage],
      [validPage, invalidPage, storeNode, typesNode],
    );
    expect(diags["page-valid"]).toBeUndefined();
    expect((diags["page-invalid"] || []).some((d) => d.code === 2345)).toBe(true);
  });
});
