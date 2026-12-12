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
            fields: [{ name: "text", type: "string", required: true }],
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
            fields: [{ name: "text", type: "string", required: true }],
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
    const webFolder = result.webClients[0]?.folderName || "web-app";
    const webPkg = JSON.parse(byName.get(`apps/${webFolder}/package.json`) || "{}");
    expect(webPkg.dependencies["@workspace/chat-realtime-client"]).toBe("workspace:*");
    expect(webPkg.dependencies["@workspace/chat-realtime-server"]).toBeUndefined();
    expect(webPkg.dependencies["socket.io"]).toBeUndefined();
    expect(byName.get(`apps/${webFolder}/lib/ws-emitters.ts`)).toContain(
      'from "@workspace/chat-realtime-client"',
    );
  });
});
