import { describe, expect, it } from "vitest";
import { compileServiceNode, isServiceConnectedToWebSocket } from "../compileServiceNode";
import { compileWebPageNode } from "../compileWebPageNode";
import { generateWsListenersFile } from "../generators/wsListenerGenerator";
import { generateConfigFiles, resolveServiceRealtimeCapabilities } from "../generators/configGenerator";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";
import { createGraphNodeData } from "@/app/(canvas)/project/[projectId]/_components/GraphView/utils";

describe("Dedicated WebSocketNode + websocket pipeline step compilation", () => {
  const wsNode: BackendNode = {
    id: "ws-hub-1",
    type: "websocket",
    position: { x: 400, y: 100 },
    fractionalIndex: "a1",
    data: {
      label: "ChatRealtime",
      engine: "socket.io",
      attachMode: "attach",
      hostServiceNodeId: "svc-chat",
      serverConfig: {
        enabled: true,
        path: "/realtime",
        adapter: "redis",
        corsOrigin: "https://app.example.com",
        namespaces: ["/chat"],
      },
      emitters: [
        {
          id: "em-msg",
          name: "chat:message",
          action: "emit",
          namespace: "/chat",
          rooms: ["room-1"],
        },
        {
          id: "em-typing",
          name: "chat:typing",
          action: "emit",
          namespace: "/chat",
          rooms: ["room-1"],
        },
      ],
      listeners: [
        {
          id: "ls-ping",
          name: "client:typing",
          namespace: "/chat",
          listenerMode: "on",
        },
      ],
    },
  };

  const serviceNode: BackendNode = {
    id: "svc-chat",
    type: "service",
    position: { x: 100, y: 100 },
    fractionalIndex: "a0",
    data: {
      label: "Chat Service",
      port: "4010",
      techStack: "express",
    },
  };

  const epSendMessage: Endpoint & { nodeId: string } = {
    id: "ep-send",
    nodeId: "svc-chat",
    name: "/messages",
    type: "POST",
    pipelineSteps: [
      {
        id: "step-ws-msg",
        name: "Emit chat:message",
        type: "websocket",
        enabled: true,
        outputVariable: "emitMsgRes",
        websocketNodeId: "ws-hub-1",
        websocketResourceId: "em-msg",
        clientDeliveryTargetPageId: "page-chat",
        inputBindings: [{ argName: "text", source: { kind: "req_body", field: "text" } }],
      },
      {
        id: "step-ret-1",
        name: "Return 201",
        type: "return_response",
        enabled: true,
        statusCode: 201,
        inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "emitMsgRes" } }],
      },
    ],
  };

  const epTyping: Endpoint & { nodeId: string } = {
    id: "ep-typing",
    nodeId: "svc-chat",
    name: "/typing",
    type: "POST",
    pipelineSteps: [
      {
        id: "step-ws-typing",
        name: "Emit chat:typing",
        type: "websocket",
        enabled: true,
        outputVariable: "emitTypingRes",
        websocketNodeId: "ws-hub-1",
        websocketResourceId: "em-typing",
        clientDeliveryTargetPageId: "page-chat",
        inputBindings: [{ argName: "userId", source: { kind: "req_body", field: "userId" } }],
      },
      {
        id: "step-ret-2",
        name: "Return 200",
        type: "return_response",
        enabled: true,
        statusCode: 200,
        inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "emitTypingRes" } }],
      },
    ],
  };

  const allNodes: BackendNode[] = [serviceNode, wsNode];
  const allEdges: BackendEdge[] = [];

  it("detects WebSocket capabilities for services with `websocket` steps and attached WebSocketNode", () => {
    expect(
      isServiceConnectedToWebSocket(serviceNode, allNodes, allEdges, [epSendMessage, epTyping], []),
    ).toBe(true);

    const caps = resolveServiceRealtimeCapabilities(
      serviceNode,
      [epSendMessage, epTyping],
      [],
      allNodes,
      allEdges,
    );
    expect(caps.hasWs).toBe(true);
    expect(caps.hasSse).toBe(false);
  });

  it("initializes Socket.IO server ONCE across multiple endpoint `websocket` steps and includes Socket.IO deps", () => {
    const result = compileServiceNode(
      serviceNode,
      [epSendMessage, epTyping],
      [],
      allNodes,
      allEdges,
    );

    const indexFile = result.files.find((f) => f.filename === "src/index.ts")?.content || "";
    const wsLibFile = result.files.find((f) => f.filename === "src/lib/websocket.ts")?.content || "";
    const routesFiles = result.files.filter((f) => f.filename.startsWith("src/routes/"));

    // Only ONE initWebSocketServer(server) invocation in src/index.ts
    const initCallMatches = indexFile.match(/initWebSocketServer\(server\)/g) || [];
    expect(initCallMatches).toHaveLength(1);

    // Single Socket.IO server instance with node path and redis adapter support
    expect(wsLibFile).toContain('from "socket.io"');
    expect(wsLibFile).toContain("@socket.io/redis-adapter");
    expect(wsLibFile).toContain('path: "/realtime"');
    expect(wsLibFile).toContain('socket.on("client:typing"');

    // Multiple endpoints call wsBroadcast without re-initializing Server
    const combinedRoutes = routesFiles.map((f) => f.content).join("\n");
    expect(combinedRoutes).toContain("wsBroadcast");
    expect(combinedRoutes).not.toContain("new SocketIOServer(");

    // Package dependencies include socket.io + redis adapter
    const pkgConfigFiles = generateConfigFiles(
      serviceNode,
      "chat-service",
      "Chat Service",
      "4010",
      true,
      [epSendMessage, epTyping],
      [],
      allNodes,
      allEdges,
    );
    const pkgJson = JSON.parse(
      pkgConfigFiles.find((f) => f.filename === "package.json")?.content || "{}",
    );
    expect(pkgJson.dependencies["socket.io"]).toBeTruthy();
    expect(pkgJson.dependencies["@socket.io/redis-adapter"]).toBeTruthy();
  });

  it("compiles ServiceNode incoming webSocketListeners grouped by upstream server + namespace", () => {
    const workerService: BackendNode = {
      id: "svc-worker",
      type: "service",
      position: { x: 650, y: 100 },
      fractionalIndex: "a2",
      data: {
        label: "Analytics Worker",
        webSocketListeners: [
          {
            id: "l-1",
            name: "chat:message",
            websocketNodeId: "ws-hub-1",
            namespace: "/chat",
          },
          {
            id: "l-2",
            name: "chat:typing",
            websocketNodeId: "ws-hub-1",
            namespace: "/chat",
          },
        ],
      },
    };

    const file = generateWsListenersFile(workerService, [...allNodes, workerService], []);
    expect(file).not.toBeNull();
    expect(file!.filename).toBe("src/lib/wsListeners.ts");
    // Only one ioClient(...) connection opened for both listeners on the same server + namespace
    const ioConnectMatches = file!.content.match(/ioClient\(/g) || [];
    expect(ioConnectMatches).toHaveLength(1);
    expect(file!.content).toContain('.on("chat:message"');
    expect(file!.content).toContain('.on("chat:typing"');
  });

  it("compiles WebPage with ONE shared Socket.IO client connection across multiple `websocket` emitters", () => {
    const webPageNode: BackendNode = {
      id: "page-chat",
      type: "webPage",
      position: { x: 50, y: 300 },
      fractionalIndex: "a3",
      data: {
        label: "ChatRoom",
        appSlug: "chat-web",
      },
    };

    const compiled = compileWebPageNode(
      webPageNode,
      [epSendMessage, epTyping],
      [],
      [...allNodes, webPageNode],
      [],
      "ChatProject",
      [],
      "chat-web",
    );

    const pageFile =
      compiled.files.find((f) => f.filename.includes("page.tsx"))?.content || "";
    const pkgJson = JSON.parse(
      compiled.files.find((f) => f.filename === "package.json")?.content || "{}",
    );

    // One shared socket.io-client connection handles both events on /chat
    const clientConnectMatches = pageFile.match(/socket = ioClient\(/g) || [];
    expect(clientConnectMatches).toHaveLength(1);
    expect(pageFile).toContain('path: "/realtime"');
    expect(pageFile).toContain('socket.on("chat:message"');
    expect(pageFile).toContain('socket.on("chat:typing"');
    expect(pkgJson.dependencies["socket.io-client"]).toBeTruthy();
  });

  it("defaults new WebSocket nodes from createGraphNodeData to ws engine with Server (io) disabled", () => {
    const data = createGraphNodeData("websocket", "", []);
    expect(data.label).toBe("WebSocket");
    expect(data.engine).toBe("ws");
    expect(data.attachMode).toBe("attach");
    expect(data.serverConfig).toEqual({ enabled: false });
  });

  it("resolves emitter ${inputField} tokens in rooms/eventName from websocket step inputBindings", () => {
    const dynamicWsNode: BackendNode = {
      ...wsNode,
      id: "ws-hub-dyn",
      data: {
        ...wsNode.data,
        emitters: [
          {
            id: "em-dyn",
            name: "${eventName}",
            action: "emit",
            rooms: ["${roomId}"],
            payloadSchema: {
              id: "s-dyn",
              fields: [
                { id: "f1", name: "eventName", type: "string", required: true },
                { id: "f2", name: "roomId", type: "string", required: true },
                { id: "f3", name: "text", type: "string", required: true },
              ],
            },
          },
        ],
      },
    };

    const epDynamic: Endpoint & { nodeId: string } = {
      id: "ep-dyn",
      nodeId: "svc-chat",
      name: "/dynamic-emit",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-ws-dyn",
          name: "Emit Dynamic",
          type: "websocket",
          enabled: true,
          outputVariable: "emitDynRes",
          websocketNodeId: "ws-hub-dyn",
          websocketResourceId: "em-dyn",
          clientDeliveryTargetPageId: "page-chat",
          inputBindings: [
            { argName: "eventName", source: { kind: "req_body", field: "ev" } },
            { argName: "roomId", source: { kind: "req_body", field: "chatRoomId" } },
            { argName: "text", source: { kind: "req_body", field: "text" } },
          ],
        },
      ],
    };

    const result = compileServiceNode(
      serviceNode,
      [epDynamic],
      [],
      [serviceNode, dynamicWsNode],
      [],
    );
    const combinedRoutes = result.files
      .filter((f) => f.filename.startsWith("src/routes/"))
      .map((f) => f.content)
      .join("\n");

    expect(combinedRoutes).toContain("body.ev");
    expect(combinedRoutes).toContain("body.chatRoomId");
    expect(combinedRoutes).not.toContain("${roomId}");
    expect(combinedRoutes).not.toContain("${eventName}");
  });

  it("emits all configured eventNames from a multi-event WebSocket emitter", () => {
    const multiWsNode: BackendNode = {
      ...wsNode,
      id: "ws-hub-multi",
      data: {
        ...wsNode.data,
        emitters: [
          {
            id: "em-multi",
            name: "chat:message",
            eventNames: ["chat:message", "chat:audit"],
            action: "emit",
            rooms: ["room-1"],
          },
        ],
      },
    };

    const epMulti: Endpoint & { nodeId: string } = {
      id: "ep-multi",
      nodeId: "svc-chat",
      name: "/multi-emit",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-ws-multi",
          name: "Emit Multi",
          type: "websocket",
          enabled: true,
          outputVariable: "emitMultiRes",
          websocketNodeId: "ws-hub-multi",
          websocketResourceId: "em-multi",
          inputBindings: [{ argName: "text", source: { kind: "req_body", field: "text" } }],
        },
      ],
    };

    const result = compileServiceNode(
      serviceNode,
      [epMulti],
      [],
      [serviceNode, multiWsNode],
      [],
    );
    const combinedRoutes = result.files
      .filter((f) => f.filename.startsWith("src/routes/"))
      .map((f) => f.content)
      .join("\n");

    expect(combinedRoutes).toContain('"chat:message"');
    expect(combinedRoutes).toContain('"chat:audit"');
  });

  it("resolves emitter `input.<field>` references from step inputBindings", () => {
    const inputRefWsNode: BackendNode = {
      ...wsNode,
      id: "ws-hub-inputref",
      data: {
        ...wsNode.data,
        emitters: [
          {
            id: "em-inputref",
            name: "chat:message",
            action: "emit",
            rooms: ["input.roomId"],
            socketIo: {
              scope: "io",
              action: "emit",
              eventNames: ["chat:message"],
              rooms: ["input.roomId"],
              eventPayloads: {
                "chat:message": [
                  {
                    argName: "text",
                    source: { kind: "step_output", stepId: "input", field: "text" },
                  },
                ],
              },
            },
          },
        ],
      },
    };

    const epInputRef: Endpoint & { nodeId: string } = {
      id: "ep-inputref",
      nodeId: "svc-chat",
      name: "/input-ref",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-ws-inputref",
          name: "Emit InputRef",
          type: "websocket",
          enabled: true,
          outputVariable: "emitInputRefRes",
          websocketNodeId: "ws-hub-inputref",
          websocketResourceId: "em-inputref",
          inputBindings: [
            { argName: "roomId", source: { kind: "req_body", field: "chatRoomId" } },
            { argName: "text", source: { kind: "req_body", field: "bodyText" } },
          ],
        },
      ],
    };

    const result = compileServiceNode(
      serviceNode,
      [epInputRef],
      [],
      [serviceNode, inputRefWsNode],
      [],
    );
    const combinedRoutes = result.files
      .filter((f) => f.filename.startsWith("src/routes/"))
      .map((f) => f.content)
      .join("\n");

    expect(combinedRoutes).toContain("body.chatRoomId");
    expect(combinedRoutes).toContain("body.bodyText");
  });
});
