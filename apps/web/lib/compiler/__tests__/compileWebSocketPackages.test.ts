import { describe, expect, it } from "vitest";
import { compileMonorepo } from "../compileMonorepo";
import { BackendEdge, BackendNode } from "@/types/canvas";
import { Endpoint } from "@workspace/canvas/types";

describe("WebSocketNode monorepo split into packages/<ws>-server and packages/<ws>-client", () => {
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
          payloadSchema: {
            id: "payload1",
            fields: [{ id: "12", name: "text", type: "string", required: true }],
          },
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
      clientEmitters: [
        {
          id: "cem-send",
          name: "client:sendMessage",
          action: "emit",
          namespace: "/chat",
          payloadSchema: {
            id: "payload",
            fields: [{ id: "12", name: "text", type: "string", required: true }],
          },
        },
      ],
    },
  };

  const chatService: BackendNode = {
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

  const analyticsService: BackendNode = {
    id: "svc-analytics",
    type: "service",
    position: { x: 700, y: 100 },
    fractionalIndex: "a2",
    data: {
      label: "Analytics Worker",
      port: "4020",
      techStack: "express",
      webSocketListeners: [
        {
          id: "l-1",
          name: "chat:message",
          websocketNodeId: "ws-hub-1",
          namespace: "/chat",
        },
      ],
    },
  };

  const webAppNode: BackendNode = {
    id: "webapp-1",
    type: "webApp",
    position: { x: 0, y: 300 },
    fractionalIndex: "a2b",
    data: {
      label: "Chat Web",
      appSlug: "chat-web",
    },
  };

  const webPage: BackendNode = {
    id: "page-chat",
    type: "webPage",
    position: { x: 100, y: 300 },
    fractionalIndex: "a3",
    data: {
      label: "ChatPage",
      appSlug: "chat-web",
      sections: [
        {
          id: "sec-1",
          name: "ChatBox",
          actions: [
            {
              id: "act-send",
              name: "Send Message",
              event: "click",
              actionSteps: [
                {
                  id: "fstep-1",
                  order: 0,
                  name: "Emit sendMessage",
                  type: "websocket_emit",
                  websocketNodeId: "ws-hub-1",
                  websocketEmitterId: "cem-send",
                  websocketEmitterName: "client:sendMessage",
                },
              ],
            },
          ],
        },
      ],
    },
  };

  const endpoints: (Endpoint & { nodeId: string })[] = [
    {
      id: "ep-send",
      nodeId: "svc-chat",
      name: "/messages",
      type: "POST",
      pipelineSteps: [
        {
          id: "step-ws-msg",
          name: "Emit chat:message",
          type: "websocket_emit",
          enabled: true,
          websocketNodeId: "ws-hub-1",
          websocketResourceId: "em-msg",
          inputBindings: [
            { argName: "text", source: { kind: "req_body", field: "text" } },
          ],
        },
      ],
    },
  ];

  const allNodes: BackendNode[] = [wsNode, chatService, analyticsService, webAppNode, webPage];
  const allEdges: BackendEdge[] = [
    {
      id: "edge-webapp-page",
      source: "webapp-1",
      target: "page-chat",
      sourceHandle: "public-out",
      targetHandle: "public-in",
      fractionalIndex: "a0",
      type: "connection"
    },
  ];

  it("emits separate -server and -client packages and wires only the needed package into each app", () => {
    const result = compileMonorepo(allNodes, endpoints, [], allEdges);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));

    // 1. Both packages exist under packages/
    const pkgFiles = Array.from(byName.keys()).filter((k) => k.startsWith("packages/"));
    expect(pkgFiles.some((k) => k.includes("-server/package.json"))).toBe(true);
    const serverPkgPath = pkgFiles.find((k) => k.endsWith("-server/package.json"))!;
    const clientPkgPath = pkgFiles.find((k) => k.endsWith("-client/package.json"))!;
    expect(serverPkgPath).toBe("packages/chat-realtime-server/package.json");
    expect(clientPkgPath).toBe("packages/chat-realtime-client/package.json");
    const serverPkg = JSON.parse(byName.get(serverPkgPath) || "{}");
    expect(serverPkg.name).toBe("@workspace/chat-realtime-server");
    expect(serverPkg.dependencies["socket.io"]).toBeTruthy();
    expect(serverPkg.dependencies["@socket.io/redis-adapter"]).toBeTruthy();
    expect(serverPkg.dependencies["socket.io-client"]).toBeUndefined();

    const clientPkg = JSON.parse(byName.get(clientPkgPath) || "{}");
    expect(clientPkg.name).toBe("@workspace/chat-realtime-client");
    expect(clientPkg.dependencies["socket.io-client"]).toBeTruthy();
    expect(clientPkg.dependencies["socket.io"]).toBeUndefined();

    // 2. Root tsconfig.json references both packages
    const rootTsconfig = JSON.parse(byName.get("tsconfig.json") || "{}");
    const refPaths = (rootTsconfig.references || []).map((r: { path: string }) => r.path);
    expect(refPaths).toContain("packages/chat-realtime-server");
    expect(refPaths).toContain("packages/chat-realtime-client");

    // 3. Host service imports -server, not -client, and does not duplicate src/lib/websocket.ts
    const hostPkg = JSON.parse(byName.get("apps/chat-service/package.json") || "{}");
    expect(hostPkg.dependencies["@workspace/chat-realtime-server"]).toBe("workspace:*");
    expect(hostPkg.dependencies["@workspace/chat-realtime-client"]).toBeUndefined();
    expect(hostPkg.dependencies["socket.io"]).toBeUndefined();
    expect(byName.get("apps/chat-service/src/lib/websocket.ts")).toBeUndefined();
    expect(byName.get("apps/chat-service/src/index.ts")).toContain(
      'from "@workspace/chat-realtime-server"',
    );
    expect(byName.get("apps/chat-service/src/lib/wsEmitters.ts")).toContain(
      'from "@workspace/chat-realtime-server"',
    );

    // 4. Remote analytics service imports -client, not -server
    const workerPkg = JSON.parse(byName.get("apps/analytics-worker/package.json") || "{}");
    expect(workerPkg.dependencies["@workspace/chat-realtime-client"]).toBe("workspace:*");
    expect(workerPkg.dependencies["@workspace/chat-realtime-server"]).toBeUndefined();
    expect(workerPkg.dependencies["socket.io"]).toBeUndefined();
    expect(byName.get("apps/analytics-worker/src/lib/wsListeners.ts")).toContain(
      'from "@workspace/chat-realtime-client"',
    );

    // 5. Frontend Next.js web app imports -client, never -server or socket.io
    const webFolder = result.webClients?.[0]?.folderName || "web-app";
    const webPkg = JSON.parse(byName.get(`apps/${webFolder}/package.json`) || "{}");
    expect(webPkg.dependencies["@workspace/chat-realtime-client"]).toBe("workspace:*");
    expect(webPkg.dependencies["@workspace/chat-realtime-server"]).toBeUndefined();
    expect(webPkg.dependencies["socket.io"]).toBeUndefined();
    expect(byName.get(`apps/${webFolder}/lib/ws-emitters.ts`)).toContain(
      'from "@workspace/chat-realtime-client"',
    );
  });

  it("generates DOM-safe browser.ts (without ws.once) and Node-safe node.ts for native ws engine", () => {
    const rawWsNode: BackendNode = {
      id: "ws-raw-1",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a4",
      data: {
        label: "WebSocket",
        engine: "ws",
        attachMode: "standalone",
        port: "8085",
        clientEmitters: [
          {
            id: "cem-raw",
            name: "ping",
            action: "emit",
          },
        ],
      },
    };

    const result = compileMonorepo([rawWsNode], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));

    const browserTs = byName.get("packages/web-socket-client/src/browser.ts") || "";
    const nodeTs = byName.get("packages/web-socket-client/src/node.ts") || "";

    expect(browserTs).toContain("ws.addEventListener");
    expect(browserTs).not.toContain("ws.once(");

    expect(nodeTs).toContain('import WebSocket from "ws";');
    expect(nodeTs).toContain('ws.once("open"');
    expect(nodeTs).toContain('ws.once("error"');
  });

  it("generates wsListeners.ts using getClient from workspace ws client package for raw ws engine", () => {
    const rawWsNode: BackendNode = {
      id: "ws-raw-1",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a4",
      data: {
        label: "WebSocket",
        engine: "ws",
        attachMode: "standalone",
        port: "3001",
      },
    };

    const listenerService: BackendNode = {
      id: "svc-listener",
      type: "service",
      position: { x: 100, y: 100 },
      fractionalIndex: "a1",
      data: {
        label: "Service",
        port: "3000",
        webSocketListeners: [
          {
            id: "wsl-demo",
            name: "demo",
            websocketNodeId: "ws-raw-1",
          },
        ],
      },
    };

    const result = compileMonorepo([listenerService, rawWsNode], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));
    const listenersTs = byName.get("apps/service/src/lib/wsListeners.ts") || "";

    expect(listenersTs).toContain(
      'import { getClient as getPkgWs1Client, disconnectAllClients as disconnectPkgWs1Clients } from "@workspace/web-socket-client";',
    );
    expect(listenersTs).toContain("const wsClient1 = getPkgWs1Client(url1);");
    expect(listenersTs).toContain('wsClient1.on("message", (raw) => {');
    expect(listenersTs).toContain("disconnectPkgWs1Clients();");
    expect(listenersTs).not.toContain("new WebSocket(");
    expect(listenersTs).not.toContain("activeRawWsClients");
    expect(listenersTs).not.toContain("WebSocket.RawData");
  });

  it("compiles io(url, options) lifecycle, connect, connect_error, and custom listeners into socket.io client package", () => {
    const sioNode: BackendNode = {
      id: "ws-sio-init",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a5",
      data: {
        label: "ApiRealtime",
        engine: "socket.io",
        attachMode: "standalone",
        port: "4100",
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
                path: "/realtime",
                autoConnect: false,
                authBindings: { token: "auth.token" },
                events: ["connect", "connect_error"],
                managerEvents: ["reconnect_error"],
                listeners: [{ event: "status:update", mode: "on" }],
              },
            },
          },
        ],
      },
    };

    const result = compileMonorepo([sioNode], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));
    const clientIndex = byName.get("packages/api-realtime-client/src/index.ts") || "";

    expect(clientIndex).toContain('path: "/realtime"');
    expect(clientIndex).toContain("autoConnect: false");
    expect(clientIndex).toContain('auth: { "token": "auth.token" }');
    expect(clientIndex).toContain('socket.on("connect", () => {');
    expect(clientIndex).toContain('console.log("[Socket.IO] Connected:", socket.id);');
    expect(clientIndex).toContain('socket.on("connect_error", (error) => {');
    expect(clientIndex).toContain('console.error("[Socket.IO] Connection failed:", error.message);');
    expect(clientIndex).toContain('socket.on("status:update", (payload: unknown) => {');
    expect(clientIndex).toContain('socket.io.on("reconnect_error", (error) => {');
    expect(clientIndex).toContain("onConnect?: (socket: Socket) => void;");
    expect(clientIndex).toContain("onError?: (error: Error) => void;");
  });

  it("compiles clientListeners io Manager events into socket.io client package and wsListeners.ts", () => {
    const sioNode: BackendNode = {
      id: "ws-sio-mgr",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a6",
      data: {
        label: "MgrRealtime",
        engine: "socket.io",
        attachMode: "standalone",
        port: "4200",
        clientListeners: [
          {
            id: "cl-reconn",
            name: "On Reconnect Attempt",
            eventName: "reconnect_attempt",
            listenerMode: "reconnect_attempt",
          },
          {
            id: "cl-io-once",
            name: "On Manager Open Once",
            eventName: "open",
            listenerMode: "ioOnce",
          },
        ],
      },
    };

    const listenerService: BackendNode = {
      id: "svc-mgr-listener",
      type: "service",
      position: { x: 100, y: 100 },
      fractionalIndex: "a7",
      data: {
        label: "Worker",
        port: "4210",
        techStack: "express",
        webSocketListeners: [
          {
            id: "wsl-reconn",
            name: "reconnect_attempt",
            websocketNodeId: "ws-sio-mgr",
            listenerMode: "reconnect_attempt",
          },
          {
            id: "wsl-io-once",
            name: "open",
            websocketNodeId: "ws-sio-mgr",
            listenerMode: "ioOnce",
          },
        ],
      },
    };

    const result = compileMonorepo([sioNode, listenerService], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));
    const clientIndex = byName.get("packages/mgr-realtime-client/src/index.ts") || "";
    const wsListenersTs = byName.get("apps/worker/src/lib/wsListeners.ts") || "";

    expect(clientIndex).toContain("export function subscribeManagerEvent(");
    expect(clientIndex).toContain('socket.io.on("reconnect_attempt", (attempt) => {');
    expect(clientIndex).toContain('socket.io.once("open", (...args: unknown[]) => {');

    expect(wsListenersTs).toContain('wsClient1.io.on("reconnect_attempt", (payload?: unknown) => {');
    expect(wsListenersTs).toContain('wsClient1.io.once("open", (payload?: unknown) => {');
  });

  it("decouples emitter titles from eventNames and compiles io() init connection even when node engine defaulted to ws", () => {
    const wsNode: BackendNode = {
      id: "ws-decoupled",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a8",
      data: {
        label: "DecoupledRealtime",
        engine: "ws",
        attachMode: "standalone",
        port: "4300",
        emitters: [
          {
            id: "em-broadcast",
            name: "Broadcast Chat Message",
            eventNames: ["chat.message"],
            action: "emit",
            payloadSchema: {
              id: "ps-bcast",
              fields: [{ id: "f1", name: "text", type: "string", required: true }],
            },
          },
          {
            id: "em-multi",
            name: "Notify All",
            eventNames: ["order.created", "audit.logged"],
            action: "emit",
          },
        ],
        clientEmitters: [
          {
            id: "cem-init",
            name: "init connection",
            action: "io",
            socketIo: {
              scope: "client",
              action: "io",
              client: {
                urlOverride: "http://localhost:4300",
              },
            },
          },
          {
            id: "cem-send",
            name: "Send Chat Message",
            eventNames: ["chat.send"],
            action: "emit",
            payloadSchema: {
              id: "ps-send",
              fields: [{ id: "f2", name: "body", type: "string", required: true }],
            },
          },
        ],
      },
    };

    const result = compileMonorepo([wsNode], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));

    const serverEmitters =
      byName.get("packages/decoupled-realtime-server/src/emitters.ts") || "";
    const clientIndex =
      byName.get("packages/decoupled-realtime-client/src/index.ts") || "";

    // Server emitters: function names use title, wire events use decoupled eventNames
    expect(serverEmitters).toContain("export async function emitBroadcastChatMessage(");
    expect(serverEmitters).toContain('wsBroadcast("chat.message"');
    expect(serverEmitters).toContain('return { emitted: true, event: "chat.message" };');
    expect(serverEmitters).not.toContain('wsBroadcast("Broadcast Chat Message"');

    expect(serverEmitters).toContain("export async function emitNotifyAll(");
    expect(serverEmitters).toContain('wsBroadcast("order.created"');
    expect(serverEmitters).toContain('wsBroadcast("audit.logged"');
    expect(serverEmitters).not.toContain('wsBroadcast("Notify All"');

    // Client package: promoted to socket.io because of action: "io", init connection uses getClient -> io(), never emits "init connection"
    expect(clientIndex).toContain('import { io, Socket } from "socket.io-client";');
    expect(clientIndex).toContain("export async function emitInitConnection(");
    expect(clientIndex).toContain("): Promise<Socket> {");
    expect(clientIndex).not.toContain('event: "init connection"');
    expect(clientIndex).not.toContain('client.emit("init connection"');
    expect(clientIndex).not.toContain("ws.send(");

    // Client emitters use title for function name and decoupled eventNames for wire event
    expect(clientIndex).toContain("export async function emitSendChatMessage(");
    expect(clientIndex).toContain('client.emit("chat.send", payload);');
    expect(clientIndex).toContain('return { emitted: true, event: "chat.send" };');
    expect(clientIndex).not.toContain('client.emit("Send Chat Message"');
  });

  it("handles raw ws lifecycle actions and decoupled eventNames without sending title as event", () => {
    const rawWsNode: BackendNode = {
      id: "ws-raw-decoupled",
      type: "websocket",
      position: { x: 400, y: 100 },
      fractionalIndex: "a9",
      data: {
        label: "RawDecoupled",
        engine: "ws",
        attachMode: "standalone",
        port: "8088",
        clientEmitters: [
          {
            id: "cem-open",
            name: "init raw connection",
            action: "connect",
          },
          {
            id: "cem-close",
            name: "close raw connection",
            action: "disconnect",
          },
          {
            id: "cem-msg",
            name: "Send Ping",
            eventNames: ["ping.event"],
            action: "emit",
          },
        ],
      },
    };

    const result = compileMonorepo([rawWsNode], [], [], []);
    const byName = new Map(result.files.map((f) => [f.filename, f.content]));
    const browserTs = byName.get("packages/raw-decoupled-client/src/browser.ts") || "";

    expect(browserTs).toContain("export async function emitInitRawConnection(");
    expect(browserTs).toContain("return await ensureConnected(options?.url ?? undefined);");
    expect(browserTs).toContain("export async function emitCloseRawConnection()");
    expect(browserTs).toContain("disconnectAllClients();");
    expect(browserTs).not.toContain('"init raw connection"');
    expect(browserTs).not.toContain('"close raw connection"');

    expect(browserTs).toContain("export async function emitSendPing(");
    expect(browserTs).toContain('ws.send(JSON.stringify({ event: "ping.event", room, data: payload }));');
    expect(browserTs).not.toContain('"Send Ping"');
  });
});
