import { describe, it, expect } from "vitest";
import { describeStoreFieldActions, resolveCanonicalStoreAction } from "../utils";
import {
  buildCustomTypeMap,
  getActionStepTypeMismatches,
  getDefaultInitialValueForType,
  getHookInitialValueError,
  getStudioTreeMismatches,
  getWebPageSectionTypeMismatches,
  getWebPageTypeMismatches,
  validateHookInitialValue,
} from "../sectionTypeValidation";
import type {
  BackendNode,
  CustomTypeItem,
  Endpoint,
  PageSection,
  StudioFrameNode,
} from "../types";

const accountCustomType: CustomTypeItem = {
  id: "type-account",
  name: "Account",
  kind: "interface",
  fields: [
    { id: "f1", name: "id", type: "string", required: true },
    { id: "f2", name: "balance", type: "number", required: true },
    { id: "f3", name: "nickname", type: "string", required: false },
  ],
};

const roleEnumType: CustomTypeItem = {
  id: "type-role",
  name: "Role",
  kind: "enum",
  enumValues: ["ADMIN", "USER"],
};

const statusAliasType: CustomTypeItem = {
  id: "type-status",
  name: "Status",
  kind: "type",
  typeAliasValue: '"open" | "closed"',
};

const typesNode: BackendNode = {
  id: "types-1",
  type: "types",
  position: { x: 0, y: 0 },
  fractionalIndex: "a0",
  data: {
    label: "Types",
    types: [accountCustomType, roleEnumType, statusAliasType],
  },
};

