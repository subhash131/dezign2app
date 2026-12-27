import { describe, expect, it, vi } from "vitest";
import { compileServiceNode } from "../compileServiceNode";
import { compileWebPageNodes } from "../compileWebPageNode";
import { generateEventComponent } from "../webClients/nextjs/v16/eventGenerators";
import { handleWebPageActionConnect } from "@/lib/stores/backendCanvas/edge/handlers/webPageActionConnect";
import { cleanupDeletedEdgesState } from "@/lib/stores/backendCanvas/stateCleanup/edges/cleanupDeletedEdges";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";
import { BackendCanvasState } from "@/lib/stores/backendCanvas/types";

describe("websocket_emit step compilation & canvas sync", () => {
  const wsNode: BackendNode = {
    id: "ws-hub-1",
    type: "websocket",
    position: { x: 400, y: 100 },
    fractionalIndex: "a1",
    data: {
      label: "ChatHub",
      engine: "socket.io",
      attachMode: "attach",
      hostServiceNodeId: "svc-chat",
      serverConfig: {
        enabled: true,
        path: "/realtime",
        namespaces: ["/chat"],
      },
      emitters: [
        {
          id: "em-server-msg",
          name: "chat:broadcast",
          eventNames: ["chat:broadcast"],
          action: "emit",
          namespace: "/chat",
          rooms: ["lobby"],
          payloadSchema: {
            id: "ps-srv-1",
            fields: [
              { id: "f1", name: "text", type: "string", required: true },
              { id: "f2", name: "room", type: "string", required: false },
            ],
          },
        },
      ],
      clientEmitters: [
        {
          id: "cem-send",
          name: "client:sendMessage",
          eventNames: ["client:sendMessage"],
          action: "emitWithAck",
          namespace: "/chat",
          payloadSchema: {
            id: "ps-cli-1",
            fields: [
              { id: "cf1", name: "message", type: "string", required: true },
            ],
          },
          ackSchema: {
            id: "ack-cli-1",
            fields: [
              { id: "af1", name: "delivered", type: "boolean", required: true },
            ],
          },
        },
      ],
      clientConfig: {
        urlOverride: "http://localhost:4010",
        autoConnect: true,
      },
    },
  };

  it("compiles Service websocket_emit step with wsEmitters helper & route import", () => {
    const serviceNode: BackendNode = {
      id: "svc-chat",
      type: "service",
      position: { x: 100, y: 100 },
      fractionalIndex: "a0",
      data: { label: "ChatService", port: "4010", techStack: "express" },
    };

    const ep: Endpoint & { nodeId: string } = {
      id: "ep-broadcast",
      nodeId: "svc-chat",
      name: "/messages",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-wse-svc",
          name: "Broadcast Message",
          type: "websocket_emit",
          enabled: true,
          outputVariable: "emitRes",
          websocketNodeId: "ws-hub-1",
          websocketResourceId: "em-server-msg",
          functionRef: {
            name: "emitChatBroadcast",
            importPath: "../lib",
            isGlobal: false,
          },
          inputBindings: [
            { argName: "text", source: { kind: "req_body", field: "text" } },
          ],
        },
        {
          id: "step-ret",
          name: "Return",
          type: "return_response",
          enabled: true,
          statusCode: 201,
          inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "step-wse-svc" } }],
        },
      ],
    };

    const compiled = compileServiceNode(serviceNode, [ep], [], [serviceNode, wsNode], []);
    const wsEmittersFile = compiled.files.find((f) => f.filename === "src/lib/wsEmitters.ts");
    const realtimeBarrel = compiled.files.find((f) => f.filename === "src/lib/realtime.ts");
    const routeContent = compiled.files
      .filter((f) => f.filename.startsWith("src/routes/"))
      .map((f) => f.content)
      .join("\n");

    expect(wsEmittersFile).toBeDefined();
    expect(wsEmittersFile?.content).toContain("export async function emitChatBroadcast");
    expect(wsEmittersFile?.content).toContain('wsBroadcast("chat:broadcast"');
    expect(realtimeBarrel?.content).toContain('export * from "./wsEmitters";');
    expect(routeContent).toContain("emitChatBroadcast");
    expect(routeContent).toContain("await emitChatBroadcast(");
  });

  it("compiles WebPage websocket_emit step into lib/ws-emitters.ts and action handler", () => {
    const webPageNode: BackendNode = {
      id: "page-chat",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/chat",
        appSlug: "chat-app",
        sections: [
          {
            id: "sec-1",
            name: "ChatBox",
            states: [
              { id: "sv-1", name: "draftMsg", type: "string", defaultValue: "" },
            ],
            actions: [
              {
                id: "act-send",
                name: "SendMessage",
                event: "click",
                actionSteps: [
                  {
                    id: "wse-fe-1",
                    order: 1,
                    type: "websocket_emit",
                    name: "Emit Send",
                    outputVariable: "sendAck",
                    websocketNodeId: "ws-hub-1",
                    websocketEmitterId: "cem-send",
                    websocketEmitterName: "client:sendMessage",
                    functionRef: {
                      name: "emitClientSendMessage",
                      importPath: "@/lib/ws-emitters",
                      isGlobal: false,
                    },
                    websocketBindings: [
                      {
                        argName: "message",
                        source: { kind: "state_var", sourceType: "local", stateKey: "draftMsg" },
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

    const result = compileWebPageNodes(
      [webPageNode],
      [],
      [],
      [webPageNode, wsNode],
      [],
      "Chat App",
    );

    const emittersFile = result.files.find((f) => f.filename === "lib/ws-emitters.ts");
    const pkgFile = result.files.find((f) => f.filename === "package.json");
    const uiFilesContent = result.files
      .filter(
        (f) =>
          f.filename !== "lib/ws-emitters.ts" &&
          (f.filename.endsWith(".ts") || f.filename.endsWith(".tsx")),
      )
      .map((f) => f.content)
      .join("\n");

    expect(emittersFile).toBeDefined();
    expect(emittersFile?.content).toContain("socket.io-client");
    expect(emittersFile?.content).toContain("export async function emitClientSendMessage");
    expect(emittersFile?.content).toContain('emitWithAck("client:sendMessage"');
    expect(pkgFile?.content).toContain('"socket.io-client"');
    expect(uiFilesContent).toContain('import { emitClientSendMessage } from "@/lib/ws-emitters"');
    expect(uiFilesContent).toContain("await emitClientSendMessage(");

    const directActionCode = generateEventComponent(
      "SendMessage",
      "click",
      "#",
      "POST",
      "SendMessageAction",
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      webPageNode.data!.sections![0]!.actions![0],
    );
    expect(directActionCode).toContain('import { emitClientSendMessage } from "@/lib/ws-emitters"');
    expect(directActionCode).toContain("const sendAck = await emitClientSendMessage(");
  });

  it("handles WebPage -> WebSocket connect and edge deletion cleanup on both WebPage and Service", () => {
    const webPageNode: BackendNode = {
      id: "page-1",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/home",
        sections: [
          {
            id: "sec-1",
            name: "Main",
            actions: [{ id: "act-1", name: "Send", event: "onClick", actionSteps: [] }],
          },
        ],
      },
    };
    const edge: BackendEdge = {
      id: "edge-wp-ws",
      type: "connection",
      fractionalIndex: "a0",
      source: "page-1",
      target: "ws-hub-1",
      sourceHandle: "events-act-1",
      targetHandle: "ws-client-emit-in-cem-send",
    };

    const wpState = {
      nodes: [webPageNode, wsNode],
      edges: [edge],
      endpoints: [],
      events: [],
      pendingEdgeUpserts: [edge],
      updateNode: (nodeId: string, patch: Partial<BackendNode>) => {
        wpState.nodes = wpState.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n));
      },
    };
    const set = vi.fn((updater: unknown) => {
      const next = typeof updater === "function" ? updater(wpState) : updater;
      Object.assign(wpState, next);
    });
    const get = vi.fn(() => wpState as never);

    const handled = handleWebPageActionConnect({
      set: set as never,
      get,
      connection: {
        source: "page-1",
        target: "ws-hub-1",
        sourceHandle: "events-act-1",
        targetHandle: "ws-client-emit-in-cem-send",
      },
      sourceNode: webPageNode,
      targetNode: wsNode,
      newEdge: edge,
    });

    expect(handled).toBe(true);
    const updatedPage = wpState.nodes.find((n) => n.id === "page-1");
    const actionSteps = updatedPage?.data?.sections?.[0]?.actions?.[0]?.actionSteps || [];
    expect(actionSteps).toHaveLength(1);
    expect(actionSteps[0]?.type).toBe("websocket_emit");
    expect(actionSteps[0]?.websocketEmitterId).toBe("cem-send");

    // Delete WebPage -> WebSocket edge cleanly removes websocket_emit step
    const cleanedWp = cleanupDeletedEdgesState(
      {
        nodes: wpState.nodes,
        edges: [edge],
        endpoints: [],
        events: [],
        pendingNodeUpserts: [],
        pendingEndpointUpserts: [],
        pendingEventUpserts: [],
        pendingEdgeUpserts: [],
        pendingEdgeRemovals: [],
        pendingEventRemovals: [],
      } as unknown as BackendCanvasState,
      ["edge-wp-ws"],
    );
    const afterDeletePage = cleanedWp.nodes?.find((n) => n.id === "page-1");
    expect(afterDeletePage?.data?.sections?.[0]?.actions?.[0]?.actionSteps).toHaveLength(0);

    // Delete Service -> WebSocket ws-emit-in edge removes Service websocket_emit step
    const serviceNode: BackendNode = {
      id: "svc-chat",
      type: "service",
      position: { x: 0, y: 0 },
      fractionalIndex: "a2",
      data: { label: "ChatService" },
    };
    const svcEdge: BackendEdge = {
      id: "edge-svc-ws",
      type: "connection",
      fractionalIndex: "a1",
      source: "svc-chat",
      target: "ws-hub-1",
      sourceHandle: "endpoint-out-ep-1",
      targetHandle: "ws-emit-in-em-server-msg",
    };
    const svcEp: Endpoint & { nodeId: string } = {
      id: "ep-1",
      nodeId: "svc-chat",
      name: "/emit",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-wse-1",
          name: "Emit",
          type: "websocket_emit",
          enabled: true,
          websocketNodeId: "ws-hub-1",
          websocketResourceId: "em-server-msg",
          inputBindings: [],
        },
        {
          id: "step-ret-1",
          name: "Return",
          type: "return_response",
          enabled: true,
          statusCode: 200,
        },
      ],
    };
    const cleanedSvc = cleanupDeletedEdgesState(
      {
        nodes: [serviceNode, wsNode],
        edges: [svcEdge],
        endpoints: [svcEp],
        events: [],
        pendingNodeUpserts: [],
        pendingEndpointUpserts: [],
        pendingEventUpserts: [],
        pendingEdgeUpserts: [],
        pendingEdgeRemovals: [],
        pendingEventRemovals: [],
      } as unknown as BackendCanvasState,
      ["edge-svc-ws"],
    );
    const remainingSteps = cleanedSvc.endpoints?.[0]?.pipelineSteps || [];
    expect(remainingSteps.map((s) => s.type)).toEqual(["return_response"]);

    // Delete Service -> WebSocket left-side ws-out-<stepId> / endpoint-left-out-<epId> removes only the owning endpoint's step
    const epFirst: Endpoint & { nodeId: string } = {
      id: "ep-first",
      nodeId: "svc-chat",
      name: "/health",
      type: "GET",
      pipelineSteps: [
        {
          id: "step-keep",
          name: "Keep Emit",
          type: "websocket_emit",
          enabled: true,
          websocketNodeId: "ws-hub-1",
          websocketResourceId: "em-server-msg",
          inputBindings: [],
        },
      ],
    };
    const svcLeftEdge: BackendEdge = {
      id: "edge-svc-ws-left",
      type: "connection",
      fractionalIndex: "a2",
      source: "svc-chat",
      target: "ws-hub-1",
      sourceHandle: "ws-out-step-wse-1",
      targetHandle: "ws-emit-in-em-server-msg",
    };
    const cleanedLeft = cleanupDeletedEdgesState(
      {
        nodes: [serviceNode, wsNode],
        edges: [svcLeftEdge],
        endpoints: [epFirst, { ...svcEp, id: "ep-2" }],
        events: [],
        pendingNodeUpserts: [],
        pendingEndpointUpserts: [],
        pendingEventUpserts: [],
        pendingEdgeUpserts: [],
        pendingEdgeRemovals: [],
        pendingEventRemovals: [],
      } as unknown as BackendCanvasState,
      ["edge-svc-ws-left"],
    );
    expect(cleanedLeft.endpoints?.[0]?.pipelineSteps?.map((s) => s.id)).toEqual(["step-keep"]);
    expect(cleanedLeft.endpoints?.[1]?.pipelineSteps?.map((s) => s.type)).toEqual(["return_response"]);
  });

  it("compiles io(url, options) connect and connect_error handlers into standalone lib/ws-emitters.ts", async () => {
    const { generateWebAppWsEmittersFile } = await import(
      "../webClients/nextjs/v16/wsEmittersGenerator"
    );
    const sioNode: BackendNode = {
      id: "ws-init-standalone",
      type: "websocket",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "InitRealtime",
        engine: "socket.io",
        clientEmitters: [
          {
            id: "cem-init",
            name: "init connection",
            action: "io",
            socketIo: {
              scope: "client",
              action: "io",
              client: {
                urlOverride: "https://api.example.com",
                autoConnect: false,
                events: ["connect", "connect_error"],
              },
            },
          },
        ],
      },
    };

    const file = generateWebAppWsEmittersFile([sioNode], []);
    expect(file?.content).toContain("autoConnect: false");
    expect(file?.content).toContain('socket.on("connect", () => {');
    expect(file?.content).toContain('socket.on("connect_error", (error) => {');
    expect(file?.content).not.toContain("if (!socket.connected) socket.connect();");
  });

  it("compiles pageLoad (onMount) websocket_emit step on WebPageNode into page.tsx imports and loadPageData", () => {
    const sioNode: BackendNode = {
      id: "ws-sio-init",
      type: "websocket",
      position: { x: 400, y: 0 },
      fractionalIndex: "a1",
      data: {
        label: "WebSocket",
        engine: "socket.io",
        attachMode: "attach",
        clientEmitters: [
          {
            id: "cem-init",
            name: "init connection",
            action: "io",
            socketIo: { scope: "client", action: "io" },
          },
        ],
      },
    };

    const landingPageNode: BackendNode = {
      id: "page-landing",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/",
        isRoot: true,
        appSlug: "web-app",
        sections: [
          {
            id: "sec-main",
            name: "Main Section",
            actions: [
              {
                id: "act-pageload",
                name: "pageLoad",
                event: "onMount",
                actionSteps: [
                  {
                    id: "step-ws-init",
                    order: 1,
                    type: "websocket_emit",
                    name: "Emit init connection",
                    outputVariable: "emitInitConnectionResult",
                    websocketNodeId: "ws-sio-init",
                    websocketEmitterId: "cem-init",
                    websocketEmitterName: "init connection",
                    functionRef: {
                      name: "emitInitConnection",
                      importPath: "@/lib/ws-emitters",
                      isGlobal: false,
                    },
                    websocketBindings: [],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNodes(
      [landingPageNode],
      [],
      [],
      [landingPageNode, sioNode],
      [],
      "Landing App",
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/page.tsx");
    const emittersFile = result.files.find((f) => f.filename === "lib/ws-emitters.ts");

    expect(emittersFile).toBeDefined();
    expect(emittersFile?.content).toContain("export async function emitInitConnection");
    expect(pageFile).toBeDefined();
    expect(pageFile?.content).toContain('import { emitInitConnection } from "@/lib/ws-emitters";');
    expect(pageFile?.content).toContain("await emitInitConnection({})");
    expect(pageFile?.content).not.toContain("no target endpoint connected in canvas");
  });

  it("compiles pageLoad with both connected endpoint and pre/post websocket_emit steps", () => {
    const serviceNode: BackendNode = {
      id: "svc-api",
      type: "service",
      position: { x: 400, y: 200 },
      fractionalIndex: "a2",
      data: { label: "ChatService", port: "4010", techStack: "express" },
    };
    const ep: Endpoint & { nodeId: string } = {
      id: "ep-history",
      nodeId: "svc-api",
      name: "/history",
      type: "GET",
    };
    const pageNode: BackendNode = {
      id: "page-room",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/room",
        appSlug: "chat-app",
        sections: [
          {
            id: "sec-main",
            name: "Main",
            actions: [
              {
                id: "act-load",
                name: "pageLoad",
                event: "pageLoad",
                actionSteps: [
                  {
                    id: "step-pre-ws",
                    order: 1,
                    type: "websocket_emit",
                    name: "Emit Pre",
                    outputVariable: "preWsRes",
                    websocketNodeId: "ws-hub-1",
                    websocketEmitterId: "cem-send",
                    websocketEmitterName: "client:sendMessage",
                    websocketBindings: [
                      { argName: "message", source: { kind: "literal", value: "hello" } },
                    ],
                  },
                  {
                    id: "step-api",
                    order: 2,
                    type: "api_call",
                    name: "GET /history",
                    serviceNodeId: "svc-api",
                    endpointId: "ep-history",
                  },
                  {
                    id: "step-post-ws",
                    order: 3,
                    type: "websocket_emit",
                    name: "Emit Post",
                    outputVariable: "postWsRes",
                    websocketNodeId: "ws-hub-1",
                    websocketEmitterId: "cem-send",
                    websocketEmitterName: "client:sendMessage",
                    websocketBindings: [
                      { argName: "message", source: { kind: "query_param", paramName: "topic" } },
                    ],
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
      [ep],
      [],
      [pageNode, wsNode, serviceNode],
      [],
      "Chat App",
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/room/page.tsx");
    expect(pageFile).toBeDefined();
    expect(pageFile?.content).toContain('import { emitClientSendMessage } from "@/lib/ws-emitters";');
    expect(pageFile?.content).toContain("useSearchParams");
    expect(pageFile?.content).toContain("const preWsRes = await emitClientSendMessage(");
    expect(pageFile?.content).toContain("const postWsRes = await emitClientSendMessage(");
    const preIdx = pageFile!.content.indexOf("const preWsRes = await emitClientSendMessage(");
    const fetchIdx = pageFile!.content.indexOf("await fetch(");
    const postIdx = pageFile!.content.indexOf("const postWsRes = await emitClientSendMessage(");
    expect(preIdx).toBeGreaterThan(-1);
    expect(fetchIdx).toBeGreaterThan(preIdx);
    expect(postIdx).toBeGreaterThan(fetchIdx);
  });

  it("compiles interval lifecycle action and chat onSendMessage action with websocket_emit steps", () => {
    const pageNode: BackendNode = {
      id: "page-live",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/live",
        appSlug: "chat-app",
        sections: [
          {
            id: "sec-live",
            name: "Live Section",
            actions: [
              {
                id: "act-heartbeat",
                name: "Heartbeat",
                event: "interval",
                intervalConfig: { intervalMs: 3000, runImmediately: true },
                actionSteps: [
                  {
                    id: "step-hb-ws",
                    order: 1,
                    type: "websocket_emit",
                    name: "Emit Heartbeat",
                    outputVariable: "hbRes",
                    websocketNodeId: "ws-hub-1",
                    websocketEmitterId: "cem-send",
                    websocketEmitterName: "client:sendMessage",
                    websocketBindings: [
                      { argName: "message", source: { kind: "literal", value: "ping" } },
                    ],
                  },
                ],
              },
              {
                id: "act-chat-send",
                name: "SendChat",
                event: "submit",
                actionSteps: [
                  {
                    id: "step-chat-ws",
                    order: 1,
                    type: "websocket_emit",
                    name: "Emit Chat",
                    outputVariable: "chatRes",
                    websocketNodeId: "ws-hub-1",
                    websocketEmitterId: "cem-send",
                    websocketEmitterName: "client:sendMessage",
                    websocketBindings: [
                      { argName: "message", source: { kind: "state_var", sourceType: "local", stateKey: "message" } },
                    ],
                  },
                ],
              },
            ],
            componentBindings: [
              {
                id: "comp-chat",
                name: "LiveChat",
                componentType: "chat",
                actionId: "act-chat-send",
                actionName: "SendChat",
              },
            ],
          },
        ],
      },
    };

    const result = compileWebPageNodes(
      [pageNode],
      [],
      [],
      [pageNode, wsNode],
      [],
      "Chat App",
    );

    const pageFile = result.files.find((f) => f.filename === "app/(public)/live/page.tsx");
    const heartbeatHandler = result.files.find((f) =>
      f.filename === "app/(public)/live/_components/HeartbeatAction.ts",
    );
    const sectionFile = result.files.find((f) =>
      f.filename === "app/(public)/live/_components/live-section/LiveSection.tsx",
    );
    const chatActionFile = result.files.find((f) =>
      f.filename === "app/(public)/live/_components/live-section/SendchatAction.tsx",
    );

    expect(heartbeatHandler).toBeDefined();
    expect(heartbeatHandler?.content).toContain('import { emitClientSendMessage } from "@/lib/ws-emitters";');
    expect(heartbeatHandler?.content).toContain("await emitClientSendMessage(");
    expect(pageFile?.content).toContain('import { handleHeartbeatAction } from "./_components/HeartbeatAction";');
    expect(pageFile?.content).toContain("void handleHeartbeatAction();");

    expect(chatActionFile).toBeDefined();
    expect(chatActionFile?.content).toContain('import { emitClientSendMessage } from "@/lib/ws-emitters";');
    expect(sectionFile?.content).toContain('import { handleSendchatAction } from "./SendchatAction";');
    expect(sectionFile?.content).toContain("await handleSendchatAction({ onTrigger, payload: { message: text } });");
  });

  it("disambiguates output variable names when multiple websocket_emit steps call the same emitter in one handler", () => {
    const pageNode: BackendNode = {
      id: "page-conv-dup",
      type: "webPage",
      position: { x: 0, y: 0 },
      fractionalIndex: "a0",
      data: {
        label: "/conversation",
        routeGroup: "private",
        sections: [
          {
            id: "sec-main",
            name: "Main Content",
            renderMode: "client",
            actions: [
              {
                id: "act-leave-dup",
                name: "handleChannelLeaveUnmount",
                event: "unmount",
                unmountConfig: { scope: "page", keepalive: true },
                actionSteps: [
                  {
                    id: "step-leave-1",
                    order: 1,
                    type: "websocket_emit",
                    name: "leaveChannel1",
                    websocketEmitterName: "channelLeave",
                    websocketBindings: [],
                  },
                  {
                    id: "step-leave-2",
                    order: 2,
                    type: "websocket_emit",
                    name: "leaveChannel2",
                    websocketEmitterName: "channelLeave",
                    websocketBindings: [],
                  },
                ],
              },
            ],
            componentBindings: [],
          },
        ],
      },
    };

    const result = compileWebPageNodes([pageNode], [], [], [pageNode], [], "Chat App");
    const handlerFile = result.files.find((f) =>
      f.filename.endsWith("HandlechannelleaveunmountAction.ts"),
    );

    expect(handlerFile).toBeDefined();
    expect(handlerFile?.content).toContain("const emitChannelLeaveResult = await emitChannelLeave({});");
    expect(handlerFile?.content).toContain("const emitChannelLeaveResult2 = await emitChannelLeave({});");
  });
});
