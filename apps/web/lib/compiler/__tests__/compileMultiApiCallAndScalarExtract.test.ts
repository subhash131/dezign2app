import { describe, expect, it } from "vitest";
import type { BackendEdge, BackendNode } from "@/types/canvas";
import type { Endpoint } from "@workspace/canvas/types";
import { compileWebPageNodes } from "../compileWebPageNode";

describe("Next.js v16 multi-api_call & scalar store extraction", () => {
  it("emits sequential executeApiAction calls and binds state_mutation to the referenced step's response var", () => {
    const webAppNode: BackendNode = {
      id: "webapp-chat",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "My Web App", appSlug: "my-web-app" },
    };

    const joinEndpoint: Endpoint & { nodeId: string } = {
      id: "ep-join",
      nodeId: "svc-conv",
      name: "/api/channels/:channelId/join",
      type: "POST",
      requireAuth: true,
    };

    const fetchMessagesEndpoint: Endpoint & { nodeId: string } = {
      id: "ep-messages",
      nodeId: "svc-conv",
      name: "/api/channels/:channelId/messages",
      type: "GET",
      requireAuth: true,
    };

    const serviceNode: BackendNode = {
      id: "svc-conv",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "conversation",
        port: 3001,
        endpoints: [joinEndpoint, fetchMessagesEndpoint],
      },
    };

    const storeNode: BackendNode = {
      id: "store-conv",
      type: "state_store",
      position: { x: 400, y: 300 },
      fractionalIndex: "a2",
      data: {
        label: "Conversation Store",
        storeName: "useConversationStore",
        fields: [
          { id: "f-active", name: "activeChannelId", type: "string" },
          { id: "f-messages", name: "messages", type: "Message[]", isArray: true },
        ],
        actions: [],
      },
    };

    const pageNode: BackendNode = {
      id: "page-conv",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "/conversation",
        routeGroup: "private",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            renderMode: "client",
            componentBindings: [],
            actions: [
              {
                id: "act-select",
                name: "handleChannelSelectClick",
                event: "click",
                actionSteps: [
                  {
                    id: "step-join",
                    order: 1,
                    type: "api_call",
                    serviceNodeId: "svc-conv",
                    endpointId: "ep-join",
                    requestBindings: [
                      {
                        id: "bind-join-channel-id",
                        slot: "path_param",
                        targetField: "channelId",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          storeName: "useConversationStore",
                          stateKey: "activeChannelId",
                        },
                      },
                    ],
                  },
                  {
                    id: "step-fetch",
                    order: 2,
                    type: "api_call",
                    serviceNodeId: "svc-conv",
                    endpointId: "ep-messages",
                    requestBindings: [
                      {
                        id: "bind-fetch-channel-id",
                        slot: "path_param",
                        targetField: "channelId",
                        source: {
                          kind: "state_var",
                          sourceType: "store",
                          storeName: "useConversationStore",
                          stateKey: "activeChannelId",
                        },
                      },
                    ],
                  },
                  {
                    id: "step-set-msgs",
                    order: 3,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-conv",
                    stateTargetFieldId: "f-messages",
                    stateKey: "messages",
                    stateActionName: "set",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "step-fetch",
                      fieldPath: "messages",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const edges: BackendEdge[] = [
      {
        id: "e-join",
        source: "page-conv",
        target: "svc-conv",
        sourceHandle: "events-act-select",
        targetHandle: "endpoint-in-ep-join",
        type: "connection",
        fractionalIndex: "b0",
      },
      {
        id: "e-msgs",
        source: "page-conv",
        target: "svc-conv",
        sourceHandle: "events-act-select",
        targetHandle: "endpoint-in-ep-messages",
        type: "connection",
        fractionalIndex: "b1",
      },
      {
        id: "e-store-msgs",
        source: "store-conv",
        target: "page-conv",
        sourceHandle: "store-field-out-f-messages",
        targetHandle: "event-in-act-select",
        type: "reference",
        fractionalIndex: "b2",
        data: { targetFieldId: "f-messages" },
      },
    ];

    const result = compileWebPageNodes(
      [pageNode],
      [joinEndpoint, fetchMessagesEndpoint],
      [],
      [webAppNode, serviceNode, storeNode, pageNode],
      edges,
      "ChatApp",
      [],
      "my-web-app",
      webAppNode,
    );

    const actionFile = result.files.find((f) =>
      f.filename.endsWith("HandlechannelselectclickAction.tsx"),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile!.content).toContain(
      "ConversationGetApiChannelsByChannelIdMessagesResponse",
    );
    expect(actionFile!.content).toContain("const result2 = await executeApiAction<");
    expect(actionFile!.content).toContain("const resData2 = result2.data;");
    expect(actionFile!.content).toContain('const extracted = resData2?.["messages"];');
  });

  it("safely extracts string id when a string store field is bound to an object response property", () => {
    const webAppNode: BackendNode = {
      id: "webapp-chat",
      type: "webApp",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: { label: "My Web App", appSlug: "my-web-app" },
    };

    const createChannelEndpoint: Endpoint & { nodeId: string } = {
      id: "ep-create",
      nodeId: "svc-conv",
      name: "/api/channels",
      type: "POST",
      requireAuth: true,
    };

    const serviceNode: BackendNode = {
      id: "svc-conv",
      type: "service",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "conversation",
        port: 3001,
        endpoints: [createChannelEndpoint],
      },
    };

    const storeNode: BackendNode = {
      id: "store-conv",
      type: "state_store",
      position: { x: 400, y: 300 },
      fractionalIndex: "a2",
      data: {
        label: "Conversation Store",
        storeName: "useConversationStore",
        fields: [
          { id: "f-active", name: "activeChannelId", type: "string" },
        ],
        actions: [],
      },
    };

    const pageNode: BackendNode = {
      id: "page-conv",
      type: "webPage",
      position: { x: 0, y: 200 },
      fractionalIndex: "a3",
      data: {
        label: "/conversation",
        routeGroup: "private",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            renderMode: "client",
            componentBindings: [],
            actions: [
              {
                id: "act-create",
                name: "handleCreateChannelSubmit",
                event: "submit",
                actionSteps: [
                  {
                    id: "step-create",
                    order: 1,
                    type: "api_call",
                    serviceNodeId: "svc-conv",
                    endpointId: "ep-create",
                  },
                  {
                    id: "step-set-active",
                    order: 2,
                    type: "state_mutation",
                    stateTargetKind: "store",
                    stateStoreNodeId: "store-conv",
                    stateTargetFieldId: "f-active",
                    stateKey: "activeChannelId",
                    stateActionName: "set",
                    stateValueSource: {
                      kind: "prev_response",
                      stepId: "step-create",
                      fieldPath: "channel",
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNodes(
      [pageNode],
      [createChannelEndpoint],
      [],
      [webAppNode, serviceNode, storeNode, pageNode],
      [],
      "ChatApp",
      [],
      "my-web-app",
      webAppNode,
    );

    const actionFile = result.files.find((f) =>
      f.filename.endsWith("HandlecreatechannelsubmitAction.tsx"),
    );
    expect(actionFile).toBeDefined();
    expect(actionFile!.content).toContain(
      'typeof extracted === "string" ? extracted : (typeof extracted === "object" && extracted !== null && "id" in extracted && typeof extracted.id === "string" ? extracted.id :',
    );
  });
});
