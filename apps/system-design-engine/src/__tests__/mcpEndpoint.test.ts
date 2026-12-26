import crypto from "node:crypto";
import http from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";

function parseMcpResponse(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed);
  }
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .filter(Boolean);
  if (dataLines.length === 0) {
    throw new Error(`Unexpected MCP response body: ${text}`);
  }
  return JSON.parse(dataLines[dataLines.length - 1]!);
}

function signJwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid: string,
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid }),
  ).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .sign("RSA-SHA256", Buffer.from(`${header}.${body}`, "utf8"), privateKey)
    .toString("base64url");
  return `${header}.${body}.${signature}`;
}

async function startServer(
  handler: http.RequestListener,
): Promise<{ server: http.Server; baseUrl: string }> {
  return await new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr !== "object") {
        throw new Error("Failed to bind server");
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function stopServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("MCP /mcp HTTP endpoint", () => {
  let appServer: http.Server;
  let appBaseUrl: string;
  let mockConvexServer: http.Server;
  let mockConvexUrl: string;
  let mockJwksServer: http.Server;
  let mockJwksUrl: string;

  let privateKey: crypto.KeyObject;
  const kid = "test-kid-1";

  const convexCalls: Array<{ path: string; args: Record<string, unknown>; auth?: string }> = [];

  const prevEnv = {
    CONVEX_URL: process.env.CONVEX_URL,
    JWT_JWKS_URL: process.env.JWT_JWKS_URL,
    ALLOW_UNAUTHENTICATED: process.env.ALLOW_UNAUTHENTICATED,
  };

  beforeAll(async () => {
    const keyPair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    privateKey = keyPair.privateKey;
    const jwk = keyPair.publicKey.export({ format: "jwk" }) as Record<string, unknown>;
    jwk.kid = kid;
    jwk.alg = "RS256";
    jwk.use = "sig";

    const jwksStarted = await startServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    mockJwksServer = jwksStarted.server;
    mockJwksUrl = `${jwksStarted.baseUrl}/jwks`;

    const convexStarted = await startServer((req, res) => {
      let rawBody = "";
      req.on("data", (chunk) => {
        rawBody += chunk;
      });
      req.on("end", () => {
        const parsed = JSON.parse(rawBody || "{}") as {
          path: string;
          args: Record<string, unknown> | Array<Record<string, unknown>>;
        };
        const normalizedArgs = Array.isArray(parsed.args)
          ? (parsed.args[0] ?? {})
          : parsed.args;
        convexCalls.push({
          path: parsed.path,
          args: normalizedArgs,
          auth: req.headers.authorization,
        });

        res.writeHead(200, { "Content-Type": "application/json" });
        if (parsed.path === "api_keys:validate") {
          if (normalizedArgs.key === "sk_live_bound_user1") {
            res.end(
              JSON.stringify({
                status: "success",
                value: {
                  userId: "user_1",
                  keyId: "key_1",
                  projectId: "proj_bound_1",
                },
              }),
            );
            return;
          }
          if (normalizedArgs.key === "sk_live_bound_user2") {
            res.end(
              JSON.stringify({
                status: "success",
                value: {
                  userId: "user_2",
                  keyId: "key_2",
                  projectId: "proj_bound_2",
                },
              }),
            );
            return;
          }
          res.end(JSON.stringify({ status: "success", value: null }));
          return;
        }

        if (
          parsed.path === "canvas:getBackendElementsByApiKey" ||
          parsed.path === "canvas:getBackendElements"
        ) {
          res.end(
            JSON.stringify({
              status: "success",
              value: {
                nodes: [
                  {
                    nodeId: "svc-auth",
                    type: "service",
                    position: { x: 0, y: 0 },
                    data: {
                      label: "Auth Service",
                      description: "Handles user authentication",
                    },
                  },
                ],
                edges: [],
                endpoints: [],
                events: [],
                testCases: [],
              },
            }),
          );
          return;
        }

        if (parsed.path === "api_keys:runMcpQuery") {
          const innerPath = String(normalizedArgs.path || "");
          if (innerPath === "canvas:getBackendElements") {
            res.end(
              JSON.stringify({
                status: "success",
                value: {
                  nodes: [
                    {
                      nodeId: "svc-auth",
                      type: "service",
                      position: { x: 0, y: 0 },
                      data: {
                        label: "Auth Service",
                        description: "Handles user authentication",
                      },
                    },
                  ],
                  edges: [],
                  endpoints: [],
                  events: [],
                  testCases: [],
                },
              }),
            );
            return;
          }
          if (innerPath === "canvas:getCanvasRevision") {
            res.end(JSON.stringify({ status: "success", value: { revision: 1 } }));
            return;
          }
          res.end(JSON.stringify({ status: "success", value: null }));
          return;
        }

        if (parsed.path === "api_keys:runMcpMutation") {
          res.end(JSON.stringify({ status: "success", value: { ok: true } }));
          return;
        }

        res.end(JSON.stringify({ status: "error", errorMessage: `Unknown path ${parsed.path}` }));
      });
    });
    mockConvexServer = convexStarted.server;
    mockConvexUrl = convexStarted.baseUrl;

    const appStarted = await startServer(app);
    appServer = appStarted.server;
    appBaseUrl = appStarted.baseUrl;

    process.env.CONVEX_URL = mockConvexUrl;
    process.env.JWT_JWKS_URL = mockJwksUrl;
    process.env.ALLOW_UNAUTHENTICATED = "false";
  });

  afterAll(async () => {
    process.env.CONVEX_URL = prevEnv.CONVEX_URL;
    process.env.JWT_JWKS_URL = prevEnv.JWT_JWKS_URL;
    process.env.ALLOW_UNAUTHENTICATED = prevEnv.ALLOW_UNAUTHENTICATED;

    await Promise.all([
      stopServer(appServer),
      stopServer(mockConvexServer),
      stopServer(mockJwksServer),
    ]);
  });

  beforeEach(() => {
    convexCalls.length = 0;
    process.env.ALLOW_UNAUTHENTICATED = "false";
  });

  async function mcpPost(
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return fetch(`${appBaseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  it("rejects unauthenticated requests and forged JWTs with 401", async () => {
    const noAuthRes = await mcpPost({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      },
    });
    expect(noAuthRes.status).toBe(401);

    const fakeJwt = [
      Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: "user_forged" })).toString("base64url"),
      "invalidsignature",
    ].join(".");

    const forgedRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
      },
      { Authorization: `Bearer ${fakeJwt}` },
    );
    expect(forgedRes.status).toBe(401);
  });

  it("supports project-bound API keys, tool calls via getBackendElementsByApiKey, session isolation, and DELETE cleanup", async () => {
    const initRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1" },
    );

    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id");
    expect(sessionId).toBeTruthy();

    // Send initialized notification
    const notifRes = await mcpPost(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(notifRes.status).toBe(202);

    // tools/list should omit projectId because API key is project-bound
    const listRes = await mcpPost(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(listRes.status).toBe(200);
    const listData = parseMcpResponse(await listRes.text()) as {
      result: { tools: Array<{ name: string; inputSchema: { properties?: Record<string, unknown> } }> };
    };
    const toolNames = listData.result.tools.map((t) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        "get_system_design_context",
        "traverse_architecture_graph",
        "search_architecture_nodes",
        "inspect_canvas_graph",
        "upsert_service",
        "upsert_web_page",
        "patch_node_data",
        "remove_graph_element",
        "connect_service_call_edge",
        "run_canvas_architect",
        "run_studio_design_pipeline",
        "run_page_code_editor",
        "generate_code",
        "generate_cache_config",
        "get_model_info",
        "get_ai_usage",
      ]),
    );
    expect(toolNames.length).toBeGreaterThan(70);
    expect(listData.result.tools[0]?.inputSchema.properties?.projectId).toBeUndefined();

    // Mutation tool (patch_node_data) should execute via api_keys:runMcpQuery & runMcpMutation
    const patchRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "patch_node_data",
          arguments: {
            nodeId: "svc-auth",
            dataPatch: { description: "Updated via MCP" },
          },
        },
      },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(patchRes.status).toBe(200);
    const patchData = parseMcpResponse(await patchRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(patchData.result.isError).toBeFalsy();
    const mcpMut = convexCalls.find((c) => c.path === "api_keys:runMcpMutation");
    expect(mcpMut?.args).toMatchObject({
      apiKey: "sk_live_bound_user1",
      path: "canvas:patchNodeData",
    });

    // get_model_info tool should return engine model configuration
    const modelRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: { name: "get_model_info", arguments: {} },
      },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(modelRes.status).toBe(200);
    const modelData = parseMcpResponse(await modelRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(modelData.result.isError).toBeFalsy();
    expect(JSON.parse(modelData.result.content[0]!.text)).toHaveProperty("provider");

    // tools/call should query canvas:getBackendElementsByApiKey and return Auth Service
    const callRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_system_design_context", arguments: {} },
      },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(callRes.status).toBe(200);
    const callData = parseMcpResponse(await callRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(callData.result.isError).toBeFalsy();
    expect(callData.result.content[0]?.text).toContain("Auth Service");

    const apiKeyQuery = convexCalls.find(
      (c) => c.path === "canvas:getBackendElementsByApiKey",
    );
    expect(apiKeyQuery?.args).toEqual({
      apiKey: "sk_live_bound_user1",
      projectId: "proj_bound_1",
    });

    // Different user cannot reuse sessionId
    const hijackRes = await mcpPost(
      { jsonrpc: "2.0", id: 4, method: "tools/list" },
      {
        Authorization: "Bearer sk_live_bound_user2",
        "mcp-session-id": sessionId!,
      },
    );
    expect(hijackRes.status).toBe(403);

    // Mismatched x-project-id on initialize returns 403
    const mismatchRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "x-project-id": "proj_other",
      },
    );
    expect(mismatchRes.status).toBe(403);

    // DELETE terminates session
    const deleteRes = await fetch(`${appBaseUrl}/mcp`, {
      method: "DELETE",
      headers: {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    });
    expect(deleteRes.status).toBe(200);

    const afterDeleteRes = await mcpPost(
      { jsonrpc: "2.0", id: 6, method: "tools/list" },
      {
        Authorization: "Bearer sk_live_bound_user1",
        "mcp-session-id": sessionId!,
      },
    );
    expect(afterDeleteRes.status).toBe(404);
  });

  it("accepts JWKS-verified JWTs and exposes projectId parameter unless x-project-id is supplied", async () => {
    const token = signJwt(
      { sub: "user_jwt_1", exp: Math.floor(Date.now() / 1000) + 300 },
      privateKey,
      kid,
    );

    const initRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "jwt-client", version: "1.0.0" },
        },
      },
      { Authorization: `Bearer ${token}` },
    );
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id")!;

    await mcpPost(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { Authorization: `Bearer ${token}`, "mcp-session-id": sessionId },
    );

    const listRes = await mcpPost(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { Authorization: `Bearer ${token}`, "mcp-session-id": sessionId },
    );
    const listData = parseMcpResponse(await listRes.text()) as {
      result: { tools: Array<{ inputSchema: { properties?: Record<string, unknown> } }> };
    };
    expect(listData.result.tools[0]?.inputSchema.properties?.projectId).toBeDefined();

    const callRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "get_system_design_context",
          arguments: { projectId: "proj_from_arg" },
        },
      },
      { Authorization: `Bearer ${token}`, "mcp-session-id": sessionId },
    );
    expect(callRes.status).toBe(200);
    const callData = parseMcpResponse(await callRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(callData.result.isError).toBeFalsy();
    expect(callData.result.content[0]?.text).toContain("Auth Service");
    const jwtQuery = convexCalls.find((c) => c.path === "canvas:getBackendElements");
    expect(jwtQuery?.args).toEqual({ projectId: "proj_from_arg" });
    expect(jwtQuery?.auth).toBe(`Bearer ${token}`);
  });
});
