import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type {
  BackendNodeData,
  CanvasEntityNodeData,
  PageUnmountCleanupConfig,
  PipelineStep,
  RawEdgeRecord,
  RawEndpointRecord,
  RawNodeRecord,
} from "@workspace/canvas";
import type { SupportedChatModel } from "../llmFactory";
import { DEFAULT_PLAN, DEFAULT_REQUIREMENTS, GraphAnnotation } from "../state";
import { ensureFreshCanvasSnapshot } from "../canvasFreshness";
import {
  formatCanvasState,
  formatSnapshotCanvasState,
  formatSnapshotTopologyState,
  type CanvasNodeDataRecord,
  type FetchedCanvasElements,
  type FetchedCanvasNode,
} from "../utils";

function makeTestState(
  overrides: Partial<typeof GraphAnnotation.State> = {},
): typeof GraphAnnotation.State {
  return {
    messages: [],
    projectId: "",
    convexUrl: "",
    token: "",
    viewportCenter: { x: 0, y: 0 },
    intent: "CHAT",
    canvasStateContext: "",
    canvasSnapshot: null,
    canvasRevision: undefined,
    webPageSliceCache: {},
    referencedEntities: [],
    phase: 1,
    priorPhasesContext: "",
    toolCallCount: 0,
    requirements: DEFAULT_REQUIREMENTS,
    implementationPlan: DEFAULT_PLAN,
    planDecision: "not_applicable",
    directCanvasEdit: false,
    directEditDomains: [],
    directEditPlan: [],
    activeBuilder: "",
    specialistQueue: [],
    activeSpecialistTask: null,
    architectAction: "idle",
    architectDispatchCount: 0,
    completedSpecialistSteps: [],
    verifyRetries: 0,
    lastVerifyToolCallCount: 0,
    verificationResult: {
      passed: false,
      canRetry: false,
      missingItems: [],
      auditWarnings: [],
      summary: "",
    },
    ...overrides,
  };
}
import { createAgentNodes } from "../agent/nodes";
import { afterTools, routeAfterChat } from "../agent/router";
import {
  auditCanvasErrorsTool,
  getNodeDetailsTool,
  getWebPageActionsTool,
  queryCanvasNodesTool,
  traverseCanvasGraphTool,
} from "../tools/canvasQuery";
import { registerEngineTools } from "../../mcp/registerEngineTools";

const mockConvexQuery = vi.fn();

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    setAuth() { }
    query(ref: unknown, args: Record<string, unknown>) {
      return mockConvexQuery(ref, args);
    }
  },
}));

function buildRichSnapshot(): FetchedCanvasElements {
  return {
    rawNodes: [
      {
        nodeId: "auth-1",
        type: "auth",
        position: { x: 0, y: 0 },
        data: {
          label: "BetterAuth",
          framework: "better-auth",
          plugins: ["organization", "twoFactor"],
          rbac: { roles: ["admin", "member"], defaultRole: "member" },
          organization: { enabled: true },
          session: { expiresInSeconds: 604800, cookieCache: { enabled: true } },
          redirects: {
            signInPageUrl: "/login",
            signUpPageUrl: "/register",
            signInRedirectUrl: "/chat",
            callbackUrl: "/api/auth/callback",
          },
        },
      },
      {
        nodeId: "webapp-1",
        type: "webApp",
        position: { x: 250, y: 0 },
        data: {
          label: "Chat WebApp",
          port: 3000,
          authNodeId: "auth-1",
          zones: [
            { id: "public", name: "Public", handleId: "public-in", accessType: "public" },
            { id: "private", name: "Private", handleId: "private-in", accessType: "protected" },
          ],
        },
      },
      {
        nodeId: "page-chat",
        type: "webPage",
        position: { x: 500, y: 0 },
        data: {
          label: "/chat",
          route: "/chat",
          zoneId: "private",
          accessType: "private",
          requireAuth: true,
          sections: [
            {
              id: "sec-main",
              name: "Message Composer",
              stateObjects: [
                { id: "st-msgs", name: "messages", type: "ChatMessage[]", storeId: "store-chat", fieldId: "f-msgs" },
              ],
              componentBindings: [
                { id: "comp-input", name: "messageInput", componentType: "input", valueStateName: "draftText" },
                { id: "comp-send", name: "sendBtn", componentType: "button", actionId: "act-send", propMappings: { labelBinding: "Send" } },
              ],
              actions: [
                {
                  id: "act-send",
                  name: "sendMessage",
                  event: "click",
                  actionSteps: [
                    { id: "ast-1", order: 0, type: "api_call", serviceNodeId: "svc-msg", endpointId: "ep-send" },
                    { id: "ast-2", order: 1, type: "state_mutation", stateTargetKind: "store", stateStoreNodeId: "store-chat", stateKey: "messages" },
                  ],
                },
              ],
            },
          ],
        },
      },
      {
        nodeId: "svc-msg",
        type: "service",
        position: { x: 800, y: 0 },
        data: { label: "Messaging Service", port: 3001, techStack: "express" },
      },
      {
        nodeId: "ent-msg",
        type: "entity",
        position: { x: 800, y: 250 },
        data: {
          label: "messages",
          tableName: "messages",
          databaseId: "db-1",
          columns: [
            { name: "id", type: "uuid", isPrimaryKey: true },
            { name: "body", type: "text" },
            { name: "user_id", type: "uuid", isForeignKey: true, references: { table: "user", column: "id" } },
          ],
        },
      },
      {
        nodeId: "tr-sanitize",
        type: "transformer",
        position: { x: 1050, y: 0 },
        data: {
          label: "sanitizeMessage",
          functionName: "sanitizeMessage",
          scope: "global",
          logicMode: "code",
          inputSchema: [{ id: "in-1", name: "body", type: "string", required: true }],
          returnSchema: [{ id: "out-1", name: "cleanBody", type: "string", required: true }],
          code: "return { cleanBody: body.trim() };",
        },
      },
    ],
    rawEdges: [
      {
        edgeId: "e-auth-webapp",
        source: "auth-1",
        target: "webapp-1",
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
        type: "connection",
      },
      {
        edgeId: "e-webapp-page",
        source: "webapp-1",
        target: "page-chat",
        sourceHandle: "private-in",
        targetHandle: "page-in",
        type: "connection",
      },
      {
        edgeId: "e-page-svc",
        source: "page-chat",
        target: "svc-msg",
        sourceHandle: "events-act-send",
        targetHandle: "endpoint-in-ep-send",
        type: "connection",
      },
    ],
    endpoints: [
      {
        id: "ep-send",
        nodeId: "svc-msg",
        type: "POST",
        name: "/messages",
        requestBody: {
          id: "rb-wrap-1",
          fields: [{ id: "rb-1", name: "body", type: "string", required: true }],
        },
        pipelineSteps: [
          { id: "s1", name: "Verify Auth", type: "auth_verify", enabled: true },
          {
            id: "s2",
            name: "Create Message",
            type: "db_operation",
            enabled: true,
            tableNodeId: "ent-msg",
            operationId: "createMessages",
            inputBindings: [{ argName: "body", source: { kind: "req_body", field: "body" } }],
            outputVariable: "createdMsg",
          },
          {
            id: "s3",
            name: "Return 201",
            type: "return_response",
            enabled: true,
            statusCode: 201,
            inputBindings: [{ argName: "body", source: { kind: "step_output", stepId: "s2" } }],
          },
        ],
      },
    ],
    events: [],
    identityProviders: [],
    testCases: [
      {
        id: "tc-1",
        name: "Send message returns 201",
        targetNodeId: "svc-msg",
        expectedStatus: 201,
        request: { body: { body: "hello world" } },
        expectedBody: { id: "m1", body: "hello world" },
      },
    ],
  };
}

