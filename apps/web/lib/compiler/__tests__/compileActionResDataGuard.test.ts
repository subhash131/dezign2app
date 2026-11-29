import { describe, it, expect } from "vitest";
import { BackendNode, Endpoint } from "@workspace/canvas/types";
import { compileNextjsV16WebClient } from "../webClients/nextjs/v16";
import { generateEventComponent } from "../webClients/nextjs/v16/eventGenerators";

describe("Action generator resData scoping and strict fallback typing", () => {
  it("never emits undeclared resData when action has response_property store binding without an API URL", () => {
    const code = generateEventComponent(
      "FetchConversations",
      "onMount",
      "",
      "GET",
      "FetchConversationsAction",
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      {
        id: "act-fetch-conversations",
        name: "FetchConversations",
        event: "onMount",
        storeActionBinding: {
          id: "bnd-1",
          storeNodeId: "node-app-store",
          storeName: "AppStore",
          actionId: "act-set-conv",
          actionName: "setConversations",
          actionType: "set",
          targetFieldName: "conversations",
          targetFieldType: "array",
          updateSource: "response_property",
          valuePath: "data",
        },
        actionSteps: [
          {
            id: "step-nav",
            order: 1,
            type: "navigation",
            targetRoute: "/chat/[id]",
            pathParamBindings: [
              {
                paramName: "id",
                source: {
                  kind: "prev_response",
                  stepId: "api_call",
                  fieldPath: "id",
                },
              },
            ],
          },
        ],
      },
    );

    expect(code).not.toContain("resData");
    expect(code).not.toContain("executeApiAction<unknown>");
  });

  it("uses transformer output variable instead of undeclared resData when no API URL exists", () => {
    const code = generateEventComponent(
      "FormatAndStore",
      "click",
      "#",
      "POST",
      "FormatAndStoreAction",
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      {
        id: "act-format-store",
        name: "FormatAndStore",
        event: "click",
        storeActionBinding: {
          id: "bnd-2",
          storeNodeId: "node-app-store",
          storeName: "AppStore",
          actionId: "act-set-conv",
          actionName: "setConversations",
          actionType: "set",
          targetFieldName: "conversations",
          targetFieldType: "array",
          updateSource: "response_property",
          valuePath: "data",
        },
        actionSteps: [
          {
            id: "step-tr",
            order: 1,
            type: "transform",
            name: "normalizeConversations",
            outputVariable: "normalizedConvs",
            functionRef: {
              name: "normalizeConversations",
              isGlobal: true,
              importPath: "@workspace/transformers",
            },
          },
        ],
      },
    );

    expect(code).not.toContain("resData");
    expect(code).toContain("if (normalizedConvs)");
    expect(code).toContain('const extracted = normalizedConvs?.["data"];');
  });

  it("emits concrete FallbackResponse type instead of unknown when API URL has no linked endpoint (button and form)", () => {
    const buttonCode = generateEventComponent(
      "LoadItems",
      "click",
      "http://localhost:8080/items",
      "GET",
      "LoadItemsAction",
    );
    expect(buttonCode).toContain("export interface LoadItemsActionFallbackResponse");
    expect(buttonCode).toContain("executeApiAction<LoadItemsActionFallbackResponse>");
    expect(buttonCode).not.toContain("executeApiAction<unknown>");

    const formCode = generateEventComponent(
      "SearchItems",
      "click",
      "http://localhost:8080/items",
      "GET",
      "SearchItemsAction",
      undefined,
      undefined,
      false,
      undefined,
      { q: "test" },
    );
    expect(formCode).toContain("export interface SearchItemsActionFallbackResponse");
    expect(formCode).toContain("executeApiAction<SearchItemsActionFallbackResponse>");
    expect(formCode).not.toContain("executeApiAction<unknown>");
  });

  it("resolves api_call step endpoint in layout onMount actions so resData is declared before store updates", () => {
    const webAppNode: BackendNode = {
      id: "node-webapp",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "ChatApp",
        appSlug: "chat-app",
        zones: [
          {
            id: "zone-private",
            handleId: "h-zone-private",
            name: "private",
            accessType: "protected",
            hasLayout: true,
          },
        ],
      },
    };

    const serviceNode: BackendNode = {
      id: "node-svc-chat",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "ChatService",
        port: "8081",
      },
    };

    const endpoint: Endpoint & { nodeId: string } = {
      id: "ep-list-convs",
      nodeId: "node-svc-chat",
      name: "/conversations",
      type: "GET",
      requireAuth: false,
    };

    const layoutNode: BackendNode = {
      id: "node-layout-private",
      type: "webPage",
      position: { x: 150, y: 0 },
      fractionalIndex: "a2",
      data: {
        label: "Layout",
        isLayout: true,
        routeGroup: "private",
        events: [
          {
            id: "act-fetch-conversations",
            name: "Fetch Conversations",
            event: "onMount",
            actionSteps: [
              {
                id: "step-api",
                order: 1,
                type: "api_call",
                serviceNodeId: "node-svc-chat",
                endpointId: "ep-list-convs",
              },
              {
                id: "step-store",
                order: 2,
                type: "state_mutation",
                stateTargetKind: "store",
                stateStoreNodeId: "node-app-store",
                stateKey: "conversations",
                stateActionName: "set",
                stateValueSource: {
                  kind: "prev_response",
                  stepId: "step-api",
                  fieldPath: "data",
                },
              },
            ],
          },
        ],
      },
    };

    const pageNode: BackendNode = {
      id: "node-page-chat",
      type: "webPage",
      position: { x: 150, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "Chat",
        path: "/chat",
        routeGroup: "private",
      },
    };

    const storeNode: BackendNode = {
      id: "node-app-store",
      type: "state_store",
      position: { x: 400, y: 200 },
      fractionalIndex: "a4",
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

    const result = compileNextjsV16WebClient(
      [pageNode],
      [endpoint],
      [],
      [webAppNode, serviceNode, layoutNode, pageNode, storeNode],
      [],
      "ChatProject",
      [],
      "chat-app",
      webAppNode,
    );

    const actionFile = result.files.find((f) =>
      f.filename.includes("FetchConversationsAction.tsx"),
    );
    expect(actionFile).toBeDefined();
    const content = actionFile?.content || "";
    expect(content).toContain("const resData = result.data;");
    expect(content).toContain('const extracted = resData?.["data"];');
    expect(content.indexOf("const resData = result.data;")).toBeLessThan(
      content.indexOf("if (resData)"),
    );
  });
});
