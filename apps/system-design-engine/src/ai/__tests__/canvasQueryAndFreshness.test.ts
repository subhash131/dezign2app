import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { SupportedChatModel } from "../llmFactory";
import { GraphAnnotation } from "../state";
import { ensureFreshCanvasSnapshot } from "../canvasFreshness";
import {
  formatCanvasState,
  formatSnapshotCanvasState,
  formatSnapshotTopologyState,
  type FetchedCanvasElements,
} from "../utils";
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
    const state = {
      projectId: "",
      convexUrl: "",
      canvasSnapshot: snapshot,
      canvasRevision: 1,
    } as unknown as typeof GraphAnnotation.State;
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
    expect(traversed).toContain("Hop 0: `auth-1`");
    expect(traversed).toContain("Hop 1: `webapp-1`");
    expect(traversed).toContain("Hop 2: `page-chat`");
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
    const baseState = {
      projectId: "",
      convexUrl: "",
      canvasSnapshot: snapshot,
      canvasRevision: 3,
      canvasStateContext: formatSnapshotCanvasState(snapshot),
      implementationPlan: {
        status: "approved" as const,
        content:
          "### Design: Chat\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Send Message** — WebPage -> POST /messages -> DB\n- [ ] **Feature 2: Search** — Vector search",
      },
      messages: [
        new HumanMessage("approve"),
        new AIMessage({ content: "", tool_calls: [{ id: "tc1", name: "upsert_web_page", args: {} }] }),
        new ToolMessage({ tool_call_id: "tc1", name: "upsert_web_page", content: largeToolPayload }),
      ],
    } as unknown as typeof GraphAnnotation.State;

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
    const state = {
      projectId: "",
      convexUrl: "",
      canvasSnapshot: snapshot,
      canvasRevision: 4,
      canvasStateContext: formatSnapshotCanvasState(snapshot),
      implementationPlan: {
        status: "approved" as const,
        content:
          "### Design: Chat\n#### 4. Feature Implementation Roadmap\n- [ ] **Feature 1: Send Message** — WebPage -> WebSocket -> POST /messages",
      },
      activeSpecialistTask: {
        specialist: "websocket" as const,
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
    } as unknown as typeof GraphAnnotation.State;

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
      {
        ...state,
        activeSpecialistTask: {
          specialist: "webrtc" as const,
          instruction: "Configure WebRTC SFU room signaling",
        },
      } as unknown as typeof GraphAnnotation.State,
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
      {
        projectId: "",
        convexUrl: "",
        canvasSnapshot: snapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        implementationPlan: {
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
      } as unknown as typeof GraphAnnotation.State,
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
      {
        projectId: "",
        convexUrl: "",
        canvasSnapshot: snapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        directCanvasEdit: true,
        directEditDomains: ["websocket"],
        implementationPlan: {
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
      } as unknown as typeof GraphAnnotation.State,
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
    const cleanSnapshot = {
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
      {
        projectId: "",
        convexUrl: "",
        canvasSnapshot: cleanSnapshot,
        canvasRevision: 5,
        canvasStateContext: formatSnapshotCanvasState(cleanSnapshot),
        directCanvasEdit: false,
        implementationPlan: {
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
      } as unknown as typeof GraphAnnotation.State,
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
      {
        projectId: "",
        convexUrl: "",
        canvasSnapshot: snapshot,
        canvasRevision: 1,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        messages: [new HumanMessage("inspect /chat sections and fix /login")],
      } as unknown as typeof GraphAnnotation.State,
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
      routeAfterChat({
        messages: queryRes.messages,
        activeBuilder: queryRes.activeBuilder,
      } as unknown as typeof GraphAnnotation.State),
    ).toBe("tools");
    expect(
      afterTools({
        activeBuilder: queryRes.activeBuilder,
      } as unknown as typeof GraphAnnotation.State),
    ).toBe("chatAgent");

    // 2. chatAgent delegates to specialist subagents -> routes cleanly to canvasAgent
    const delegateRes = await chatAgent(
      {
        projectId: "",
        convexUrl: "",
        canvasSnapshot: snapshot,
        canvasRevision: 1,
        canvasStateContext: formatSnapshotCanvasState(snapshot),
        messages: [
          new HumanMessage("inspect /chat sections and fix /login"),
          ...queryRes.messages,
          new ToolMessage({
            tool_call_id: "tc_chat_1",
            name: "traverse_canvas_graph",
            content: "### WEBPAGE SECTION TRAVERSAL",
          }),
        ],
      } as unknown as typeof GraphAnnotation.State,
      {},
    );
    expect(delegateRes.messages).toEqual([]);
    expect(delegateRes.directCanvasEdit).toBe(true);
    expect(delegateRes.directEditDomains).toEqual(["webPage", "auth"]);
    expect(delegateRes.activeBuilder).toBe("canvasAgent");
    expect(delegateRes.activeSpecialistTask?.instruction).toContain("Add login inputs");
    expect(
      routeAfterChat({
        messages: [],
        directCanvasEdit: delegateRes.directCanvasEdit,
        activeBuilder: delegateRes.activeBuilder,
      } as unknown as typeof GraphAnnotation.State),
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
      },
    };

    const queriedPages = await queryCanvasNodesTool.invoke(
      { types: ["webPage"] },
      cfg,
    );
    expect(queriedPages).toContain("connectedWebAppId=webapp-1");
    expect(queriedPages).not.toContain("DISCONNECTED");
    expect(queriedPages).toContain("### ASSOCIATED CONNECTED NODES");
    expect(queriedPages).toContain("Chat WebApp");
    expect(queriedPages).toContain('Next.js chat application frontend');
    expect(queriedPages).toContain('section "Message Composer" / action "sendMessage"');

    const pageDetails = await getNodeDetailsTool.invoke(
      { nodeIds: ["page-chat"] },
      cfg,
    );
    expect(pageDetails).toContain("connectedWebAppId=webapp-1");
    expect(pageDetails).not.toContain("DISCONNECTED");
    expect(pageDetails).toContain("### ASSOCIATED CONNECTED NODES (2)");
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
      },
    };
    const pageDetails = await getNodeDetailsTool.invoke(
      { nodeIds: ["page-chat"] },
      cfg,
    );
    expect(pageDetails).toContain("webApp integration: `auth` \"BetterAuth Server\"");
    expect(pageDetails).toContain("auth-out --> `Main WebApp` auth-in");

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
    const unhydratedSnapshot = {
      rawNodes: [
        {
          id: "page-login",
          nodeId: "page-login",
          type: "webPage",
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
        state: {
          projectId: "proj-1",
          convexUrl: "https://mock.convex.cloud",
          canvasSnapshot: unhydratedSnapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: snapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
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
          state: {
            projectId: "proj-1",
            convexUrl: "https://mock.convex.cloud",
            canvasSnapshot: snapshot,
            canvasRevision: 1,
          } as unknown as typeof GraphAnnotation.State,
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: brokenSnapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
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
    const registeredMcpNames: string[] = [];
    const fakeMcpServer = {
      registerTool(name: string) {
        registeredMcpNames.push(name);
      },
    } as unknown as Parameters<typeof registerEngineTools>[0];
    registerEngineTools(fakeMcpServer, {
      resolveProjectId: () => "proj-1",
      requireBoundProject: false,
      registeredNames: new Set<string>(),
    });
    expect(registeredMcpNames).toContain("audit_canvas_errors");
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
        state: {
          projectId: "",
          convexUrl: "",
          canvasSnapshot: authSnapshot,
          canvasRevision: 1,
        } as unknown as typeof GraphAnnotation.State,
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
  });
});