describe("Hook initial-value type validation", () => {
  const customTypeMap = buildCustomTypeMap([typesNode]);

  it("flags empty initial value when type does not allow undefined", () => {
    expect(validateHookInitialValue("", "Account[]", customTypeMap).error).toContain(
      "Initial value is required for type Account[]",
    );
    expect(validateHookInitialValue("   ", "number", customTypeMap).error).toContain(
      "Initial value is required for type number",
    );
    expect(validateHookInitialValue("", "string", customTypeMap).error).toContain(
      "Initial value is required for type string",
    );

    expect(validateHookInitialValue("", "string | undefined", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "undefined", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "any", customTypeMap).error).toBeNull();
    expect(validateHookInitialValue("", "unknown", customTypeMap).error).toBeNull();
  });

  it("flags null and undefined unless allowed by the type", () => {
    expect(validateHookInitialValue("null", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("undefined", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("null", "number", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("null", "string", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("undefined", "boolean", customTypeMap).error).not.toBeNull();

    expect(validateHookInitialValue("null", "Account | null", customTypeMap)).toEqual({
      formatted: "null",
      error: null,
    });
    expect(validateHookInitialValue("undefined", "Account[] | undefined", customTypeMap)).toEqual({
      formatted: "undefined",
      error: null,
    });
  });

  it("validates primitives, string literals, and union types accurately", () => {
    expect(validateHookInitialValue("42", "number")).toEqual({ formatted: "42", error: null });
    expect(validateHookInitialValue("abc", "number").error).not.toBeNull();
    expect(validateHookInitialValue("true", "boolean")).toEqual({ formatted: "true", error: null });
    expect(validateHookInitialValue("yes", "boolean").error).not.toBeNull();
    expect(validateHookInitialValue('""', "string")).toEqual({ formatted: '""', error: null });
    expect(validateHookInitialValue("hello", "string")).toEqual({ formatted: '"hello"', error: null });
    expect(validateHookInitialValue('"unterminated', "string").error).not.toBeNull();

    expect(validateHookInitialValue("42", "string | number")).toEqual({
      formatted: "42",
      error: null,
    });
    expect(validateHookInitialValue("open", "Status", customTypeMap)).toEqual({
      formatted: '"open"',
      error: null,
    });
    expect(validateHookInitialValue("pending", "Status", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("ADMIN", "Role", customTypeMap)).toEqual({
      formatted: '"ADMIN"',
      error: null,
    });
    expect(validateHookInitialValue("GUEST", "Role", customTypeMap).error).not.toBeNull();
  });

  it("validates array elements and custom interface fields", () => {
    expect(validateHookInitialValue("[]", "Account[]", customTypeMap)).toEqual({
      formatted: "[]",
      error: null,
    });
    expect(validateHookInitialValue("{}", "Account[]", customTypeMap).error).not.toBeNull();
    expect(validateHookInitialValue("[123]", "Account[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(validateHookInitialValue('["oops"]', "number[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(validateHookInitialValue("[123]", "string[]", customTypeMap).error).toContain(
      "Element at index 0",
    );
    expect(
      validateHookInitialValue('[{"id":"a1","balance":100}]', "Account[]", customTypeMap).error,
    ).toBeNull();
    expect(
      validateHookInitialValue('[{"id":"a1","balance":"bad"}]', "Account[]", customTypeMap).error,
    ).toContain("Element at index 0.balance");

    expect(validateHookInitialValue("{}", "Account", customTypeMap).error).toContain(
      'missing required field "id"',
    );
    expect(
      validateHookInitialValue('{"id":"a1","balance":0,"extra":1}', "Account", customTypeMap).error,
    ).toContain('unknown property "extra"');
    expect(
      validateHookInitialValue('{"id":"a1","balance":0}', "Account", customTypeMap).error,
    ).toBeNull();

    expect(
      validateHookInitialValue('{"a":1}', "Record<string, number>", customTypeMap).error,
    ).toBeNull();
    expect(
      validateHookInitialValue('{"a":"nope"}', "Record<string, number>", customTypeMap).error,
    ).toContain("Value.a");
  });

  it("uses valid object defaults for unknown custom types", () => {
    expect(getDefaultInitialValueForType("UnknownCustom", customTypeMap)).toBe("{}");
    expect(getDefaultInitialValueForType("Account", customTypeMap)).toBe(
      '{ "id": "", "balance": 0, "nickname": "" }',
    );
    expect(getDefaultInitialValueForType("Account[]", customTypeMap)).toBe("[]");
  });

  it("reports hook initial-value mismatches in section and page mismatch checks", () => {
    const section: PageSection = {
      id: "sec-1",
      name: "Accounts",
      actions: [],
      localHooks: [
        {
          id: "h-1",
          name: "test",
          hookType: "useState",
          valueType: "Account[]",
          initialValue: "",
        },
        {
          id: "h-2",
          name: "validCount",
          hookType: "useState",
          valueType: "number",
          initialValue: "0",
        },
      ],
    };

    const sectionMismatches = getWebPageSectionTypeMismatches(section, [typesNode]);
    expect(sectionMismatches).toHaveLength(1);
    expect(sectionMismatches[0]).toMatchObject({
      kind: "hook",
      itemId: "h-1",
      itemName: "test",
    });

    const pageMismatches = getWebPageTypeMismatches([section], [typesNode], [
      {
        id: "ph-1",
        name: "pageCount",
        hookType: "useState",
        valueType: "number",
        initialValue: "not-a-number",
      },
    ]);
    expect(pageMismatches).toHaveLength(2);
    expect(pageMismatches[0]).toMatchObject({
      kind: "hook",
      itemId: "ph-1",
      sectionName: "Page Hooks",
    });

    expect(
      getHookInitialValueError(
        { hookType: "useRef", valueType: "number", initialValue: "null" },
        customTypeMap,
      ),
    ).toBeNull();
    expect(
      getHookInitialValueError(
        { hookType: "useReducer", valueType: "number", initialValue: "bad" },
        customTypeMap,
      ),
    ).not.toBeNull();
  });
});

describe("Frontend actionSteps contract and prev_response validation", () => {
  const endpoints: Array<Endpoint & { nodeId?: string }> = [
    {
      id: "ep-create-order",
      nodeId: "svc-orders",
      name: "/orders/:orgId",
      type: "POST",
      pathParams: [{ id: "pp-1", name: "orgId", type: "string", required: true }],
      queryParams: [{ id: "qp-1", name: "dryRun", type: "boolean", required: false }],
      requestBody: {
        id: "rb-1",
        fields: [
          { id: "bf-1", name: "title", type: "string", required: true },
          { id: "bf-2", name: "amount", type: "number", required: true },
        ],
      },
      responseBody: {
        id: "resb-1",
        fields: [
          { id: "rf-1", name: "orderId", type: "string", required: true },
          { id: "rf-2", name: "uploadUrl", type: "string", required: true },
        ],
      },
    },
  ];

  const serviceNode: BackendNode = {
    id: "svc-orders",
    type: "service",
    position: { x: 0, y: 0 },
    fractionalIndex: "a0",
    data: {
      label: "Orders Service",
      endpoints,
    },
  };

  const transformerNode: BackendNode = {
    id: "tr-normalize",
    type: "transformer",
    position: { x: 0, y: 0 },
    fractionalIndex: "a1",
    data: {
      label: "NormalizeOrder",
      functionName: "normalizeOrder",
      returnSchema: [{ id: "r1", name: "normalizedId", type: "string", required: true }],
    },
  };

  it("validates valid requestBindings and prev_response mappings with zero mismatches", () => {
    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "astep-api",
          order: 1,
          type: "api_call",
          serviceNodeId: "svc-orders",
          endpointId: "ep-create-order",
          requestBindings: [
            {
              id: "b1",
              slot: "path_param",
              targetField: "orgId",
              source: { kind: "route_param", paramName: "orgId" },
            },
            {
              id: "b2",
              slot: "query_param",
              targetField: "dryRun",
              source: { kind: "literal", value: "false" },
            },
            {
              id: "b3",
              slot: "body",
              targetField: "title",
              source: { kind: "state_var", sourceType: "local", stateKey: "title" },
            },
          ],
        },
        {
          id: "astep-put",
          order: 2,
          type: "storage_put",
          presignedUrlSource: { stepId: "astep-api", fieldPath: "uploadUrl" },
        },
        {
          id: "astep-tr",
          order: 3,
          type: "transform",
          transformerNodeId: "tr-normalize",
          transformBindings: [
            {
              argName: "id",
              source: { kind: "prev_response", stepId: "astep-api", fieldPath: "orderId" },
            },
          ],
        },
        {
          id: "astep-var",
          order: 4,
          type: "variable",
          outputVariable: "finalId",
          variableSource: {
            kind: "prev_response",
            stepId: "astep-tr",
            fieldPath: "normalizedId",
          },
        },
      ],
      [serviceNode, transformerNode],
      { sectionId: "sec-1", sectionName: "Orders", actionName: "submitOrder", endpoints },
    );

    expect(mismatches).toEqual([]);
  });

  it("flags nonexistent requestBindings fields, missing path params, and nonexistent prev_response step/fields", () => {
    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "astep-api",
          order: 1,
          type: "api_call",
          serviceNodeId: "svc-orders",
          endpointId: "ep-create-order",
          requestBindings: [
            {
              id: "b-bad-query",
              slot: "query_param",
              targetField: "nonexistentQuery",
              source: { kind: "literal", value: "1" },
            },
            {
              id: "b-bad-body",
              slot: "body",
              targetField: "ghostBodyField",
              source: { kind: "literal", value: "abc" },
            },
          ],
        },
        {
          id: "astep-var-bad-field",
          order: 2,
          type: "variable",
          outputVariable: "badVar",
          variableSource: {
            kind: "prev_response",
            stepId: "astep-api",
            fieldPath: "doesNotExist",
          },
        },
        {
          id: "astep-loop",
          order: 3,
          type: "loop",
          loopKind: "for_each",
          loopSource: {
            kind: "prev_response",
            stepId: "missing-step-id",
            fieldPath: "items",
          },
          loopSteps: [
            {
              id: "astep-nested",
              order: 1,
              type: "early_return",
              returnValueSource: {
                kind: "prev_response",
                stepId: "astep-api",
                fieldPath: "missingNestedField",
              },
            },
          ],
        },
      ],
      [serviceNode],
      { sectionId: "sec-1", sectionName: "Orders", actionName: "submitOrder", endpoints },
    );

    const messages = mismatches.map((m) => m.message);
    expect(messages.some((m) => m.includes('missing required path param "orgId"'))).toBe(true);
    expect(messages.some((m) => m.includes('query param "nonexistentQuery"'))).toBe(true);
    expect(messages.some((m) => m.includes('request body field "ghostBodyField"'))).toBe(true);
    expect(messages.some((m) => m.includes('field "doesNotExist"'))).toBe(true);
    expect(messages.some((m) => m.includes('missing prior step "missing-step-id"'))).toBe(true);
    expect(messages.some((m) => m.includes('field "missingNestedField"'))).toBe(true);
  });

  it("validates prev_response against active return_response bindings and checks transformBindings against transformer inputSchema", () => {
    const chatEp: Endpoint = {
      id: "ep-agent-chat",
      name: "/api/agent/chat",
      type: "POST",
      responseBody: {
        id: "rb-agent-chat",
        fields: [
          { id: "rf-1", name: "reply", type: "string", required: true },
          { id: "rf-2", name: "calculatorDisplay", type: "string", required: true },
        ],
      },
      pipelineSteps: [
        { id: "invoke_agent", name: "Invoke Agent", type: "langgraph_invoke", enabled: true },
        {
          id: "return_200",
          name: "Return Response",
          type: "return_response",
          enabled: true,
          inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "invoke_agent" } }],
        },
      ],
    };

    const serviceNode: BackendNode = {
      id: "svc-calc",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Calculator API", endpoints: [chatEp] },
    };

    const transNode: BackendNode = {
      id: "trans-num",
      type: "transformer",
      position: { x: 100, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "computeTotal",
        functionName: "computeTotal",
        inputSchema: [
          { id: "ip-1", name: "amount", type: "number", required: true },
          { id: "ip-2", name: "label", type: "string", required: true },
        ],
      },
    };

    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "astep-chat",
          order: 1,
          type: "api_call",
          serviceNodeId: "svc-calc",
          endpointId: "ep-agent-chat",
        },
        {
          id: "astep-set-display",
          order: 2,
          type: "state_mutation",
          stateKey: "display",
          stateValueSource: {
            kind: "prev_response",
            stepId: "astep-chat",
            fieldPath: "calculatorDisplay",
          },
        },
        {
          id: "astep-trans",
          order: 3,
          type: "transform",
          transformerNodeId: "trans-num",
          transformerName: "computeTotal",
          transformBindings: [
            {
              argName: "amount",
              source: {
                kind: "event_target",
                targetRef: "currentTarget",
                propPath: "textContent",
              },
            },
          ],
        },
      ],
      [serviceNode, transNode],
      { sectionId: "sec-1", sectionName: "Main", actionName: "handleSubmit", endpoints: [chatEp] },
    );

    const messages = mismatches.map((m) => m.message);
    expect(messages.some((m) => m.includes('field "calculatorDisplay"') && m.includes("available: body"))).toBe(true);
    expect(messages.some((m) => m.includes('missing required arg "label"'))).toBe(true);
    expect(messages.some((m) => m.includes('transform arg "amount" expects number, got string from event_target'))).toBe(true);
  });
});

