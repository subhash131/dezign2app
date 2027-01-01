import crypto from "node:crypto";
import http from "node:http";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { resetJwksCache } from "../middleware/auth";
import { safeToolDefinitionSchema } from "@workspace/backend/schema/validators/langgraph";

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
  const dynamicLangGraphNodes = new Map<string, Record<string, unknown>>();
  const dynamicOtherNodes = new Map<string, Record<string, unknown>>();
  const dynamicLangGraphBundles = new Map<string, Record<string, unknown>>();
  let jwksFailuresRemaining = 0;
  let jwksFetchCount = 0;
  let validateFailuresRemaining = 0;
  let validateNetworkDropsRemaining = 0;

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
      jwksFetchCount++;
      if (jwksFailuresRemaining > 0) {
        jwksFailuresRemaining--;
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "JWKS temporarily unavailable" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ keys: [jwk] }));
    });
    mockJwksServer = jwksStarted.server;
    mockJwksUrl = `${jwksStarted.baseUrl}/jwks`;

    const convexStarted = await startServer((req, res) => {
      if (validateNetworkDropsRemaining > 0) {
        validateNetworkDropsRemaining--;
        req.socket.destroy();
        return;
      }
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

        if (parsed.path === "api_keys:validate" && validateFailuresRemaining > 0) {
          validateFailuresRemaining--;
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "error", errorMessage: "Transient Convex 503" }));
          return;
        }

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
          if (
            innerPath === "canvas:getBackendElements" ||
            innerPath === "canvas:getTargetedBackendElements"
          ) {
            const hydratedLgNodes = Array.from(dynamicLangGraphNodes.values()).map((n) => {
              const nodeId = String(n.nodeId);
              const b = dynamicLangGraphBundles.get(nodeId) as
                | {
                    graph?: Record<string, unknown>;
                    tools?: Array<Record<string, unknown>>;
                    steps?: Array<Record<string, unknown>>;
                    edges?: Array<Record<string, unknown>>;
                    resources?: Array<{ kind: string; payload: Record<string, unknown> }>;
                  }
                | undefined;
              if (!b) return n;
              const resources = b.resources || [];
              return {
                ...n,
                data: {
                  ...(n.data as Record<string, unknown>),
                  ...(b.graph || {}),
                  toolDefinitions: b.tools || [],
                  graphSteps: (b.steps || []).map((s) => ({ ...s, id: s.stepId })),
                  graphEdges: (b.edges || []).map((e) => ({ ...e, id: e.edgeId })),
                  customLlmNodes: resources.filter((r) => r.kind === "llm").map((r) => r.payload.llm),
                  customLlmRefNodes: resources.filter((r) => r.kind === "llm_ref").map((r) => r.payload.llmRef),
                  customToolRefNodes: resources.filter((r) => r.kind === "tool_ref").map((r) => r.payload.toolRef),
                  customMiddlewareRefNodes: resources
                    .filter((r) => r.kind === "middleware_ref")
                    .map((r) => r.payload.middlewareRef),
                },
              };
            });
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
                    {
                      nodeId: "ent-orders",
                      type: "entity",
                      position: { x: 0, y: 200 },
                      data: {
                        label: "orders",
                        tableName: "orders",
                        databaseId: "db-1",
                        dbType: "relational",
                        columns: [{ name: "id", type: "uuid", isPrimaryKey: true }],
                      },
                    },
                    ...Array.from(dynamicOtherNodes.values()),
                    ...hydratedLgNodes,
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
          const innerPath = String(normalizedArgs.path || "");
          const innerArgs = (normalizedArgs.args || {}) as Record<string, unknown>;
          if (innerPath === "canvas:upsertBackendNode") {
            const record = {
              nodeId: innerArgs.nodeId,
              type: innerArgs.type,
              position: innerArgs.position,
              data: innerArgs.data,
            };
            if (innerArgs.type === "langgraph") {
              dynamicLangGraphNodes.set(String(innerArgs.nodeId), record);
            } else {
              dynamicOtherNodes.set(String(innerArgs.nodeId), record);
            }
          } else if (innerPath === "langgraph:syncLangGraphStudioState") {
            dynamicLangGraphBundles.set(String(innerArgs.nodeId), innerArgs);
          }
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
    dynamicLangGraphNodes.clear();
    dynamicLangGraphBundles.clear();
    jwksFailuresRemaining = 0;
    jwksFetchCount = 0;
    validateFailuresRemaining = 0;
    validateNetworkDropsRemaining = 0;
    resetJwksCache();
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

  it("adds and appends pipelineSteps to LangGraphCanvasToolNode via upsert_langgraph_studio_graph and upsert_langgraph_tool_pipeline_steps over MCP", async () => {
    const initRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "lg-tool-client", version: "1.0.0" },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1" },
    );
    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get("mcp-session-id")!;

    await mcpPost(
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );

    const listRes = await mcpPost(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const listData = parseMcpResponse(await listRes.text()) as {
      result: { tools: Array<{ name: string }> };
    };
    expect(listData.result.tools.map((t) => t.name)).toContain(
      "upsert_langgraph_tool_pipeline_steps",
    );

    // 1. Create a LangGraph node with 2 tools
    const createRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "upsert_langgraph_agent",
          arguments: {
            label: "Order Copilot",
            checkpointer: "memory",
            toolDefinitions: [
              { id: "tool_order", name: "lookup_order", description: "Lookup order" },
              { id: "tool_other", name: "ping", description: "Ping" },
            ],
            graphSteps: [
              { id: "step_llm", name: "Agent", type: "llm_call", tools: ["tool_order", "tool_other"] },
            ],
          },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const createData = parseMcpResponse(await createRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(createData.result.isError).toBeFalsy();
    const lgNodeId = JSON.parse(createData.result.content[0]!.text).nodeId as string;

    // 2. Add db_operation pipeline step via upsert_langgraph_studio_graph without manual IDs
    const studioRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "upsert_langgraph_studio_graph",
          arguments: {
            nodeId: lgNodeId,
            toolDefinitions: [
              {
                id: "tool_order",
                name: "lookup_order",
                description: "Lookup order",
                inputFields: [{ name: "orderId", type: "string" }],
                pipelineSteps: [
                  {
                    name: "fetchOrder",
                    type: "db_operation",
                    tableNodeId: "ent-orders",
                    operationId: "findOrderById",
                    outputVariable: "orderRow",
                    inputBindings: [
                      { argName: "id", source: { kind: "input", field: "orderId" } },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const studioData = parseMcpResponse(await studioRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(studioData.result.isError).toBeFalsy();
    expect(JSON.parse(studioData.result.content[0]!.text)).toMatchObject({
      ok: true,
      toolDefinitionCount: 2,
    });

    // 3. Append a transformer step & returnBinding via upsert_langgraph_tool_pipeline_steps
    const appendRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "upsert_langgraph_tool_pipeline_steps",
          arguments: {
            nodeId: lgNodeId,
            toolName: "lookup_order",
            mode: "append",
            pipelineSteps: [
              {
                name: "formatOrder",
                type: "transformer",
                outputVariable: "formattedOrder",
                inputBindings: [
                  { argName: "order", source: { kind: "step_output", stepId: "orderRow" } },
                ],
              },
            ],
            returnType: "object",
            returnBinding: {
              argName: "returnValue",
              source: { kind: "step_output", stepId: "formattedOrder" },
            },
          },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const appendData = parseMcpResponse(await appendRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(appendData.result.isError).toBeFalsy();
    expect(JSON.parse(appendData.result.content[0]!.text)).toMatchObject({
      ok: true,
      toolId: "tool_order",
      toolName: "lookup_order",
      pipelineStepsCount: 2,
    });

    const syncedBundle = dynamicLangGraphBundles.get(lgNodeId) as {
      tools: Array<Record<string, unknown>>;
    };
    expect(syncedBundle.tools).toHaveLength(2);
    for (const toolDef of syncedBundle.tools) {
      expect(() => safeToolDefinitionSchema.parse(toolDef)).not.toThrow();
    }

    // 4. Create a TransformerNode via MCP and bind ping tool via type: "transform"
    const trRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "upsert_transformer",
          arguments: {
            functionName: "buildPingStatus",
            scope: "global",
            inputSchema: [{ name: "service", type: "string", required: true }],
            returnSchema: [{ name: "healthy", type: "boolean", required: true }],
            logicMode: "code",
            code: "return { healthy: service.length > 0 };",
          },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const trData = parseMcpResponse(await trRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(trData.result.isError).toBeFalsy();
    const trNodeId = String(JSON.parse(trData.result.content[0]!.text).nodeId);

    const bindTrRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "upsert_langgraph_tool_pipeline_steps",
          arguments: {
            nodeId: lgNodeId,
            toolName: "ping",
            mode: "replace",
            inputFields: [{ name: "service", type: "string", required: true }],
            pipelineSteps: [
              {
                name: "buildPingStatus",
                type: "transform",
                transformerNodeId: trNodeId,
                outputVariable: "pingStatus",
              },
            ],
            returnType: "object",
            returnBinding: {
              argName: "returnValue",
              source: { kind: "step_output", stepId: "pingStatus" },
            },
          },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1", "mcp-session-id": sessionId },
    );
    const bindTrData = parseMcpResponse(await bindTrRes.text()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(bindTrData.result.isError).toBeFalsy();
    const afterTrBundle = dynamicLangGraphBundles.get(lgNodeId) as {
      tools: Array<{ name: string; pipelineSteps?: Array<Record<string, unknown>> }>;
    };
    const pingTool = afterTrBundle.tools.find((t) => t.name === "ping")!;
    expect(pingTool.pipelineSteps?.[0]).toMatchObject({
      type: "transform",
      transformerNodeId: trNodeId,
      functionRef: {
        name: "buildPingStatus",
        importPath: "@workspace/transformers",
        isGlobal: true,
      },
      inputBindings: [
        { argName: "service", source: { kind: "req_body", field: "service" } },
      ],
    });
  });

  it("retries transient upstream auth failures and returns 503 instead of 401 when auth backend stays unavailable", async () => {
    // 1. Transient failure on first Convex API key validation attempt recovers on retry
    validateFailuresRemaining = 1;
    const recoveredInitRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "retry-client", version: "1.0.0" },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1" },
    );
    expect(recoveredInitRes.status).toBe(200);
    expect(
      convexCalls.filter((c) => c.path === "api_keys:validate"),
    ).toHaveLength(2);

    // 1b. Transient socket/network drop on first Convex fetch also retries and recovers
    convexCalls.length = 0;
    validateNetworkDropsRemaining = 1;
    const networkRecoveredRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 11,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "retry-net-client", version: "1.0.0" },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1" },
    );
    expect(networkRecoveredRes.status).toBe(200);
    expect(
      convexCalls.filter((c) => c.path === "api_keys:validate"),
    ).toHaveLength(1);

    // 2. Persistent Convex API key validation failure returns 503 with Retry-After, not 401
    convexCalls.length = 0;
    validateFailuresRemaining = 5;
    const unavailableApiKeyRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "retry-client", version: "1.0.0" },
        },
      },
      { Authorization: "Bearer sk_live_bound_user1" },
    );
    expect(unavailableApiKeyRes.status).toBe(503);
    expect(unavailableApiKeyRes.headers.get("retry-after")).toBe("1");
    expect(
      convexCalls.filter((c) => c.path === "api_keys:validate"),
    ).toHaveLength(3);

    // 3. Transient failure on first JWKS fetch recovers on retry
    const jwt = signJwt(
      { sub: "user_jwt_retry", exp: Math.floor(Date.now() / 1000) + 300 },
      privateKey,
      kid,
    );
    jwksFailuresRemaining = 1;
    const jwtRecoveredRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "jwt-retry-client", version: "1.0.0" },
        },
      },
      { Authorization: `Bearer ${jwt}` },
    );
    expect(jwtRecoveredRes.status).toBe(200);
    expect(jwksFetchCount).toBe(2);

    // 4. Persistent JWKS unavailability returns 503 with Retry-After on both /mcp and requireAuth
    resetJwksCache();
    jwksFetchCount = 0;
    jwksFailuresRemaining = 5;
    const jwtUnavailableRes = await mcpPost(
      {
        jsonrpc: "2.0",
        id: 4,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "jwt-retry-client", version: "1.0.0" },
        },
      },
      { Authorization: `Bearer ${jwt}` },
    );
    expect(jwtUnavailableRes.status).toBe(503);
    expect(jwtUnavailableRes.headers.get("retry-after")).toBe("1");
    expect(jwksFetchCount).toBe(3);

    resetJwksCache();
    jwksFailuresRemaining = 5;
    const requireAuthUnavailableRes = await fetch(`${appBaseUrl}/auth-check`, {
      headers: { Authorization: `Bearer ${jwt}` },
    });
    expect(requireAuthUnavailableRes.status).toBe(503);
  });

  it("returns 405 Method Not Allowed for pre-session GET /mcp probes", async () => {
    const res = await fetch(`${appBaseUrl}/mcp`, {
      method: "GET",
      headers: {
        Authorization: "Bearer sk_live_bound_user1",
        Accept: "text/event-stream",
      },
    });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, DELETE");
  });
});
