import { describe, it, expect } from "vitest";
import { generateEventComponent, hasTransformerActionSteps } from "../webClients/nextjs/v16/eventGenerators";
import { compileWebPageNode } from "../compileWebPageNode";
import { compileTransformerHelpers } from "../compileTransformerHelpers";
import { compileMonorepo } from "../compileMonorepo";
import type { UIEventItem } from "@workspace/canvas";
import type { BackendNode, CompiledFile } from "@workspace/canvas/types";

describe("WebPageNode Action Transformer Step Compilation", () => {
  it("compiles a standalone transformer step to an executable button handler with @workspace/transformers import", () => {
    const eventItem: UIEventItem = {
      id: "act-transform",
      name: "Generate Slug",
      event: "click",
      actionSteps: [
        {
          id: "step-trans-1",
          order: 1,
          type: "transform",
          name: "slugifyResult",
          outputVariable: "slugifyResult",
          transformerName: "slugify",
          functionRef: {
            name: "slugify",
            importPath: "@workspace/transformers",
          },
          transformBindings: [
            {
              argName: "title",
              source: {
                kind: "literal",
                value: "My First Post",
              },
            },
          ],
        },
      ],
      storeActionBinding: {
        storeName: "PostStore",
        actionType: "set",
        targetFieldName: "slug",
        updateSource: "response_property",
        valuePath: "slug",
      },
    };

    const code = generateEventComponent(
      "Generate Slug",
      "click",
      "#",
      "POST",
      "GenerateSlugAction",
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    expect(code).toContain('import { slugify } from "@workspace/transformers";');
    expect(code).toContain('import { usePostStore } from "@/lib/stores";');
    expect(code).toContain('const slugifyResult = await slugify({ title: "My First Post" });');
    expect(code).toContain("usePostStore.getState().setSlug(extracted);");
  });

  it("compiles transformer step chained to dynamic navigation with [id] parameter mapping", () => {
    const eventItem: UIEventItem = {
      id: "act-create-and-nav",
      name: "Create Chat",
      event: "click",
      actionSteps: [
        {
          id: "step-trans-1",
          order: 1,
          type: "transform",
          name: "generateChatIdResult",
          outputVariable: "generateChatIdResult",
          transformerName: "generateChatId",
          functionRef: {
            name: "generateChatId",
            importPath: "@workspace/transformers",
          },
        },
        {
          id: "step-nav-2",
          order: 2,
          type: "navigation",
          targetRoute: "/chat/[id]",
          navCondition: "direct",
          pathParamBindings: [
            {
              paramName: "id",
              source: {
                kind: "prev_response",
                stepId: "step-trans-1",
                fieldPath: "id",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "Create Chat",
      "click",
      "#",
      "POST",
      "CreateChatAction",
      "/chat/[id]",
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    // Should NOT be a pure <Link> but an interactive button handler
    expect(code).toContain('import { useRouter } from "next/navigation";');
    expect(code).toContain('import { generateChatId } from "@workspace/transformers";');
    expect(code).toContain("const router = useRouter();");
    expect(code).toContain("const generateChatIdResult = await generateChatId();");
    expect(code).toContain('router.push(`/chat/${String(generateChatIdResult?.id ?? "")}`);');
  });

  it("compiles pre-trigger and post-trigger transformer steps around an API endpoint call", () => {
    const eventItem: UIEventItem = {
      id: "act-api-pipeline",
      name: "Submit Order",
      event: "click",
      actionSteps: [
        {
          id: "step-pre-1",
          order: 1,
          type: "transform",
          name: "prepOrderResult",
          outputVariable: "prepOrderResult",
          transformerName: "prepareOrder",
          functionRef: {
            name: "prepareOrder",
            importPath: "@workspace/transformers",
          },
          transformBindings: [
            {
              argName: "currency",
              source: { kind: "literal", value: "USD" },
            },
          ],
        },
        {
          id: "step-api-2",
          order: 2,
          type: "api_call",
        },
        {
          id: "step-post-3",
          order: 3,
          type: "transform",
          name: "formatOrderResult",
          outputVariable: "formatOrderResult",
          transformerName: "formatOrderConfirmation",
          functionRef: {
            name: "formatOrderConfirmation",
            importPath: "@workspace/transformers",
          },
          transformBindings: [
            {
              argName: "orderId",
              source: {
                kind: "prev_response",
                stepId: "step-api-2",
                fieldPath: "id",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "Submit Order",
      "click",
      "http://localhost:8080/api/orders",
      "POST",
      "SubmitOrderAction",
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    expect(code).toContain(
      'import { formatOrderConfirmation, prepareOrder } from "@workspace/transformers";',
    );

    // Verify ordering: prepareOrder executes BEFORE executeApiAction, formatOrderConfirmation executes AFTER
    const prepIndex = code.indexOf("await prepareOrder(");
    const triggerIndex = code.indexOf("await executeApiAction");
    const postIndex = code.indexOf("await formatOrderConfirmation(");

    expect(prepIndex).toBeGreaterThan(-1);
    expect(triggerIndex).toBeGreaterThan(-1);
    expect(postIndex).toBeGreaterThan(-1);

    expect(prepIndex).toBeLessThan(triggerIndex);
    expect(triggerIndex).toBeLessThan(postIndex);

    // Post-trigger transformer references resData.id
    expect(code).toContain("orderId: resData?.id");
  });

  it("compiles transformer step in interactive form with user input bindings", () => {
    const eventItem: UIEventItem = {
      id: "act-form-transform",
      name: "Transform Search",
      event: "submit",
      actionSteps: [
        {
          id: "step-trans-search",
          order: 1,
          type: "transform",
          name: "cleanedSearchResult",
          outputVariable: "cleanedSearchResult",
          transformerName: "cleanSearchQuery",
          functionRef: {
            name: "cleanSearchQuery",
            importPath: "@workspace/transformers",
          },
          transformBindings: [
            {
              argName: "rawQuery",
              source: {
                kind: "user_input",
                fieldName: "query",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "Transform Search",
      "submit",
      "http://localhost:8080/api/search",
      "POST",
      "TransformSearchAction",
      undefined,
      undefined,
      true,
      undefined,
      undefined,
      {
        fields: [{ name: "query", type: "string", required: true }],
      },
      eventItem,
    );

    expect(code).toContain('import { cleanSearchQuery } from "@workspace/transformers";');
    expect(code).toContain('rawQuery: bodyFields?.["query"]');
    expect(code).toContain("const cleanedSearchResult = await cleanSearchQuery({");
  });

  it("detects transformer action steps via hasTransformerActionSteps", () => {
    const withTransform: UIEventItem = {
      id: "act-1",
      name: "Transform",
      event: "click",
      actionSteps: [
        {
          id: "step-1",
          order: 1,
          type: "transform",
          transformerName: "generateChatId",
        },
      ],
    };
    const withoutTransform: UIEventItem = {
      id: "act-2",
      name: "Nav",
      event: "click",
      actionSteps: [
        {
          id: "step-1",
          order: 1,
          type: "navigation",
          targetRoute: "/dashboard",
        },
      ],
    };

    expect(hasTransformerActionSteps(withTransform)).toBe(true);
    expect(hasTransformerActionSteps(withoutTransform)).toBe(false);
    expect(hasTransformerActionSteps(undefined)).toBe(false);
  });

  it("automatically adds @workspace/transformers to package.json, tsconfig.json, and next.config.ts when web page has transformer action steps", () => {
    const pageNode: BackendNode = {
      id: "node-page-new",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/new",
        appSlug: "web",
        sections: [
          {
            id: "sec-main",
            name: "Main Section",
            actions: [
              {
                id: "act-send-message",
                name: "Send Message",
                event: "click",
                actionSteps: [
                  {
                    id: "step-trans-1",
                    order: 1,
                    type: "transform",
                    transformerName: "generateChatId",
                    functionRef: {
                      name: "generateChatId",
                      importPath: "@workspace/transformers",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNode(pageNode);

    // 1. SendMessageAction.tsx must import generateChatId
    const actionFile = result.files.find((f: CompiledFile) =>
      f.filename.toLowerCase().endsWith("sendmessageaction.tsx"),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile?.content).toContain('import { generateChatId } from "@workspace/transformers";');

    // 2. package.json must include "@workspace/transformers": "workspace:*"
    const pkgFile = result.files.find((f: CompiledFile) => f.filename === "package.json");
    expect(pkgFile).toBeDefined();
    const pkgJson = JSON.parse(pkgFile!.content);
    expect(pkgJson.dependencies["@workspace/transformers"]).toBe("workspace:*");

    // 3. tsconfig.json must map @workspace/transformers
    const tsconfigFile = result.files.find((f: CompiledFile) => f.filename === "tsconfig.json");
    expect(tsconfigFile).toBeDefined();
    const tsconfigJson = JSON.parse(tsconfigFile!.content);
    expect(tsconfigJson.compilerOptions.paths["@workspace/transformers"]).toEqual([
      "../../packages/transformers/src/index.ts",
    ]);
    expect(tsconfigJson.compilerOptions.paths["@workspace/transformers/*"]).toEqual([
      "../../packages/transformers/src/*",
    ]);

    // 4. next.config must transpile @workspace/transformers
    const nextConfigFile = result.files.find((f: CompiledFile) => f.filename.startsWith("next.config"));
    expect(nextConfigFile).toBeDefined();
    expect(nextConfigFile?.content).toContain('"@workspace/transformers"');
  });

  it("does NOT add @workspace/transformers when web page has only local transformer action steps and compiles helper locally", () => {
    const localTransNode: BackendNode = {
      id: "node-trans-local",
      type: "transformer",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "formatLocalText",
        functionName: "formatLocalText",
        scope: "local",
        appSlug: "web",
        inputSchema: [{ id: "p-in-1", name: "text", type: "string", required: true }],
        returnSchema: [{ id: "p-out-1", name: "formatted", type: "string", required: true }],
        code: "return { formatted: text.trim() };",
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-local-trans",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/local-demo",
        appSlug: "web",
        sections: [
          {
            id: "sec-local",
            name: "Local Section",
            actions: [
              {
                id: "act-local-transform",
                name: "Format Text",
                event: "click",
                actionSteps: [
                  {
                    id: "step-trans-local",
                    order: 1,
                    type: "transform",
                    transformerNodeId: "node-trans-local",
                    transformerName: "formatLocalText",
                    functionRef: {
                      name: "formatLocalText",
                      isGlobal: false,
                      importPath: "../transformers/formatLocalText",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNode(pageNode, [], [], [pageNode, localTransNode], []);

    // 1. package.json must NOT include @workspace/transformers
    const pkgFile = result.files.find((f: CompiledFile) => f.filename === "package.json");
    expect(pkgFile).toBeDefined();
    const pkgJson = JSON.parse(pkgFile!.content);
    expect(pkgJson.dependencies?.["@workspace/transformers"]).toBeUndefined();

    // 2. tsconfig.json must NOT map @workspace/transformers
    const tsconfigFile = result.files.find((f: CompiledFile) => f.filename === "tsconfig.json");
    expect(tsconfigFile).toBeDefined();
    const tsconfigJson = JSON.parse(tsconfigFile!.content);
    expect(tsconfigJson.compilerOptions?.paths?.["@workspace/transformers"]).toBeUndefined();

    // 3. next.config must NOT transpile @workspace/transformers
    const nextConfigFile = result.files.find((f: CompiledFile) => f.filename.startsWith("next.config"));
    expect(nextConfigFile).toBeDefined();
    expect(nextConfigFile?.content).not.toContain('"@workspace/transformers"');

    // 4. compileTransformerHelpers should compile helper to apps/web/src/transformers/ and NOT generate packages/transformers
    const transHelpersResult = compileTransformerHelpers([pageNode, localTransNode], []);
    expect(transHelpersResult.globalPackageName).toBeUndefined();
    expect(transHelpersResult.files.some((f) => f.filename.startsWith("packages/transformers"))).toBe(false);
    const localFile = transHelpersResult.files.find((f) => f.filename.includes("apps/web/src/transformers/formatLocalText.ts"));
    expect(localFile).toBeDefined();
  });

  it("compileTransformerHelpers collects transformer action steps from WebPage nodes when no standalone transformer node exists", () => {
    const pageNode: BackendNode = {
      id: "node-page-new",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/new",
        appSlug: "web",
        sections: [
          {
            id: "sec-main",
            name: "Main Section",
            actions: [
              {
                id: "act-send-message",
                name: "SendMessage",
                event: "click",
                actionSteps: [
                  {
                    id: "step-trans-1",
                    order: 1,
                    type: "transform",
                    transformerName: "generateChatId",
                    functionRef: {
                      name: "generateChatId",
                      importPath: "@workspace/transformers",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileTransformerHelpers([pageNode]);
    expect(result.files.length).toBeGreaterThan(0);

    const helperFile = result.files.find((f) => f.filename.includes("generateChatId.ts"));
    expect(helperFile).toBeDefined();

    const barrelFile = result.files.find((f) => f.filename.endsWith("src/index.ts"));
    expect(barrelFile?.content).toContain('export * from "./generateChatId";');

    const pkgFile = result.files.find((f) => f.filename.endsWith("packages/transformers/package.json"));
    expect(pkgFile).toBeDefined();
  });

  it("compiles interactive form action with API trigger, post transformer generateChatId, and navigation resolving to generateChatIdResult", () => {
    const eventItem: UIEventItem = {
      id: "act-send-message",
      name: "send message",
      event: "click",
      actionSteps: [
        {
          id: "step-trans-1",
          order: 2,
          type: "transform",
          name: "generateChatIdResult",
          outputVariable: "generateChatIdResult",
          transformerName: "generateChatId",
          functionRef: {
            name: "generateChatId",
            importPath: "@workspace/transformers",
          },
        },
        {
          id: "step-nav-2",
          order: 3,
          type: "navigation",
          targetRoute: "/chat/:id",
          navCondition: "direct",
          pathParamBindings: [
            {
              paramName: "id",
              source: {
                kind: "prev_response",
                stepId: "",
                fieldPath: "id",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "send message",
      "click",
      "http://localhost:8080/send-message/:id",
      "POST",
      "SendMessageAction",
      "/chat/:id",
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    expect(code).toContain("const generateChatIdResult = await generateChatId();");
    expect(code).toContain('router.push(`/chat/${String(generateChatIdResult?.id ?? "")}`);');
    expect(code).not.toContain("router.push(`/chat/${String(resData?.id ?? \"\")}`);");
    expect(code).toContain("const resData =");
  });

  it("compiles navigation with navMethod 'history_push' for new chat in-place URL update", () => {
    const eventItem: UIEventItem = {
      id: "act-send-first-msg",
      name: "send first message",
      event: "click",
      actionSteps: [
        {
          id: "step-nav-chat",
          order: 1,
          type: "navigation",
          targetRoute: "/chat/:conversationId",
          navMethod: "history_push",
          navCondition: "on_success",
          pathParamBindings: [
            {
              paramName: "conversationId",
              source: {
                kind: "prev_response",
                stepId: "",
                fieldPath: "conversationId",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "send first message",
      "click",
      "http://localhost:8080/api/chat",
      "POST",
      "SendFirstMessageAction",
      "/chat/:conversationId",
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    expect(code).toContain('window.history.pushState({}, "", `/chat/${String(resData?.conversationId ?? "")}`);');
    expect(code).not.toContain('router.push');
    expect(code).not.toContain('useRouter');
  });

  it("compiles navigation with navMethod 'history_replace' and 'router_replace'", () => {
    const historyReplaceItem: UIEventItem = {
      id: "act-replace-url",
      name: "replace url",
      event: "click",
      actionSteps: [
        {
          id: "step-replace",
          order: 1,
          type: "navigation",
          targetRoute: "/chat/:id",
          navMethod: "history_replace",
          pathParamBindings: [
            {
              paramName: "id",
              source: { kind: "literal", value: "conv-123" },
            },
          ],
        },
      ],
    };

    const codeReplace = generateEventComponent(
      "replace url",
      "click",
      "http://localhost:8080/api/update",
      "POST",
      "ReplaceUrlAction",
      "/chat/:id",
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      historyReplaceItem,
    );

    expect(codeReplace).toContain('window.history.replaceState({}, "", `/chat/${"conv-123"}`);');

    const routerReplaceItem: UIEventItem = {
      ...historyReplaceItem,
      actionSteps: [
        {
          ...historyReplaceItem.actionSteps![0]!,
          navMethod: "router_replace",
        },
      ],
    };

    const codeRouterReplace = generateEventComponent(
      "router replace url",
      "click",
      "http://localhost:8080/api/update",
      "POST",
      "RouterReplaceAction",
      "/chat/:id",
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      routerReplaceItem,
    );

    expect(codeRouterReplace).toContain('router.replace(`/chat/${"conv-123"}`);');
    expect(codeRouterReplace).toContain('const router = useRouter();');
  });

  it("resolves navigation step to generateChatIdResult after API call in interactive form without resData reference errors", () => {
    const eventItem: UIEventItem = {
      id: "act-send-msg",
      name: "send message",
      event: "click",
      actionSteps: [
        {
          id: "step-trans-chat-id",
          order: 2,
          type: "transform",
          name: "generateChatIdResult",
          outputVariable: "generateChatIdResult",
          transformerName: "generateChatId",
          functionRef: {
            name: "generateChatId",
            importPath: "@workspace/transformers",
          },
        },
        {
          id: "step-nav-to-chat",
          order: 3,
          type: "navigation",
          targetRoute: "/chat/:id",
          pathParamBindings: [
            {
              paramName: "id",
              source: {
                kind: "prev_response",
                stepId: "",
                fieldPath: "id",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "send message",
      "click",
      "http://localhost:8080/send-message/:id",
      "POST",
      "SendMessageAction",
      "/chat/:id",
      undefined,
      true,
      undefined,
      undefined,
      {
        fields: [{ name: "user_message", type: "string", required: true }],
      },
      eventItem,
    );

    // generateChatId executed after executeApiAction and before router.push
    const triggerIdx = code.indexOf("await executeApiAction");
    const transIdx = code.indexOf("await generateChatId(");
    const navIdx = code.indexOf("router.push(");

    expect(triggerIdx).toBeGreaterThan(-1);
    expect(transIdx).toBeGreaterThan(triggerIdx);
    expect(navIdx).toBeGreaterThan(transIdx);

    // Correct variable reference to generateChatIdResult, resData is safely declared
    expect(code).toContain("const resData =");
    expect(code).toContain("generateChatIdResult");
    expect(code).not.toContain("router.push(`/chat/${String(resData?.id ?? \"\")}`);");
  });

  it("resolves navigation prev_response to explicit api_call step when stepId points to api_call", () => {
    const eventItem: UIEventItem = {
      id: "act-api-nav",
      name: "create order",
      event: "click",
      actionSteps: [
        {
          id: "step-api-1",
          order: 1,
          type: "api_call",
        },
        {
          id: "step-trans-2",
          order: 2,
          type: "transform",
          name: "formatResult",
          outputVariable: "formatResult",
          transformerName: "formatOrder",
          functionRef: {
            name: "formatOrder",
            importPath: "@workspace/transformers",
          },
        },
        {
          id: "step-nav-3",
          order: 3,
          type: "navigation",
          targetRoute: "/orders/:orderId",
          pathParamBindings: [
            {
              paramName: "orderId",
              source: {
                kind: "prev_response",
                stepId: "step-api-1",
                fieldPath: "orderId",
              },
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "create order",
      "click",
      "http://localhost:8080/api/orders",
      "POST",
      "CreateOrderAction",
      "/orders/:orderId",
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      eventItem,
    );

    expect(code).toContain("const resData =");
    // Explicit reference to step-api-1 resolves to resData
    expect(code).toContain('router.push(`/orders/${String(resData?.orderId ?? "")}`);');
  });

  it("preserves navigation bindings from eventItem when navStep actionStep is omitted", () => {
    const eventItem: UIEventItem = {
      id: "act-implicit-nav",
      name: "send message",
      event: "click",
      targetRoute: "/chat/:id",
      pathParamBindings: [
        {
          paramName: "id",
          source: {
            kind: "prev_response",
            stepId: "step-trans-1",
            fieldPath: "id",
          },
        },
      ],
      actionSteps: [
        {
          id: "step-trans-1",
          order: 1,
          type: "transform",
          name: "generateChatIdResult",
          outputVariable: "generateChatIdResult",
          transformerName: "generateChatId",
          functionRef: {
            name: "generateChatId",
            importPath: "@workspace/transformers",
          },
        },
      ],
    };

    const code = generateEventComponent(
      "send message",
      "click",
      "http://localhost:8080/send-message/:id",
      "POST",
      "SendMessageAction",
      "/chat/:id",
      undefined,
      true,
      undefined,
      undefined,
      {
        fields: [{ name: "user_message", type: "string", required: true }],
      },
      eventItem,
    );

    expect(code).toContain("generateChatIdResult");
    expect(code).toContain('router.push(`/chat/${String(generateChatIdResult?.id ?? "")}`);');
  });

  it("promotes a local-scoped transformer to packages/transformers when a webPage action imports it from @workspace/transformers and never emits apps/-/", () => {
    const localTransNode: BackendNode = {
      id: "node-trans-calc",
      type: "transformer",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "applyCalculatorButton",
        functionName: "applyCalculatorButton",
        scope: "local",
        targetWebPageId: "node-page-root",
        inputSchema: [{ id: "p-in-1", name: "button", type: "string", required: true }],
        returnSchema: [{ id: "p-out-1", name: "nextDisplay", type: "string", required: true }],
        code: "return { nextDisplay: button };",
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-root",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        sections: [
          {
            id: "sec-calc",
            name: "Calculator",
            actions: [
              {
                id: "act-calc-btn",
                name: "handleCalculatorButtonClick",
                event: "click",
                actionSteps: [
                  {
                    id: "step-calc",
                    order: 1,
                    type: "transform",
                    transformerNodeId: "node-trans-calc",
                    transformerName: "applyCalculatorButton",
                    functionRef: {
                      name: "applyCalculatorButton",
                      importPath: "@workspace/transformers",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileTransformerHelpers([pageNode, localTransNode], []);
    expect(result.globalPackageName).toBe("@workspace/transformers");
    expect(result.files.some((f) => f.filename === "packages/transformers/package.json")).toBe(true);
    expect(result.files.some((f) => f.filename === "packages/transformers/src/applyCalculatorButton.ts")).toBe(true);
    expect(result.files.some((f) => f.filename.startsWith("apps/-/"))).toBe(false);
  });

  it("emits an empty @workspace/transformers workspace package in compileMonorepo if any app package.json depends on it", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp-1",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ai-agent-calculator",
        appSlug: "ai-agent-calculator",
        customDependencies: [{ name: "@workspace/transformers", version: "workspace:*" }],
      },
    };
    const pageNode: BackendNode = {
      id: "node-page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "/",
        appSlug: "ai-agent-calculator",
      },
    };

    const monorepo = compileMonorepo(
      [webAppNode, pageNode],
      [],
      [],
      [
        {
          id: "edge-webapp-page",
          source: "node-webapp-1",
          target: "node-page-1",
          sourceHandle: "public-out",
          targetHandle: "public-in",
          type: "page-reference",
          fractionalIndex: "a0",
        },
      ],
      [],
      "prod-test",
    );
    const appPkg = monorepo.files.find((f) => f.filename === "apps/ai-agent-calculator/package.json");
    expect(appPkg).toBeDefined();
    expect(JSON.parse(appPkg!.content).dependencies["@workspace/transformers"]).toBe("workspace:*");

    const transformersPkg = monorepo.files.find((f) => f.filename === "packages/transformers/package.json");
    expect(transformersPkg).toBeDefined();
    expect(JSON.parse(transformersPkg!.content).name).toBe("@workspace/transformers");
    expect(monorepo.files.some((f) => f.filename === "packages/transformers/src/index.ts")).toBe(true);
    expect(monorepo.files.some((f) => f.filename === "packages/transformers/tsconfig.json")).toBe(true);
  });

  it("coalesces event_target string args, omits object 'id' narrowing on scalar transformer outputs, and narrows ChatMessage.role in streamMessages", () => {
    const typesNode: BackendNode = {
      id: "types-calc",
      type: "types",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Calculator Types",
        types: [
          {
            id: "type-chat-message",
            name: "ChatMessage",
            kind: "interface",
            fields: [
              { id: "tf-1", name: "id", type: "string", required: true },
              { id: "tf-2", name: "role", type: "string", required: true },
              { id: "tf-3", name: "content", type: "string", required: true },
            ],
          },
        ],
      },
    };

    const storeNode: BackendNode = {
      id: "store-calc",
      type: "state_store",
      position: { x: 200, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "f-display", name: "display", type: "string", defaultValue: "0", actions: ["set"] },
          { id: "f-active", name: "activeButton", type: "string", defaultValue: "", actions: ["set"] },
          { id: "f-msgs", name: "messages", type: "ChatMessage", isArray: true, customTypeId: "type-chat-message", actions: ["set", "stream"] },
        ],
        actions: [],
      },
    };

    const transNode: BackendNode = {
      id: "trans-calc",
      type: "transformer",
      position: { x: 400, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "applyCalculatorButton",
        functionName: "applyCalculatorButton",
        scope: "global",
        logicMode: "code",
        inputSchema: [
          { id: "in-1", name: "currentDisplay", type: "string", required: true },
          { id: "in-2", name: "button", type: "string", required: true },
        ],
        returnSchema: [
          { id: "out-1", name: "nextDisplay", type: "string", required: true },
          { id: "out-2", name: "pressedButton", type: "string", required: true },
        ],
        code: `return { nextDisplay: currentDisplay + button, pressedButton: button };`,
      },
    };

    const webAppNode: BackendNode = {
      id: "webapp-calc",
      type: "webApp",
      position: { x: 0, y: 200 },
      fractionalIndex: "a3",
      data: { label: "AI Agent Calculator", appSlug: "ai-agent-calculator" },
    };

    const pageNode: BackendNode = {
      id: "page-calc",
      type: "webPage",
      position: { x: 200, y: 200 },
      fractionalIndex: "a4",
      data: {
        label: "/",
        appSlug: "ai-agent-calculator",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            renderMode: "client",
            actions: [
              {
                id: "act-calc-btn",
                name: "handleCalculatorButtonClick",
                event: "click",
                storeActionBindings: [
                  {
                    id: "sab-1",
                    storeNodeId: "store-calc",
                    storeName: "useAppStore",
                    actionType: "set",
                    targetFieldId: "f-display",
                    targetFieldName: "display",
                    targetFieldType: "string",
                    updateSource: "response_property",
                    valuePath: "nextDisplay",
                  },
                  {
                    id: "sab-2",
                    storeNodeId: "store-calc",
                    storeName: "useAppStore",
                    actionType: "set",
                    targetFieldId: "f-active",
                    targetFieldName: "activeButton",
                    targetFieldType: "string",
                    updateSource: "response_property",
                    valuePath: "pressedButton",
                  },
                ],
                actionSteps: [
                  {
                    id: "step-apply-btn",
                    order: 1,
                    type: "transform",
                    name: "calcResult",
                    outputVariable: "calcResult",
                    transformerNodeId: "trans-calc",
                    transformerName: "applyCalculatorButton",
                    transformBindings: [
                      {
                        argName: "currentDisplay",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          storeNodeId: "store-calc",
                          storeName: "useAppStore",
                          stateKey: "display",
                        },
                      },
                      {
                        argName: "button",
                        source: {
                          kind: "event_target",
                          targetRef: "currentTarget",
                          propPath: "textContent",
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const monorepo = compileMonorepo(
      [typesNode, storeNode, transNode, webAppNode, pageNode],
      [],
      [],
      [
        {
          id: "e-wa-p",
          source: "webapp-calc",
          target: "page-calc",
          sourceHandle: "public-in",
          targetHandle: "page-in",
          type: "connection",
          fractionalIndex: "a0",
        },
      ],
      [],
      "prod-test",
    );

    const actionFile = monorepo.files.find(
      (f) =>
        f.filename.endsWith("HandlecalculatorbuttonclickAction.tsx") &&
        f.filename.includes("_components/main/"),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile!.content).toContain(
      'button: eventTarget?.["currentTarget.textContent"] ?? ""',
    );
    expect(actionFile!.content).not.toContain('"id" in extracted');

    const storeFile = monorepo.files.find((f) =>
      f.filename.endsWith("lib/stores/useUseAppStore.ts"),
    );
    expect(storeFile).toBeDefined();
    expect(storeFile!.content).toContain(
      'role: ("role" in src && src.role === "user") ? "user" : ("role" in src && src.role === "assistant") ? "assistant" : ("role" in src && src.role === "system") ? "system" : "assistant"',
    );
  });

  it("does not emit bogus `transform` imports or `await transform()` calls for non-transform steps nested inside try_catch", () => {
    const eventItem: UIEventItem = {
      id: "act-chat-submit",
      name: "handleChatSubmit",
      event: "submit",
      actionSteps: [
        {
          id: "step-try-chat",
          order: 1,
          type: "try_catch",
          catchErrorVariable: "err",
          trySteps: [
            {
              id: "step-api-1",
              order: 1,
              type: "api_call",
              endpointId: "ep-chat",
            },
            {
              id: "step-mut-1",
              order: 2,
              type: "state_mutation",
              stateTargetFieldName: "display",
            },
          ],
          catchSteps: [
            {
              id: "step-mut-err",
              order: 1,
              type: "state_mutation",
              stateTargetFieldName: "messages",
            },
            {
              id: "step-notify-err",
              order: 2,
              type: "notification",
              notificationMessage: "Failed",
            },
          ],
        },
      ],
    };

    const code = generateEventComponent(
      "handleChatSubmit",
      "submit",
      "#",
      "POST",
      "HandlechatsubmitAction",
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      eventItem,
    );
    expect(code).not.toContain("@workspace/transformers");
    expect(code).not.toContain("await transform()");
    expect(code).not.toContain("import { transform }");
  });
});