describe("Studio tree StateStore residue & missing field validation", () => {
  it("flags Studio repeat, visibilityRule, and bindings referencing deleted or missing StateStore fields without false positives on valid or local bindings", () => {
    const storeNode: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "fld-disp", name: "display", type: "string", defaultValue: "0" },
          { id: "fld-act", name: "activeButton", type: "string", defaultValue: "" },
        ],
      },
    };

    const section: PageSection = {
      id: "sec-main",
      name: "Main",
      renderMode: "client",
      stateObjects: [
        {
          id: "st-disp",
          name: "display",
          type: "string",
          storeId: "store-app",
          storeName: "useAppStore",
          fieldId: "fld-disp",
        },
      ],
      localHooks: [
        {
          id: "hook-chat",
          name: "chatInput",
          hookType: "useState",
          valueType: "string",
          initialValue: '""',
        },
      ],
      actions: [],
      componentBindings: [],
    };

    const studioRoot: StudioFrameNode = {
      id: "root-page",
      nodeType: "frame",
      name: "/",
      layout: { position: "relative", widthMode: "fill", heightMode: "fill" },
      frameLayout: { display: "stack-v", gap: 16 },
      children: [
        {
          id: "sec-frame-sec-main",
          nodeType: "frame",
          name: "Main",
          sectionId: "sec-main",
          layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
          frameLayout: { display: "stack-v", gap: 12 },
          children: [
            {
              id: "calc-display-text",
              nodeType: "component",
              name: "Display Value",
              componentType: "text",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              bindings: {
                text: {
                  kind: "state",
                  sourceType: "store",
                  stateName: "display",
                  storeName: "useAppStore",
                },
              },
            },
            {
              id: "chat-prompt-input",
              nodeType: "component",
              name: "Chat Input",
              componentType: "input",
              valueStateName: "chatInput",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
            },
            {
              id: "ai-chat-scroller",
              nodeType: "component",
              name: "Message Scroller",
              componentType: "message-scroller",
              layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
              slots: {
                content: {
                  id: "ai-chat-scroller-slot-content",
                  nodeType: "frame",
                  name: "Messages",
                  layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                  frameLayout: { display: "stack-v", gap: 8 },
                  children: [
                    {
                      id: "chat-messages-list",
                      nodeType: "frame",
                      name: "Messages List",
                      layout: { position: "relative", widthMode: "fill", heightMode: "hug" },
                      frameLayout: { display: "stack-v", gap: 8 },
                      repeat: {
                        enabled: true,
                        arrayStateName: "messages",
                        itemAlias: "msg",
                        storeName: "useAppStore",
                      },
                      children: [],
                    },
                  ],
                },
              },
            },
            {
              id: "stale-badge",
              nodeType: "component",
              name: "Stale Badge",
              componentType: "badge",
              layout: { position: "relative", widthMode: "hug", heightMode: "hug" },
              visibilityRule: {
                mode: "state_truthy",
                stateName: "isTyping",
                storeName: "useAppStore",
              },
            },
          ],
        },
      ],
    };

    const mismatches = getStudioTreeMismatches(studioRoot, [section], [storeNode]);
    expect(mismatches).toHaveLength(2);
    expect(mismatches[0]).toMatchObject({
      sectionId: "sec-main",
      sectionName: "Main",
      studioNodeId: "chat-messages-list",
      itemId: "chat-messages-list",
    });
    expect(mismatches[0]!.message).toContain('missing field "messages" on StateStore "useAppStore"');
    expect(mismatches[1]).toMatchObject({
      studioNodeId: "stale-badge",
      itemId: "stale-badge",
    });
    expect(mismatches[1]!.message).toContain('missing field "isTyping" on StateStore "useAppStore"');

    const pageMismatches = getWebPageTypeMismatches([section], [storeNode], undefined, {
      studioRoot,
    });
    expect(pageMismatches).toHaveLength(2);
  });
});

