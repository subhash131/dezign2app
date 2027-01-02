import { describe, it, expect } from "vitest";
import ts from "typescript";
import { BackendNode, BackendEdge } from "@/types/canvas";
import { compileWebPageNode } from "../compileWebPageNode";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";
import {
  generateStoreUpdatesCode,
  inferStoreBindingsFromActionSteps,
} from "../webClients/nextjs/v16/event-generators/storeBindingHelpers";

describe("compileStateMutationPipelineStep", () => {
  it("compiles state_mutation step into Zustand store update code block and imports useAppStore", () => {
    const webPageNode: BackendNode = {
      id: "node-page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Chat",
        path: "/chat",
        sections: [
          {
            id: "sec-chat",
            name: "Chat Section",
            actions: [
              {
                id: "act-fetch-conversations",
                name: "fetch conversations",
                event: "click",
                url: "http://localhost:8080/conversations",
                method: "GET",
                queryParams: [
                  { id: "qp-limit", name: "limit", type: "number", defaultValue: "20", required: false },
                  { id: "qp-offset", name: "offset", type: "number", defaultValue: "0", required: false },
                ],
                actionSteps: [
                  {
                    id: "step-1",
                    order: 1,
                    type: "api_call",
                    name: "GET conversations",
                    endpointId: "ep-convs",
                  },
                  {
                    id: "step-2",
                    order: 2,
                    type: "state_mutation",
                    name: "AppStore.dispatch",
                    stateTargetKind: "store",
                    stateStoreNodeId: "node-app-store",
                    stateKey: "conversations",
                    stateTargetFieldId: "f-conversations",
                    stateActionName: "set",
                    stateUpdateType: "set",
                    stateReducerName: "conversations_reducer",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "step-1",
                      fieldPath: "data",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const appStoreNode: BackendNode = {
      id: "node-app-store",
      type: "state_store",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "AppStore",
        storeName: "AppStore",
        fields: [
          {
            id: "f-conversations",
            name: "conversations",
            type: "array",
            isArray: true,
            reducer: "conversations_reducer",
          },
        ],
        actions: [],
      },
    };

    const result = compileWebPageNode(
      webPageNode,
      [],
      [],
      [webPageNode, appStoreNode],
      [],
      "Test Project",
    );

    // 1. AppStore zustand store file is generated
    const storeFile = result.files.find(
      (f) => f.filename.includes("useAppStore.ts") || f.filename.includes("lib/stores"),
    );
    expect(storeFile).toBeDefined();

    // 2. Action component file is generated
    const actionFile = result.files.find((f) =>
      f.filename.includes("FetchConversationsAction.tsx"),
    );
    expect(actionFile).toBeDefined();
    const actionContent = actionFile?.content || "";

    // 3. Zustand store import is present
    expect(actionContent).toContain('import { useAppStore } from "@/lib/stores";');

    // 4. State mutation code block is present in handleFetchConversationsAction
    expect(actionContent).toContain("useAppStore.getState().setConversations");
    expect(actionContent).toContain(
      "useAppStore.getState().setConversations(Array.isArray(resData) ? resData : []);",
    );
    expect(actionContent).not.toContain('resData?.["data"]');
  });

  it("compiles state_mutation in layout onMount action into LayoutEventsDrawer and action file", () => {
    const layoutNode: BackendNode = {
      id: "node-layout-private",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Layout",
        isLayout: true,
        routeGroup: "private",
        sections: [
          {
            id: "sec-layout",
            name: "Sidebar Section",
            actions: [
              {
                id: "act-fetch-conversations",
                name: "fetch conversations",
                event: "click",
                url: "http://localhost:8080/conversations",
                method: "GET",
                queryParams: [
                  { id: "qp-limit", name: "limit", type: "number", defaultValue: "20", required: false },
                  { id: "qp-offset", name: "offset", type: "number", defaultValue: "0", required: false },
                ],
                actionSteps: [
                  {
                    id: "step-1",
                    order: 1,
                    type: "api_call",
                    name: "GET conversations",
                  },
                  {
                    id: "step-2",
                    order: 2,
                    type: "state_mutation",
                    name: "AppStore.dispatch",
                    stateTargetKind: "store",
                    stateStoreNodeId: "node-app-store",
                    stateKey: "conversations",
                    stateTargetFieldId: "f-conversations",
                    stateActionName: "set",
                    stateUpdateType: "set",
                    stateReducerName: "conversations_reducer",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "step-1",
                      fieldPath: "data",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const chatPageNode: BackendNode = {
      id: "node-chat-page",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "Chat",
        path: "/chat/[id]",
        routeGroup: "private",
      },
    };

    const appStoreNode: BackendNode = {
      id: "node-app-store",
      type: "state_store",
      position: { x: 400, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "AppStore",
        storeName: "AppStore",
        fields: [
          {
            id: "f-conversations",
            name: "conversations",
            type: "array",
            isArray: true,
          },
        ],
        actions: [],
      },
    };

    const webAppNode: BackendNode = {
      id: "node-web-app",
      type: "webApp",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WebApp",
        appSlug: "web-app",
        zones: [
          { id: "zone-private", handleId: "h-zone-private", name: "private", accessType: "protected", hasLayout: true },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [chatPageNode],
      [],
      [],
      [webAppNode, layoutNode, chatPageNode, appStoreNode],
      [],
      "Test Monorepo",
      [],
      "web-app",
      webAppNode,
    );

    const actionFile = result.files.find((f) =>
      f.filename.includes("FetchConversationsAction.tsx"),
    );
    expect(actionFile).toBeDefined();
    const actionContent = actionFile?.content || "";

    expect(actionContent).toContain('import { useAppStore } from "@/lib/stores";');
    expect(actionContent).toContain("useAppStore.getState().setConversations");
    expect(actionContent).toContain(
      "useAppStore.getState().setConversations(Array.isArray(resData) ? resData : []);",
    );
    expect(actionContent).not.toContain('resData?.["data"]');

    // Verify lib/stores/index.ts and useAppStore.ts are generated
    const storeIndex = result.files.find((f) => f.filename === "lib/stores/index.ts");
    expect(storeIndex).toBeDefined();
    expect(storeIndex?.content).toContain("useAppStore");

    const storeFile = result.files.find((f) => f.filename === "lib/stores/useAppStore.ts");
    expect(storeFile).toBeDefined();
    expect(storeFile?.content).toContain("conversations");
    expect(storeFile?.content).toContain("setConversations");
  });

  it("compiles Pageload action in layout and guarantees lib/stores/index.ts exists even if no store node exists on canvas", () => {
    const layoutNode: BackendNode = {
      id: "node-private-layout",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Layout",
        isLayout: true,
        routeGroup: "private",
        events: [
          {
            id: "act-pageload",
            name: "Pageload",
            event: "onMount",
            url: "http://localhost:8080/conversations",
            method: "GET",
            actionSteps: [
              {
                id: "step-1",
                order: 1,
                type: "api_call",
                name: "GET conversations",
              },
              {
                id: "step-2",
                order: 2,
                type: "state_mutation",
                name: "AppStore.dispatch",
                stateTargetKind: "store",
                stateStoreNodeId: "AppStore",
                stateKey: "conversations",
                stateActionName: "set",
                stateValueSource: {
                  kind: "prev_response",
                  stepId: "step-1",
                  fieldPath: "data",
                },
              },
            ],
          },
        ],
      },
    };

    const chatPageNode: BackendNode = {
      id: "node-chat-page",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "Chat",
        path: "/chat",
        routeGroup: "private",
      },
    };

    const webAppNode: BackendNode = {
      id: "node-web-app",
      type: "webApp",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WebApp",
        appSlug: "web",
        zones: [
          { id: "zone-private", handleId: "h-zone-private", name: "private", accessType: "protected", hasLayout: true },
        ],
      },
    };

    // Notice: NO stateStoreNode in allNodes!
    const result = compileNextjsV16WebClient(
      [chatPageNode],
      [],
      [],
      [webAppNode, layoutNode, chatPageNode],
      [],
      "Test Monorepo",
      [],
      "web",
      webAppNode,
    );

    // 1. PageloadAction.tsx is generated under app/(private)/_components/
    const pageloadFile = result.files.find((f) =>
      f.filename.includes("PageloadAction.tsx"),
    );
    expect(pageloadFile).toBeDefined();
    expect(pageloadFile?.content).toContain('import { useAppStore } from "@/lib/stores";');
    expect(pageloadFile?.content).toContain("useAppStore.getState().setConversations");

    // 2. lib/stores/index.ts MUST be generated so Turbopack doesn't fail with Can't resolve '@/lib/stores'
    const storeIndexFile = result.files.find((f) => f.filename === "lib/stores/index.ts");
    expect(storeIndexFile).toBeDefined();
    expect(storeIndexFile?.content).toContain("useAppStore");

    // 3. lib/stores/useAppStore.ts MUST be generated with conversations and setConversations
    const storeFile = result.files.find((f) => f.filename === "lib/stores/useAppStore.ts");
    expect(storeFile).toBeDefined();
    expect(storeFile?.content).toContain("conversations");
    expect(storeFile?.content).toContain("setConversations");

    // 4. package.json MUST include zustand dependency
    const pkgJson = result.files.find((f) => f.filename === "package.json");
    expect(pkgJson).toBeDefined();
    expect(pkgJson?.content).toContain('"zustand": "^5.0.0"');
  });

  it("associates state store node even if targetWebAppId does not strictly match webAppNode.id", () => {
    const layoutNode: BackendNode = {
      id: "node-layout",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Layout",
        isLayout: true,
        routeGroup: "private",
        events: [
          {
            id: "act-pageload",
            name: "Pageload",
            event: "onMount",
            url: "http://localhost:8080/conversations",
            method: "GET",
            actionSteps: [
              {
                id: "step-1",
                order: 1,
                type: "api_call",
                name: "GET conversations",
              },
              {
                id: "step-2",
                order: 2,
                type: "state_mutation",
                name: "AppStore.dispatch",
                stateTargetKind: "store",
                stateStoreNodeId: "node-store-app",
                stateKey: "conversations",
                stateActionName: "set",
                stateValueSource: {
                  kind: "prev_response",
                  stepId: "step-1",
                  fieldPath: "data",
                },
              },
            ],
          },
        ],
      },
    };

    const chatPage: BackendNode = {
      id: "node-page",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "Dashboard",
        path: "/dashboard",
        routeGroup: "private",
      },
    };

    // Store node with a stale or mismatched targetWebAppId
    const storeNode: BackendNode = {
      id: "node-store-app",
      type: "state_store",
      position: { x: 200, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "AppStore",
        storeName: "AppStore",
        targetWebAppId: "different-webapp-id",
        fields: [
          { id: "f-conv", name: "conversations", type: "array" },
        ],
        actions: [],
      },
    };

    const webAppNode: BackendNode = {
      id: "node-web-app",
      type: "webApp",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WebApp",
        appSlug: "web",
        zones: [
          { id: "zone-private", handleId: "h-zone-private", name: "private", accessType: "protected", hasLayout: true },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [chatPage],
      [],
      [],
      [webAppNode, layoutNode, chatPage, storeNode],
      [],
      "Test Monorepo",
      [],
      "web",
      webAppNode,
    );

    const storeIndexFile = result.files.find((f) => f.filename === "lib/stores/index.ts");
    expect(storeIndexFile).toBeDefined();
    expect(storeIndexFile?.content).toContain("useAppStore");

    const storeFile = result.files.find((f) => f.filename === "lib/stores/useAppStore.ts");
    expect(storeFile).toBeDefined();
  });

  it("compiles string/scalar state_mutation step with safe string narrowing avoiding TS2345 null assignability error", () => {
    const layoutNode: BackendNode = {
      id: "node-private-layout",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "Layout",
        isLayout: true,
        routeGroup: "private",
        events: [
          {
            id: "act-pageload",
            name: "Pageload",
            event: "onMount",
            url: "http://localhost:8080/status",
            method: "GET",
            actionSteps: [
              {
                id: "step-1",
                order: 1,
                type: "api_call",
                name: "GET status",
              },
              {
                id: "step-2",
                order: 2,
                type: "state_mutation",
                name: "AppStore.dispatch",
                stateTargetKind: "store",
                stateStoreNodeId: "AppStore",
                stateKey: "status",
                stateActionName: "setStatus",
                stateValueSource: {
                  kind: "prev_response",
                  stepId: "step-1",
                  fieldPath: "data",
                },
              },
            ],
          },
        ],
      },
    };

    const chatPageNode: BackendNode = {
      id: "node-chat-page",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a1",
      data: {
        label: "Chat",
        path: "/chat",
        routeGroup: "private",
      },
    };

    const webAppNode: BackendNode = {
      id: "node-web-app",
      type: "webApp",
      position: { x: -200, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "WebApp",
        appSlug: "web",
        zones: [
          { id: "zone-private", handleId: "h-zone-private", name: "private", accessType: "protected", hasLayout: true },
        ],
      },
    };

    const result = compileNextjsV16WebClient(
      [chatPageNode],
      [],
      [],
      [webAppNode, layoutNode, chatPageNode],
      [],
      "Test Monorepo",
      [],
      "web",
      webAppNode,
    );

    const pageloadFile = result.files.find((f) =>
      f.filename.includes("PageloadAction.tsx"),
    );
    expect(pageloadFile).toBeDefined();
    const content = pageloadFile?.content || "";

    // Must safely narrow to string so that 'null' is not passed into (value: string) => void (preventing TS2345)
    expect(content).toContain(
      'useAppStore.getState().setStatus(typeof resData === "string" ? resData : (resData !== null && resData !== undefined ? String(resData) : ""));',
    );
    expect(content).not.toContain("useAppStore.getState().setStatus(resData);");
  });

  it("compiles statePayloadBindings into a structured payload object dispatch", () => {
    const actionSteps = [
      {
        id: "step-1",
        order: 1,
        type: "state_mutation" as const,
        name: "appendUserMessage",
        stateTargetKind: "store" as const,
        stateStoreNodeId: "node-app-store",
        stateKey: "messages",
        stateTargetFieldId: "f-messages",
        stateActionName: "appendUserMessage",
        stateUpdateType: "appendUserMessage",
        stateReducerName: "messages_reducer",
        statePayloadBindings: [
          {
            argName: "content",
            source: { kind: "state_var" as const, sourceType: "local" as const, stateKey: "chatInput" },
          },
          {
            argName: "role",
            source: { kind: "literal" as const, value: "user" },
          },
        ],
      },
    ];

    const bindings = inferStoreBindingsFromActionSteps(actionSteps).map((b) => ({
      ...b,
      storeName: "AppStore",
    }));

    const out = generateStoreUpdatesCode({
      bindings,
      hasApiUrl: false,
      payloadVar: "bodyFields",
      hasPayload: true,
      actionSteps,
    });

    expect(out.preTrigger).toContain(
      'useAppStore.getState().appendUserMessage({ content: bodyFields?.["chatInput"], role: "user" });',
    );
    expect(out.postTrigger).toBe("");
  });

  it("narrows local state_var chatInput passed to appendUserMessage so HandlechatsubmitAction.tsx has zero TS2345 errors", () => {
    const typesNode: BackendNode = {
      id: "types-chat",
      type: "types",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatTypes",
        types: [
          {
            id: "t-msg",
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
        label: "useAppStore",
        storeName: "useAppStore",
        fields: [
          { id: "f-msgs", name: "messages", type: "ChatMessage[]", isArray: true, customTypeId: "t-msg" },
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
            parameters: [
              { id: "p1", name: "payload", required: false, type: "string | { content?: string; id?: string; role?: string }" },
            ],
          },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "page-root",
      type: "webPage",
      position: { x: 0, y: 100 },
      fractionalIndex: "a2",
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
                url: "http://localhost:3001/api/agent/chat",
                method: "POST",
                actionSteps: [
                  {
                    id: "step-set-sending",
                    order: 1,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "isSending",
                    stateTargetFieldId: "f-sending",
                    stateActionName: "setIsSending",
                    stateValueSource: { kind: "literal", value: "true" },
                  },
                  {
                    id: "step-append-user-msg",
                    order: 2,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-app",
                    stateKey: "messages",
                    stateTargetFieldId: "f-msgs",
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

    const webAppNode: BackendNode = {
      id: "webapp-1",
      type: "webApp",
      position: { x: -100, y: 0 },
      fractionalIndex: "a0",
      data: { label: "Calc", appSlug: "calc" },
    };

    const result = compileNextjsV16WebClient(
      [pageNode],
      [],
      [],
      [webAppNode, typesNode, storeNode, pageNode],
      [],
      "Calc",
      [],
      "calc",
      webAppNode,
    );

    const actionFile = result.files.find((f) => f.filename.endsWith("HandlechatsubmitAction.tsx"));
    const storeFile = result.files.find((f) => f.filename === "lib/stores/useUseAppStore.ts");
    expect(actionFile).toBeDefined();
    expect(storeFile).toBeDefined();
    expect(actionFile!.content).not.toContain('appendUserMessage(bodyFields?.["chatInput"]);');
    expect(actionFile!.content).toContain("useUseAppStore.getState().appendUserMessage(");

    // Type-check HandlechatsubmitAction.tsx directly against generated useUseAppStore
    const files = new Map<string, string>();
    files.set("/action.tsx", actionFile!.content);
    files.set(
      "/env.d.ts",
      `declare const process: { env: Record<string, string | undefined> };
      declare namespace React {
        export type ReactNode = string | number | boolean | null | undefined | { [key: string]: unknown };
        export interface FormEvent { preventDefault(): void; stopPropagation(): void; currentTarget: EventTarget; target: EventTarget; nativeEvent: Event & { stopImmediatePropagation?: () => void; isComposing?: boolean }; }
        export interface MouseEvent { preventDefault(): void; stopPropagation(): void; currentTarget: EventTarget; target: EventTarget; button: number; }
        export interface ChangeEvent<T = HTMLElement> { target: EventTarget & T; currentTarget: EventTarget & T; }
      }
      declare namespace JSX { export interface IntrinsicElements { [elemName: string]: Record<string, any>; } }
      declare module "react/jsx-runtime" { export const jsx: (...args: any[]) => any; export const jsxs: (...args: any[]) => any; export const Fragment: any; }
      declare module "react" {
        export type ReactNode = React.ReactNode;
        export type FormEvent = React.FormEvent;
        export type MouseEvent = React.MouseEvent;
        export type ChangeEvent<T = HTMLElement> = React.ChangeEvent<T>;
        export function useState<T>(v: T): [T, (n: T) => void];
        export default React;
      }
      declare module "@workspace/ui/components/button" { export const Button: (p: Record<string, any>) => unknown; }
      declare module "@workspace/ui/components/card" { export const Card: (p: Record<string, any>) => unknown; export const CardHeader: (p: Record<string, any>) => unknown; export const CardTitle: (p: Record<string, any>) => unknown; export const CardContent: (p: Record<string, any>) => unknown; export const CardFooter: (p: Record<string, any>) => unknown; }
      declare module "@workspace/ui/components/input" { export const Input: (p: Record<string, any>) => unknown; }
      declare module "@workspace/ui/components/label" { export const Label: (p: Record<string, any>) => unknown; }
      declare module "@workspace/ui/components/textarea" { export const Textarea: (p: Record<string, any>) => unknown; }
      declare module "@/lib/api-client" { export function executeApiAction<T = unknown>(p: Record<string, unknown>): Promise<{ data: T; status: number }>; }
      declare module "@workspace/types" { export interface ChatMessage { id: string; role: string; content: string; } }
      declare module "@/lib/stores" {
        import type { ChatMessage } from "@workspace/types";
        ${storeFile!.content.match(/export interface UseUseAppStoreState \{[\s\S]*?\n\}/)?.[0] || ""}
        export const useUseAppStore: { getState: () => UseUseAppStoreState };
      }`,
    );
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
    const diags = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => d.file?.fileName === "/action.tsx")
      .map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
    expect(diags).toEqual([]);
  });
});