describe("Canvas Query Tools, Revision Freshness & Prompt Bloat Reduction", () => {
  it("omits FULL CANVAS DATA (TOON) by default and shrinks topology format dramatically", () => {
    const snapshot = buildRichSnapshot();
    const withToon = formatSnapshotCanvasState(snapshot, { includeToon: true });
    const fullNoToon = formatSnapshotCanvasState(snapshot);
    const topology = formatSnapshotTopologyState(snapshot);

    expect(withToon).toContain("### FULL CANVAS DATA (TOON)");
    expect(fullNoToon).not.toContain("### FULL CANVAS DATA (TOON)");
    expect(topology).not.toContain("### FULL CANVAS DATA (TOON)");
    expect(topology).not.toContain("compiledCode:");
    expect(topology).not.toContain('"cookieCache"');
    expect(topology).toContain("page-chat");
    expect(topology).toContain("svc-msg");
    expect(topology).toContain("POST /messages");
    expect(topology.length).toBeLessThan(fullNoToon.length);
    expect(topology.length).toBeLessThan(withToon.length * 0.55);
  });

  it("checks O(1) canvasRevision and automatically refetches when manual canvas edits occur", async () => {
    const snapshotV1 = buildRichSnapshot();
    const snapshotV2: FetchedCanvasElements = {
      ...snapshotV1,
      rawNodes: [
        ...snapshotV1.rawNodes,
        {
          nodeId: "page-manual",
          type: "webPage",
          position: { x: 500, y: 300 },
          data: { label: "/settings", route: "/settings", zoneId: "private", accessType: "private", sections: [] },
        },
      ],
    };

    mockConvexQuery.mockReset();
    let currentRev = 7;
    let elementsFetchCount = 0;
    mockConvexQuery.mockImplementation(async (ref: unknown) => {
      const refStr = String(ref);
      if (refStr.includes("getCanvasRevision") || (mockConvexQuery.mock.calls.length % 2 === 1 && currentRev === 7 && elementsFetchCount === 0)) {
        // Distinguish by args shape if needed
      }
      return { revision: currentRev };
    });

    // Use explicit arg inspection via mockImplementation
    mockConvexQuery.mockImplementation(async (_ref: unknown, args: Record<string, unknown>) => {
      if ("view" in args) {
        elementsFetchCount += 1;
        return {
          nodes: snapshotV2.rawNodes,
          edges: snapshotV2.rawEdges,
          endpoints: snapshotV2.endpoints,
          events: snapshotV2.events,
          identityProviders: snapshotV2.identityProviders,
          testCases: snapshotV2.testCases,
        };
      }
      return { revision: currentRev };
    });

    // 1. Revision matches (7 === 7) -> reuses in-memory snapshot without calling getBackendElements
    const freshHit = await ensureFreshCanvasSnapshot({
      projectId: "proj-1",
      convexUrl: "https://mock.convex.cloud",
      canvasSnapshot: snapshotV1,
      canvasRevision: 7,
    });
    expect(freshHit.refreshed).toBe(false);
    expect(freshHit.revision).toBe(7);
    expect(freshHit.snapshot?.rawNodes).toHaveLength(snapshotV1.rawNodes.length);
    expect(elementsFetchCount).toBe(0);

    // 2. Simulate manual user edit on the canvas (Convex bumps canvasRevision 7 -> 8)
    currentRev = 8;
    const freshMiss = await ensureFreshCanvasSnapshot({
      projectId: "proj-1",
      convexUrl: "https://mock.convex.cloud",
      canvasSnapshot: snapshotV1,
      canvasRevision: 7,
    });
    expect(freshMiss.refreshed).toBe(true);
    expect(freshMiss.revision).toBe(8);
    expect(elementsFetchCount).toBe(1);
    expect(freshMiss.snapshot?.rawNodes.some((n) => n.nodeId === "page-manual")).toBe(true);
  });

  it("queries nodes, gets deep node details, and traverses N-hop neighbors from fresh state", async () => {
    const snapshot = buildRichSnapshot();
    const state = makeTestState({
      canvasSnapshot: snapshot,
      canvasRevision: 1,
    });
    const cfg = { configurable: { state } };

    const queried = await queryCanvasNodesTool.invoke(
      { types: ["webPage", "service"], search: "msg" },
      cfg,
    );
    expect(queried).toContain("svc-msg");
    expect(queried).toContain("POST /messages");
    expect(queried).not.toContain("tr-sanitize");

    const details = await getNodeDetailsTool.invoke(
      { nodeIds: ["tr-sanitize"] },
      cfg,
    );
    expect(details).toContain("compiledCode:");
    expect(details).toContain("return { cleanBody: body.trim() };");
    expect(details).not.toContain("page-chat");

    const traversed = await traverseCanvasGraphTool.invoke(
      { startNodeId: "auth-1", direction: "downstream", maxDepth: 2 },
      cfg,
    );
    expect(traversed).toContain("direction: downstream");
    expect(traversed).toContain("Depth 0 (start): `auth-1`");
    expect(traversed).toContain("Depth 1: `webapp-1`");
    expect(traversed).toContain("Depth 2: `page-chat` (webPage: \"/chat\"; Chat WebApp → /chat)");

    const traversedBoth = await traverseCanvasGraphTool.invoke(
      { startNodeId: "webapp-1", direction: "both", maxDepth: 1 },
      cfg,
    );
    expect(traversedBoth).toContain("direction: both");
    expect(traversedBoth).toContain("Depth 0 (start): `webapp-1`");
    expect(traversedBoth).toContain("BetterAuth → Chat WebApp");
    expect(traversedBoth).toContain("Chat WebApp → /chat");
    expect(traversed).toContain("### WEBPAGE SECTION TRAVERSAL");
    expect(traversed).toContain('Section "Message Composer"');
    expect(traversed).toContain("states: messages:ChatMessage[]");
    expect(traversed).toContain("components: input");
    expect(traversed).toContain("actions: sendMessage[click](api_call(ep-send, bindings=0)->state_mutation(messages.set))");
    expect(traversed).not.toContain("svc-msg");

    const pageTraversed = await traverseCanvasGraphTool.invoke(
      { startNodeId: "page-chat", direction: "downstream", maxDepth: 1 },
      cfg,
    );
    expect(pageTraversed).toContain("-> [Messaging Service(endpoint-in-ep-send)]");
  });

  it("keeps architectOrchestrator prompt compact, static-first for caching, and free of ToolMessage payloads", async () => {
    const snapshot = buildRichSnapshot();
    const capturedMessages: Array<Array<{ type: string; content: string }>> = [];
    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: () => stubLlm,
      invoke: async (msgs: Array<{ _getType?: () => string; type?: string; content: unknown }>) => {
        capturedMessages.push(
          msgs.map((m) => ({
            type: m._getType ? m._getType() : String(m.type ?? ""),
            content: String(m.content ?? ""),
          })),
        );
        return new AIMessage(
          JSON.stringify({
            action: "dispatch",
            task: { specialist: "service", instruction: "Update POST /messages" },
          }),
        );
      },
    });

    const { architectOrchestrator } = createAgentNodes(stubLlm);
    const largeToolPayload = "X".repeat(1500);
    const baseState = makeTestState({
      canvasSnapshot: snapshot,
      canvasRevision: 3,
      canvasStateContext: formatSnapshotCanvasState(snapshot),
      implementationPlan: {
        ...DEFAULT_PLAN,
        status: "approved",
        content:
          "### Design: Chat\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Send Message** — WebPage -> POST /messages -> DB\n- [ ] **Feature 2: Search** — Vector search",
      },
      messages: [
        new HumanMessage("approve"),
        new AIMessage({ content: "", tool_calls: [{ id: "tc1", name: "upsert_web_page", args: {} }] }),
        new ToolMessage({ tool_call_id: "tc1", name: "upsert_web_page", content: largeToolPayload }),
      ],
    });

    await architectOrchestrator(baseState, {});
    const sent = capturedMessages[0]!;
    const sysPrompt = sent[0]!.content;

    // Static instructions precede dynamic canvas topology for prefix caching
    expect(sysPrompt.indexOf("MANDATORY NODE BUILD FLOW")).toBeLessThan(
      sysPrompt.indexOf("Live Canvas Topology:"),
    );
    // Does not leak raw ToolMessage payload or compiledCode / TOON into architectOrchestrator
    expect(sent.some((m) => m.content.includes(largeToolPayload))).toBe(false);
    expect(sysPrompt).not.toContain("### FULL CANVAS DATA (TOON)");
    expect(sysPrompt).not.toContain("compiledCode:");
    expect(sysPrompt.length).toBeLessThan(8000);
  });

  it("keeps websocketAgent and webrtcAgent prompts compact, isolated from each other, and free of prior specialists' tool chains", async () => {
    const snapshot = buildRichSnapshot();
    const capturedMessages: Array<Array<{ type: string; content: string }>> = [];
    const boundToolNamesByCall: string[][] = [];
    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: (tools: Array<{ name: string }>) => {
        boundToolNamesByCall.push(tools.map((t) => t.name));
        return stubLlm;
      },
      invoke: async (msgs: Array<{ _getType?: () => string; type?: string; content: unknown }>) => {
        capturedMessages.push(
          msgs.map((m) => ({
            type: m._getType ? m._getType() : String(m.type ?? ""),
            content: String(m.content ?? ""),
          })),
        );
        return new AIMessage({
          content: "",
          tool_calls: [{ id: "tc_ws", name: "upsert_websocket", args: { intent: "Configure chat ws" } }],
        });
      },
    });

    const { websocketAgent, webrtcAgent } = createAgentNodes(stubLlm);
    const priorSpecialistBlob = "PRIOR_SPECIALIST_TOOL_BLOB_".repeat(400);
    const state = makeTestState({
      canvasSnapshot: snapshot,
      canvasRevision: 4,
      canvasStateContext: formatSnapshotCanvasState(snapshot),
      implementationPlan: {
        ...DEFAULT_PLAN,
        status: "approved",
        content:
          "### Design: Chat\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Send Message** — WebPage -> WebSocket -> POST /messages",
      },
      activeSpecialistTask: {
        specialist: "websocket",
        instruction: "Configure WebSocket chat.send listener and emitter",
      },
      messages: [
        new HumanMessage("approve"),
        new AIMessage({
          content: "",
          tool_calls: [{ id: "tc_prev_1", name: "design_web_app_and_pages", args: { blob: priorSpecialistBlob } }],
        }),
        new ToolMessage({ tool_call_id: "tc_prev_1", name: "design_web_app_and_pages", content: priorSpecialistBlob }),
        new AIMessage("WebApp and pages created."),
      ],
    });

    await websocketAgent(state, {});
    const sentWs = capturedMessages[0]!;
    const wsChars = sentWs.reduce((sum, m) => sum + m.content.length, 0);
    const wsTools = boundToolNamesByCall[0]!;

    expect(wsTools).toContain("upsert_websocket");
    expect(wsTools).not.toContain("upsert_webrtc");
    expect(wsTools).not.toContain("upsert_service_webrtc_listener");
    expect(sentWs.some((m) => m.content.includes("PRIOR_SPECIALIST_TOOL_BLOB_"))).toBe(false);
    expect(sentWs[0]!.content).toContain("query_canvas_nodes");
    expect(sentWs[0]!.content).toContain("page-chat");
    expect(sentWs[0]!.content).toContain("svc-msg");
    expect(sentWs[0]!.content).not.toContain("rtcServerConfig");
    expect(sentWs[0]!.content).not.toContain("tr-sanitize");
    expect(sentWs[0]!.content).not.toContain("ent-msg");
    expect(sentWs[0]!.content).not.toContain("### FULL CANVAS DATA (TOON)");
    expect(sentWs[0]!.content).not.toContain("compiledCode:");
    expect(wsChars).toBeLessThan(12000);

    await webrtcAgent(
      makeTestState({
        ...state,
        activeSpecialistTask: {
          specialist: "webrtc",
          instruction: "Configure WebRTC SFU room signaling",
        },
      }),
      {},
    );
    const sentRtc = capturedMessages[1]!;
    const rtcChars = sentRtc.reduce((sum, m) => sum + m.content.length, 0);
    const rtcTools = boundToolNamesByCall[1]!;

    expect(rtcTools).toContain("upsert_webrtc");
    expect(rtcTools).toContain("upsert_service_webrtc_listener");
    expect(rtcTools).not.toContain("upsert_websocket");
    expect(rtcTools).not.toContain("upsert_service_websocket_listener");
    expect(sentRtc[0]!.content).toContain("rtcServerConfig");
    expect(sentRtc[0]!.content).not.toContain("serverConfig");
    expect(sentRtc[0]!.content).not.toContain("tr-sanitize");
    expect(sentRtc[0]!.content).not.toContain("ent-msg");
    expect(rtcChars).toBeLessThan(10000);
  });

  it("slices authAgent prompt to auth + associated webApp/db/payments/email nodes and strips prior tool chains", async () => {
    const snapshot = buildRichSnapshot();
    const capturedMessages: Array<Array<{ type: string; content: string }>> = [];
    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: () => stubLlm,
      invoke: async (msgs: Array<{ _getType?: () => string; type?: string; content: unknown }>) => {
        capturedMessages.push(
          msgs.map((m) => ({
            type: m._getType ? m._getType() : String(m.type ?? ""),
            content: String(m.content ?? ""),
          })),
        );
        return new AIMessage({
          content: "",
          tool_calls: [{ id: "tc_auth", name: "configure_auth", args: { intent: "Configure BetterAuth" } }],
        });
      },
    });

    const { authAgent } = createAgentNodes(stubLlm);
    const priorBlob = "UNRELATED_TOOL_OUTPUT_".repeat(300);
    await authAgent(
      makeTestState({
        canvasSnapshot: snapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        implementationPlan: {
          ...DEFAULT_PLAN,
          status: "approved",
          content: "### Design: Chat\n- [ ] **Feature 1: Auth** — BetterAuth + WebApp",
        },
        activeSpecialistTask: {
          specialist: "auth",
          instruction: "Configure BetterAuth with RBAC and Org",
        },
        messages: [
          new HumanMessage("approve"),
          new AIMessage({ content: "", tool_calls: [{ id: "tc0", name: "upsert_service", args: { blob: priorBlob } }] }),
          new ToolMessage({ tool_call_id: "tc0", name: "upsert_service", content: priorBlob }),
          new AIMessage("Service updated."),
        ],
      }),
      {},
    );

    const sent = capturedMessages[0]!;
    const totalChars = sent.reduce((sum, m) => sum + m.content.length, 0);
    expect(sent.some((m) => m.content.includes("UNRELATED_TOOL_OUTPUT_"))).toBe(false);
    expect(sent[0]!.content).toContain("auth-1");
    expect(sent[0]!.content).toContain("webapp-1");
    expect(sent[0]!.content).not.toContain("tr-sanitize");
    expect(sent[0]!.content).not.toContain("ent-msg");
    expect(sent[0]!.content).not.toContain("svc-msg");
    expect(sent[0]!.content).not.toContain("page-chat");
    expect(totalChars).toBeLessThan(9500);
  });

  it("runs reflectAgent as review-only without binding mutating tools, keeps bounded history, and summarizes edits", async () => {
    const snapshot = buildRichSnapshot();
    const capturedMessages: Array<Array<{ type: string; content: string }>> = [];
    const boundToolNamesByCall: string[][] = [];
    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: (tools: Array<{ name?: string }>) => {
        boundToolNamesByCall.push(tools.map((t) => String(t.name ?? "")));
        return stubLlm;
      },
      invoke: async (msgs: Array<{ _getType?: () => string; type?: string; content: unknown }>) => {
        capturedMessages.push(
          msgs.map((m) => ({
            type: m._getType ? m._getType() : String(m.type ?? ""),
            content: String(m.content ?? ""),
          })),
        );
        return new AIMessage({ content: "WebSocket updates verified." });
      },
    });

    const { reflectAgent } = createAgentNodes(stubLlm);
    const hugeToolResult = "LARGE_REFLECT_TOOL_PAYLOAD_".repeat(500);

    const directResult = await reflectAgent(
      makeTestState({
        canvasSnapshot: snapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        directCanvasEdit: true,
        directEditDomains: ["websocket"],
        implementationPlan: {
          ...DEFAULT_PLAN,
          status: "approved",
          content: "UNIQUE_PLAN_MARKER_DO_NOT_DUPLICATE",
        },
        messages: [
          new HumanMessage("update websocket events"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_ws", name: "upsert_websocket", args: { nodeId: "ws-1" } }],
          }),
          new ToolMessage({
            tool_call_id: "tc_ws",
            name: "upsert_websocket",
            content: hugeToolResult,
          }),
        ],
      }),
      {},
    );

    const sent = capturedMessages[0]!;
    const totalChars = sent.reduce((sum, m) => sum + m.content.length, 0);

    expect(boundToolNamesByCall).toHaveLength(0);
    expect(sent[sent.length - 1]!.content).toContain("upsert_websocket");
    expect(sent[sent.length - 1]!.content).toContain("... [truncated]");
    expect(totalChars).toBeLessThan(12000);
    expect(String(directResult.messages[0]?.content ?? "")).toContain("WebSocket updates verified.");
    expect((directResult.messages[0] as { name?: string })?.name).toBe("reflectAgent");

    // Also verify non-direct-edit mode does not duplicate Approved Implementation Plan
    const cleanSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "svc-1",
          type: "service",
          position: { x: 0, y: 0 },
          data: { label: "ChatAPI", port: 3001, endpoints: [] },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    await reflectAgent(
      makeTestState({
        canvasSnapshot: cleanSnapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(cleanSnapshot),
        directCanvasEdit: false,
        implementationPlan: {
          ...DEFAULT_PLAN,
          status: "approved",
          content: "UNIQUE_PLAN_MARKER_DO_NOT_DUPLICATE",
        },
        messages: [
          new HumanMessage("build phase"),
          new AIMessage({
            content: "",
            tool_calls: [{ id: "tc_ws2", name: "upsert_websocket", args: { nodeId: "ws-1" } }],
          }),
          new ToolMessage({
            tool_call_id: "tc_ws2",
            name: "upsert_websocket",
            content: JSON.stringify({ ok: true }),
          }),
        ],
      }),
      {},
    );

    expect(boundToolNamesByCall).toHaveLength(0);
  });

  it("equips chatAgent with canvas query/traversal tools and subagent delegation via routeAfterChat", async () => {
    const snapshot = buildRichSnapshot();
    const boundToolNames: string[] = [];
    let callIdx = 0;

    const stubLlm = z.custom<SupportedChatModel>().parse({
      bindTools: (tools: Array<{ name?: string; function?: { name?: string } }>) => {
        boundToolNames.splice(
          0,
          boundToolNames.length,
          ...tools.map((t) => t.name || t.function?.name || ""),
        );
        return stubLlm;
      },
      invoke: async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return new AIMessage({
            content: "",
            tool_calls: [
              {
                id: "tc_chat_1",
                name: "traverse_canvas_graph",
                args: { startNodeId: "page-chat", direction: "downstream", maxDepth: 1 },
              },
            ],
          });
        }
        return new AIMessage({
          content: "",
          tool_calls: [
            {
              id: "tc_chat_2",
              name: "delegate_to_canvas_subagents",
              args: {
                instruction: "Add login inputs and button to /login",
                domains: ["webPage", "auth"],
                mode: "direct_edit",
              },
            },
          ],
        });
      },
    });

    const { chatAgent } = createAgentNodes(stubLlm);

    // 1. chatAgent calls traverse_canvas_graph -> routes to tools -> loops back to chatAgent
    const queryRes = await chatAgent(
      makeTestState({
        canvasSnapshot: snapshot,
        canvasRevision: 1,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        messages: [new HumanMessage("inspect /chat sections and fix /login")],
      }),
      {},
    );
    expect(boundToolNames).toEqual(
      expect.arrayContaining([
        "query_canvas_nodes",
        "get_node_details",
        "traverse_canvas_graph",
        "inspect_studio_tree",
        "inspect_canvas_graph",
        "delegate_to_canvas_subagents",
      ]),
    );
    expect(queryRes.activeBuilder).toBe("chatAgent");
    expect(
      routeAfterChat(
        makeTestState({
          messages: queryRes.messages ?? [],
          activeBuilder: queryRes.activeBuilder ?? "",
        }),
      ),
    ).toBe("tools");
    expect(
      afterTools(
        makeTestState({
          activeBuilder: queryRes.activeBuilder ?? "",
        }),
      ),
    ).toBe("chatAgent");

    // 2. chatAgent delegates to specialist subagents -> routes cleanly to canvasAgent
    const delegateRes = await chatAgent(
      makeTestState({
        canvasSnapshot: snapshot,
        canvasRevision: 1,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        messages: [
          new HumanMessage("inspect /chat sections and fix /login"),
          ...(queryRes.messages ?? []),
          new ToolMessage({
            tool_call_id: "tc_chat_1",
            name: "traverse_canvas_graph",
            content: "### WEBPAGE SECTION TRAVERSAL",
          }),
        ],
      }),
      {},
    );
    expect(delegateRes.messages).toEqual([]);
    expect(delegateRes.directCanvasEdit).toBe(true);
    expect(delegateRes.directEditDomains).toEqual(["webPage", "auth"]);
    expect(delegateRes.activeBuilder).toBe("canvasAgent");
    expect(delegateRes.activeSpecialistTask?.instruction).toContain("Add login inputs");
    expect(
      routeAfterChat(
        makeTestState({
          messages: [],
          directCanvasEdit: delegateRes.directCanvasEdit ?? false,
          activeBuilder: delegateRes.activeBuilder ?? "",
        }),
      ),
    ).toBe("canvasAgent");
  });

  it("includes incident edges and associated connected node headers (without false DISCONNECTED) in query_canvas_nodes and get_node_details", async () => {
    const snapshot = buildRichSnapshot();
    snapshot.rawNodes[1]!.data = {
      ...snapshot.rawNodes[1]!.data,
      label: String(snapshot.rawNodes[1]!.data?.label || "Chat WebApp"),
      description: "Next.js chat application frontend",
    };
    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        }),
      },
    };

    const queriedPages = await queryCanvasNodesTool.invoke(
      { types: ["webPage"] },
      cfg,
    );
    expect(queriedPages).toContain("connectedWebAppId=webapp-1");
    expect(queriedPages).not.toContain("DISCONNECTED");
    expect(queriedPages).not.toContain("### ASSOCIATED CONNECTED NODES");
    expect(queriedPages).not.toContain("### EXISTING CONNECTIONS");
    expect(queriedPages).toContain('in[connection] (zone: Private -> page-in): [webApp] "Chat WebApp" (`webapp-1`)');
    expect(queriedPages).toContain('out[connection] (section "Message Composer" / action "sendMessage" -> endpoint-in-ep-send): [service] "Messaging Service" (`svc-msg`)');

    const pageDetails = await getNodeDetailsTool.invoke(
      { nodeIds: ["page-chat"] },
      cfg,
    );
    expect(pageDetails).toContain("connectedWebAppId=webapp-1");
    expect(pageDetails).not.toContain("DISCONNECTED");
    expect(pageDetails).not.toContain("### ASSOCIATED CONNECTED NODES");
    expect(pageDetails).not.toContain("### EXISTING CONNECTIONS");
    expect(pageDetails).toContain("Chat WebApp");
    expect(pageDetails).toContain("Messaging Service");
  });

  it("surfaces parent WebApp->Auth edge when inspecting a WebPage or formatting WebApp without data.authNodeId", async () => {
    const snapshot = buildRichSnapshot();
    const webAppNode = snapshot.rawNodes.find((n) => n.nodeId === "webapp-1")!;
    webAppNode.data = {
      ...webAppNode.data,
      label: "Main WebApp",
      authMode: "better_auth",
      authNodeId: undefined,
    };
    snapshot.rawNodes.push({
      nodeId: "auth-1",
      type: "auth",
      data: { label: "BetterAuth Server", framework: "better_auth" },
      position: { x: 0, y: 0 },
    });
    snapshot.rawEdges.push({
      edgeId: "edge-auth-webapp",
      source: "auth-1",
      target: "webapp-1",
      type: "identity-connection",
      sourceHandle: "auth-out",
      targetHandle: "auth-in",
    });

    const formatted = formatCanvasState({
      nodes: snapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        nodeId: n.nodeId,
        type: n.type,
        data: n.data,
        position: n.position,
      })),
      edges: snapshot.rawEdges.map((e) => ({
        id: e.edgeId,
        edgeId: e.edgeId,
        source: e.source,
        target: e.target,
        type: e.type,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
      })),
      endpoints: snapshot.endpoints,
      events: snapshot.events,
      testCases: [],
    });
    expect(formatted).toContain("authNodeId=auth-1, authConnected=true");
    expect(formatted).not.toContain("authNodeId=none");

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        }),
      },
    };
    const pageDetails = await getNodeDetailsTool.invoke(
      { nodeIds: ["page-chat"] },
      cfg,
    );
    expect(pageDetails).toContain('webAppIntegration: [auth] "BetterAuth Server" (`auth-1`)');
    expect(pageDetails).toContain("`BetterAuth Server` auth-out -> `Main WebApp` auth-in");
    expect(pageDetails.match(/webAppIntegration:/g)).toHaveLength(1);

    const { formatWebPageSectionTraversal } = await import("../tools/canvasQuery");
    const traversal = formatWebPageSectionTraversal(
      snapshot.rawNodes.map((n) => ({
        id: n.nodeId,
        type: n.type,
        data: n.data as Record<string, unknown>,
      })),
      snapshot.rawEdges,
    );
    expect(traversal).toContain('webApp="Main WebApp"(auth=CONNECTED:"BetterAuth Server")');
  });

  it("formats hook_call, navigation, and auth step details accurately in formatWebPageSectionTraversal and recognizes upsert_web_page_action as a WebPage/Auth batch tool", async () => {
    const { formatWebPageSectionTraversal } = await import("../tools/canvasQuery");
    const { isWebPageOrAuthToolBatch } = await import("../agent/nodes/audit");

    const traversal = formatWebPageSectionTraversal([
      {
        id: "page-login",
        type: "webPage",
        data: {
          route: "/login",
          accessType: "public",
          zoneId: "public",
          sections: [
            {
              id: "sec-1",
              name: "Login Form",
              actions: [
                {
                  id: "act-email",
                  name: "onEmailChange",
                  event: "change",
                  actionSteps: [
                    {
                      id: "st-1",
                      order: 1,
                      type: "hook_call",
                      hookName: "email",
                      hookCallMode: "setter",
                      hookSetterName: "setEmail",
                      hookValueSource: {
                        kind: "event_target",
                        targetRef: "currentTarget",
                        propPath: "value",
                      },
                    },
                  ],
                },
                {
                  id: "act-oauth",
                  name: "googleLogin",
                  event: "click",
                  actionSteps: [
                    {
                      id: "st-2",
                      order: 1,
                      type: "auth",
                      authOperation: "signInSocial",
                      authProvider: "google",
                      authCallbackUrl: "/dashboard",
                      onErrorSteps: [{ id: "err-1", order: 1, type: "notification" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);

    expect(traversal).toContain("hook_call(setEmail(e.currentTarget.value))");
    expect(traversal).toContain(
      "auth(op=signInSocial, provider=google, onSuccess=configured, onError=configured)",
    );
    expect(traversal).not.toContain("email=MISSING");
    expect(isWebPageOrAuthToolBatch(["upsert_web_page_action"])).toBe(true);
    expect(isWebPageOrAuthToolBatch(["upsert_web_page_component"])).toBe(true);
  });

  it("fetches WebPage hooks/actions slices on demand with filtering, compact index (>6 items), and includeAll bypass", async () => {
    const {
      getWebPageHooksTool,
      getWebPageActionsTool,
      getWebPageComponentsTool,
    } = await import("../tools/canvasQuery");

    const manyHooks = Array.from({ length: 10 }, (_, idx) => ({
      hookId: `hook-${idx + 1}`,
      scope: "section" as const,
      sectionId: "sec-main",
      data: {
        id: `hook-${idx + 1}`,
        name: idx === 0 ? "email" : idx === 1 ? "password" : `field${idx + 1}`,
        hookType: "useState",
        setterName:
          idx === 0 ? "setEmail" : idx === 1 ? "setPassword" : `setField${idx + 1}`,
        valueType: "string",
      },
    }));

    mockConvexQuery.mockReset();
    mockConvexQuery.mockImplementation(async (_ref: unknown, args: Record<string, unknown>) => {
      if ("include" in args) {
        expect(args.nodeId).toBe("page-login");
        return {
          sections: [
            {
              sectionId: "sec-main",
              name: "Main Content",
              order: 0,
              renderMode: "client",
            },
          ],
          hooks: (args.include as string[]).includes("hooks") ? manyHooks : [],
          actions: (args.include as string[]).includes("actions")
            ? [
              {
                actionId: "act-submit",
                sectionId: "sec-main",
                data: {
                  id: "act-submit",
                  name: "submitLogin",
                  event: "submit",
                  actionSteps: [{ type: "auth", authOperation: "signInWithEmail" }],
                },
              },
            ]
            : [],
          componentBindings: (args.include as string[]).includes("componentBindings")
            ? [
              {
                bindingId: "cmp-email",
                sectionId: "sec-main",
                order: 0,
                data: {
                  id: "cmp-email",
                  name: "EmailInput",
                  componentType: "input",
                  valueStateName: "email",
                  valueSourceType: "local",
                },
              },
            ]
            : [],
          realtimeConnections: [],
        };
      }
      return { revision: 1 };
    });

    // Unhydrated targeted snapshot (no inline sections/hooks/actions in rawNodes)
    const unhydratedSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: { route: "/login", label: "/login", accessType: "public" },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    const cfg = {
      configurable: {
        state: makeTestState({
          projectId: "proj-1",
          convexUrl: "https://mock.convex.cloud",
          canvasSnapshot: unhydratedSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    // 1. Filtered call (1-3 specific hooks) returns only matching hooks in full
    const filteredHooks = await getWebPageHooksTool.invoke(
      { webPageNodeId: "/login", names: ["email", "password"] },
      cfg,
    );
    expect(filteredHooks).toContain("Showing 2 of 10 hooks");
    expect(filteredHooks).toContain('email:useState');
    expect(filteredHooks).toContain('setter="setEmail"');
    expect(filteredHooks).toContain('password:useState');
    expect(filteredHooks).not.toContain("field10");

    // 2. Unfiltered call with >6 items returns compact index instead of dumping full details
    const compactHooks = await getWebPageHooksTool.invoke(
      { webPageNodeId: "page-login" },
      cfg,
    );
    expect(compactHooks).toContain("Found 10 hooks");
    expect(compactHooks).toContain("Showing compact index");
    expect(compactHooks).toContain("includeAll: true");
    expect(compactHooks).not.toContain('setter="setField10"');

    // 3. includeAll: true returns all 10 hooks in full
    const allHooks = await getWebPageHooksTool.invoke(
      { webPageNodeId: "page-login", includeAll: true },
      cfg,
    );
    expect(allHooks).toContain("All 10 hooks");
    expect(allHooks).toContain('setter="setField10"');

    // 4. Actions and components slices hydrate independently on demand
    const actionsOut = await getWebPageActionsTool.invoke(
      { webPageNodeId: "page-login" },
      cfg,
    );
    expect(actionsOut).toContain("submitLogin");
    expect(actionsOut).toContain("auth(signInWithEmail)");

    const compsOut = await getWebPageComponentsTool.invoke(
      { webPageNodeId: "page-login" },
      cfg,
    );
    expect(compsOut).toContain("input:EmailInput");
    expect(compsOut).toContain("value=email(local)");
  });

  it("handles WebPage section IDs and route strings safely in get_node_details", async () => {
    const snapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
          position: { x: 0, y: 0 },
          data: { route: "/login", label: "/login", accessType: "public" },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };
    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        }),
      },
    };

    // Passing only an unhydrated section ID gives actionable WebPage slice tool guidance
    const secOnlyOut = await getNodeDetailsTool.invoke(
      { nodeIds: ["sec-b9da638f-b3c9-4e33-809d-b1b19d7f9111"] },
      cfg,
    );
    expect(secOnlyOut).toContain("WebPage sub-item IDs");
    expect(secOnlyOut).toContain("get_webpage_hooks");

    // Passing a unique route resolves to the owning WebPage node
    const routeOut = await getNodeDetailsTool.invoke(
      { nodeIds: ["sec-b9da638f-b3c9-4e33-809d-b1b19d7f9111", "/login"] },
      cfg,
    );
    expect(routeOut).toContain("page-login");
    expect(routeOut).toContain("/login");
  });

  it("does not emit false DISCONNECTED on connected WebPages during downstream traverse_canvas_graph, edge-omitted get_node_details, or inspect_canvas_graph", async () => {
    const { inspectCanvasGraphTool } = await import("../tools/nodes");
    const snapshot = buildRichSnapshot();
    const authNode = {
      id: "auth-1",
      nodeId: "auth-1",
      type: "auth",
      position: { x: -200, y: 0 },
      data: { label: "BetterAuth Server", framework: "better_auth" },
    };
    const webAppNode = snapshot.rawNodes.find((n) => n.nodeId === "webapp-1")!;
    webAppNode.data = {
      ...webAppNode.data,
      label: "My Web App",
      authNodeId: "auth-1",
    };
    snapshot.rawNodes.push(authNode);
    snapshot.rawEdges.push({
      edgeId: "edge-auth-webapp",
      source: "auth-1",
      target: "webapp-1",
      type: "identity-connection",
      sourceHandle: "auth-out",
      targetHandle: "auth-in",
    });

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        }),
      },
    };

    // 1. Downstream traversal from /chat does not visit upstream webapp-1 along traversed edges,
    // yet must still report connectedWebAppId=webapp-1 and NEVER false DISCONNECTED.
    const downstreamTraversal = await traverseCanvasGraphTool.invoke(
      { startNodeId: "page-chat", direction: "downstream", maxDepth: 2 },
      cfg,
    );
    expect(downstreamTraversal).toContain("connectedWebAppId=webapp-1");
    expect(downstreamTraversal).not.toContain("DISCONNECTED");
    expect(downstreamTraversal).toContain('webApp="My Web App"(auth=CONNECTED:"BetterAuth Server")');

    // 2. get_node_details with includeConnectedEdges: false must not emit false DISCONNECTED
    const detailsNoEdges = await getNodeDetailsTool.invoke(
      { nodeIds: ["page-chat"], includeConnectedEdges: false },
      cfg,
    );
    expect(detailsNoEdges).toContain("connectedWebAppId=webapp-1");
    expect(detailsNoEdges).not.toContain("DISCONNECTED");

    // 3. inspect_canvas_graph with targeted nodeIds and includeConnectedEdges: false must not emit false DISCONNECTED
    mockConvexQuery.mockReset();
    mockConvexQuery.mockImplementation(async (_ref: unknown, args: Record<string, unknown>) => {
      if ("nodeIds" in args) {
        return {
          nodes: snapshot.rawNodes.filter((n) => (args.nodeIds as string[]).includes(n.nodeId)),
          edges: args.includeConnectedEdges === false ? [] : snapshot.rawEdges,
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      return { revision: 1 };
    });

    const inspectNoEdges = await inspectCanvasGraphTool.invoke(
      { nodeIds: ["page-chat"], includeConnectedEdges: false },
      {
        configurable: {
          state: makeTestState({
            projectId: "proj-1",
            convexUrl: "https://mock.convex.cloud",
            canvasSnapshot: snapshot,
            canvasRevision: 1,
          }),
        },
      },
    );
    expect(inspectNoEdges).not.toContain("DISCONNECTED");
    expect(inspectNoEdges).toContain("connected=unknown (edges omitted)");
  });

  it("audits and exposes UI-parity node/endpoint/webpage/test errors via audit_canvas_errors, formatCanvasState, get_webpage_actions, and MCP registration", async () => {
    const brokenSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "svc-1",
          type: "service",
          position: { x: 0, y: 0 },
          data: { label: "Orders API" },
        },
        {
          nodeId: "ext-1",
          type: "external",
          position: { x: 250, y: 0 },
          data: {
            label: "Stripe",
            baseUrl: "",
            endpoints: [{ id: "ext-ep-1", name: "/charges", type: "POST" }],
          },
        },
        {
          nodeId: "tx-1",
          type: "transformer",
          position: { x: 250, y: 200 },
          data: {
            label: "NormalizeOrder",
            functionName: "normalizeOrder",
            inputSchema: [{ name: "raw", type: "object", required: true }],
          },
        },
        {
          nodeId: "page-1",
          type: "webPage",
          position: { x: -250, y: 0 },
          data: {
            label: "/orders",
            route: "/orders",
            sections: [
              {
                id: "sec-1",
                name: "Order Form",
                actions: [
                  {
                    id: "act-1",
                    name: "submitOrder",
                    event: "submit",
                    actionSteps: [
                      {
                        id: "ast-1",
                        order: 1,
                        type: "api_call",
                        serviceNodeId: "svc-1",
                        endpointId: "ep-1",
                        requestBindings: [
                          {
                            id: "b-1",
                            slot: "body",
                            targetField: "ghostBodyField",
                            source: { kind: "literal", value: "x" },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
      rawEdges: [
        {
          edgeId: "edge-tx-svc",
          source: "tx-1",
          target: "svc-1",
          sourceHandle: "transformer-out",
          targetHandle: "endpoint-in-ep-1",
          type: "connection",
        },
      ],
      endpoints: [
        {
          id: "ep-1",
          nodeId: "svc-1",
          type: "POST",
          name: "/orders",
          requestBody: {
            id: "rb-1",
            fields: [{ id: "f-1", name: "itemId", type: "string", required: true }],
          },
          pipelineSteps: [
            {
              id: "st-auth",
              name: "Verify Auth",
              type: "auth_verify",
              enabled: true,
              inputBindings: [],
            },
          ],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [
        {
          id: "tc-fail",
          name: "POST /orders",
          targetNodeId: "svc-1",
          lastError: "Expected 201, received 500",
        },
      ],
    };

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: brokenSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    // 1. audit_canvas_errors aggregates backend, external resource, webpage, and test errors by node
    const rawAudit = await auditCanvasErrorsTool.invoke({}, cfg);
    const parsedAudit = JSON.parse(String(rawAudit)) as {
      ok: boolean;
      totalErrors: number;
      byNode: Array<{ nodeId: string; errors: string[] }>;
      testErrors: Array<{ testCaseId: string; lastError: string }>;
    };
    expect(parsedAudit.ok).toBe(true);
    expect(parsedAudit.totalErrors).toBeGreaterThanOrEqual(5);

    const svcErrors = parsedAudit.byNode.find((n) => n.nodeId === "svc-1")?.errors ?? [];
    expect(svcErrors.some((e) => e.includes('Connected transformer "normalizeOrder"'))).toBe(true);
    expect(svcErrors.some((e) => e.includes("Expected 201, received 500"))).toBe(true);

    const extErrors = parsedAudit.byNode.find((n) => n.nodeId === "ext-1")?.errors ?? [];
    expect(extErrors).toContain("External service Base URL is not configured.");

    const pageErrors = parsedAudit.byNode.find((n) => n.nodeId === "page-1")?.errors ?? [];
    expect(pageErrors.some((e) => e.includes('request body field "ghostBodyField"'))).toBe(true);
    expect(parsedAudit.testErrors).toHaveLength(1);

    // Filtered audit returns only the requested node
    const filteredAudit = JSON.parse(
      String(await auditCanvasErrorsTool.invoke({ nodeIds: ["ext-1"] }, cfg)),
    ) as { byNode: Array<{ nodeId: string }> };
    expect(filteredAudit.byNode.map((n) => n.nodeId)).toEqual(["ext-1"]);

    // 2. formatCanvasState surfaces nodeErrors on external resource nodes and testCase lastError
    const formatted = formatSnapshotCanvasState(brokenSnapshot);
    expect(formatted).toContain("nodeErrors: [External service Base URL is not configured.");
    expect(formatted).toContain("lastError: Expected 201, received 500");

    // 3. get_webpage_actions exposes action mapping errors inline
    const actionsOut = String(
      await getWebPageActionsTool.invoke(
        { webPageNodeId: "page-1", includeAll: true },
        cfg,
      ),
    );
    expect(actionsOut).toContain('request body field "ghostBodyField"');

    // 4. MCP registerEngineTools registers audit_canvas_errors automatically
    const fakeMcpServer = new McpServer({ name: "test-engine", version: "1.0.0" });
    const registeredNames = new Set<string>();
    registerEngineTools(fakeMcpServer, {
      resolveProjectId: () => "proj-1",
      requireBoundProject: false,
      registeredNames,
    });
    expect(registeredNames.has("audit_canvas_errors")).toBe(true);
  });

  it("attributes AuthNode email-auth errors to AuthNode and reports missing Auth redirect routes", async () => {
    const authSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "auth-a1",
          type: "auth",
          position: { x: 0, y: 0 },
          data: {
            label: "Auth",
            framework: "better_auth",
            plugins: ["bearer", "jwt", "organization"],
            providers: {
              emailPassword: { enabled: true, requireVerification: true, minLength: 8 },
            },
            organization: {
              enabled: true,
              invitations: true,
              invitationsConfig: { deliveryMethod: "email" },
            },
            redirects: {
              signInPageUrl: "/signin",
              signUpPageUrl: "/signup",
              unauthorizedUrl: "/unauthorized",
            },
          },
        },
        {
          nodeId: "email-very-long-id-12345",
          type: "email",
          position: { x: 300, y: 0 },
          data: { label: "Email" },
        },
        {
          nodeId: "page-signup",
          type: "webPage",
          position: { x: 600, y: 0 },
          data: { label: "/signup", route: "/signup", zoneId: "public", accessType: "public" },
        },
      ],
      rawEdges: [],
      endpoints: [],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: authSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    const parsed = JSON.parse(
      String(await auditCanvasErrorsTool.invoke({ nodeIds: ["auth-a1"] }, cfg)),
    ) as {
      ok: boolean;
      totalErrors: number;
      byNode: Array<{ nodeId: string; errors: string[] }>;
    };

    expect(parsed.ok).toBe(true);
    expect(parsed.byNode.map((n) => n.nodeId)).toEqual(["auth-a1"]);
    const authErrors = parsed.byNode[0]?.errors ?? [];
    expect(authErrors.some((e) => e.includes("enables email-based auth"))).toBe(true);
    expect(authErrors.some((e) => e.includes("missing redirect route(s)"))).toBe(true);
    expect(authErrors.some((e) => e.includes("Sign-In Page (/signin)"))).toBe(true);
    expect(authErrors.some((e) => e.includes("Unauthorized Redirect (/unauthorized)"))).toBe(true);
    expect(authErrors.some((e) => e.includes("/signup"))).toBe(false);
    // Compact single-line JSON output (no pretty-printed multi-line indentation)
    const rawAuditOut = String(await auditCanvasErrorsTool.invoke({ nodeIds: ["auth-a1"] }, cfg));
    expect(rawAuditOut).not.toContain("\n  ");
  });

  it("scopes inspect_canvas_graph to 2 requested nodes with grouped 1-hop in/out adjacency and achieves >=65% context reduction", async () => {
    const { inspectCanvasGraphTool } = await import("../tools/nodes");

    const dbId = "db-9857ed89-5928-4c37-8b8b-2d076cf377c8";
    const authId = "auth-a1d3e9d0-4a8b-4a7b-8b74-d552bdc6c998";
    const webAppId = "webapp-910bb553-9dcc-4e85-8656-26fdcd10df27";
    const emailId = "email-eb90e892-912c-4f8d-aef4-9820b52fb6a2";
    const typesId = "types-entity-schemas";
    const entityDefs: Array<RawNodeRecord & { nodeId: string; position: { x: number; y: number }; data: BackendNodeData }> = [
      "user",
      "session",
      "account",
      "verification",
      "organization",
      "member",
      "invitation",
      "jwks",
      "rateLimit",
    ].map((tbl, idx) => ({
      nodeId: `entity-${idx + 1}-0000-4000-8000-00000000000${idx + 1}`,
      type: "entity" as const,
      position: { x: 560, y: 100 + idx * 200 },
      data: {
        label: tbl,
        tableName: tbl,
        databaseId: dbId,
        dbType: "relational" as const,
        columns: [
          { name: "id", type: "UUID", isPrimaryKey: true },
          { name: "name", type: "TEXT" },
          { name: "email", type: "TEXT", isUnique: true },
          { name: "status", type: "TEXT" },
          { name: "createdAt", type: "TIMESTAMPTZ" },
        ],
        indexes: [{ name: `idx_${tbl}_id`, columns: "id", isUnique: true }],
      },
    }));

    const webAppDenseData: BackendNodeData = {
      label: "My Web App",
      port: "3000",
      appSlug: "my-web-app",
      authNodeId: authId,
      envVars: [
        { id: "v1", name: "PORT", description: "Web app port" },
        { id: "v2", name: "NEXT_PUBLIC_APP_URL", description: "Canonical URL" },
        { id: "v3", name: "BETTER_AUTH_URL", description: "Auth URL" },
      ],
      zones: [
        { id: "public", handleId: "public-in", name: "Public", accessType: "public", protectionMode: "middleware" },
        { id: "private", handleId: "private-in", name: "Private", accessType: "protected", protectionMode: "middleware" },
      ],
    };
    Object.assign(webAppDenseData, { authMode: "better_auth" });

    const denseNodes: Array<RawNodeRecord & { nodeId: string; position: { x: number; y: number }; data: BackendNodeData }> = [
      {
        nodeId: webAppId,
        type: "webApp",
        position: { x: 1614, y: 60 },
        data: webAppDenseData,
      },
      {
        nodeId: dbId,
        type: "database",
        position: { x: 120, y: 100 },
        data: { label: "Primary PostgreSQL DB", dbEngine: "postgres", dbType: "relational" },
      },
      {
        nodeId: authId,
        type: "auth",
        position: { x: 1044, y: 60 },
        data: {
          label: "Auth",
          framework: "better_auth",
          version: "v1.4",
          databaseId: dbId,
          plugins: ["bearer", "jwt", "organization"],
          tableMappings: Object.fromEntries(
            entityDefs.map((e) => [`${String(e.data.tableName ?? "")}EntityId`, e.nodeId]),
          ),
          redirects: {
            signInPageUrl: "/signin",
            signUpPageUrl: "/signup",
            signUpPageNodeId: "page-signup-0001",
          },
        },
      },
      {
        nodeId: emailId,
        type: "email",
        position: { x: 610, y: 60 },
        data: { label: "Email", provider: "resend", templates: [{ id: "tpl-welcome", name: "welcome", subject: "Welcome" }] },
      },
      {
        nodeId: "page-login-0001",
        type: "webPage",
        position: { x: 2124, y: 215 },
        data: {
          label: "/login",
          route: "/login",
          zoneId: "public",
          accessType: "public",
          sections: [
            {
              id: "sec-login",
              name: "Login Form",
              actions: [
                { id: "act-1", name: "onChangeEmail", event: "change", actionSteps: [] },
                { id: "act-2", name: "onChangePassword", event: "change", actionSteps: [] },
              ],
            },
          ],
        },
      },
      {
        nodeId: "page-signup-0001",
        type: "webPage",
        position: { x: 2132, y: 171 },
        data: { label: "/signup", route: "/signup", zoneId: "public", accessType: "public", sections: [] },
      },
      {
        nodeId: typesId,
        type: "types",
        position: { x: 60, y: 60 },
        data: { scope: "global", label: "Entity Types", types: [] },
      },
      ...entityDefs,
    ];

    const denseEdges: Array<RawEdgeRecord & { edgeId: string }> = [
      ...entityDefs.map((e, i) => ({
        edgeId: `edge-db-ent-${i}`,
        source: dbId,
        target: e.nodeId,
        type: "database-connection" as const,
        sourceHandle: "database-source",
        targetHandle: "database-entity-target",
      })),
      ...entityDefs.map((e) => ({
        edgeId: `edge-entity-types-${e.nodeId}-${typesId}`,
        source: e.nodeId,
        target: typesId,
        type: "type-reference" as const,
        sourceHandle: "default",
        targetHandle: "types-in",
      })),
      {
        edgeId: "edge-auth-webapp",
        source: authId,
        target: webAppId,
        type: "identity-connection",
        sourceHandle: "auth-out",
        targetHandle: "auth-in",
      },
      {
        edgeId: "edge-email-auth",
        source: emailId,
        target: authId,
        type: "identity-connection",
        sourceHandle: "injects-plugin-out",
        targetHandle: "email-plugin-in",
      },
      {
        edgeId: "edge-webapp-login",
        source: webAppId,
        target: "page-login-0001",
        type: "connection",
        sourceHandle: "public-in",
        targetHandle: "page-in",
      },
      {
        edgeId: "edge-webapp-signup",
        source: webAppId,
        target: "page-signup-0001",
        type: "connection",
        sourceHandle: "public-in",
        targetHandle: "page-in",
      },
    ];

    mockConvexQuery.mockReset();
    mockConvexQuery.mockImplementation(async (_ref: unknown, args: Record<string, unknown>) => {
      if ("nodeIds" in args) {
        const reqIds = new Set(args.nodeIds as string[]);
        const directEdges = denseEdges.filter(
          (e) => reqIds.has(e.source) || reqIds.has(e.target),
        );
        const keepNodes = new Set(reqIds);
        for (const e of directEdges) {
          keepNodes.add(e.source);
          keepNodes.add(e.target);
        }
        return {
          nodes: denseNodes.filter((n) => keepNodes.has(n.nodeId)),
          edges: directEdges,
          endpoints: [],
          events: [],
          identityProviders: [],
          testCases: [],
        };
      }
      return {
        nodes: denseNodes,
        edges: denseEdges,
        endpoints: [],
        events: [],
        identityProviders: [],
        testCases: [],
      };
    });

    const mcpCfg = {
      configurable: {
        state: {
          projectId: "proj-dense",
          convexUrl: "https://mock.convex.cloud",
        },
      },
    };

    // 1. Targeted 2-node inspect: returns ONLY those 2 nodes + direct in/out neighbors inline, WITHOUT stripping details
    const twoNodeInspect = String(
      await inspectCanvasGraphTool.invoke({ nodeIds: [authId, webAppId] }, mcpCfg),
    );
    expect(twoNodeInspect).toContain("### EXISTING CANVAS NODES (2)");
    expect(twoNodeInspect).toContain('in[identity-connection] (injects-plugin-out -> email-plugin-in): [email] "Email"');
    expect(twoNodeInspect).toContain('out[identity-connection] (auth-out -> auth-in): [webApp] "My Web App"');
    expect(twoNodeInspect).toContain('out[connection] (zone: Public -> page-in): [webPage] "/login" (`page-login-0001`), [webPage] "/signup" (`page-signup-0001`)');
    expect(twoNodeInspect).toContain("tableMappings=");
    expect(twoNodeInspect).toContain("signUpPageNodeId:");
    expect(twoNodeInspect).not.toContain("### EXISTING CONNECTIONS");
    expect(twoNodeInspect).not.toContain("edge-auth-webapp");
    expect(twoNodeInspect).not.toContain("**Email** [id:");

    // 2. Opt-in includeEdgeIds & edgeDirection="out"
    const twoNodeOutWithEdgeIds = String(
      await inspectCanvasGraphTool.invoke(
        { nodeIds: [authId, webAppId], edgeDirection: "out", includeEdgeIds: true },
        mcpCfg,
      ),
    );
    expect(twoNodeOutWithEdgeIds).toContain("{edge:edge-auth-webapp}");
    expect(twoNodeOutWithEdgeIds).not.toContain("in[identity-connection]");

    // 3. Unfiltered inspect_canvas_graph + full compact grouped vs legacy flat format savings (lossless)
    const legacyFlat = formatCanvasState(
      {
        nodes: denseNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: denseEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: [],
        events: [],
        testCases: [],
      },
      { includeToon: false },
    );
    const compactGroupedFull = formatCanvasState(
      {
        nodes: denseNodes.map((n) => ({
          id: n.nodeId,
          nodeId: n.nodeId,
          type: n.type,
          data: n.data,
          position: n.position,
        })),
        edges: denseEdges.map((e) => ({
          id: e.edgeId,
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: [],
        events: [],
        testCases: [],
      },
      {
        includeToon: false,
        connectionFormat: "grouped",
        includePositions: false,
        includeDeterministicHandles: false,
        includeInternalMappings: false,
        collapseCrudOps: false,
        collapseBulkEdges: true,
      },
    );
    expect(twoNodeInspect.length).toBeLessThan(legacyFlat.length * 0.25);

    expect(compactGroupedFull).toContain("out[database-connection] (9):");
    expect(compactGroupedFull).not.toContain("### EXISTING CONNECTIONS");
    expect(compactGroupedFull).not.toContain("outHandle=");
    expect(compactGroupedFull.length).toBeLessThan(legacyFlat.length * 0.75);

    const unfilteredInspect = String(await inspectCanvasGraphTool.invoke({}, mcpCfg));
    expect(unfilteredInspect).toContain("tableMappings=");
    expect(unfilteredInspect).toContain("cols=[id:UUID(PK)");
    expect(unfilteredInspect.length).toBeLessThan(legacyFlat.length * 0.75);

    // 4. System overview preserves all details in compact form & filters by query
    const { generateSystemOverview } = await import("../../graph/engine");
    const fullOverview = generateSystemOverview({
      nodes: denseNodes,
      edges: denseEdges,
      endpoints: [],
      events: [],
      testCases: [],
    });
    expect(fullOverview).not.toContain("```json");
    expect(fullOverview).toContain("envVars: [PORT (Web app port, id=v1)");
    expect(fullOverview).toContain(`[id: \`${webAppId}\`]`);

    const scopedOverview = generateSystemOverview(
      {
        nodes: denseNodes,
        edges: denseEdges,
        endpoints: [],
        events: [],
        testCases: [],
      },
      "session",
    );
    expect(scopedOverview).toContain("### Table: `session`");
    expect(scopedOverview).not.toContain("### Table: `jwks`");
    expect(scopedOverview.length).toBeLessThan(fullOverview.length * 0.75);

    // 5. Subgraph serialization (traverse_architecture_graph / search_architecture_nodes) groups connections & preserves full details
    const { buildGraph, serializeSubgraph } = await import("../../graph/engine");
    const rawElements = {
      nodes: denseNodes,
      edges: denseEdges,
      endpoints: [],
      events: [],
      testCases: [],
    };
    const graph = buildGraph(rawElements);
    const subgraphNodes = [graph.nodes.get(dbId)!, graph.nodes.get(authId)!, graph.nodes.get(webAppId)!];
    const subgraphOut = serializeSubgraph(graph, subgraphNodes, [], [], rawElements);
    expect(subgraphOut).toContain("# Architecture Subgraph (3 nodes)");
    expect(subgraphOut).toContain(`[id: \`${authId}\`]`);
    expect(subgraphOut).toContain(`[id: \`${webAppId}\`]`);
    expect(subgraphOut).toContain("envVars: [PORT (Web app port, id=v1)");
    expect(subgraphOut).toContain("out[database-connection]");
    expect(subgraphOut).toContain("in[identity-connection]");
    expect(subgraphOut).toContain("out[connection]");
    expect(subgraphOut).toContain("tableMappings:");
    expect(subgraphOut).not.toContain("```json");
  });

  it("validates subset queries (get_node_details, query_canvas_nodes, traverse_canvas_graph, inspect_canvas_graph) against full canvas without flushing extra nodes into context", async () => {
    const { inspectCanvasGraphTool } = await import("../tools/nodes");
    const entityNode = {
      id: "ent-messages",
      nodeId: "ent-messages",
      type: "entity",
      position: { x: 0, y: 300 },
      data: {
        label: "message",
        tableName: "message",
        databaseId: "db-1",
        columns: [
          { name: "id", type: "uuid", isPrimaryKey: true },
          { name: "content", type: "text", nullable: false },
        ],
      },
    };
    const dbRefNode = {
      id: "dbref-messages",
      nodeId: "dbref-messages",
      type: "db_ref",
      position: { x: 200, y: 200 },
      data: { label: "message", tableRef: "ent-messages", databaseId: "db-1" },
    };
    const wsNode = {
      id: "ws-chat",
      nodeId: "ws-chat",
      type: "websocket",
      position: { x: 600, y: 200 },
      data: {
        label: "Chat Socket",
        emitters: [{ id: "emit-msg", name: "Emit Message", eventName: "message.new", payloadSchema: { fields: [] } }],
      },
    };
    const lgNode = {
      id: "lg-assist",
      nodeId: "lg-assist",
      type: "langgraph",
      position: { x: 600, y: 400 },
      data: { label: "Assistant", memoryConfig: { enabled: true, checkpointer: "memory" }, stateChannels: [] },
    };
    const serviceNode = {
      id: "svc-conv",
      nodeId: "svc-conv",
      type: "service",
      position: { x: 400, y: 200 },
      data: { label: "conversation", port: 3001, techStack: "express" },
    };
    const webAppNode = {
      id: "webapp-conv",
      nodeId: "webapp-conv",
      type: "webApp",
      position: { x: 400, y: -150 },
      data: { label: "WebApp", port: 3000 },
    };
    const pageNode = {
      id: "page-conv",
      nodeId: "page-conv",
      type: "webPage",
      position: { x: 400, y: 0 },
      data: { label: "/conversation", route: "/conversation", accessType: "public", zoneId: "public" },
    };

    const fullSnapshot: FetchedCanvasElements = {
      rawNodes: [webAppNode, pageNode, serviceNode, dbRefNode, wsNode, lgNode, entityNode] as FetchedCanvasElements["rawNodes"],
      rawEdges: [
        { edgeId: "e-webapp-page", source: "webapp-conv", target: "page-conv", type: "connection", sourceHandle: "public-in", targetHandle: "page-in" },
        { edgeId: "e-page-svc", source: "page-conv", target: "svc-conv", type: "connection", sourceHandle: "act-1", targetHandle: "endpoint-in-ep-post" },
        { edgeId: "e-dbref-svc", source: "dbref-messages", target: "svc-conv", type: "connection", sourceHandle: "op-create", targetHandle: "endpoint-in-ep-post" },
        { edgeId: "e-svc-ws", source: "svc-conv", target: "ws-chat", type: "connection", sourceHandle: "ws-out-step-ws", targetHandle: "ws-emit-emit-msg" },
        { edgeId: "e-lg-svc", source: "lg-assist", target: "svc-conv", type: "connection", sourceHandle: "lg-out", targetHandle: "endpoint-in-ep-ai" },
      ],
      endpoints: [
        {
          id: "ep-post",
          nodeId: "svc-conv",
          name: "/api/messages",
          type: "POST",
          requestBody: {
            id: "req-post",
            fields: [{ id: "f-content", name: "content", type: "string", required: true }],
          },
          pipelineSteps: [
            {
              id: "step-db",
              name: "Save Message",
              type: "db_operation",
              enabled: true,
              tableNodeId: "ent-messages",
              operationId: "createMessage",
              inputBindings: [{ argName: "content", source: { kind: "req_body", field: "content" } }],
            },
            {
              id: "step-ws",
              name: "Emit message.new",
              type: "websocket_emit",
              enabled: true,
              websocketNodeId: "ws-chat",
              websocketResourceId: "emit-msg",
            },
          ],
        },
        {
          id: "ep-ai",
          nodeId: "svc-conv",
          name: "/api/ai",
          type: "POST",
          requestBody: {
            id: "req-ai",
            fields: [
              { id: "f-thread", name: "threadId", type: "string", required: true },
              { id: "f-msg", name: "message", type: "string", required: true },
            ],
          },
          pipelineSteps: [
            {
              id: "step-lg",
              name: "Invoke Assistant",
              type: "langgraph_invoke",
              enabled: true,
              langGraphTargetNodeId: "lg-assist",
              langGraphThreadIdSource: "body.threadId",
              langGraphMessagesConfig: { mode: "single", userMessageSource: "body.message" },
            },
          ],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: fullSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    // 1. query_canvas_nodes on service only: no false errors, entity not flushed into node list
    const queryOut = String(await queryCanvasNodesTool.invoke({ types: ["service"] }, cfg));
    expect(queryOut).toContain("### EXISTING CANVAS NODES (1)");
    expect(queryOut).not.toContain("DETECTED PIPELINE / STEP ERRORS");
    expect(queryOut).not.toContain("unmappedDbSteps");
    expect(queryOut).not.toContain("stepErrors");
    expect(queryOut).not.toContain("ent-messages");

    // 2. get_node_details on service only: full contracts shown cleanly with 0 false errors & no entity node flush
    const detailsOut = String(await getNodeDetailsTool.invoke({ nodeIds: ["svc-conv"] }, cfg));
    expect(detailsOut).toContain("### EXISTING CANVAS NODES (1)");
    expect(detailsOut).not.toContain("DETECTED PIPELINE / STEP ERRORS");
    expect(detailsOut).not.toContain("unmappedDbSteps");
    expect(detailsOut).not.toContain("stepErrors");
    expect(detailsOut).not.toContain("- **message** [id: `ent-messages`");

    // 3. traverse_canvas_graph maxDepth=1 from page-conv: stays scoped to 2 nodes, 0 false errors
    const traverseOut = String(
      await traverseCanvasGraphTool.invoke(
        { startNodeId: "page-conv", direction: "downstream", maxDepth: 1 },
        cfg,
      ),
    );
    expect(traverseOut).toContain("### EXISTING CANVAS NODES (2)");
    expect(traverseOut).not.toContain("DETECTED PIPELINE / STEP ERRORS");
    expect(traverseOut).not.toContain("ent-messages");

    // 4. inspect_canvas_graph targeted fetch without entities initially: fetches missing validation target without expanding node list
    mockConvexQuery.mockReset();
    mockConvexQuery
      .mockResolvedValueOnce({
        nodes: [serviceNode, dbRefNode, wsNode, lgNode],
        edges: fullSnapshot.rawEdges.slice(1).map((e) => ({
          edgeId: e.edgeId,
          source: e.source,
          target: e.target,
          type: e.type,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
        })),
        endpoints: fullSnapshot.endpoints,
        events: [],
        identityProviders: [],
        testCases: [],
      })
      .mockResolvedValueOnce({
        nodes: [entityNode],
        edges: [],
        endpoints: [],
        events: [],
        identityProviders: [],
        testCases: [],
      });

    const inspectOut = String(
      await inspectCanvasGraphTool.invoke(
        { nodeIds: ["svc-conv"] },
        {
          configurable: {
            state: { projectId: "proj_val", convexUrl: "https://example.convex.cloud", token: "tok" },
          },
        },
      ),
    );
    expect(inspectOut).toContain("### EXISTING CANVAS NODES (1)");
    expect(inspectOut).not.toContain("DETECTED PIPELINE / STEP ERRORS");
    expect(inspectOut).not.toContain("unmappedDbSteps");
    expect(inspectOut).not.toContain("stepErrors");
    expect(inspectOut).not.toContain("- **message** [id: `ent-messages`");

    // 5. Real missing entity STILL triggers validation errors accurately
    const brokenSnapshot: FetchedCanvasElements = {
      ...fullSnapshot,
      rawNodes: fullSnapshot.rawNodes.filter(
        (n) => n.nodeId !== "ent-messages" && n.nodeId !== "dbref-messages",
      ),
    };
    const brokenOut = String(
      await getNodeDetailsTool.invoke(
        { nodeIds: ["svc-conv"] },
        {
          configurable: {
            state: makeTestState({
              canvasSnapshot: brokenSnapshot,
              canvasRevision: 2,
            }),
          },
        },
      ),
    );
    expect(brokenOut).toContain("DETECTED PIPELINE / STEP ERRORS");
    expect(brokenOut).toContain("Referenced database table no longer exists on canvas.");
  });

  it("preserves arbitrary future nodeTypes, unknown node/endpoint/step/column/page fields across detail, inspect, WebPage slices, and architecture serializers", async () => {
    const {
      getWebPageComponentsTool,
      getWebPageSectionsTool,
    } = await import("../tools/canvasQuery");
    const { inspectCanvasGraphTool } = await import("../tools/nodes");
    const { buildGraph, serializeSubgraph, extractEndpointSummaries } = await import("../../graph/engine");

    const epFuture: RawEndpointRecord & Record<string, unknown> = {
      id: "ep-future",
      nodeId: "svc-future",
      name: "/api/future",
      type: "POST",
      requiredRoles: ["admin"],
      pipelineSteps: [
        (() => {
          const step: PipelineStep = {
            id: "step-custom-pipe",
            name: "Custom Step",
            type: "return_response",
          };
          Object.assign(step, { retryBudget: 3 });
          return step;
        })(),
      ],
    };
    Object.assign(epFuture, { cachePolicy: { ttlSeconds: 300 } });

    const futureSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "svc-future",
          type: "service",
          position: { x: 0, y: 0 },
          data: (() => {
            const d: CanvasNodeDataRecord = {
              label: "Future Service",
              port: "4000",
              customRateLimit: { max: 100, windowMs: 60000 },
              futureFlag: true,
            };
            Object.assign(d, { techStack: "fastify" });
            return d;
          })(),
        },
        {
          nodeId: "ent-future",
          type: "entity",
          position: { x: 200, y: 0 },
          data: {
            label: "auditLogs",
            tableName: "audit_logs",
            databaseId: "db-future",
            retentionDays: 90,
            columns: [
              (() => {
                const col: NonNullable<CanvasEntityNodeData["columns"]>[number] = {
                  name: "email",
                  type: "text",
                };
                Object.assign(col, { piiClassification: "high" });
                return col;
              })(),
            ],
          },
        },
        {
          nodeId: "page-future",
          type: "webPage",
          position: { x: 400, y: 0 },
          data: {
            label: "/future",
            route: "/future",
            zoneId: "public",
            accessType: "public",
            seoMeta: { noIndex: true },
            sections: [
              (() => {
                const stepTrack = {
                  id: "step-track",
                  order: 1,
                  type: "notification" as const,
                };
                Object.assign(stepTrack, {
                  type: "track_metric",
                  metricName: "orders_created",
                });
                const actFuture = {
                  id: "act-future",
                  name: "submitFuture",
                  event: "submit",
                  actionSteps: [stepTrack],
                };
                Object.assign(actFuture, { analyticsTag: "checkout_submit" });
                const compFuture = {
                  id: "comp-future",
                  name: "SubmitBtn",
                  componentType: "button" as const,
                  actionId: "act-future",
                };
                Object.assign(compFuture, { testId: "submit-btn" });
                const secFuture = {
                  id: "sec-future",
                  name: "Hero",
                  actions: [actFuture],
                  componentBindings: [compFuture],
                };
                Object.assign(secFuture, { customLayoutHint: "split" });
                return secFuture;
              })(),
            ],
          },
        },
        {
          nodeId: "wf-future",
          type: "workflow_engine",
          position: { x: 600, y: 0 },
          data: (() => {
            const d: CanvasNodeDataRecord = {
              label: "Order Workflow",
              taskQueue: "orders-q",
              retries: { maxAttempts: 5 },
            };
            Object.assign(d, { engine: "temporal" });
            return d;
          })(),
        },
      ],
      rawEdges: [],
      endpoints: [epFuture],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: futureSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    // 1. get_node_details emits all custom future fields & unknown nodeType
    const detailsOut = String(
      await getNodeDetailsTool.invoke(
        { nodeIds: ["svc-future", "ent-future", "page-future", "wf-future"] },
        cfg,
      ),
    );
    expect(detailsOut).toContain("customRateLimit: {max:100,windowMs:60000}");
    expect(detailsOut).toContain("futureFlag: true");
    expect(detailsOut).toContain("cachePolicy={ttlSeconds:300}");
    expect(detailsOut).toContain("requiredRoles=[admin]");
    expect(detailsOut).toContain("retryBudget=3");
    expect(detailsOut).toContain("retentionDays: 90");
    expect(detailsOut).toContain("piiClassification=high");
    expect(detailsOut).toContain("seoMeta: {noIndex:true}");
    expect(detailsOut).toContain("customLayoutHint=split");
    expect(detailsOut).toContain("analyticsTag=checkout_submit");
    expect(detailsOut).toContain("track_metric(metricName=orders_created)");
    expect(detailsOut).toContain("testId=submit-btn");
    expect(detailsOut).toContain("[Node:workflow_engine]");
    expect(detailsOut).toContain("engine: temporal");
    expect(detailsOut).toContain("taskQueue: orders-q");
    expect(detailsOut).toContain("retries: {maxAttempts:5}");

    // 2. query_canvas_nodes still surfaces unrecognized nodeTypes cleanly
    const queryUnknown = String(
      await queryCanvasNodesTool.invoke({ search: "Order Workflow" }, cfg),
    );
    expect(queryUnknown).toContain("[Node:workflow_engine]");
    expect(queryUnknown).toContain("engine: temporal");

    // 3. inspect_canvas_graph compact mode preserves future fields too
    mockConvexQuery.mockReset();
    mockConvexQuery.mockResolvedValue({
      nodes: futureSnapshot.rawNodes.map((n) => ({
        nodeId: n.nodeId,
        type: n.type,
        position: n.position,
        data: n.data,
      })),
      edges: [],
      endpoints: futureSnapshot.endpoints,
      events: [],
      identityProviders: [],
      testCases: [],
    });
    const inspectOut = String(
      await inspectCanvasGraphTool.invoke(
        {},
        {
          configurable: {
            state: { projectId: "proj-future", convexUrl: "https://example.convex.cloud" },
          },
        },
      ),
    );
    expect(inspectOut).toContain("customRateLimit: {max:100,windowMs:60000}");
    expect(inspectOut).toContain("taskQueue: orders-q");

    // 4. WebPage slice tools preserve custom fields on section, action, and component
    const secSlice = String(
      await getWebPageSectionsTool.invoke({ webPageNodeId: "page-future", names: ["Hero"] }, cfg),
    );
    expect(secSlice).toContain("customLayoutHint=split");
    const actSlice = String(
      await getWebPageActionsTool.invoke({ webPageNodeId: "page-future", names: ["submitFuture"] }, cfg),
    );
    expect(actSlice).toContain("analyticsTag=checkout_submit");
    expect(actSlice).toContain("track_metric#step-track(metricName=orders_created)");
    const compSlice = String(
      await getWebPageComponentsTool.invoke({ webPageNodeId: "page-future", names: ["SubmitBtn"] }, cfg),
    );
    expect(compSlice).toContain("testId=submit-btn");

    // 5. Architecture serializer preserves custom section & endpoint metadata + unknown nodeTypes
    const svcFutureData: BackendNodeData = {
      label: "Future Service",
      port: "4000",
    };
    Object.assign(svcFutureData, {
      techStack: "fastify",
      customRateLimit: { max: 100, windowMs: 60000 },
      futureFlag: true,
    });
    const wfFutureData: BackendNodeData = { label: "Order Workflow" };
    Object.assign(wfFutureData, {
      engine: "temporal",
      taskQueue: "orders-q",
      retries: { maxAttempts: 5 },
    });
    const graphNodes: RawNodeRecord[] = [
      { nodeId: "svc-future", type: "service", data: svcFutureData },
      {
        nodeId: "wf-future",
        // @ts-expect-error Testing forward-compatible serializer handling of unknown future nodeType "workflow_engine"
        type: "workflow_engine",
        data: wfFutureData,
      },
    ];
    for (const n of futureSnapshot.rawNodes) {
      if (n.nodeId === "svc-future" || n.nodeId === "wf-future") continue;
      const d: BackendNodeData = { label: String(n.data?.label ?? n.nodeId) };
      Object.assign(d, n.data ?? {});
      graphNodes.push({
        nodeId: n.nodeId,
        type: n.type === "entity" ? "entity" : "webPage",
        data: d,
      });
    }
    const rawElements = {
      nodes: graphNodes,
      edges: [],
      endpoints: [epFuture],
      events: [],
      testCases: [],
    };
    const graph = buildGraph(rawElements);
    const subOut = serializeSubgraph(
      graph,
      Array.from(graph.nodes.values()),
      extractEndpointSummaries(rawElements.endpoints, new Set(graph.nodes.keys())),
      [],
      rawElements,
    );
    expect(subOut).toContain("customLayoutHint:split");
    expect(subOut).toContain('cachePolicy={"ttlSeconds":300}');
    expect(subOut).toContain("taskQueue: orders-q");
  });

  it("never drops nested domain fields on types, langgraph, websocket, state_store, entity, service, email, and webPage slices/details", async () => {
    const {
      getWebPageSectionsTool,
      getWebPageActionsTool,
      getWebPageComponentsTool,
      getWebPageRealtimeTool,
    } = await import("../tools/canvasQuery");
    const { inspectCanvasGraphTool } = await import("../tools/nodes");

    const richDetailSnapshot: FetchedCanvasElements = {
      rawNodes: [
        {
          nodeId: "types-rich",
          type: "types",
          position: { x: 0, y: 0 },
          data: {
            label: "Entity Types",
            scope: "global",
            types: [
              {
                id: "type-entity-user",
                name: "User",
                kind: "interface",
                description: "Core user interface",
                isExtendable: true,
                fields: [
                  { id: "f1", name: "id", type: "string", required: true, isArray: false },
                  { id: "f2", name: "email", type: "string", required: true, isArray: false },
                  { id: "f3", name: "name", type: "string", required: true, isArray: false },
                  { id: "f4", name: "emailVerified", type: "boolean", required: true, isArray: false },
                  { id: "f5", name: "roles", type: "string", required: false, isArray: true, description: "Assigned roles" },
                  { id: "f6", name: "createdAt", type: "Date", required: false, isArray: false },
                ],
              },
              {
                id: "type-role-enum",
                name: "RoleKind",
                kind: "enum",
                enumValues: ["owner", "admin", "editor", "viewer", "guest"],
              },
            ],
          },
        },
        {
          nodeId: "lg-rich",
          type: "langgraph",
          position: { x: 200, y: 0 },
          data: {
            label: "Channel Assistant",
            memoryConfig: {
              enabled: true,
              checkpointer: "postgres",
              checkpointerEnvVar: "DATABASE_URL",
              autoSummarize: true,
              maxWindowMessages: 12,
              threadScope: "session",
            },
            stateChannels: [
              { key: "messages", type: "messages", reducer: "messagesStateReducer" },
            ],
            inputChannels: [
              { key: "message", type: "string", required: true, stateChannelKey: "messages" },
            ],
            graphSteps: [
              {
                id: "agent_node",
                name: "Workspace Assistant LLM",
                type: "llm_call",
                modelConfig: {
                  provider: "groq",
                  model: "openai/gpt-oss-120b",
                  systemPrompt: "Be concise and cite channel facts.",
                },
              },
            ],
            graphEdges: [
              { id: "lgedge-1", source: "START", targets: [{ id: "agent_node", kind: "step" }] },
            ],
          },
        },
        {
          nodeId: "ws-rich",
          type: "websocket",
          position: { x: 400, y: 0 },
          data: {
            label: "Slack Socket",
            attachMode: "attach",
            serverConfig: {
              enabled: true,
              path: "/socket.io",
              adapter: "redis",
              corsOrigin: "*",
              connectionStateRecovery: true,
            },
            clientConfig: {
              enabled: true,
              autoConnect: true,
              events: ["connect", "disconnect"],
            },
            emitters: [
              {
                id: "wse-msg",
                name: "message.new",
                action: "emit",
                description: "Broadcast newly saved message",
                namespace: "/",
                rooms: ["channel:${channelId}"],
                socketIo: { scope: "io", action: "emit", roomsSource: "payload.channelId" },
                payloadSchema: {
                  id: "ps-msg",
                  fields: [
                    { id: "pf-1", name: "channelId", type: "string", required: true },
                    { id: "pf-2", name: "content", type: "string", required: true },
                  ],
                },
              },
            ],
          },
        },
        {
          nodeId: "store-rich",
          type: "state_store",
          position: { x: 600, y: 0 },
          data: {
            label: "Conv Store",
            storeName: "useConversationStore",
            fields: [
              {
                id: "sf-typing",
                name: "typingUsers",
                type: "string",
                isArray: true,
                actions: ["set", "append", "reset"],
                reducer: "typingUsers_reducer",
                customReducerCode: "// custom reducer body",
              },
            ],
          },
        },
        {
          nodeId: "email-rich",
          type: "email",
          position: { x: 800, y: 0 },
          data: {
            label: "Email",
            provider: "resend",
            templates: [
              {
                id: "tpl-welcome",
                name: "welcome",
                subject: "Welcome to {{appName}}",
                to: "{{email}}",
                text: "Hello {{name}}",
              },
            ],
          },
        },
        {
          nodeId: "ent-rich",
          type: "entity",
          position: { x: 1000, y: 0 },
          data: {
            label: "message",
            tableName: "message",
            databaseId: "db-1",
            columns: [
              { name: "id", type: "UUID", isPrimaryKey: true },
              { name: "channelId", type: "UUID", isNotNull: true },
            ],
            dbOperations: [
              {
                id: "dbop-custom-feed",
                name: "findMessagesByChannel",
                kind: "custom",
                isAutoGenerated: false,
                description: "Cursor paginated channel feed",
                prompt: "Return top-level messages ordered DESC",
                pagination: { enabled: true, mode: "cursor", maxLimit: 100 },
                params: [
                  { name: "channelId", type: "string", required: true },
                  { name: "limit", type: "number", required: false, defaultValue: "50" },
                ],
                returnType: "Message[]",
                code: "SELECT * FROM message WHERE channelId = $1",
              },
            ],
          },
        },
        {
          nodeId: "svc-rich",
          type: "service",
          position: { x: 1200, y: 0 },
          data: {
            label: "conversation",
            port: 3001,
            techStack: "express",
          },
        },
        {
          nodeId: "page-rich",
          type: "webPage",
          position: { x: 1400, y: 0 },
          data: {
            label: "/conversation",
            route: "/conversation",
            websocketEnabled: true,
            websocketListeners: [
              {
                id: "wscl-1",
                eventName: "message.new",
                websocketNodeId: "ws-rich",
                websocketListenerId: "wscl-target-1",
                description: "Listen for live messages",
              },
            ],
            realtimeConnections: [
              {
                id: "rtc-1",
                protocol: "SSE",
                eventName: "ai.token",
                description: "Stream assistant tokens",
                isLangGraph: true,
                langGraphTargetNodeId: "lg-rich",
                langGraphStreamModes: ["messages", "updates"],
                sourceServiceNodeId: "svc-rich",
              },
            ],
            unmountCleanup: (() => {
              const cfg: PageUnmountCleanupConfig = {
                enabled: true,
              };
              Object.assign(cfg, {
                resetStoreNames: ["useConversationStore"],
                keepalive: true,
                abortInflightRequests: true,
              });
              return cfg;
            })(),
            sections: [
              {
                id: "sec-rich",
                name: "Login Form",
                description: "Main authentication card",
                actions: [
                  {
                    id: "act-login",
                    name: "handleSubmit",
                    event: "submit",
                    description: "Authenticate user credentials",
                    actionSteps: [
                      (() => {
                        const step = {
                          id: "step-auth",
                          order: 1,
                          type: "auth" as const,
                          authOperation: "signInWithEmail" as const,
                          authEmailSource: { kind: "state_var" as const, stateKey: "email" },
                          authPasswordSource: { kind: "state_var" as const, stateKey: "password" },
                          authCallbackUrl: "/conversation",
                          description: "Run BetterAuth login",
                          onSuccessSteps: [
                            { id: "step-nav", order: 1, type: "navigation" as const, targetRoute: "/conversation" },
                          ],
                          onErrorSteps: [
                            { id: "step-err", order: 1, type: "notification" as const, notifyLevel: "error" as const, notifyMessage: "Login failed" },
                          ],
                        };
                        Object.assign(step, { authNodeId: "auth-main" });
                        return step;
                      })(),
                    ],
                  },
                ],
                componentBindings: [
                  {
                    id: "comp-brand",
                    name: "App Name",
                    componentType: "text",
                    label: "My Web App",
                    description: "Sidebar workspace heading",
                  },
                ],
              },
            ],
          },
        },
      ],
      rawEdges: [],
      endpoints: [
        {
          id: "ep-rich",
          nodeId: "svc-rich",
          type: "POST",
          name: "/api/channels/:channelId/messages",
          pathParams: [{ id: "p-1", name: "channelId", type: "string", required: true }],
          requestBody: {
            id: "rb-1",
            fields: [
              { id: "b-1", name: "content", type: "string", required: true },
              { id: "b-2", name: "parentMessageId", type: "string", required: false },
            ],
          },
          pipelineSteps: [
            {
              id: "s-db",
              name: "Insert Msg",
              type: "db_operation",
              enabled: true,
              tableNodeId: "ent-rich",
              dbRefNodeId: "dbref-rich",
              operationId: "createMessage",
              outputVariable: "createdMsg",
            },
            {
              id: "s-ws",
              name: "Emit Msg",
              type: "websocket_emit",
              enabled: true,
              websocketNodeId: "ws-rich",
              websocketResourceId: "wse-msg",
            },
          ],
        },
      ],
      events: [],
      identityProviders: [],
      testCases: [],
    };

    const cfg = {
      configurable: {
        state: makeTestState({
          canvasSnapshot: richDetailSnapshot,
          canvasRevision: 1,
        }),
      },
    };

    const detailsOut = String(
      await getNodeDetailsTool.invoke(
        {
          nodeIds: [
            "types-rich",
            "lg-rich",
            "ws-rich",
            "store-rich",
            "email-rich",
            "ent-rich",
            "svc-rich",
            "page-rich",
          ],
        },
        cfg,
      ),
    );

    // types: all 6 fields + 5 enum values preserved without slice(0, 4)
    expect(detailsOut).toContain("createdAt?:Date");
    expect(detailsOut).toContain("roles?:string[]");
    expect(detailsOut).toContain("Assigned roles");
    expect(detailsOut).toContain("enum[owner|admin|editor|viewer|guest]");
    expect(detailsOut).not.toContain(", ...}");

    // langgraph: memoryConfig, reducer, input type, step modelConfig + systemPrompt
    expect(detailsOut).toContain("autoSummarize:true");
    expect(detailsOut).toContain("maxWindowMessages:12");
    expect(detailsOut).toContain("reducer=messagesStateReducer");
    expect(detailsOut).toContain("stateChannelKey=messages");
    expect(detailsOut).toContain("Be concise and cite channel facts.");

    // websocket: serverConfig, clientConfig, payloadSchema, socketIo, description
    expect(detailsOut).toContain("adapter:redis");
    expect(detailsOut).toContain("connectionStateRecovery:true");
    expect(detailsOut).toContain("autoConnect:true");
    expect(detailsOut).toContain("description=Broadcast newly saved message");
    expect(detailsOut).toContain("payloadSchema={fields=[channelId!:string,content!:string]}");

    // state_store: isArray, actions, reducer, customReducerCode
    expect(detailsOut).toContain("isArray=true");
    expect(detailsOut).toContain("reducer=typingUsers_reducer");
    expect(detailsOut).toContain("// custom reducer body");

    // email & entity dbOpDetails & service stepDetails + fieldSchemas
    expect(detailsOut).toContain("subject=Welcome to {{appName}}");
    expect(detailsOut).toContain("Return top-level messages ordered DESC");
    expect(detailsOut).toContain("operationId=createMessage");
    expect(detailsOut).toContain("websocketResourceId=wse-msg");
    expect(detailsOut).toContain("body=[content!:string, parentMessageId?:string]");

    // webPage: listener metadata, realtimeConnection metadata, component label & description
    expect(detailsOut).toContain("websocketListenerId=wscl-target-1");
    expect(detailsOut).toContain("description=Listen for live messages");
    expect(detailsOut).toContain("langGraphTargetNodeId=lg-rich");
    expect(detailsOut).toContain("label=My Web App");
    expect(detailsOut).toContain("description=Sidebar workspace heading");

    // WebPage slice tools preserve section/action/component/realtime metadata in full
    const secSlice = String(
      await getWebPageSectionsTool.invoke({ webPageNodeId: "page-rich", includeAll: true }, cfg),
    );
    expect(secSlice).toContain("description=Main authentication card");

    const compSlice = String(
      await getWebPageComponentsTool.invoke({ webPageNodeId: "page-rich", includeAll: true }, cfg),
    );
    expect(compSlice).toContain("label=My Web App");
    expect(compSlice).toContain("description=Sidebar workspace heading");

    const actSlice = String(
      await getWebPageActionsTool.invoke({ webPageNodeId: "page-rich", includeAll: true }, cfg),
    );
    expect(actSlice).toContain("description=Authenticate user credentials");
    expect(actSlice).toContain("callbackUrl=/conversation");
    expect(actSlice).toContain("authNodeId=auth-main");
    expect(actSlice).toContain("onSuccess=[navigation(/conversation)]");
    expect(actSlice).toContain("onError=[notification(error");

    const rtSlice = String(
      await getWebPageRealtimeTool.invoke({ webPageNodeId: "page-rich", includeAll: true }, cfg),
    );
    expect(rtSlice).toContain("langGraphTargetNodeId=lg-rich");
    expect(rtSlice).toContain("description=Stream assistant tokens");
    expect(rtSlice).toContain("websocketListenerId=wscl-target-1");
    expect(rtSlice).toContain("abortInflightRequests=true");

    // inspect_canvas_graph compact mode preserves non-boilerplate domain details too
    mockConvexQuery.mockReset();
    mockConvexQuery.mockResolvedValue({
      nodes: richDetailSnapshot.rawNodes.map((n) => ({
        nodeId: n.nodeId,
        type: n.type,
        position: n.position,
        data: n.data,
      })),
      edges: [],
      endpoints: richDetailSnapshot.endpoints,
      events: [],
      identityProviders: [],
      testCases: [],
    });
    const compactOut = String(
      await inspectCanvasGraphTool.invoke(
        {},
        {
          configurable: {
            state: { projectId: "proj-rich", convexUrl: "https://example.convex.cloud" },
          },
        },
      ),
    );
    expect(compactOut).toContain("createdAt?:Date");
    expect(compactOut).toContain("Be concise and cite channel facts.");
    expect(compactOut).toContain("payloadSchema={fields=[channelId!:string,content!:string]}");
    expect(compactOut).toContain("operationId=createMessage");
    expect(compactOut).toContain("langGraphTargetNodeId=lg-rich");
  });
});