describe("hook_call setter empty literal validation", () => {
  const makeLocalHooks = (valueType: string) => [
    {
      id: "hook-1",
      name: "chatInput",
      hookType: "useState" as const,
      valueType,
      setterName: "setChatInput",
      initialValue: '""',
    },
  ];

  const makeHookCallStep = (value: string) => [
    {
      id: "step-1",
      order: 1,
      type: "hook_call",
      hookNodeId: "local:section:sec-main",
      hookId: "hook-1",
      hookName: "chatInput",
      hookCallMode: "setter",
      hookSetterName: "setChatInput",
      hookValueSource: { kind: "literal" as const, value },
    },
  ];

  it("allows empty literal string when resetting string, union-with-string, or untyped useState hooks", () => {
    for (const valueType of ["string", "string | null", "string | undefined", "any", ""]) {
      const mismatches = getActionStepTypeMismatches(
        makeHookCallStep(""),
        [],
        {
          sectionId: "sec-main",
          sectionName: "Main",
          actionName: "handleChatSubmit",
          localHooks: makeLocalHooks(valueType),
        },
      );
      expect(mismatches).toEqual([]);
    }
  });

  it("still flags empty literal value for non-string useState types like number, boolean, and arrays", () => {
    for (const valueType of ["number", "boolean", "string[]"]) {
      const mismatches = getActionStepTypeMismatches(
        makeHookCallStep(""),
        [],
        {
          sectionId: "sec-main",
          sectionName: "Main",
          actionName: "handleChatSubmit",
          localHooks: makeLocalHooks(valueType),
        },
      );
      expect(mismatches).toHaveLength(1);
      expect(mismatches[0]!.message).toContain(
        `has an empty literal value (expected ${valueType})`,
      );
    }
  });
});

describe("state_mutation reducer action & value mapping validation", () => {
  const storeNode: BackendNode = {
    id: "store-app",
    type: "state_store",
    fractionalIndex: "a0",
    position: { x: 0, y: 0 },
    data: {
      label: "useAppStore",
      storeName: "useAppStore",
      fields: [
        {
          id: "f-sending",
          name: "isSending",
          type: "boolean",
          reducer: "isSending_reducer",
          actions: ["set", "toggle", "reset"],
          reducerInputFields: [{ name: "value", type: "boolean", required: true }],
        },
        {
          id: "f-messages",
          name: "messages",
          type: "ChatMessage[][]",
          isArray: true,
          reducer: "messages_reducer",
          actions: ["append", "set", "reset"],
        },
        {
          id: "f-flat-messages",
          name: "flatMessages",
          type: "ChatMessage[]",
          isArray: true,
          reducer: "flatMessages_reducer",
          customReducerCode: `(prev, next) => { if (next?.action === "push_msg") return [...prev, next.payload]; return prev; }`,
        },
      ],
    },
  };

  it("flags missing/unsupported reducer action and incompatible reducerInputFields mappings without forcing state variable type when reducerInputFields is omitted", () => {
    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-var",
          order: 1,
          type: "variable",
          outputVariable: "userMsg",
          variableType: "ChatMessage",
          variableSource: { kind: "literal", value: "{}" },
        },
        {
          id: "step-bool-bad",
          order: 2,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "isSending",
          stateActionName: "unknown_action",
          stateValueSource: { kind: "literal", value: "not-a-bool" },
        },
        {
          id: "step-msg-reducer-ok",
          order: 3,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "append",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "userMsg" },
        },
        {
          id: "step-custom-bad",
          order: 4,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "flatMessages",
          stateActionName: "set",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "userMsg" },
        },
      ],
      [storeNode],
      { actionName: "handleSend" },
    );

    expect(mismatches.some((m) => m.stepId === "step-bool-bad" && m.message.includes('unsupported action "unknown_action"'))).toBe(true);
    expect(mismatches.some((m) => m.stepId === "step-bool-bad" && m.message.includes("expects boolean"))).toBe(true);
    expect(mismatches.some((m) => m.stepId === "step-msg-reducer-ok")).toBe(false);
    expect(mismatches.some((m) => m.stepId === "step-custom-bad" && m.message.includes('unsupported action "set"'))).toBe(true);
  });

  it("passes valid reducer action and compatible variable/valueless mappings", () => {
    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-var",
          order: 1,
          type: "variable",
          outputVariable: "userMsg",
          variableType: "ChatMessage",
          variableSource: { kind: "literal", value: "{}" },
        },
        {
          id: "step-bool-ok",
          order: 2,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "isSending",
          stateActionName: "toggle",
        },
        {
          id: "step-custom-ok",
          order: 3,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "flatMessages",
          stateActionName: "push_msg",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "userMsg" },
        },
      ],
      [storeNode],
      { actionName: "handleSend" },
    );

    expect(mismatches).toEqual([]);
  });

  it("validates statePayloadBindings against reducerInputFields instead of rejecting scalar inputs on array store fields", () => {
    const storeWithPayloadFields: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          {
            id: "f-messages",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            reducerActions: ["appendUserMessage", "appendAssistantMessage", "reset"],
            reducerInputFields: [{ name: "content", type: "string", required: true }],
          },
        ],
        actions: [],
      },
    };

    const validMismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-append",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          statePayloadBindings: [
            {
              argName: "content",
              source: { kind: "state_var", sourceType: "local", stateKey: "chatInput" },
            },
          ],
        },
      ],
      [storeWithPayloadFields],
      {
        actionName: "handleChatSubmit",
        localHooks: [{ name: "chatInput", hookType: "useState", valueType: "string" }],
      },
    );
    expect(validMismatches).toEqual([]);

    const missingReqMismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-append",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          statePayloadBindings: [
            {
              argName: "other",
              source: { kind: "literal", value: "hi" },
            },
          ],
        },
      ],
      [storeWithPayloadFields],
      { actionName: "handleChatSubmit" },
    );
    expect(
      missingReqMismatches.some((m) =>
        m.message.includes('missing required payload field "content"'),
      ),
    ).toBe(true);
  });

  it("does not compare reducer mutation payload against the store variable type when reducerInputFields is omitted", () => {
    const storeWithoutPayloadSchema: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          {
            id: "f-messages",
            name: "messages",
            type: "ChatMessage[]",
            isArray: true,
            reducer: "messages_reducer",
            actions: ["append", "set", "reset"],
          },
        ],
        actions: [{ id: "act-append-user", name: "appendUserMessage", actionType: "append", targetFieldId: "f-messages", targetFieldName: "messages" }],
      },
    };

    const mismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-append-user",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "chatInput" },
        },
      ],
      [storeWithoutPayloadSchema],
      {
        actionName: "handleChatSubmit",
        localHooks: [{ name: "chatInput", hookType: "useState", valueType: "string" }],
      },
    );
    expect(mismatches).toEqual([]);
  });

  it("validates state_mutation state_var against explicit StateStore action parameters", () => {
    const storeWithTypedAction: BackendNode = {
      id: "store-app",
      type: "state_store",
      fractionalIndex: "a0",
      position: { x: 0, y: 0 },
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "f-messages", name: "messages", type: "ChatMessage[]", isArray: true },
          { id: "f-count", name: "count", type: "number" },
        ],
        actions: [
          {
            id: "act-append-user",
            name: "appendUserMessage",
            actionType: "append",
            targetFieldId: "f-messages",
            targetFieldName: "messages",
            parameters: [
              {
                id: "p1",
                name: "payload",
                type: "string | { content?: string; id?: string; role?: string }",
                required: false,
              },
            ],
          },
        ],
      },
    };

    const validMismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-ok",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          stateValueSource: { kind: "state_var", sourceType: "local", stateKey: "chatInput" },
        },
      ],
      [storeWithTypedAction],
      {
        actionName: "handleChatSubmit",
        localHooks: [{ name: "chatInput", hookType: "useState", valueType: "string" }],
      },
    );
    expect(validMismatches).toEqual([]);

    const badMismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-bad",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateStoreNodeId: "store-app",
          stateKey: "messages",
          stateActionName: "appendUserMessage",
          stateValueSource: { kind: "state_var", sourceType: "store", storeNodeId: "store-app", stateKey: "count" },
        },
      ],
      [storeWithTypedAction],
      { actionName: "handleChatSubmit" },
    );
    expect(badMismatches).toHaveLength(1);
    expect(badMismatches[0]!.message).toContain("incompatible target type");
  });

  it("describes store field actions from customReducerCode comments and store.actions, and resolves message aliases", () => {
    const field = {
      id: "f-messages",
      name: "messages",
      type: "ChatMessage[]",
      isArray: true,
      reducer: "messages_reducer",
      customReducerCode: `// Appends a user message with string content\nif (action === "addUserMessage" || action === "appendUserMessage") { return [...prev, next.payload]; }`,
      reducerInputFields: [{ name: "content", type: "string", required: true }],
    };
    const storeActions = [
      {
        id: "sa-1",
        name: "clearChat",
        targetFieldId: "f-messages",
        targetFieldName: "messages",
        actionType: "reset",
        description: "Clears all messages from store",
      },
    ];

    expect(resolveCanonicalStoreAction("appendUserMessage", field, storeActions)).toBe(
      "appendUserMessage",
    );
    expect(
      resolveCanonicalStoreAction(
        "appendUserMessage",
        { ...field, customReducerCode: `if (action === "addUserMessage") { return [...prev, next.payload]; }` },
        storeActions,
      ),
    ).toBe("addUserMessage");

    const described = describeStoreFieldActions(field, storeActions);
    const addMsg = described.find((d) => d.action === "addUserMessage");
    const clearChat = described.find((d) => d.action === "clearChat");
    expect(addMsg?.description).toContain("Appends a user message with string content");
    expect(addMsg?.inputFields).toEqual([{ name: "content", type: "string", required: true }]);
    expect(clearChat?.description).toBe("Clears all messages from store");

    const missingStoreMismatches = getActionStepTypeMismatches(
      [
        {
          id: "step-no-store",
          order: 1,
          type: "state_mutation",
          stateTargetKind: "store",
          stateKey: "messages",
        },
      ],
      [],
      { actionName: "handleChatSubmit" },
    );
    expect(
      missingStoreMismatches.some((m) =>
        m.message.includes("is missing a target StateStoreNode"),
      ),
    ).toBe(true);
  });
});
